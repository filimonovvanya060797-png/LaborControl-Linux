'use strict';
// Runtime adapter for the embedded /r11 page. Keep the active period and
// calculation functions of this controller, including its revision rules.
const {tables}=require('./read-r11.cjs');
const {mount}=require('./ui.cjs');
function core() {
  return {calRows,accPeriod,accNorm,sumPlan,employeeShiftHours,officialRevisionList,
    revisionMetrics,activeRVD,rvdKey,flightSeq,scheduleObjFor,flightRole,checkIndividualFlights};
}

function openPreview() {
  const c=graphGridContext();
  if (!c || !state.ag_tag || graphGridBusy || graphGridDraft || assistantProposal?.preview) {
    toast('Завершите редактирование и откройте действующий график сотрудника.',true);
    return;
  }
  if (document.getElementById('ag22Dialog')) return;
  const {e,year}=c,month=Number(agMonth),tag=state.ag_tag;
  const dialog=document.createElement('dialog');
  dialog.id='ag22Dialog';
  dialog.setAttribute('aria-label','Помощник АвтоГрафа 2.2');
  const host=document.createElement('div');
  dialog.append(host);
  const root=host.attachShadow({mode:'open'});
  // Only build-time markup goes through this sink. All database fields are text.
  root.innerHTML=template;
  const el=id=>root.getElementById(id);
  el('person').textContent=(e.full_name||'Сотрудник')+' · таб. № '+e.tab_no;
  const r=officialActiveRevision(e);
  el('context').textContent=[e.collection_point,year,e.is_quarter?Math.ceil(month/3)+' квартал':'',
    r?'Редакция № '+revisionDisplayNumber(r,e):'Действующий график'].filter(Boolean).join(' · ');
  function valid() {
    return dialog.isConnected && state.ag_tag===tag && graphGridKey(graphGridContext())===graphGridKey(c) &&
      agEmployee()===e && Number(agMonth)===month && !graphGridBusy && !graphGridDraft;
  }
  // Modal focus and keyboard commands belong to the preview, including Ctrl+Z.
  for(const type of ['keydown','copy','paste']) host.addEventListener(type,event=>event.stopPropagation());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  el('close').onclick=()=>dialog.close();
  // A redraw of the employee page also discards all previous results.
  document.getElementById('page').append(dialog);
  try {
    window.r11DateFields.enhanceInside(root);
    dialog.showModal();
    const data=tables(state.data);
    data.days=agIndexedDays().get(e.id)||[];
    mount(root,core,{data,year,month,tab:String(e.tab_no),date:selectedDate,quarter:e.is_quarter,valid});
    // The R11 picker emits an ISO input event only after a complete date.
    // Hide stale choices even while a date is still being typed.
    root.querySelector('[data-r11-for="start"]').addEventListener('input',()=>{
      if (!el('start').value) el('start').oninput();
    });
  } catch(err) {
    dialog.remove();
    toast('Не удалось открыть Помощника. Проверьте данные активного графика.',true);
  }
}
window.openAg22=openPreview;
