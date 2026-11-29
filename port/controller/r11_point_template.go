package main

import (
    "archive/zip"
    "bytes"
    "encoding/json"
    "encoding/xml"
    "fmt"
    "net/http"
    "strings"
    "time"
)

// r11CollectionPointXLSX writes an actual .xlsx workbook without external
// dependencies. Cells are inline text (never formulas), including tab numbers.
func r11CollectionPointXLSX(rows [][]string) ([]byte,error) { return r11EmployeeWorkbook(rows,false) }
func r11EmployeeWorkbook(rows [][]string,highlight bool) ([]byte,error) {
    var out bytes.Buffer
    zipOut:=zip.NewWriter(&out)
    entries:=[]struct{name,data string}{
        {"[Content_Types].xml",`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`},
        {"_rels/.rels",`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
        {"xl/workbook.xml",`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Сотрудники" sheetId="1" r:id="rId1"/></sheets></workbook>`},
        {"xl/_rels/workbook.xml.rels",`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`},
        {"xl/styles.xml",`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/></cellXfs></styleSheet>`},
    }
    for _,entry:=range entries {
        w,err:=zipOut.Create(entry.name)
        if err!=nil{return nil,err}
        if _,err=w.Write([]byte(entry.data));err!=nil{return nil,err}
    }
    w,err:=zipOut.Create("xl/worksheets/sheet1.xml")
    if err!=nil{return nil,err}
    var sheet bytes.Buffer
    sheet.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`)
    for i,row:=range rows {
        sheet.WriteString(fmt.Sprintf("<row r=\"%d\">",i+1))
        for col,value:=range row {
            if col>25{return nil,fmt.Errorf("слишком много столбцов")}
            style:="";if highlight&&i>0&&value==""{style=` s="1"`};sheet.WriteString(fmt.Sprintf("<c r=\"%c%d\" t=\"inlineStr\"%s><is><t xml:space=\"preserve\">",'A'+col,i+1,style))
            if err:=xml.EscapeText(&sheet,[]byte(value));err!=nil{return nil,err}
            sheet.WriteString("</t></is></c>")
        }
        sheet.WriteString("</row>")
    }
    sheet.WriteString("</sheetData></worksheet>")
    if _,err=w.Write(sheet.Bytes());err!=nil{return nil,err}
    if err=zipOut.Close();err!=nil{return nil,err}
    return out.Bytes(),nil
}

// r11CollectionPointTemplate returns only employees without a collection point.
// It never modifies or exposes the private JSON state outside localhost.
func (h *controller) r11CollectionPointTemplate(w http.ResponseWriter,r *http.Request){
    if r.Method!=http.MethodGet {
        http.Error(w,"GET only",http.StatusMethodNotAllowed);return
    }
    h.opMu.Lock()
    root,err:=h.r11LoadRootLocked()
    if err!=nil{h.opMu.Unlock();r11WriteError(w,http.StatusInternalServerError,err);return}
    employees,err:=r11Array(root,"employees")
    days,dayErr:=r11Array(root,"days")
    h.opMu.Unlock()
    if err!=nil{r11WriteError(w,http.StatusInternalServerError,err);return}
    if dayErr!=nil{r11WriteError(w,http.StatusInternalServerError,dayErr);return}
    if r.URL.Query().Get("mode")!="" { h.r11UnifiedEmployeeExport(w,r,employees,days);return }
    rows:=[][]string{{"Табельный №","ФИО","Подразделение","Пункт сбора / вылета","Примечание"}}
    for _,e:=range employees{
        if r11LatestConstructionMode(e,days)=="FIVE_DAY"||strings.TrimSpace(r11String(e,"collection_point"))!=""{continue}
        rows=append(rows,[]string{r11String(e,"tab_no"),r11String(e,"full_name"),r11String(e,"unit"),"",""})
    }
    data,err:=r11CollectionPointXLSX(rows)
    if err!=nil{r11WriteError(w,http.StatusInternalServerError,err);return}
    w.Header().Set("Content-Type","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    w.Header().Set("Content-Disposition",fmt.Sprintf("attachment; filename=\"LaborControl_points_%s.xlsx\"",time.Now().Format("2006-01-02")))
    w.Header().Set("Cache-Control","no-store")
    w.Header().Set("X-Content-Type-Options","nosniff")
    _,_=w.Write(data)
}


// Keep the historical point-template URL compatible; mode selects the unified
// export. All data stays on the local machine.
func (h *controller) r11UnifiedEmployeeExport(w http.ResponseWriter,r *http.Request,employees,days []map[string]json.RawMessage){
    q:=r.URL.Query();mode:=q.Get("mode")
    if mode!="blank"&&mode!="all"&&mode!="active"&&mode!="required"&&mode!="any"&&mode!="selected"{http.Error(w,"неизвестный режим выгрузки",400);return}
    keys:=[]string{"tab_no","full_name","position","unit","gender","week_hours","shift_hours","collection_point","schedule_type","hire_date","fire_date","probation","probation_end","norm_reason","notes"}
    rows:=[][]string{{"Табельный №","ФИО","Должность","Подразделение","Пол","Установленная рабочая неделя","Типовая вахтовая смена","Пункт сбора / вылета","Вид графика","Дата приёма","Дата увольнения","Испытательный срок","Испытательный срок до","Основание недельной нормы","Примечание"}}
    selected:=map[string]bool{};for _,k:=range strings.Split(q.Get("fields"),","){selected[k]=true}
    if mode=="selected"{valid:=false;for _,k:=range keys{if selected[k]{valid=true}};if !valid{http.Error(w,"выберите поля для проверки",400);return}}
    today:=time.Now().Format("2006-01-02")
    // One pass across all days, not a scan of the entire year for each employee.
    latest:=map[int64]string{};modes:=map[int64]string{}
    for _,d:=range days{id:=r11Int(d,"employee_id");date,m:=r11String(d,"date"),r11String(d,"construction_mode");if (m=="SHIFT"||m=="FIVE_DAY")&&date>latest[id]{latest[id]=date;modes[id]=m}}
    if mode!="blank"{for _,e:=range employees{
        if (mode=="active"||q.Get("active")=="1")&&(r11String(e,"fire_date")!=""&&r11String(e,"fire_date")<today||r11String(e,"hire_date")!=""&&r11String(e,"hire_date")>today){continue}
        if q.Get("unit")!=""&&r11String(e,"unit")!=q.Get("unit"){continue}
        if q.Get("point")!=""&&r11String(e,"collection_point")!=q.Get("point"){continue}
        missing:=false
        for _,k:=range keys{
            blank:=r11String(e,k)==""
            if k=="week_hours"{blank=r11Float(e,k)<=0||r11Bool(e,"norm_pending")}
            if mode=="any"&&blank||mode=="selected"&&selected[k]&&blank{missing=true}
            if mode=="required"{
                needed:=k=="tab_no"||k=="full_name"||k=="position"||k=="unit"||k=="gender"||k=="week_hours"||k=="hire_date"||
                    ((k=="collection_point"||k=="schedule_type")&&modes[r11Int(e,"id")]!="FIVE_DAY")||
                    (k=="probation_end"&&r11Bool(e,"probation"))||
                    (k=="norm_reason"&&r11Float(e,"week_hours")>0&&r11Float(e,"week_hours")!=36&&r11Float(e,"week_hours")!=40)
                if needed&&blank{missing=true}
            }
        }
        if (mode=="required"||mode=="any"||mode=="selected")&&!missing{continue}
        row:=make([]string,len(keys));for i,k:=range keys{row[i]=r11String(e,k);if k=="gender"{if row[i]=="M"{row[i]="М"}else if row[i]=="F"{row[i]="Ж"}};if k=="probation"{if r11Bool(e,k){row[i]="Да"}else{row[i]="Нет"}}}
        rows=append(rows,row)
    }}
    data,err:=r11EmployeeWorkbook(rows,true);if err!=nil{r11WriteError(w,500,err);return}
    w.Header().Set("Content-Type","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    w.Header().Set("Content-Disposition",fmt.Sprintf("attachment; filename=\"LaborControl_employees_%s.xlsx\"",time.Now().Format("2006-01-02")))
    w.Header().Set("Cache-Control","no-store");w.Header().Set("X-Content-Type-Options","nosniff");_,_=w.Write(data)
}
