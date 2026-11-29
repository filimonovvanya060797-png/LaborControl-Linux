package main

import (
 "encoding/json"
 "math"
 "os"
 "testing"
 "time"
)

// A reproducible, entirely synthetic V9 practice profile. Never reads the user's database.
// Only the optional CI output path is written; all API operations use t.TempDir().
func TestR11V9TrainingFixture(t *testing.T) {
 h:=newR11TestController(t)
 post:=func(path string, body any){
  t.Helper()
  b,err:=json.Marshal(body);if err!=nil{t.Fatal(err)}
  r11MustPost(t,h,path,string(b))
 }
 type cycle struct { point,name,first,second string }
 cycles:=[]cycle{
  {"Сургут","Сург-Тал-Сург 7","2026-01-07","2026-01-29"},
  {"Сургут","Сург-Тал-Сург 16","2026-01-16","2026-02-13"},
  {"Тюмень","Тюм-Тал-Тюм 9","2026-01-09","2026-01-30"},
  {"Тюмень","Тюм-Тал-Тюм 16","2026-01-16","2026-02-13"},
 }
 for _,c:=range cycles{post("/api/autograf/cycle/save",map[string]any{"collection_point":c.point,"first":c.first,"second":c.second,"year":2026,"create_types":true,"name":c.name})}
 type person struct { tab,name,gender,hire string; week,shift int; cycle int; probation string }
 people:=[]person{
  {"9201","Учебный Сотрудник 9201","M","2025-12-01",40,11,1,""},
  {"9202","Учебная Сотрудница 9202","F","2025-12-01",36,10,0,""},
  {"9203","Учебный Испытательный Срок","M","2026-02-04",40,11,3,"2026-05-04"},
  {"9204","Учебная Дата Увольнения","F","2025-12-25",36,11,2,""},
  {"9205","Учебная Пятидневка","F","2026-01-01",36,10,-1,""},
  {"9206","Учебный Постоянный Перевод","M","2026-01-01",40,11,1,""},
  {"9207","Учебная Норма 24","F","2026-01-01",24,10,-1,""},
 }
 for _,p:=range people{
  body:=map[string]any{"tab_no":p.tab,"full_name":p.name,"position":"Водитель","unit":"Учебная колонна","gender":p.gender,"hire_date":p.hire,"week_hours":p.week,"shift_hours":p.shift,"notes":"Синтетические данные V9. Не рабочий табель."}
  if p.cycle>=0{body["collection_point"]=cycles[p.cycle].point;body["schedule_type"]=cycles[p.cycle].name}
  if p.probation!=""{body["probation"]=true;body["probation_end"]=p.probation}
  post("/api/employee/save",body)
 }
 root:=readR11CoreState(t,h)
 if len(r11Rows(t,root,"employees"))!=len(people)||len(r11Rows(t,root,"flight_cycles"))!=4||len(r11Rows(t,root,"schedule_types"))!=8{t.Fatal("training fixture employees/cycles/pairs incomplete")}
 date:=func(s string)time.Time{d,err:=time.Parse("2006-01-02",s);if err!=nil{t.Fatal(err)};return d}
 // Curated expected training plans for two accepted scenarios. Flight anchors
 // alternate phases; no actual hours are invented for the probation employee.
 for _,scenario:=range []struct{person int;start,end string;want float64}{{2,"2026-02-04","2026-05-04",396},{3,"2026-01-01","2026-12-31",2002}}{
  p:=people[scenario.person];c:=cycles[p.cycle];a,b:=date(c.first),date(c.second)
  anchors:=[]time.Time{a,b};for next:=b.AddDate(0,0,28);next.Year()==2026;next=next.AddDate(0,0,28){anchors=append(anchors,next)}
  var emp map[string]json.RawMessage
  root=readR11CoreState(t,h)
  for _,row:=range r11Rows(t,root,"employees"){if r11String(row,"tab_no")==p.tab{emp=row;break}}
  if emp==nil{t.Fatal("missing training employee")}
  var edits []r11GridEdit;total:=0.0
  for day:=date(scenario.start);!day.After(date(scenario.end));day=day.AddDate(0,0,1){
   idx:=-1;for i,anchor:=range anchors{if !anchor.After(day){idx=i}}
   state,plan,hours:="FREE","В",0.0
   if idx>=0&&idx%2==0{state="WORK";plan="11";hours=11}
   if idx>=0&&day.Equal(anchors[idx]){plan="ДП";hours=0}
   before:=r11GridPlan{};after:=r11GridPlan{Plan:plan,Hours:hours,State:state}
   edits=append(edits,r11GridEdit{Date:day.Format("2006-01-02"),Before:&before,After:&after});total+=hours
  }
  if math.Abs(total-scenario.want)>1e-8{t.Fatalf("%s expected %v, got %v",p.tab,scenario.want,total)}
  guard,err:=r11ShiftSourceGuard(root,emp);if err!=nil{t.Fatal(err)}
  post("/api/autograf/shift/save",map[string]any{"employee_id":r11Int(emp,"id"),"tab_no":p.tab,"expected_updated_at":r11String(emp,"updated_at"),"revision_id":0,"schedule_type":c.name,"shift_hours":p.shift,"week_hours":p.week,"reason":"Учебная база V9","source_guard":guard,"edits":edits})
 }
 root=readR11CoreState(t,h)
 totals:=map[int64]float64{};for _,row:=range r11Rows(t,root,"days"){totals[r11Int(row,"employee_id")]+=r11Float(row,"plan_hours")}
 for _,row:=range r11Rows(t,root,"employees"){tab:=r11String(row,"tab_no");if tab=="9203"&&totals[r11Int(row,"id")]!=396||tab=="9204"&&totals[r11Int(row,"id")]!=2002{t.Fatal("training plan mismatch")}}
 if err:=atomicWrite(h.tab2Path(),[]byte(`{"schema_version":2,"next_id":1,"imports":[],"sap_records":[],"facts":[],"sz_rvd":[]}`));err!=nil{t.Fatal(err)}
 backup,err:=h.capturePortableBackup();if err!=nil{t.Fatal(err)}
 if !backup.Files[0].Present||!backup.Files[1].Present{t.Fatal("training backup incomplete")}
 if _,err=h.preparePortableRestore(backup);err!=nil{t.Fatal(err)}
 if output:=os.Getenv("R11_V9_TRAINING_OUTPUT");output!=""{
  raw,err:=json.MarshalIndent(backup,"","  ");if err!=nil{t.Fatal(err)}
  if err=os.WriteFile(output,raw,0600);err!=nil{t.Fatal(err)}
 }
}
