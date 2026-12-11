const {test}=require("node:test");
const assert=require("node:assert/strict");
const {observations,fit,analyze}=require("../analysis");
const generate=f=>Array.from({length:24},(_,x)=>({x,y:f(x)}));
test("recovers known affine and quadratic calibration laws",()=>{
  for(const [method,f] of [["linear",x=>3*x+7],["quadratic",x=>2*x*x+3*x+7]]){
    const data=generate(f), m=fit(data,method);
    assert.ok(Math.abs(m.predict(3.5)-f(3.5))<1e-9);
    assert.ok(analyze(data).best.mae<1e-9);
  }
});
test("robust fit downweights an isolated reference error",()=>{
  const data=generate(x=>2*x+1);data[12].y+=100;
  const bias=method=>Math.abs(fit(data,method).predict(12)-25);
  assert.ok(bias("huber") < 0.05*bias("linear"));
});
test("validates imports and preserves repeated readings",()=>{
  const csv='\uFEFFreading,reference\r\n"1",0\r\n2,1\r\n3,2\r\n4,3\r\n5,4\r\n5,4\r\n';
  assert.equal(observations(csv).length,6);
  assert.throws(()=>observations(csv.replace("2,1",",1")));
  assert.throws(()=>analyze(generate(x=>x).map(p=>({...p,x:1}))));
});
test("OOF predictions exclude repeated measurements of each held-out level",()=>{
  const data=generate(x=>Math.floor(x/2)**2);
  const levels=[...new Set(data.map(p=>p.y))];
  const r=analyze(data).results[0];
  data.forEach((p,i)=>{
    const fold=levels.indexOf(p.y)%5;
    const expected=fit(data.filter(q=>levels.indexOf(q.y)%5!==fold),"linear").predict(p.x);
    assert.ok(Math.abs(expected-r.oof[i])<1e-9);
  });
});
