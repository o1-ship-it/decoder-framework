"use strict";
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const {analyze,fixtures,weight} = require("./flow.js");
const fs = require("node:fs");
const html = fs.readFileSync(require.resolve("./structure-flow.html"),"utf8").replace(/\r\n/g,"\n");
assert.equal(html,require("./bundle.js"),"Run node bundle.js to refresh the offline HTML.");
const tasks=fixtures();
const records=tasks.map(analyze);
const [cycle,nonlinear,negative,erase,partial,fixed]=records;
assert.deepEqual(cycle.frames.map(x=>x.exactMask),[8,3,13,6,8]);
assert.deepEqual(cycle.common.parityMasks,[5,10,15]);
assert.equal(cycle.common.booleanCount,"256");
assert.deepEqual(nonlinear.frames[1].weights,["0","1/4","1/2","1/4","0"]);
assert.deepEqual(negative.frames[1].weights,negative.frames[2].weights);
assert.equal(negative.frames[2].transfer[2][3],"-1/32");
assert.equal(negative.frames[2].transfer[3][2],"-1/32");
assert.deepEqual(erase.frames[1].collision,[0,9,0]);
assert.equal(erase.frames[1].score,"0");
assert.ok(erase.common.parityMasks.includes(15));
assert.equal(partial.frames[2].score,"1/2");
assert.equal(partial.frames[2].terms,null);
assert.equal(cycle.common.targetInvariant,false);
assert.deepEqual(erase.input.steps,fixed.input.steps);
assert.equal(fixed.common.targetInvariant,true);
assert.equal(fixed.frames[1].exactMask,1);
assert.equal(fixed.frames[1].imageSize,8);
assert.deepEqual(require("./example.json"),negative.input);
assert.deepEqual(require("./example.cert.json"),negative);

// Baseline discards all relative signs. Evaluate its order-one prediction for G after G.
const sign=(m,x)=>1-2*(weight(m&x)%2);
const G=tasks[1].steps[0].map;
let naive=0;
for (let m=0;m<16;m++) {
  const c=G.reduce((z,y,x)=>z+sign(8,x)*sign(m,y),0)/16;
  for (const r of [1,2,4,8]) {
    const t=G.reduce((z,y,x)=>z+sign(m,x)*sign(r,y),0)/16;
    naive+=c*c*t*t;
  }
}
assert.equal(naive,1/4);
assert.equal(nonlinear.frames[2].weights[1],"1");
console.log("6 examples PASS | G twice: unsigned W1=1/4 vs exact 1 | equal margins: J23=-1/32");

// All functions on two bits. Independent direct baseline: compare the two image sets.
let reversible=0, exact=0;
for (let code=0;code<256;code++) {
  const map=[0,1,2,3].map(i=>(code>>(2*i))&3);
  const rec=analyze({bits:2,target:"10",steps:[{name:"T",map}]});
  const disjoint=!map.slice(0,2).some(y=>map.slice(2).includes(y));
  assert.equal(rec.frames[1].score==="1",disjoint);
  if (disjoint) exact++;
  if (new Set(map).size===4) reversible++;
  records.push(rec);
}
assert.deepEqual([reversible,exact],[24,84]);
console.log("256 maps PASS | permutations=24 | exact=84 | collisions=172");

const states=Array.from({length:64},(_,i)=>i);
records.push(analyze({bits:1,target:"0",steps:[{name:"reset",map:[0,0]}]}));
records.push(analyze({bits:6,target:states.map(x=>Number(x*x%17<7)).join(""),
  steps:Array.from({length:32},(_,i)=>({name:"P"+i,map:states.map(x=>(x*(2*i+1)+i)&63)}))}));
records.push(analyze({bits:6,target:"100000",steps:[{name:"identity",map:states}]}));
assert.equal(records.at(-1).common.booleanCount,"18446744073709551616");
for (const change of [{bits:7},{bits:0},{target:"2"},{steps:[]},
  {steps:Array(33).fill(tasks[0].steps[0])},{steps:[{name:"x",map:[0]}]},
  {steps:[{name:"x",map:Array(16).fill(16)}]}]) {
  assert.throws(()=>analyze({...tasks[0],...change}));
}

const script=String.raw`
import copy, json, sys
from verify import verify
records=json.loads(sys.stdin.buffer.read().decode("utf8"))
for record in records:
    verify(record["input"], record)
bad=[
    (2, lambda c: c["frames"][2]["transfer"][2].__setitem__(3,"1/32")),
    (3, lambda c: c["frames"][1].__setitem__("collision",None)),
    (4, lambda c: c["frames"][2].__setitem__("score","1")),
    (0, lambda c: c["common"]["parityMasks"].pop()),
    (5, lambda c: c["common"].__setitem__("targetInvariant",False)),
    (1, lambda c: c["input"].__setitem__("target","0100")),
    (0, lambda c: c["frames"][1].__setitem__("extra",True)),
    (0, lambda c: c["frames"][0]["weights"].pop()),
    (0, lambda c: c["frames"][0].__setitem__("exactMask",True)),
]
for i, edit in bad:
    c=copy.deepcopy(records[i])
    edit(c)
    try:
        verify(records[i]["input"],c)
    except ValueError:
        continue
    raise AssertionError("accepted tampering")
print(f"Replay PASS | certificates={len(records)} | tampering rejected={len(bad)} | 1..6 bits, up to 32 steps")
`;
const result=spawnSync(process.env.PYTHON||(process.platform==="win32"?"python":"python3"),["-B","-c",script],{
  cwd:__dirname,encoding:"utf8",input:JSON.stringify(records),windowsHide:true
});
if (result.error) throw result.error;
assert.equal(result.status,0,result.stderr);
process.stdout.write(result.stdout);
