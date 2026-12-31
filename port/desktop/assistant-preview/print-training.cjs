'use strict';
// The original seven assistant cases are kept intact.
const {training}=require('../../../prototype/assistant-v2/training.cjs');
const db=training();
let id=5000;
const unit='Автоколонна №1';
function clonePlan(from,number,full_name,extra={}){
  const emp={...db.employees.find(e=>e.id===from),id:number,tab_no:'Т-'+String(number).padStart(3,'0'),
    position:'Водитель автомобиля',unit,full_name,...extra};
  db.employees.push(emp);
  const rows=db.days.filter(d=>d.employee_id===from && d.date>=emp.hire_date && (!emp.probation_end||d.date<=emp.probation_end));
  db.days.push(...rows.map(d=>({...d,employee_id:number,id:id++})));
  const vacations=db.events.filter(v=>v.event_type==='VACATION'&&v.employee_id===from&&v.date_from>=emp.hire_date&&(!emp.probation_end||v.date_to<=emp.probation_end));
  db.events.push(...vacations.map(v=>({...v,employee_id:number,id:id++})));
  return emp;
}
clonePlan(5,8,'Учебная Мария Сергеевна',{is_quarter:true});
clonePlan(6,9,'Тестов Максим Павлович',{is_quarter:true});
// A single planned night after arrival, visible for the first time in Q3.
db.days.find(d=>d.employee_id===9&&d.date==='2026-07-17').plan='2/11';
const trial=clonePlan(6,10,'Примеров Пётр Иванович',{hire_date:'2026-04-24',probation:true,probation_end:'2026-07-23'});
const amended=clonePlan(6,11,'Образцов Андрей Иванович');
function revision(e,number,effective_date,extra){
  const r={id:id++,number,effective_date,status:'ACTIVE',schedule_type:e.schedule_type,employee_id:e.id,
    employee_snapshot:{...e},events_snapshot:db.events.filter(v=>v.employee_id===e.id).map(v=>({...v})),
    days_snapshot:db.days.filter(d=>d.employee_id===e.id).map(d=>({...d})),...extra};
  db.graph_revisions.push(r);
  return r.id;
}
revision(trial,1,trial.hire_date,{graph_kind:'PROBATION',period_end:trial.probation_end});
const parent=revision(amended,1,'2026-01-01',{status:'ARCHIVED',reason:'Годовой график'});
const rows=db.days.filter(d=>d.employee_id===amended.id);
const onLeave=d=>db.events.some(v=>v.employee_id===amended.id&&v.date_from<=d.date&&v.date_to>=d.date);
const fixed_hours=rows.filter(d=>d.date<'2026-09-01'&&!onLeave(d)).reduce((n,d)=>n+d.plan_hours,0);
const shift=rows.find(d=>d.date>='2026-09-01'&&d.plan_hours===11&&!onLeave(d));
if(shift){shift.plan=shift.plan.replace('11','10');shift.plan_hours=10}
const child=revision(amended,2,'2026-09-01',{parent_id:parent,control_date:'2026-08-31',fixed_hours,reason:'Изменение рабочего времени'});
db.next_id=id;
db.ag_print_settings={
  shared:{company:'Учебный пример · ПАО «Сургутнефтегаз»',division:'Талаканское управление технологического транспорта №1',
    short:'Талаканского УТТ №1 ПАО «Сургутнефтегаз»',form:'СНГ-Т7',union:'ППО Талаканского УТТ №1',
    role:'Начальник управления',approver:'И.И. Примеров'},
  groups:{['2026/'+unit]:{number:'37-16-02',date:'2025-10-31'}},
  employees:{'2026/10':{number:'37-16-28',date:'2026-04-23'}},
  changes:{['2026/11/'+child]:{number:'37-16-34',date:'2026-08-28'}}
};
process.stdout.write(JSON.stringify(db)+'\n');
