package main

import (
	"encoding/json"
	"fmt"
	"net/http"
)

// Reuse the single-employee shift validation and snapshot logic. Partition the
// annual rows once so each employee only decodes their own graph. The outer
// mutation writes one backup, one journal entry and one atomic replacement.
func (h *controller) r11FlightMassSave(w http.ResponseWriter, r *http.Request) {
	h.r11Mutate(w, r, "Графики по индивидуальным полётам", func(root r11AGRow) (map[string]any, string, error) {
		body, err := r11BodyMap(w, r, 96<<20)
		if err != nil {
			return nil, "", err
		}
		raw, err := h.r11SourceLocked()
		if err != nil {
			return nil, "", err
		}
		if r11String(body, "AGTag") != r11AGTag(raw) {
			return nil, "", fmt.Errorf("данные изменились, повторите расчёт по базе")
		}
		plans, err := r11Array(body, "plans")
		if err != nil || len(plans) == 0 {
			return nil, "", fmt.Errorf("выберите сотрудников")
		}
		parts := make(map[int64][]json.RawMessage)
		for _, p := range plans {
			id := r11Int(p, "employee_id")
			_, duplicate := parts[id]
			if id <= 0 || duplicate || len(p["probation_main"]) != 0 || len(p["permanent_transfer"]) != 0 {
				return nil, "", fmt.Errorf("проверьте выбранных сотрудников и повторяющиеся строки")
			}
			parts[id] = []json.RawMessage{}
		}
		var days, versions []json.RawMessage
		if err := json.Unmarshal(root["days"], &days); err != nil {
			return nil, "", err
		}
		if v := root["graph_versions"]; len(v) > 0 {
			if err := json.Unmarshal(v, &versions); err != nil {
				return nil, "", err
			}
		}
		pos := make(map[int64][]int)
		for i, day := range days {
			var owner struct {
				ID int64 `json:"employee_id"`
			}
			if err := json.Unmarshal(day, &owner); err != nil {
				return nil, "", err
			}
			if _, ok := parts[owner.ID]; ok {
				parts[owner.ID] = append(parts[owner.ID], day)
				pos[owner.ID] = append(pos[owner.ID], i)
			}
		}
		count := 0
		for _, p := range plans {
			id := r11Int(p, "employee_id")
			r11Put(root, "days", parts[id])
			root["graph_versions"] = json.RawMessage("[]")
			result, _, err := r11ApplyShiftPlan(root, p, true)
			if err != nil {
				return nil, "", fmt.Errorf("№ %s. %w", r11String(p, "tab_no"), err)
			}
			var updated, snapshots []json.RawMessage
			if err := json.Unmarshal(root["days"], &updated); err != nil {
				return nil, "", err
			}
			if err := json.Unmarshal(root["graph_versions"], &snapshots); err != nil {
				return nil, "", err
			}
			if len(updated) < len(pos[id]) || len(snapshots) != 1 {
				return nil, "", fmt.Errorf("не удалось сохранить копию графика")
			}
			for j, index := range pos[id] {
				days[index] = updated[j]
			}
			days = append(days, updated[len(pos[id]):]...)
			versions = append(versions, snapshots...)
			count += result["days"].(int)
		}
		r11Put(root, "days", days)
		r11Put(root, "graph_versions", versions)
		return map[string]any{"employees": len(plans), "days": count}, fmt.Sprintf("Сотрудников %d, дней %d", len(plans), count), nil
	})
}
