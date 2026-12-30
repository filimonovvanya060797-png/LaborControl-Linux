'use strict';
const {validDate,length,add,decode,worked}=require('./rules.cjs');
const {snapshot}=require('./snapshot.cjs');

// Imported files are data only. Extract just the R11 database, never restore it.
function readData(text) {
  let data=JSON.parse(text);
  if (Array.isArray(data?.files)) {
    const matches=data.files.filter(f=>f.name==='labor_control.json');
    if (matches.length!==1 || typeof matches[0].data!=='string') throw Error('FILE');
    const raw=atob(matches[0].data);
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
    data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }
  return tables(data);
}

function tables(data) {
  if (!Array.isArray(data?.employees) || !Array.isArray(data.days)) throw Error('FILE');
  const db={};
  for (const k of ['employees','calendar','days','events','notes','rvd','schedule_types','flight_cycles',
                   'flight_dates','employee_flights','graph_revisions','ag_phase_approvals']) {
    if (data[k]!=null && !Array.isArray(data[k])) throw Error('FILE');
    db[k]=data[k] || [];
  }
  return db;
}

function readScope(db,core,tab,year,month) {
  const rows=db.employees.filter(e=>String(e.tab_no)===String(tab));
  const e=rows[0];
  if (rows.length!==1 || !e?.id || db.employees.filter(x=>x.id===e.id).length!==1) throw Error('SCOPE');
  const api=core(db,year,month);
  const revisions=api.officialRevisionList(e),active=revisions.filter(x=>x.status==='ACTIVE');
  if (active.length>1 || (revisions.length && !active.length)) throw Error('REVISION');
  const r=active[0];
  let m;
  if (r) {
    m=api.revisionMetrics(e,r);
    m.carryConfirmed=['MANUAL_CONFIRMED','CONFIRMED_GRAPH','CONFIRMED_FACT'].includes(r.hours_source);
  } else {
    const p=api.accPeriod(e,year);
    const plan=api.sumPlan(e,year,p.start,p.end),norm=api.accNorm(e,year,p);
    m={p,from:p.start,to:p.end,plan,norm,carry:0,bal:Math.round((plan-norm)*1000)/1000};
  }
  if (!validDate(m.from)||!validDate(m.to)||m.from>m.to || length(m.from,m.to)>366) throw Error('PERIOD');
  const rawDates=db.calendar.filter(x=>x.date>=m.p.start&&x.date<=m.p.end).map(x=>x.date);
  if(new Set(rawDates).size!==rawDates.length) throw Error('DUPLICATE_CALENDAR');
  const calendar=api.calRows(year);
  const usable=calendar.filter(x=>x.date>=m.p.start && x.date<=m.p.end && Number.isFinite(x.norm_hours));
  if (new Set(usable.map(d=>d.date)).size!==length(m.p.start,m.p.end)) throw Error('CALENDAR');
  return {e,r,m,calendar,api,...workRecords(db,api,e,m)};
}

// Reuse the active monthly register used by «РВД / СЗ РВД». A rest day
// granted for РВД is protected but is not evidence of work on that date.
function workRecords(db,api,e,m) {
  const own=r=>r.employee_id===e.id;
  const dated=r=>r.date_to?r:{...r,date_to:r.date_from};
  const covers=(r,d)=>r.date_from<=d && r.date_to>=d;
  const active=api.activeRVD().filter(own);
  const keys=new Set(active.map(api.rvdKey));
  const cancelled=db.rvd.filter(r=>own(r)&&!keys.has(api.rvdKey(r))).map(dated);
  const registry=active.map(dated);
  const events=[];
  for(const record of db.events.filter(own).map(dated)) {
    const k=record.event_type;
    if(k==='RVD_CANCEL') continue;
    if(!['RVD1','RVD2','REST_RVD1'].includes(k)) {events.push(record);continue;}
    const start=record.date_from>m.from?record.date_from:m.from;
    const end=record.date_to<m.to?record.date_to:m.to;
    if(!validDate(start)||!validDate(end)) throw Error('PERIOD');
    for(let d=start;d<=end;d=add(d,1)) {
      if(cancelled.some(r=>k==='REST_RVD1'?r.rest_date===d:covers(r,d))) continue;
      events.push({...record,date_from:d,date_to:d});
    }
  }
  const workEvents=events.filter(r=>r.event_type==='RVD1'||r.event_type==='RVD2');
  const review=[];
  const days=db.days.filter(d=>own(d)&&d.date>=m.from&&d.date<=m.to)
    .sort((a,b)=>a.date.localeCompare(b.date));
  for (const [i,d] of days.entries()) {
    if (d.plan!=='ДП' && d.plan!=='В') continue;
    const sources=[];
    if(registry.some(r=>covers(r,d.date))) sources.push('СЗ РВД');
    else if(workEvents.some(r=>covers(r,d.date))) sources.push('событие РВД');
    if(worked(d.fact,d.fact_hours)) sources.push('факт в копии');
    if(!sources.length) continue;
    let a=i,b=i;
    while(a>0 && days[a].plan==='В' && add(days[a].date,-1)===days[a-1].date) a--;
    while(b+1<days.length && days[b].plan==='В' && add(days[b].date,1)===days[b+1].date) b++;
    const between=days[a].plan==='ДП'&&days[b].plan==='ДП'&&b>a;
    review.push({date:d.date,plan:d.plan,sources,
      first:between?days[a].date:d.date,last:between?days[b].date:d.date});
  }
  return {activeRVD:registry.concat(workEvents),events,review};
}

const available=f=>f.active!==false && f.approved!==false && !f.cancelled && !f.draft;
function personalRoute(db,scope,rows) {
  const {e,m,api,r}=scope,point=e.collection_point;
  if(rows.length<2) throw Error('INDIVIDUAL');
  if(!point || rows.some(f=>f.collection_point && f.collection_point!==point)) throw Error('PERSONAL_POINT');
  const type=api.scheduleObjFor(e,r?.schedule_type||e.schedule_type);
  if(!type || !['A','B'].includes(type.phase)) throw Error('CYCLE');
  const cycle='personal-'+e.id+'-'+m.from.slice(0,4);
  const slots=new Set(db.flight_dates.filter(f=>f.collection_point===point && available(f))
    .map(f=>f.date));
  const flights=rows.map((f,i)=>{
    const phase=api.flightRole(f.kind);
    if(!available(f) || !slots.has(f.date)) throw Error('PERSONAL_DATE');
    if(!phase || (i && rows[i-1].date===f.date) ||
        (i && api.flightRole(rows[i-1].kind)===phase)) throw Error('PERSONAL_ORDER');
    return {date:f.date,point,cycle,phase,approved:true};
  });
  // Run the controller's own validation on the same unmodified assignments.
  api.checkIndividualFlights(e,rows);
  return {name:type.name,cycle,point,individual:true,employee:String(e.tab_no),flights};
}

function atPoint(db,scope,point,strictName) {
  const {e,m,api}=scope;
  const employee={...e,collection_point:point};
  const alternatives=[];
  for (const row of db.schedule_types) {
    if (!point || row.collection_point!==point || !available(row)) continue;
    const t=api.scheduleObjFor(employee,row.name),cycle=Number(t?.cycle_id);
    if (!cycle || !['A','B'].includes(t.phase)) continue;
    const cycles=db.flight_cycles.filter(c=>Number(c.id)===cycle && c.collection_point===point &&
      available(c) && (!c.year || Number(c.year)===Number(m.from.slice(0,4))));
    if (cycles.length!==1) continue;
    const flights=[];
    for(const f of db.flight_dates) {
      if(f.collection_point!==point || Number(f.cycle_id)!==cycle || !available(f)) continue;
      const seq=api.flightSeq(f);
      if(!seq || !validDate(f.date)) {
        if(row.name===strictName) throw Error('FLIGHT_DATA');
        flights.length=0;
        break;
      }
      flights.push({date:f.date,point,cycle,approved:true,phase:(seq===1)===(t.phase==='A')?'WORK':'FREE'});
    }
    flights.sort((a,b)=>a.date.localeCompare(b.date));
    alternatives.push({name:t.name,cycle,point,flights});
  }
  return alternatives;
}

// The card has a current point, but no effective date or point history.
// Reconstruct only the saved plan, never claim an employee actually flew.
function catalog(db,scope,assigned,actual) {
  const {e,r,m}=scope,point=e.collection_point,name=r?.schedule_type||e.schedule_type;
  if(!point) throw Error('POINT_MISSING');
  const alternatives=atPoint(db,scope,point,assigned.length?undefined:name);
  if(assigned.length) return {route:personalRoute(db,scope,assigned),name,alternatives};
  const current=alternatives.find(t=>t.name===name);
  const trips=actual.filter(d=>d.plan==='ДП').sort((a,b)=>a.date.localeCompare(b.date));
  function matches(t) {
    const flights=t.flights.filter(f=>f.date>=m.from && f.date<=m.to);
    return flights.length===trips.length && flights.every((f,i)=>
      f.date===trips[i].date && f.phase===trips[i].state && (!i || f.date>flights[i-1].date));
  }
  if(current && matches(current)) return {name,route:current,alternatives};
  const candidates=alternatives.filter(matches);
  const points=new Set(db.schedule_types.map(t=>t.collection_point).filter(p=>p && p!==point));
  if(trips.length>=2) {
    for(const p of points) candidates.push(...atPoint(db,scope,p).filter(matches));
  }
  // A named active revision can disambiguate identical flight calendars.
  const history=r?.schedule_type?candidates.filter(t=>t.name===r.schedule_type):candidates;
  if(!history.length && current && !candidates.length) {
    // Keep the precise coverage diagnostics for a missing slot. Never
    // silently reverse an explicitly saved arrival or departure.
    if(trips.some(d=>['WORK','FREE'].includes(d.state) &&
      current.flights.some(f=>f.date===d.date && f.phase!==d.state))) throw Error('POINT_HISTORY');
    return {name,route:current,alternatives};
  }
  if(history.length!==1 || trips.length<2) throw Error('POINT_HISTORY');
  const route=history[0];
  if(route.point===point) return {name:route.name,route,alternatives};
  if(!alternatives.some(t=>t.flights.length)) throw Error('POINT_FLIGHTS');
  return {name:route.name,route,alternatives,transfer:{from:route.point,to:point}};
}

function priorContext(all,from) {
  const history=new Map(all.filter(x=>x.date<from).map(d=>[d.date,d.plan]));
  const date=add(from,-1);
  if (!history.has(date)) return;
  const previous={date,plan:history.get(date),streak:0};
  for(let k=date;history.has(k);k=add(k,-1)) {
    const value=history.get(k);
    if (value==='ДП') previous.flightSinceShift=true;
    if (/^[12]\//.test(value)) {
      previous.lastShift=value[0]; previous.lastShiftDate=k;
      break;
    }
  }
  for(let k=date;history.has(k) && /^(?:[12]\/)?\d/.test(history.get(k));k=add(k,-1)) previous.streak++;
  return previous;
}

function fromR11(db,scope,{editFrom,version,range,moveIndividual=false,newShift=''}) {
  const {e,r,m,calendar,api}=scope;
  if (!validDate(editFrom)||editFrom<m.from||editFrom>m.to) throw Error('PIVOT');
  const {activeRVD,events}=scope;
  const rows=db.days.filter(d=>d.employee_id===e.id);
  const actual=rows.filter(d=>d.date>=m.from && d.date<=m.to);
  if (actual.length!==length(m.from,m.to) || actual.some(d=>!d.plan)) throw Error('GAPS');
  const personal=db.employee_flights.filter(f=>f.employee_id===e.id);
  if (personal.some(f=>!validDate(f.date))) throw Error('PERSONAL_DATE');
  const assigned=personal.filter(f=>f.date.slice(0,4)===m.from.slice(0,4))
    .sort((a,b)=>a.date.localeCompare(b.date));
  const rotating=!!assigned.length || actual.some(d=>d.plan==='ДП');
  const {route,alternatives,name,transfer}=rotating?catalog(db,scope,assigned,actual):{name:r?.schedule_type||e.schedule_type};
  if(!['','auto','1','2'].includes(newShift)) throw Error('LABELLED');
  if (rotating && !route) throw Error('CYCLE');
  const allowed={};
  if (range) {
    const {min,max}=range;
    if (!(Number.isFinite(min)&&Number.isFinite(max)&&min>=1&&min<=max&&max<=(e.is_quarter?10:11)))
      throw Error('LIMITS');
    for (const d of actual) {
      const h=decode(d.plan).hours;
      if (h>=min && h<=max && d.date>=editFrom) allowed[d.date]={min,max,approved:true};
    }
  }
  const approvals=db.ag_phase_approvals.filter(a=>a.employee_id===e.id && a.revision_id===(r?.id||0))
    .map(a=>({employee:String(e.tab_no),revision:r?.id||'base',days:a.days,first:a.date_from,last:a.date_to,
      confirmed:true,reason:a.reason}));
  const s=snapshot({employee:e,revision:r?.id||'base',metrics:m,version,currentVersion:version,
    calendar,rows,events,activeRVD,allowed,editFrom,step:0.1,route:rotating?route:undefined,
    approvals,previous:priorContext(rows,m.from)});
  const first=s.route?.flights[0]?.date;
  if (first && first>s.from && first<=editFrom && s.days.filter(d=>d.date<first).every(d=>d.plan==='В'))
    s.fixedBefore=first;
  s.nominal=api.employeeShiftHours(e);
  s.moveIndividual=!!route?.individual && moveIndividual===true;
  s.newShift=newShift;
  s.schedule=name;
  s.cardPoint=e.collection_point;
  if(transfer) s.transfer=transfer;
  s.review=scope.review;
  s.alternatives=rotating?alternatives:[];
  return s;
}
module.exports={readData,tables,readScope,fromR11};
