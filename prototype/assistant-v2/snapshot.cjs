'use strict';
const {units,decode,add}=require('./rules.cjs');

// Boundary for a caller that has selected the active revision using R11.
// This is NOT a raw database importer. Inputs are already scoped to active
// records (including cancellation handling), per-employee and per-revision.
// A regular plan with no limit entry is read-only.
function snapshot({employee:e, revision, version, currentVersion, metrics:m, calendar,
  rows, events, activeRVD, allowed, editFrom, step, route, approvals, phases, previous}) {
  if (!e?.tab_no || !e.id || !revision || !version || !currentVersion || !m ||
      ![calendar,rows,events,activeRVD].every(Array.isArray)) throw Error('INPUT');
  if (m.from < e.hire_date || (e.fire_date && m.to>e.fire_date) ||
      (e.probation && e.probation_end && m.from<=e.probation_end && m.to>e.probation_end))
    throw Error('EMPLOYMENT');
  const index=new Map();
  for (const row of calendar) {
    if (index.has(row.date)) throw Error('DUPLICATE_CALENDAR');
    index.set(row.date,row);
  }
  const own=a=>a.filter(r=>r.employee_id===e.id);
  const eventRows=own(events), rvd=own(activeRVD);
  const between=(r,date)=>r.date_from<=date && date<=r.date_to;
  const byDate=own(rows).filter(r=>r.date>=m.from && r.date<=m.to)
    .sort((a,b)=>a.date.localeCompare(b.date));
  let net=0;
  const days=byDate.map(r=>{
    const date=r.date, cal=index.get(date);
    if (r.revision_id!=null && r.revision_id!==revision) throw Error('REVISION');
    if (typeof r.plan!=='string' || units(r.plan_hours)!==units(decode(r.plan).hours))
      throw Error('PLAN_MISMATCH');
    const onDay=eventRows.filter(x=>between(x,date));
    const absences=onDay.filter(x=>x.event_type==='VACATION' || x.absence===true)
      .map(x=>({type:x.event_type,basis:x.id?String(x.id):x.source_code}));
    if (!absences.some(x=>x.type==='VACATION')) net+=units(r.plan_hours);
    return {
      date,plan:r.plan,calendar:Number.isFinite(cal?.norm_hours) && cal.norm_hours>=0,
      holiday:cal?.day_type==='HOLIDAY',fact:r.fact,factHours:r.fact_hours,shift:r.shift,
      locked:r.locked,closed:r.closed,archived:r.archived,dpReason:r.dp_reason,
      overtime:r.overtime,event:onDay.length>0,absences,
      rvd:rvd.some(x=>x.rest_date===date || between(x,date)),
      rvdWork:rvd.some(x=>between(x,date)),limits:allowed?.[date]
    };
  });
  if (net!==units(m.plan) || net+units(m.carry)-units(m.norm)!==units(m.bal))
    throw Error('METRICS');
  if (previous && previous.date!==add(m.from,-1)) throw Error('PREVIOUS');
  return structuredClone({
    employee:String(e.tab_no),revision,version,currentVersion,days,
    start:m.p.start,end:m.p.end,from:m.from,to:m.to,editFrom,step,
    carry:m.carry,control:m.ci?.control,carryConfirmed:m.carryConfirmed,norm:m.norm,
    previousPlan:previous?.plan,previousShift:previous?.lastShift,previousWorkDays:previous?.streak,
    previousShiftDate:previous?.lastShiftDate,previousFlightSinceShift:previous?.flightSinceShift,
    quarter:!!e.is_quarter,route,approvals,phases
  });
}
module.exports={snapshot};
