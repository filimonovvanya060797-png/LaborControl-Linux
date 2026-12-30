#!/usr/bin/env node
'use strict';

// Smoke-test the *actual embedded R11 JavaScript* without external packages or a browser.
// This catches ReferenceError / TypeError failures in screen rendering that Go tests
// and a successful GTK compilation cannot see.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.resolve(__dirname, '../r11_original.html'), 'utf8');
const match = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(match, 'R11 inline JavaScript script is missing');
const original = match[1];
const bootless = original.replace(/\bload\(\);\s*$/, '');
assert.notEqual(bootless, original, 'Could not isolate asynchronous load() from R11 UI');

function fixture(withEmployee) {
  const names = [
    'employees','days','rvd','events','journal','calendar','graph_versions',
    'graph_revisions','schedule_changes','schedule_types','flight_routes',
    'flight_dates','employee_flights','notes','manual_colors'
  ];
  const data = Object.fromEntries(names.map(name => [name, []]));
  if (withEmployee) {
    data.employees.push({
      id: 1, tab_no: '990001', full_name: 'Тестов Иван Иванович',
      position: 'Водитель', unit: 'Колонна 1',
      collection_point: 'Тюмень', schedule_type: '', is_quarter: false,
      hire_date: '', fire_date: '', probation: false,
      probation_end: '', main_schedule_ready: false, notes: ''
    });
    data.days.push({
      id: 2, employee_id: 1, date: '2026-11-20',
      plan: '1/8', plan_hours: 8, fact: '', fact_hours: 0,
      shift: 'DAY', state: 'WORK', comment: ''
    });
  }
  return {version:'test',data_path:'/tmp/r11-ui-smoke.json',data,discrepancies:[]};
}

function execute(config, state) {
  const elements = new Map();
  const errors = [];
  function getElement(id) {
    if (!elements.has(id)) {
      elements.set(id,{
        innerHTML: '', textContent:'', value:'', checked:false, disabled:false,
        style:{}, dataset:{}, files:[],
        focus() {}, click() {}, remove() {}, setSelectionRange(start,end) {this.selectionStart=start;this.selectionEnd=end}, setAttribute() {}, getAttribute() {return null},
        querySelector() {return null}, querySelectorAll(){return []}
      });
    }
    return elements.get(id);
  }
  const ctx = vm.createContext({
    console:{log(){},warn(){},error(...args){errors.push(args.map(String).join(' '))}},
    document:{getElementById:getElement,querySelector(){return null},querySelectorAll(){return []}},
    window:{scrollTo(){}},
    localStorage:{}, 
    setTimeout(){return 1},clearTimeout(){}, 
    alert(){}, confirm(){return false},prompt(){return ''},
    fetch(){throw new Error('UI rendering must not access a live backend')},
    URL,TextDecoder,TextEncoder,Blob
  });
  vm.runInContext(bootless,ctx,{filename:'r11_original.js',timeout:15000});
  vm.runInContext(
    'state='+JSON.stringify(state)+';normalize();agYear=2026;agMonth=11;calMonth=11;selectedDate="2026-11-20";agTab='+JSON.stringify(state.data.employees[0]?.tab_no||'')+';',
    ctx,{timeout:15000}
  );
  for (const step of config) {
    errors.length=0;
    const prepare=(step.archived ? 'graphRevisionPreviewId=10;graphRevisionPreviewData=state.data.graph_revisions[0];' : '')+(step.staleTab ? 'agTab='+JSON.stringify(step.staleTab)+';' : '')+(step.invalidEmployeeImport ? 'empImport={name:"errors.xlsx",head:["Табельный №","ФИО"],rows:[["","Без номера"]]};empImportMap={tab_no:"0",full_name:"1",position:"",unit:"",hire_date:"",fire_date:""};' : '')+(step.illustratedHelp ? 'guideSelected="employees-illustrated";guideIllustratedAnchor="excelload";' : '')+(step.incompatiblePoint ? 'empImport={name:"points.xlsx",head:["Табельный №","ФИО","Пункт сбора"],rows:[["990001","Тестов Иван Иванович","Уфа"]]};empImportMap=autoEmpMap(empImport.head);' : '')+(step.technicalVersion ? 'versionViewId=20;versionViewMode='+JSON.stringify(step.technicalVersion)+';' : '')+(step.lifecycleStatus ? 'employeeLifecycleStatus=function(){return '+JSON.stringify(step.lifecycleStatus)+';};' : '');
    const code=prepare+'current='+JSON.stringify(step.module)+';agSection='+JSON.stringify(step.section||'graph')+';agView='+JSON.stringify(step.view||'month')+';render();';
    try {vm.runInContext(code,ctx,{filename:'render-'+step.module+'-'+(step.section||''),timeout:15000})}
    catch (error) {throw new Error(step.label+': uncaught JavaScript error: '+error.stack)}
    const page=getElement('page').innerHTML;
    assert.ok(page.length > 0,step.label+': blank UI');
    assert.ok(!page.includes('Ошибка интерфейса'),step.label+': '+page.match(/Ошибка интерфейса[\s\S]{0,220}/)?.[0]);
    if(step.technicalVersion)assert.ok(page.includes('id="versionPreview"'),step.label+': selected technical version preview not shown');
    assert.equal(errors.length,0,step.label+': console.error: '+errors.join('\n'));
    if (step.verifyFlightPoints) {
      assert.ok(page.includes('<option value="Тюмень" selected>Тюмень</option>'),
        'Tyumen must remain selectable without flight routes, not silently switch to another point');
      assert.ok(page.includes('<option value="">Выберите пункт сбора</option>') ||
                page.includes('<option value="" >Выберите пункт сбора</option>'),
        'flight form must have an explicit blank placeholder');
      assert.ok(page.includes('id="fcpoint"'), 'cycle point selector must be present');
      const pts=vm.runInContext('flightPoints()',ctx);
      assert.ok(pts.includes('Тюмень'), 'known employee point missing from flight selector');
      assert.ok(pts.includes('Ленск'), 'existing UI point list must be reused');
      assert.equal(state.data.flight_routes.length,0,'fixture must not invent route records');
      vm.runInContext(
        "document.getElementById('fcpoint').value='Тюмень';"+
        "document.getElementById('fcfirst').value='2026-09-01';"+
        "document.getElementById('fcsecond').value='2026-01-30';"+
        "document.getElementById('fcyear').value='2026';"+
        "calcFlightCycle()",ctx);
      assert.equal(vm.runInContext('flightCyclePreview',ctx),null,
        'reversed anchor dates must not create a flight preview');
      assert.equal(state.data.flight_dates.length,0,'preview must not save any flight');
    }
    if (step.verifyFlightActionSafety) {
      assert.ok(page.includes('onclick="editFlightById(77)"'),'flight edit should use stable id');
      assert.ok(page.includes('onclick="deleteFlightById(77)"'),'flight delete should use stable id');
      assert.ok(!page.includes("onclick='editFlight("),'untrusted flight data must not be interpolated in HTML attributes');
      vm.runInContext('editFlightById(77)',ctx);
      assert.equal(getElement('flsubmit').textContent,'Сохранить изменения','edit mode must be clear');
      vm.runInContext('clearFlightForm()',ctx);
      assert.equal(getElement('flsubmit').textContent,'Добавить дату','cancel edit must return to new record');
      assert.equal(getElement('flid').value,'','cancel must clear id');
    }
    if (step.verifyAutografUX) {
      const rules=vm.runInContext(`(()=>{
        const e=agEmployee(),before=state.data.days,events=state.data.events,results=[];
        const rev={id:17,employee_id:e.id,status:'ACTIVE',effective_date:'2026-01-01',number:2};
        function evaluate(plans,r,start='2026-01-01',year=2026){
          state.data.days=plans.map((plan,i)=>({employee_id:e.id,date:cAdd(start,i),
            plan,plan_hours:planInfo(plan).hours,state:planInfo(plan).state}));
          const test=()=>revisionScopedValidation(e,year,r).issues
            .filter(issue=>['daynight','rest4','6090'].includes(issue.rule))
            .map(issue=>issue.phase?.count||issue.rule);
          const direct=test();
          if(JSON.stringify(withSummaryDayLookup(test))!==JSON.stringify(direct))throw Error('Несовпадение со сводом');
          return direct;
        }
        try{
          state.data.events=[];
          for(const r of [null,rev]){
            for(const plans of [['1/11','2/11'],['1/11','ДП','2/11'],['1/11','В','2/11'],['2/11','1/11'],
              ['В','В','В','ДП',...Array(27).fill('11')],['В','В','В',...Array(28).fill('11')]]){
              results.push(evaluate(plans,r));
            }
            for(const count of [59,60,61,89,90,91]){
              results.push(evaluate(Array(count).fill('11'),r).filter(Number.isInteger));
            }
            results.push(evaluate(['1/11','ДП','2/11'],r,'2026-12-30',2027));
            for(const year of [2026,2027]){
              results.push(evaluate(Array(61).fill('11'),r,'2026-12-12',year).filter(Number.isInteger));
            }
          }
          return results;
        }finally{state.data.days=before;state.data.events=events}
      })()`,ctx);
      const expected=[['daynight'],['daynight'],[],[],[],['rest4'],[],[],[61],[89],[90],[91],['daynight'],[61],[61]];
      assert.deepEqual(JSON.parse(JSON.stringify(rules)),[...expected,...expected],'phase and day/night rules');
      const el=getElement;
      el('fcpoint').value='Тюмень';el('fcfirst').value='2026-01-09';
      el('fcsecond').value='2026-01-30';el('fcyear').value='2026';
      vm.runInContext('calcFlightCycle()',ctx);
      const first=vm.runInContext('flightCyclePreview',ctx);
      const cycleScope=vm.runInContext(`(()=>{let types=state.data.schedule_types,cycles=state.data.flight_cycles,flights=state.data.flight_dates;try{state.data.flight_cycles=[{id:9,collection_point:'Тюмень',first_anchor:'2026-01-09',second_anchor:'2026-01-30'},{id:16,collection_point:'Тюмень',first_anchor:'2026-01-16',second_anchor:'2026-02-13'}];state.data.schedule_types=[{id:90,name:'Только цикл 9',collection_point:'Тюмень',cycle_id:9,phase:'A'},{id:160,name:'Чужой цикл 16',collection_point:'Тюмень',cycle_id:16,phase:'A'}];let text=fcScheduleMeaning({point:'Тюмень',first:'2026-01-09',second:'2026-01-30'}),fresh=fcScheduleMeaning({point:'Тюмень',first:'2026-01-10',second:'2026-01-31'});return {text,fresh}}finally{state.data.schedule_types=types;state.data.flight_cycles=cycles;state.data.flight_dates=flights}})()`,ctx);
      assert.ok(cycleScope.text.includes('Только цикл 9'),'existing cycle must show its own type');
      assert.ok(!cycleScope.text.includes('Чужой цикл 16'),'other cycle types must never leak into preview');
      assert.equal(cycleScope.fresh,'','new cycle must not display existing city pairs');
      const compactCycle=vm.runInContext(`(()=>{let old=state.data.flight_dates,p=flightPoint,y=flightYear,ed=cycleFlightEditorId;try{flightPoint='Тюмень';flightYear=2026;cycleFlightEditorId=91;state.data.flight_dates=[{id:91,cycle_id:9,collection_point:'Тюмень',date:'2026-01-09',note:'Цикл от 09.01.2026 / 30.01.2026'},{id:92,cycle_id:9,collection_point:'Тюмень',date:'2026-01-30',note:'Цикл от 09.01.2026 / 30.01.2026'}];return flightCycleManagePanel()}finally{state.data.flight_dates=old;flightPoint=p;flightYear=y;cycleFlightEditorId=ed}})()`,ctx);
      assert.ok(compactCycle.includes("class='cycle-flight-grid'")&&compactCycle.includes("cycle-flight-item-open"),'compact grid and expanded editor required');
      assert.ok(compactCycle.includes("id='fcsel_91'")&&compactCycle.includes("id='fcsel_92'")&&compactCycle.includes("openCycleFlightEditor(92)")&&compactCycle.includes("saveCycleFlightMove(91)"),'compact UI must preserve all existing actions');
      const summaryEqual=vm.runInContext(`(()=>{let source=state.data.days;try{let e=agEmployee();state.data.days=[...source,{employee_id:e.id,date:'2026-11-20',plan:'В',plan_hours:0},{employee_id:e.id+100,date:'2026-11-20',plan:'11',plan_hours:11},{employee_id:e.id,date:'2025-11-20',plan:'11',plan_hours:11}];let baseline=JSON.stringify([graphDayMap(e,2026),sumPlan(e,2026),validateGraph(e,2026)]);let indexed=withSummaryDayLookup(()=>JSON.stringify([graphDayMap(e,2026),sumPlan(e,2026),validateGraph(e,2026)]));return baseline===indexed&&summaryDayLookup===null}finally{state.data.days=source}})()`,ctx);
      assert.ok(summaryEqual,'summary index must preserve duplicate/order, year and employee semantics');
      const auxEqual=vm.runInContext(`(()=>{let e=agEmployee(),ev=state.data.events,rvd=state.data.rvd,notes=state.data.notes,colors=state.data.manual_colors;try{let d='2026-11-20';state.data.events=[{employee_id:e.id,date_from:d,date_to:d,event_type:'VACATION'},{employee_id:e.id,date_from:d,date_to:d,event_type:'RVD1'},{employee_id:e.id,event_type:'RVD_CANCEL',source_code:'RVD_CANCEL:41'},{employee_id:e.id+100,date_from:d,date_to:d,event_type:'SICK'}];state.data.rvd=[{id:41,employee_id:e.id,date_from:d,date_to:d,type:1},{id:42,employee_id:e.id+100,date_from:d,date_to:d,type:2}];state.data.notes=[{id:45,employee_id:e.id,date_from:d,date_to:d,text:'Заметка'}];state.data.manual_colors=[{employee_id:e.id,date:d,color:'pink'}];let sample=()=>JSON.stringify([eventsOnDate(d,e),activeRVDFor(e),cancelledRVD(e),notesOnDate(d,e),colorOnDate(d,e),visualFor(d,dayByDate(d,e))]);let expected=sample();return withGraphRenderDayLookup(e,sample)===expected&&graphRenderDayLookup===null}finally{state.data.events=ev;state.data.rvd=rvd;state.data.notes=notes;state.data.manual_colors=colors}})()`,ctx);
      assert.ok(auxEqual,'render indexes must preserve RVD cancellations, notes, colors and visual priority');
      assert.equal(first.gap,21,'actual training flight anchors must have 21-day gap');
      assert.equal(first.items.length,13,'2026 cycle must preview 13 flights');
      let ui=el('page').innerHTML;
      assert.ok(ui.includes('Отменить расчёт'),'flight preview must expose cancellation');
      assert.ok(ui.includes('id="fcfirst" type="date" value="2026-01-09"'),'preview must preserve first anchor');
      assert.ok(ui.includes('id="fcsecond" type="date" value="2026-01-30"'),'preview must preserve second anchor');
      assert.equal(state.data.flight_dates.length,0,'preview must never write flights');
      vm.runInContext('cancelFlightCyclePreview()',ctx);
      assert.equal(vm.runInContext('flightCyclePreview',ctx),null,'cancel must discard preview');
      vm.runInContext('render()',ctx);
      assert.ok(el('page').innerHTML.includes('id="fcfirst" type="date" value="2026-01-09"'),
        'cancel must retain editable input, not wipe it');
      vm.runInContext('calcFlightCycle()',ctx);
      el('fcsecond').value='2026-02-01';
      vm.runInContext('flightCycleInputsChanged()',ctx);
      assert.equal(vm.runInContext('flightCyclePreview',ctx),null,'editing a date invalidates stale preview');
      assert.equal(state.data.flight_dates.length,0,'edited preview must not save');
      vm.runInContext("vacationPreview={start:'2026-02-02',end:'2026-02-15',days:14,holidays:0,reduction:72,absence_days:14};vacationDraftNote='тестовое примечание'",ctx);
      const vacHtml=vm.runInContext('vacationPanel(agEmployee())',ctx);
      assert.ok(vacHtml.includes('Отменить расчёт'),'vacation preview requires explicit cancellation');
      assert.ok(vacHtml.includes('тестовое примечание'),'vacation preview must preserve a draft comment');
      vm.runInContext('cancelVacationPreview()',ctx);
      assert.equal(vm.runInContext('vacationPreview',ctx),null,'cancel vacation must discard preview');
      vm.runInContext("constructorPreview={warnings:[],phases:[],monthly:[],type:'Тест',days:{}}",ctx);
      const constructorHtml=vm.runInContext('constructorPreviewHtml()',ctx);
      assert.ok(constructorHtml.includes('Отменить расчёт'),'constructor must offer cancel');
      vm.runInContext('cancelConstructorPreview()',ctx);
      assert.equal(vm.runInContext('constructorPreview',ctx),null,'cancel constructor must discard preview');
      assert.equal(state.data.flight_dates.length,0,'cancellation must leave flights untouched');
    }
    if (step.checkCsv) {
      const parsed=vm.runInContext('parseCsvText('+JSON.stringify(step.checkCsv.text)+')',ctx);
      assert.equal(JSON.stringify(parsed),JSON.stringify(step.checkCsv.expected),step.label+': CSV parsed incorrectly');
    }
    if (step.verifyTermination) {
      const sample=state.data.employees[0];
      sample.hire_date='2026-11-01';sample.fire_date='2026-11-18';
      sample.probation=true;sample.probation_end='2026-11-20';
      sample.main_schedule_ready=false;
      state.data.days.push({id:98,employee_id:sample.id,date:'2026-11-18',plan:'1/8',plan_hours:8});
      state.data.days.push({id:99,employee_id:sample.id,date:'2026-11-19',plan:'1/8',plan_hours:8});
      vm.runInContext('state.data='+JSON.stringify(state.data),ctx);
      const period=vm.runInContext('graphPeriod(agEmployee(),2026)',ctx);
      assert.equal(period.start,'2026-11-01','hire date must bound graph start');
      assert.equal(period.end,'2026-11-18','termination must cut probation early');
      assert.equal(vm.runInContext("graphDateAllowed(agEmployee(),'2026-11-18')",ctx),true,'termination itself writable');
      assert.equal(vm.runInContext("graphDateAllowed(agEmployee(),'2026-11-19')",ctx),false,'after termination not writable');
      assert.equal(vm.runInContext("graphDateAllowed(agEmployee(),'2026-11-20')",ctx),false,'probation end must not override termination');
      const total=vm.runInContext('sumPlan(agEmployee(),2026)',ctx);
      assert.equal(total,8,'future historical plan cannot inflate plan total');
      const status=vm.runInContext('employeeLifecycleStatus(agEmployee()).text',ctx);
      assert.ok(status.includes('Уволен 18.11.2026'),'terminated status remains');
      assert.ok(status.includes('основной график не требуется'),'probation status exception remains');
      // Version cutoff and absence of termination in a different year.
      const bounds=vm.runInContext("revisionBoundsFor(null,agEmployee(),2026)",ctx);
      assert.equal(bounds.end,'2026-11-18','revision must end at termination');
      vm.runInContext("selectedDate='2026-11-18';selectAgDate('2026-11-19')",ctx);
      assert.equal(vm.runInContext('selectedDate',ctx),'2026-11-18','cannot select day after termination');
      // No termination: normal editing remains available.
      vm.runInContext("state.data.employees[0].fire_date=''",ctx);
      assert.equal(vm.runInContext("graphDateAllowed(agEmployee(),'2026-11-19')",ctx),true,'active employee must retain normal graph');
    }
    if (step.verifyDate) {
      for (const [raw,expected] of [
        ['01.11.2026','2026-11-01'],
        ['2026-11-18','2026-11-18'],
        ['',''],
        ['31.02.2026',null],
        ['29.02.2024','2024-02-29'],
        ['29.02.2025',null],
        ['1.11.2026',null],
        ['99.12.2026',null],
      ]) {
        const actual=vm.runInContext('employeeDateISO('+JSON.stringify(raw)+')',ctx);
        assert.equal(actual,expected,'employee date conversion failed: '+raw);
      }
      vm.runInContext("employeeDateSet('efire','2026-11-18')",ctx);
      assert.equal(getElement('efiretext').value,'18.11.2026','manual text must sync from ISO');
      vm.runInContext("employeeDateClear('efire')",ctx);
      assert.equal(getElement('efiretext').value,'','clear must empty the visible date');
      assert.equal(getElement('efire').value,'','clear must empty the persisted ISO value');
      vm.runInContext("document.getElementById('efiretext').value='15.11.2026';employeeDateTyped('efire')",ctx);
      assert.equal(getElement('efire').value,'2026-11-15','manual input must update the ISO value');
      // Ввод без точек: 2 и 4 цифры автоматически завершаются разделителем.
      for(const [digits,expected] of [
        ['0','0'],['01','01.'],['011','01.1'],['0111','01.11.'],
        ['01112026','01.11.2026'],['29112026','29.11.2026']
      ]){
        const input=getElement('ehiretext');input.value=digits;input.selectionStart=digits.length;input.selectionEnd=digits.length;
        vm.runInContext("employeeDateTyped('ehire')",ctx);
        assert.equal(input.value,expected,'date typing mask: '+digits);
      }
      assert.equal(getElement('ehire').value,'2026-11-29','eight-digit date must persist as ISO');
      // Прямое вставление ДД.ММ.ГГГГ и ISO также поддерживается.
      for(const [source,expected] of [
        ['18.11.2026','18.11.2026'],['2026-11-18','18.11.2026']
      ]){
        const input=getElement('ehiretext');input.value=source;input.selectionStart=source.length;input.selectionEnd=source.length;
        vm.runInContext("employeeDateTyped('ehire')",ctx);
        assert.equal(input.value,expected,'date paste mask: '+source);
        assert.equal(getElement('ehire').value,'2026-11-18','date paste must sync ISO');
      }
      // Удаление возле вставленных точек не блокирует курсор.
      let input=getElement('ehiretext');input.value='01.11.2026';input.selectionStart=3;input.selectionEnd=3;
      vm.runInContext("employeeDateKeydown({key:'Backspace',preventDefault(){}},'ehire')",ctx);
      assert.equal(input.value,'01.12.026','Backspace after automatic dot deletes nearest digit');
      input.value='01.11.2026';input.selectionStart=2;input.selectionEnd=2;
      vm.runInContext("employeeDateKeydown({key:'Delete',preventDefault(){}},'ehire')",ctx);
      assert.equal(input.value,'01.12.026','Delete before automatic dot deletes nearest digit');
      input.value='31022026';input.selectionStart=8;input.selectionEnd=8;
      vm.runInContext("employeeDateTyped('ehire')",ctx);
      assert.equal(input.value,'31.02.2026','impossible date should be visible for correction');
      assert.equal(getElement('ehire').value,'','impossible date must never be stored as ISO');
      let opened=false;getElement('ehirepicker').showPicker=()=>{opened=true};
      vm.runInContext("employeeDateOpenCalendar('ehire')",ctx);
      assert.ok(opened,'calendar button must open native date selector');
      vm.runInContext("employeeDateClear('ehire')",ctx);
      assert.equal(getElement('ehiretext').value,'','cross must clear text');
      assert.equal(getElement('ehire').value,'','cross must clear ISO');
    }
    if (step.verifyProbationMain) {
      vm.runInContext('prepareProbationMain()',ctx);
      const draft=vm.runInContext('probationMainContext()',ctx);
      assert.equal(draft.date,'2026-11-21');assert.equal(draft.end,'2026-11-25');assert.equal(draft.hours,'8','carry actual fact, not planned hours');
      assert.ok(getElement('page').innerHTML.includes('Подготовка основного графика'));
      assert.ok(getElement('page').innerHTML.includes('Следующий день после окончания испытательного срока из карточки'));
      assert.equal(vm.runInContext("graphPeriod(constructorEmp(),2026).end",ctx),'2026-11-25');
      assert.equal(vm.runInContext('state.data.graph_revisions.length',ctx),0,'preview action must not create empty revision');
    }
    if (step.verifyPermanentTransfer) {
      vm.runInContext('startPermanentTransfer()',ctx);
      assert.ok(getElement('page').innerHTML.includes('Новая должность'));
      assert.ok(getElement('page').innerHTML.includes('Предварительно рассчитать новый график'));
      assert.equal(vm.runInContext('state.data.graph_revisions.length',ctx),0,'opening transfer must not write');
    }
    if (typeof step.verifyPage === 'function') step.verifyPage(page);
    process.stdout.write('OK '+step.label+'\n');
  }
}

const screens = ['dashboard','employees','rvd','check','events','journal','help','settings']
  .map(module=>({module,label:module}));
const sections = ['graph','vacations','constructor','summary','calendar','types','flights','versions']
  .map(section=>({module:'autograf',section,label:'autograf / '+section}));
execute([{module:'dashboard',label:'empty dashboard'},{module:'employees',label:'empty employees'},{module:'autograf',label:'empty autograf'}],fixture(false));

const deletedSelectedEmployee = fixture(true);
deletedSelectedEmployee.data.graph_revisions.push({
  id:10,employee_id:99,number:1,status:'ARCHIVED',
  effective_date:'2026-11-01',reason:'Удалённый сотрудник',
  days_snapshot:[],events_snapshot:[],notes_snapshot:[],colors_snapshot:[]
});
execute([{
  module:'autograf',section:'graph',label:'deleted selected employee falls back to remaining employee',
  staleTab:'990099',archived:true,
  verifyPage(page) {
    assert.ok(page.includes('Тестов Иван Иванович'),'remaining employee should become selected');
    assert.ok(!page.includes('Просмотр архивной редакции'),'stale archive preview must be cleared');
  }
}],deletedSelectedEmployee);


execute([{
  module:'help',label:'illustrated employee handbook is accessible inside the Instruction tab',
  illustratedHelp:true,
  verifyPage(page){
    assert.ok(page.includes('id="employeeGuideFrame"'),'embedded illustration iframe must be visible');
    assert.ok(page.includes('src="/help/employees#excelload"'),'deep-link for import must resolve');
    assert.ok(page.includes('Ко всем главам'),'there must be a way back to general instructions');
  }
}],fixture(true));

execute([{
  module:'employees',label:'employee editable dates, calendar and help',verifyDate:true,
  verifyPage(page) {
    for(const id of ['ehiretext','efiretext','ehirepicker','efirepicker']) {
      assert.ok(page.includes('id="'+id+'"'),'employee date field missing: '+id);
    }
    assert.equal((page.match(/title="Очистить дату">×<\/button>/g)||[]).length,2,
      'both date fields need their own compact clear cross');
    assert.equal((page.match(/class="emp-date-row"/g)||[]).length,2,
      'hire and termination must have exactly one compact date row');
    assert.equal((page.match(/employeeDateOpenCalendar\('/g)||[]).length,2,
      'both date fields must offer calendar access');
    assert.equal((page.match(/maxlength="10"/g)||[]).length,2,
      'date fields should not allow more than DD.MM.YYYY');
    assert.ok(page.includes('ДД.ММ.ГГГГ'),'manual date format must be visible');
  }
}],fixture(true));

execute([{module:'autograf',section:'graph',label:'terminated employee calendar and norms ignore days after end',verifyTermination:true}],fixture(true));

// No configured flight_routes: collection points from employees and UI must still be selectable.
execute([{
  module:'autograf',section:'flights',
  label:'flight point selector uses existing points even without route records',
  verifyFlightPoints:true,
}],fixture(true));

const newLocation=fixture(true);
newLocation.data.employees[0].collection_point='Нижневартовск';
execute([{
  module:'autograf',section:'flights',
  label:'a custom employee collection point is offered without creating a route',
  verifyPage(page) {
    assert.ok(page.includes('<option value="Нижневартовск" selected>Нижневартовск>') ||
      page.includes('<option value="Нижневартовск" selected>Нижневартовск</option>'),
      'custom employee point must be selected in the flight form');
    assert.equal(newLocation.data.flight_routes.length,0,'the UI must not create a route');
  }
}],newLocation);

execute([{
  module:'autograf',section:'flights',
  label:'Autograf UX: flight-cycle preview/cancel/retain, vacation and constructor cancel',
  verifyAutografUX:true,
}],fixture(true));
const quotedFlight=fixture(true);
quotedFlight.data.flight_dates.push({id:77,collection_point:'Тюмень',date:'2026-11-22',source:'Ручной ввод',note:"О'Брайен <script>"});
execute([{module:'autograf',section:'flights',label:'Autograf flight actions safe for quotes and cancellable',verifyFlightActionSafety:true}],quotedFlight);

const unsafeName=fixture(true);
unsafeName.data.employees[0].full_name="О'Брайен \"Иван\" <Проверка>";
execute([{module:'employees',label:'employee edit button is safe for quotes and HTML',
  verifyPage(page) {
    assert.ok(page.includes('onclick="editEmpById(1)"'),'edit should use stable numeric ID');
    assert.ok(!page.includes("onclick='editEmp("),'employee JSON must not be interpolated into attributes');
    assert.ok(page.includes('О&#39;Брайен'),'apostrophe should be HTML-escaped');
  }}],unsafeName);
execute([{
  module:'employees',label:'invalid import button is disabled with an explanation',
  invalidEmployeeImport:true,
  verifyPage(page) {
    assert.ok(page.includes('Ошибок: 1'),'error count should be visible');
    assert.ok(page.includes('disabled style="opacity:.45;cursor:not-allowed"'),'button should be disabled');
    assert.ok(page.includes('Импорт недоступен: в файле 1 ошибка'),'reason for blocking import should be visible');
    assert.ok(page.includes('Записей из выбранного Excel/CSV: 1'),'import preview must explain what rows represent');
    assert.ok(page.includes('Пока ничего не сохранено'),'preview must explain data are not yet imported');
    assert.ok(page.includes('<th>№ записи</th>'),'preview table must number Excel records');
    assert.ok(page.includes('Не указан табельный номер'),'missing tab must be precise');
    assert.ok(page.includes('«Проверить файл»'),'guidance must reference actual button');
    assert.ok(!page.includes('Прочитать файл заново'),'guidance must never invent a button');
  }
}],fixture(true));
execute([{
  module:'employees',label:'quoted CSV with newlines and separators',
  checkCsv:{
    text:'Табельный №;ФИО;Подразделение\r\n42;"О""Нил; Иван\nПетрович";"Колонна 2"\r\n',
    expected:[['Табельный №','ФИО','Подразделение'],['42','О"Нил; Иван\nПетрович','Колонна 2']]
  }
}],fixture(true));


const incompatiblePoint=fixture(true);
incompatiblePoint.data.employees[0].schedule_type='Тюмень-А';
incompatiblePoint.data.schedule_types.push({
  id:3,collection_point:'Тюмень',name:'Тюмень-А',phase:'A',active:true
});
execute([{module:'employees',incompatiblePoint:true,
  label:'point import cannot silently retain incompatible assigned schedule',
  verifyPage(page) {
    assert.ok(page.includes('Вид графика «Тюмень-А» не подходит к пункту «Уфа»'),
      'incompatible schedule should be rejected before point import');
    assert.ok(page.includes('Ошибок: 1'),'point import must flag one error');
  }
}],incompatiblePoint);
const probationTransition = fixture(true);
Object.assign(probationTransition.data.employees[0],{hire_date:'2026-11-01',fire_date:'2026-11-25',probation:true,probation_end:'2026-11-20',gender:'M',week_hours:40});
Object.assign(probationTransition.data.days[0],{fact:'8',fact_hours:8,plan:'11',plan_hours:11});
execute([{module:'autograf',section:'graph',label:'prepare probation main without write',verifyProbationMain:true}],probationTransition);
execute([{module:'autograf',section:'versions',label:'permanent transfer form without write',verifyPermanentTransfer:true}],fixture(true));
const probationDisplay = fixture(true);
probationDisplay.data.employees[0].probation = true;
probationDisplay.data.employees[0].probation_end = '2027-04-14';
execute([{
  module:'autograf',section:'graph',label:'probation status is shown only once',
  lifecycleStatus:{kind:'neutral',code:'probation',text:'Испытательный срок до 14.04.2027.'},
  verifyPage(page) {
    assert.ok(page.includes('<b>Испытательный срок</b>'),'probation heading missing');
    assert.equal((page.match(/до 14\.04\.2027\./g)||[]).length,1,
      'the probation end date must be rendered once, not as a duplicate line');
    assert.ok(!page.includes('Испытательный срок: до 14.04.2027.'),
      'legacy duplicate prefix must not be rendered');
  }
}],probationDisplay);

execute([...screens,...sections,
  {module:'autograf',section:'graph',view:'year',label:'autograf / yearly graph'}
],fixture(true));

// A real user's R11 graph may already contain an official revision, notes,
// colors and a technical rollback snapshot. Exercise these distinct paths.
const versioned = fixture(true);
versioned.data.graph_revisions.push({
  id:10,employee_id:1,number:1,status:'ACTIVE',
  effective_date:'2026-11-01',schedule_type:'',reason:'Исходный график',
  days_snapshot:[...versioned.data.days],
  events_snapshot:[],notes_snapshot:[],colors_snapshot:[]
});
versioned.data.graph_versions.push({
  id:20,employee_id:1,year:2026,label:'Тест до изменения',days:[...versioned.data.days]
});
versioned.data.notes.push({
  id:30,employee_id:1,date_from:'2026-11-20',date_to:'2026-11-20',
  text:'Тестовое примечание',reminder:''
});
versioned.data.manual_colors.push({
  id:40,employee_id:1,date_from:'2026-11-20',date_to:'2026-11-20',
  color:'yellow'
});
execute([...sections,
  {module:'autograf',section:'graph',view:'year',label:'versioned / yearly graph'},
  {module:'autograf',section:'versions',technicalVersion:'view',label:'technical version / open previously saved version'},
  {module:'autograf',section:'versions',technicalVersion:'compare',label:'technical version / compare previously saved version'}
],versioned);

// Scale check: the intended workstation may hold two columns (~450 drivers).
const large = fixture(false);
for(let i=1;i<=450;i++){
  large.data.employees.push({
    id:i,tab_no:String(990000+i),full_name:'Водитель '+i,
    position:'Водитель',unit:i<=225?'Колонна 1':'Колонна 2',
    collection_point:'Тюмень',schedule_type:'',is_quarter:false,
    hire_date:'',fire_date:'',probation:false,probation_end:'',
    main_schedule_ready:false,notes:''
  });
}
execute([
  {module:'dashboard',label:'450 drivers / dashboard'},
  {module:'employees',label:'450 drivers / employees'},
  {module:'autograf',section:'graph',label:'450 drivers / active graph'}
],large);

// Regression path for viewing an archived official revision after a second
// official version becomes active; this exercises historic snapshot rendering.
const archived = fixture(true);
archived.data.graph_revisions.push(
  {id:10,employee_id:1,number:1,status:'ARCHIVED',
   effective_date:'2026-11-01',reason:'Исходный график',
   days_snapshot:[...archived.data.days],events_snapshot:[],
   notes_snapshot:[],colors_snapshot:[]},
  {id:11,employee_id:1,number:2,status:'ACTIVE',
   effective_date:'2026-11-21',reason:'Новая редакция',
   days_snapshot:[],events_snapshot:[],notes_snapshot:[],colors_snapshot:[]}
);
execute([
  {module:'autograf',section:'graph',label:'second official revision / current'},
  {module:'autograf',section:'versions',label:'second official revision / versions'},
  {module:'autograf',section:'graph',archived:true,label:'archived official revision / monthly snapshot'},
  {module:'autograf',section:'graph',archived:true,view:'year',label:'archived official revision / year snapshot'}
],archived);
// The individual route can use approved dates from different cycles. The cabin
// shift belongs to the employee. Leave masks the plan, not the underlying row.
for (const shift of [10, 11]) {
  const input = fixture(true);
  const e = input.data.employees[0];
  Object.assign(e, {week_hours:40, shift_hours:shift, schedule_type:'Тюмень 7'});
  const point = e.collection_point;
  input.data.schedule_types = [{name:e.schedule_type,collection_point:point,phase:'A',active:true,cycle_id:3}];
  input.data.flight_cycles = [3,4].map(id=>({id,collection_point:point}));
  input.data.flight_dates = ['2026-01-07','2026-01-29'].map((date,i)=>
    ({date,cycle_id:3+i,collection_point:point,sequence:1+i}));
  input.data.employee_flights = input.data.flight_dates.map((x,i)=>
    ({employee_id:1,date:x.date,collection_point:point,kind:i?'Улёт':'Прилёт'}));
  input.data.events = [{employee_id:1,event_type:'VACATION',date_from:'2026-01-12',date_to:'2026-01-16'}];
  const ctx = vm.createContext({input,console,URL,Blob,TextDecoder,TextEncoder,window:{},document:{},localStorage:{},setTimeout(){},clearTimeout(){}});
  vm.runInContext(bootless,ctx,{timeout:15000});
  const run = code=>vm.runInContext(code,ctx,{timeout:15000});
  run('state=input;normalize();agYear=2026;agMonth=1;agTab="990001"');
  const batch = run('flightMassCalcRow(agEmployee(),2026)');
  assert.ok(batch.best,batch.hard);
  assert.equal(batch.best.plan,16*shift);
  const plan = run("buildByFlights(agEmployee(),'2026-01-07','2026-02-25')");
  assert.equal(plan.monthly[0].plan,batch.best.plan);
  assert.equal(plan.days['2026-01-12'].hours,shift);
  assert.equal(plan.days['2026-01-07'].plan,'ДП');
  assert.equal(plan.days['2026-01-29'].plan,'ДП');
  assert.equal(plan.days['2026-01-30'].plan,'В');
  assert.equal(run('state.data.flight_dates.length'),2);
  run("state.data.employee_flights[1].kind='Прилёт'");
  assert.match(run('flightMassCalcRow(agEmployee(),2026).hard'),/порядок/);
  assert.throws(()=>run("buildByFlights(agEmployee(),'2026-01-07','2026-02-25')"),/порядок/);
}
console.log('R11 UI render smoke: PASS');
