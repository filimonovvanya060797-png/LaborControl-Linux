// Запуск на Linux: node docs/r11/qa/autograf-vacation-order.cjs /путь/к/laborcontrol-controller
// Временный пустой профиль. Запущенный контроллер и пользовательские файлы не используются.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const {once} = require('node:events');
const {spawn} = require('node:child_process');
const {setTimeout:wait} = require('node:timers/promises');

async function main(){
 const binary = path.resolve(process.argv[2] || 'laborcontrol-controller');
 fs.accessSync(binary,fs.constants.X_OK);
 const probe = net.createServer();
 probe.listen(8779,'127.0.0.1');
 await once(probe,'listening');
 await new Promise(resolve=>probe.close(resolve));
 const temp = fs.mkdtempSync(path.join(os.tmpdir(),'ag-ot-'));
 const proc = spawn(binary,[],{cwd:temp,env:{HOME:temp,XDG_DATA_HOME:temp,
  LABORCONTROL_DESKTOP_MODE:'1',LANG:'C.UTF-8',PATH:'/usr/bin:/bin'},stdio:'ignore'});
 const profile = path.join(temp,'LaborControl');
 const call = async(endpoint,body)=>{
  assert.equal(proc.exitCode,null);
  const response = await fetch('http://127.0.0.1:8779'+endpoint,{
   method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-R11-View':'autograf'},
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)
  });
  if(!response.ok)throw Error(endpoint+' '+response.status+' '+(await response.text()).slice(0,180));
  return response.json();
 };
 const read = ()=>call('/api/state');
 try{
  for(let i=0;i<80;i++){
   if(proc.exitCode!==null)throw Error('Контроллер завершился до проверки');
   try{if((await call('/health')).ok)break}catch{}
   await wait(70);
  }
  assert(fs.existsSync(path.join(profile,'laborcontrol_controller.log')));
  assert.equal((await read()).data.employees.length,0);
  const report=[];
  for(const week of [40,36]){
   const tab='QA'+week,date='2026-11-03',expected=week===40?7:6.2;
   await call('/api/employee/batch',{employees:[{tab_no:tab,full_name:'Учебный '+week,week_hours:week,gender:week===40?'M':'F'}]});
   const state=await read(),id=state.data.employees.find(x=>x.tab_no===tab).id;
   await call('/api/autograf/commit',{Kind:'vacations',AGTag:state.ag_tag,Rows:[
    {TabNo:tab,EmployeeID:id,DateFrom:date,DateTo:'2026-11-06',Source:'Проверка ОТ'}
   ]});
   const event=(await read()).data.events.find(e=>e.employee_id===id&&e.event_type==='VACATION');
   assert(event);
   // Данные предпросмотра пятидневки в R11 ab31161 при уже записанном ОТ.
   await call('/api/autograf/five-day/save',{employee_id:id,week_hours:week,
    days:[{date,plan:'В',hours:0,state:'FREE'}]});
   await call('/api/event/delete',{id:event.id});
   const data=(await read()).data;
   assert(!data.events.some(e=>e.id===event.id));
   const day=data.days.find(d=>d.employee_id===id&&d.date===date);
   report.push({week,date,expected,plan:day.plan,actual:day.plan_hours});
  }
  console.log(JSON.stringify(report,null,2));
  if(!process.argv.includes('--observe'))for(const item of report)assert.equal(item.actual,item.expected);
 }finally{
  if(proc.exitCode===null){proc.kill();await once(proc,'exit')}
  fs.rmSync(temp,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
