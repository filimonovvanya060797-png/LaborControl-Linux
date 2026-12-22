package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func agFixture(t *testing.T) (*controller,int64) {
	t.Helper()
	h:=newR11TestController(t)
	r11MustPost(t,h,"/api/employee/save",`{"tab_no":"AG1","full_name":"Учебная"}`)
	r11MustPost(t,h,"/api/day/save",`{"TabNo":"AG1","Date":"2026-12-10","Plan":"11","PlanHours":11}`)
	return h,r11Int(r11Rows(t,readR11CoreState(t,h),"employees")[0],"id")
}

func agView(t *testing.T,h *controller) r11AGRow {
	t.Helper()
	req:=httptest.NewRequest(http.MethodGet,"/api/state",nil)
	req.Header.Set("X-R11-View","autograf")
	rec:=httptest.NewRecorder()
	h.r11CoreAPI(rec,req)
	var data r11AGRow
	if rec.Code!=200 || json.Unmarshal(rec.Body.Bytes(),&data)!=nil || r11String(data,"ag_tag")=="" {
		t.Fatalf("view: %d %s",rec.Code,rec.Body.String())
	}
	return data
}

func agNoWrite(t *testing.T,h *controller,path,payload string) {
	t.Helper()
	before,err:=os.ReadFile(h.mainDBPath())
	if err!=nil { t.Fatal(err) }
	rec:=callR11Core(h,http.MethodPost,path,payload)
	after,err:=os.ReadFile(h.mainDBPath())
	if err!=nil || rec.Code<400 || rec.Code>=500 || !bytes.Equal(before,after) {
		t.Fatalf("expected rejection without write: %d %s %v",rec.Code,rec.Body.String(),err)
	}
}

func TestAGRestoreOnlyPlan(t *testing.T) {
	for _,official:=range []bool{false,true} {
		h,_:=agFixture(t)
		path,key,save:="/api/autograf/version/restore","graph_versions", "/api/autograf/version/create"
		if official { path,key,save="/api/autograf/revision/activate","graph_revisions","/api/autograf/revision/create" }
		r11MustPost(t,h,save,`{"tab_no":"AG1","year":2026,"effective_date":"2026-01-01","schedule_type":"A","reason":"До изменений"}`)
		item:=r11Rows(t,readR11CoreState(t,h),key)[0]
		payload:=fmt.Sprintf(`{"id":%d}`,r11Int(item,"id"))
		if official { r11MustPost(t,h,save,`{"tab_no":"AG1","effective_date":"2026-12-01","schedule_type":"B","reason":"После изменений"}`) }
		r11MustPost(t,h,"/api/day/save",`{"TabNo":"AG1","Date":"2026-12-10","Plan":"7","PlanHours":7,"Fact":"2/8","FactHours":8,"Shift":"NIGHT"}`)
		r11MustPost(t,h,path,payload)
		d:=r11Rows(t,readR11CoreState(t,h),"days")[0]
		if r11String(d,"plan")!="11" || r11String(d,"fact")!="2/8" || r11Float(d,"fact_hours")!=8 || r11String(d,"shift")!="NIGHT" {
			t.Fatalf("restore %s: %v",path,d)
		}
		if !official {
			r11MustPost(t,h,"/api/day/save",`{"TabNo":"AG1","Date":"2026-12-11","Fact":"8","FactHours":8}`)
			agNoWrite(t,h,path,payload)
		}
	}
}

func TestAGCommitRollbackAndStale(t *testing.T) {
	h,id:=agFixture(t)
	tag:=r11String(agView(t,h),"ag_tag")
	const path="/api/autograf/commit"
	first:=`{"date":"2026-12-10","before":{"plan":"11","hours":11},"after":{"plan":"10","hours":10,"state":"WORK"}}`
	second:=`{"date":"2026-12-11","before":{"plan":"11","hours":11},"after":{"plan":"10","hours":10,"state":"WORK"}}`
	makeBatch:=func(edits string,n int) string {
		return fmt.Sprintf(`{"Kind":"accept","AGTag":%q,"TabNo":"AG1","EmployeeID":%d,"year":2026,"Balance":%d,"GridEdits":[%s]}`,tag,id,n,edits)
	}
	agNoWrite(t,h,path,makeBatch(first+","+second,2))
	r11MustPost(t,h,path,makeBatch(first,1))
	agNoWrite(t,h,path,makeBatch(first,1))
	root:=readR11CoreState(t,h)
	versions:=r11Rows(t,root,"graph_versions")
	if len(versions)!=1 || r11String(r11Rows(t,versions[0],"days")[0],"plan")!="11" || r11String(r11Rows(t,root,"days")[0],"plan")!="10" { t.Fatal("snapshot or write mismatch") }
	view:=agView(t,h)
	var light r11AGRow
	if err:=json.Unmarshal(view["data"],&light);err!=nil { t.Fatal(err) }
	v:=r11Rows(t,light,"graph_versions")[0]
	if v["days"]!=nil || r11Int(v,"day_count")!=1 { t.Fatal("archive in light state") }
	req:=httptest.NewRequest("GET","/api/autograf/version/view?id="+r11String(v,"id"),nil)
	req.Header.Set("X-R11-Tag",r11String(view,"ag_tag"))
	w:=httptest.NewRecorder()
	h.r11CoreAPI(w,req)
	if w.Code!=200 || !bytes.Contains(w.Body.Bytes(),[]byte(`"days"`)) { t.Fatal(w.Body.String()) }
}

func TestAGVacationOverlapAtomic(t *testing.T) {
	h,id:=agFixture(t)
	row:=func(a,b string) string { return fmt.Sprintf(`{"TabNo":"AG1","EmployeeID":%d,"DateFrom":%q,"DateTo":%q}`,id,a,b) }
	first:=row("2026-12-01","2026-12-05")
	prefix:=fmt.Sprintf(`{"Kind":"vacations","AGTag":%q,"Rows":[`,r11String(agView(t,h),"ag_tag"))
	agNoWrite(t,h,"/api/autograf/commit",prefix+first+","+row("2026-12-05","2026-12-08")+"]}")
	r11MustPost(t,h,"/api/autograf/commit",prefix+first+","+row("2026-12-06","2026-12-08")+"]}")
	if len(r11Rows(t,readR11CoreState(t,h),"events"))!=2 { t.Fatal("vacations not committed together") }
}

func TestAGGridPatchAndFactGuard(t *testing.T) {
	h,id:=agFixture(t)
	r11MustPost(t,h,"/api/day/save",`{"TabNo":"AG1","Date":"2026-12-10","Fact":"8","FactHours":8}`)
	tag:=r11String(agView(t,h),"ag_tag")
	body:=fmt.Sprintf(`{"AGTag":%q,"Kind":"accept","year":2026,"Balance":1,"TabNo":"AG1","EmployeeID":%d,"GridEdits":[{"date":"2026-12-10","before":{"plan":"11","hours":11},"after":{"plan":"10","hours":10,"state":"WORK"}}]}`,tag,id)
	agNoWrite(t,h,"/api/autograf/commit",body)
	w:=callR11Core(h,"POST","/api/day/quick-save",body)
	if w.Code!=200 || !bytes.Contains(w.Body.Bytes(),[]byte(`"patch"`)) { t.Fatal(w.Body.String()) }
	agNoWrite(t,h,"/api/day/quick-save",body)
	row:=r11Rows(t,readR11CoreState(t,h),"days")[0]
	if r11Float(row,"fact_hours")!=8 || r11Float(row,"plan_hours")!=10 { t.Fatal("fact changed") }
}
