package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"path/filepath"
	"sort"
	"strconv"
)

// The tag identifies a complete saved file, including edits by other modules.
// Every hit is rechecked against disk under opMu. The file remains authoritative.
func r11AGTag(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }

type r11AGRow = map[string]json.RawMessage

type r11AGIndex struct {
	tag string
	encoded []byte
	root r11AGRow
	days []json.RawMessage
	byEmployee map[int64][]int
}

func (h *controller) r11AGIndexLocked(raw []byte, expected string) (*r11AGIndex, error) {
	if idx := h.agIndex; idx != nil && (expected=="" || expected==idx.tag) && bytes.Equal(raw,idx.encoded) {
		return idx,nil
	}
	tag := r11AGTag(raw)
	if expected != "" && tag != expected {
		return nil, fmt.Errorf("данные изменились. Обновите график и повторите расчёт")
	}
	if h.agIndex != nil && h.agIndex.tag == tag { return h.agIndex, nil }
	h.agIndex = nil
	root, err := r11DecodeRoot(raw)
	if err != nil { return nil, err }
	idx := &r11AGIndex{tag:tag, encoded:raw, root:root, byEmployee:make(map[int64][]int)}
	var compact bytes.Buffer
	if err := json.Compact(&compact, root["days"]); err != nil { return nil, err }
	if err := json.Unmarshal(compact.Bytes(), &idx.days); err != nil { return nil, err }
	var owners []struct{ ID int64 `json:"employee_id"` }
	if err := json.Unmarshal(compact.Bytes(), &owners); err != nil { return nil, err }
	for i, row := range owners {
		idx.byEmployee[row.ID] = append(idx.byEmployee[row.ID], i)
	}
	delete(root, "days")
	if versions:=root["graph_versions"]; len(versions)>2 {
		var slim bytes.Buffer
		if err:=json.Compact(&slim,versions);err!=nil { return nil,err }
		root["graph_versions"]=slim.Bytes()
	}
	h.agIndex = idx
	return idx, nil
}

func r11AGCopy(root r11AGRow) r11AGRow {
	out := make(r11AGRow, len(root)+1)
	for k,v := range root { out[k] = v }
	return out
}

// Values here are validated RawMessages from disk or json.Marshal. Only the
// selected employee's days need to be decoded again for a grid transaction.
func r11AGEncode(root r11AGRow, days []json.RawMessage, capacity int) []byte {
	var out bytes.Buffer
	out.Grow(capacity)
	out.WriteString(`{"days":[`)
	for i, day := range days {
		if i > 0 { out.WriteByte(',') }
		out.Write(day)
	}
	out.WriteByte(']')
	keys := make([]string,0,len(root))
	for k := range root { if k != "days" { keys = append(keys,k) } }
	sort.Strings(keys)
	for _, k := range keys {
		key,_ := json.Marshal(k)
		out.WriteByte(',')
		out.Write(key)
		out.WriteByte(':')
		out.Write(root[k])
	}
	out.WriteString("}\n")
	return out.Bytes()
}

// The UI lists snapshots with counts and requests a snapshot only when opened.
// The original /api/state contract (including discrepancies) stays available.
func (h *controller) r11AGState(w http.ResponseWriter) {
	h.opMu.Lock()
	data, tag, err := h.r11AGViewLocked()
	h.opMu.Unlock()
	if err != nil { r11WriteError(w,500,err); return }
	meta,_ := json.Marshal(map[string]any{
		"ag_tag":tag, "version":r11CoreVersion, "data_path":filepath.Base(h.mainDBPath()),
		"discrepancies":[]any{},
	})
	w.Header().Set("Content-Type","application/json; charset=utf-8")
	_,_ = w.Write(meta[:len(meta)-1])
	_,_ = w.Write([]byte(`,"data":`))
	_,_ = w.Write(data)
	_,_ = w.Write([]byte("}"))
}

func (h *controller) r11AGViewLocked() ([]byte,string,error) {
	raw,err := h.r11SourceLocked()
	if err != nil { return nil,"",err }
	idx,err := h.r11AGIndexLocked(raw,"")
	if err != nil { return nil,"",err }
	view := r11AGCopy(idx.root)
	versions,err := r11Array(view,"graph_versions")
	if err != nil { return nil,"",err }
	for _, v := range versions {
		var days []json.RawMessage
		if b := v["days"]; len(b)>0 {
			if err := json.Unmarshal(b,&days); err != nil { return nil,"",err }
		}
		r11Put(v,"day_count",len(days))
		delete(v,"days")
	}
	r11SetArray(view,"graph_versions",versions)
	return r11AGEncode(view,idx.days,len(raw)-len(idx.root["graph_versions"])),idx.tag,nil
}

func (h *controller) r11AGVersion(w http.ResponseWriter,r *http.Request) {
	if r.Method != http.MethodGet { http.Error(w,"GET only",405);return }
	id,_ := strconv.ParseInt(r.URL.Query().Get("id"),10,64)
	tag := r.Header.Get("X-R11-Tag")
	if id<1 || tag=="" { http.Error(w,"Укажите снимок и версию данных",400);return }
	h.opMu.Lock()
	defer h.opMu.Unlock()
	raw,err := h.r11SourceLocked()
	if err != nil { r11WriteError(w,500,err);return }
	idx,err := h.r11AGIndexLocked(raw,tag)
	if err != nil { r11WriteError(w,409,err);return }
	rows,err := r11Array(idx.root,"graph_versions")
	if err != nil { r11WriteError(w,500,err);return }
	item,_ := r11FindRecordID(rows,id)
	if item == nil { http.Error(w,"Снимок не найден",404);return }
	writeJSON(w,item)
}

func (h *controller) r11FastGrid(w http.ResponseWriter, body r11AGRow) {
	h.r11AGWrite(w,body,"grid","Редактирование ячеек графика")
}

func (h *controller) r11AGWrite(w http.ResponseWriter, body r11AGRow,kind,operation string) {
	h.opMu.Lock()
	defer h.opMu.Unlock()
	raw,err := h.r11SourceLocked()
	if err != nil { r11WriteError(w,500,err);return }
	idx,err := h.r11AGIndexLocked(raw,r11String(body,"AGTag"))
	if err != nil { r11WriteError(w,409,err);return }
	id := r11Int(body,"EmployeeID")
	positions := idx.byEmployee[id]
	local := make([]json.RawMessage,len(positions))
	for i, p := range positions { local[i] = idx.days[p] }
	root := r11AGCopy(idx.root)
	r11Put(root,"days",local)
	reply,details,err := r11AGBatch(root,body,kind)
	if err != nil { r11WriteError(w,400,err);return }
	if err := r11AppendJournal(root,operation,details); err != nil {
		r11WriteError(w,500,err);return
	}
	journal,err := r11Array(root,"journal")
	if err != nil || len(journal)==0 { http.Error(w,"Ошибка журнала",500);return }
	local = nil // RawMessage.UnmarshalJSON may reuse the backing arrays of cached rows.
	if err := json.Unmarshal(root["days"],&local); err != nil { r11WriteError(w,500,err);return }
	delete(root,"days")
	// Stage a new slice of references. Do not modify the live index on any failure.
	all := make([]json.RawMessage,len(idx.days),len(idx.days)+len(local)-len(positions))
	copy(all, idx.days)
	next := append([]int(nil),positions...)
	for i, d := range local {
		if i < len(positions) { all[positions[i]] = d } else {
			next = append(next,len(all))
			all = append(all,d)
		}
	}
	// Encoding and hashing only see staged immutable data. The old file must be
	// backed up successfully before the new file can replace it.
	type prepared struct { data []byte; tag string }
	ready := make(chan prepared,1)
	go func(){
		out := r11AGEncode(root,all,len(raw)+4096)
		ready <- prepared{out,r11AGTag(out)}
	}()
	backup,err := h.r11BackupBytesLocked(raw)
	result := <-ready
	if err != nil { r11WriteError(w,500,err);return }
	if err := atomicWrite(h.mainDBPath(),result.data); err != nil { r11WriteError(w,500,err);return }
	idx.tag,idx.root,idx.days,idx.encoded = result.tag,root,all,result.data
	idx.byEmployee[id] = next
	reply["ok"] = true
	reply["backup"] = r11BackupLabel(backup)
	// Vacation changes touch only events, the ID counter and the journal.
	// Return their committed values, never the complete year grids.
	if kind=="vacations" || kind=="delete_vacation" {
		reply["vacation_patch"] = map[string]any{
			"events":root["events"], "next_id":root["next_id"],
			"ag_tag":idx.tag, "journal":journal[len(journal)-1],
		}
	}
	if kind!="grid" { writeJSON(w,reply);return }
	reply["patch"] = map[string]any{
		"employee_id":id, "days":local, "next_id":root["next_id"],
		"ag_tag":idx.tag, "journal":journal[len(journal)-1],
	}
	writeJSON(w,reply)
}
