package main

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"
)

// A probation transition shares the constructor transaction: either the old
// graph, new official graph and every planned day are committed, or none are.
type r11ProbationTransition struct {
	employeeID, revisionID int64
	kind string
}

func r11EmployeeSnapshot(root map[string]json.RawMessage, revision map[string]json.RawMessage, employeeID int64, preserveInitial bool) error {
	for _, pair := range [][2]string{{"days", "days_snapshot"}, {"events", "events_snapshot"}, {"notes", "notes_snapshot"}, {"manual_colors", "colors_snapshot"}} {
		rows, err := r11Array(root, pair[0])
		if err != nil {
			return err
		}
		out := []map[string]json.RawMessage{}
		for _, row := range rows {
			if r11Int(row, "employee_id") == employeeID {
				out = append(out, row)
			}
		}
		if preserveInitial && len(revision[pair[1]]) > 0 && len(revision["initial_"+pair[1]]) == 0 {
			revision["initial_"+pair[1]] = append(json.RawMessage(nil), revision[pair[1]]...)
		}
		r11Put(revision, pair[1], out)
	}
	return nil
}

func r11PrepareProbationMain(root, body map[string]json.RawMessage, mode string) (*r11ProbationTransition, error) {
	raw := r11Raw(body, "probation_main")
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	var request map[string]json.RawMessage
	if err := json.Unmarshal(raw, &request); err != nil || request == nil {
		return nil, fmt.Errorf("неверные данные перехода")
	}
	if !r11Bool(request, "confirmed") {
		return nil, fmt.Errorf("подтвердите учтённые часы испытательного периода")
	}
	var fixed float64
	if err := json.Unmarshal(r11Raw(request, "fixed_hours"), &fixed); err != nil || math.IsNaN(fixed) || math.IsInf(fixed, 0) || fixed < 0 || string(r11Raw(request, "fixed_hours")) == "null" {
		return nil, fmt.Errorf("укажите подтверждённые часы, включая 0 при отсутствии часов")
	}
	employees, err := r11Array(root, "employees")
	if err != nil { return nil, err }
	emp, _ := r11FindEmployeeID(employees, r11Int(body, "employee_id"))
	if emp == nil || r11String(emp, "tab_no") != r11String(body, "tab_no") || r11String(emp, "updated_at") != r11String(body, "expected_updated_at") {
		return nil, fmt.Errorf("карточка сотрудника изменилась; откройте конструктор заново")
	}
	id := r11Int(emp, "id")
	hire, end := r11String(emp, "hire_date"), r11String(emp, "probation_end")
	if !r11Bool(emp, "probation") || !r11DateOK(hire) || !r11DateOK(end) || end < hire || r11Bool(emp, "main_schedule_ready") {
		return nil, fmt.Errorf("проверьте даты испытательного срока и состояние основного графика")
	}
	p, _ := time.Parse("2006-01-02", end)
	start := p.AddDate(0, 0, 1).Format("2006-01-02")
	last := start[:4] + "-12-31"
	if fire := r11String(emp, "fire_date"); fire != "" {
		if fire < start { return nil, fmt.Errorf("основной график не требуется: увольнение во время испытательного срока") }
		if fire < last { last = fire }
	}
	if r11String(request, "start") != start || r11String(request, "end") != last {
		return nil, fmt.Errorf("период основного графика изменился; пересчитайте его")
	}
	rows, err := r11Array(root, "days")
	if err != nil { return nil, err }
	byDate := map[string]map[string]json.RawMessage{}
	hasTemporaryPlan := false
	for _, row := range rows {
		if r11Int(row, "employee_id") != id { continue }
		date := r11String(row, "date")
		if _, exists := byDate[date]; exists { return nil, fmt.Errorf("повторная дата %s", date) }
		byDate[date] = row
		if date >= hire && date <= end && r11String(row, "plan") != "" { hasTemporaryPlan = true }
		if date >= start && date <= last && r11String(row, "plan") != "" {
			return nil, fmt.Errorf("основной период уже содержит план; переход не перезаписывает существующий график")
		}
	}
	if !hasTemporaryPlan { return nil, fmt.Errorf("сначала сохраните временный график испытательного срока") }

	// The entire first main period must be calculated; no empty official revision.
	var edits []r11GridEdit
	if err := json.Unmarshal(r11Raw(body, "edits"), &edits); err != nil || len(edits) == 0 {
		return nil, fmt.Errorf("отсутствует предварительный расчёт")
	}
	want, _ := time.Parse("2006-01-02", start)
	for _, edit := range edits {
		date := want.Format("2006-01-02")
		if edit.Date != date || date > last || edit.Before == nil || edit.After == nil || r11GridPlanOf(byDate[date]) != *edit.Before {
			return nil, fmt.Errorf("неполный или устаревший предварительный расчёт на %s", date)
		}
		want = want.AddDate(0, 0, 1)
	}
	if want.AddDate(0, 0, -1).Format("2006-01-02") != last {
		return nil, fmt.Errorf("основной график должен быть рассчитан до %s", last)
	}

	revs, err := r11Array(root, "graph_revisions")
	if err != nil { return nil, err }
	var active, archive map[string]json.RawMessage
	var maxNo int64
	for _, rev := range revs {
		if r11Int(rev, "employee_id") != id { continue }
		if n := r11Int(rev, "number"); n > maxNo { maxNo = n }
		if r11String(rev, "status") == "ACTIVE" {
			reason := r11String(rev, "reason")
			if reason == "" { reason = r11String(rev, "label") }
			if r11Int(rev, "number") == 1 && reason == "Исходное состояние при переходе на редакции v0.9.6" {
				r11Put(rev, "status", "ARCHIVED")
				continue
			}
			if active != nil { return nil, fmt.Errorf("несколько действующих редакций") }
			active = rev
		} else if r11String(rev, "status") == "ARCHIVED" && r11String(rev, "effective_date") <= end {
			if archive == nil || r11Int(rev, "number") > r11Int(archive, "number") { archive = rev }
		}
	}
	if r11Int(active, "id") != r11Int(body, "revision_id") {
		return nil, fmt.Errorf("редакция изменилась; откройте конструктор заново")
	}
	now := time.Now().Format(time.RFC3339)
	var main map[string]json.RawMessage
	if active != nil && r11String(active, "effective_date") >= start {
		// Recovery of an empty legacy main revision, never overwrite a filled one.
		if r11String(active, "effective_date") != start || archive == nil {
			return nil, fmt.Errorf("не найден исходный временный график для восстановления")
		}
		main = active
	} else {
		archive = active
		if archive == nil {
			maxNo++
			archive = map[string]json.RawMessage{}
			r11Put(archive, "id", r11NextID(root))
			r11Put(archive, "employee_id", id)
			r11Put(archive, "number", maxNo)
			r11Put(archive, "effective_date", hire)
			r11Put(archive, "reason", "График испытательного периода")
			r11Put(archive, "schedule_type", r11String(emp, "schedule_type"))
			r11Put(archive, "created_at", now)
			revs = append(revs, archive)
		}
		if err := r11EmployeeSnapshot(root, archive, id, true); err != nil { return nil, err }
		maxNo++
		main = map[string]json.RawMessage{}
		r11Put(main, "id", r11NextID(root))
		r11Put(main, "employee_id", id)
		r11Put(main, "number", maxNo)
		r11Put(main, "parent_id", r11Int(archive, "id"))
		r11Put(main, "created_at", now)
		revs = append(revs, main)
	}
	r11Put(archive, "status", "ARCHIVED")
	r11Put(archive, "graph_kind", "PROBATION")
	r11Put(archive, "period_end", end)
	r11Put(archive, "updated_at", now)
	r11Put(main, "status", "ACTIVE")
	r11Put(main, "graph_kind", "MAIN_AFTER_PROBATION")
	r11Put(main, "effective_date", start)
	r11Put(main, "control_date", end)
	r11Put(main, "fixed_hours", fixed)
	hoursSource := r11String(request, "hours_source")
	if hoursSource == "" { hoursSource = "CONFIRMED_FACT" } // legacy client
	switch hoursSource { case "CONFIRMED_FACT", "CONFIRMED_GRAPH", "MANUAL_CONFIRMED": default: return nil, fmt.Errorf("неизвестный источник учтённых часов") }
	r11Put(main, "hours_source", hoursSource)
	r11Put(main, "schedule_type", r11String(body, "schedule_type"))
	r11Put(main, "construction_mode", mode)
	r11Put(main, "reason", "Окончание испытательного срока")
	r11Put(main, "activated_at", now)
	r11Put(main, "updated_at", now)
	r11SetArray(root, "graph_revisions", revs)
	r11Put(body, "revision_id", r11Int(main, "id"))
	r11Put(archive, "employee_snapshot", emp)
	r11SetArray(root, "graph_revisions", revs)
	return &r11ProbationTransition{employeeID: id, revisionID: r11Int(main, "id"), kind: "PROBATION_MAIN"}, nil
}

func r11FinishProbationMain(root map[string]json.RawMessage, transition *r11ProbationTransition) error {
	if transition == nil { return nil }
	revs, err := r11Array(root, "graph_revisions")
	if err != nil { return err }
	main, _ := r11FindRecordID(revs, transition.revisionID)
	if main == nil { return fmt.Errorf("не найдена новая редакция") }
	if err := r11EmployeeSnapshot(root, main, transition.employeeID, false); err != nil { return err }
	r11SetArray(root, "graph_revisions", revs)
	employees, err := r11Array(root, "employees")
	if err != nil { return err }
	emp, _ := r11FindEmployeeID(employees, transition.employeeID)
	if emp == nil { return fmt.Errorf("сотрудник не найден") }
	if transition.kind == "PROBATION_MAIN" { r11Put(emp, "main_schedule_ready", true) }
	r11Put(emp, "updated_at", time.Now().Format(time.RFC3339))
	r11Put(main, "employee_snapshot", emp)
	r11SetArray(root, "graph_revisions", revs)
	r11SetArray(root, "employees", employees)
	return nil
}

// A historical graph is view-only; the old full-snapshot restore operation
// must not replace later facts of a completed probation transition.
func r11ProtectedGraphKind(rev map[string]json.RawMessage) bool {
	return strings.TrimSpace(r11String(rev, "graph_kind")) != ""
}
