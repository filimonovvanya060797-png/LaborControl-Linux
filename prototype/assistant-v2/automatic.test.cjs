'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {training}=require('./training.cjs');
const {formulas}=require('./source.cjs');
const {readScope}=require('./read-r11.cjs');
const {prepare,searchScope,search,checkSelected}=require('./automatic.cjs');
const {rankOptions}=require('./rotations.cjs');
const core=vm.runInNewContext('('+formulas(process.env.AG2_CORE_HTML)+')');
const period=(db,id)=>readScope(db,core,'Т-00'+id,2026,12);
function calculate(id,db=training(),params={}) {
  const scope=period(db,id),{range}=searchScope(db,scope);
  const s=prepare(db,scope,{range,version:4,newShift:'auto',...params});
  const r=search(s);
  for(const q of r.options) assert.ok(checkSelected(s,q));
  return {s,r};
}
test('Без даты учитывается весь открытый период сотрудника, включая несколько альтернатив',()=>{
  const db=training(),before=JSON.stringify(db);
  const {s,r}=calculate(1,db);
  assert.equal(s.editFrom,'2026-09-09');
  assert.equal(r.initial,-34);
  assert.deepEqual(r.options.map(o=>o.balance),[0,-1,10]);
  assert.equal(r.options[0].join,'2026-12-26');
  assert.equal(calculate(1,db,{range:null}).r.options[0].balance,-1);
  assert.equal(JSON.stringify(db),before);
});
test('Прогноз пятидневки берёт фактический диапазон длительностей из плана',()=>{
  const {s,r}=calculate(3);
  assert.equal(s.editFrom,'2026-12-01');
  assert.equal(r.options[0].balance,0);
  assert.deepEqual(r.options[0].changes.map(x=>x.after),['8','8']);
});
test('СЗ РВД на В остаётся на проверке даже до границы редактирования',()=>{
  const db=training();
  db.days.find(d=>d.employee_id===2&&d.date==='2026-11-20').closed=true;
  const {s,r}=calculate(2,db);
  assert.equal(s.review[0].date,'2026-10-10');
  assert.equal(r.options.length,0);
  assert.ok(r.local.issues.includes('ACTUAL_REVIEW'));
});
test('Факт, архив и закрытые даты защищают всю предыдущую часть периода',()=>{
  for(const patch of [{fact:'11'},{fact_hours:0},{closed:true},{archived:true}]) {
    const db=training();
    Object.assign(db.days.find(x=>x.employee_id===1&&x.date==='2026-11-22'),patch);
    const {s,r}=calculate(1,db);
    assert.equal(s.editFrom,'2026-11-23');
    assert.ok(r.options.length && r.options.every(q=>q.changes.every(c=>c.date>=s.editFrom)));
    assert.throws(()=>calculate(1,db,{editFrom:'2026-11-20'}),/PIVOT/);
  }
});
test('Закрытый период не даёт предложений. Отдельная блокировка защищает только свою дату',()=>{
  const db=training(),last=db.days.find(x=>x.employee_id===1&&x.date==='2026-12-31');
  last.closed=true;
  const {s,r}=calculate(1,db);
  assert.equal(s.exhausted,true);assert.equal(r.options.length,0);
  last.closed=false;last.locked=true;
  assert.ok(calculate(1,db).r.options.every(q=>q.changes.every(c=>c.date!==last.date)));
});
test('Автоподбор не даёт разрешения на перенос личных рейсов',()=>{
  assert.equal(calculate(4).r.options.length,0);
  const {r}=calculate(4,training(),{moveIndividual:true});
  assert.ok(r.options.length>0);
  assert.ok(r.options.every(q=>q.individual));
});
test('Смена пункта сбора проверяет все допустимые ДП и сортирует уникальные результаты',()=>{
  const {s,r}=calculate(7);
  assert.equal(r.options.length,74);
  assert.equal(r.options[0].balance,0);
  assert.ok(new Set(r.options.map(o=>o.leave)).size>3);
  assert.equal(new Set(r.options.map(q=>JSON.stringify(q.changes))).size,r.options.length);
  assert.ok(r.options.every((q,i)=>!i || rankOptions(r.options[i-1],q)<=0));
  const q=r.options[0];
  assert.throws(()=>checkSelected(s,{...q,editFrom:'2026-01-01'}));
  assert.throws(()=>checkSelected(s,{...q,balance:1}));
});
test('Дополнительное ограничение датой оставляет прежнюю ручную проверку',()=>{
  const {r}=calculate(7,training(),{editFrom:'2026-07-01'});
  assert.equal(r.options.length,12);
  assert.ok(r.options.every(q=>q.leave==='2026-07-16'&&q.changes.every(c=>c.date>='2026-07-01')));
  assert.equal(r.options[0].join,'2026-07-23');
});
test('Перенос из предыдущей редакции учитывается один раз, старые даты закрыты',()=>{
  const db=training();
  db.graph_revisions=[{employee_id:7,id:173,year:2026,number:2,status:'ACTIVE',effective_date:'2026-07-01',
    schedule_type:'Годовой 1.',control_date:'2026-06-30',fixed_hours:906,hours_source:'MANUAL_CONFIRMED'}];
  db.graph_revisions.unshift({employee_id:7,id:172,year:2026,number:1,status:'ARCHIVED',
    effective_date:'2026-01-01',schedule_type:'Годовой 1.'});
  const {s,r}=calculate(7,db);
  assert.equal(s.carry,906);
  assert.equal(s.editFrom,'2026-07-01');
  assert.ok(r.options.length && r.options.every(q=>q.changes.every(c=>c.date>=s.editFrom)));
  assert.equal(r.initial,Math.round((r.plan+906-r.norm)*1000)/1000);
});
