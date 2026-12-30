'use strict';
const {add,boundFlights,hasFact,decode}=require('./rules.cjs');
const {fromR11}=require('./read-r11.cjs');
const {compareOptions,validateOption,rankOptions}=require('./rotations.cjs');

// Use the active revision, not a cursor position or a sample-specific date.
// Keep the complete period for totals and the review of work between flights.
function searchScope(db,{e,m}) {
  const days=db.days.filter(d=>d.employee_id===e.id && d.date>=m.from && d.date<=m.to);
  let from=m.from;
  for(const d of days) {
    if ((d.closed || d.archived || hasFact({fact:d.fact,factHours:d.fact_hours})) && d.date>=from)
      from=add(d.date,1);
  }
  const hasTrips=days.some(d=>d.plan==='ДП');
  const personal=db.employee_flights.some(f=>f.employee_id===e.id && String(f.date).startsWith(m.from.slice(0,4)+'-'));
  // Display-only simulations. For a regular non-rotating plan keep within
  // its observed shift lengths, e.g. 4–8 h. Do not invent a wider range.
  const flights=hasTrips || personal;
  const max=e.is_quarter?10:11;
  let range=flights?{min:9,max}:null;
  if(!flights) {
    const hours=days.filter(d=>d.date>=from).map(d=>decode(d.plan).hours).filter(n=>n>0 && n<=max);
    if(hours.length) {
      const min=Math.min(...hours),high=Math.max(...hours);
      if(min<high) range={min,max:high};
    }
  }
  return {from,to:m.to,exhausted:from>m.to,personal,flights,range};
}

function prepare(db,scope,params) {
  const bounds=searchScope(db,scope);
  const {editFrom}=params;
  if(editFrom && (editFrom<bounds.from || editFrom>bounds.to)) throw Error('PIVOT');
  let s=fromR11(db,scope,{...params,editFrom:editFrom || (bounds.exhausted?bounds.to:bounds.from)});
  const first=s.route?.flights[0]?.date;
  if(!editFrom && first>s.editFrom && first<=s.to && s.days.every(d=>d.date>=first||d.plan==='В')) {
    // Only when the bound cycle itself has no earlier covering trip.
    s=fromR11(db,scope,{...params,editFrom:first});
  }
  return {...s,automatic:!editFrom,exhausted:bounds.exhausted};
}

// For a new collection point, each possible handover must still replace
// the first trip in its own window. Keep the previous confirmed route intact.
function windows(s) {
  if(!s.automatic || !s.transfer || s.exhausted) return [s];
  const choices=[],trips=boundFlights(s.route);
  for(let i=1;i<trips.length;i++) {
    if(trips[i].date<s.editFrom || trips[i].date>s.to) continue;
    const first=add(trips[i-1].date,1);
    choices.push({...s,editFrom:first>s.editFrom?first:s.editFrom});
  }
  return choices.length?choices:[s];
}

function checkSelected(s,option) {
  const selected=windows(s).find(x=>x.editFrom===option.editFrom);
  if(!selected || s.exhausted) throw Error('INVALID_ROTATION');
  return validateOption(selected,option);
}

function search(s) {
  const [first,...rest]=windows(s);
  const result=compareOptions(first);
  if(s.exhausted) {
    result.options=[];
    return result;
  }
  if(!rest.length || result.local.issues.length) return result;
  const seen=new Set(result.options.map(q=>JSON.stringify(q.changes)));
  for(const window of rest) {
    const more=compareOptions(window);
    result.examined+=more.examined;
    for(const [key,item] of Object.entries(more.rejected)) {
      if(result.rejected[key]) result.rejected[key].count+=item.count;
      else result.rejected[key]=item;
    }
    for(const option of more.options) {
      const key=JSON.stringify(option.changes);
      if(seen.has(key)) continue;
      seen.add(key);
      result.options.push(option);
    }
  }
  result.options.sort(rankOptions);
  return result;
}
module.exports={searchScope,prepare,checkSelected,search};
