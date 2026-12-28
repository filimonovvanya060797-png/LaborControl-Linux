'use strict';

// Reconstruct the balance from the source days and a sparse proposal.
// No access to search, ranking, capacities or cached totals.
const {diagnose, units} = require('./rules.cjs');

function verify(s, proposal) {
  function check(test, reason) { if (!test) throw Error(reason); }
  check(!diagnose(s).length, 'SOURCE');
  for (const key of ['employee','revision','version','from','to']) {
    check(proposal[key] === s[key], 'STALE');
  }
  const changes = new Map();
  for (const c of proposal.changes) {
    check(Object.keys(c).sort().join(',') === 'after,before,date', 'FIELDS');
    check(!changes.has(c.date), 'DUPLICATE');
    changes.set(c.date,c);
  }
  check(changes.size>0, 'EMPTY');
  const step = units(s.step);
  check(step>0 && s.norm>=0 && s.carry>=0, 'INPUT');
  const read = code => {
    const m = /^([12]\/)?(\d+(?:[.,]\d{1,3})?)$/.exec(code);
    check(m, 'CODE');
    const t = units(Number(m[2].replace(',','.')));
    check(t>0 && t<=11000, 'HOURS');
    return [m[1],t];
  };
  let before=units(s.carry)-units(s.norm), after=before;
  const deltas=[];
  for (const [i,d] of s.days.entries()) {
    const c=changes.get(d.date);
    if (['В','ДП','ОТ'].includes(d.plan) || d.absences?.length) {
      check(!c,'ABSENCE_OR_REST');
      continue;
    }
    const [prefix,h] = read(d.plan);
    before+=h;
    if (!c) { after+=h; continue; }
    check(c.before===d.plan && d.date>=s.editFrom, 'STALE');
    check([d.fact,d.factHours].every(v=>v==null || v==='') &&
      !d.locked && !d.closed && !d.shift && !d.rvd && !d.event && !d.holiday &&
      !d.dpReason && !d.flight && !d.overtime && !d.archived, 'PROTECTED');
    check((i ? s.days[i-1].plan : s.previousPlan)!=='ДП', 'AFTER_DP');
    check(d.limits?.approved===true, 'PERMISSION');
    const [target,newH] = read(c.after);
    const lo=units(d.limits.min), hi=units(d.limits.max);
    check(prefix===target && lo>=1000 && hi<=(s.quarter?10000:11000) &&
      lo<=h && h<=hi && lo<=newH && newH<=hi && newH!==h && (newH-h)%step===0,'BOUNDS');
    deltas.push(newH-h);
    after+=newH;
    changes.delete(d.date);
  }
  check(!changes.size,'OUTSIDE');
  check(units(proposal.initial)===before && units(proposal.balance)===after,'TOTALS');
  check(before!==0 && deltas.every(d=>Math.sign(d)===-Math.sign(before)) &&
    (after===0 || Math.sign(after)===Math.sign(before)), 'DIRECTION');
  return true;
}
module.exports={verify};
