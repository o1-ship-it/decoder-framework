"use strict";

const Flow = (() => {
  const range = n => Array.from({length:n}, (_,i) => i);
  const weight = n => n.toString(2).split("1").length - 1;
  const parity = n => weight(n) % 2;
  const binary = (n,bits) => n.toString(2).padStart(bits,"0");
  const sum = a => a.reduce((x,y) => x+y,0);

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }
  function validate(input) {
    check(input && Object.keys(input).sort().join(",")==="bits,steps,target",
          "输入应只含 bits、target、steps。");
    const {bits,target,steps}=input;
    check(Number.isInteger(bits) && bits>=1 && bits<=6,"位数须在 1 至 6 之间。");
    const n=2**bits;
    check(typeof target==="string" && /^[01]+$/.test(target) &&
          (target.length===bits || target.length===n),"目标须为位掩码或完整的 0/1 真值串。");
    check(Array.isArray(steps) && steps.length>=1 && steps.length<=32,"须给出 1 至 32 步。");
    for (const step of steps) {
      check(step && Object.keys(step).sort().join(",")==="map,name" &&
            typeof step.name==="string" && step.name.trim() && step.name.length<=60,
            "每步须有非空名称 name 和完整映射 map。");
      check(Array.isArray(step.map) && step.map.length===n &&
            step.map.every(v=>Number.isInteger(v) && v>=0 && v<n),
            "每步映射必须按输入顺序列出 "+n+" 个合法状态编号。");
    }
  }

  function fraction(num,den=1) {
    const n=BigInt(num), d=BigInt(den);
    let a=n<0n ? -n : n, b=d;
    while (b) [a,b]=[b,a%b];
    return d===a ? String(n/a) : String(n/a)+"/"+String(d/a);
  }

  // Connected components of the union of all transition edges.
  function invariants(states,steps,labels) {
    const parent=states.slice();
    function root(x) {
      while (parent[x]!==x) x=parent[x];
      return x;
    }
    for (const {map} of steps) {
      for (const x of states) parent[root(x)]=root(map[x]);
    }
    const groups=new Map();
    for (const x of states) {
      const r=root(x);
      if (!groups.has(r)) groups.set(r,[]);
      groups.get(r).push(x);
    }
    const parityMasks=states.slice(1).filter(m=>
      steps.every(({map})=>states.every(x=>parity((x^map[x])&m)===0)));
    const components=[...groups.values()];
    const targetInvariant=components.every(group=>group.every(x=>labels[x]===labels[group[0]]));
    return {components,booleanCount:String(1n<<BigInt(groups.size)),parityMasks,targetInvariant};
  }

  // Unnormalized transform, every operation is an exact integer sum.
  function hadamard(a) {
    const v=a.slice();
    for (let gap=1;gap<v.length;gap*=2) {
      for (let start=0;start<v.length;start+=2*gap) {
        for (let i=start;i<start+gap;i++) {
          const x=v[i], y=v[i+gap];
          v[i]=x+y;
          v[i+gap]=x-y;
        }
      }
    }
    return v;
  }

  function spectrum(states,orders,path,labels) {
    const n=states.length;
    const f=Array(n);
    for (const x of states) f[path[x]]=1-2*labels[x];
    const c=hadamard(f);
    const terms=states.filter(m=>c[m]!==0).map(m=>[m,fraction(c[m],n)]);
    const squares=orders.map(k=>sum(states.filter(m=>weight(m)===k).map(m=>c[m]**2)));
    check(sum(squares)===n*n,"平方权重校验失败");
    // Components in original input order, scaled by n for exact dot products.
    const parts=orders.map(k=>{
      const values=hadamard(c.map((v,m)=>weight(m)===k ? v : 0));
      return path.map(y=>values[y]);
    });
    return {parts,squares,terms,weights:squares.map(v=>fraction(v,n*n))};
  }

  function coupling(prev,next,n) {
    const dots=prev.parts.map(row=>next.parts.map(col=>sum(row.map((v,i)=>v*col[i]))));
    for (let k=0;k<dots.length;k++) {
      check(sum(dots[k])===prev.squares[k]*n,"来源阶行和不符");
      check(sum(dots.map(row=>row[k]))===next.squares[k]*n,"去向阶列和不符");
    }
    return dots.map(row=>row.map(v=>fraction(v,n**3)));
  }

  // Exact conditional score and a verifiable witness for loss of the target.
  function observe(states,sortedMasks,path,labels) {
    const buckets=states.map(()=>[]);
    for (const x of states) buckets[path[x]].push(x);
    let num=0n, den=1n, collision=null;
    for (const xs of buckets) {
      if (!xs.length) continue;
      const diff=BigInt(sum(xs.map(x=>1-2*labels[x])));
      const size=BigInt(xs.length);
      num=num*size+diff*diff*den;
      den*=size;
      const other=xs.find(x=>labels[x]!==labels[xs[0]]);
      if (other!==undefined && !collision) collision=[xs[0],other,path[other]];
    }
    const exactMask=collision ? null : sortedMasks.find(mask=>{
      const answers=new Map();
      for (const x of states) {
        const key=path[x]&mask;
        if (answers.has(key) && answers.get(key)!==labels[x]) return false;
        answers.set(key,labels[x]);
      }
      return true;
    });
    return {imageSize:buckets.filter(a=>a.length).length,exactMask,collision,
            score:fraction(num,den*BigInt(states.length))};
  }

  function analyze(input) {
    validate(input);
    const {bits,target,steps}=input;
    const states=range(2**bits), orders=range(bits+1);
    const masks=states.slice().sort((a,b)=>weight(a)-weight(b)||a-b);
    const labels=target.length===bits ? states.map(x=>parity(x&parseInt(target,2))) :
      Array.from(target,Number);
    let path=states.slice(), prev=null;
    const frames=[];
    for (let t=0;t<=steps.length;t++) {
      if (t) path=path.map(y=>steps[t-1].map[y]);
      const metrics=observe(states,masks,path,labels);
      let current=null;
      if (metrics.imageSize===states.length) current=spectrum(states,orders,path,labels);
      frames.push({...metrics,terms:current?.terms??null,weights:current?.weights??null,
        transfer:prev && current ? coupling(prev,current,states.length) : null});
      prev=current;
    }
    return {schema:"structure-flow/1",input,common:invariants(states,steps,labels),frames};
  }

  function fixtures() {
    const make=fn=>range(16).map(x=>fn(...[3,2,1,0].map(i=>(x>>i)&1))
      .reduce((v,b)=>2*v+b,0));
    const F=make((a,b,c,d)=>[b^c,d,a^b,b]);
    const G=make((a,b,c,d)=>[a^(b&c),b,c,d^(b&c)]);
    const E=make((a,b,c,d)=>[0,b,c,d^a]);
    const swap=(i,j)=>range(16).map(x=>x===i ? j : x===j ? i : x);
    function task(...pairs) {
      return {bits:4,target:"1000",steps:pairs.map(([name,map])=>({name,map}))};
    }
    return [
      task(["F",F],["F",F],["F",F],["F",F]),
      task(["G",G],["G",G]),
      task(["0 ↔ 8",swap(0,8)],["0 ↔ 9",swap(0,9)]),
      task(["E",E]),
      task(["G",G],["清除第二位",range(16).map(x=>x&11)]),
      {...task(["E",E]),target:"1001"}
    ];
  }
  return {analyze,fixtures,binary,weight};
})();

if (typeof module!=="undefined" && module.exports) {
  module.exports=Flow;
  if (require.main===module) {
    const fs=require("node:fs");
    try {
      const args=process.argv.slice(2);
      if (args.length!==2) throw new Error("node flow.js input.json output.json");
      const input=JSON.parse(fs.readFileSync(args[0],"utf8").replace(/^\uFEFF/,""));
      const cert=Flow.analyze(input);
      fs.writeFileSync(args[1], JSON.stringify(cert,null,2)+"\n",{flag:"wx"});
      const last=cert.frames.at(-1);
      console.log("OK | steps="+input.steps.length+" | score="+last.score+
                  " | exact="+(last.collision===null)+" | common="+cert.common.booleanCount);
    } catch(e) {
      console.error(e.message);
      process.exitCode=1;
    }
  }
}
