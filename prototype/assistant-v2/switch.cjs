'use strict';
const {validDate,diagnose,hasFact,vacation,decode,units}=require('./rules.cjs');

// A separate what-if check. A different prefix never closes an hours gap.
// Require an explicit block of existing labelled shifts in one rotation.
function checkSwitch(s,{first,last,shift}) {
  if(!validDate(first)||!validDate(last)||first>last||first<s.editFrom||last>s.to ||
      !['1','2'].includes(shift)) return {code:'SWITCH_RANGE'};
  const details=[];
  const problems=diagnose(s,details);
  if(problems.length) return {code:problems[0],...details.find(d=>d.code===problems[0])};
  const changes=[],days=[];
  let before=units(s.carry)-units(s.norm),after=before;
  for(const d of s.days) {
    let plan=d.plan;
    if(d.date>=first && d.date<=last) {
      if(d.plan==='ДП') return {code:'SWITCH_DP',first:d.date};
      if(vacation(d)||hasFact(d)||d.event||d.rvd||d.rvdWork||d.closed||d.locked||
         d.archived||d.overtime||d.shift||d.dpReason||d.flight||d.holiday||d.absences?.length)
        return {code:'PROTECTED_DATE',first:d.date};
      if(!/^[12]\//.test(d.plan)) return {code:'SWITCH_LABEL',first:d.date};
      plan=shift+d.plan.slice(1);
      if(plan!==d.plan) changes.push({date:d.date,before:d.plan,after:plan});
    }
    days.push(plan===d.plan?d:{...d,plan});
    if(!vacation(d)) {
      before+=units(decode(d.plan).hours);
      after+=units(decode(plan).hours);
    }
  }
  if(!changes.length) return {code:'SWITCH_SAME'};
  const faults=diagnose({...s,days},details);
  if(faults.length) return {code:faults[0],...details.find(x=>x.code===faults[0])};
  if(before!==after) throw Error('METRICS');
  return {changes,balance:after/1000};
}
module.exports={checkSwitch};
