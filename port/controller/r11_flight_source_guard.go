package main

import (
	"encoding/json"
	"fmt"
	"reflect"
)

// A preview is tied to the exact source rows in their original order. Only
// the selected point and employee's individual flights are relevant. Do not
// reject a change to another point or employee.
func r11ShiftSourceGuard(root map[string]json.RawMessage, emp map[string]json.RawMessage) (map[string][][]string, error) {
	out := map[string][][]string{}
	for _, spec := range []struct { collection string; fields []string }{
		{"schedule_types", []string{"id","name","collection_point","active","phase","pair_name","cycle_id"}},
		{"flight_cycles", []string{"id","collection_point","first_anchor","second_anchor","year"}},
		{"flight_dates", []string{"id","collection_point","date","cycle_id","sequence","note","adjusted_from"}},
		{"employee_flights", []string{"id","employee_id","date","sequence","note","kind","collection_point"}},
	} {
		rows, err := r11Array(root,spec.collection)
		if err != nil { return nil, err }
		projected := [][]string{}
		for _, row := range rows {
			if spec.collection == "employee_flights" {
				if r11Int(row,"employee_id") != r11Int(emp,"id") { continue }
			} else if r11String(row,"collection_point") != r11String(emp,"collection_point") { continue }
			v := make([]string,0,len(spec.fields))
			for _, field := range spec.fields { v=append(v,r11String(row,field)) }
			projected=append(projected,v)
		}
		out[spec.collection]=projected
	}
	return out,nil
}

func r11CheckShiftSourceGuard(root, body, emp map[string]json.RawMessage, required bool) error {
	raw := r11Raw(body,"source_guard")
	if len(raw)==0 || string(raw)=="null" {
		if required { return fmt.Errorf("постройте предварительный график заново: отсутствует проверка источника рейсов") }
		return nil // compatibility with the old local API
	}
	var expected map[string][][]string
	if err:=json.Unmarshal(raw,&expected);err!=nil {return fmt.Errorf("неверный источник расчёта")}
	actual,err:=r11ShiftSourceGuard(root,emp)
	if err!=nil{return err}
	if !reflect.DeepEqual(actual,expected){return fmt.Errorf("вид графика или согласованные полёты изменились; пересчитайте график")}
	return nil
}
