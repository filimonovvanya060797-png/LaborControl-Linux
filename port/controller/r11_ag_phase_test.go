package main

import (
	"fmt"
	"strings"
	"testing"
)

func TestAGPhaseApproval(t *testing.T) {
	const path = "/api/autograf/commit"
	const from = "2026-12-01"
	for _, n := range []int{59, 60, 61, 89, 90, 91} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			h, id := agFixture(t)
			root, err := h.r11LoadRootLocked()
			if err != nil {
				t.Fatal(err)
			}
			var days []r11AGRow
			for i := 0; i < n; i++ {
				row := r11AGRow{}
				r11Put(row, "id", r11NextID(root))
				r11Put(row, "employee_id", id)
				r11Put(row, "date", r11DateAdd(from, i))
				r11Put(row, "state", "WORK")
				r11Put(row, "plan", "11")
				r11Put(row, "plan_hours", 11)
				if i == 0 {
					r11Put(row, "fact_hours", 8)
				}
				days = append(days, row)
			}
			r11SetArray(root, "days", days)
			if _, err = h.r11SaveRootLocked(root, "Тест", ""); err != nil {
				t.Fatal(err)
			}
			tag := r11String(agView(t, h), "ag_tag")
			body := func(length, rev int, reason string) string {
				return fmt.Sprintf(`{"Kind":"phase_approval","AGTag":%q,"EmployeeID":%d,"TabNo":"AG1","year":2026,"DateFrom":%q,"DateTo":%q,"RevisionID":%d,"Reason":%q}`, tag, id, from, r11DateAdd(from, length-1), rev, reason)
			}
			if n <= 60 {
				agNoWrite(t, h, path, body(n, 0, ""))
				return
			}
			reason := ""
			if n > 90 {
				reason = "Учебная проверка"
				agNoWrite(t, h, path, body(n, 0, "  "))
				agNoWrite(t, h, path, body(n, 0, strings.Repeat("я", 501)))
			}
			agNoWrite(t, h, path, body(n-1, 0, reason))
			agNoWrite(t, h, path, body(n+1, 0, reason))
			agNoWrite(t, h, path, body(n, 1, reason))
			before := readR11CoreState(t, h)
			r11MustPost(t, h, path, body(n, 0, reason))
			agNoWrite(t, h, path, body(n, 0, reason))
			tag = r11String(agView(t, h), "ag_tag")
			agNoWrite(t, h, path, body(n, 0, reason))
			after := readR11CoreState(t, h)
			records := r11Rows(t, after, "ag_phase_approvals")
			if len(records) != 1 || r11Int(records[0], "days") != int64(n) || r11String(records[0], "reason") != reason {
				t.Fatal("неверные данные о подтверждении")
			}
			log := r11Rows(t, after, "journal")
			if len(log) != len(r11Rows(t, before, "journal"))+1 || !strings.Contains(r11String(log[len(log)-1], "details"), reason) || !strings.Contains(r11String(log[len(log)-1], "details"), "AG1") {
				t.Fatal("подтверждение не попало в журнал")
			}
			if string(before["days"]) != string(after["days"]) {
				t.Fatal("изменены дни сотрудника")
			}
		})
	}
}
