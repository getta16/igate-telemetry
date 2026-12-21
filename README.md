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
