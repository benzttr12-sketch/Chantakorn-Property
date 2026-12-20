# คู่มือเว็บไซต์ Chantakorn Property รุ่น Rust

โปรแกรม `chantakorn` ให้บริการ HTML, CSS, รูปภาพ และ API ที่พอร์ตเดียว หน้าเว็บใช้ฟอร์มและลิงก์มาตรฐาน ไม่ต้องใช้ Node.js เพื่อทำงานในโหมด Rust การเปิดโปรแกรมไม่มีขั้นตอนโอนฐานข้อมูลหรือเปลี่ยนปลายทางเว็บจริง

## ลองใช้โดยแยกจากข้อมูลจริง

เริ่มจากหน้าต่าง PowerShell ที่ไม่ได้ตั้งค่าบริการ Firebase, Firestore และ LINE รันจากรากของ repository ที่มีโฟลเดอร์ `public` และ `src` ครบ โปรแกรมอ่าน environment ของ process โดยตรง ไม่อ่าน `.env.local` ของ Next.js

```powershell
$env:CATALOG = 'local'
$env:DATABASE_PATH = 'chantakorn.sqlite3'
$env:ADMIN_EMAIL = Read-Host 'อีเมลผู้ดูแลสำหรับทดสอบ'
$env:ADMIN_PASSWORD = Read-Host 'รหัสผ่านผู้ดูแลอย่างน้อย 10 ตัวอักษร' -MaskInput
try {
  cargo run --locked -- init-admin
} finally {
  Remove-Item Env:ADMIN_PASSWORD, Env:ADMIN_EMAIL -ErrorAction SilentlyContinue
}
cargo run --locked
```

ตัวอย่างใช้ PowerShell 7 การสร้างผู้ดูแลทำได้ครั้งแรกเมื่อยังไม่มี ADMIN และไม่ได้ใช้ Firebase เท่านั้น เปิด [หน้าเข้าสู่ระบบ](http://127.0.0.1:3000/login) แล้วเข้า [เพิ่มประกาศ](http://127.0.0.1:3000/admin/properties/new) ทดสอบเพิ่มรูป เลือกเผยแพร่ และเปิดรายละเอียดจากหน้ารวมทรัพย์ ใช้ข้อมูลสมมติสำหรับการทดสอบ

- หน้าแรกและการค้นหาอยู่ที่ `/`, `/properties`, `/buy` และ `/rent` ลิงก์เก่าแบบ `/properties/detail/?slug=...` ใช้ได้ด้วย
- หน้าฝากขายและติดต่อเปิดที่ `/sell` และ `/contact` ผู้ดูแลเปิดกล่องผู้สนใจที่ `/admin/inquiries`
- เครื่องมือคำนวณอยู่ที่ `/valuation` และ `/land-valuation` ตัวอย่างระวาง 5021 / 4 / 4266 เลขที่ดิน 78 ใช้ตรวจการอ่านไฟล์ต้นทางใน repository
- `/health` ตรวจว่าโปรแกรมรับคำขอได้ ส่วน `/api/line/webhook` แบบ GET แสดงว่ามีการตั้งค่าแล้วหรือยัง การทดสอบส่งข้อความแยกจากการตรวจสถานะนี้

## รันด้วย Docker

```sh
docker build -t chantakorn-rust .
docker run --rm -p 127.0.0.1:3000:3000 -e CATALOG=local -v chantakorn-data:/data chantakorn-rust
```

เปิด [http://localhost:3000](http://localhost:3000) ให้ตรงกับ `SITE_ORIGIN` ใน Dockerfile หากต้องสร้างผู้ดูแลผ่าน Docker ให้ส่ง `ADMIN_EMAIL` และ `ADMIN_PASSWORD` ผ่าน environment ของโปรเซส ใช้ volume เดียวกันและลงท้ายคำสั่งด้วย `chantakorn-rust init-admin` ก่อนเปิดเว็บตามปกติ

## เลือกแหล่งข้อมูล

| ตัวแปร | ผลต่อการทำงาน |
| --- | --- |
| `BIND`, `SITE_ORIGIN` | ค่าเริ่มต้นบนเครื่องคือ `127.0.0.1:3000` และ `http://127.0.0.1:3000` เมื่ออยู่หลัง reverse proxy ให้ระบุ HTTPS origin ของเว็บโดยไม่มี / ต่อท้าย โปรแกรมตรวจ Origin ของฟอร์ม |
| `DATABASE_PATH` | เก็บข้อมูล SQLite ในไฟล์ที่กำหนด ต้องมีพื้นที่เขียนถาวรและจำกัดสิทธิ์อ่าน ไฟล์อาจมีข้อมูลผู้สนใจและภาพส่วนตัว |
| `CATALOG` | `local` ใช้ SQLite สำหรับทรัพย์และรูป `cloudflare` อ่านผ่าน Worker ที่ใช้อยู่กับ D1/R2 สองโหมดแยกข้อมูลกัน |
| `NEXT_PUBLIC_CLOUDFLARE_API_ORIGIN` | ปลายทาง Worker แบบ HTTPS หากเว้นว่างโดยไม่ตั้งตัวแปรจะใช้ปลายทางสาธารณะเดิม ควรระบุ Worker สำหรับทดสอบก่อนเปิดเขียน |
| `ALLOW_WORKER_WRITES` | ค่าเริ่มต้นปิด ตั้งเป็น `1` จึงจะให้ผู้ดูแลที่ผ่าน Firebase และ D1 ส่งคำขอแก้ทรัพย์ได้ โดยยังอยู่ใต้ข้อกำหนด Origin และสิทธิ์ของ Worker |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `FIRESTORE_DATABASE_ID` | เมื่อกำหนด API key จะใช้ Firebase Auth และโปรไฟล์ Firestore โดยโปรเจกต์เดิมเลือกฐานข้อมูลชื่อเดิม หากใช้โปรเจกต์ใหม่ให้ระบุชื่อฐานข้อมูลที่ต้องการ สิทธิ์พนักงานอิงอีเมลที่ยืนยันแล้วและบทบาทในโปรไฟล์ |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | เปิดปุ่มเข้าสู่ระบบ Google เมื่อใช้ Firebase ตั้ง callback เป็น `SITE_ORIGIN/login/google/callback` ใน Google OAuth client และเปิดผู้ให้บริการ Google ใน Firebase เก็บ client secret บนเซิร์ฟเวอร์ |
| `FIRESTORE_TOKEN_FILE` | พาธไปยังไฟล์นอก repository ที่มี OAuth access token ฝั่งเซิร์ฟเวอร์ซึ่งระบบโฮสต์ต่ออายุให้ ต้องใช้ร่วมกับ Firebase จึงจะอ่านและเขียนคำขอ รูปฝากขาย และผลงานผ่าน Firestore ได้ ถ้าไม่ตั้งจะใช้ SQLite สำหรับส่วนเหล่านี้ ไม่รองรับการนำไฟล์ service account JSON มาวางแทน token |
| `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_CHANNEL_SECRET`, `LINE_TARGET_USER_ID` | บัญชี LINE OA เดิม การตอบ webhook และการแจ้งทีมงาน การแจ้งจะเกิดหลังบันทึกสำเร็จเท่านั้น หากไม่ได้ตั้ง LINE ระบบยังเก็บคำขอได้ |
| `ALLOW_LINE_BROADCAST`, `ALLOW_LINE_RECOVERY` | ปิดไว้โดยปริยาย ใช้ค่า `1` เพื่อเปิดเฉพาะงานที่ได้รับอนุมัติ การกู้เมนูต้องใช้บันทึกการดำเนินงานครั้งเดียวใน Firestore เดิมและตรวจบัญชี รูป และเมนูก่อนแก้ไข |

## ขอบเขตการย้ายและการตรวจรับ

- เส้นทางเว็บหลักและ API ของแอปให้บริการด้วย Rust ส่วน Cloudflare Worker ใน `services/cloudflare-api` ยังใช้ TypeScript แยกต่างหาก โหมด SQLite ทำงานด้วยโปรแกรม Rust เพียงตัวเดียว
- ใช้การแสดงแผนที่ผ่านลิงก์พิกัด หน้าสร้างประกาศและหน้าจัดการเป็นฟอร์มฝั่งเซิร์ฟเวอร์ หน้าการตลาดเตรียมข้อความสำหรับคัดลอก ส่วนรายงานตลาดสรุปราคาเสนอขายจากประกาศที่ค้นได้สูงสุด 30 รายการ ภาพเคลื่อนไหว แผนที่โต้ตอบ และเครื่องมือเฉพาะบางส่วนของเว็บเดิมยังต่างกัน
- รายการโปรดและการเปรียบเทียบอยู่ในคุกกี้ของเบราว์เซอร์ รีวิว ข้อมูลติดต่อเพิ่มเติม และขั้นตอนงานอยู่ใน SQLite การต่อ Firebase อย่างเดียวไม่ได้ย้ายข้อมูลส่วนนี้ การเปลี่ยนแหล่งข้อมูลจะไม่คัดลอกหรือรวมรายการเดิม
- ใช้หนึ่ง instance พร้อม volume ถาวร เซสชัน 55 นาทีและตัวนับความถี่อยู่ในหน่วยความจำ การรีสตาร์ตจะทำให้ต้องเข้าสู่ระบบใหม่ คำขอที่ส่งผ่าน reverse proxy เดียวกันจะใช้โควตา IP ร่วมกัน ต้องออกแบบการระบุ IP ของ proxy ที่เชื่อถือได้ก่อนเปิดสาธารณะ
- ใช้ `cargo fmt --all -- --check`, `cargo test --locked --all-targets` และ `cargo build --locked --release` เพื่อตรวจโค้ด ทดสอบด้วยบัญชีและข้อมูล staging ก่อนเปลี่ยนปลายทาง รวมถึงการยืนยันอีเมล Google การเปลี่ยนสิทธิ์ คำขอพร้อมรูป การแก้ไขและเผยแพร่ทรัพย์ และการส่ง LINE ไปบัญชีทดสอบ
- เว็บจริงยังใช้การตั้งค่าเดิมบน Vercel การ deploy Rust ต้องมีโฮสต์ที่รันโปรเซสหรือคอนเทนเนอร์ได้และกำหนด HTTPS origin ให้ตรง สำรองข้อมูลและตรวจเทียบจำนวนรายการก่อนเปลี่ยนเส้นทาง เก็บเว็บเดิมไว้เพื่อย้อนกลับหากพบความต่างของข้อมูล
