package main

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"
)

func r11PrepareGraphTransition(root, body map[string]json.RawMessage, mode string) (*r11ProbationTransition, error) {
	if len(r11Raw(body, "permanent_transfer")) != 0 && string(r11Raw(body, "permanent_transfer")) != "null" {
		if len(r11Raw(body, "probation_main")) != 0 && string(r11Raw(body, "probation_main")) != "null" {
			return nil, fmt.Errorf("выберите только один вид перехода")
		}
		return r11PreparePermanentTransfer(root, body, mode)
	}
	return r11PrepareProbationMain(root, body, mode)
}

func r11PreparePermanentTransfer(root, body map[string]json.RawMessage, mode string) (*r11ProbationTransition, error) {
	var req map[string]json.RawMessage
	if err := json.Unmarshal(r11Raw(body, "permanent_transfer"), &req); err != nil || req == nil || !r11Bool(req, "confirmed") {
		return nil, fmt.Errorf("подтвердите перевод и новый расчётный период")
	}
	employees, err := r11Array(root, "employees")
	if err != nil { return nil, err }
	emp, _ := r11FindEmployeeID(employees, r11Int(body, "employee_id"))
	if emp == nil || r11String(emp, "tab_no") != r11String(body, "tab_no") || r11String(emp, "updated_at") != r11String(body, "expected_updated_at") {
		return nil, fmt.Errorf("карточка сотрудника изменилась; пересчитайте перевод")
	}
	id := r11Int(emp, "id")
	if r11Bool(emp, "probation") && !r11Bool(emp, "main_schedule_ready") {
		return nil, fmt.Errorf("сначала завершите переход с испытательного срока")
	}
	start := r11String(req, "start")
	if !r11DateOK(start) { return nil, fmt.Errorf("укажите дату постоянного перевода") }
	if err := r11PlanDateAllowed(emp, start); err != nil { return nil, err }
	last := start[:4] + "-12-31"
	if fire := r11String(emp, "fire_date"); fire != "" && fire < last { last = fire }
	if start > last || r11String(req, "end") != last { return nil, fmt.Errorf("период перевода изменился") }

	for _, k := range []string{"position", "unit", "collection_point", "norm_reason"} {
		if err := r11StrictStringField(req, k); err != nil { return nil, err }
	}
	position := strings.TrimSpace(r11String(req, "position"))
	if position == "" || position == strings.TrimSpace(r11String(emp, "position")) {
		return nil, fmt.Errorf("укажите новую должность")
	}
	week := r11Float(req, "week_hours")
	if week < 1 || week > 40 || math.Abs(week*10-math.Round(week*10)) > 1e-6 || week != r11Float(body, "week_hours") {
		return nil, fmt.Errorf("проверьте норму новой должности")
	}
	normReason := strings.TrimSpace(r11String(req, "norm_reason"))
	if len([]rune(normReason)) > 300 { return nil, fmt.Errorf("слишком длинное пояснение нормы") }
	// Historical values are retained; the field is no longer required in the UI.
	if normReason == "" { normReason = r11String(emp, "norm_reason") }
	point := strings.TrimSpace(r11String(req, "collection_point"))
	if mode == "SHIFT" && (point == "" || r11String(body, "schedule_type") == "") {
		return nil, fmt.Errorf("выберите пункт сбора и вид графика")
	}
	if point != r11String(emp, "collection_point") && mode == "SHIFT" {
		individual, err := r11Array(root, "employee_flights")
		if err != nil { return nil, err }
		for _, row := range individual {
			if r11Int(row, "employee_id") == id {
				return nil, fmt.Errorf("у сотрудника есть индивидуальные полёты; нельзя автоматически перенести их на другой пункт сбора")
			}
		}
	}
	rows, err := r11Array(root, "days")
	if err != nil { return nil, err }
	byDate := map[string]map[string]json.RawMessage{}
	previousStart := ""
	for _, row := range rows {
		if r11Int(row, "employee_id") != id { continue }
		date := r11String(row, "date")
		if _, exists := byDate[date]; exists { return nil, fmt.Errorf("повторная дата %s", date) }
		byDate[date] = row
		if r11String(row, "plan") != "" && date < start && (previousStart == "" || date < previousStart) { previousStart = date }
		if date >= start && date <= last && (r11String(row, "fact") != "" || r11Float(row, "fact_hours") != 0) {
			return nil, fmt.Errorf("с %s есть фактические часы/отметки; автоматический перевод не меняет уже учтённый период", date)
		}
	}
	if previousStart == "" { return nil, fmt.Errorf("сначала сохраните действующий график") }
	var edits []r11GridEdit
	if err := json.Unmarshal(r11Raw(body, "edits"), &edits); err != nil || len(edits) == 0 { return nil, fmt.Errorf("сначала рассчитайте новый график") }
	want, _ := time.Parse("2006-01-02", start)
	for _, edit := range edits {
		date := want.Format("2006-01-02")
		if date > last || edit.Date != date || edit.Before == nil || edit.After == nil || r11GridPlanOf(byDate[date]) != *edit.Before {
			return nil, fmt.Errorf("неполный или устаревший расчёт на %s", date)
		}
		want = want.AddDate(0, 0, 1)
	}
	if want.AddDate(0, 0, -1).Format("2006-01-02") != last { return nil, fmt.Errorf("рассчитайте весь остаток года до %s", last) }

	revs, err := r11Array(root, "graph_revisions")
	if err != nil { return nil, err }
	var active map[string]json.RawMessage
	var maxNo int64
	for _, rev := range revs {
		if r11Int(rev, "employee_id") != id { continue }
		if n := r11Int(rev, "number"); n > maxNo { maxNo = n }
		if r11String(rev, "status") != "ACTIVE" { continue }
		reason := r11String(rev, "reason")
		if reason == "" { reason = r11String(rev, "label") }
		if r11Int(rev, "number") == 1 && reason == "Исходное состояние при переходе на редакции v0.9.6" {
			r11Put(rev, "status", "ARCHIVED"); continue
		}
		if active != nil { return nil, fmt.Errorf("несколько действующих графиков") }
		active = rev
	}
	if r11Int(active, "id") != r11Int(body, "revision_id") || active != nil && r11String(active, "effective_date") >= start {
		return nil, fmt.Errorf("дата или действующий график изменились")
	}
	now := time.Now().Format(time.RFC3339)
	archive := active
	if archive == nil {
		maxNo++
		archive = map[string]json.RawMessage{}
		r11Put(archive, "id", r11NextID(root))
		r11Put(archive, "employee_id", id)
		r11Put(archive, "number", maxNo)
		r11Put(archive, "effective_date", previousStart)
		r11Put(archive, "schedule_type", r11String(emp, "schedule_type"))
		r11Put(archive, "reason", "График до постоянного перевода")
		r11Put(archive, "created_at", now)
		revs = append(revs, archive)
	}
	if err := r11EmployeeSnapshot(root, archive, id, true); err != nil { return nil, err }
	if !r11ProtectedGraphKind(archive) { r11Put(archive, "graph_kind", "PRE_TRANSFER") }
	cut, _ := time.Parse("2006-01-02", start)
	r11Put(archive, "status", "ARCHIVED")
	r11Put(archive, "service_period_end", cut.AddDate(0, 0, -1).Format("2006-01-02"))
	r11Put(archive, "updated_at", now)
	r11Put(archive, "employee_snapshot", emp)
	main := map[string]json.RawMessage{}
	r11Put(main, "id", r11NextID(root))
	r11Put(main, "employee_id", id)
	r11Put(main, "number", maxNo+1)
	r11Put(main, "parent_id", r11Int(archive, "id"))
	r11Put(main, "status", "ACTIVE")
	r11Put(main, "graph_kind", "PERMANENT_TRANSFER")
	r11Put(main, "effective_date", start)
	r11Put(main, "accounting_start", start)
	r11Put(main, "control_date", cut.AddDate(0, 0, -1).Format("2006-01-02"))
	r11Put(main, "fixed_hours", 0)
	r11Put(main, "hours_source", "NEW_ACCOUNTING_PERIOD")
	r11Put(main, "transfer_from_position", r11String(emp, "position"))
	r11Put(main, "transfer_to_position", position)
	r11Put(main, "schedule_type", r11String(body, "schedule_type"))
	r11Put(main, "construction_mode", mode)
	r11Put(main, "reason", "Постоянный перевод")
	r11Put(main, "created_at", now)
	r11Put(main, "activated_at", now)
	r11Put(main, "updated_at", now)
	r11SetArray(root, "graph_revisions", append(revs, main))
	// Only planning conditions change; employment and probation dates, fact,
	// employee ID, comments and unrelated fields are preserved.
	r11Put(emp, "position", position)
	r11Put(emp, "unit", strings.TrimSpace(r11String(req, "unit")))
	r11Put(emp, "collection_point", point)
	r11Put(emp, "week_hours", week)
	r11Put(emp, "norm_reason", normReason)
	r11Put(emp, "norm_pending", false)
	if mode == "FIVE_DAY" { r11Put(emp, "schedule_type", "") }
	r11SetArray(root, "employees", employees)
	r11Put(body, "revision_id", r11Int(main, "id"))
	return &r11ProbationTransition{employeeID:id, revisionID:r11Int(main,"id"),kind:"PERMANENT_TRANSFER"}, nil
}
