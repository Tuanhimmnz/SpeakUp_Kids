# SpeakUp Kids — Nền tảng Luyện nói Tương tác và Theo dõi Tiến bộ cho Trẻ gặp Khó khăn trong Phát triển Ngôn ngữ

**SpeakUp Kids** là nền tảng giáo dục hỗ trợ trẻ em lứa tuổi mầm non lớn – tiểu học (`4–8` tuổi) và trẻ em vùng đa ngữ luyện phát âm tiếng Việt theo chuẩn chính âm Bắc Bộ thông qua lộ trình chặng học hằng ngày, phản hồi trực quan từng thành phần âm tiết và các trò chơi tương tác giọng nói thời gian thực.

> **Định vị học thuật & phi lâm sàng**: SpeakUp Kids là **công cụ hỗ trợ giáo dục tại gia đình và nhà trường**, **không phải thiết bị chẩn đoán y khoa**, **không thay thế can thiệp âm ngữ trị liệu lâm sàng** và **không hiển thị tỷ lệ phần trăm (`%`), điểm số thô hay bản chép lời thô** trên giao diện trẻ em.

---

## 1. Kiến trúc Hệ thống 3 Tầng

Hệ thống được thiết kế theo kiến trúc 3 tầng tách biệt, xử lý dữ liệu giọng nói trẻ em cục bộ (`zeroThirdPartyCloudTransfer = true`, không lưu thông tin định danh của trẻ trong `localStorage`/`sessionStorage`):

1. **Tầng Giao diện Web (`apps/web` — Next.js 16 & React 19, cổng chuẩn `3100`) & Ứng dụng Di động (`apps/mobile` — Expo React Native)**:
   - **Lộ trình học hằng ngày (`/hoc`)**: Bản đồ chặng học trực quan theo Giáo trình 5 Bậc, vòng tròn mục tiêu phút học mỗi ngày, chuỗi ngày học liên tiếp, phản hồi phát âm tách 3 thành phần màu rõ ràng (**Âm đầu · Vần & Âm cuối · Thanh điệu**). Với chế độ *Tăng cường Tiếng Việt vùng đa ngữ*, hệ thống ưu tiên lượt nghe chọn trước lượt tập nói, kèm biểu đồ đường nét 6 thanh điệu Bắc Bộ và hướng dẫn khẩu hình trực quan cho âm cuối (`-p/-t/-c`, `-m/-n/-ng`).
   - **Trò chơi tương tác giọng nói (`/mua-chu`, `/non-la-jump`)**: Khung vẽ HTML5 Canvas 2D hỗ trợ tốc độ phát chậm giữ nguyên cao độ, đóng băng khung hình khi tạm dừng, chấm phát âm độ trễ thấp và gợi ý chỉnh khẩu hình ngay khi trẻ đọc nhầm cặp tối thiểu (`l/n`, `s/x`, `tr/ch`, âm cuối, thanh điệu).
   - **Bảng theo dõi Phụ huynh (`/phu-huynh`)**: Quản lý hồ sơ trẻ, biểu đồ thời lượng luyện tập 7 ngày, lưới 4 mức thành thạo tiếng Việt (*Chưa luyện · Đang luyện · Cần ôn · Đã vững* theo hộp ôn tập ngắt quãng Leitner, không dùng ký hiệu `%`), thẻ kế hoạch buổi tối theo phương ngữ gia đình và phiếu theo dõi tuần khổ A4.
   - **Không gian Chuyên gia & Quản trị (`/workspace`, `/quan-tri/thu-mau`)**: Phân công chuyên viên đánh giá độc lập từng lượt thu, kiểm duyệt học liệu theo lô mẫu và phòng thu mẫu phát âm `16 kHz` mono PCM WAV có kiểm tra đồng thuận người đọc cùng xuất gói phân tập `60/20/20` bất giao người đọc.
   - **Các phân hệ bổ trợ**: Thư viện học liệu có kiểm duyệt (`/library`), Phòng thử giọng người lớn (`/voice-lab`) và Giới thiệu cơ sở học thuật – pháp lý (`/about`).

2. **Tầng Dịch vụ Nghiệp vụ & Lưu trữ (`apps/api` & `packages/contracts` — NestJS 11, Prisma 6, PostgreSQL 17, Redis 7, S3Proxy, cổng `4000`)**:
   - Hợp đồng dữ liệu dùng chung kiểm kiểu chặt bằng Zod và đặc tả OpenAPI 3.0.3 (`98` thao tác tại [docs/contracts/generated/openapi.json](docs/contracts/generated/openapi.json)).
   - Xác thực đăng ký và bảo mật 2 lớp bằng mã OTP 6 chữ số qua SMTP, khôi phục phiên qua cookie `HttpOnly`, quản lý vòng đời đồng thuận phụ huynh, xác nhận của trẻ, hàng rào xóa dữ liệu `dataEpoch` và nhật ký kiểm toán bất biến.

3. **Tầng Dịch vụ Chấm Phát âm Âm vị & Thanh điệu Bắc Bộ (`services/speech` — Python FastAPI & ONNX Runtime `int8`, cổng `8001`)**:
   - Vận hành bộ chấm chính **`wav2vec2-vi-north-pron-v2`** ([models/registry.json](models/registry.json)): kết hợp bộ phân tích âm vị Bắc Bộ 48 đơn vị ([services/speech/pron/g2p_north.py](services/speech/pron/g2p_north.py)), mạng `Wav2Vec2` CTC 48 âm vị và đầu phân loại 6 thanh điệu Bắc Bộ ([services/speech/train/tone_head.py](services/speech/train/tone_head.py)) tích hợp 5 đặc trưng đường nét `F0` chuẩn hóa theo người nói (`[mean, slope, curvature, min_pos, glottal_drop]`).
   - Suy luận thuần CPU qua `onnxruntime` lượng tử hóa động `int8` (không cần cài `torch` lúc vận hành), kèm nhánh chép lời dự phòng bằng `PhoWhisper` ghim mã băm SHA-256 ([docs/ai/eval-final.md](docs/ai/eval-final.md)).

---

## 2. Yêu cầu Môi trường

Trước khi cài đặt trên máy Windows hoặc Linux mới, cần chuẩn bị:

- **Node.js `>= 22.0`** (kèm `npm >= 10`)
- **Python `3.11+`** (hỗ trợ mô-đun `venv` để tạo môi trường ảo `.venv` cô lập tại thư mục gốc)
- **Java `17+` (JDK hoặc JRE 17 trở lên)** cho dịch vụ lưu trữ đối tượng `S3Proxy` khi chạy chế độ di động trên Windows *(hoặc Docker Engine + Docker Compose nếu dựng qua [infra/compose.yml](infra/compose.yml))*
- **Google Chrome / Chromium** (phục vụ thu âm WebAudio `16 kHz` và kiểm thử trình duyệt Playwright)

---

## 3. Dựng Toàn bộ Hệ thống Cục bộ từ Bản Sao Mới

### 3.1. Khởi chạy toàn bộ hệ thống bằng một lệnh (Khuyến nghị)

#### Cách A — Trình điều phối cục bộ tự động trên Windows (không cần Docker)

```powershell
git clone https://github.com/Tuanhimmnz/SpeakUp_Kids.git
cd SpeakUp_Kids
npm ci
npx tsx scripts/local-stack.ts
```

Lệnh đơn `npx tsx scripts/local-stack.ts` ([scripts/local-stack.ts](scripts/local-stack.ts)) thực thi tuần tự trọn gói 9 bước:
1. Sinh tệp `.env` cục bộ với khóa mật mã ngẫu nhiên tách biệt cho `JWT_SECRET` và `OTP_HMAC_SECRET` ([scripts/setup-local.ts](scripts/setup-local.ts)).
2. Tự tạo môi trường ảo Python `.venv` (nếu chưa có), cài đặt thư viện `services/speech/requirements.txt` và đối chiếu mã băm SHA-256 trọng số mô hình theo [models/registry.json](models/registry.json) ([scripts/bootstrap-models.ts](scripts/bootstrap-models.ts)).
3. Khởi động cụm lưu trữ cô lập trên giao diện loopback (`PostgreSQL 17` tại `127.0.0.1:55432`, `Redis 7` tại `127.0.0.1:56379`, `S3Proxy` tại `127.0.0.1:4569`) và đợi sẵn sàng kết nối TCP ([scripts/portable-infra.ts](scripts/portable-infra.ts)).
4. Sinh trình kết nối Prisma và áp dụng toàn bộ 14 bản di trú lược đồ (`prisma migrate deploy`).
5. Đồng bộ và kiểm chứng mã băm SHA-256 của `159` tệp âm thanh mẫu tiếng Việt `CC0-1.0` cùng `3.064` tệp âm thanh Giáo trình 5 Bậc **trước khi** nạp danh mục bài tập.
6. Nạp đủ **`2.606` bài tập tiếng Việt đã duyệt** (`188` bài nền tảng `CC0` + `2.418` bài Giáo trình 5 Bậc) vào PostgreSQL (`apps/api/src/seed.ts` & `scripts/seed-v30-5stage-curriculum.ts`).
7. Khởi tạo bộ 3 tài khoản minh họa cục bộ (`@speakup.local`) kèm hồ sơ bé và lịch sử luyện tập mẫu ([scripts/seed-demo-accounts.ts](scripts/seed-demo-accounts.ts)).
8. Dựng bản sản xuất giao diện Web Next.js (`next build`).
9. Bật hộp thư OTP cục bộ (`:1025` / `:8025`), dịch vụ giọng nói ONNX (`:8001`), cổng API (`:4000`), tiến trình hàng đợi nền (`worker`), giao diện Web sản xuất (`http://localhost:3100`) và xác nhận toàn bộ điểm kiểm tra sức khỏe trả `HTTP 200`.

*(Mẹo chạy trên bộ cổng tách biệt để không đụng phiên đang mở: truyền `--port-offset 10000`, ví dụ `npx tsx scripts/local-stack.ts --port-offset 10000`).*

#### Cách B — Dựng trọn gói bằng Docker Compose (Linux / macOS / WSL2)

```bash
git clone https://github.com/Tuanhimmnz/SpeakUp_Kids.git
cd SpeakUp_Kids
npm ci
npm run setup:local
npx tsx scripts/bootstrap-models.ts --skip-asr
docker compose --env-file .env -f infra/compose.yml up -d --build
```

Tệp [infra/compose.yml](infra/compose.yml) đóng gói đủ các dịch vụ `postgres`, `redis`, `storage`, `mailpit`, `speech`, `migrate` (tự động đồng bộ âm thanh, chạy migration, nạp bài tập và tài khoản minh họa), `api`, `worker` và `web` (`http://localhost:3100`).

---

### 3.2. Tài khoản Minh họa Cục bộ Được Khởi tạo Sẵn

Sau khi dựng máy, kịch bản [scripts/seed-demo-accounts.ts](scripts/seed-demo-accounts.ts) sinh mật khẩu ngẫu nhiên riêng cho từng máy và ghi chi tiết vào tệp cục bộ `.local/demo-accounts.md` (không đưa vào Git):

| Vai trò | Họ tên hiển thị | Email đăng nhập | Cơ chế xác thực | Dữ liệu gắn sẵn |
|---|---|---|---|---|
| **Phụ huynh (`PARENT`)** | Nguyễn Thu Hà | `phuhuynh@speakup.local` | Mật khẩu trực tiếp tại `/workspace` hoặc `/` | Hồ sơ `Bé Minh An` (`4–6` tuổi, đã cấp đồng thuận), 3 lượt tập hoàn tất, 1 phiên *Mưa chữ*, chuỗi 5 ngày, tiến độ 7 ngày và 8 mục rải đều 4 hộp Leitner |
| **Chuyên gia (`SPECIALIST`)** | ThS. Trần Minh Khoa | `chuyengia@speakup.local` | Mật khẩu trực tiếp tại `/workspace/specialist` | Đã được phân công theo dõi `Bé Minh An` và có nhận xét chuyên môn mẫu |
| **Quản trị (`ADMIN`)** | Quản trị viên Cục bộ | `quantri@speakup.local` | Mật khẩu + mã OTP 6 chữ số lấy tại `http://127.0.0.1:8025` | Toàn quyền duyệt học liệu tại `/workspace/admin` và thu mẫu `16 kHz` tại `/quan-tri/thu-mau` |

Nếu muốn tạo thêm tài khoản quản trị riêng ở chế độ nhập mật khẩu ẩn trên terminal:

```powershell
npm run admin:create -- --email quantri.rieng@don-vi.edu.vn --display-name "Quản trị viên Hệ thống"
```

---

### 3.3. Khởi chạy Từng Thành phần Độc lập khi Phát triển

Khi cần bật riêng từng tiến trình để gỡ lỗi (lưu ý chạy **`npm run audio:sync` trước `npm run db:seed`** để các bài học có tệp âm thanh được kích hoạt đầy đủ):

```powershell
# 1. Tạo cấu hình .env, môi trường Python .venv và kiểm tra trọng số mô hình
npm ci
npm run setup:local
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r services/speech/requirements.txt
npx tsx scripts/bootstrap-models.ts

# 2. Cửa sổ 1 — Hạ tầng lưu trữ (PostgreSQL :55432, Redis :56379, S3Proxy :4569)
npm run infra:portable

# 3. Khởi tạo lược đồ, đồng bộ âm thanh mẫu CC0 + Giáo trình 5 Bậc rồi nạp đủ 2.606 bài học & tài khoản minh họa
npm run db:generate
npm run db:deploy
npm run audio:sync
npm run audio:verify
npx tsx scripts/bootstrap-models.ts --skip-asr --sync-curriculum-audio
npm run db:seed
npx tsx --tsconfig apps/api/tsconfig.json scripts/seed-v30-5stage-curriculum.ts
npx tsx --tsconfig apps/api/tsconfig.json scripts/seed-demo-accounts.ts

# 4. Cửa sổ 2 — Hộp thư OTP cục bộ (SMTP 127.0.0.1:1025 / Web UI http://127.0.0.1:8025)
npx tsx scripts/dev-mailpit.ts

# 5. Cửa sổ 3 — Dịch vụ chấm phát âm Bắc Bộ ONNX (http://127.0.0.1:8001/ready)
.\.venv\Scripts\python.exe -m uvicorn app:app --app-dir services/speech --host 127.0.0.1 --port 8001

# 6. Cửa sổ 4 & 5 — Cổng dịch vụ API (127.0.0.1:4000) và tiến trình hàng đợi nền Worker
npm run start:api
npm run start:worker

# 7. Cửa sổ 6 — Dựng và chạy giao diện Web bản sản xuất trên cổng chuẩn 3100
$env:NEXT_PUBLIC_API_URL = "http://localhost:4000/v1"
npm run build:web
$env:PORT = "3100"
npm run start:web
```

> **Ghi chú về trọng số ONNX ngoại tuyến & dịch vụ phụ trợ**:
> - Bộ chấm âm vị Bắc Bộ đọc trọng số tại `.cache/models/wav2vec2-vi-north-pron-v2/` (`wav2vec2_phoneme_tone.int8.onnx`, `tone_classifier.onnx`, `vocab.json`, `calibration.json`) đối chiếu mã băm SHA-256 trong [models/registry.json](models/registry.json). Nếu cài trên máy ngoại tuyến, đặt biến `SPEAKUP_MODEL_MIRROR_DIR` trỏ tới thư mục chứa gói trọng số trước khi chạy `npx tsx scripts/bootstrap-models.ts`.
> - Biến `AI_FEATURES_ENABLED` trong `.env` mặc định đặt `false` cho môi trường cục bộ cơ bản; chỉ bật `true` khi khởi chạy thêm dịch vụ phụ trợ soạn thảo trên cổng `8002` (`services/ai`).

---

## 4. Các Cổng Kiểm định Tự động

Hệ thống được bảo vệ bởi 10 cổng kiểm định đọc-an-toàn (không ghi đè báo cáo thực nghiệm đóng băng) cùng bộ kiểm thử trình duyệt đầu-cuối:

```powershell
# 1. Kiểm tra kiểu tĩnh TypeScript trên contracts, api, scripts, e2e và web
npm run typecheck

# 2. Kiểm tra kiểu tĩnh ứng dụng di động Expo React Native
npm run typecheck:mobile

# 3. Kiểm thử đơn vị & tích hợp Node.js (contracts, api, web)
npm test

# 4. Kiểm thử đơn vị ứng dụng di động
npm run test:mobile

# 5. Kiểm thử đơn vị dịch vụ giọng nói Python (G2P 48 âm vị Bắc Bộ, F0, bộ chấm ONNX, điểm cuối HTTP)
.\.venv\Scripts\python.exe -m unittest discover -s services/speech -p "test_*.py"

# 6. Kiểm định tuân thủ quy định bảo vệ dữ liệu cá nhân & trẻ em Việt Nam
npm run check:vnlaw

# 7. Kiểm định nghiêm ngặt kho học liệu & quy tắc chính tả tiếng Việt
npx tsx scripts/audit-content.ts --strict

# 8. Kiểm tra tính toàn vẹn tài liệu, mã băm đề cương gốc, 98 thao tác OpenAPI và liên kết nội bộ
npm run validate:docs

# 9. Kiểm tra tiền bảo vệ ngoại tuyến (tư liệu âm thanh, minh họa, trọng số ONNX, hồ sơ)
npx tsx scripts/defense-preflight.ts --offline

# 10. Quét an toàn chống lộ khóa bí mật, tệp âm thanh hoặc dữ liệu cục bộ trước khi đẩy mã
node scripts/prepush-check.mjs --all

# 11. Kiểm thử đầu-cuối (E2E) trên trình duyệt Chromium thật kết nối hệ thống tại cổng 3100
$env:WEB_QA_URL = "http://localhost:3100"
npm run test:e2e
```

---

## 5. Tài liệu Tham khảo & Giới hạn Học thuật

- **Báo cáo đánh giá thực nghiệm mô hình**: [docs/ai/eval-final.md](docs/ai/eval-final.md)
- **Quy chuẩn thu âm 16 kHz & đồng thuận đạo đức**: [docs/data/recording-protocol.md](docs/data/recording-protocol.md)
- **Đề cương, kiến trúc & hợp đồng tích hợp**: [docs/proposal/SpeakUp_Kids_Proposal_v2.md](docs/proposal/SpeakUp_Kids_Proposal_v2.md), [docs/architecture/system-design.md](docs/architecture/system-design.md), [docs/contracts/integration.md](docs/contracts/integration.md), [GLOSSARY.md](GLOSSARY.md)
- **Giới hạn học thuật**: Bộ chấm `wav2vec2-vi-north-pron-v2` hiện được huấn luyện và kiểm định bất giao người đọc trên ngữ liệu giọng đọc công khai kết hợp kho chuẩn chính âm Bắc Bộ `16 kHz` và phép biến đổi chiều dài đường thanh đạo `Child-VTLN` (`childConsentFieldDataUsed = false`). Hệ thống chưa thu thập dữ liệu giọng trẻ em thực địa và chưa qua thử nghiệm lâm sàng với chuyên gia âm ngữ trị liệu.
