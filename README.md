# iGate Telemetry

หน้าเว็บแสดงประตูน้ำ iGate1–8 (มุมมอง 2D / 3D) พร้อม API แบบ JSON
ค่าระดับน้ำและระยะเปิดบานเป็น**ค่าสุ่มจำลอง**ภายในช่วง min–max จากชีต `iGateTelemerty` ใน `iGateTelemetry.xlsx` (สุ่มใหม่ทุก 15 นาที)

## API (GET, JSON)

| URL | ข้อมูล |
|---|---|
| `api/gates.json` | ช่วงค่าของทุกประตู |
| `api/gates/{gate}.json` | ช่วงค่าของประตูเดียว เช่น `api/gates/iGate1.json` |
| `api/telemetry.json` | ค่าล่าสุดของทุกประตู |
| `api/telemetry/{gate}.json` | ค่าล่าสุดของประตูเดียว |
| `api/telemetry/{gate}/history.json` | ประวัติ 100 ครั้งล่าสุด |

ฟิลด์ช่วงค่า: `min_uswl`, `max_uswl`, `min_delta_h`, `max_delta_h`, `min_dswl`, `max_dswl` (คำนวณจาก USWL − ΔH),
`min_gate_opening1`, `max_gate_opening1`, `min_gate_opening2`, `max_gate_opening2` (`null` = ไม่มีบานที่ 2), `gate_count`

## mGate (หน้า `mgate.html`)

มี 6 ประตู (mGate1–6) **ตอนนี้รอข้อมูลจริงจากอาจารย์** หน้าเว็บจึงแสดงสถานะ "รอข้อมูล" และ API ตอบ `"pending": true` และค่าเป็น `null`

API ใช้รูปแบบเดียวกับ iGate แต่ขึ้นต้นด้วย `api/mgate/` เช่น `api/mgate/gates.json`, `api/mgate/telemetry/mGate1.json`
และมีเพิ่ม `api/mgate/dataset.json`, `api/mgate/dataset/{gate}.json` = ทุกแถวที่ app script สร้าง (เหมือนชีต `Generated_Data`)

กติกาของ mGate ทำตาม app script `generateGateDataset` (ดู `lib/mgate.js`):
- รูปแบบชีต `Sheet1`: แถว 1 หัวตาราง, แถว 2 ชื่อคอลัมน์, ข้อมูลเริ่มแถว 3 คอลัมน์ A–K =
  Gate, Min_USWL, Max_USWL, Min_Delta_H, Max_Delta_H, DSWL (ไม่ใช้), Min_Go1, Max_Go1, Go2, Go3, Sill_Elev
- `not generate` ที่ USWL หรือ Go1 = ไม่สร้างข้อมูลประตูนั้น, ที่ Delta_H = ไม่มีกฎ ΔH (DSWL = USWL − 0.5)
- Max_Delta_H เป็นตัวเลข หรือ `USWL-Sill_Elev-0.5`
- Go2 = `same as Go1` / ตัวเลข / `no second gate`, Go3 = `same as Go2` / `same as Go1` / ตัวเลข / `no third gate`
- Flow_Regime: DSWL > Sill_Elev = `Submerged_Check`, ไม่งั้น `Free_Or_Sill`
- ระยะห่าง (STEP_USWL 0.5, STEP_DELTA 0.25, STEP_DSWL 0.5, STEP_GO1 0.5) แก้ได้ที่ `steps` ใน `data/mgates.json` หรือ `lib/sites.js`
- ค่าล่าสุด (telemetry) = สุ่ม 1 แถวจาก dataset ของแต่ละประตู ทุก 15 นาที

เมื่อได้ข้อมูลแล้ว:
1. บันทึกไฟล์ Google Sheet ของ mGate เป็น `mGateTelemetry.xlsx` (ชีตชื่อ `Sheet1` ถ้าไม่ตรงจะใช้ชีตแรก) วางไว้ในโฟลเดอร์โปรเจกต์
2. รัน `npm run build` ซึ่งจะเขียน `data/mgates.json`
3. commit และ push `data/mgates.json`

ถ้าจำนวนประตูต่างจาก 6 (สคริปต์อ่านแถว 3–8) ระบบอ่านทุกแถวที่มีชื่อประตูต่อจากแถว 3 ไม่ต้องแก้โค้ด

## รันในเครื่อง

```
npm start          # http://localhost:3000 อ่านค่าจาก iGateTelemetry.xlsx โดยตรง
```

## อัปเดตช่วงค่าบน GitHub Pages

ไฟล์ Excel ไม่ได้ขึ้น GitHub เมื่อแก้ Excel แล้วให้รัน

```
npm run build      # อ่าน Excel แล้วเขียน data/gates.json
git add data/gates.json && git commit -m "Update gate ranges" && git push
```

GitHub Actions (`.github/workflows/pages.yml`) จะสร้างเว็บจาก `data/gates.json` และสุ่มค่าใหม่ทุก 15 นาที
