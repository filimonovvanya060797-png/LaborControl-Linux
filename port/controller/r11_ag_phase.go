package main

import (
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// Use exactly the same active revision and cut markers as the grid editor.
func r11AGActiveBounds(root, body r11AGRow, id int64) (r11AGRow, string, error) {
	revisions, err := r11Array(root, "graph_revisions")
	if err != nil {
		return nil, "", err
	}
	notes, err := r11Array(root, "notes")
	if err != nil {
		return nil, "", err
	}
	sort.SliceStable(notes, func(i, j int) bool { return r11Int(notes[i], "id") < r11Int(notes[j], "id") })
	var active r11AGRow
	for _, v := range revisions {
		if r11Int(v, "employee_id") != id || r11String(v, "status") != "ACTIVE" {
			continue
		}
		reason := r11String(v, "reason")
		if reason == "" {
			reason = r11String(v, "label")
		}
		if r11Int(v, "number") == 1 && reason == "Исходное состояние при переходе на редакции v0.9.6" {
			continue
		}
		deleted := false
		for _, n := range notes {
			if r11Int(n, "employee_id") == id && strings.Contains(r11String(n, "text"), fmt.Sprintf("[LCREVDEL:%d]", r11Int(v, "id"))) {
				deleted = true
				break
			}
		}
		if !deleted {
			if active != nil {
				return nil, "", fmt.Errorf("несколько действующих редакций")
			}
			active = v
		}
	}
	if r11Int(active, "id") != r11Int(body, "RevisionID") {
		return nil, "", fmt.Errorf("редакция изменилась; откройте график заново")
	}
	cut := ""
	if active != nil {
		aid := r11Int(active, "id")
		marker := regexp.MustCompile(fmt.Sprintf(`\[LCREVCUT:%d:(\d{4}-\d{2}-\d{2})\]`, aid))
		for _, n := range notes {
			if r11Int(n, "employee_id") != id {
				continue
			}
			t := r11String(n, "text")
			if m := marker.FindStringSubmatch(t); m != nil {
				cut = m[1]
			}
			if strings.Contains(t, fmt.Sprintf("[LCREVUNCUT:%d]", aid)) {
				cut = ""
			}
		}
	}

	return active, cut, nil
}

// Approval covers a single continuous planned phase, never actual attendance.
// The server derives the duration from saved days, not from a UI counter.
func r11ApprovePhase(root, body, emp r11AGRow, days, events []r11AGRow) (map[string]any, string, error) {
	id := r11Int(emp, "id")
	active, cut, err := r11AGActiveBounds(root, body, id)
	if err != nil {
		return nil, "", err
	}
	from, to := r11String(body, "DateFrom"), r11String(body, "DateTo")
	year := fmt.Sprint(r11Int(body, "year"))
	if !r11DateOK(from) || !r11DateOK(to) || to < from || year < from[:4] || year > to[:4] {
		return nil, "", fmt.Errorf("проверьте даты вахты")
	}
	start, end := r11String(active, "effective_date"), cut
	if r11String(active, "graph_kind") == "PROBATION" {
		end = r11String(active, "period_end")
	}
	if trial := r11String(emp, "probation_end"); trial != "" && r11Bool(emp, "probation") && !r11Bool(emp, "main_schedule_ready") && start <= trial && (end == "" || trial < end) {
		end = trial
	}
	working := map[string]bool{}
	for _, day := range days {
		d := r11String(day, "date")
		if r11Int(day, "employee_id") == id && d >= start && (end == "" || d <= end) && r11PlanDateAllowed(emp, d) == nil && r11String(day, "state") == "WORK" {
			working[d] = true
		}
	}
	for _, event := range events {
		if r11Int(event, "employee_id") != id || r11String(event, "event_type") != "VACATION" {
			continue
		}
		a, b := r11String(event, "date_from"), r11String(event, "date_to")
		for d := range working {
			if a <= d && d <= b {
				delete(working, d)
			}
		}
	}
	if working[r11DateAdd(from, -1)] || working[r11DateAdd(to, 1)] {
		return nil, "", fmt.Errorf("подтвердите всю рабочую фазу")
	}
	count := 0
	for d := from; ; d = r11DateAdd(d, 1) {
		if !working[d] {
			return nil, "", fmt.Errorf("состав рабочей фазы изменился, обновите график")
		}
		count++
		if d == to {
			break
		}
	}
	if count <= 60 {
		return nil, "", fmt.Errorf("до 60 дней подтверждение не требуется")
	}
	var reason string
	if raw := body["Reason"]; len(raw) > 0 {
		if err := json.Unmarshal(raw, &reason); err != nil {
			return nil, "", fmt.Errorf("проверьте причину")
		}
	}
	reason = strings.TrimSpace(reason)
	if utf8.RuneCountInString(reason) > 500 {
		return nil, "", fmt.Errorf("причина не должна превышать 500 символов")
	}
	if count > 90 && reason == "" {
		return nil, "", fmt.Errorf("после 90 дней укажите причину разрешения")
	}
	rev := r11Int(active, "id")
	list, err := r11Array(root, "ag_phase_approvals")
	if err != nil {
		return nil, "", err
	}
	for _, a := range list {
		if r11Int(a, "employee_id") == id && r11Int(a, "revision_id") == rev && r11String(a, "date_from") == from && r11String(a, "date_to") == to {
			return nil, "", fmt.Errorf("период уже подтверждён")
		}
	}
	item := r11AGItem(root, id, from, to)
	r11Put(item, "revision_id", rev)
	r11Put(item, "days", count)
	r11Put(item, "reason", reason)
	r11SetArray(root, "ag_phase_approvals", append(list, item))
	ru := func(d string) string { v, _ := time.Parse("2006-01-02", d); return v.Format("02.01.2006") }
	details := fmt.Sprintf("Таб. № %s, %s — %s, %d дн.", r11String(emp, "tab_no"), ru(from), ru(to), count)
	if reason != "" {
		details += " Причина: " + reason
	}
	return map[string]any{"count": count}, details, nil
}
