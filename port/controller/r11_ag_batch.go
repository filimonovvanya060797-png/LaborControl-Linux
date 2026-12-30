package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"
)

func r11AGHasFact(d r11AGRow) bool {
	return r11String(d,"fact")!="" || r11Float(d,"fact_hours")!=0 || r11String(d,"shift")!=""
}

// An entire confirmation uses one source, backup, journal entry and rename.
// Stage only this employee's days. Even a late validation error discards all
// edits, including a proposed snapshot, rest notes and register entries.
func (h *controller) r11AGCommit(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost { http.Error(w,"POST only",405); return }
	body,err := r11BodyMap(w,r,8<<20)
	if err != nil { r11WriteError(w,400,err); return }
	kind := r11String(body,"Kind")
	operations := map[string]string{
        "phase_approval":"Подтверждение продолжительности вахты",
		"vacations":"Отпуска записаны", "delete_vacation":"Отпуск удалён", "accept":"Предложение Помощника принято",
		"reject":"Предложение Помощника отклонено", "rollover":"Продолжение графика записано",
		"rvd":"Оформление РВД из графика", "cancel":"Отмена РВД из графика",
	}
	if operations[kind]=="" || r11String(body,"AGTag")=="" {
		http.Error(w,"Повторите расчёт перед записью",400);return
	}
	h.r11AGWrite(w,body,kind,operations[kind])
}

func r11AGItem(root r11AGRow, id int64, a,b string) r11AGRow {
	row := r11AGRow{}
	r11Put(row,"id",r11NextID(root))
	r11Put(row,"employee_id",id)
	r11Put(row,"date_from",a)
	r11Put(row,"date_to",b)
	r11Put(row,"created_at",time.Now().Format(time.RFC3339))
	return row
}

func r11AGOverlap(row r11AGRow, id int64, a,b string) bool {
	return r11Int(row,"employee_id")==id && r11String(row,"date_from")<=b && r11String(row,"date_to")>=a
}

func r11AGVacations(root,body r11AGRow) (map[string]any,string,error) {
	rows,err := r11Array(body,"Rows")
	if err!=nil || len(rows)==0 { return nil,"",fmt.Errorf("нет периодов отпуска") }
	employees,err := r11Array(root,"employees")
	if err!=nil { return nil,"",err }
	events,err := r11Array(root,"events")
	if err!=nil { return nil,"",err }
	for _, row := range rows {
		tab := r11String(row,"TabNo")
		emp,_ := r11FindEmployee(employees,tab)
		id := r11Int(row,"EmployeeID")
		a,b := r11String(row,"DateFrom"),r11String(row,"DateTo")
		if emp==nil || id<=0 || id!=r11Int(emp,"id") || !r11DateOK(a) || !r11DateOK(b) || a>b {
			return nil,"",fmt.Errorf("проверьте сотрудника и даты отпуска: %s",tab)
		}
		if err:=r11PlanDateAllowed(emp,a);err!=nil { return nil,"",err }
		if err:=r11PlanDateAllowed(emp,b);err!=nil { return nil,"",err }
		for _, x := range events {
			if r11String(x,"event_type")=="VACATION" && r11AGOverlap(x,id,a,b) {
				return nil,"",fmt.Errorf("пересечение отпусков у %s за %s — %s",tab,a,b)
			}
		}
		item := r11AGItem(root,id,a,b)
		r11Put(item,"event_type","VACATION")
		r11Put(item,"source_code","ОТ")
		r11Put(item,"source",r11String(row,"Source"))
		r11Put(item,"note",r11String(row,"Note"))
		events = append(events,item)
	}
	r11SetArray(root,"events",events)
	return map[string]any{"count":len(rows)},fmt.Sprintf("Периодов: %d",len(rows)),nil
}

func r11AGBatch(root,body r11AGRow,kind string) (map[string]any,string,error) {
	if kind=="vacations" { return r11AGVacations(root,body) }
	if kind=="delete_vacation" {
		events,err := r11Array(root,"events")
		if err!=nil { return nil,"",err }
		id := r11Int(body,"EventID")
		v,pos := r11FindRecordID(events,id)
		if id<=0 || pos<0 || r11String(v,"event_type")!="VACATION" || r11Int(v,"employee_id")!=r11Int(body,"OwnerID") {
			return nil,"",fmt.Errorf("отпуск не найден, обновите график")
		}
		r11SetArray(root,"events",append(events[:pos],events[pos+1:]...))
		return map[string]any{"id":id},fmt.Sprintf("ОТ %d, %s — %s",id,r11String(v,"date_from"),r11String(v,"date_to")),nil
	}
	if kind=="grid" { return r11ApplyGrid(root,body) }
	id,year := r11Int(body,"EmployeeID"),r11Int(body,"year")
	employees,err := r11Array(root,"employees")
	if err!=nil { return nil,"",err }
	emp,_ := r11FindEmployee(employees,r11String(body,"TabNo"))
	if emp==nil || id<=0 || id!=r11Int(emp,"id") || year<2000 || year>2100 {
		return nil,"",fmt.Errorf("проверьте сотрудника и год графика")
	}
	days,err := r11Array(root,"days")
	if err!=nil { return nil,"",err }
	live := make(map[string]r11AGRow)
	for _, d := range days { live[r11String(d,"date")] = d }
	events,err := r11Array(root,"events")
	if err!=nil { return nil,"",err }
	if kind=="phase_approval" { return r11ApprovePhase(root,body,emp,days,events) }
	var edits []r11GridEdit
	if err:=json.Unmarshal(r11Raw(body,"GridEdits"),&edits);err!=nil || len(edits)>366 || (len(edits)==0 && kind!="cancel") {
		return nil,"",fmt.Errorf("проверьте список дней")
	}
	working := make(map[string]bool)
	reduced := 0.0
	for _, x := range edits {
		if x.Before==nil || x.After==nil || !strings.HasPrefix(x.Date,fmt.Sprintf("%d-",year)) {
			return nil,"",fmt.Errorf("проверьте дату изменения %s",x.Date)
		}
		working[x.Date] = true
		if kind=="accept" || kind=="reject" || kind=="rollover" {
			d := live[x.Date]
			if r11AGHasFact(d) || r11Bool(d,"closed") || r11Bool(d,"locked") {
				return nil,"",fmt.Errorf("за %s уже есть факт или день закрыт. Повторите расчёт",x.Date)
			}
			for _, ev := range events {
				if r11AGOverlap(ev,id,x.Date,x.Date) && r11String(ev,"event_type")!="RVD_CANCEL" {
					return nil,"",fmt.Errorf("за %s уже есть событие. Проверьте график",x.Date)
				}
			}
		}
		if kind=="reject" && (x.Before.Plan!=x.After.Plan || x.Before.Hours!=x.After.Hours || x.Before.State!=x.After.State) {
			return nil,"",fmt.Errorf("отклонение не может менять часы")
		}
		if kind=="accept" {
			if x.Before.Plan!="11" || x.Before.Hours!=11 || x.After.Hours>=11 {
				return nil,"",fmt.Errorf("смена за %s изменилась",x.Date)
			}
			reduced += x.Before.Hours-x.After.Hours
		}
	}
	if kind=="accept" && math.Abs(reduced-r11Float(body,"Balance"))>0.00001 {
		return nil,"",fmt.Errorf("вариант не сводит баланс к нулю")
	}
	if kind=="accept" || kind=="rollover" {
		r11Put(body,"tab_no",r11String(emp,"tab_no"))
		if _,_,err:=r11SnapshotPlan(root,body);err!=nil { return nil,"",err }
	}
	if kind=="accept" || kind=="rvd" || kind=="cancel" {
		if err:=r11AGRegister(root,body,emp,events,live,edits,working,kind); err!=nil { return nil,"",err }
	}
	if len(edits)==0 { return map[string]any{},r11String(emp,"tab_no"),nil }
	return r11ApplyGrid(root,body)
}

func r11AGRestText(date string) string {
	d,_ := time.Parse("2006-01-02",date)
	return "Отгул за РВД от "+d.Format("02.01.2006")
}

func r11AGRegister(root,body,emp r11AGRow, events []r11AGRow, live map[string]r11AGRow, edits []r11GridEdit, working map[string]bool, kind string) error {
	id := r11Int(emp,"id")
	records,err := r11Array(root,"rvd")
	if err!=nil { return err }
	notes,err := r11Array(root,"notes")
	if err!=nil { return err }
	canceled := make(map[string]bool)
	for _, ev := range events {
		if r11String(ev,"event_type")=="RVD_CANCEL" { canceled[r11String(ev,"source_code")] = true }
	}
	if kind=="cancel" {
		record,_ := r11FindRecordID(records,r11Int(body,"RvdID"))
		code := fmt.Sprintf("RVD_CANCEL:%d",r11Int(body,"RvdID"))
		if record==nil || r11Int(record,"employee_id")!=id || canceled[code] { return fmt.Errorf("РВД уже отменено или не найдено") }
		a,b,rest := r11String(record,"date_from"),r11String(record,"date_to"),r11String(record,"rest_date")
		for _, x := range edits {
			if (x.Date<a || x.Date>b) && x.Date!=rest { return fmt.Errorf("дата не относится к отменяемому РВД") }
		}
		kept := events[:0]
		for _, ev := range events {
			t := r11String(ev,"event_type")
			if t=="RVD"+r11String(record,"type") && r11AGOverlap(ev,id,a,b) { continue }
			if rest!="" && t=="REST_RVD1" && r11AGOverlap(ev,id,rest,rest) { continue }
			kept=append(kept,ev)
		}
		entry := r11AGItem(root,id,a,b)
		r11Put(entry,"event_type","RVD_CANCEL")
		r11Put(entry,"source_code",code)
		r11Put(entry,"source","АвтоГраф")
		r11Put(entry,"note","РВД отменено")
		r11SetArray(root,"events",append(kept,entry))
		keepNotes := notes[:0]
		for _, n := range notes {
			if rest!="" && r11Int(n,"employee_id")==id && r11String(n,"date_from")==rest && r11String(n,"date_to")==rest && r11String(n,"text")==r11AGRestText(a) { continue }
			keepNotes=append(keepNotes,n)
		}
		r11SetArray(root,"notes",keepNotes)
		return nil
	}
	typ := r11Int(body,"Type")
	var rests map[string]string
	if raw:=r11Raw(body,"Rests");len(raw)>0 {
		if err:=json.Unmarshal(raw,&rests);err!=nil { return err }
	}
	for _, x := range edits {
		if kind=="accept" && x.After.Hours>0 { continue }
		if (typ!=1 && typ!=2) || (x.Before.Hours>0 && x.After.Plan!="В") {
			return fmt.Errorf("проверьте РВД за %s",x.Date)
		}
		rest := ""
		if typ==1 { rest=rests[x.Date] }
		if rest!="" {
			if !r11DateOK(rest) || working[rest] || r11Float(live[rest],"plan_hours")<=0 {
				return fmt.Errorf("недопустимый день отгула %s",rest)
			}
			if err:=r11PlanDateAllowed(emp,rest); err!=nil { return err }
			for _, ev:=range events {
				if r11String(ev,"event_type")=="VACATION" && r11AGOverlap(ev,id,rest,rest) { return fmt.Errorf("отгул совпадает с отпуском %s",rest) }
			}
		}
		for _, existing := range records {
			if r11Int(existing,"employee_id")!=id || canceled["RVD_CANCEL:"+r11String(existing,"id")] { continue }
			prev := r11String(existing,"rest_date")
			if r11AGOverlap(existing,id,x.Date,x.Date) || prev==x.Date || rest!="" && (prev==rest || r11AGOverlap(existing,id,rest,rest)) {
				return fmt.Errorf("дата РВД или отгула уже занята: %s",x.Date)
			}
		}
		item := r11AGItem(root,id,x.Date,x.Date)
		r11Put(item,"type",typ)
		r11Put(item,"rest_date",rest)
		r11Put(item,"note",r11String(body,"Note"))
		records=append(records,item)
		if rest!="" {
			n := r11AGItem(root,id,rest,rest)
			r11Put(n,"text",r11AGRestText(x.Date))
			r11Put(n,"reminder","")
			notes=append(notes,n)
		}
	}
	r11SetArray(root,"notes",notes)
	r11SetArray(root,"rvd",records)
	return nil
}

func (h *controller) r11AGRestoreTagLocked(body r11AGRow) error {
	expected:=r11String(body,"AGTag")
	if expected=="" { return nil } // older clients
	raw,err:=h.r11SourceLocked()
	if err!=nil { return err }
	if expected!=r11AGTag(raw) { return fmt.Errorf("данные изменились. Обновите список версий") }
	return nil
}

// Append the UI's deletion/uncut markers to the restored notes in the same
// transaction. Otherwise a failed second request can leave two visible versions.
func r11AGRevisionMarkers(root,body r11AGRow, snapshot,current map[string][]r11AGRow, revisions []r11AGRow,target r11AGRow) error {
	deleted:=r11Int(body,"RemoveRevision")
	if deleted==0 { return nil }
	active,_:=r11FindRecordID(revisions,deleted)
	id:=r11Int(target,"employee_id")
	date:=r11String(body,"MarkerDate")
	if r11String(body,"AGTag")=="" || r11Int(active,"employee_id")!=id || r11String(active,"status")!="ACTIVE" ||
		r11Int(target,"id")==deleted || !r11DateOK(date) {
		return fmt.Errorf("изменились редакции. Обновите список")
	}
	appendMarker:=func(date,text string){
		n:=r11AGItem(root,id,date,date)
		r11Put(n,"text",text)
		r11Put(n,"reminder","")
		snapshot["notes"]=append(snapshot["notes"],n)
	}
	for _, n:=range current["notes"] {
		if r11Int(n,"employee_id")!=id || !strings.Contains(r11String(n,"text"),"[LCREVDEL:") { continue }
		if found,_:=r11FindRecordID(snapshot["notes"],r11Int(n,"id")); found==nil {
			snapshot["notes"]=append(snapshot["notes"],n)
		}
	}
	if r11Bool(body,"Uncut") {
		start,err:=time.Parse("2006-01-02",r11String(active,"effective_date"))
		if err!=nil { return err }
		appendMarker(start.AddDate(0,0,-1).Format("2006-01-02"),fmt.Sprintf("Системная отметка: отменить завершение редакции [LCREVUNCUT:%d]",r11Int(target,"id")))
	}
	appendMarker(date,fmt.Sprintf("Системная отметка: удалена редакция №%d [LCREVDEL:%d]",r11Int(body,"DisplayNumber"),deleted))
	return nil
}
