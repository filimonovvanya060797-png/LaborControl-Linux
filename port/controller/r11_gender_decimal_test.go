package main

import (
    "encoding/json"
    "fmt"
    "math"
    "net/http"
    "testing"
    "time"
)

func TestR11GenderImportDefaultsAndPreservation(t *testing.T) {
    h:=newR11TestController(t)
    create:=callR11Core(h,http.MethodPost,"/api/employee/batch",
      `{"employees":[{"tab_no":"M-01","full_name":"Тестовый мужчина","gender":"M","hire_date":"2026-11-01"},
                    {"tab_no":"F-01","full_name":"Тестовая женщина","gender":"F","hire_date":"2026-11-01"},
                    {"tab_no":"U-01","full_name":"Не указан пол","hire_date":"2026-11-01"}]}`)
    if create.Code!=http.StatusOK {t.Fatalf("batch failed: %s",create.Body.String())}
    rows:=r11EmployeeTestRows(t,h)
    if len(rows)!=3 {t.Fatalf("got %d rows",len(rows))}
    if r11String(rows[0],"gender")!="M"||r11Float(rows[0],"week_hours")!=40 {t.Fatalf("male default: %+v",rows[0])}
    if r11String(rows[1],"gender")!="F"||r11Float(rows[1],"week_hours")!=36 {t.Fatalf("female default: %+v",rows[1])}
    if r11String(rows[2],"gender")!=""||len(r11Raw(rows[2],"week_hours"))!=0 {t.Fatalf("unknown gender silently received a norm: %+v",rows[2])}
    oldID:=r11Int(rows[1],"id")
    update:=callR11Core(h,http.MethodPost,"/api/employee/batch",
      fmt.Sprintf(`{"employees":[{"id":%d,"tab_no":"F-01","full_name":"Тестовая женщина обновлена","unit":"Колонна 2"}]}`,oldID))
    if update.Code!=http.StatusOK {t.Fatalf("repeat batch status=%d: %s",update.Code,update.Body.String())}
    rows=r11EmployeeTestRows(t,h)
    if r11String(rows[1],"gender")!="F"||r11Float(rows[1],"week_hours")!=36 {t.Fatalf("repeat import erased gender/norm: %+v",rows[1])}
    before:=r11String(rows[1],"full_name")
    invalid:=callR11Core(h,http.MethodPost,"/api/employee/save",
      fmt.Sprintf(`{"id":%d,"tab_no":"F-01","full_name":"Искажённый","gender":"unknown"}`,oldID))
    if invalid.Code!=http.StatusBadRequest {t.Fatalf("invalid gender accepted: %d",invalid.Code)}
    if got:=r11String(r11EmployeeTestRows(t,h)[1],"full_name");got!=before {t.Fatalf("invalid update mutated employee: %q",got)}
}

func TestR11FractionalDayHoursPersist(t *testing.T) {
    h:=newR11TestController(t)
    create:=callR11Core(h,http.MethodPost,"/api/employee/save",
      `{"tab_no":"D-01","full_name":"Дробные смены","gender":"F","week_hours":36}`)
    if create.Code!=http.StatusOK {t.Fatal(create.Body.String())}
    for _,tc:=range []struct{date,plan string;hours float64}{
        {"2026-11-03","7.3",7.3},
        {"2026-11-04","1/9.2",9.2},
        {"2026-11-05","2/7.25",7.25},
        {"2026-11-06","10.5",10.5},
    }{
        body:=fmt.Sprintf(`{"TabNo":"D-01","Date":%q,"Plan":%q,"PlanHours":%v,"State":"WORK"}`,tc.date,tc.plan,tc.hours)
        r:=callR11Core(h,http.MethodPost,"/api/day/quick-save",body)
        if r.Code!=http.StatusOK {t.Fatalf("%s rejected: %d %s",tc.date,r.Code,r.Body.String())}
    }
    data:=readR11CoreState(t,h)
    var days []map[string]json.RawMessage
    if err:=json.Unmarshal(data["days"],&days);err!=nil {t.Fatal(err)}
    if len(days)!=4 {t.Fatalf("saved %d days, expected 4",len(days))}
    total:=float64(0)
    for _,d:=range days{total+=r11Float(d,"plan_hours")}
    if total<34.249999||total>34.250001 {t.Fatalf("fractional hours not preserved, total=%v",total)}
}


func TestR11FiveDayAtomicSaveAndModePreservation(t *testing.T) {
    h:=newR11TestController(t)
    create:=callR11Core(h,http.MethodPost,"/api/employee/batch",
      `{"employees":[{"tab_no":"FIVE","full_name":"Учебная пятидневка","gender":"F","week_hours":36,"hire_date":"2026-11-02","fire_date":"2026-11-04","notes":"Сохранить"},
                    {"tab_no":"OLD","full_name":"Старый вахтовый","gender":"M"}]}`)
    if create.Code!=http.StatusOK {t.Fatal(create.Body.String())}
    rows:=r11EmployeeTestRows(t,h)
    id:=r11Int(rows[0],"id")
    if len(r11Raw(rows[0],"work_mode"))!=0||len(r11Raw(rows[1],"work_mode"))!=0 {t.Fatal("constructor method must not be required in card")}
    update:=callR11Core(h,http.MethodPost,"/api/employee/save",
      fmt.Sprintf(`{"id":%d,"tab_no":"FIVE","full_name":"Учебная пятидневка","position":"Техник"}`,id))
    if update.Code!=http.StatusOK {t.Fatal(update.Body.String())}
    if row:=r11EmployeeTestRows(t,h)[0];len(r11Raw(row,"work_mode"))!=0||r11Float(row,"week_hours")!=36||r11String(row,"notes")!="Сохранить"{t.Fatal("partial employee update erased data")}
    old:=callR11Core(h,http.MethodPost,"/api/day/save",`{"TabNo":"FIVE","Date":"2026-11-02","Plan":"8","PlanHours":8,"Fact":"8","FactHours":8,"Comment":"Не стирать"}`)
    if old.Code!=http.StatusOK {t.Fatal(old.Body.String())}
    other:=callR11Core(h,http.MethodPost,"/api/day/save",`{"TabNo":"OLD","Date":"2026-11-02","Plan":"11","PlanHours":11}`)
    if other.Code!=http.StatusOK {t.Fatal(other.Body.String())}
    invalid:=callR11Core(h,http.MethodPost,"/api/autograf/five-day/save",
      fmt.Sprintf(`{"employee_id":%d,"week_hours":36,"days":[{"date":"2026-11-02","plan":"7.2","hours":7.2,"state":"WORK"},{"date":"2026-11-03","plan":"7","hours":7,"state":"WORK"}]}`,id))
    if invalid.Code!=http.StatusBadRequest {t.Fatalf("invalid preview accepted %d %s",invalid.Code,invalid.Body.String())}
    before:=readR11CoreState(t,h)
    var prior []map[string]json.RawMessage
    if err:=json.Unmarshal(before["days"],&prior);err!=nil{t.Fatal(err)}
    if len(prior)!=2||r11Float(prior[0],"plan_hours")!=8{t.Fatal("partial write after invalid preview")}
    valid:=callR11Core(h,http.MethodPost,"/api/autograf/five-day/save",
      fmt.Sprintf(`{"employee_id":%d,"week_hours":36,"days":[{"date":"2026-11-02","plan":"7.2","hours":7.2,"state":"WORK"},{"date":"2026-11-03","plan":"6.2","hours":6.2,"state":"WORK"},{"date":"2026-11-04","plan":"В","hours":0,"state":"FREE"}]}`,id))
    if valid.Code!=http.StatusOK {t.Fatalf("valid preview rejected: %d %s",valid.Code,valid.Body.String())}
    data:=readR11CoreState(t,h)
    var days,versions []map[string]json.RawMessage
    if err:=json.Unmarshal(data["days"],&days);err!=nil{t.Fatal(err)}
    if err:=json.Unmarshal(data["graph_versions"],&versions);err!=nil{t.Fatal(err)}
    if len(days)!=4||len(versions)!=1{t.Fatalf("days=%d versions=%d",len(days),len(versions))}
    if r11Float(days[0],"plan_hours")!=7.2||r11Float(days[0],"fact_hours")!=8||r11String(days[0],"comment")!="Не стирать"||r11Float(days[1],"plan_hours")!=11{t.Fatal("fact/comment or other employee changed")}
    if r11String(days[0],"construction_mode")!="FIVE_DAY"||r11LatestConstructionMode(rows[0],days)!="FIVE_DAY"{t.Fatal("source not saved on dates")}
    if len(r11Raw(r11EmployeeTestRows(t,h)[0],"work_mode"))!=0{t.Fatal("calendar construction changed employee card")}
    shift:=callR11Core(h,http.MethodPost,"/api/day/quick-save",`{"TabNo":"FIVE","Date":"2026-11-04","Plan":"11","PlanHours":11,"State":"WORK","ConstructionMode":"SHIFT"}`)
    if shift.Code!=http.StatusOK{t.Fatal(shift.Body.String())}
    after:=readR11CoreState(t,h)
    if err:=json.Unmarshal(after["days"],&days);err!=nil{t.Fatal(err)}
    if r11LatestConstructionMode(rows[0],days)!="SHIFT"||r11String(days[0],"construction_mode")!="FIVE_DAY"{t.Fatal("construction source changed outside selected date")}
    if len(r11Raw(r11EmployeeTestRows(t,h)[0],"work_mode"))!=0{t.Fatal("shift calculation changed card")}

}
func TestR11FiveDayNorms(t *testing.T) {
    for _,tc:=range []struct{week,normal,short float64}{{40,8,7},{36,7.2,6.2},{35,7,6},{24,4.8,3.8}} {
        if r11FiveDayNorm(8,tc.week)!=tc.normal||r11FiveDayNorm(7,tc.week)!=tc.short||r11FiveDayNorm(0,tc.week)!=0 {t.Fatalf("week %v failed",tc.week)}
    }
}

func TestR11FiveDayOfficial2026CalendarTotals(t *testing.T) {
    calendar:=map[string]map[string]json.RawMessage{}
    total,working,shortened:=0.0,0,0
    for d:=time.Date(2026,1,1,0,0,0,0,time.UTC);d.Year()==2026;d=d.AddDate(0,0,1){
        hours,err:=r11FiveDayBaseHours(d,calendar);if err!=nil{t.Fatal(err)}
        total+=hours
        if hours>0{working++;if hours==7{shortened++}}
    }
    if total!=1972||working!=247||shortened!=4{t.Fatalf("2026 calendar mismatch: hours=%v working=%d shortened=%d",total,working,shortened)}
    for _,tc:=range []struct{week,want float64}{{40,1972},{36,1774.4},{35,1725},{24,1181.6}}{
        got:=0.0
        for d:=time.Date(2026,1,1,0,0,0,0,time.UTC);d.Year()==2026;d=d.AddDate(0,0,1){base,_:=r11FiveDayBaseHours(d,calendar);got+=r11FiveDayNorm(base,tc.week)}
        if math.Abs(got-tc.want)>0.000001{t.Fatalf("2026 week %v: got %v, want %v",tc.week,got,tc.want)}
    }
}

func TestR11GridAtomicEditUndoAndStaleProtection(t *testing.T) {
    h:=newR11TestController(t)
    created:=callR11Core(h,http.MethodPost,"/api/employee/batch",`{"employees":[{"tab_no":"GRID","full_name":"Учебная сотрудница","gender":"F","week_hours":36,"hire_date":"2026-01-01","fire_date":"2026-01-03"},{"tab_no":"OTHER","full_name":"Другой сотрудник","gender":"M"}]}`)
    if created.Code!=http.StatusOK{t.Fatal(created.Body.String())}
    id:=r11Int(r11EmployeeTestRows(t,h)[0],"id")
    for _,body:=range []string{`{"TabNo":"GRID","Date":"2026-01-01","Plan":"10","PlanHours":10,"State":"WORK","Fact":"8","FactHours":8,"Comment":"Примечание"}`,`{"TabNo":"GRID","Date":"2026-01-02","Plan":"10","PlanHours":10,"State":"WORK"}`,`{"TabNo":"OTHER","Date":"2026-01-01","Plan":"11","PlanHours":11,"State":"WORK"}`}{
        x:=callR11Core(h,http.MethodPost,"/api/day/save",body);if x.Code!=http.StatusOK{t.Fatal(x.Body.String())}
    }
    old:=r11GridPlan{Plan:"10",Hours:10,State:"WORK",Comment:"Примечание"}
    next:=r11GridPlan{Plan:"9.2",Hours:9.2,State:"WORK",Comment:"Примечание"}
    old2:=r11GridPlan{Plan:"10",Hours:10,State:"WORK"}
    next2:=r11GridPlan{Plan:"7.3",Hours:7.3,State:"WORK"}
    write:=func(edits []r11GridEdit,revision int64) int {
        body,_:=json.Marshal(map[string]any{"TabNo":"GRID","EmployeeID":id,"RevisionID":revision,"GridEdits":edits})
        return callR11Core(h,http.MethodPost,"/api/day/quick-save",string(body)).Code
    }
    edits:=[]r11GridEdit{{Date:"2026-01-01",Before:&old,After:&next},{Date:"2026-01-02",Before:&old2,After:&next2}}
    read:=func() []map[string]json.RawMessage{var ds []map[string]json.RawMessage;if err:=json.Unmarshal(readR11CoreState(t,h)["days"],&ds);err!=nil{t.Fatal(err)};return ds}
    bad:=append([]r11GridEdit(nil),edits...);invalid:=r11GridPlan{Plan:"12",Hours:12,State:"WORK"};bad[1].After=&invalid
    if write(bad,0)!=http.StatusBadRequest||r11Float(read()[0],"plan_hours")!=10{t.Fatal("invalid second cell partially wrote first cell")}
    bad=append([]r11GridEdit(nil),edits...);bad[1].Date="2026-01-04"
    if write(bad,0)!=http.StatusBadRequest||r11Float(read()[0],"plan_hours")!=10{t.Fatal("out-of-employment paste mutated graph")}
    if write(edits,999)!=http.StatusBadRequest{t.Fatal("wrong revision accepted")}
    if write(edits,0)!=http.StatusOK{t.Fatal("valid grid edit failed")}
    ds:=read()
    if r11GridPlanOf(ds[0])!=next||r11GridPlanOf(ds[1])!=next2||r11Float(ds[0],"fact_hours")!=8||r11String(ds[0],"fact")!="8"||r11Float(ds[2],"plan_hours")!=11{t.Fatal("grid edit lost fact, comment or other employee")}
    if write(edits,0)!=http.StatusBadRequest{t.Fatal("stale original value accepted")}
    reverse:=[]r11GridEdit{{Date:edits[0].Date,Before:&next,After:&old},{Date:edits[1].Date,Before:&next2,After:&old2}}
    if write(reverse,0)!=http.StatusOK||r11GridPlanOf(read()[0])!=old||r11GridPlanOf(read()[1])!=old2{t.Fatal("undo failed")}
    empty:=r11GridPlan{};createdPlan:=r11GridPlan{Plan:"В",State:"FREE"}
    if write([]r11GridEdit{{Date:"2026-01-03",Before:&empty,After:&createdPlan}},0)!=http.StatusOK{t.Fatal("empty cell write failed")}
    if write([]r11GridEdit{{Date:"2026-01-03",Before:&createdPlan,After:&empty}},0)!=http.StatusOK{t.Fatal("empty cell undo failed")}
}


func TestR11ShiftBatchPreservesHistoryAndRejectsInvalidTail(t *testing.T){
    h:=newR11TestController(t)
    for _,q:=range []struct{path,body string}{
        {"/api/employee/save",`{"tab_no":"SHIFT-BATCH","full_name":"Учебный","gender":"M","week_hours":40,"shift_hours":11,"hire_date":"2026-02-04","collection_point":"Тюмень","probation":true,"probation_end":"2026-05-04"}`},
        {"/api/autograf/schedule-type/save",`{"collection_point":"Тюмень","name":"Тюм 16","phase":"A","active":true}`},
        {"/api/day/save",`{"TabNo":"SHIFT-BATCH","Date":"2026-02-04","Plan":"10","PlanHours":10,"State":"WORK","Fact":"8","FactHours":8,"Comment":"Сохранить"}`},
    }{rec:=callR11Core(h,http.MethodPost,q.path,q.body);if rec.Code!=200{t.Fatal(rec.Body.String())}}
    emp:=r11EmployeeTestRows(t,h)[0];id:=r11Int(emp,"id")
    old:=r11GridPlan{Plan:"10",Hours:10,State:"WORK",Comment:"Сохранить"}
    next:=r11GridPlan{Plan:"11",Hours:11,State:"WORK",Comment:"Сохранить"}
    empty:=r11GridPlan{};free:=r11GridPlan{Plan:"В",State:"FREE"}
    edits:=[]r11GridEdit{{Date:"2026-02-04",Before:&old,After:&next},{Date:"2026-02-05",Before:&empty,After:&free}}
    write:=func(edits []r11GridEdit,rev int64,stamp string) int{
        b,_:=json.Marshal(map[string]any{"employee_id":id,"tab_no":"SHIFT-BATCH","expected_updated_at":stamp,"revision_id":rev,"schedule_type":"Тюм 16","shift_hours":11,"week_hours":40,"reason":"Тест","edits":edits})
        rec:=callR11Core(h,http.MethodPost,"/api/autograf/shift/save",string(b))
        if rec.Code!=200{t.Log(rec.Body.String())};return rec.Code
    }
    before:=readR11CoreState(t,h)
    bad:=append([]r11GridEdit(nil),edits...);bad[1].Date="2026-05-05"
    if write(bad,0,r11String(emp,"updated_at"))!=400{t.Fatal("accepted outside probation")}
    after:=readR11CoreState(t,h)
    if string(before["days"])!=string(after["days"])||string(before["graph_versions"])!=string(after["graph_versions"]){t.Fatal("invalid batch changed days or versions")}
    if write(edits,0,r11String(emp,"updated_at"))!=200{t.Fatal("batch failed")}
    state:=readR11CoreState(t,h);var days,versions []map[string]json.RawMessage
    if json.Unmarshal(state["days"],&days)!=nil||json.Unmarshal(state["graph_versions"],&versions)!=nil{t.Fatal("invalid stored data")}
    if len(days)!=2||len(versions)!=1||r11Float(days[0],"fact_hours")!=8||r11String(days[0],"comment")!="Сохранить"||r11String(days[0],"construction_mode")!="SHIFT"||r11GridPlanOf(days[0])!=next{t.Fatal("history or fact lost")}
    if write(edits,0,r11String(r11EmployeeTestRows(t,h)[0],"updated_at"))!=400{t.Fatal("accepted stale original plan")}
    // An already-created, empty main revision must accept dates after probation.
    for _,q:=range []string{`{"tab_no":"SHIFT-BATCH","effective_date":"2026-02-04","schedule_type":"Тюм 16","reason":"Исходный график"}`,`{"tab_no":"SHIFT-BATCH","effective_date":"2026-05-05","schedule_type":"Тюм 16","reason":"Окончание испытательного срока","control_date":"2026-05-04","fixed_hours":11}`}{
        rec:=callR11Core(h,http.MethodPost,"/api/autograf/revision/create",q);if rec.Code!=200{t.Fatal(rec.Body.String())}
    }
    var revs []map[string]json.RawMessage
    if json.Unmarshal(readR11CoreState(t,h)["graph_revisions"],&revs)!=nil||len(revs)!=2{t.Fatal("revisions missing")}
    if write([]r11GridEdit{{Date:"2026-05-05",Before:&empty,After:&free}},r11Int(revs[1],"id"),r11String(r11EmployeeTestRows(t,h)[0],"updated_at"))!=200{t.Fatal("main revision continuation failed")}
}


// Journal #47: a failed main preview must leave no empty revision or changed fact.
func TestR11ProbationMainAtomicTransition(t *testing.T) {
 for _, recovery:=range []bool{false,true}{t.Run(fmt.Sprint(recovery),func(t *testing.T){
  h:=newR11TestController(t)
  r11MustPost(t,h,"/api/employee/save",`{"tab_no":"PMAIN","full_name":"Учебный","gender":"M","week_hours":40,"shift_hours":11,"hire_date":"2026-11-02","fire_date":"2026-11-06","collection_point":"Тюмень","schedule_type":"Тюм 16","probation":true,"probation_end":"2026-11-03"}`)
  r11MustPost(t,h,"/api/autograf/schedule-type/save",`{"collection_point":"Тюмень","name":"Тюм 16","phase":"A","active":true}`)
  r11MustPost(t,h,"/api/day/save",`{"TabNo":"PMAIN","Date":"2026-11-02","Plan":"11","PlanHours":11,"State":"WORK","Fact":"8","FactHours":8,"Comment":"Факт не менять"}`)
  rev:=int64(0)
  if recovery{
   r11MustPost(t,h,"/api/autograf/revision/create",`{"tab_no":"PMAIN","effective_date":"2026-11-02","schedule_type":"Тюм 16","reason":"Исходный график"}`)
   r11MustPost(t,h,"/api/autograf/revision/create",`{"tab_no":"PMAIN","effective_date":"2026-11-04","schedule_type":"Тюм 16","reason":"Окончание испытательного срока","control_date":"2026-11-03","fixed_hours":11}`)
   rev=r11Int(r11Rows(t,readR11CoreState(t,h),"graph_revisions")[1],"id")
  }
  e:=r11EmployeeTestRows(t,h)[0]
  guard,err:=r11ShiftSourceGuard(readR11CoreState(t,h),e);if err!=nil{t.Fatal(err)}
  empty:=r11GridPlan{};free:=r11GridPlan{Plan:"В",State:"FREE"}
  edits:=[]r11GridEdit{{Date:"2026-11-04",Before:&empty,After:&free},{Date:"2026-11-05",Before:&empty,After:&free},{Date:"2026-11-06",Before:&empty,After:&free}}
  send:=func(ds []r11GridEdit,confirmed bool)int{
   b,_:=json.Marshal(map[string]any{"employee_id":r11Int(e,"id"),"tab_no":"PMAIN","expected_updated_at":r11String(e,"updated_at"),"revision_id":rev,"schedule_type":"Тюм 16","shift_hours":11,"week_hours":40,"reason":"Окончание испытательного срока","edits":ds,"source_guard":guard,"probation_main":map[string]any{"start":"2026-11-04","end":"2026-11-06","fixed_hours":8,"confirmed":confirmed}})
   r:=callR11Core(h,http.MethodPost,"/api/autograf/shift/save",string(b));if r.Code!=200{t.Log(r.Body.String())};return r.Code
  }
  before:=readR11CoreState(t,h)
  if send(edits[:2],true)!=400||send(edits,false)!=400{t.Fatal("accepted incomplete/unconfirmed transition")}
  bad:=append([]r11GridEdit(nil),edits...);invalid:=r11GridPlan{Plan:"9",Hours:9,State:"WORK"};bad[2].After=&invalid
  if send(bad,true)!=400{t.Fatal("accepted invalid shift after revision preparation")}
  after:=readR11CoreState(t,h)
  for _,key:=range []string{"employees","days","graph_revisions","graph_versions","journal"}{if string(before[key])!=string(after[key]){t.Fatalf("failed transition mutated %s",key)}}
  if send(edits,true)!=200{t.Fatal("valid transition rejected")}
  after=readR11CoreState(t,h);rs:=r11Rows(t,after,"graph_revisions");days:=r11Rows(t,after,"days")
  if len(rs)!=2||r11String(rs[0],"graph_kind")!="PROBATION"||r11String(rs[0],"period_end")!="2026-11-03"||r11String(rs[1],"graph_kind")!="MAIN_AFTER_PROBATION"||r11Float(rs[1],"fixed_hours")!=8||r11String(rs[1],"hours_source")!="CONFIRMED_FACT"||len(days)!=4||r11Float(days[0],"fact_hours")!=8||r11String(days[0],"comment")!="Факт не менять"||!r11Bool(r11EmployeeTestRows(t,h)[0],"main_schedule_ready"){t.Fatal("main transition did not preserve fact, graph or period")}
  if recovery&&r11Int(rs[1],"id")!=rev{t.Fatal("duplicated existing main revision")}
  archived:=r11Rows(t,rs[0],"days_snapshot");if len(archived)!=1||r11Float(archived[0],"plan_hours")!=11{t.Fatal("temporary graph lost")}
  if send(edits,true)!=400{t.Fatal("duplicate transition accepted")}
  rec:=callR11Core(h,http.MethodPost,"/api/autograf/revision/activate",fmt.Sprintf(`{"id":%d}`,r11Int(rs[0],"id")));if rec.Code!=400{t.Fatal("protected archive restored into live fact")}
 })}
}


func TestR11PermanentTransferAtomicPreservesOldPlanAndFact(t *testing.T) {
 h:=newR11TestController(t)
 r11MustPost(t,h,"/api/employee/save",`{"tab_no":"TRANSFER","full_name":"Учебный","gender":"M","week_hours":40,"shift_hours":11,"hire_date":"2026-11-01","fire_date":"2026-11-06","position":"Водитель","collection_point":"Тюмень","schedule_type":"Тюм 16"}`)
 r11MustPost(t,h,"/api/autograf/schedule-type/save",`{"collection_point":"Тюмень","name":"Тюм 16","phase":"A","active":true}`)
 r11MustPost(t,h,"/api/day/save",`{"TabNo":"TRANSFER","Date":"2026-11-02","Plan":"11","PlanHours":11,"State":"WORK","Fact":"8","FactHours":8,"Comment":"Сохранить"}`)
 r11MustPost(t,h,"/api/day/save",`{"TabNo":"TRANSFER","Date":"2026-11-04","Plan":"11","PlanHours":11,"State":"WORK"}`)
 emp:=r11EmployeeTestRows(t,h)[0]
 old:=r11GridPlan{Plan:"11",Hours:11,State:"WORK"};empty:=r11GridPlan{};free:=r11GridPlan{Plan:"В",State:"FREE"};work:=r11GridPlan{Plan:"7.2",Hours:7.2,State:"WORK"}
 edits:=[]r11GridEdit{{Date:"2026-11-04",Before:&old,After:&free},{Date:"2026-11-05",Before:&empty,After:&work},{Date:"2026-11-06",Before:&empty,After:&work}}
 days:=[]map[string]any{{"date":"2026-11-04","plan":"В","hours":0,"state":"FREE"},{"date":"2026-11-05","plan":"7.2","hours":7.2,"state":"WORK"},{"date":"2026-11-06","plan":"7.2","hours":7.2,"state":"WORK"}}
 send:=func(ds []r11GridEdit,confirmed bool)int {
  b,_:=json.Marshal(map[string]any{"employee_id":r11Int(emp,"id"),"tab_no":"TRANSFER","expected_updated_at":r11String(emp,"updated_at"),"revision_id":0,"schedule_type":"","week_hours":36,"edits":ds,"days":days,"permanent_transfer":map[string]any{"start":"2026-11-04","end":"2026-11-06","position":"Техник","unit":"Колонна 1","collection_point":"Тюмень","week_hours":36,"norm_reason":"Учебное основание","confirmed":confirmed}})
  rec:=callR11Core(h,http.MethodPost,"/api/autograf/five-day/save",string(b));if rec.Code!=200{t.Log(rec.Body.String())};return rec.Code
 }
 before:=readR11CoreState(t,h)
 if send(edits[:2],true)!=400||send(edits,false)!=400{t.Fatal("accepted invalid transfer")}
 bad:=append([]r11GridEdit(nil),edits...);bad[0].After=&work
 if send(bad,true)!=400{t.Fatal("accepted mismatched plan after preparing transfer")}
 after:=readR11CoreState(t,h)
 for _,key:=range []string{"employees","days","graph_revisions","graph_versions","journal"}{if string(before[key])!=string(after[key]){t.Fatalf("failed transfer mutated %s",key)}}
 if send(edits,true)!=200{t.Fatal("valid transfer rejected")}
 after=readR11CoreState(t,h);revs:=r11Rows(t,after,"graph_revisions");current:=r11EmployeeTestRows(t,h)[0]
 if len(revs)!=2||r11String(revs[0],"status")!="ARCHIVED"||r11String(revs[1],"graph_kind")!="PERMANENT_TRANSFER"||r11String(revs[1],"accounting_start")!="2026-11-04"||r11Float(revs[1],"fixed_hours")!=0||r11String(current,"position")!="Техник"||r11Float(current,"week_hours")!=36||r11String(current,"hire_date")!="2026-11-01"{t.Fatal("transfer metadata incorrect")}
 archive:=r11Rows(t,revs[0],"days_snapshot");if len(archive)!=2||r11Float(archive[1],"plan_hours")!=11{t.Fatal("old future plan lost")}
 live:=r11Rows(t,after,"days");if len(live)!=4||r11Float(live[0],"fact_hours")!=8||r11String(live[0],"comment")!="Сохранить"||r11String(live[1],"plan")!="В"{t.Fatal("fact or new plan not preserved")}
 if send(edits,true)!=400{t.Fatal("duplicated transfer accepted")}
}


func TestR11ShiftSourceGuardRejectsChangedFlightAndIgnoresOtherPoint(t *testing.T) {
 h:=newR11TestController(t)
 r11MustPost(t,h,"/api/employee/save",`{"tab_no":"GUARD","full_name":"Учебный","gender":"M","collection_point":"Тюмень"}`)
 r11MustPost(t,h,"/api/autograf/cycle/save",`{"collection_point":"Тюмень","first":"2026-01-09","second":"2026-01-30","year":2026,"create_types":true,"name":"Тюм 9"}`)
 emp:=r11EmployeeTestRows(t,h)[0];root:=readR11CoreState(t,h)
 signature,err:=r11ShiftSourceGuard(root,emp);if err!=nil{t.Fatal(err)}
 payload:=map[string]json.RawMessage{};r11Put(payload,"source_guard",signature)
 r11MustPost(t,h,"/api/autograf/cycle/save",`{"collection_point":"Сургут","first":"2026-01-07","second":"2026-01-29","year":2026,"create_types":true,"name":"Сург 7"}`)
 if err:=r11CheckShiftSourceGuard(readR11CoreState(t,h),payload,emp,true);err!=nil{t.Fatal(err)}
 r11MustPost(t,h,"/api/autograf/cycle/save",`{"collection_point":"Тюмень","first":"2026-01-16","second":"2026-02-13","year":2026,"create_types":true,"name":"Тюм 16"}`)
 if err:=r11CheckShiftSourceGuard(readR11CoreState(t,h),payload,emp,true);err==nil{t.Fatal("stale flight source accepted")}
}
