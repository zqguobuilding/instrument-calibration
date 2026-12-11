"use strict";
const $=id=>document.getElementById(id);
const fmt=v=>Number(v.toPrecision(6)).toString();
let points=[],report,active,xmin,xmax,loadId=0;
function loadData(csv,name){
  const data=observations(csv),newReport=analyze(data);
  points=data;report=newReport;
  xmin=Math.min(...points.map(p=>p.x));xmax=Math.max(...points.map(p=>p.x));
  $("status").textContent=name+" · "+data.length+" 条观测 · "+new Set(data.map(p=>p.y)).size+" 种标准值";
  $("method").replaceChildren();
  for(const r of report.results){
    const option=new Option(LABEL[r.method],r.method);
    option.disabled=!!r.error;$("method").add(option);
  }
  $("method").value=report.best.method;
  $("reading").value=fmt((xmin+xmax)/2);
  $("range").textContent="已观测范围 "+fmt(xmin)+" 至 "+fmt(xmax);
  $("scores").replaceChildren();
  for(const r of report.results) addRow("scores",[LABEL[r.method]+(r===report.best?" · 推荐":""),r.error?"不可拟合":fmt(r.mae),r.error?"—":fmt(r.rmse)]);
  selectModel();
}
function addRow(id,cells){
  const tr=document.createElement("tr");
  cells.forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td);});
  $(id).append(tr);
}
function selectModel(){
  active=report.results.find(r=>r.method===$("method").value);
  $("formula").textContent="z = (x − "+fmt(active.center)+") / "+fmt(active.scale)+"；ŷ = "+active.c.map((v,i)=>(i && v>=0?"+ ":"")+fmt(v)+["","z","z²"][i]).join(" ");
  $("outliers").replaceChildren();
  points.map((p,i)=>({...p,e:active.oof[i]-p.y})).sort((a,b)=>Math.abs(b.e)-Math.abs(a.e)).slice(0,5).forEach(p=>addRow("outliers",[fmt(p.x),fmt(p.y),fmt(p.e)]));
  draw();convert();
}
function convert(){
  const value=$("reading").valueAsNumber;
  $("output").textContent=!Number.isFinite(value)?"请输入读数":value<xmin||value>xmax?"超出校准范围":fmt(active.predict(value));
}
function draw(){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 640 290");svg.setAttribute("role","img");svg.setAttribute("aria-label","仪器读数与标准值的散点及拟合曲线");
  function el(type,attrs,label){
    const node=document.createElementNS(svg.namespaceURI,type);
    Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,v));
    if(label!==undefined)node.textContent=label;svg.append(node);return node;
  }
  const curve=Array.from({length:121},(_,i)=>{const x=xmin+(xmax-xmin)*i/120;return {x,y:active.predict(x)};});
  const vals=[...points,...curve].map(p=>p.y),lo=Math.min(...vals),hi=Math.max(...vals);
  const X=x=>76+(x-xmin)/(xmax-xmin)*513,Y=y=>244-(y-lo)/(hi-lo||1)*205;
  const label=(x,y,v,anchor="middle")=>el("text",{x,y,"text-anchor":anchor,"font-size":12,fill:"#567063"},v);
  for(let i=0;i<=4;i++){
    const v=lo+(hi-lo)*i/4;el("line",{x1:76,y1:Y(v),x2:589,y2:Y(v),stroke:"#d9e1d7","stroke-dasharray":"4 4"});
    label(68,Y(v)+4,Number(v.toPrecision(3)),"end");
    const x=xmin+(xmax-xmin)*i/4;label(X(x),264,Number(x.toPrecision(3)));
  }
  label(70,20,"标准值");label(550,285,"仪器读数");
  points.forEach(p=>el("circle",{cx:X(p.x),cy:Y(p.y),r:3.6,fill:"#254b44",opacity:.55}));
  el("polyline",{points:curve.map(p=>X(p.x)+","+Y(p.y)).join(" "),stroke:"#809c36","stroke-width":2,fill:"none"});
  $("plot").replaceChildren(svg);
}
$("method").onchange=selectModel;$("reading").oninput=convert;
$("pick").onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();$("file").click();}};
$("sample").onclick=()=>{loadId++;loadData(DEMO,"模拟电子秤 · 单位 g");};
$("file").onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  const id=++loadId;e.target.value="";
  try{if(file.size>1e6)throw Error("文件超过 1 MB。");
    const csv=await file.text();if(id===loadId)loadData(csv,file.name);
  }catch(error){if(id===loadId)$("status").textContent="导入失败，仍显示上一份数据。"+error.message;}
};
$("export").onclick=()=>{
  const lines=["reading,reference,held_out_prediction,residual,model",...points.map((p,i)=>[p.x,p.y,active.oof[i],active.oof[i]-p.y,active.method].join(","))];
  const url=URL.createObjectURL(new Blob([lines.join("\r\n")],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");link.href=url;link.download="calibration-validation.csv";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
loadData(DEMO,"模拟电子秤 · 单位 g");
