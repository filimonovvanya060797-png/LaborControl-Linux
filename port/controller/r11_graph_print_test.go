package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
	"testing"
)

const graphPrintPath = "/api/autograf/print-settings"

func TestGraphPrintingSharedScopeAndHistory(t *testing.T) {
	h, id := agFixture(t)
	initial := readR11CoreState(t, h)
	save := func(req graphPrintRequest) {
		t.Helper()
		req.Tag = r11String(agView(t, h), "ag_tag")
		payload, _ := json.Marshal(req)
		out := callR11Core(h, http.MethodPost, graphPrintPath, string(payload))
		if out.Code != 200 {
			t.Fatalf("save: %v %s", out.Code, out.Body)
		}
		var response r11AGRow
		if json.Unmarshal(out.Body.Bytes(), &response) != nil || r11String(response, "ag_tag") != r11String(agView(t, h), "ag_tag") {
			t.Fatal("stale tag")
		}
	}
	first := printFields{"approver": "А. А. Первый", "unit": "Автоколонна №1"}
	base := printFields{"number": "37-16-02", "date": "2025-10-31"}
	personal := printFields{"number": "37-16-28"}
	save(graphPrintRequest{Shared: first, Scope: &graphPrintScope{Year: 2026, Employee: id, Group: base, Personal: personal, Change: printFields{}}})
	save(graphPrintRequest{Shared: printFields{"approver": "Б. Б. Второй", "unit": "Автоколонна №1", "role": "Начальник"}})
	var s graphPrintSettings
	final := readR11CoreState(t, h)
	if err := json.Unmarshal(final["ag_print_settings"], &s); err != nil {
		t.Fatal(err)
	}
	if s.Shared["approver"] != "Б. Б. Второй" || !reflect.DeepEqual(s.Groups["2026/Автоколонна №1"], base) || !reflect.DeepEqual(s.Employees[fmt.Sprintf("2026/%d", id)], personal) {
		t.Fatalf("lost settings: %#v", s)
	}
	for k, raw := range initial {
		if k == "journal" || k == "ag_print_settings" {
			continue
		}
		var a, b any
		if json.Unmarshal(raw, &a) != nil || json.Unmarshal(final[k], &b) != nil || !reflect.DeepEqual(a, b) {
			t.Fatal("changed " + k)
		}
	}
	if len(r11Rows(t, final, "journal")) != len(r11Rows(t, initial, "journal"))+2 {
		t.Fatal("missing journal entries")
	}
}

func TestGraphPrintingRefusesStaleOrInvalidWrites(t *testing.T) {
	h, id := agFixture(t)
	tag := r11String(agView(t, h), "ag_tag")
	if callR11Core(h, "GET", graphPrintPath, "").Code != 405 {
		t.Fatal("GET should not write")
	}
	for _, x := range []struct {
		body string
		code int
	}{
		{`{"tag":"stale","shared":{}}`, 409},
		{fmt.Sprintf(`{"tag":%q,"shared":{"approver":"bad\nvalue"}}`, tag), 400},
		{fmt.Sprintf(`{"tag":%q,"shared":{"days":"bad"}}`, tag), 400},
		{fmt.Sprintf(`{"tag":%q,"shared":{},"scope":{"year":2026,"employee":%d,"group":{"date":"2026-02-29"},"personal":{},"change":{}}}`, tag, id), 400},
		{fmt.Sprintf(`{"tag":%q,"shared":{},"scope":{"year":2026,"employee":%d,"group":{},"personal":{"approver":"X"},"change":{}}}`, tag, id), 400},
		{fmt.Sprintf(`{"tag":%q,"shared":{},"scope":{"year":2026,"employee":%d,"revision":999,"group":{},"personal":{},"change":{}}}`, tag, id), 400},
		{fmt.Sprintf(`{"tag":%q,"shared":{},"scope":{"year":2026,"employee":999,"group":{},"personal":{},"change":{}}}`, tag), 400},
	} {
		res := callR11Core(h, "POST", graphPrintPath, x.body)
		if res.Code != x.code || tag != r11String(agView(t, h), "ag_tag") {
			t.Fatalf("%d %s: %s", res.Code, res.Body, x.body)
		}
	}
}

func TestGraphPrintArchiveUsesHistoricUnit(t *testing.T) {
	var s graphPrintSettings
	root := r11AGRow{"employees": json.RawMessage(`[{"id":8,"unit":"Б"}]`), "graph_revisions": json.RawMessage(`[{"id":42,"employee_id":8,"status":"ARCHIVED","employee_snapshot":{"unit":"А"}}]`)}
	req := graphPrintRequest{Shared: printFields{}, Scope: &graphPrintScope{Year: 2026, Employee: 8, Revision: 42, Group: printFields{"number": "01"}, Personal: printFields{}, Change: printFields{"number": "02", "date": "2026-08-28"}}}
	if err := s.apply(root, req); err != nil {
		t.Fatal(err)
	}
	if s.Groups["2026/А"]["number"] != "01" || s.Groups["2026/Б"] != nil || s.Changes["2026/8/42"]["number"] != "02" {
		t.Fatal("wrong scope")
	}
}
