#!/usr/bin/python3
"""Synthetic live WebKitGTK navigation smoke, run under Xvfb on GitHub Actions.

No production database, no screen capture and no network beyond localhost.
"""
import json
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2

URL = "http://127.0.0.1:8779/r11"

SCRIPT = r"""
(function () {
  const outcome = [];
  function check(label) {
    const page = document.getElementById('page');
    const text = page ? page.textContent || '' : '';
    outcome.push({
      label,
      ok: Boolean(page && text.trim() && !text.includes('Ошибка интерфейса')),
      error: text.includes('Ошибка интерфейса') ? text.slice(0, 900) : ''
    });
  }
  if (!state || !state.data || !state.data.employees || !state.data.employees.length) {
    return JSON.stringify({ready:false, outcome:[], error:'state not loaded'});
  }
  for (const name of ['dashboard','employees','rvd','check','events','journal','help','settings']) {
    go(name);check(name);
  }
  go('autograf');
  for (const section of ['graph','vacations','constructor','summary','calendar','types','flights','versions']) {
    setAgSection(section);check('autograf / '+section);
  }
  // Journal #47: the direct card link must select the correct record, not a blank form.
  const sample={id:987654,tab_no:'R11-47',full_name:'Учебная пятидневка',gender:'F',week_hours:36,norm_pending:true};
  const savedTab=agTab;
  state.data.employees.push(sample);
  agTab=sample.tab_no;
  setAgSection('graph');
  const direct=document.querySelector('button[onclick="openGraphEmployeeCard(987654)"]');
  if(!direct) throw Error('Missing direct employee card link');
  direct.click();
  if(document.getElementById('eid')?.value!=='987654'||document.getElementById('ename')?.value!==sample.full_name||document.getElementById('eworkmode'))
    throw Error('Direct employee link opened wrong or blank card');
  if(document.getElementById('ecollection')?.disabled||document.getElementById('eshifthours')?.disabled)
    throw Error('Employee card incorrectly depends on constructor method');
  sample.norm_pending=false;
  go('autograf');setAgSection('constructor');
  if(!document.getElementById('cbuildmethod')||!document.getElementById('cshifthours')) throw Error('Missing default flight constructor');
  constructorMethodChanged('FIVE_DAY');
  if(!document.getElementById('page').textContent.includes('Построить по календарю')||document.getElementById('cshifthours'))
    throw Error('Five-day constructor did not switch modes');
  const pFive=buildFiveDay(sample,'2026-11-02','2026-11-04');
  if(pFive.monthly[0].plan!==13.4||pFive.days['2026-11-03'].hours!==6.2||pFive.days['2026-11-04'].hours!==0)
    throw Error('Five-day construction failed');
  constructorPreview=pFive;
  constructorMethodChanged('SHIFT');
  if(constructorPreview||!document.getElementById('cshifthours')) throw Error('Method switch failed to invalidate preview');
  state.data.employees=state.data.employees.filter(x=>x.id!==sample.id);
  agTab=savedTab;go('autograf');
  outcome.push({label:'Journal #47 direct employee card and five-day WebKit view',ok:true,error:''});
  // Excel-style editing: actual keyboard dispatch through selected active cells.
  const gridEmp={id:987657,tab_no:'R11-47-GRID',full_name:'Учебная ячейка',gender:'F',week_hours:36,shift_hours:10,hire_date:'2026-01-01',fire_date:'2026-01-31'};
  const gridSavedTab=agTab,gridSavedYear=agYear,gridSavedMonth=agMonth,gridSavedView=agView,gridSavedWrite=graphGridWrite;
  state.data.employees.push(gridEmp);
  state.data.days.push({id:987658,employee_id:gridEmp.id,date:'2026-01-01',plan:'10',plan_hours:10,state:'WORK',fact:'8',fact_hours:8,comment:'Примечание'});
  try{
    agTab=gridEmp.tab_no;agYear=2026;agMonth=1;go('autograf');setAgSection('graph');agSetView('year');
    const key=(el,k,extra={})=>el.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true,...extra}));
    if(document.getElementById('cellplan')||document.querySelector('.cell-edit-box,.cell-edit-row')||document.getElementById('page').textContent.includes('Сохранить план'))throw Error('Redundant plan editor remains in employee graph');
    document.querySelector('[data-agdate="2026-01-01"] .day-mini').click();
    key(document.activeElement,'9');
    if(graphGridDraft?.input.value!=='9'||dayByDate('2026-01-01',gridEmp)?.plan!=='10')throw Error('First typed digit did not replace old value in draft');
    graphGridDraft.input.value='9,2';key(graphGridDraft.input,'Escape');
    if(graphGridDraft||dayByDate('2026-01-01',gridEmp)?.plan!=='10')throw Error('Escape changed saved value');
    key(document.activeElement,'F2');
    if(graphGridDraft?.input.value!=='10')throw Error('F2 failed to edit existing plan');
    graphGridDraft.input.value='12';key(graphGridDraft.input,'Enter');
    if(!graphGridDraft||dayByDate('2026-01-01',gridEmp)?.plan!=='10')throw Error('Invalid input destroyed existing plan');
    graphGridDraft.input.value='9,2';
    let payload=null;
    graphGridWrite=async(c,edits,reason,next)=>{payload={c,edits,reason,next};graphGridEnd(false);return true};
    key(graphGridDraft.input,'Enter');
    if(payload?.edits?.[0]?.after.plan!=='9.2'||payload.edits[0].before.plan!=='10'||payload.edits[0].after.comment!=='Примечание'||payload.next!=='2026-01-02')throw Error('Enter did not produce correct edit and next date');
    graphGridSelect('2026-01-01');key(document.activeElement,'ArrowRight');
    if(selectedDate!=='2026-01-02')throw Error('Keyboard cell navigation failed');
    const c=graphGridContext(),entries=graphGridPasteEntries(c,'2026-01-01','9,2\t7.3\tВ');
    const edits=graphGridEdits(c,entries);
    if(edits.length!==3||edits[1].after.hours!==7.3||edits[2].after.plan!=='В')throw Error('Clipboard range parsing failed');
    let refused=false;try{graphGridEdits(c,graphGridPasteEntries(c,'2026-01-01','9,2\t12'))}catch(_){refused=true}
    if(!refused)throw Error('Invalid range was accepted');
    refused=false;try{graphGridPasteEntries(c,'2026-01-31','10\t10')}catch(_){refused=true}
    if(!refused)throw Error('Paste beyond employment accepted');
    agSetView('month');if(document.getElementById('cellplan')||document.querySelector('.cell-edit-box,.cell-edit-row'))throw Error('Redundant plan editor remains in month view');graphGridSelect('2026-01-01');key(document.activeElement,'7');
    if(graphGridDraft?.input.value!=='7')throw Error('Month cell keyboard editor missing');
    key(graphGridDraft.input,'Escape');
  }finally{
    graphGridWrite=gridSavedWrite;graphGridEnd(false);
    state.data.employees=state.data.employees.filter(x=>x.id!==gridEmp.id);
    state.data.days=state.data.days.filter(x=>x.employee_id!==gridEmp.id);
    agTab=gridSavedTab;agYear=gridSavedYear;agMonth=gridSavedMonth;agView=gridSavedView;agRange=null;go('autograf');
  }
  outcome.push({label:'Excel grid: keyboard replacement, F2, Escape, invalid input, decimal commit payload, navigation and range validation',ok:true,error:''});
  // Unified date input regression: actual GTK WebKit DOM and native ISO values.
  if (!window.r11DateFields) throw Error('Unified date controls were not loaded');
  if (r11DateFields.parseDate('31.02.2026') !== null ||
      r11DateFields.parseDate('29.02.2028') !== '2028-02-29')
    throw Error('Strict date validation failed');
  go('employees');
  // A probation-end date is intentionally disabled until probation is enabled.
  document.getElementById('eprob').checked = true;
  refreshMainReadyState();
  r11DateFields.enhanceInside(document.getElementById('page'));
  const prob = document.getElementById('eprobend');
  const probText = document.querySelector('[data-r11-for="eprobend"]');
  if (!prob || !probText || probText.type !== 'text')
    throw Error('Probation date has no manual input');
  probText.value = '30112026';
  probText.dispatchEvent(new Event('input', {bubbles:true}));
  if (probText.value !== '30.11.2026' || prob.value !== '2026-11-30')
    throw Error('Probation keyboard date to ISO failed');
  go('autograf');
  setAgSection('flights');
  r11DateFields.enhanceInside(document.getElementById('page'));
  // Regression for an empty flight_routes catalog: previously every selector was empty.
  const flightPointInput = document.getElementById('flpoint');
  const batchPointInput = document.getElementById('flbatchpoint');
  const cyclePointInput = document.getElementById('fcpoint');
  const filterPointInput = document.querySelector('select[onchange*="flightPoint=this.value"]');
  if (!flightPointInput || !batchPointInput || !cyclePointInput || !filterPointInput)
    throw Error('Flight collection-point selectors are missing');
  for (const [name,field] of [['single flight',flightPointInput],['batch flight',batchPointInput],
                               ['cycle',cyclePointInput],['filter',filterPointInput]]) {
    if (![...field.options].some(o=>o.value==='Тюмень'))
      throw Error(name+' cannot select the employee city without routes');
  }
  if (cyclePointInput.value !== 'Тюмень')
    throw Error('Cycle must select existing employee point instead of an arbitrary fallback');
  if (state.data.flight_routes.length !== 0)
    throw Error('Test requires missing flight route catalog');
  const flight = document.getElementById('fldate');
  const flightText = document.querySelector('[data-r11-for="fldate"]');
  const fcFirstText = document.querySelector('[data-r11-for="fcfirst"]');
  const fcSecondText = document.querySelector('[data-r11-for="fcsecond"]');
  if (!flight || !flightText || !fcFirstText || !fcSecondText)
    throw Error('Flight date or both cycle anchors have no manual controls');
  const dateWidget = flight.closest('.r11-date-widget');
  if (dateWidget.querySelectorAll('.r11-date-btn').length !== 2)
    throw Error('Both calendar and clear buttons must be visible');
  flightText.value = '18112026';
  flightText.dispatchEvent(new Event('input', {bubbles:true}));
  if (flightText.value !== '18.11.2026' || flight.value !== '2026-11-18')
    throw Error('Flight keyboard date ISO failed');
  flight.value = '2026-11-20';
  if (flightText.value !== '20.11.2026')
    throw Error('Editing existing date did not sync');
  flightText.value = '31022026';
  flightText.dispatchEvent(new Event('input', {bubbles:true}));
  if (flight.value || flightText.getAttribute('aria-invalid') !== 'true')
    throw Error('Impossible date was accepted');
  const fakeSave = document.createElement('button');
  fakeSave.className = 'primary';
  let invalidSubmitAllowed = false;
  fakeSave.addEventListener('click', function () { invalidSubmitAllowed = true; });
  dateWidget.closest('.panel').appendChild(fakeSave);
  fakeSave.click();
  fakeSave.remove();
  if (invalidSubmitAllowed)
    throw Error('Invalid date must block save actions instead of silently saving empty ISO');
  dateWidget.querySelectorAll('.r11-date-btn')[1].click();
  if (flight.value || flightText.value)
    throw Error('Clear date did not clear text and native ISO');
  fcFirstText.value = '23112026';
  fcFirstText.dispatchEvent(new Event('input', {bubbles:true}));
  if (document.getElementById('fcfirst').value !== '2026-11-23')
    throw Error('Flight cycle anchor ISO synchronization failed');
  // No database writes: reversed user-provided anchors should fail; chronological ones preview a year.
  fcFirstText.value = '01092026';
  fcFirstText.dispatchEvent(new Event('input', {bubbles:true}));
  fcSecondText.value = '30012026';
  fcSecondText.dispatchEvent(new Event('input', {bubbles:true}));
  calcFlightCycle();
  if (flightCyclePreview !== null)
    throw Error('Reverse anchor dates must be rejected, even with valid point');
  fcSecondText.value = '30092026';
  fcSecondText.dispatchEvent(new Event('input', {bubbles:true}));
  calcFlightCycle();
  if (!flightCyclePreview || flightCyclePreview.point !== 'Тюмень' ||
      flightCyclePreview.first !== '2026-09-01' || flightCyclePreview.second !== '2026-09-30' ||
      flightCyclePreview.items.length < 3)
    throw Error('Valid cycle must preview dates for the selected point without saving');
  if (state.data.flight_dates.length)
    throw Error('Cycle preview must not write to database');
  if (!document.querySelector('#flightCyclePreviewBox button[onclick="saveFlightCycle(true)"]') ||
      !document.getElementById('fcname') || document.getElementById('fcphase'))
    throw Error('Cycle preview must offer atomic Save cycle and pair without manual phase selection');
  // Batch UX check: actual DOM after a preview must retain anchors and show cancellation.
  if (document.getElementById('fcfirst').value !== '2026-09-01' ||
      document.getElementById('fcsecond').value !== '2026-09-30')
    throw Error('Flight cycle preview lost original anchor dates after redraw');
  const cancelCycle = document.querySelector('#flightCyclePreviewBox button[onclick="cancelFlightCyclePreview()"]');
  if (!cancelCycle) throw Error('Flight cycle preview has no Cancel action');
  cancelCycle.click();
  if (flightCyclePreview || document.querySelector('#flightCyclePreviewBox button[onclick="saveFlightCycle(true)"]'))
    throw Error('Cancelled flight cycle preview still offers Save');
  if (document.getElementById('fcfirst').value !== '2026-09-01')
    throw Error('Cancelling a preview should preserve editable anchor dates');
  calcFlightCycle();
  r11DateFields.enhanceInside(document.getElementById('page'));
  const updatedSecond = document.querySelector('[data-r11-for="fcsecond"]');
  if (!updatedSecond) throw Error('Updated cycle form must keep typed input');
  updatedSecond.value = '02102026';
  updatedSecond.dispatchEvent(new Event('input',{bubbles:true}));
  if (flightCyclePreview !== null || document.querySelector('#flightCyclePreviewBox button[onclick="saveFlightCycle(true)"]'))
    throw Error('Edited input must invalidate old cycle preview automatically');
  if (state.data.flight_dates.length) throw Error('Preview or cancel wrote flight data');
  const flightEdit = {id:91,collection_point:'Тюмень',date:'2026-10-02',source:'Ручной ввод',note:'Учебный'};
  editFlight(flightEdit);
  if (document.getElementById('flsubmit')?.textContent !== 'Сохранить изменения')
    throw Error('Editing a flight must show save-edit state');
  clearFlightForm();
  if (document.getElementById('flsubmit')?.textContent !== 'Добавить дату' ||
      document.getElementById('flid')?.value)
    throw Error('Cancel flight edit must return to new-flight mode');
  outcome.push({label:'Autograf: preview Cancel, preserved dates, stale invalidation, edit/cancel',ok:true,error:''});
  outcome.push({label:'flight point selection with empty routes and cycle preview only',ok:true,error:''});
  // The constructor and vacations also expose explicit cancellation before persistence.
  const vacationTemplate = vacationPanel(agEmployee());
  vacationPreview = {start:'2026-10-01',end:'2026-10-14',days:14,holidays:0,reduction:80,absence_days:14};
  if (!vacationPanel(agEmployee()).includes('onclick="cancelVacationPreview()"'))
    throw Error('Vacation preview is missing Cancel');
  vacationPreview = null;
  setAgSection('constructor');
  constructorPreview = {warnings:[],phases:[],monthly:[],type:'Тест',days:{}};
  render();
  const cancelConstructor = document.querySelector('#constructorPreviewBox button[onclick="cancelConstructorPreview()"]');
  if (!cancelConstructor) throw Error('Constructor preview has no Cancel');
  cancelConstructor.click();
  if (constructorPreview || document.querySelector('#constructorPreviewBox button[onclick="applyConstructorPreview()"]'))
    throw Error('Cancel constructor must remove its save action');
  setAgSection('types');
  state.data.schedule_types.push({id:919,collection_point:'Тюмень',name:'Учебный',pair_name:'Учебный.',phase:'A',active:true,note:''});
  render();
  if (document.getElementById('qname') || document.getElementById('qpoint') ||
      document.getElementById('qpairmode') || document.getElementById('qpartner'))
    throw Error('Obsolete unbound quick-pair creation form must be removed');
  if (!document.getElementById('page')?.textContent.includes('Новые парные виды графиков создаются из конкретного цикла') ||
      !document.getElementById('page')?.textContent.includes('Цикл полётов'))
    throw Error('Schedule catalog must explain creation from a specific flight cycle');
  if (document.querySelector('button[onclick="completeSchedulePair(919)"]') ||
      document.querySelector('button[onclick="openSchedulePairPicker(919)"]'))
    throw Error('Unbound schedule catalog must not offer legacy pair creation');
  if (document.getElementById('stadvanced')?.open)
    throw Error('Advanced schedule editor should start collapsed');
  editScheduleTypeId(919);
  if (!document.getElementById('stadvanced')?.open)
    throw Error('Edit existing record must expand advanced editor');
  if (document.getElementById('stsubmit')?.textContent !== 'Сохранить изменения')
    throw Error('Editing a schedule type must show save-edit state');
  clearScheduleType();
  if (document.getElementById('stadvanced')?.open)
    throw Error('Cancel edit should collapse advanced editor');
  if (document.getElementById('stsubmit')?.textContent !== 'Сохранить изменения' ||
      document.getElementById('stid')?.value)
    throw Error('Cancel edit must clear stale ID, not enable unbound creation');
  state.data.schedule_types = state.data.schedule_types.filter(x=>x.id!==919);
  // Two separate independent Surgut cycles: DO NOT group by the city alone.
  const snapFlights = state.data.flight_dates.slice();
  const snapCycles = (state.data.flight_cycles||[]).slice();
  const snapTypes = state.data.schedule_types.slice();
  const snapPoint = flightPoint, snapYear = flightYear;
  state.data.flight_cycles = [
    {id:770,collection_point:'Сургут',first_anchor:'2026-01-07',second_anchor:'2026-01-29',year:2026},
    {id:880,collection_point:'Сургут',first_anchor:'2026-01-16',second_anchor:'2026-02-13',year:2026}
  ];
  state.data.flight_dates = [
    {id:771,collection_point:'Сургут',date:'2026-01-07',cycle_id:770,sequence:1,note:'Первая последовательность рейса. Цикл от 07.01.2026 / 29.01.2026'},
    {id:772,collection_point:'Сургут',date:'2026-01-29',cycle_id:770,sequence:2,note:'Вторая последовательность рейса. Цикл от 07.01.2026 / 29.01.2026'},
    {id:881,collection_point:'Сургут',date:'2026-01-16',cycle_id:880,sequence:1,note:'Первая последовательность рейса. Цикл от 16.01.2026 / 13.02.2026'},
    {id:882,collection_point:'Сургут',date:'2026-02-13',cycle_id:880,sequence:2,note:'Вторая последовательность рейса. Цикл от 16.01.2026 / 13.02.2026'}
  ];
  state.data.schedule_types = snapTypes.concat([
    {id:773,collection_point:'Сургут',name:'Сург-Тал-Сург 7',pair_name:'Сург-Тал-Сург 7.',cycle_id:770,phase:'A',active:true},
    {id:774,collection_point:'Сургут',name:'Сург-Тал-Сург 7.',pair_name:'Сург-Тал-Сург 7',cycle_id:770,phase:'B',active:true},
    {id:883,collection_point:'Сургут',name:'Сург-Тал-Сург 16',pair_name:'Сург-Тал-Сург 16.',cycle_id:880,phase:'A',active:true},
    {id:884,collection_point:'Сургут',name:'Сург-Тал-Сург 16.',pair_name:'Сург-Тал-Сург 16',cycle_id:880,phase:'B',active:true}
  ]);
  const empBase = agEmployee();
  const syntheticSurgut = {...empBase, collection_point:'Сургут', schedule_type:'Сург-Тал-Сург 7'};
  const p7 = buildByFlights(syntheticSurgut,'2026-01-07','2026-02-28');
  const p16 = buildByFlights({...syntheticSurgut,schedule_type:'Сург-Тал-Сург 16'},'2026-01-16','2026-02-28');
  // Existing linked standard pairs must work even if the saved phase is absent.
  const pairedTypes=state.data.schedule_types.filter(x=>[773,774,883,884].includes(x.id));
  for(const t of pairedTypes) delete t.phase;
  for(const [name,start,next] of [['Сург-Тал-Сург 7','2026-01-10','2026-01-29'],['Сург-Тал-Сург 16','2026-01-20','2026-02-13']]){
    for(const suffix of ['','.']){
      const p=buildByFlights({...syntheticSurgut,schedule_type:name+suffix,hire_date:'',fire_date:'',probation:false},start,'2026-02-20',11);
      if(p.days[start]?.plan!==(suffix?'В':'11')||p.days[next]?.state!==(suffix?'WORK':'FREE'))
        throw Error('Automatic dotted cycle phase failed: '+name+suffix);
    }
  }
  if(pairedTypes.some(t=>t.phase))throw Error('Phase lookup mutated stored graph types');
  for(const t of pairedTypes)t.phase=t.name.endsWith('.')?'B':'A';
  outcome.push({label:'Autograf: dotted pairs infer phase only on their own cycle',ok:true,error:''});
  // Actual DOM regression for ALT-07R: choose 10 h before confirming the type.
  const shiftSample={id:987655,tab_no:'R11-47-SHIFT',full_name:'Учебная смена',gender:'F',week_hours:36,shift_hours:11,collection_point:'Сургут',schedule_type:'',hire_date:'2025-12-25'};
  const beforeShiftTab=agTab, beforeShiftYear=agYear, beforeConfirm=window.confirm;
  state.data.employees.push(shiftSample);
  try {
    agYear=2026; go('autograf');setAgSection('constructor');constructorSetTab(shiftSample.tab_no);
    window.confirm=()=>true;
    const shiftSelect=document.getElementById('cshifthours');
    // A native select can visually change before its change event is delivered.
    shiftSelect.value='10';
    const typeSelect=document.querySelector('select[onchange="constructorScheduleChanged(this.value)"]');
    typeSelect.value='Сург-Тал-Сург 7.';
    typeSelect.dispatchEvent(new Event('change',{bubbles:true}));
    if(document.getElementById('cshifthours').value!=='10'||constructorSchedule!=='Сург-Тал-Сург 7.')throw Error('Selecting type discarded shift or type: '+JSON.stringify({shift:val('cshifthours'),type:constructorSchedule}));
    r11DateFields.enhanceInside(document.getElementById('page'));
    document.getElementById('cstart').value='2026-01-01';
    document.getElementById('cend').value='2026-02-20';
    const shiftButton=document.querySelector('button[onclick="runConstructor()"]');
    if(!shiftButton||shiftButton.disabled)throw Error('Constructor button unavailable: '+JSON.stringify({type:constructorSchedule,employee:agEmployee(),phase:scheduleObj(constructorEmp())}));
    shiftButton.click();
    if(!constructorPreview||constructorPreview.shift_hours!==10||constructorPreview.days['2026-01-01'].hours!==10||constructorPreview.days['2026-01-07'].hours!==0)
      throw Error('Actual constructor ignored selected 10-hour shift: '+JSON.stringify({toast:document.getElementById('toast')?.textContent,form:constructorForm,shift:val('cshifthours'),type:constructorSchedule,preview:constructorPreview&&{shift:constructorPreview.shift_hours,first:constructorPreview.days['2026-01-01'],dp:constructorPreview.days['2026-01-07']}}));
    if(employeeShiftHours({gender:'F'})!==10||employeeShiftHours({gender:'Ж'})!==10||employeeShiftHours({gender:'женщина'})!==10||employeeShiftHours({gender:'M'})!==11||employeeShiftHours({gender:'мужчина'})!==11||employeeShiftHours({gender:'F',shift_hours:11})!==11||employeeShiftHours({gender:'M',shift_hours:10})!==10)throw Error('Gender fallback or explicit shift preservation failed');
    const shiftAgain=document.getElementById('cshifthours');
    shiftAgain.value='11';shiftAgain.dispatchEvent(new Event('input',{bubbles:true}));
    if(constructorPreview||document.querySelector('#constructorPreviewBox button[onclick="applyConstructorPreview()"]'))
      throw Error('Changed shift left stale preview available for saving');
    if(document.getElementById('cshifthours')!==shiftAgain)throw Error('Shift change replaced its own DOM field');
    shiftAgain.value='10';shiftAgain.dispatchEvent(new Event('change',{bubbles:true}));
    runConstructor();
    if(constructorPreview?.shift_hours!==10||shiftSample.shift_hours!==11)
      throw Error('Preview must use 10 hours without writing employee card');
    const legacyFemale={id:987656,tab_no:'R11-47-LEGACY-F',full_name:'Учебная сотрудница без смены',gender:'F',week_hours:36,collection_point:'Сургут',schedule_type:'',hire_date:'2025-12-25'};
    go('employees');editEmp(legacyFemale);
    if(document.getElementById('eshifthours')?.value!=='10'||empPayload(legacyFemale,'').shift_hours!==10)
      throw Error('Legacy female without explicit shift must default to 10 hours in card and payload');
    if(employeeShiftHours({...legacyFemale,shift_hours:11})!==11)
      throw Error('Explicitly saved 11-hour female shift was overwritten by gender fallback');
    go('autograf');setAgSection('constructor');constructorSetTab(shiftSample.tab_no);
  } finally {
    window.confirm=beforeConfirm;
    state.data.employees=state.data.employees.filter(x=>x.id!==shiftSample.id);
    agYear=beforeShiftYear;constructorSetTab(beforeShiftTab);
  }
  outcome.push({label:'ALT-07R actual WebKit shift selection survives type confirmation and redraw',ok:true,error:''});
  // Employee's legal weekly norm is independent from a work-shift length.
  if (Math.abs(employeeNormHour({week_hours:36},{norm_hours:8})-7.2)>0.0001 ||
      Math.abs(employeeNormHour({week_hours:36},{norm_hours:7})-6.2)>0.0001 ||
      employeeNormHour({week_hours:40},{norm_hours:7})!==7 ||
      employeeNormHour({week_hours:36},{norm_hours:0})!==0)
    throw Error('Individual 36-hour norm or shortened working day failed');
  const lateHire = {...syntheticSurgut,hire_date:'2026-01-10',fire_date:'',probation:false,week_hours:36,shift_hours:10};
  const pLate = buildByFlights(lateHire,'2026-01-01','2026-01-28',10);
  if (Object.keys(pLate.days).some(d=>d<'2026-01-10') ||
      pLate.days['2026-01-10']?.plan!=='10' ||
      pLate.days['2026-01-10']?.hours!==10 ||
      pLate.days['2026-01-07'] ||
      Object.keys(pLate.days).length!==19 ||
      pLate.shift_hours!==10 || pLate.week_hours!==36)
    throw Error('Constructor recorded dates before hire or ignored 10-hour shift');
  const pExit = buildByFlights({...lateHire,fire_date:'2026-01-18'},'2026-01-01','2026-01-28',10);
  if (Object.keys(pExit.days).some(d=>d>'2026-01-18') ||
      Object.keys(pExit.days).length!==9)
    throw Error('Constructor recorded dates after termination');
  const maleTen = buildByFlights({...syntheticSurgut,week_hours:40,shift_hours:10,hire_date:''},'2026-01-07','2026-01-28',10);
  if (maleTen.days['2026-01-08']?.hours!==10 || maleTen.days['2026-01-07']?.plan!=='ДП')
    throw Error('10-hour work shift did not preserve flight day');
  outcome.push({label:'Autograf: 36/40 weekly norms, 10/11 shifts, hire and termination bounds',ok:true,error:''});

  if (p7.days['2026-01-07']?.plan!=='ДП' || p7.days['2026-01-29']?.plan!=='ДП' ||
      p7.days['2026-01-16']?.plan==='ДП' || p7.days['2026-02-13']?.plan==='ДП')
    throw Error('Cycle 7 constructor mixed another cycle’s dates');
  if (p16.days['2026-01-16']?.plan!=='ДП' || p16.days['2026-02-13']?.plan!=='ДП' ||
      p16.days['2026-01-07']?.plan==='ДП' || p16.days['2026-01-29']?.plan==='ДП')
    throw Error('Cycle 16 constructor mixed another cycle’s dates');
  state.data.schedule_types.push({id:885,collection_point:'Сургут',name:'Вид без цикла',phase:'A',active:true});
  let refusedUnbound = false;
  try { buildByFlights({...syntheticSurgut,schedule_type:'Вид без цикла'},'2026-01-07','2026-02-28'); }
  catch(e) { refusedUnbound = String(e.message).includes('несколько'); }
  if (!refusedUnbound) throw Error('Unbound type must not combine different Surgut cycles');
  state.data.schedule_types.pop();
  flightPoint='Сургут';flightYear=2026;setAgSection('flights');
  if (!flightCycleManagePanel().includes('исходные ДП 07.01.2026 / 29.01.2026') ||
      !flightCycleManagePanel().includes('исходные ДП 16.01.2026 / 13.02.2026'))
    throw Error('Both cycle cards must remain distinct in the UI');
  openCycleFlightEditor(772);
  if (document.getElementById('cycleeditdate')?.value!=='2026-01-29' ||
      !document.getElementById('cycleeditreason'))
    throw Error('Bound flight should have its own move-one-date editor');
  cancelCycleFlightEditor();
  state.data.schedule_types = snapTypes;
  state.data.flight_dates = snapFlights;
  state.data.flight_cycles = snapCycles;
  flightPoint=snapPoint;flightYear=snapYear;
  setAgSection('types');
  outcome.push({label:'Autograf: independent 7 and 16 cycles, isolated plans and one-flight editor',ok:true,error:''});
  outcome.push({label:'Autograf: vacation/constructor previews and schedule edit cancellation',ok:true,error:''});
  setAgSection('calendar');
  r11DateFields.enhanceInside(document.getElementById('page'));
  if (document.querySelectorAll('input[type="date"]:not(.emp-date-native)').length !==
      document.querySelectorAll('.r11-date-row input[type="date"]').length)
    throw Error('Date fields in another tab were not enhanced');
  outcome.push({label:'unified editable dates: probation, flights, anchors, invalid dates, clear, redraw',ok:true,error:''});
  setAgSection('graph');agSetView('year');check('autograf / yearly view');
  go('settings');check('settings / portable backup');
  if (!document.getElementById('portableBackupFile') ||
      !document.getElementById('portableBackupStatus') ||
      !document.getElementById('page').textContent.includes('Восстановить в отдельный профиль'))
    throw Error('Backup controls absent');
  portableBackupCheck(false);
  if (!document.getElementById('portableBackupStatus').textContent.includes('Выберите файл'))
    throw Error('Backup file validation absent');
  const backupInput=document.getElementById('portableBackupFile'),restoreButton=document.getElementById('portableBackupRestoreButton');
  if(!restoreButton?.disabled)throw Error('Restore must start disabled until the selected file is verified');
  const fileA={name:'backup-a.lcbackup',size:12},fileB={name:'backup-b.lcbackup',size:12};
  Object.defineProperty(backupInput,'files',{configurable:true,value:[fileA]});portableBackupSelectionChanged();
  if(!restoreButton.disabled)throw Error('New file selection enabled restore before validation');
  let confirmCalled=false,restoreConfirm=window.confirm;window.confirm=()=>{confirmCalled=true;return true};
  portableBackupCheck(true);window.confirm=restoreConfirm;
  if(confirmCalled)throw Error('Restore confirmation appeared before validation');
  portableBackupValidatedFile=fileA;portableBackupUpdateControls();
  if(restoreButton.disabled)throw Error('Successfully validated exact file did not enable restore');
  Object.defineProperty(backupInput,'files',{configurable:true,value:[fileB]});portableBackupSelectionChanged();
  if(!restoreButton.disabled)throw Error('Changing selected file did not revoke validation');
  confirmCalled=false;window.confirm=()=>{confirmCalled=true;return true};portableBackupCheck(true);window.confirm=restoreConfirm;
  if(confirmCalled)throw Error('Changing selected file left stale restore permission');
  if(!/^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}$/.test(portableBackupLocalDate('2026-11-29T05:00:00Z')))
    throw Error('Backup timestamp must display in local DD.MM.YYYY HH:MM:SS format');
  delete backupInput.files;portableBackupValidatedFile=null;portableBackupUpdateControls();
  outcome.push({label:'portable backup: exact-file verification gate, file-change revocation, local timestamp',ok:true,error:''});
  go('check');
  const frame=document.querySelector('#page iframe');
  const iframe=frame?.getAttribute('src')||'';
  return JSON.stringify({ready:true, outcome, iframe});
})()
"""


class Smoke:
    def __init__(self):
        self.done = False
        self.exit_code = 1
        self.attempts = 0
        self.window = Gtk.Window(title="LaborControl R11 CI WebKitGTK smoke")
        self.window.set_default_size(1200, 800)
        self.view = WebKit2.WebView()
        self.window.add(self.view)
        self.window.show_all()
        self.view.connect("load-failed", self.on_failure)
        self.view.connect("load-changed", self.on_load)
        GLib.timeout_add_seconds(45, self.on_timeout)
        self.view.load_uri(URL)

    def on_failure(self, view, event, failing_uri, error):
        print("WebKit load failed:", failing_uri, error, file=sys.stderr)
        self.finish(False)
        return False

    def on_load(self, view, event):
        if event == WebKit2.LoadEvent.FINISHED and not self.done:
            GLib.timeout_add(700, self.check)

    def check(self):
        if self.done:
            return False
        self.attempts += 1
        try:
            self.view.evaluate_javascript(SCRIPT, -1, None, None, None, self.on_js_result, None)
        except Exception as err:
            print("WebKit JS invocation failed:", err, file=sys.stderr)
            self.finish(False)
        return False

    def on_js_result(self, view, async_result, user_data):
        if self.done:
            return
        try:
            jsc_value = view.evaluate_javascript_finish(async_result)
            raw = jsc_value.to_string()
            data = json.loads(raw)
            if not data["ready"]:
                if self.attempts < 15:
                    GLib.timeout_add(300, self.check)
                    return
                raise RuntimeError("R11 state did not finish loading")
            failed = [x for x in data["outcome"] if not x["ok"]]
            for item in data["outcome"]:
                print(("FAIL" if not item["ok"] else "OK"), item["label"], item["error"], flush=True)
            if data.get("iframe") != "/tab2?embed=tab2":
                failed.append({"label": "same-origin Tab2", "error": str(data.get("iframe"))})
            if failed:
                print("WebKit UI failures:", failed, file=sys.stderr)
            self.finish(not failed)
        except Exception as err:
            print("WebKit JS check failed:", err, file=sys.stderr)
            self.finish(False)

    def on_timeout(self):
        if not self.done:
            print("WebKit test timed out", file=sys.stderr)
            self.finish(False)
        return False

    def finish(self, success):
        if self.done:
            return
        self.done = True
        self.exit_code = 0 if success else 1
        GLib.idle_add(Gtk.main_quit)


if __name__ == "__main__":
    try:
        smoke = Smoke()
        Gtk.main()
        if smoke.exit_code == 0:
            print("Real WebKitGTK screen navigation: PASS")
        raise SystemExit(smoke.exit_code)
    except Exception as exc:
        print("WebKit smoke setup failed:", exc, file=sys.stderr)
        raise SystemExit(1)
