/* Numerical calibration utilities for the browser and Node.js. */
"use strict";

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false, closed = false;
  function finishField() { row.push(field.trim()); field = ""; closed = false; }
  function finishRow() { finishField(); if (row.some(Boolean)) rows.push(row); row = []; }
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ",") finishField();
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i+1] === "\n") i++; finishRow(); }
    else if (ch === '"' && !field && !closed) quoted = true;
    else if (ch === '"' || (closed && ch.trim())) throw Error("CSV 引号格式有误。");
    else field += ch;
  }
  if (quoted) throw Error("CSV 有未闭合的引号。");
  finishRow();
  return rows;
}
const METHODS = ["linear", "quadratic", "huber"];
const LABEL = {linear:"线性最小二乘",quadratic:"二次最小二乘",huber:"Huber 稳健回归"};
const mean = values => values.reduce((s,x)=>s+x,0)/values.length;
function median(values) {
  const sorted=[...values].sort((a,b)=>a-b), mid=Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}
function observations(csv) {
  const [header,...rows]=parseCsv(csv);
  if (!header || !["reading","reference"].every(k=>header.includes(k)) || new Set(header).size!==header.length)
    throw Error("需要 reading、reference 两列，列名不能重复。");
  if (rows.length>3000) throw Error("单个文件最多支持 3000 条观测。");
  const result=rows.map((r,i)=>{
    if(r.length!==header.length) throw Error("第 "+(i+2)+" 行列数不匹配。");
    const pair=["reading","reference"].map(k=>{
      const s=r[header.indexOf(k)], n=Number(s);
      if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)||!Number.isFinite(n)||Math.abs(n)>1e12) throw Error("第 "+(i+2)+" 行含空值、无效数值或绝对值超过 10¹²。");
      return n;
    });
    return {x:pair[0],y:pair[1]};
  });
  if(new Set(result.map(p=>p.y)).size<5) throw Error("请提供至少 5 种不同的标准值，以便分组验证。");
  return result;
}
// Modified Gram–Schmidt QR on the weighted, centered design matrix.
function weightedQR(matrix,target,weights) {
  const n=matrix.length, m=matrix[0].length;
  const q=[],r=Array.from({length:m},()=>Array(m).fill(0));
  const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
  const roots=weights.map(Math.sqrt);
  for(let j=0;j<m;j++) {
    const v=matrix.map((row,i)=>row[j]*roots[i]);
    for(let k=0;k<j;k++){
      r[k][j]=dot(q[k],v);
      for(let i=0;i<n;i++) v[i]-=r[k][j]*q[k][i];
    }
    r[j][j]=Math.sqrt(dot(v,v));
    if(r[j][j]<=1e-10*Math.sqrt(n)) throw Error("读数变化不足，无法稳定拟合。");
    q.push(v.map(t=>t/r[j][j]));
  }
  const b=target.map((v,i)=>v*roots[i]), c=q.map(col=>dot(col,b));
  for(let j=m-1;j>=0;j--) {
    for(let k=j+1;k<m;k++) c[j]-=r[j][k]*c[k];
    c[j]/=r[j][j];
  }
  return c;
}
function fit(points,method) {
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const center=mean(xs), scale=Math.max(...xs.map(x=>Math.abs(x-center)));
  if(!scale) throw Error("读数全部相同。");
  const matrix=xs.map(x=>{const z=(x-center)/scale;return method==="quadratic"?[1,z,z*z]:[1,z];});
  const weights=xs.map(()=>1);
  let c=weightedQR(matrix,ys,weights);
  if(method==="huber"){
    const res=()=>matrix.map((row,i)=>ys[i]-row.reduce((s,v,j)=>s+v*c[j],0));
    const initial=res(),mid=median(initial);
    const delta=1.345*Math.max(1.4826*median(initial.map(v=>Math.abs(v-mid))),1e-12*Math.max(1,...ys.map(Math.abs)));
    for(let iter=0;iter<80;iter++){
      const w=res().map(e=>Math.min(1,delta/(Math.abs(e)||delta)));
      const next=weightedQR(matrix,ys,w);
      const diff=Math.max(...next.map((v,j)=>Math.abs(v-c[j])));
      c=next;
      if(diff<=1e-10*(1+Math.max(...c.map(Math.abs)))) break;
    }
  }
  const predict=x=>{const z=(x-center)/scale;return c[0]+z*(c[1]+z*(c[2]||0));};
  return {c,center,scale,predict};
}
function analyze(points){
  const refs=[...new Set(points.map(p=>p.y))].sort((a,b)=>a-b);
  const folds=new Map(refs.map((y,i)=>[y,i%5]));
  const results=[];
  for(const method of METHODS){
    try {
      const oof=Array(points.length);
      for(let f=0;f<5;f++){
        const model=fit(points.filter(p=>folds.get(p.y)!==f),method);
        points.forEach((p,i)=>{if(folds.get(p.y)===f)oof[i]=model.predict(p.x);});
      }
      const errors=oof.map((v,i)=>v-points[i].y);
      results.push({method,mae:mean(errors.map(Math.abs)),rmse:Math.sqrt(mean(errors.map(e=>e*e))),oof,...fit(points,method)});
    }catch(error){results.push({method,error:error.message});}
  }
  const valid=results.filter(r=>!r.error);
  if(!valid.length) throw Error("各验证折的读数变化不足。请检查读数与标准值是否填反或恒定。");
  const best=valid.reduce((a,b)=>b.mae<a.mae-1e-12?b:a);
  return {results,best};
}
if(typeof module!=="undefined")module.exports={observations,fit,analyze};
