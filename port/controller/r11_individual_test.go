package main

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestAGIndividualFlightCommitAllOrNone(t *testing.T) {
	h := newR11TestController(t)
	const endpoint = "/api/autograf/shift/batch"
	r11MustPost(t, h, "/api/autograf/schedule-type/save", `{"collection_point":"Тюмень","name":"Тюм 16","phase":"A","active":true}`)
	for _, shift := range []int{10, 11} {
		r11MustPost(t, h, "/api/employee/save", fmt.Sprintf(
			`{"tab_no":"T%d","full_name":"Учебный","gender":"M","week_hours":40,"shift_hours":%d,"collection_point":"Тюмень"}`, shift, shift))
	}
	tag := r11String(agView(t, h), "ag_tag")
	employees := r11EmployeeTestRows(t, h)
	plan := func(hours int, date string) map[string]any {
		tab := fmt.Sprintf("T%d", hours)
		e, _ := r11FindEmployee(employees, tab)
		return map[string]any{
			"employee_id": r11Int(e, "id"), "tab_no": tab, "expected_updated_at": r11String(e, "updated_at"),
			"week_hours": 40, "shift_hours": hours, "schedule_type": "Тюм 16",
			"edits": []r11GridEdit{{Date: date, Before: &r11GridPlan{}, After: &r11GridPlan{
				Plan: fmt.Sprint(hours), Hours: float64(hours), State: "WORK",
			}}},
		}
	}
	payload := func(second map[string]any) string {
		b, err := json.Marshal(map[string]any{"AGTag": tag, "plans": []any{plan(10, "2026-01-08"), second}})
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	agNoWrite(t, h, endpoint, payload(plan(11, "2026-02-31")))
	agNoWrite(t, h, endpoint, payload(plan(10, "2026-01-08")))
	p := payload(plan(11, "2026-01-08"))
	r11MustPost(t, h, endpoint, p)
	agNoWrite(t, h, endpoint, p)
	root := readR11CoreState(t, h)
	days := r11Rows(t, root, "days")
	if len(days) != 2 || r11Float(days[0], "plan_hours") != 10 || r11Float(days[1], "plan_hours") != 11 ||
		len(r11Rows(t, root, "graph_versions")) != 2 {
		t.Fatal("incorrect batch hours or missing pre-change snapshots")
	}
}
