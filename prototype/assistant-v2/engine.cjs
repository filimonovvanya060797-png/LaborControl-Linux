'use strict';

const {decode, units, vacation, diagnose, hasFact} = require('./rules.cjs');
const {verify} = require('./verify.cjs');

function protect(d, prev, s) {
  if (d.date<s.editFrom || d.archived) return 'PAST';
  if (hasFact(d)) return 'FACT';
  if (d.locked || d.closed) return 'CLOSED';
  if (vacation(d) || d.absences?.length) return 'ABSENCE';
  if (d.event || d.rvd || d.overtime || d.shift || d.holiday || d.flight ||
      d.dpReason || prev==='ДП') return 'PROTECTED';
  if (d.plan==='В' || d.plan==='ДП') return 'REST';
  if (d.limits?.approved!==true) return 'NO_LIMITS';
  return null;
}

// Each capacity is expressed in whole steps of the same size, so the sum
// is an attainable upper bound. Largest capacities first minimize touched days.
function allocate(pool, target, spread) {
  let left=target;
  const amounts=[];
  if (!spread) {
    for (const row of pool) {
      const n=Math.min(left,row.cap);
      amounts.push(n); left-=n;
      if (!left) break;
    }
  } else {
    // Water filling minimizes the largest per-day adjustment. Removing
    // saturated small capacities first avoids loops over individual minutes.
    for (let i=pool.length-1;i>=0;i--) {
      const n=Math.min(pool[i].cap,Math.floor(left/(i+1)));
      amounts[i]=n; left-=n;
    }
  }
  return amounts;
}

function simulate(s) {
  const details=[], issues=diagnose(s,details);
  const out={issues,details,excluded:{},options:[],initial:null,residual:null,capacity:0};
  if (issues.includes('PERIOD') || issues.includes('PLAN') || !Array.isArray(s.days)) return out;
  const step=units(s.step);
  if (step<=0 || s.carry<0 || s.norm<0) throw Error('INPUT');
  const rows=s.days.map(d=>({...decode(d.plan),day:d}));
  const plan=rows.reduce((t,r)=>t+(vacation(r.day)?0:units(r.hours)),0);
  const b=plan+units(s.carry)-units(s.norm);
  out.initial=out.residual=b/1000;
  out.plan=plan/1000;
  // The card already requires a new point. Compute the original totals, but
  // only propose hour changes after a compatible handover has been checked.
  if (issues.length || !b || (s.transfer && !s.route?.handover)) return out;
  const sign=-Math.sign(b), pool=[];
  function skip(key) { out.excluded[key]=(out.excluded[key]||0)+1; }
  for (const [i,row] of rows.entries()) {
    const d=row.day;
    const why=protect(d,i?s.days[i-1].plan:s.previousPlan,s);
    if (why) { skip(why); continue; }
    const lo=units(d.limits.min), hi=units(d.limits.max), h=units(row.hours);
    if (lo<1000 || hi>(s.quarter?10000:11000) || lo>h || hi<h) {
      issues.push('LIMITS');
      return out;
    }
    const cap=Math.floor((b>0?h-lo:hi-h)/step);
    if (cap) pool.push({...row,cap});
    else skip('AT_LIMIT');
  }
  pool.sort((a,b)=>b.cap-a.cap || a.day.date.localeCompare(b.day.date));
  const capacity=pool.reduce((a,r)=>a+r.cap,0);
  const target=Math.min(capacity,Math.floor(Math.abs(b)/step));
  out.capacity=capacity*step/1000;
  if (!target) {
    issues.push(capacity?'STEP':'NO_CAPACITY');
    return out;
  }
  out.residual=(b+sign*target*step)/1000;
  if (out.residual) out.reason=target===capacity?'CAPACITY':'STEP';
  for (const spread of [false,true]) {
    const changes=[];
    for (const [i,n] of allocate(pool,target,spread).entries()) {
      if (!n) continue;
      const {day, prefix, hours}=pool[i];
      changes.push({date:day.date,before:day.plan,after:prefix+((units(hours)+n*sign*step)/1000)});
    }
    changes.sort((a,b)=>a.date.localeCompare(b.date));
    if (spread && JSON.stringify(changes)===JSON.stringify(out.options[0].changes)) continue;
    const option={
      employee:s.employee,revision:s.revision,version:s.version,from:s.from,to:s.to,
      method:spread?'DISTRIBUTE':'MIN_EDITS', initial:out.initial,balance:out.residual,changes
    };
    verify(s,option);
    out.options.push(option);
  }
  return out;
}

module.exports={simulate};
