'use strict';
const {add}=require('./rules.cjs');

// Generated examples, not exported records from an employee database.
function example() {
  const db={employees:[],days:[],events:[],calendar:[],notes:[],rvd:[],
    graph_revisions:[],flight_cycles:[],schedule_types:[],flight_dates:[],
    employee_flights:[],ag_phase_approvals:[]};
  const point='Учебный пункт';
  const from='2026-09-09', to='2026-12-31';
  for (const [i,anchor] of ['2026-09-09','2026-08-16','2026-08-24','2026-08-08'].entries()) {
    const cycle_id=i+1,name='Цикл '+cycle_id;
    const base={collection_point:point,cycle_id};
    db.flight_cycles.push({id:cycle_id,year:2026,collection_point:point});
    for (const phase of ['A','B']) db.schedule_types.push({...base,phase,
      name:phase==='A'?name:name+'.',active:true});
    for(let d=anchor, j=0;d<=to;d=add(d,28),j++)
      db.flight_dates.push({...base,date:d,sequence:j%2+1});
  }
  for(const id of [1,2,3]) {
    const rota=id!==3;
    db.employees.push({id,tab_no:'Т-00'+id,week_hours:40,shift_hours:11,
      collection_point:rota?point:'',schedule_type:rota?'Цикл 1':'Пятидневка',
      hire_date:rota?from:'2026-12-01'});
    for(let date=rota?from:'2026-12-01',k=0;date<=to;date=add(date,1),k++) {
      const ph=Math.floor(k/28)%2===0;
      const work=![0,6].includes(new Date(date).getUTCDay()) && date!=='2026-12-31';
      const plan=rota?(k%28===0?'ДП':ph?'11':'В'):work?(k<2?'4':'8'):'В';
      db.days.push({employee_id:id,date,plan,plan_hours:Number(plan)||0,
        state:rota?(ph?'WORK':'FREE'):work?'WORK':'FREE'});
    }
  }
  // A separate flight cycle bounds exactly ten В between two ДП.
  const second='Учебный пункт 2',cycle_id=5;
  db.employees[1].collection_point=second;
  db.flight_cycles.push({id:cycle_id,year:2026,collection_point:second});
  for (const t of db.schedule_types.filter(t=>t.cycle_id===1))
    db.schedule_types.push({...t,cycle_id,collection_point:second});
  const dates=[from,'2026-10-07','2026-10-18','2026-11-15','2026-12-13'];
  for(const [i,date] of dates.entries())
    db.flight_dates.push({date,cycle_id,collection_point:second,sequence:i%2+1});
  for (const d of db.days.filter(x=>x.employee_id===2)) {
    const work=dates.filter(date=>date<=d.date).length%2===1;
    d.plan=dates.includes(d.date)?'ДП':work?'11':'В';
    d.plan_hours=Number(d.plan)||0;
    d.state=work?'WORK':'FREE';
  }
  db.events.push({employee_id:2,id:1,event_type:'VACATION',date_from:'2026-11-02',date_to:'2026-11-08'});
  db.rvd.push({employee_id:2,id:2,date_from:'2026-10-10',date_to:'2026-10-10',rest_date:'2026-11-16'});
  return db;
}
module.exports={example};
