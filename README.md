# iGate Telemetry

หน้าเว็บแสดงประตูน้ำ iGate1–8 (มุมมอง 2D / 3D) พร้อม API แบบ JSON
USWL และระยะเปิดบานเป็น**ค่าสุ่มจำลอง**ภายในช่วง min–max จากชีต `iGateTelemerty` ใน `iGateTelemetry.xlsx` ส่วน DSWL และ ΔH **คำนวณ**จากสองค่านั้น (ดูหัวข้อ "การคำนวณ DSWL")

ค่าเปลี่ยน**ทุก 5 นาทีตามนาฬิกา** (xx:00, xx:05, xx:10, ...) แต่ละรอบใช้ตัวสุ่มที่ตั้งต้นจากเลขรอบเวลา
จึงคำนวณได้ทุกเมื่อโดยไม่ต้องมีตัวตั้งเวลาหรือที่เก็บข้อมูล (`lib/generate.js`, `lib/api.js`)
API และหน้าเว็บรันบน **Cloudflare Worker** (`worker/index.js`) ส่วน GitHub Pages เป็นสำเนาของหน้าเว็บที่ดึงค่าจาก Worker

## API (GET, JSON)

| URL | ข้อมูล |
|---|---|
| `api/gates.json` | ช่วงค่าของทุกประตู |
| `api/gates/{gate}.json` | ช่วงค่าของประตูเดียว เช่น `api/gates/iGate1.json` |
| `api/telemetry.json` | ค่าล่าสุดของทุกประตู (มี `next_update` = เวลาที่ค่าจะเปลี่ยนรอบถัดไป) |
| `api/telemetry/{gate}.json` | ค่าล่าสุดของประตูเดียว |
| `api/telemetry/{gate}/history.json` | ประวัติ 100 รอบล่าสุด (รอบละ 5 นาที) |

ฟิลด์ช่วงค่า: `min_uswl`, `max_uswl`, `min_delta_h`, `max_delta_h`, `min_dswl`, `max_dswl` (คำนวณจาก USWL − ΔH),
`min_gate_opening1`, `max_gate_opening1`, `min_gate_opening2`, `max_gate_opening2` (`null` = ไม่มีบานที่ 2), `gate_count`

ประตูที่มีมากกว่า 1 บาน ทุกบานเปิดเท่ากันเสมอ (`gate_opening2` = `gate_opening1`)

## การคำนวณ DSWL (`lib/hydraulics.js`)

DSWL คือระดับที่น้ำไหลผ่านบานได้เท่ากับที่คลองท้ายน้ำรับได้ (การไหลคงที่) USWL และระยะเปิดบานเดียวกันจึงได้ DSWL เดียวกันเสมอ
- บานจุ่มน้ำ: สมการพลังงานและโมเมนตัมของการไหลลอดบาน (สัมประสิทธิ์การหดตัว 0.61) ทั้งแบบอิสระและแบบจม
- บานพ้นน้ำ: ฝายสันกว้าง พร้อมตัวลดเมื่อน้ำท้ายหนุน (Villemonte)
- คลองท้ายน้ำ: แรงเสียดทานตาม Manning ต่อจากระดับท้ายคลอง = USWL − Max_Delta_H ในชีต
- ΔH อยู่ในช่วง Min/Max_Delta_H ของชีตเสมอ

**ค่าสมมติ** (ไม่มีในข้อมูล): Manning n = 0.03, คลองยาว 5 กม. และธรณีของ iGate ต่ำกว่า Min DSWL 1.6 ม. ควรแก้เมื่อมีข้อมูลจริง

ฟิลด์เพิ่มใน telemetry: `flow_state` (`free` / `submerged` / `open` = บานพ้นน้ำ), `level_at_gate` (ระดับน้ำชิดหลังบาน),
`flow_per_m` (อัตราการไหลต่อความกว้างบาน 1 ม. หน่วย ลบ.ม./วินาที เป็นค่าประมาณจากค่าสมมติข้างต้น)

## mGate (หน้า `mgate.html`)

มี 6 ประตู (mGate1–6) ข้อมูลมาจากชีต `mGate` ในไฟล์ `iGateTelemetry.xlsx` (ไฟล์เดียวกับ iGate)

API ใช้รูปแบบเดียวกับ iGate แต่ขึ้นต้นด้วย `api/mgate/` เช่น `api/mgate/gates.json`, `api/mgate/telemetry/mGate1.json`
และมีเพิ่ม `api/mgate/dataset.json`, `api/mgate/dataset/{gate}.json` = หนึ่งแถวต่อคู่ USWL และ Go1 (ต่างจากชีต `Generated_Data` ที่จับคู่ ΔH ทุกค่ากับทุกระยะเปิด)

กติกาของ mGate ทำตาม app script `generateGateDataset` และเกณฑ์ใต้ตารางในชีต (ดู `lib/mgate.js`):
- รูปแบบชีต `mGate`: แถว 1 หัวตาราง, แถว 2 ชื่อคอลัมน์, ข้อมูลเริ่มแถว 3 ถึงแถวว่างแรก คอลัมน์ A–L =
  Gate, Min_USWL, Max_USWL, Min_Delta_H, Max_Delta_H, DSWL, Min_Go1, Max_Go1, Go2, Go3, Sill_Elev, Remark
- `not generate` ที่ USWL = ไม่สร้างข้อมูลประตูนั้น, ที่ Go1 = สร้างเฉพาะ USWL (ไม่มีค่าเปิดบาน เช่น mGate2)
- `not generate` ที่ Delta_H = ไม่มีกฎ ΔH: ถ้าคอลัมน์ DSWL เป็น `not generate` ด้วย จะไม่มี DSWL (mGate1/2) ไม่งั้น DSWL = USWL − 0.5
- Max_Delta_H เป็นตัวเลข หรือ `USWL-Sill_Elev-0.5`, DSWL = USWL − ΔH
- Go2 = `same as Go1` / ตัวเลข / `no second gate`, Go3 = `same as Go2` / `same as Go1` / ตัวเลข / `no third gate`
- Min_Go1 = 0.1 ทุกประตูที่มีค่าเปิดบาน: ตั้งไว้ที่ `min_go1` ใน `lib/sites.js` และใช้แทนค่า Min_Go1 ในชีต
- Flow_Regime: DSWL > Sill_Elev = `Submerged_Check`, ไม่งั้น `Free_Or_Sill` (ไม่มีกฎ ΔH = `No_Delta_Rule`)
- "mGate 1 and 2 use the same USWL": ตั้งไว้ที่ `shared_uswl` ใน `lib/sites.js` ทุกรอบสุ่ม mGate2 จะได้ USWL เท่ากับ mGate1 (API มี `same_uswl_as`)
- รูปแบบโครงสร้างที่วาด (`structures` ใน `lib/sites.js`, API มี `structure`): mGate1 = `dam_outlet` ท่อลอดใต้เขื่อน มีวาล์วท้ายท่อ (Go1 = ระยะเปิดวาล์ว),
  mGate2 = `rubber_weir` ฝายน้ำล้นที่มีท่อยางเป่าลม, ประตูอื่น = `gate` ประตูระบาย ทั้งสองอยู่อ่างเดียวกันจึงใช้ USWL เท่ากัน
  ความสูงเขื่อน ท่อ และท่อยางไม่มีในข้อมูล ภาพจึงเป็นแผนภาพ (ท่อยางสมมติสูง 2 ม. ยอดอยู่กึ่งกลางช่วง USWL ดู `RUBBER_TUBE_H`, `RUBBER_TOP_FRAC` ใน `public/index.html`)
- ระยะห่าง (STEP_USWL 0.5, STEP_DSWL 0.5, STEP_GO1 0.5) แก้ได้ที่ `steps` ใน `lib/sites.js`
- ค่าล่าสุด (telemetry) = สุ่ม 1 แถวจาก dataset ของแต่ละประตู ทุก 5 นาที

เมื่อแก้ค่าในชีต `mGate` หรือ `iGateTelemerty`: รัน `npm run build` (เขียน `data/gates.json` และ `data/mgates.json`) แล้ว commit และ push ไฟล์ทั้งสอง

## รันในเครื่อง

```
npm start          # http://localhost:3000 อ่านค่าจาก iGateTelemetry.xlsx โดยตรง
```

## อัปเดตช่วงค่า (หลังแก้ Excel)

ไฟล์ Excel ไม่ได้ขึ้น GitHub เมื่อแก้ Excel แล้ว:

```
npm run build              # อ่าน Excel แล้วเขียน data/gates.json และ data/mgates.json
npm run deploy:worker      # อัปโหลด Worker ใหม่ (ใช้ data/*.json)
git add data && git commit -m "Update gate ranges" && git push
```

`deploy:worker` ใช้ `CLOUDFLARE_API_TOKEN` จากไฟล์ `.env` (ไม่ขึ้น GitHub) Worker อยู่ที่ https://igate-telemetry.igate-telemetry.workers.dev
URL ของ Worker ตั้งไว้ที่ `API_ORIGIN` ใน `lib/sites.js` ซึ่ง GitHub Pages ใช้ดึงค่า
