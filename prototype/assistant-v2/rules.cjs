'use strict';

// This module works on one employee and one bounded revision. Dates are local
// calendar keys, never timestamps from a timesheet.
const DAY = 86400000;
function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}
const add = (date, n) => new Date(Date.parse(date) + DAY*n).toISOString().slice(0,10);
const length = (a,b) => (Date.parse(b)-Date.parse(a))/DAY+1;
function units(h) {
  if (!Number.isFinite(h) || Math.abs(h)>100000 ||
      Math.abs(h*1000 - Math.round(h*1000)) > 1e-6) throw Error('HOURS');
  return Math.round(h*1000);
}
function decode(code) {
  if (['В','ДП','ОТ'].includes(code)) return {prefix:'', hours:0};
  const match = /^(1\/|2\/)?(\d+(?:[.,]\d{1,3})?)$/.exec(code);
  if (!match) throw Error('PLAN');
  const hours = Number(match[2].replace(',','.'));
  if (hours <= 0 || hours > 11) throw Error('PLAN');
  return {prefix:match[1] || '', hours};
}
const hasFact = d => (d.fact != null && d.fact !== '') || (d.factHours != null && d.factHours !== '');
const worked = (fact,hours) => Number(hours)>0 ||
  /^(?:[12]\/)?(?:[1-9]\d*(?:[.,]\d+)?|0[.,]\d*[1-9]\d*)$/.test(String(fact??'').trim());
const vacation = d => d.plan === 'ОТ' || d.absences?.some(a => a.type === 'VACATION');
function phaseCheck(s, first, last) {
  if (!validDate(first) || !validDate(last)) return 'PHASE_DATES';
  const count = length(first,last);
  if (!Number.isInteger(count) || count < 4) return 'SHORT_PHASE';
  if (count <= 60) return null;
  const ok = s.approvals?.some(p => p.employee === s.employee && p.revision === s.revision &&
    p.first === first && p.last === last && p.days === count && p.confirmed === true &&
    (count <= 90 || (typeof p.reason === 'string' && p.reason.trim().length > 0)));
  return ok ? null : count <= 90 ? 'TECHNICIAN' : 'TECHNICIAN_REASON';
}

function boundFlights(route) {
  return (route.flights || []).filter(f=>f.approved===true && f.point===route.point &&
    f.cycle===route.cycle).sort((a,b)=>a.date.localeCompare(b.date));
}

// A clipped request does not shorten a whole phase. A final flight covers
// at most 28 days. Days outside coverage stay explicitly unknown.
function coverage(s) {
  const result = {flights:[], phases:[], missing:[], errors:[], blocked:[]};
  const r = s.route;
  if (!r?.point || !r?.cycle) result.errors.push('CYCLE');
  else {
    let fs=boundFlights(r);
    // One explicit handover, not the union of two cycles. Keep the provenance
    // of every flight. The new date replaces the old trip in the same direction.
    if (r.handover) {
      const {old,leave,join}=r.handover;
      const before=boundFlights(old);
      const oldTrip=before.find(f=>f.date===leave), newTrip=fs.find(f=>f.date===join);
      const allowedPoint=s.transfer?
        old.point===s.transfer.from && r.point===s.transfer.to && r.point===s.cardPoint &&
        old.point!==r.point && !old.individual && !r.individual &&
        before.find(f=>f.date>=s.editFrom)?.date===leave:
        old.point===r.point;
      if (!allowedPoint || !old.cycle || old.handover || !oldTrip || !newTrip ||
          oldTrip.phase!==newTrip.phase || leave<s.editFrom || join<s.editFrom ||
          leave>s.to || join>s.to) {
        result.errors.push('HANDOVER');
        return result;
      }
      const prefix=before.filter(f=>f.date<leave);
      if (!prefix.length || prefix.at(-1).date>=join || prefix.at(-1).phase===newTrip.phase ||
          (before[prefix.length+1] && join>before[prefix.length+1].date)) {
        result.errors.push('HANDOVER');
        return result;
      }
      fs=prefix.concat(fs.filter(f=>f.date>=join));
    }
    if (s.fixedBefore && !(s.fixedBefore<=s.editFrom && s.fixedBefore===fs[0]?.date &&
        s.days.filter(d=>d.date<s.fixedBefore).every(d=>d.plan==='В'))) result.errors.push('COVERAGE');
    if (!fs.length) result.errors.push('FLIGHTS');
    if (fs.some((f,i)=>!validDate(f.date) || !['WORK','FREE'].includes(f.phase) ||
        (i && fs[i-1].date === f.date))) {
      result.errors.push('FLIGHT_DATA');
      return result;
    }
    for (const [i,f] of fs.entries()) {
      const first = f.date, last = fs[i+1] ? add(fs[i+1].date,-1) : add(first,27);
      if (first<s.from && last>=add(s.from,-1)) result.previousPhase=f.phase;
      if (first > s.to || last < s.from) continue;
      if (first >= s.from) result.flights.push(first);
      result.phases.push({first,last,phase:f.phase});
      // A repeated WORK marker cannot reset the phase counter. Check the
      // complete span, including adjacent parts outside the requested window.
      if (f.phase === 'WORK' && (i===0 || fs[i-1].phase!=='WORK' || first<=s.from)) {
        let start=i, end=i;
        while (fs[start-1]?.phase==='WORK') start--;
        while (fs[end+1]?.phase==='WORK') end++;
        const until=fs[end+1]?add(fs[end+1].date,-1):add(fs[end].date,27);
        const error=phaseCheck(s,fs[start].date,until);
        if (error) {
          result.errors.push(error);
          result.blocked.push({code:error,first:fs[start].date,last:until});
        }
      }
    }
  }
  for (let d=s.from; d<=s.to; d=add(d,1)) {
    // Earlier fixed days retain their original contribution to the totals.
    // They never supply an invented flight or a departure date.
    if (s.fixedBefore && d<s.fixedBefore && s.fixedBefore<=s.editFrom &&
        result.phases[0]?.first===s.fixedBefore) continue;
    if (!result.phases.some(p=>p.first<=d && p.last>=d)) result.missing.push(d);
  }
  if (result.missing.length) result.errors.push('COVERAGE');
  return result;
}

// Preliminary screen only. This never changes the plan or authorizes overtime.
function overtime(d, request) {
  if (request.hours === 0) return 'NONE';
  if (hasFact(d)) return 'FACT';
  if (d.locked || d.closed || d.event || d.rvd || vacation(d) || d.absences?.length ||
      !decode(d.plan).hours) return 'PROTECTED';
  if (request.date !== d.date || !d.column || request.column !== d.column) return 'COLUMN';
  if (!request.approved || !request.basis?.trim()) return 'BASIS';
  if (units(request.hours)<0 || units(decode(d.plan).hours)+units(request.hours)>11000) return 'LIMIT';
  return 'REVIEW';
}

// Calendar keys only. Keep at most one axis, no employee data.
let axis={};
function calendarKeys(s) {
  if (axis.first!==s.from || axis.last!==s.to) {
    axis={first:s.from,last:s.to,dates:Array.from({length:s.days.length+1},(_,i)=>add(s.from,i))};
  }
  return axis.dates;
}

function diagnose(s,details=[]) {
  const scopeMissing=!s.employee || !s.revision || !s.version;
  if (![s.start,s.from,s.to,s.end,s.editFrom].every(validDate) ||
      !(s.start<=s.from && s.from<=s.to && s.to<=s.end) ||
      !Array.isArray(s.days) || s.days.length!==length(s.from,s.to)) return ['PERIOD'];
  const issues = new Set(), dates=calendarKeys(s);
  if (scopeMissing) issues.add('SCOPE');
  function flag(code,first,last=first) {
    issues.add(code);
    details.push({code,first,last});
  }
  if (s.carry !== 0 && (!validDate(s.control) || s.control<s.start || s.control>=s.from ||
      s.carryConfirmed !== true)) issues.add('CARRY');
  if (s.version !== s.currentVersion) issues.add('STALE');
  const flights = s.route && coverage(s);
  const flightDates = new Set(flights?.flights);
  for (const e of flights?.errors || []) {
    if (e!=='COVERAGE') { issues.add(e); continue; }
    if (!flights.missing.length) issues.add('COVERAGE');
    let first=flights.missing[0];
    for (const [i,date] of flights.missing.entries()) {
      if (add(date,1)!==flights.missing[i+1]) {
        flag(e,first,date);
        first=flights.missing[i+1];
      }
    }
  }
  if (flights?.blocked.length) details.push(...flights.blocked);
  // Phases must come from the original roster, never inferred from an inserted В/ДП.
  for (const p of s.phases || []) {
    const error = phaseCheck(s,p.first,p.last);
    if (error) flag(error,p.first,p.last);
  }
  // В supplies rest but does not erase the last shift or a flight in the gap.
  // Only an outbound FREE and a return WORK in the bound flight cycle
  // separate rotations. A lone ДП cannot start a new shift pattern.
  const phaseStart=new Map((flights?.phases || []).map(p=>[p.first,p.phase]));
  let shift=/^([12])\//.exec(s.previousPlan)?.[1] || s.previousShift;
  let shiftDate=s.previousShiftDate || add(s.from,-1);
  let rest=s.previousPlan==='В';
  let flight=s.previousPlan==='ДП' || !!s.previousFlightSinceShift;
  let away=flight && flights?.previousPhase==='FREE';
  let streak=s.previousWorkDays || 0;
  let month = '', rests = 0, count = 0, hidden = 0;
  for (const [i,d] of s.days.entries()) {
    if (d.date !== dates[i]) return ['PERIOD'];
    if (typeof d.plan!=='string' || !d.plan) {
      flag('PLAN',d.date);
      return [...issues];
    }
    let hours;
    try { hours=decode(d.plan).hours; } catch { flag('PLAN',d.date); return [...issues]; }
    if (d.calendar !== true) flag('CALENDAR',d.date);
    if (d.absences?.length>1) flag('OVERLAP',d.date);
    for (const a of d.absences || []) {
      if (!a.basis?.trim()) issues.add('BASIS');
      if (a.type !== 'VACATION') issues.add('FORMULA');
    }
    if (d.plan==='ДП' && !flightDates.has(d.date)) flag('UNVERIFIED_DP',d.date);
    if (flights && !vacation(d)) {
      const phase=flights.phases.find(p=>p.first<=d.date && d.date<=p.last);
      if (flightDates.has(d.date) && d.plan!=='ДП') issues.add('FLIGHT_PLAN');
      if (phase?.phase==='FREE' && hours>0) flag('FREE_WORK',d.date);
    }
    // A recorded job during an apparent break needs a technician's review.
    if ((d.plan==='В' || d.plan==='ДП') && (d.rvdWork || worked(d.fact,d.factHours))) flag('ACTUAL_REVIEW',d.date);
    if (d.plan==='ДП') {
      flight=true;
      const phase=phaseStart.get(d.date);
      if (phase==='FREE') away=true;
      if (phase==='WORK' && away) {
        shift=null;
        rest=flight=away=false;
      }
    } else if (d.plan==='В') {
      rest=true;
    } else if (d.plan.startsWith('1/') || d.plan.startsWith('2/')) {
      const next=d.plan[0];
      if (shift && shift!==next) {
        if (flight) flag('SHIFT_FLIGHT',shiftDate,d.date);
        else if (shift==='1' && !rest) flag('DAY_NIGHT',shiftDate,d.date);
      }
      shift=next;
      shiftDate=d.date;
      rest=flight=away=false;
    }
    if (s.quarter) {
      streak = !vacation(d) && hours ? streak+1 : 0;
      if (streak>6 || hours>10) flag('QUARTER',d.date);
    }
    if (month!==d.date.slice(0,7)) {
      month=d.date.slice(0,7); count=rests=hidden=0;
    }
    count++;
    if (d.plan==='В' || d.plan==='ДП') rests++;
    // A legacy ОТ cell has lost its underlying plan. With an actual overlay
    // we still see the original В/ДП above. Never invent rest under ОТ.
    if (d.plan==='ОТ') hidden++;
    if (dates[i+1].slice(0,7)!==month && count===Number(d.date.slice(8)) && rests<4)
      flag(rests+hidden<4?'REST4':'REST_UNKNOWN',month+'-01',d.date);
  }
  return [...issues];
}

module.exports={validDate,add,length,units,decode,hasFact,worked,vacation,phaseCheck,boundFlights,coverage,overtime,diagnose};
