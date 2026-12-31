#!/usr/bin/python3
"""Exercise the embedded assistant on an isolated, synthetic R11 controller."""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from pathlib import Path

from webkit_vacation import Screen, ORIGIN

ROOT = Path(__file__).resolve().parents[3]
FIXTURE = ROOT / "port/desktop/assistant-preview/print-training.cjs"


def exercise():
    page = Screen()
    page.wait("typeof state!=='undefined' && state?.data?.employees?.length===11")
    result = page.evaluate(r"""
    (()=>{
      const before=JSON.stringify(state.data);
      const check=(x,msg)=>{if(!x) throw Error(msg)};
      const select=(tab,day)=>{
        agYear=2026; agMonth=+day.slice(5,7); agView='year'; agSection='graph';
        agTab=tab;selectedDate=day;go('autograf');
        document.getElementById('openAg22').click();
      };
      const root=()=>document.querySelector('#ag22Dialog[open] > div')?.shadowRoot;
      const el=id=>root().getElementById(id);
      const count=()=>el('options').childElementCount;
      const best=()=>el('stats').lastChild.lastChild.textContent;
      const run=()=>el('settings').querySelector('button[type=submit]').click();
      const edit=(date)=>{
        const d=root().querySelector('[data-r11-for="start"]');
        d.value=date;d.dispatchEvent(new Event('input',{bubbles:true}));
      };
      const close=()=>{el('close').click(); check(!root(),'modal remained open')};
      const verifyAll=()=>{
        if(!el('more').hidden && el('more').getAttribute('aria-expanded')==='false') el('more').click();
        for(const b of Array.from(el('options').children)) {
          b.click();
          check(b.getAttribute('aria-pressed')==='true','selection');
          check(el('changes').rows.length>0,'empty changes');
          for(const tr of el('changes').rows)
            check(tr.cells[0].textContent.split('.').reverse().join('-')>=(el('start').value||el('start').min),'past');
        }
      };
      select('Т-007','2026-07-01');
      check(root()&&el('person').textContent.includes('Т-007'),'employee');
      check(el('summary').textContent.includes('Тюмень')&&el('summary').textContent.includes('Сургут'),'point');
      check(count()===74 && el('allow').checked && best()==='0 ч','automatic handovers');
      check(!el('start').value && !el('params').open,'manual date required');
      check(el('options').querySelectorAll('button:not([hidden])').length===5,'shortlist');
      check(!el('file')&&!el('employee')&&!el('open'),'offline controls');
      verifyAll();
      el('params').open=true;
      edit('01072026');el('allow').click();check(el('output').hidden,'stale hours');run();
      check(count()===6 && best()==='+10,6 ч','flight results');
      el('allow').click();run();
      check(count()===12 && best()==='0 ч','combined');verifyAll();
      edit('17');check(el('results').hidden,'stale date');edit('17072026');run();
      check(el('start').value==='2026-07-17' && el('description').textContent.includes('13.08.2026'),'pivot');
      const tag=state.ag_tag;
      try{
        state.ag_tag=tag+'-changed';el('options').firstChild.click();
        check(el('output').hidden && !el('notice').hidden,'stale version');
      }finally{state.ag_tag=tag}
      close();
      select('Т-002','2026-11-15');
      check(!count() && el('notice').textContent.includes('СЗ РВД'),'RVD review');
      close();
      select('Т-004','2026-11-15');
      check(!count() && !el('moveIndividual').checked,'personal default');
      el('params').open=true;el('moveIndividual').click();run();check(count()===3,'personal move');verifyAll();
      el('switchFirst').value=el('switchLast').value='2026-11-16';el('switchMode').value='1';
      el('switchForm').querySelector('button[type=submit]').click();
      check(el('switchResult').classList.contains('warn'),'shift rule');
      close();
      select('Т-003','2026-12-01');
      check(!el('params').open && !el('start').value,'five-day default');
      check(best()==='0 ч' && el('changes').rows.length===2,'five day '+best()+' '+count());
      close();
      for(const [id,n,nWithHours] of [[5,22,45],[6,28,31]]) {
        select('Т-00'+id,'2026-07-01');
        check(count()===nWithHours && best()==='0 ч','vacations with hours');
        el('params').open=true;el('allow').click();run();check(count()===n,'vacations');
        close();
      }
      select('Т-001','2026-07-01');
      check(count()===3 && !el('start').value && best()==='0 ч','outside cursor');
      const choices=el('options').textContent;
      close();
      select('Т-001','2026-12-31');
      check(choices===el('options').textContent,'cursor changed automatic results');
      el('params').open=true;el('allow').click();run();
      check(count()===2 && best()==='-1 ч','rotation');
      el('autoReset').click();check(choices===el('options').textContent,'restore');
      agSetTab('Т-002');check(!root(),'employee switch');
      agSetTab('Т-008');
      const byId=id=>document.getElementById(id);
      byId('agPrintGraph').click();
      byId('paperAll').click();
      const pages=()=>Array.from(document.querySelectorAll('#agPaper .sheet svg'),x=>x.textContent);
      const print=pages();
      check(print.length===4,'batch size');
      check(print[0].includes('УТВЕРЖДАЮ') && print[0].includes('ГРАФИК №37-16-02'),'first sheet');
      check(!print[1].includes('УТВЕРЖДАЮ') && print[1].includes('График №37-16-02 от 31.10.2025'),'continuation');
      check(print[2].includes('УТВЕРЖДАЮ') && print[2].includes('24.04.2026 — 23.07.2026'),'trial period');
      check(print[3].includes('к графику №37-16-02 от 31.10.2025') && print[3].includes('действует с 01.09.2026'),'amendment');
      function checkPlanOnly(q=4){
        document.querySelectorAll('#agPaper .sheet svg').forEach((svg,i)=>{
          check(svg.getAttribute('fill')==='#000','ink');
          check(svg.querySelectorAll('rect').length===1 && svg.querySelector('rect').getAttribute('fill')==='#fff','white paper');
          check(!svg.querySelector('text[fill],path:not([stroke="#000"])'),'coloured content');
          // Each test month has 31 populated cells, including dashes and invalid dates.
          const rows=new Map(), body=i===1?134:409;
          for(const t of svg.querySelectorAll('text[text-anchor="middle"]')){
            const x=+t.getAttribute('x'),y=+t.getAttribute('y');
            if(y<body||x<405||x>=1366)continue;
            rows.set(y,(rows.get(y)||0)+1);
          }
          check(rows.size===[q*3,q*3,4,4][i] && [...rows.values()].every(n=>n===31),'unexpected second line of hours');
        });
      }
      checkPlanOnly();
      const picker=byId('paperQuarter');
      check(picker.value==='4','December must select Q4');
      for(const q of [1,2,3,4]){
        picker.value=String(q);
        picker.dispatchEvent(new Event('change'));
        checkPlanOnly(q);
        const batch=pages();
        const end=['31.03','30.06','30.09','31.12'][q-1]+'.2026';
        check(batch[0].includes(end)&&batch[1].includes(end),'wrong print period '+q);
        check(!batch[0].includes('1/11')&&!batch[0].includes('2/11'),'number on day-only schedule');
        check(batch[1].includes('1/11')===(q>=3)&&batch[1].includes('2/11')===(q>=3),'July night '+q);
        check(batch[2]===print[2]&&batch[3]===print[3],'annual schedule clipped');
      }
      byId('paperExtra').click();
      checkPlanOnly();
      check(pages()[0].includes('Часыотпуска'),'vacation columns');
      byId('paperOne').click();
      check(pages().length===1,'single sheet');
      byId('paperContinue').click();
      check(!pages()[0].includes('УТВЕРЖДАЮ'),'individual continuation');
      byId('paperClose').click();
      agSetTab('Т-010');
      byId('agPrintGraph').click();
      check(byId('paperContinue').disabled && pages()[0].includes('УТВЕРЖДАЮ'),'forced trial header');
      byId('paperClose').click();
      check(JSON.stringify(state.data)===before,'controller data mutated');
      return 'OK';
    })()
    """)
    if result != "OK":
        raise RuntimeError(result)


def main():
    binary = Path(sys.argv[1]).resolve(strict=True)
    with tempfile.TemporaryDirectory() as profile:
        db = Path(profile) / "LaborControl/labor_control.json"
        db.parent.mkdir()
        original = subprocess.check_output(["node", str(FIXTURE)])
        db.write_bytes(original)
        token = uuid.uuid4().hex
        env = dict(os.environ, XDG_DATA_HOME=profile, LABORCONTROL_DESKTOP_MODE="1",
                   LABORCONTROL_DESKTOP_TOKEN=token)
        with subprocess.Popen([str(binary)], env=env) as server:
            try:
                for _ in range(100):
                    if server.poll() is not None:
                        raise RuntimeError("Test controller exited")
                    try:
                        with urllib.request.urlopen(ORIGIN + "/health", timeout=2) as r:
                            if json.load(r).get("desktop_instance") != token:
                                raise RuntimeError("Port in use by another controller")
                            break
                    except urllib.error.URLError:
                        time.sleep(.08)
                else:
                    raise RuntimeError("Test controller unavailable")
                exercise()
            finally:
                server.terminate()
        if db.read_bytes() != original:
            raise RuntimeError("Preview changed the database")
        print("WebKitGTK: seven assistant previews, four print forms, state and file unchanged")


if __name__ == "__main__":
    main()
