'use strict';
const {performance}=require('node:perf_hooks');
const assert=require('node:assert/strict');
const {sample,withBalance}=require('./fixtures.cjs');
const {simulate}=require('./engine.cjs');

// Measures in-memory calculation and validation only, not UI, I/O or startup.
function annual(i) {
  const s=sample(365,'2026-01-01');
  s.employee='TEST-'+i;
  s.revision=i%3+1;
  s.editFrom='2026-07-01';
  for (const [j,d] of s.days.entries()) {
    if (j<180) d.fact=d.plan;
    else if (j%17===0) d.closed=true;
    else if (j%13===0) d.rvd=true;
    else if (j>=223 && j<=229) d.absences=[{type:'VACATION',basis:'TEST'}];
  }
  return withBalance(s,[-55,3,-33,55,0.4,-8,0][i%7]);
}
const repeat=Number(process.argv[2]||5);
assert.ok(Number.isInteger(repeat) && repeat>=1);
for (const n of [1,50,100,300,450,700,1000]) {
  const inputs=Array.from({length:n},(_,i)=>annual(i));
  const times=[];
  function batch() {
    for(const s of inputs) {
      const o=simulate(s);
      assert.equal(o.residual,0);
      assert.equal(o.issues.length,0);
      assert.equal(o.initial===0,!o.options.length);
    }
  }
  batch();
  const cpu=process.cpuUsage();
  for(let i=0;i<repeat;i++) {
    const start=performance.now();
    batch();
    times.push(performance.now()-start);
  }
  const elapsed=process.cpuUsage(cpu);
  times.sort((a,b)=>a-b);
  const pct=p=>Number(times[Math.ceil(repeat*p)-1].toFixed(2));
  console.log(JSON.stringify({n,repeat,median_ms:pct(0.5),p95_ms:pct(0.95),
    cpu_ms:Math.round((elapsed.user+elapsed.system)/1000/repeat),
    process_peak_rss_kib:process.resourceUsage().maxRSS}));
}
