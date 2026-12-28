'use strict';
const {coverage,boundFlights,diagnose,hasFact,vacation,units,decode,length,validDate}=require('./rules.cjs');
const {simulate}=require('./engine.cjs');
const {verify}=require('./verify.cjs');

const protectedDate=d=>hasFact(d)||vacation(d)||d.absences?.length||d.event||d.closed||
  d.locked||d.shift||d.overtime||d.rvd||d.rvdWork||d.holiday||d.archived||d.dpReason||d.flight;
const phaseAt=(c,d)=>c.phases.find(p=>p.first<=d && p.last>=d)?.phase;
function total(s,days) {
  let n=units(s.carry)-units(s.norm);
  for (const d of days) if (!vacation(d)) n+=units(decode(d.plan).hours);
  return n/1000;
}
function routeError(s,t) {
  if (!t?.point || t.point!==s.route.point) return 'OTHER_POINT';
  if (!t.cycle || !t.name || t.handover) return 'CYCLE';
  const fs=boundFlights(t);
  if (!fs.length) return 'FLIGHTS';
  if (fs.some((f,i)=>!validDate(f.date) || !['WORK','FREE'].includes(f.phase) ||
      (i && (fs[i-1].date>=f.date || fs[i-1].phase===f.phase)))) return 'FLIGHT_DATA';
}
function rebuild(s,original,target,leave,join) {
  const route={...target,handover:{old:s.route,leave,join}};
  const next=coverage({...s,route});
  if (next.errors.length) return {error:next.errors[0]};
  if (next.phases.some(p=>p.phase==='FREE' && length(p.first,p.last)<2)) return {error:'SHORT_BREAK'};
  const days=[],changes=[];
  let flights=0;
  for (const d of s.days) {
    const date=d.date;
    const was=phaseAt(original,date),now=phaseAt(next,date);
    const isTrip=next.flights.includes(date);
    const oldTrip=d.plan==='ДП';
    if (was===now && oldTrip===isTrip) { days.push(d); continue; }
    if (date<s.editFrom || !now || protectedDate(d)) return {error:'PROTECTED_DATE',date};
    // Keep an explicitly assigned rest on an unchanged working phase. Never
    // manufacture a day/night label when a new working day must be inserted.
    const plan=isTrip?'ДП':now==='WORK'?String(s.nominal):'В';
    if (isTrip || oldTrip) flights++;
    days.push({...d,plan,limits:undefined});
    if (plan!==d.plan || isTrip) changes.push({date,before:d.plan,after:plan,was,now});
  }
  const proposed={...s,route,days};
  const problems=diagnose(proposed);
  if (problems.length) return {error:problems[0]};
  return {proposed,changes,flights};
}

// Re-read selected dates from the original two bound cycles. No plan, event,
// calendar row or permission is accepted from a proposed change.
function validateOption(s,option) {
  function check(v) {if(!v) throw Error('INVALID_ROTATION');}
  check(s.version===s.currentVersion && ['employee','revision','version','from','to','editFrom']
    .every(k=>s[k]===option[k]));
  check(!diagnose(s).length && option.initial===total(s,s.days));
  if (option.kind==='HOURS') {
    verify(s,option);
    return true;
  }
  if (option.kind==='COMBINED') {
    const {rotation,hours}=option;
    check(rotation.kind==='FLIGHTS' && hours.method && validateOption(s,rotation));
    const t=s.alternatives.find(x=>x.name===rotation.schedule && x.cycle===rotation.cycle);
    const {proposed}=rebuild(s,coverage(s),t,rotation.leave,rotation.join);
    verify(proposed,hours);
    const merged=rotation.changes.concat(hours.changes).sort((a,b)=>a.date.localeCompare(b.date));
    check(new Set(merged.map(x=>x.date)).size===merged.length &&
      JSON.stringify(merged)===JSON.stringify(option.changes));
    check(hours.initial===rotation.balance && hours.balance===option.balance &&
      ['leave','join','flights','schedule','cycle'].every(k=>rotation[k]===option[k]));
    return true;
  }
  check(option.kind==='FLIGHTS' && [10,11].includes(s.nominal) && !s.quarter);
  check(!s.days.some(d=>/^[12]\//.test(d.plan)));
  const matches=s.alternatives.filter(r=>r.name===option.schedule && r.cycle===option.cycle);
  check(matches.length===1 && !routeError(s,matches[0]));
  const {leave,join}=option;
  const route={...matches[0],handover:{old:s.route,leave,join}};
  const changes=new Map(option.changes.map(c=>[c.date,c]));
  check(changes.size===option.changes.length && changes.size>0);
  const old=boundFlights(s.route).filter(f=>f.date<leave);
  const replacement=boundFlights(matches[0]).filter(f=>f.date>=join);
  const itinerary=old.concat(replacement);
  const oldRange=coverage(s);
  let k=-1,net=units(s.carry)-units(s.norm),tripChanges=0;
  const days=s.days.map(d=>{
    while (k+1<itinerary.length && itinerary[k+1].date<=d.date) k++;
    const f=itinerary[k],trip=f?.date===d.date;
    const c=changes.get(d.date),was=phaseAt(oldRange,d.date);
    const different=was!==f?.phase || trip!==(d.plan==='ДП');
    let expected=d.plan;
    if (different) {
      check(f && d.date>=s.editFrom && !protectedDate(d));
      expected=trip?'ДП':f.phase==='WORK'?String(s.nominal):'В';
      if (trip || d.plan==='ДП') tripChanges++;
    }
    if (c) {
      check(different && c.before===d.plan && c.after===expected && c.was===was && c.now===f.phase);
      check(expected!==d.plan || trip);
      changes.delete(d.date);
    } else check(expected===d.plan && !(different && trip));
    if (!vacation(d)) net+=units(decode(expected).hours);
    return {...d,plan:expected};
  });
  const result={...s,days,route};
  check(!changes.size && tripChanges===option.flights && !diagnose(result).length);
  check(!coverage(result).phases.some(p=>p.phase==='FREE' && length(p.first,p.last)<2));
  check(net===units(option.balance) && Math.abs(net)<Math.abs(units(option.initial)));
  return true;
}

// Change the next departure or arrival, then follow exactly one agreed type.
// No synthetic breaks, combinations of two new cycles, or implicit overtime.
function compareOptions(s) {
  const hours=simulate(s);
  const result={initial:hours.initial,plan:hours.plan,norm:s.norm,carry:s.carry,local:hours,
    options:[],rejected:{},examined:0};
  const reject=(code,date)=>{
    const rec=result.rejected[code] ||= {count:0};
    rec.count++;
    if (date && !rec.date) rec.date=date;
  };
  if (hours.initial===null || !hours.initial || diagnose(s).length) return result;
  result.options=hours.options.map(p=>({...p,kind:'HOURS',editFrom:s.editFrom,flights:0}));
  if (!s.route) return result;
  if (s.quarter) { reject('QUARTER_ROUTES'); return result; }
  if (!s.alternatives?.some(t=>t.name!==s.route.name || t.cycle!==s.route.cycle)) {
    reject('NO_OTHER_TYPE'); return result;
  }
  if (![10,11].includes(s.nominal) || s.days.some(d=>/^[12]\//.test(d.plan))) {
    reject('LABELLED'); return result;
  }
  const original=coverage(s),current=boundFlights(s.route),seen=new Set();
  for (const t of s.alternatives) {
    const error=routeError(s,t);
    if (error) { reject(error); continue; }
    if (s.alternatives.filter(x=>x.name===t.name && x.cycle===t.cycle).length!==1) {
      reject('CYCLE'); continue;
    }
    if (t.name===s.route.name && t.cycle===s.route.cycle) continue;
    const choices=boundFlights(t);
    for (let i=1;i<current.length;i++) {
      const prev=current[i-1],out=current[i],next=current[i+1];
      if (out.date<s.editFrom || out.date<s.from || out.date>s.to || prev.phase===out.phase) continue;
      for (const f of choices) {
        if (f.phase!==out.phase || f.date<=prev.date || f.date<s.editFrom || f.date<s.from ||
            f.date>s.to || (next && f.date>next.date)) continue;
        result.examined++;
        const candidate=rebuild(s,original,t,out.date,f.date);
        if (candidate.error) { reject(candidate.error,candidate.date); continue; }
        const balance=total(s,candidate.proposed.days);
        if (Math.abs(balance)>=Math.abs(hours.initial)) { reject('NO_GAIN'); continue; }
        const id=JSON.stringify(candidate.changes);
        if (seen.has(id)) continue;
        seen.add(id);
        const option={employee:s.employee,revision:s.revision,version:s.version,
          from:s.from,to:s.to,editFrom:s.editFrom,kind:'FLIGHTS',schedule:t.name,
          cycle:t.cycle,leave:out.date,join:f.date,initial:hours.initial,balance,
          changes:candidate.changes,flights:candidate.flights};
        validateOption(s,option);
        result.options.push(option);
        // Only unchanged, already authorised dates can absorb a residual.
        // Neither newly created shifts nor moved flights inherit permissions.
        if (balance && candidate.proposed.days.some(d=>d.limits?.approved)) {
          const correction=simulate(candidate.proposed).options[0];
          if (correction) {
            const changes=option.changes.concat(correction.changes).sort((a,b)=>a.date.localeCompare(b.date));
            const combined={...option,kind:'COMBINED',rotation:option,hours:correction,
              balance:correction.balance,changes};
            validateOption(s,combined);
            result.options.push(combined);
          }
        }
      }
    }
  }
  result.options.sort((a,b)=>Math.abs(a.balance)-Math.abs(b.balance) ||
    a.changes.length-b.changes.length || a.flights-b.flights ||
    (a.join||'').localeCompare(b.join||''));
  return result;
}
module.exports={compareOptions,validateOption};
