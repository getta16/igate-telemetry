# iGate Telemetry

หน้าเว็บแสดงประตูน้ำ iGate1–8 (มุมมอง 2D / 3D) พร้อม API แบบ JSON
ค่าระดับน้ำและระยะเปิดบานเป็น**ค่าสุ่มจำลอง**ภายในช่วง min–max จากชีต `iGateTelemerty` ใน `iGateTelemetry.xlsx` (สุ่มใหม่ทุก 5 นาที)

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

มี 6 ประตู (mGate1–6) ข้อมูลมาจากชีต `mGate` ในไฟล์ `iGateTelemetry.xlsx` (ไฟล์เดียวกับ iGate)

API ใช้รูปแบบเดียวกับ iGate แต่ขึ้นต้นด้วย `api/mgate/` เช่น `api/mgate/gates.json`, `api/mgate/telemetry/mGate1.json`
และมีเพิ่ม `api/mgate/dataset.json`, `api/mgate/dataset/{gate}.json` = ทุกแถวที่ app script สร้าง (เหมือนชีต `Generated_Data`)

กติกาของ mGate ทำตาม app script `generateGateDataset` และเกณฑ์ใต้ตารางในชีต (ดู `lib/mgate.js`):
- รูปแบบชีต `mGate`: แถว 1 หัวตาราง, แถว 2 ชื่อคอลัมน์, ข้อมูลเริ่มแถว 3 ถึงแถวว่างแรก คอลัมน์ A–L =
  Gate, Min_USWL, Max_USWL, Min_Delta_H, Max_Delta_H, DSWL, Min_Go1, Max_Go1, Go2, Go3, Sill_Elev, Remark
- `not generate` ที่ USWL = ไม่สร้างข้อมูลประตูนั้น, ที่ Go1 = สร้างเฉพาะ USWL (ไม่มีค่าเปิดบาน เช่น mGate2)
- `not generate` ที่ Delta_H = ไม่มีกฎ ΔH: ถ้าคอลัมน์ DSWL เป็น `not generate` ด้วย จะไม่มี DSWL (mGate1/2) ไม่งั้น DSWL = USWL − 0.5
- Max_Delta_H เป็นตัวเลข หรือ `USWL-Sill_Elev-0.5`, DSWL = USWL − ΔH
- Go2 = `same as Go1` / ตัวเลข / `no second gate`, Go3 = `same as Go2` / `same as Go1` / ตัวเลข / `no third gate`
- Flow_Regime: DSWL > Sill_Elev = `Submerged_Check`, ไม่งั้น `Free_Or_Sill` (ไม่มีกฎ ΔH = `No_Delta_Rule`)
- "mGate 1 and 2 use the same USWL": ตั้งไว้ที่ `shared_uswl` ใน `lib/sites.js` ทุกรอบสุ่ม mGate2 จะได้ USWL เท่ากับ mGate1 (API มี `same_uswl_as`)
- รูปแบบโครงสร้างที่วาด (`structures` ใน `lib/sites.js`, API มี `structure`): mGate1 = `dam_outlet` ท่อลอดใต้เขื่อน มีวาล์วท้ายท่อ (Go1 = ระยะเปิดวาล์ว),
  mGate2 = `rubber_weir` ฝายน้ำล้นที่มีท่อยางเป่าลม, ประตูอื่น = `gate` ประตูระบาย ทั้งสองอยู่อ่างเดียวกันจึงใช้ USWL เท่ากัน
  ความสูงเขื่อน ท่อ และท่อยางไม่มีในข้อมูล ภาพจึงเป็นแผนภาพ (ท่อยางสมมติสูง 2 ม. ยอดอยู่กึ่งกลางช่วง USWL ดู `RUBBER_TUBE_H`, `RUBBER_TOP_FRAC` ใน `public/index.html`)
- ระยะห่าง (STEP_USWL 0.5, STEP_DELTA 0.25, STEP_DSWL 0.5, STEP_GO1 0.5) แก้ได้ที่ `steps` ใน `lib/sites.js`
- ค่าล่าสุด (telemetry) = สุ่ม 1 แถวจาก dataset ของแต่ละประตู ทุก 5 นาที

เมื่อแก้ค่าในชีต `mGate` หรือ `iGateTelemerty`: รัน `npm run build` (เขียน `data/gates.json` และ `data/mgates.json`) แล้ว commit และ push ไฟล์ทั้งสอง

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

GitHub Actions (`.github/workflows/pages.yml`) จะสร้างเว็บจาก `data/gates.json` และสุ่มค่าใหม่ทุก 5 นาที
