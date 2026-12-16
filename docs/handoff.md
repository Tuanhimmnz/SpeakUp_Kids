# Tài Liệu Bàn Giao Kỹ Thuật & Vận Hành — SpeakUp Kids (`v3.3.0`)

Tài liệu này cung cấp hướng dẫn bàn giao ngắn gọn, chính xác để giảng viên phản biện, hội đồng chấm đồ án hoặc kỹ sư tiếp nhận có thể dựng lại toàn bộ hệ thống **SpeakUp Kids `v3.3.0`** từ bản sao kho mã sạch, chạy kiểm chứng 10 cổng tự động và vận hành kịch bản trình diễn bảo vệ.

- **Tên đề tài đăng ký**: *"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"*
- **Sinh viên thực hiện**: **Dương Trọng Tuấn** (`1771020715`, Lớp `CNTT 17-08`, Khoa CNTT — Trường Đại học Đại Nam) · **GVHD**: **ThS. Lê Tuấn Anh**
- **Kho mã nguồn chính thức**: `https://github.com/Tuanhimmnz/SpeakUp_Kids.git` (nhánh `speakup-main`)
- **Máy chủ sản xuất HTTPS**: https://speakup.160-250-133-168.sslip.io ([vps-runbook.md](ops/vps-runbook.md))

---

## 1. Kiến Trúc Cổng Dịch Vụ & Quy Trình Dựng Máy Một Lệnh

### 1.1. Khởi động trọn bộ hệ thống cục bộ bằng một lệnh duy nhất

Trên máy trạm Windows (có sẵn Node.js `>= 22`, Python `3.11+` và Java `>= 17` cho S3Proxy), mở PowerShell tại thư mục gốc dự án sau khi `npm ci` và chạy:

```powershell
npx tsx scripts/local-stack.ts
```

Kịch bản `scripts/local-stack.ts` tự động thực thi tuần tự 9 bước:
1. Sinh tệp `.env` từ `.env.example` với hai khóa mật mã ngẫu nhiên độc lập (`JWT_SECRET` và `OTP_HMAC_SECRET`, `96` ký tự hex/khóa).
2. Kiểm tra môi trường ảo Python (`.venv`) và đối chiếu mã băm `SHA-256` của 4 tệp trọng số `wav2vec2-vi-north-pron-v2` theo [registry.json](../models/registry.json) (`scripts/bootstrap-models.ts`).
3. Khởi chạy hạ tầng lưu trữ cục bộ: PostgreSQL 17 (`:55432`), Redis 7 (`:56379`) và S3Proxy (`:4569`).
4. Sinh Prisma Client (`27` mô hình + `1` kiểu liệt kê `JobStatus`) và áp dụng toàn bộ migrations lên PostgreSQL.
5. Đồng bộ kho học liệu âm thanh (`npm run audio:sync`) trước khi gieo dữ liệu giáo trình 5 Bậc (`npm run db:seed` — **`2.606` bài `APPROVED`**).
6. Gieo 3 tài khoản mẫu `@speakup.local` có tính lũy đẳng (`scripts/seed-demo-accounts.ts`), ghi thông tin đăng nhập ngẫu nhiên theo máy vào `.local/demo-accounts.md` (không lưu mật khẩu tĩnh trong Git).
7. Biên dịch bản sản xuất ứng dụng Web Next.js `16.5.1` dưới cơ chế khóa tệp `.local/build.lock`.
8. Khởi chạy hộp thư OTP nội bộ Mailpit (SMTP `:1025`, giao diện Web `http://127.0.0.1:8025`), dịch vụ chấm âm vị ONNX (`http://127.0.0.1:8001`), Backend API (`http://127.0.0.1:4000`), BullMQ Worker và ứng dụng Web (`http://localhost:3100`).
9. Kiểm tra sẵn sàng `HTTP 200` trên toàn bộ các đầu mối dịch vụ.

*(Nếu triển khai bằng Docker trên Linux/macOS, sử dụng `docker compose -f infra/compose.yml up -d --build` bao phủ đủ 9 dịch vụ tương đương).*

### 1.2. Bản đồ cổng dịch vụ & 3 tài khoản mẫu cục bộ

| Dịch vụ / Tài khoản | Địa chỉ / Định danh | Vai trò & Ghi chú vận hành |
|---|---|---|
| **Ứng dụng Web (`13` tuyến)** | `http://localhost:3100` | `/`, `/about`, `/hoc`, `/library`, `/mua-chu`, `/non-la-jump`, `/phu-huynh`, `/quan-tri/thu-mau`, `/voice-lab`, `/workspace`, `/workspace/admin`, `/workspace/guardian`, `/workspace/specialist` |
| **Backend API NestJS** | `http://127.0.0.1:4000/v1` | `OpenAPI 3.0.3` (`87` đường dẫn / `98` thao tác); kiểm tra sức khỏe tại `/v1/health` và `/voice-lab/ready` |
| **Dịch vụ Tiếng nói Python** | `http://127.0.0.1:8001` | `wav2vec2-vi-north-pron-v2` (`int8` ONNX) + 14 cấu hình `PhoWhisper`; kiểm tra tại `/ready` |
| **Hộp thư OTP Mailpit** | `http://127.0.0.1:8025` | Hứng toàn bộ thư chứa mã xác thực OTP 6 chữ số ở môi trường cục bộ |
| **Tài khoản Phụ huynh mẫu** | `phuhuynh@speakup.local` | Sở hữu hồ sơ `Bé Minh An` (`4–6` tuổi, Bậc 3, đã cấp đồng thuận, có sẵn chuỗi 5 ngày, 7 ngày `DailyProgress` & 8 thẻ Leitner) |
| **Tài khoản Chuyên viên mẫu** | `chuyengia@speakup.local` | Đã được phân công hiệu lực (`ACTIVE`) hỗ trợ hồ sơ `Bé Minh An` trên `/workspace/specialist` |
| **Tài khoản Quản trị viên mẫu** | `quantri@speakup.local` | Bảo vệ bắt buộc bằng xác thực 2 lớp Email OTP (đọc mã trên Mailpit `:8025`); mật khẩu xem tại `.local/demo-accounts.md` |

---

## 2. Danh Mục 10 Cổng Kiểm Định Bắt Buộc Trước Khi Phát Hành / Bảo Vệ

Chạy lần lượt trên Windows PowerShell 5.1 từ thư mục gốc dự án:

```powershell
npm run typecheck
npm run typecheck:mobile
npm test
npm run test:mobile
.\.venv\Scripts\python.exe -m unittest discover -s services/speech -p "test_*.py"
npm run check:vnlaw
npx tsx scripts/audit-content.ts --strict
npm run validate:docs
npx tsx scripts/defense-preflight.ts --offline --no-write
node scripts/prepush-check.mjs --all
```

Các cổng kiểm chứng mở rộng:
- **Kiểm thử kịch bản xuất hồ sơ, ngữ liệu chuẩn & thống kê Python**: `.\.venv\Scripts\python.exe -m unittest discover -s scripts -p "test_*.py"` (`50` bài đạt, `1` bài bỏ qua có chủ đích do môi trường chạy không nạp `torch`).
- **Đóng gói bundle di động Hermes (`ios` & `android`)**: `npx --prefix apps/mobile expo export --output-dir ../../.local/mobile-export --clear`.
- **Kiểm thử trình duyệt đầu-cuối Playwright (`e2e/run-e2e.ts`)**: `npm run test:e2e` đạt **`85/85` mặt cắt** (`13/13` tuyến × 3 khung hình, **`30` lượt phóng chữ `200%`**, **`19/19` `Tab`**, **`7/7` luồng kiểm thử đầu-cuối** gồm cả Playwright WebKit Retina iPhone `390×844 @ 3x`, `0` lỗi), xác nhận dựng máy một lệnh từ bản sao chép sạch (`G4`: `2.606` bài & `3` tài khoản `@speakup.local`) và **`2/2` vòng bắt lỗi ca biên liên tiếp `P0=0, P1=0`**.

---

## 3. Bản Đồ Hồ Sơ Thuyết Minh, Gói Bảo Vệ & Các Tệp Bất Biến

### 3.1. Tài liệu thuyết minh và bảo vệ cần nắm vững
- **Báo cáo tiến độ & 6 Chương thuyết minh**: [00-TIEN-DO-THUC-HIEN-DU-AN.md](thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md), [Chương 1](thesis-report/CHUONG-1-TONG-QUAN-DE-TAI.md), [Chương 2](thesis-report/CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md), [Chương 3](thesis-report/CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md), [Chương 4](thesis-report/CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md), [Chương 5](thesis-report/CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md), [Chương 6](thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md).
- **Tạo tác đóng quyển & trình chiếu**: `docs/thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx` và `docs/thesis-report/Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`.
- **Bộ sổ tay bảo vệ Hội đồng & kiểm tra tiến độ**: [Tổng quan gói bảo vệ](defense/README.md), [Hồ sơ kiểm tra tiến độ 50–60% kỳ 11–15/01/2027](defense/progress-check-2027-01.md), [Đề cương 7 slide kiểm tra tiến độ](defense/progress-slides-outline.md), [Tóm tắt 1 trang họp GVHD](defense/advisor-meeting-brief.md), [Kịch bản trình diễn trực tiếp 5 chặng](defense/demo-runbook.md), [Đề cương 15 trang chiếu](defense/slides-outline.md), [21 câu hỏi & đáp án phản biện](defense/defense-qa.md), [Ma trận giới hạn trung thực](defense/limitations-matrix.md), [Hướng dẫn cấu trúc 6 chương & bảng số liệu chuẩn](defense/thesis-report-chapters-guide.md).
- **Nghiên cứu liên quan, Ngữ liệu chuẩn & Thực nghiệm độ bền**: [Tổng quan 13 công trình liên quan & đối sánh hệ thống](research/related-work.md), [Hồ sơ 5 kho ngữ liệu giọng chuẩn tiếng Việt nguồn mở](research/standard-speech-corpora.md), [Hồ sơ xin cấp quyền ngữ liệu VLSP 2023 VMD & trường mầm non](research/data-request-letters.md), [Thực nghiệm độ bền mô phỏng cao độ/formant trên val_eval](ai/experiments/child-robustness-v31.md), [Bộ 360 mẫu giọng chuẩn 10 nhóm âm Bắc Bộ](ai/experiments/external-standard-corpus-v32.md).
- **Kiến trúc, hợp đồng & vận hành**: [Thiết kế hệ thống](architecture/system-design.md), [Sao lưu & sổ cái xóa](architecture/backup-retention.md), [Hợp đồng tích hợp](contracts/integration.md), [Ma trận truy vết](quality/traceability.md), [Trạng thái dự án](project-status.md), [Kế hoạch hoàn thiện](plan/completion-plan.md), [Sổ tay VPS HTTPS](ops/vps-runbook.md).

### 3.2. Các tệp khóa bất biến tuyệt đối không chỉnh sửa tay
- `docs/source/**` (đề cương gốc và mã băm đối chứng trong `source-manifest.json`).
- `models/registry.json`, `docs/ai/eval-final.md`, `calibration.json` (`SHA-256 = 30e483c2...`), `*.onnx` và `services/speech/engine.py` (14 cấu hình `PhoWhisper` ghim `SHA-256`).
- `docs/contracts/generated/openapi.json` (`87` đường dẫn / `98` thao tác `OpenAPI 3.0.3`).

---

## 4. Quy Tắc Vận Hành An Toàn Trên Máy Chủ Sản Xuất VPS

Khi cập nhật lên máy chủ `160.250.133.168` (`/opt/speakup`, tên miền `https://speakup.160-250-133-168.sslip.io`), tuân thủ nghiêm ngặt [vps-runbook.md](ops/vps-runbook.md):
1. Đóng gói mã nguồn sạch bằng `git archive` + `scp`, tuyệt đối không sửa tệp `/opt/speakup/.env`, không chạy `docker compose down -v` hay `docker system prune`, và không tác động tới các dịch vụ độc lập khác đang chạy cùng máy chủ.
2. Chỉ cập nhật cụm container của dự án bằng lệnh chuẩn:
   ```bash
   docker compose -p speakup --env-file /opt/speakup/.env -f infra/vps/docker-compose.prod.yml -f infra/vps/docker-compose.https-only.yml -f infra/vps/docker-compose.resources.yml up -d --build speech api worker web caddy
   ```
3. Mọi tài khoản tạo thêm để kiểm thử trực tuyến trên VPS phải là tài khoản tạm và được xóa sạch ngay sau khi hoàn tất phiên kiểm chứng; luôn giữ nguyên tài khoản quản trị sản xuất hiện hữu.
