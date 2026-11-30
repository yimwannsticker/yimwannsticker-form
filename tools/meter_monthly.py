"""สร้าง/อัปเดตแท็บประจำเดือนในชีต "ยอดพิมพ์ YimwannSticker" จากข้อมูลแอพบันทึกมิเตอร์

python3 tools/meter_monthly.py <meter_values.json> <sheets_meta.json> <YYYY-MM> > requests.json

- meter_values.json : ผลของ get_values ชีต 1nbOECYR48k6qpa7jCA18FY8XZKEa9U9phxzJcmZgUno ช่วง บันทึกมิเตอร์!A2:L5000
                      (JSON ที่มี "values" หรือเป็นอาร์เรย์ของแถวตรงๆ)
- sheets_meta.json  : ผลของ get_spreadsheet ชีต 193BbF7B1cDURQC3WQwF3Lb-R8u-CcKHJsQg9HQ8_YK8
                      fields sheets.properties.sheetId, sheets.properties.title
- ผลลัพธ์: requests สำหรับ update_spreadsheet ของชีตยอดพิมพ์ (พิมพ์สรุปลง stderr)

แท็บใหม่ทำสำเนาจากแท็บต้นแบบ (31 วัน = "ต.ค. 69", 30/29/28 วัน = "ก.ย. 69") สูตรรวม/ราคาติดมาด้วย
ถ้ามีแท็บของเดือนนั้นอยู่แล้ว จะเขียนทับเฉพาะตัวเลขรายวัน (รันซ้ำได้)
"""
import json, sys, calendar, datetime

MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"]
MONTH_ABBR = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]
TEMPLATE_31, TEMPLATE_30 = "ต.ค. 69", "ก.ย. 69"
# คอลัมน์ในแอพ (C..L = index 2..11) → คอลัมน์ในชีตยอดพิมพ์ (C..L = 0..9 นับจาก C)
# แอพ: PPด้าน สี/ขาวดำ, PPเงา สี/ขาวดำ, กระดาษเงา สี/ขาวดำ, PPใส สี/ขาวดำ, กระดาษอาร์ต สี/ขาวดำ
# ชีต: PPด้าน CMYK/Gray, PPเงา, PPใส, กระดาษเงา, กระดาษการ์ดขาว (= กระดาษอาร์ต)
APP_TO_SHEET = {2: 0, 3: 1, 4: 2, 5: 3, 6: 6, 7: 7, 8: 4, 9: 5, 10: 8, 11: 9}

def load(p):
    d = json.load(open(p, encoding="utf-8"))
    return d.get("content", d) if isinstance(d, dict) else d

vals = load(sys.argv[1])
rows = vals["values"] if isinstance(vals, dict) else vals
meta = load(sys.argv[2])
ym = sys.argv[3]
y, m = map(int, ym.split("-"))
days = calendar.monthrange(y, m)[1]
be = y + 543
title = f"{MONTH_ABBR[m - 1]} {str(be)[2:]}"

totals = [[0] * 10 for _ in range(days)]
n = 0
for r in rows:
    if not r or not r[0]:
        continue
    ts = str(r[0]).strip()  # dd/MM/yyyy HH:mm:ss (ค.ศ.)
    try:
        dd, mm, yy = int(ts[0:2]), int(ts[3:5]), int(ts[6:10])
    except ValueError:
        continue
    if (yy, mm) != (y, m):
        continue
    n += 1
    for ai, si in APP_TO_SHEET.items():
        try:
            totals[dd - 1][si] += int(float(str(r[ai]).replace(",", "") or 0)) if ai < len(r) else 0
        except ValueError:
            pass

tabs = {s["properties"]["title"]: s["properties"]["sheetId"] for s in meta["sheets"]}
reqs = []
if title in tabs:
    sid = tabs[title]
    action = "อัปเดตแท็บเดิม"
else:
    tpl = TEMPLATE_31 if days == 31 else TEMPLATE_30
    if tpl not in tabs:
        sys.exit("ไม่พบแท็บต้นแบบ " + tpl)
    sid = y * 100 + m  # เช่น 202611
    reqs.append({"duplicateSheet": {"sourceSheetId": tabs[tpl], "insertSheetIndex": 0, "newSheetId": sid, "newSheetName": title}})
    if days < 30:  # ก.พ. : ลบแถววันที่เกิน (สูตร SUM ปรับช่วงให้เอง)
        reqs.append({"deleteDimension": {"range": {"sheetId": sid, "dimension": "ROWS", "startIndex": 4 + days, "endIndex": 4 + 30}}})
    action = "สร้างแท็บใหม่จาก " + tpl

serial0 = datetime.date(1899, 12, 30)
# สีช่อง: สลับเทาอ่อน/ขาวทีละวัน (วันคู่เทา) และวันอาทิตย์ (ร้านหยุด) สีเทาเข้มทั้งแถว C:L
GREY, WHITE, SUNDAY = {"red": 0.953, "green": 0.953, "blue": 0.953}, {"red": 1, "green": 1, "blue": 1}, {"red": 0.6, "green": 0.6, "blue": 0.6}
data_rows = []
for d in range(days):
    band = GREY if (d + 1) % 2 == 0 else WHITE
    fill = SUNDAY if datetime.date(y, m, d + 1).weekday() == 6 else band
    # แท็บเดิมพิมพ์วันที่เป็นปี พ.ศ. (เช่น 01/10/2569) จึงใช้ปี พ.ศ. ในค่าวันที่ด้วย ให้แสดงเหมือนกัน
    serial = (datetime.date(be, m, d + 1) - serial0).days
    cells = [{"userEnteredValue": {"numberValue": serial}, "userEnteredFormat": {"backgroundColor": band}}]
    for v in totals[d]:
        c = {"userEnteredFormat": {"backgroundColor": fill}}
        if v:
            c["userEnteredValue"] = {"numberValue": v}
        cells.append(c)
    data_rows.append({"values": cells})
reqs.append({"updateCells": {"start": {"sheetId": sid, "rowIndex": 1, "columnIndex": 1},
                             "rows": [{"values": [{"userEnteredValue": {"stringValue": f"{MONTH_FULL[m - 1]} {be}"}}]}],
                             "fields": "userEnteredValue"}})
reqs.append({"updateCells": {"start": {"sheetId": sid, "rowIndex": 4, "columnIndex": 1}, "rows": data_rows, "fields": "userEnteredValue,userEnteredFormat.backgroundColor"}})
print(json.dumps(reqs, ensure_ascii=False))
col = ["PPด้านสี", "PPด้านขาวดำ", "PPเงาสี", "PPเงาขาวดำ", "PPใสสี", "PPใสขาวดำ", "กระดาษเงาสี", "กระดาษเงาขาวดำ", "การ์ดขาวสี", "การ์ดขาวขาวดำ"]
sums = [sum(t[i] for t in totals) for i in range(10)]
print(f"{title}: {action} · {n} รายการบันทึก · รวม " + ", ".join(f"{c} {s}" for c, s in zip(col, sums)), file=sys.stderr)
