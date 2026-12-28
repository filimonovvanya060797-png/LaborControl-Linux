'use strict';
const {add, decode, vacation} = require('./rules.cjs');

const limits=(min,max)=>({approved:true,min,max});
function sample(n=31, first='2026-12-01') {
  const days=Array.from({length:n},(_,i)=>{
    const date=add(first,i);
    const rest=[0,6].includes(new Date(date).getUTCDay());
    return {date,calendar:true,plan:rest?'В':'8',limits:limits(7,11)};
  });
  return {employee:'DEMO-1',revision:'2',version:7,currentVersion:7,
    start:first,from:first,to:days.at(-1).date,end:days.at(-1).date,
    editFrom:first,step:0.1,days,carry:0,norm:0};
}

// Model inputs only. The production net norm must be supplied by R11.
function withBalance(s, b) {
  const plan=s.days.reduce((t,d)=>t+(vacation(d)?0:decode(d.plan).hours),0);
  s.norm=Math.round((plan+s.carry-b)*1000)/1000;
  return s;
}
function numeric(b) {
  const over=b>0;
  const s=sample(over?45:31,over?'2026-10-01':'2026-12-01');
  let left=over?30:10;
  for (const d of s.days) {
    if (d.plan==='В') continue;
    if (left>0) {
      d.plan=over?'11':'8';
      d.limits=limits(over?1:8,11);
      left--;
    } else {
      d.fact='8';
    }
  }
  return withBalance(s,b);
}
function route(first) {
  return {point:'P',cycle:'A',flights:[0,28].map(offset=>({
    date:add(first,offset),point:'P',cycle:'A',phase:offset?'FREE':'WORK',approved:true
  }))};
}
module.exports={sample,withBalance,numeric,route,limits};
