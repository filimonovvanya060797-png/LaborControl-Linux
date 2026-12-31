package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

//go:embed r11_graph_print.js
var r11GraphPrint []byte

type printFields map[string]string

type graphPrintSettings struct {
	Shared    printFields            `json:"shared"`
	Groups    map[string]printFields `json:"groups"`
	Employees map[string]printFields `json:"employees"`
	Changes   map[string]printFields `json:"changes"`
}

type graphPrintScope struct {
	Year     int         `json:"year"`
	Employee int64       `json:"employee"`
	Revision int64       `json:"revision"`
	Group    printFields `json:"group"`
	Personal printFields `json:"personal"`
	Change   printFields `json:"change"`
}

type graphPrintRequest struct {
	Tag    string           `json:"tag"`
	Shared printFields      `json:"shared"`
	Scope  *graphPrintScope `json:"scope"`
}

func validatePrintFields(fields printFields, limits map[string]int) error {
	if fields == nil {
		return fmt.Errorf("Нет реквизитов печати")
	}
	for k, v := range fields {
		limit, ok := limits[k]
		if !ok || utf8.RuneCountInString(v) > limit || strings.IndexFunc(v, unicode.IsControl) >= 0 {
			return fmt.Errorf("Проверьте реквизиты печати")
		}
		v = strings.TrimSpace(v)
		if v == "" {
			delete(fields, k)
			continue
		}
		if k == "date" {
			if _, err := time.Parse("2006-01-02", v); err != nil || strings.HasPrefix(v, "0000-") {
				return fmt.Errorf("Неверная дата документа")
			}
		}
		fields[k] = v
	}
	return nil
}

func setPrintFields(dst map[string]printFields, key string, value printFields) {
	if len(value) == 0 {
		delete(dst, key)
	} else {
		dst[key] = value
	}
}

// Keep one shared signature, including for reprints of archived revisions.
// Document identifiers are independent of internal revision numbers.
func (s *graphPrintSettings) apply(root r11AGRow, req graphPrintRequest) error {
	if err := validatePrintFields(req.Shared, map[string]int{
		"approver": 55, "role": 108, "company": 104, "division": 104, "short": 108,
		"union": 78, "unit": 65, "form": 22, "protocol": 70,
	}); err != nil {
		return err
	}
	s.Shared = req.Shared
	if s.Groups == nil {
		s.Groups = map[string]printFields{}
	}
	if s.Employees == nil {
		s.Employees = map[string]printFields{}
	}
	if s.Changes == nil {
		s.Changes = map[string]printFields{}
	}
	p := req.Scope
	if p == nil {
		return nil
	}
	if p.Year < 1900 || p.Year > 9999 || p.Employee < 1 || p.Revision < 0 {
		return fmt.Errorf("Проверьте год и сотрудника")
	}
	rows, err := r11Array(root, "employees")
	if err != nil {
		return err
	}
	e, _ := r11FindRecordID(rows, p.Employee)
	if e == nil {
		return fmt.Errorf("Сотрудник не найден")
	}
	if p.Revision != 0 {
		rs, err := r11Array(root, "graph_revisions")
		if err != nil {
			return err
		}
		r, _ := r11FindRecordID(rs, p.Revision)
		if r == nil || r11Int(r, "employee_id") != p.Employee {
			return fmt.Errorf("Редакция сотрудника не найдена")
		}
		if r11String(r, "status") == "ARCHIVED" && len(r["employee_snapshot"]) > 0 {
			var snap r11AGRow
			if err := json.Unmarshal(r["employee_snapshot"], &snap); err != nil {
				return err
			}
			if snap != nil {
				e = snap
			}
		}
	} else if len(p.Change) > 0 {
		return fmt.Errorf("Не выбрана редакция изменения")
	}
	for _, f := range []printFields{p.Group, p.Personal, p.Change} {
		if err := validatePrintFields(f, map[string]int{"number": 32, "date": 10}); err != nil {
			return err
		}
	}
	unit := strings.TrimSpace(r11String(e, "unit"))
	if unit == "" {
		unit = s.Shared["unit"]
	}
	setPrintFields(s.Groups, fmt.Sprintf("%d/%s", p.Year, unit), p.Group)
	setPrintFields(s.Employees, fmt.Sprintf("%d/%d", p.Year, p.Employee), p.Personal)
	if p.Revision > 0 {
		setPrintFields(s.Changes, fmt.Sprintf("%d/%d/%d", p.Year, p.Employee, p.Revision), p.Change)
	}
	return nil
}

func (h *controller) r11GraphPrintSave(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "POST only", 405)
		return
	}
	var req graphPrintRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768))
	dec.DisallowUnknownFields()
	if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF || req.Tag == "" {
		http.Error(w, "Проверьте реквизиты печати", 400)
		return
	}
	h.opMu.Lock()
	defer h.opMu.Unlock()
	raw, err := h.r11SourceLocked()
	if err != nil {
		r11WriteError(w, 500, err)
		return
	}
	if r11AGTag(raw) != req.Tag {
		http.Error(w, "База изменилась. Обновите график и повторите ввод.", 409)
		return
	}
	root, err := r11DecodeRoot(raw)
	if err != nil {
		r11WriteError(w, 500, err)
		return
	}
	var s graphPrintSettings
	if old, ok := root["ag_print_settings"]; ok {
		if err = json.Unmarshal(old, &s); err != nil {
			r11WriteError(w, 500, err)
			return
		}
	}
	if err = s.apply(root, req); err != nil {
		r11WriteError(w, 400, err)
		return
	}
	r11Put(root, "ag_print_settings", s)
	details := "Общие настройки"
	if req.Scope != nil {
		details = fmt.Sprintf("Год %d · сотрудник %d · редакция %d", req.Scope.Year, req.Scope.Employee, req.Scope.Revision)
	}
	if _, err = h.r11SaveRootLocked(root, "Реквизиты печати графиков", details); err != nil {
		r11WriteError(w, 500, err)
		return
	}
	raw, err = h.r11SourceLocked()
	if err != nil {
		r11WriteError(w, 500, err)
		return
	}
	writeJSON(w, map[string]any{"ag_tag": r11AGTag(raw), "settings": s, "journal": root["journal"]})
}
