package main

import (
    "archive/zip"
    "bytes"
    "io"
    "net/http"
    "strings"
    "testing"
)

func TestCollectionPointTemplateXLSXRoundTrip(t *testing.T){
    rows:=[][]string{
        {"Табельный №","ФИО","Подразделение","Пункт сбора / вылета","Примечание"},
        {"0002","Тестов Алексей Иванович","Колонна 1","",""},
        {"22","Ручнов Сергей & Олегович","Колонна 2","",""},
        {"23","<Тест>. Запрещено \"формулы\"","Колонна 2","",""},
    }
    out,err:=r11CollectionPointXLSX(rows)
    if err!=nil{t.Fatal(err)}
    if len(out)<300||!bytes.HasPrefix(out,[]byte("PK")){t.Fatal("not XLSX ZIP")}
    zipr,err:=zip.NewReader(bytes.NewReader(out),int64(len(out)))
    if err!=nil{t.Fatal(err)}
    if len(zipr.File)<5{t.Fatalf("incomplete XLSX: %d entries",len(zipr.File))}
    got,sheet,err:=r11ReadXLSX(out)
    if err!=nil{t.Fatal(err)}
    if sheet!="sheet1"{t.Fatalf("unexpected worksheet %q",sheet)}
    if len(got)!=len(rows){t.Fatalf("rows got %d, want %d",len(got),len(rows))}
    for i:=range rows{for j:=range rows[i]{
        if got[i][j]!=rows[i][j]{t.Errorf("cell %d,%d: got %q want %q",i,j,got[i][j],rows[i][j])}
    }}
    if !strings.Contains(string(out[:2]),"PK"){t.Fatal("invalid archive")}
}

func TestCollectionPointTemplateNoFormulaExecution(t *testing.T){
    rows:=[][]string{{"Табельный №","ФИО","Подразделение","Пункт сбора / вылета","Примечание"},{"=1+2","+danger","@test","",""}}
    out,err:=r11CollectionPointXLSX(rows)
    if err!=nil{t.Fatal(err)}
    got,_,err:=r11ReadXLSX(out)
    if err!=nil{t.Fatal(err)}
    if got[1][0]!="=1+2"||got[1][1]!="+danger"{t.Fatalf("text was changed: %v",got[1])}
}

func TestUnifiedEmployeeExportFiltersAndBlankStyle(t *testing.T){
    h:=newR11TestController(t)
    rec:=callR11Core(h,http.MethodPost,"/api/employee/batch",`{"employees":[{"tab_no":"0001","full_name":"Полный","position":"Водитель","unit":"АК1","gender":"F","week_hours":36,"collection_point":"Тюмень","schedule_type":"Тюм 16","hire_date":"2025-01-01"},{"tab_no":"0002","full_name":"Нет пункта","position":"Водитель","unit":"АК1","gender":"M","week_hours":40,"hire_date":"2025-01-01"},{"tab_no":"0003","full_name":"Уволен","unit":"АК2","hire_date":"2025-01-01","fire_date":"2025-02-01"}]}`)
    if rec.Code!=200{t.Fatal(rec.Body.String())}
    read:=func(query string) ([][]string,[]byte){r:=callR11Core(h,http.MethodGet,"/api/employee/points/template.xlsx?"+query,"");if r.Code!=200{t.Fatal(r.Body.String())};rows,_,err:=r11ReadXLSX(r.Body.Bytes());if err!=nil{t.Fatal(err)};return rows,r.Body.Bytes()}
    if a,_:=read("mode=blank");len(a)!=1{t.Fatal("blank template not blank")}
    if a,_:=read("mode=all");len(a)!=4{t.Fatalf("all rows %v",a)}
    if a,_:=read("mode=active");len(a)!=3{t.Fatalf("active rows %v",a)}
    if a,_:=read("mode=required&active=1");len(a)!=2||a[1][0]!="0002"{t.Fatalf("required rows %v",a)}
    a,data:=read("mode=selected&fields=collection_point&active=1")
    if len(a)!=2||a[1][0]!="0002"{t.Fatalf("selected rows %v",a)}
    z,err:=zip.NewReader(bytes.NewReader(data),int64(len(data)));if err!=nil{t.Fatal(err)}
    yellow:=false;for _,f:=range z.File{if f.Name=="xl/worksheets/sheet1.xml"{rd,err:=f.Open();if err!=nil{t.Fatal(err)};b,err:=io.ReadAll(rd);rd.Close();if err!=nil{t.Fatal(err)};yellow=strings.Contains(string(b),"s=\"1\"")}}
    if !yellow{t.Fatal("empty cells not highlighted")}
}
