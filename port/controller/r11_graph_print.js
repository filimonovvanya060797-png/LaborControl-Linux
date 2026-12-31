;(() => {
'use strict';

// Only the plan of the selected revision is a source for this form.
const defaults = {
  form:'СНГ-Т7', company:'Публичное акционерное общество «Сургутнефтегаз»',
  division:'Талаканское управление технологического транспорта №1',
  short:'Талаканского УТТ №1 ПАО «Сургутнефтегаз»',
  union:'ППО Талаканского УТТ №1', unit:'', protocol:'',
  role:'Заместитель начальника управления по экономическим вопросам', approver:''
};
const shortName = name => {
  const [last,...rest] = String(name||'').trim().split(/\s+/);
  return last+(rest.length?' '+rest.map(t=>t[0]+'.').join(''):'');
};
const period = bounds => formatDate(bounds.start)+' — '+formatDate(bounds.end);
const docNumber = n => '№'+(String(n||'').replace(/^№\s*/,'')||'__________');
const docDate = d => d ? formatDate(d) : '__.__.____';
const hourString = n => {
  const [a,b='0']=fmt(n).split(',');
  return a+','+b;
};
function graphData(live=agEmployee(),snap=graphRevisionPreviewData,through=4){
  const year=+agYear;
  if(!live || (snap && snap.employee_id!==live.id)) throw Error('Сначала откройте график сотрудника.');
  const emp=snap?.employee_snapshot||live, rev=snap||officialActiveRevision(live);
  const bounds=revisionBoundsFor(rev,emp,year);
  if(!bounds.valid) throw Error('У выбранной редакции нет периода в этом году.');
  const number=+revisionDisplayNumber(rev,live)||1;
  const changed=number>1;
  if(emp.is_quarter){
    const m=3*through, cutoff=iso(year,m,daysInMonth(year,m));
    if(cutoff<bounds.start)return null;
    if(cutoff<bounds.end)bounds.end=cutoff;
  }
  const origin=officialRevisionList(live)[0];
  const first=origin?.employee_snapshot||emp;
  const original=graphPeriod(first,year);
  const originalStart=origin?.effective_date;
  if(originalStart && originalStart>original.start && originalStart<=original.end) original.start=originalStart;
  if(origin?.graph_kind==='PROBATION' && origin.period_end && origin.period_end<original.end) original.end=origin.period_end;
  const days=snap ? snap.days_snapshot||[] : agIndexedDays().get(live.id)||[];
  const dm=new Map(days.map(d=>[d.date,d]));
  const leave=snap ? (snap.events_snapshot||[]).filter(x=>x.event_type==='VACATION') : vacEvents(live,year);
  const calendar=new Map(calRows(year).map(c=>[c.date,c]));
  const month=+bounds.start.slice(5,7);
  const quarter=1+3*Math.floor((month-1)/3);
  const acc={start:iso(year,emp.is_quarter?quarter:1,1),end:iso(year,12,31)};
  if(rev?.accounting_start>acc.start) acc.start=rev.accounting_start;
  if(emp.hire_date>acc.start) acc.start=emp.hire_date;
  let carry=0;
  if(changed){
    if(snap && !rev.control_date) carry=agNetHours(days,leave,acc.start,cAdd(bounds.start,-1));
    else carry=revisionCarryInfo(rev,live,acc).hours;
  }
  const rows=[], shifts=[];
  let total=carry, vacation=0, reduction=0, unknown=0, missing=0, missingOT=false;
  for(let m=month;m<=+bounds.end.slice(5,7);m++){
    if(m!==month && emp.is_quarter && m%3===1) total=0;
    const row={name:monthNames[m-1],month:m,work:0,hours:0,off:0,days:[],vac:0,reduction:0,missingOT:false};
    for(let d=1;d<=31;d++){
      // One planned code per date. Per-day hours never get a second print row.
      const date=iso(year,m,d);
      if(d>daysInMonth(year,m)){row.days.push('х');continue}
      if(date<bounds.start||date>bounds.end){row.days.push('–');continue}
      const rec=dm.get(date), cal=calendar.get(date);
      const code=String(rec?.plan||'').trim().toUpperCase();
      const hours=Number(rec?.plan_hours??rec?.hours)||0;
      if(!cal) unknown++;
      if(agOnLeave(leave,date) || code==='ОТ'){
        row.days.push('ОТ');
        if(cal?.day_type!=='HOLIDAY'){vacation++;row.vac++}
        if(!cal){missingOT=true;row.missingOT=true}
        const n=employeeNormHour(emp,cal);
        reduction+=n;row.reduction+=n;
        continue;
      }
      if(!code && !hours){missing++;row.days.push('');continue}
      const label=(code||fmt(hours)).replace('.',',');
      row.days.push(label);
      const match=/^(?:([12])\/)?(\d+(?:,\d+)?)$/.exec(label);
      if(match && Number(match[2].replace(',','.'))>0){
        // rec.shift belongs to the timesheet. Only the planned code sets night work here.
        const night=match[1]==='2';
        shifts.push({row,index:d-1,night,hours:match[2]});
      }
      if(code==='ДП'||code==='В'){
        row.off++;
      }else if(hours>0){
        row.work++;
        row.hours+=hours;
      }
    }
    total=roundedBalance(total+row.hours);
    row.total=total;
    rows.push(row);
  }
  // Only visible shifts count. A future night or one hidden by leave never
  // changes the notation of an earlier printout. Stored plans stay intact.
  const numbered=shifts.some(s=>s.night);
  for(const s of shifts)s.row.days[s.index]=(numbered?(s.night?'2/':'1/'):'')+s.hours;
  return {year,emp,rev,changed,number,bounds,original,rows,carry,vacation,reduction,missingOT,unknown,missing,
          archived:!!snap};
}

// Preview, native print and PDF share one black-on-white document.
const W=1680,H=1140;
function pageSVG(g,shared,base,change,full,ordinal,extra){
  const {emp,year,rows,changed,rev}=g;
  const unit=(emp.unit||'').trim()||shared.unit||'________________________';
  const unitGen=unit.replace(/^автоколонна(?=\s|№|$)/i,'автоколонны');
  const original=docNumber(base.number)+' от '+docDate(base.date);
  const name=shortName(emp.full_name);
  const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="'+(extra?1820:W)+'" height="'+H+'" viewBox="0 0 '+(extra?1820:W)+' '+H+'" font-family="Arial, Liberation Sans, sans-serif" fill="#000" role="img" aria-label="График рабочего времени">'];
  const ctx=document.createElement('canvas').getContext('2d'), widths=new Map();
  const measure=(s,size,bold=false)=>{
    const key=size+'/'+bold+'/'+s;
    if(!widths.has(key)){
      ctx.font=(bold?'bold ':'')+size+'px Arial, Liberation Sans, sans-serif';
      widths.set(key,ctx.measureText(s).width);
    }
    return widths.get(key);
  };
  function text(x,y,s,size=14,align='start',max=0,bold=false){
    if(s===''||s==null)return;
    const width=max ? measure(String(s),size,bold) : 0;
    const fit=width>max?' textLength="'+max+'" lengthAdjust="spacingAndGlyphs"':'';
    svg.push('<text x="'+x+'" y="'+y+'" text-anchor="'+align+'" font-size="'+size+'"'+fit+
             (bold?' font-weight="bold"':'')+'>'+esc(s)+'</text>');
  }
  const center=(x,y,w,s,size=14,bold=false)=>text(x+w/2,y,s,size,'middle',w-6,bold);
  function wrap(x,y,w,s,size,n,align='start',bold=false){
    const lines=[''];
    for(const t of String(s||'').split(/\s+/)){
      const i=lines.length-1, value=(lines[i]+' '+t).trim();
      if(i<n-1 && lines[i] && measure(value,size,bold)>w) lines.push(t);
      else lines[i]=value;
    }
    lines.forEach((t,i)=>text(x,y+i*(size+2),t,size,align,w,bold));
  }
  function line(x,y,x1,y1=y,stroke=1){
    svg.push('<path d="M'+x+' '+y+' L'+x1+' '+y1+'" fill="none" stroke="#000" stroke-width="'+stroke+'"/>');
  }
  svg.push('<rect width="100%" height="100%" fill="#fff"/>');
  if(full){
  text(4,17,shared.company,16,'start',870,true);
  text(4,36,shared.division,16,'start',870,true);
  line(4,40,660);
  text(4,53,'(наименование структурного подразделения)',12);
  text(4,83,unit,16,'start',590,true);
  line(4,87,525);
  text(4,100,'(наименование организационной единицы)',12);
  text(4,124,'График утверждён с учётом мотивированного мнения',15,'start',550,true);
  text(4,142,'выборного органа первичной профсоюзной организации',15,'start',550,true);
  text(4,160,shared.union,15,'start',530,true);
  line(4,164,535);
  text(4,177,'(наименование первичной профсоюзной организации)',12);
  text(4,197,shared.protocol||'протокол от «____» ____________ 20___ г. № _______',14,'start',545);
  text(W-4,16,'Форма '+shared.form,15,'end',300,true);
  text(1270,39,'УТВЕРЖДАЮ',17,'start',390,true);
  wrap(1270,65,400,shared.role,16,3,'start',true);
  line(1270,106,W-4);
  text(1270,119,'(должность руководителя структурного подразделения)',12,'start',400);
  text(W-6,157,shared.approver,17,'end',240,true);
  line(1270,161,W-4);
  text(1270,175,'(подпись, инициалы, фамилия)',12);

  center(550,169,580,'ГРАФИК '+docNumber(changed?change.number:base.number),19,true);
  const subtitle=(changed?'к графику '+original+' ':'')+'рабочего времени (сменности) работников';
  center(550,192,580,subtitle,15,true);
  if(changed)center(420,214,930,(change.date?'Изменение от '+docDate(change.date)+' · действует с ':'Изменение с ')+formatDate(rev.effective_date),16,true);
  center(0,237,W,unit,16,true);
  line(510,241,1170);
  center(0,254,W,'(наименование организационной единицы)',12);
  center(0,275,W,changed?'К графику, утверждённому на '+period(g.original)+'     ·     Период изменения '+period(g.bounds):'на '+period(g.bounds),15,true);
  center(0,289,W,'(период)',12);
  }else{
    const reference='График '+original+' рабочего времени (сменности) работников '+unitGen+' '+shared.short+' на '+period(changed?g.original:g.bounds)+' год';
    text(W-4,20,reference,15,'end',W-8,true);
    if(changed)text(W-4,43,'Изменение '+docNumber(change.number)+(change.date?' от '+docDate(change.date):'')+' с '+formatDate(rev.effective_date)+'     ·     '+period(g.bounds),15,'end',W-8,true);
  }

  const X=[1,30,144,332,405,1366,1405,1458,1530,1611,1679];
  const top=full?308:changed?56:33,mid=top+81,body=top+101;
  const bottom=extra?1819:W-1;
  if(extra)X.push(1749,bottom);
  const headY=y=>y+top-321;
  const rowHeight=Math.min(86,Math.floor((H-body-40)/rows.length));
  const end=body+rowHeight*rows.length;
  const col=(i,y,s,size=14,bold=false)=>center(X[i],y,X[i+1]-X[i],s,size,bold);
  function heading(i,lines){
    const y=top+45-7.5*(lines.length-1);
    lines.forEach((s,j)=>col(i,y+15*j,s,13,true));
  }
  heading(0,['№','п/п']);heading(1,['Фамилия,','инициалы','(месяц)']);
  heading(2,['Должность','(профессия)']);heading(3,['Табельный','номер']);
  col(4,headY(337),'Рабочие дни (смены)',14,true);
  col(4,headY(354),'(номер смены / продолжительность рабочего дня (смены) в часах)',13);
  center(X[5],headY(338),X[8]-X[5],'Всего',14,true);
  col(5,headY(379),'дней',12,true);col(6,headY(379),'часов',12,true);
  ['с начала','учётного','периода','(часов)'].forEach((s,i)=>col(7,headY(355)+i*14,s,12,true));
  heading(8,['Количество','выходных','дней']);heading(9,['Подпись']);
  for(let i=0;i<10;i++)col(i,headY(417),i+1,12);
  for(let d=0;d<31;d++)center(X[4]+31*d,headY(386),31,d+1,13,true);
  // The sequential number repeats once per accounting period.
  let startRow=0;
  rows.forEach((r,i)=>{
    if(i===rows.length-1 || (emp.is_quarter&&r.month%3===0)){
      col(0,body+(startRow+i+1)*rowHeight/2+5,ordinal,14);
      if(i!==rows.length-1)line(1,body+(i+1)*rowHeight,X[1],body+(i+1)*rowHeight,1.35);
      startRow=i+1;
    }
  });
  if(extra){heading(10,['Дни','отпуска']);heading(11,['Часы','отпуска'])}
  rows.forEach((r,i)=>{
    const y=body+i*rowHeight, baseY=y+rowHeight/2+5;
    text(X[1]+4,baseY-10,r.name,13,'start',107,true);
    text(X[1]+4,baseY+10,name,14,'start',106);
    const job=emp.position||'';
    wrap(X[2]+4,baseY-(measure(job,13)>179?8:0),179,job,13,2);
    col(3,baseY,emp.tab_no);
    r.days.forEach((label,d)=>{
      const x=X[4]+31*d;
      center(x,baseY,31,label,label.length>3?12:14);
    });
    [r.work,hourString(r.hours),hourString(r.total),r.off].forEach((v,j)=>col(j+5,baseY,v,14));
    if(extra){
      col(10,baseY,r.missingOT?'—':r.vac,14);
      col(11,baseY,r.missingOT?'—':hourString(r.reduction),14);
    }
    line(X[1],y+rowHeight,bottom,y+rowHeight,1.35);
  });
  for(const y of [top,mid,body,end])line(1,y,bottom,y,1.5);
  line(X[4],headY(360),X[5]);line(X[5],headY(344),X[8]);
  X.forEach((x,i)=>line(x,i===6||i===7?headY(344):top,x,end,1.35));
  for(let d=1;d<31;d++){
    const x=X[4]+31*d;
    line(x,headY(360),x,mid,0.95);
    line(x,body,x,end,0.95);
  }
  if(g.carry)text(4,end+24,'Учтено до начала редакции, ч.   '+hourString(g.carry),14);
  text(1190,end+24,'Отпуск, дн.   '+(g.missingOT?'—':g.vacation),14,'start',190,true);
  text(1410,end+24,'Отпуск, ч.   '+(g.missingOT?'—':hourString(g.reduction)),14,'start',255,true);
  svg.push('</svg>');
  return svg.join('');
}

// A one-bit DeviceGray image uses black ink only. Convert in strips to
// avoid a second full-page RGBA buffer. PDF rows are byte-aligned.
async function monoPage(svg){
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
  try {
    const img=new Image();
    await new Promise((resolve,reject)=>{
      img.onload=resolve;
      img.onerror=()=>reject(Error('Не удалось подготовить лист. Используйте «Печать».'));
      img.src=url;
    });
    const canvas=document.createElement('canvas');
    const w=canvas.width=img.naturalWidth*3,h=canvas.height=img.naturalHeight*3;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,0,0,w,h);
    const stride=Math.ceil(w/8), pixels=new Uint8Array(stride*h);
    for(let y=0;y<h;y+=64){
      const lines=Math.min(64,h-y), strip=ctx.getImageData(0,y,w,lines).data;
      for(let i=0,k=0;i<lines;i++){
        const offset=(y+i)*stride;
        for(let x=0;x<w;x++,k+=4){
          if(strip[k]>=128)pixels[offset+(x>>3)]|=128>>(x&7);
        }
      }
    }
    canvas.width=canvas.height=1;
    const raw=new Blob([pixels]);
    if(typeof CompressionStream==='function' && typeof raw.stream==='function'){
      const stream=raw.stream().pipeThrough(new CompressionStream('deflate'));
      return {w,h,bytes:await new Response(stream).blob(),filter:' /Filter /FlateDecode'};
    }
    return {w,h,bytes:raw,filter:''};
  }finally{URL.revokeObjectURL(url)}
}
async function savePDF(pages,title,progress){
  const chunks=[],offsets=[0];
  let len=0;
  function add(s){chunks.push(s);len+=typeof s==='string'?s.length:s.size}
  function obj(id,desc,body){
    offsets[id]=len;
    add(id+' 0 obj\n<< '+desc);
    if(body){
      add(' /Length '+(body.size||body.length)+' >>\nstream\n');
      add(body);add('\nendstream');
    }else add(' >>');
    add('\nendobj\n');
  }
  add('%PDF-1.4\n');
  obj(1,'/Type /Catalog /Pages 2 0 R');
  obj(2,'/Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+3*i)+' 0 R').join(' ')+']');
  for(let i=0;i<pages.length;i++){
    progress('Подготовка PDF · '+(i+1)+' из '+pages.length);
    const {w,h,bytes,filter}=await monoPage(pages[i].svg);
    const id=3+i*3, height=(802*h/w).toFixed(3);
    obj(id,'/Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources << /XObject << /Im '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R');
    obj(id+1,'','q 802 0 0 '+height+' 20 '+(575-height).toFixed(3)+' cm /Im Do Q');
    obj(id+2,'/Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceGray /BitsPerComponent 1'+filter,bytes);
  }
  const start=len;
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  offsets.slice(1).forEach(offset=>add(String(offset).padStart(10,'0')+' 00000 n \n'));
  add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(chunks,{type:'application/pdf'}));
  link.download=title+'.pdf';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

const css=`
#agPaper{position:fixed;inset:0;overflow:auto;z-index:100050;background:#e8eef5;color:#16273c;overscroll-behavior:contain;font-size:14px;text-align:left}
#agPaper *{box-sizing:border-box}
#agPaper [hidden]{display:none!important}
#agPaper header{position:sticky;top:0;display:flex;align-items:center;flex-wrap:wrap;gap:10px;background:#15233d;color:white;padding:12px 22px;z-index:2;box-shadow:0 3px 12px #14254319}
#agPaper header b{margin-right:auto;font-size:16px}
#agPaper header button,#agPaper button.soft{background:white;color:#24498a;padding:10px 15px}
#agPaper button.primary{background:#2656cf;color:white;padding:10px 16px}
#agPaper button:disabled{opacity:.55;cursor:default}
#agPaper button:focus-visible,#agPaper summary:focus-visible{outline:3px solid #75acff}
#agPaper details,#agPaper .paperNote{margin:12px auto;padding:13px 16px;background:white;border-radius:10px;max-width:1450px;width:96%}
#agPaper summary{color:#214790;cursor:pointer;font-weight:700}
#agPaper .fields,#agPaper .roster{display:grid;gap:10px 16px;grid-template-columns:repeat(auto-fit,minmax(min(295px,100%),1fr));margin:10px 0}
#agPaper .roster{overflow:auto;max-height:260px;padding:6px 0}
#agPaper label{margin:0;font-size:13px;color:#36475c}
#agPaper input:not([type=checkbox]){font-size:14px;width:100%;margin-top:4px;background:white;color:#17233b;padding:8px 10px;height:38px}
#agPaper input[type=checkbox]{vertical-align:middle;width:17px;height:17px;accent-color:#2656cf}
#agPaper .bar{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-top:12px}
#agPaper #quarterBar{display:flex;gap:12px;flex-wrap:wrap;align-items:center;width:96%;max-width:1450px;margin:12px auto;padding:10px 16px;background:#fff;border-radius:10px}
#agPaper #quarterBar label{font-weight:700;color:#214790;font-size:14px}
#agPaper #paperQuarter{width:auto;min-width:235px;padding:8px 12px;background:white;color:#17233b;font-size:14px}
#agPaper .bar button.soft{background:#ebf0fb}
#agPaper .hint{color:#51667c;font-size:13px;margin:8px 0}
#agPaper .paperNote{background:#fff5d8;color:#764d10}
#agPaper .paperNote[data-ok=yes]{background:#e2f6ee;color:#155339}
#agPaper .sheet{width:96%;max-width:1450px;margin:10px auto 22px;background:white;padding:2.35%;box-shadow:0 2px 9px #1728411c}
#agPaper svg{width:100%;height:auto;display:block}
#agPaper .caption{margin:auto;width:96%;max-width:1450px;color:#485c73;font-size:13px}
#agPaper .person{cursor:pointer;background:#f5f8fc;display:flex;gap:8px;align-items:center;border-radius:6px;padding:8px}
#agPaper .person:has(:checked){background:#e8efff}
@page{size:A4 landscape;margin:7mm}
@media print {
 html,body{height:auto!important;overflow:visible!important;margin:0!important;padding:0!important;background:white!important;display:block!important}
 body>:not(#agPaper),#agPaper .controls,#agPaper .caption,#agPaper header{display:none!important}
 #agPaper,#agPaper .sheets,#agPaper .sheet{position:static!important;display:block!important;height:auto!important;max-width:none!important;width:100%!important;margin:0!important;padding:0!important;overflow:visible!important;background:white!important;border:none!important;box-shadow:none!important;transform:none!important}
 #agPaper .sheet{break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always}
 #agPaper .sheet:last-child{break-after:auto;page-break-after:auto}
 #agPaper svg{display:block;width:100%;height:auto}
}
`;

function annual(g){
  return !g.changed && g.rev?.graph_kind!=='PROBATION' &&
    !(g.emp.probation && !g.emp.main_schedule_ready) &&
    g.bounds.start===iso(g.year,1,1);
}
function groupKey(g,shared){
  return g.year+'/'+(String(g.emp.unit||'').trim()||shared.unit||'');
}
function records(g,shared,settings){
  const employee=g.year+'/'+g.emp.id;
  return {
    group:settings.groups?.[groupKey(g,shared)]||{},
    personal:settings.employees?.[employee]||{},
    change:g.changed?settings.changes?.[employee+'/'+g.rev.id]||{}:{}
  };
}
function input(key,label,max=32,type='text'){
  return '<label>'+esc(label)+'<input type="'+type+'" name="'+key+'" maxlength="'+max+'" autocomplete="off"></label>';
}
function docInputs(key,label){
  return '<div class="fields">'+input(key+'-number',label+' · номер')+input(key+'-date',label+' · дата',10,'date')+'</div>';
}
function fields(g){
  return '<details id="agSharedFields" '+(g?'':'open')+'><summary>Утверждающий и организация · для всех графиков</summary>'+
    '<p class="hint">Замена должности или фамилии действует для всех сотрудников, в том числе при повторной печати архивов.</p>'+
    '<div class="fields">'+input('role','Должность утверждающего',108)+input('approver','Инициалы и фамилия',55)+'</div>'+
    '<div class="fields">'+input('company','Организация',104)+input('division','Структурное подразделение',104)+
    input('short','Краткое название для строки «работников …»',108)+input('unit','Орг. единица, если её нет в карточке',65)+
    input('union','Профсоюзная организация',78)+input('protocol','Строка протокола',70)+input('form','Код формы',22)+'</div></details>'+
    (g?'<details id="agDocFields"><summary>Номер и дата графика'+(g.changed?' · изменение с '+formatDate(g.rev.effective_date):'')+'</summary>'+
    '<p class="hint" id="agUnitHint"></p>'+docInputs('group','Исходный график')+
    '<p class="hint">Если у сотрудника отдельный исходный документ, заполните его реквизиты ниже. Пустые поля наследуют общие значения.</p>'+
    docInputs('personal','Только таб. № '+g.emp.tab_no)+(g.changed?docInputs('change','Изменение · редакция №'+g.number):'')+'</details>':'');
}


function open(sharedOnly=false){
  if(document.getElementById('agPaper'))return;
  if(!sharedOnly&&(graphGridBusy||graphGridDraft||assistantProposal?.preview)){
    throw Error('Сначала завершите редактирование или закройте предварительный расчёт.');
  }
  const g=sharedOnly?null:graphData(), source=state, active=document.activeElement;
  let settings=state.data.ag_print_settings||{},tag=state.ag_tag;
  const host=document.createElement('div');
  host.id='agPaper';
  host.setAttribute('role','dialog');
  host.setAttribute('aria-modal','true');
  host.setAttribute('aria-label',g?'Печать графика':'Реквизиты печати');
  const batch=g&&!g.archived;
  const roster=batch?(state.data.employees||[]).filter(e=>e.id!==g.emp.id&&!e.norm_pending&&
    String(e.unit||'').trim()===String(g.emp.unit||'').trim()&&revisionBoundsFor(officialActiveRevision(e),e,g.year).valid):[];
  const person=(e,first)=>'<label class="person"><input type="checkbox" data-person="'+e.id+'" '+(first?'checked disabled':'')+'>'+
    esc(e.tab_no)+' · '+esc(e.full_name)+'</label>';
  const heading=g?'Печать графика · '+esc(g.emp.tab_no)+' · '+g.year+(g.archived?' · архив':''):'Настройки печати графиков';
  host.innerHTML='<style>'+css+'</style><header><b>'+heading+'</b>'+
    '<button id="paperSave" class="'+(g?'soft':'primary')+'" disabled>Сохранить реквизиты</button>'+
    (g?'<button id="paperPDF">Сохранить PDF</button><button class="primary" id="paperPrint">Печать</button>':'')+
    '<button id="paperClose">Закрыть</button></header><div class="controls"><form id="paperFields">'+fields(g)+'</form>'+
    (g?'<div id="quarterBar" hidden><label for="paperQuarter">Печать для квартальщиков</label>'+
       '<select id="paperQuarter"><option value="1">I квартал · январь — март</option>'+
       '<option value="2">I–II кварталы · январь — июнь</option>'+
       '<option value="3">I–III кварталы · январь — сентябрь</option>'+
       '<option value="4">I–IV кварталы · январь — декабрь</option></select>'+
       '<span class="hint">У сотрудников с годовым учётом период не меняется.</span></div>'+
       '<details id="paperList"><summary id="paperCount">Состав печати</summary>'+
      (batch?'<div class="bar"><button type="button" class="soft" id="paperAll">Выбрать всех</button>'+
       '<button type="button" class="soft" id="paperOne">Только текущий</button></div>'+
       '<p class="hint">Сначала открытый сотрудник, затем отмеченные сотрудники той же орг. единицы по порядку списка. Печатаются действующие графики за '+g.year+' год. Другой документ, испытательный срок и график с середины года начинаются с полной шапки.</p>'+
       '<div class="roster">'+person(g.emp,true)+roster.map(e=>person(e,false)).join('')+'</div>':
       '<p class="hint">Архивная редакция печатается отдельно.</p>')+
       '<div class="bar"><label><input type="checkbox" id="paperContinue" '+(annual(g)?'':'disabled')+'> Начать с продолжения годового графика</label>'+
       '<label>Первый № п/п <input type="number" min="1" max="9999" value="1" id="paperFirst" style="width:84px"></label>'+
       '<label><input type="checkbox" id="paperExtra"> Столбцы дней и часов отпуска</label></div></details>':'')+
    '<div class="paperNote" role="status" hidden></div></div><div class="sheets"></div>';
  const $=sel=>host.querySelector(sel), form=$('form'), save=$('#paperSave'), note=$('.paperNote');
  const sheets=$('.sheets');
  const val=key=>form.elements.namedItem(key)?.value.trim()||'';
  const shared=()=>Object.fromEntries(Object.keys(defaults).map(k=>[k,val(k)]));
  const pair=key=>Object.fromEntries(['number','date'].map(k=>[k,val(key+'-'+k)]).filter(([,v])=>v));
  const docs=()=>({group:pair('group'),personal:pair('personal'),change:pair('change')});
  const cache=new Map(), chosen=()=>Array.from(host.querySelectorAll('[data-person]:checked')).map(el=>Number(el.dataset.person));
  let busy=false,dirty=false,renderId=0,pages=[],hint='';
  function status(s,ok=false){note.textContent=s;note.hidden=!s;note.dataset.ok=ok?'yes':'no'}
  function lock(on){
    busy=on;
    host.querySelectorAll('input,button,select').forEach(el=>{el.disabled=on||Number(el.dataset.person)===g?.emp.id||(el.id==='paperContinue'&&!annual(g))});
    if(g&&!pages.length)$('#paperPrint').disabled=$('#paperPDF').disabled=true;
    save.disabled=busy||!dirty;
  }
  function initial(){
    const init=settings.shared||defaults;
    for(const k of Object.keys(defaults))form.elements.namedItem(k).value=init[k]||'';
    if(g){
      const doc=records(g,shared(),settings);
      for(const type of ['group','personal','change'])for(const k of ['number','date']){
        const el=form.elements.namedItem(type+'-'+k);
        if(el)el.value=doc[type][k]||'';
      }
    }
  }
  function renderPages(){
    if(!g){status(dirty?'Изменения ещё не сохранены.':'');return}
    const sh=shared(), current=docs(), selected=chosen();
    const graphs=[],outside=[],q=+$('#paperQuarter').value;
    const others=roster.filter(e=>selected.includes(e.id));
    $('#quarterBar').hidden=!g.emp.is_quarter&&!others.some(e=>e.is_quarter);
    for(const e of [g.emp,...others]){
      const first=e.id===g.emp.id;
      const through=e.is_quarter?q:4;
      const key=e.id+'/'+through;
      if(!cache.has(key)){
        const data=first&&through===4 ? g : graphData(first?agEmployee():e,first?graphRevisionPreviewData:null,through);
        cache.set(key,data);
      }
      const item=cache.get(key);
      if(item)graphs.push(item);
      else outside.push(e.tab_no);
    }
    const unit=groupKey(g,sh).slice(5);
    $('#agUnitHint').textContent='Общие для '+g.year+' года · '+(unit||'сотрудники без орг. единицы')+'.';
    if(!g.emp.unit && groupKey(g,sh)!==groupKey(g,settings.shared||defaults)){
      const existing=records(g,sh,settings).group;
      const old=records(g,settings.shared||defaults,settings).group;
      if(JSON.stringify(current.group)===JSON.stringify(old) && Object.keys(existing).length){
        for(const k of ['number','date'])form.elements.namedItem('group-'+k).value=existing[k]||'';
        current.group=existing;
      }
    }
    const extra=$('#paperExtra').checked, start=Math.max(1,Math.min(9999,Math.trunc(+$('#paperFirst').value)||1));
    let ordinal=start,blank=false,missing=0,unknown=0;
    const chunks=[];
    let last='';
    pages=graphs.map((item,i)=>{
      const rec=item.emp.id===g.emp.id?current:records(item,sh,settings);
      const base={...current.group,...rec.personal};
      const key=JSON.stringify([unit,base.number,base.date,item.bounds.start,item.bounds.end]);
      const full=!annual(item)||(i===0?!$('#paperContinue').checked:!annual(graphs[i-1])||key!==last);
      if(i&&full) ordinal=1;
      last=key;
      if(!base.number||!base.date||(item.changed&&!rec.change.number))blank=true;
      missing+=item.missing;
      unknown+=item.unknown;
      const svg=pageSVG(item,sh,base,rec.change,full,ordinal++,extra);
      const caption='Лист '+(i+1)+' из '+graphs.length+' · '+item.emp.tab_no+' · '+item.emp.full_name+
                    (full?' · Полная шапка':' · Продолжение')+' · '+period(item.bounds);
      chunks.push('<div class="caption">'+esc(caption)+'</div><div class="sheet">'+svg+'</div>');
      return {svg,full};
    });
    sheets.innerHTML=chunks.join('');
    $('#paperCount').textContent='Состав печати · листов '+pages.length+' · А4, альбомная ориентация';
    const warnings=[];
    if(outside.length)warnings.push('График начинается после выбранного квартала. Не включены в печать таб. № '+outside.join(', ')+'. Выберите более поздний квартал.');
    $('#paperPrint').disabled=$('#paperPDF').disabled=!pages.length;
    if(!sh.approver||!sh.role)warnings.push('Укажите утверждающего в общих реквизитах.');
    if(!unit)warnings.push('Не указана организационная единица.');
    if(blank)warnings.push('Заполните номер и дату графика. Для изменения нужен свой номер.');
    if(missing)warnings.push('Дней без плана — '+missing+'. Пустые ячейки оставлены незаполненными.');
    if(unknown)warnings.push('Дат без производственного календаря — '+unknown+'. Неполные итоги отпуска отмечены прочерком.');
    hint=warnings.join(' ');
    status((dirty?'В предпросмотре есть несохранённые реквизиты. ':'')+hint);
  }
  function refresh(){
    clearTimeout(renderId);
    renderId=0;
    renderPages();
  }
  function close(){
    if(busy||(dirty&&!confirm('Закрыть без сохранения реквизитов?')))return;
    clearTimeout(renderId);
    host.remove();
    for(const el of inert)el.removeAttribute('inert');
    document.body.style.overflow=previous;
    if(active?.isConnected)active.focus({preventScroll:true});
  }
  function valid(){
    if(state!==source||tag!==state.ag_tag){
      status('График изменился. Закройте предпросмотр и откройте его заново.');
      return false;
    }
    return form.reportValidity();
  }
  const previous=document.body.style.overflow;
  const inert=Array.from(document.body.children).filter(e=>!e.hasAttribute('inert')&&!['SCRIPT','STYLE'].includes(e.tagName));
  if(g){
    const picker=$('#paperQuarter');
    picker.value=String(Math.max(1,Math.min(4,Math.ceil(+agMonth/3)||4)));
    picker.onchange=refresh;
  }
  initial();
  renderPages();
  for(const el of inert)el.setAttribute('inert','');
  document.body.style.overflow='hidden';
  document.body.append(host);
  $('#paperClose').focus({preventScroll:true});
  host.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close()}});
  $('#paperClose').onclick=close;
  form.onsubmit=e=>e.preventDefault();
  form.oninput=()=>{
    dirty=true;save.disabled=false;
    clearTimeout(renderId);renderId=setTimeout(refresh,130);
  };
  save.onclick=async()=>{
    if(!valid()||busy)return;
    refresh();
    const scope=g?{employee:g.emp.id,revision:g.rev?.id||0,year:g.year,...docs()}:null;
    const body=JSON.stringify({tag,shared:shared(),scope});
    lock(true);
    try {
      const result=await api('/api/autograf/print-settings',{method:'POST',headers:{'Content-Type':'application/json'},body});
      settings=result.settings;
      if(state===source&&state.ag_tag===tag){
        state.ag_tag=tag=result.ag_tag;
        state.data.ag_print_settings=settings;
        state.data.journal=result.journal;
      }
      dirty=false;
      initial();refresh();
      status('Реквизиты сохранены. Утверждающий общий для всех графиков. '+hint,!hint);
    }catch(e){status(e.message)}
    finally{lock(false)}
  };
  if(!g)return;
  $('#paperList').onchange=refresh;
  if(batch){
    const select=all=>{
      host.querySelectorAll('[data-person]:not(:disabled)').forEach(el=>{el.checked=all});
      refresh();
    };
    $('#paperAll').onclick=()=>select(true);
    $('#paperOne').onclick=()=>select(false);
  }
  function ready(){
    if(busy||!valid()||!$('#paperFirst').reportValidity())return false;
    if(renderId)refresh();
    if(dirty){status('Перед печатью нажмите «Сохранить реквизиты».');return false}
    return pages.length>0&&(!hint||confirm(hint+'\nПродолжить печать с этими данными?'));
  }
  $('#paperPrint').onclick=()=>{if(ready())window.print()};
  $('#paperPDF').onclick=async()=>{
    if(!ready())return;
    lock(true);
    try{
      const label=(pages.length>1?'комплект':String(g.emp.tab_no)).replace(/[^\wа-яА-ЯёЁ.-]/g,'_');
      await savePDF(pages,'График-'+g.year+'-'+label,s=>status(s,true));
      status(hint);
    }catch(e){status(e.message)}
    finally{lock(false)}
  };
}
window.agPrintOpen=sharedOnly=>{
  try{open(sharedOnly)}catch(e){toast(e.message,true)}
};
})();

