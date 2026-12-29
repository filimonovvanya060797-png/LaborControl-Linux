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
  // One assigned route, including a permitted change through В on 15 November
  // and a direct night-to-day change on the 23rd.
  db.employees.push({...db.employees[0],id:4,tab_no:'Т-004'});
  for (const row of db.days.filter(d=>d.employee_id===1)) {
    const d={...row,employee_id:4};
    if(d.plan==='ДП') db.employee_flights.push({employee_id:4,collection_point:point,date:d.date,
      kind:d.state==='WORK'?'Заезд':'Выезд'});
    if(d.plan_hours) {
      const night=(d.date>='2026-11-16'&&d.date<'2026-11-23')||d.date==='2026-12-31';
      d.plan=night?'2/11':'1/11';
      if(d.date==='2026-11-15') {d.plan='В';d.plan_hours=0;}
    }
    db.days.push(d);
  }
  // Annual stress examples with the same four absences on opposite phases.
  const annual='Сургут',jan='2026-01-01';
  for(const offset of [0,7,11,13,15,20,23]) {
    const point={collection_point:annual},cycle_id=10+offset;
    db.flight_cycles.push({...point,id:cycle_id,year:2026});
    for (const phase of ['A','B']) db.schedule_types.push({...point,cycle_id,phase,
      name:'Годовой '+(offset+1)+(phase==='B'?'.':''),active:true});
    for(let date=add(jan,offset),i=0;date<=to;date=add(date,28),i++)
      db.flight_dates.push({...point,cycle_id,date,sequence:i%2+1});
  }
  for(const id of [5,6]) {
    const first=id===5;
    db.employees.push({id,tab_no:'Т-00'+id,week_hours:first?36:40,shift_hours:11,
      collection_point:annual,schedule_type:first?'Годовой 1':'Годовой 1.',hire_date:jan});
    const rests=['2026-02-15','2026-05-27','2026-11-15'];
    for(let date=jan,k=0;date<=to;date=add(date,1),k++) {
      const work=(Math.floor(k/28)%2===0)===first;
      const night=date>='2026-11-16'&&date<='2026-11-22';
      const rest=!work || (!first && rests.includes(date));
      const plan=k%28===0?'ДП':rest?'В':night?'2/11':'1/11';
      db.days.push({employee_id:id,date,plan,plan_hours:/^[12]\//.test(plan)?11:0,state:work?'WORK':'FREE'});
    }
    for (const [i,start] of ['2026-03-16','2026-04-06','2026-06-22','2026-08-03'].entries())
      db.events.push({id:id*10+i,employee_id:id,event_type:'VACATION',date_from:start,date_to:add(start,6)});
  }
  // Same saved schedule as Т-006. Changing the card cleared the assigned type.
  const collection_point='Тюмень';
  db.employees.push({...db.employees.find(e=>e.id===6),id:7,tab_no:'Т-007',
    collection_point,week_hours:36,schedule_type:''});
  db.events.push({id:70,employee_id:7,event_type:'VACATION',date_from:'2026-03-16',date_to:'2026-03-22'});
  for(const d of db.days.filter(d=>d.employee_id===6)) db.days.push({...d,employee_id:7});
  for(const cycle of [17,21,23,25,30,33]) {
    const cycle_id=cycle+100;
    db.flight_cycles.push({collection_point,id:cycle_id,year:2026});
    for(const t of db.schedule_types.filter(t=>t.cycle_id===cycle))
      db.schedule_types.push({...t,collection_point,cycle_id,name:t.name.replace('Годовой','Тюмень')});
    for(const f of db.flight_dates.filter(f=>f.cycle_id===cycle))
      db.flight_dates.push({...f,collection_point,cycle_id});
  }
  return db;
}
module.exports={example};
