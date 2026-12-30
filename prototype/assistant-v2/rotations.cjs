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
  if (!t?.point || t.point!==(s.transfer?.to??s.route.point) ||
      (s.cardPoint!==undefined && t.point!==s.cardPoint)) return 'OTHER_POINT';
  if (!t.cycle || !t.name || t.handover) return 'CYCLE';
  const fs=boundFlights(t);
  if (!fs.length) return 'FLIGHTS';
  if (fs.some((f,i)=>!validDate(f.date) || !['WORK','FREE'].includes(f.phase) ||
      (i && (fs[i-1].date>=f.date || fs[i-1].phase===f.phase)))) return 'FLIGHT_DATA';
}
// An individual assignment stays an individual assignment. The common
// schedule only supplies one matching slot and never replaces the other trips.
function destination(s,target,leave,join) {
  if (!s.route.individual) return target;
  if (!s.moveIndividual || s.route.employee!==s.employee || join===leave) return null;
  const current=boundFlights(s.route),i=current.findIndex(f=>f.date===leave);
  if (i<=0 || current[i-1].date>=join || (current[i+1] && join>=current[i+1].date)) return null;
  if (!boundFlights(target).some(f=>f.date===join && f.phase===current[i].phase)) return null;
  return {...s.route,flights:current.map((f,j)=>i===j?{...f,date:join}:f)};
}

function assignment(s,original,next) {
  const labelled=s.days.some(d=>/^[12]\//.test(d.plan));
  if (!labelled && !['1','2'].includes(s.newShift)) return ()=>String(s.nominal);
  if (['1','2'].includes(s.newShift)) return ()=>s.newShift+'/'+s.nominal;
  if (s.newShift!=='auto') return ()=>null;
  // Only look at retained work in this exact rotation. Never use a shift
  // from the other side of a departure, or read a day/night flag from facts.
  const anchors=s.days.filter(d=>/^[12]\//.test(d.plan) && !vacation(d) &&
    phaseAt(original,d.date)==='WORK' && phaseAt(next,d.date)==='WORK' &&
    !next.flights.includes(d.date));
  return date=>{
    const phase=next.phases.find(p=>p.phase==='WORK' && p.first<=date && date<=p.last);
    if(!phase) return null;
    const retained=anchors.filter(d=>d.date>=phase.first && d.date<=phase.last);
    const left=retained.findLast(d=>d.date<date),right=retained.find(d=>d.date>date);
    if (!left && !right || left && right && left.plan[0]!==right.plan[0]) return null;
    return (left||right).plan[0]+'/'+s.nominal;
  };
}

function rebuild(s,original,target,leave,join) {
  const selected=destination(s,target,leave,join);
  if(!selected) return {error:'HANDOVER'};
  const route={...selected,handover:{old:s.route,leave,join}};
  const next=coverage({...s,route});
  if (next.errors.length) return {error:next.errors[0],date:next.blocked[0]?.first,last:next.blocked[0]?.last};
  if (next.phases.some(p=>p.phase==='FREE' && length(p.first,p.last)<2)) return {error:'SHORT_BREAK'};
  const days=[],changes=[],shift=assignment(s,original,next);
  let flights=0;
  for (const d of s.days) {
    const date=d.date;
    const was=phaseAt(original,date),now=phaseAt(next,date);
    const isTrip=next.flights.includes(date);
    const oldTrip=d.plan==='ДП';
    if (was===now && oldTrip===isTrip && !(s.transfer && isTrip && date>=join)) { days.push(d); continue; }
    if (date<s.editFrom || !now || protectedDate(d)) return {error:'PROTECTED_DATE',date};
    const plan=isTrip?'ДП':now==='WORK'?shift(date):'В';
    if(!plan) return {error:'NEED_SHIFT',date};
    if (isTrip || oldTrip) flights++;
    days.push({...d,plan,limits:undefined});
    if (plan!==d.plan || isTrip) changes.push({date,before:d.plan,after:plan,was,now});
  }
  const proposed={...s,route,days};
  const details=[],problems=diagnose(proposed,details);
  if (problems.length) return {error:problems[0],date:details.find(x=>x.code===problems[0])?.last};
  return {proposed,changes,flights};
}

// Re-read selected dates from the original two bound cycles. No plan, event,
// calendar row or permission is accepted from a proposed change.
function validateOption(s,option) {
  function check(v) {if(!v) throw Error('INVALID_ROTATION');}
  check(s.version===s.currentVersion && ['employee','revision','version','from','to','editFrom']
    .every(k=>s[k]===option[k]));
  check(!diagnose(s).length && option.initial===total(s,s.days));
  check(option.fromPoint===s.transfer?.from && option.toPoint===s.transfer?.to);
  if (option.kind==='HOURS') {
    check(!s.transfer);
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
      ['leave','join','flights','schedule','cycle','individual','newShift'].every(k=>rotation[k]===option[k]));
    return true;
  }
  check(option.kind==='FLIGHTS' && [10,11].includes(s.nominal) && !s.quarter);
  check(!!s.route?.individual===option.individual && s.newShift===option.newShift);
  check(!s.days.some(d=>/^[12]\//.test(d.plan)) || ['1','2','auto'].includes(s.newShift));
  const matches=s.alternatives.filter(r=>r.name===option.schedule && r.cycle===option.cycle);
  check(matches.length===1 && !routeError(s,matches[0]));
  const {leave,join}=option;
  const selected=destination(s,matches[0],leave,join);
  check(selected && !routeError(s,selected));
  const route={...selected,handover:{old:s.route,leave,join}};
  const changes=new Map(option.changes.map(c=>[c.date,c]));
  check(changes.size===option.changes.length && changes.size>0);
  const old=boundFlights(s.route).filter(f=>f.date<leave);
  const replacement=boundFlights(selected).filter(f=>f.date>=join);
  const itinerary=old.concat(replacement);
  if(s.route.individual) {
    const original=boundFlights(s.route);
    check(itinerary.length===original.length && itinerary.every((f,i)=>
      f.phase===original[i].phase && f.date===(original[i].date===leave?join:original[i].date)));
  }
  const oldRange=coverage(s),newRange=coverage({...s,route});
  const shift=assignment(s,oldRange,newRange);
  let k=-1,net=units(s.carry)-units(s.norm),tripChanges=0;
  const days=s.days.map(d=>{
    while (k+1<itinerary.length && itinerary[k+1].date<=d.date) k++;
    const f=itinerary[k],trip=f?.date===d.date;
    const c=changes.get(d.date),was=phaseAt(oldRange,d.date);
    const different=was!==f?.phase || trip!==(d.plan==='ДП') || !!(s.transfer && trip && d.date>=join);
    let expected=d.plan;
    if (different) {
      check(f && d.date>=s.editFrom && !protectedDate(d));
      expected=trip?'ДП':f.phase==='WORK'?shift(d.date):'В';
      check(expected);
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
  check(net===units(option.balance) && (s.transfer || Math.abs(net)<Math.abs(units(option.initial))));
  return true;
}

// Change the next departure or arrival, then follow exactly one agreed type.
// No synthetic breaks, combinations of two new cycles, or implicit overtime.
function compareOptions(s) {
  const hours=simulate(s);
  const result={initial:hours.initial,plan:hours.plan,norm:s.norm,carry:s.carry,local:hours,
    options:[],rejected:{},examined:0};
  const reject=(code,date,last)=>{
    const rec=result.rejected[code] ||= {count:0};
    rec.count++;
    if (date && !rec.date) {rec.date=date;if(last) rec.last=last;}
  };
  if (hours.initial===null || (!hours.initial && !s.transfer) || diagnose(s).length) return result;
  result.options=hours.options.map(p=>({...p,kind:'HOURS',editFrom:s.editFrom,flights:0}));
  if (!s.route) return result;
  if (s.quarter) { reject('QUARTER_ROUTES'); return result; }
  if (s.route.individual && !s.moveIndividual) { reject('PERSONAL_FIXED');return result; }
  if (!s.transfer && !s.alternatives?.some(t=>t.name!==s.route.name || t.cycle!==s.route.cycle)) {
    reject('NO_OTHER_TYPE'); return result;
  }
  if (![10,11].includes(s.nominal) || (!s.newShift && s.days.some(d=>/^[12]\//.test(d.plan)))) {
    reject('LABELLED'); return result;
  }
  const original=coverage(s),current=boundFlights(s.route),seen=new Set();
  const start=s.transfer ? current.findIndex(f=>f.date>=s.editFrom && f.date<=s.to) : 1;
  if (start<=0) {
    reject(start===0?'POINT_ANCHOR':'POINT_NO_NEXT');
    return result;
  }
  const end=s.transfer ? start+1 : current.length;
  for (const t of s.alternatives) {
    const error=routeError(s,t);
    if (error) { reject(error); continue; }
    if (s.alternatives.filter(x=>x.name===t.name && x.cycle===t.cycle).length!==1) {
      reject('CYCLE'); continue;
    }
    if (!s.transfer && t.name===s.route.name && t.cycle===s.route.cycle) continue;
    const choices=boundFlights(t);
    for (let i=start;i<end;i++) {
      const prev=current[i-1],out=current[i],next=current[i+1];
      if (out.date<s.editFrom || out.date<s.from || out.date>s.to || prev.phase===out.phase) continue;
      for (const f of choices) {
        if (f.phase!==out.phase || f.date<=prev.date || f.date<s.editFrom || f.date<s.from ||
            f.date>s.to || (next && f.date>next.date) ||
            (s.route.individual && (f.date===out.date || f.date===next?.date))) continue;
        result.examined++;
        const candidate=rebuild(s,original,t,out.date,f.date);
        if (candidate.error) { reject(candidate.error,candidate.date,candidate.last); continue; }
        const balance=total(s,candidate.proposed.days);
        if (!s.transfer && Math.abs(balance)>=Math.abs(hours.initial)) { reject('NO_GAIN'); continue; }
        const id=JSON.stringify(candidate.changes);
        if (seen.has(id)) continue;
        seen.add(id);
        const option={employee:s.employee,revision:s.revision,version:s.version,
          from:s.from,to:s.to,editFrom:s.editFrom,kind:'FLIGHTS',schedule:t.name,
          cycle:t.cycle,leave:out.date,join:f.date,initial:hours.initial,balance,
          ...(s.transfer?{fromPoint:s.transfer.from,toPoint:s.transfer.to}:{}),
          individual:!!s.route.individual,newShift:s.newShift,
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
  if(s.transfer && !result.examined) reject('POINT_FLIGHTS');
  result.options.sort(rankOptions);
  return result;
}
function rankOptions(a,b) {
  return Math.abs(a.balance)-Math.abs(b.balance) ||
    a.changes.length-b.changes.length || a.flights-b.flights ||
    (a.join||'').localeCompare(b.join||'');
}
module.exports={compareOptions,validateOption,rankOptions};
