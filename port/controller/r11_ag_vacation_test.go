package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
)

// A reduced shift, a holiday and an ordinary working day must survive OT cancellation.
func TestAGVacationFiveDayOrder(t *testing.T) {
	for _, week := range []int{36, 40} {
		for _, first := range []bool{true, false} {
			t.Run(fmt.Sprintf("week%d/leaveFirst%t", week, first), func(t *testing.T) {
				h := newR11TestController(t)
				r11MustPost(t, h, "/api/employee/batch", fmt.Sprintf(
					`{"employees":[{"tab_no":"OT","full_name":"Учебный","week_hours":%d,"gender":%q}]}`, week, map[int]string{36:"F",40:"M"}[week]))
				id := r11Int(r11Rows(t, readR11CoreState(t, h), "employees")[0], "id")
				normal := float64(week) / 5
				reduced := normal - 1
				const save = "/api/autograf/five-day/save"
				const commit = "/api/autograf/commit"
				payload := func(masked bool) string {
					rows := []map[string]any{}
					for i, base := range []float64{reduced, 0, normal} {
						row := map[string]any{
							"date": fmt.Sprintf("2026-11-%02d", i+3), "calendar_hours": base,
							"plan": "В", "hours": 0, "state": "FREE",
						}
						if !masked && base > 0 {
							row["plan"], row["hours"], row["state"] = fmt.Sprint(base), base, "WORK"
						}
						rows = append(rows, row)
					}
					b, err := json.Marshal(map[string]any{"employee_id": id, "week_hours": week, "days": rows})
					if err != nil { t.Fatal(err) }
					return string(b)
				}
				if !first {
					r11MustPost(t, h, save, payload(false))
					r11MustPost(t, h, "/api/day/save", `{"TabNo":"OT","Date":"2026-11-05","Plan":"6","PlanHours":6,"Fact":"1/8","FactHours":8,"Comment":"Оставить"}`)
				}
				tag := r11String(agView(t, h), "ag_tag")
				req := fmt.Sprintf(`{"Kind":"vacations","AGTag":%q,"Rows":[{"TabNo":"OT","EmployeeID":%d,"DateFrom":"2026-11-03","DateTo":"2026-11-05"}]}`, tag, id)
				post := func(body string) {
					rec := callR11Core(h, http.MethodPost, commit, body)
					var reply struct {
						Patch struct {
							Tag string `json:"ag_tag"`
							Events []r11AGRow `json:"events"`
						} `json:"vacation_patch"`
					}
					if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &reply) != nil {
						t.Fatal(rec.Body.String())
					}
					if reply.Patch.Tag != r11String(agView(t, h), "ag_tag") || len(reply.Patch.Events) != len(r11Rows(t, readR11CoreState(t, h), "events")) {
						t.Fatal("response differs from saved vacation state")
					}
				}
				post(req)
				agNoWrite(t, h, save, payload(false))
				r11MustPost(t, h, save, payload(true))
				event := r11Rows(t, readR11CoreState(t, h), "events")[0]
				del := func(version string, owner int64) string {
					return fmt.Sprintf(`{"Kind":"delete_vacation","AGTag":%q,"OwnerID":%d,"EventID":%d}`, version, owner, r11Int(event, "id"))
				}
				agNoWrite(t, h, commit, del(tag, id))
				tag = r11String(agView(t, h), "ag_tag")
				agNoWrite(t, h, commit, del(tag, id+1))
				post(del(tag, id))
				db := readR11CoreState(t, h)
				days := r11Rows(t, db, "days")
				if len(days) != 3 || len(r11Rows(t, db, "events")) != 0 || r11Float(days[0],"plan_hours") != reduced || r11String(days[1],"plan") != "В" {
					t.Fatalf("unexpected plan after cancellation: %v",days)
				}
				if first && r11Float(days[2],"plan_hours") != normal { t.Fatal("calendar shift lost") }
				if !first && (r11Float(days[2],"plan_hours") != 6 || r11Float(days[2],"fact_hours") != 8 || r11String(days[2],"comment") != "Оставить") {
					t.Fatal("manual edit, fact or note overwritten")
				}
			})
		}
	}
}
