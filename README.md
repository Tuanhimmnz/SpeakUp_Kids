# SpeakUp Kids — Nền tảng Giáo dục Hỗ trợ Luyện Phát âm Tiếng Việt Chuẩn Bắc Bộ cho Trẻ em

**SpeakUp Kids** là nền tảng giáo dục hỗ trợ trẻ em lứa tuổi mầm non lớn – tiểu học (`4–8` tuổi) và trẻ em vùng dân tộc thiểu số học tiếng Việt luyện phát âm theo chuẩn chính âm Bắc Bộ thông qua lộ trình chặng học hằng ngày, phản hồi trực quan từng thành phần âm tiết và trò chơi phản xạ giọng nói thời gian thực.

> **Định vị học thuật & phi lâm sàng**: SpeakUp Kids là **công cụ hỗ trợ giáo dục tại nhà và trường học**, **không phải thiết bị chẩn đoán y khoa**, **không điều trị âm ngữ trị liệu lâm sàng** và **không hiển thị tỷ lệ phần trăm (`%`) phán xét trẻ** trên giao diện phụ huynh.

---

## 1. Kiến trúc Hệ thống 3 Tầng

Hệ thống được thiết kế theo kiến trúc 3 tầng tách biệt rõ ràng, bảo vệ dữ liệu giọng nói trẻ em cục bộ (`zeroThirdPartyCloudTransfer = true`, phiên đăng nhập chỉ giữ trong bộ nhớ RAM của trình duyệt):

1. **Tầng Giao diện Web (`apps/web` — Next.js 16 & React 19, cổng `3000`)**:
   - **Lộ trình học hằng ngày (`/hoc`)**: Bản đồ chặng học trực quan, vòng tròn mục tiêu phút học mỗi ngày, chuỗi ngày học liên tiếp (*Streak*), phản hồi phát âm tách 3 phần màu rõ ràng (**Âm đầu · Vần & Âm cuối · Thanh điệu**). Với hồ sơ *Trẻ dân tộc thiểu số* (`ETHNIC_MINORITY`), hệ thống tự động xếp các lượt **Nghe chọn (`LISTEN_SELECT`)** trước lượt tập nói, đồng thời hiển thị biểu đồ đường cao độ 6 thanh điệu Bắc Bộ và sơ đồ khẩu hình khép môi/lưỡi cho âm cuối (`-p/-t/-c`, `-m/-n/-ng`).
   - **Trò chơi phản xạ giọng nói 60fps *Mưa chữ* (`/mua-chu`)**: Mini-game HTML5 Canvas chuẩn HiDPI hỗ trợ chế độ `Chậm 0,8×`, đóng băng khung hình tuyệt đối khi `Tạm dừng`, chấm phát âm nhanh dưới `1,5` giây, gợi ý sửa khẩu hình ngay khi trẻ đọc nhầm cặp tối thiểu (`l/n`, `s/x`, `tr/ch`, âm cuối, thanh điệu) mà **không trừ điểm XP**.
   - **Bảng theo dõi Phụ huynh (`/phu-huynh`)**: Quản lý hồ sơ trẻ, biểu đồ thời lượng luyện tập 7 ngày, lưới 4 mức thành thạo tiếng Việt (*Chưa luyện · Đang luyện · Cần ôn · Đã vững* theo hộp ôn tập ngắt quãng Leitner, hoàn toàn không dùng ký hiệu `%`), và thẻ tách riêng **Tiến độ Thanh điệu** cùng **Tiến độ Âm cuối**.
   - **Phòng thu mẫu Quản trị (`/quan-tri/thu-mau`)**: Giao diện thu âm trực tiếp hoặc tải lên tệp `16 kHz` mono PCM WAV theo danh mục 100 cặp tối thiểu Bắc Bộ, kiểm tra đồng thuận đạo đức người đọc và xuất gói phân tập `60/20/20` tách biệt người đọc.
   - **Các phân hệ bổ trợ**: Kho học liệu có kiểm duyệt (`/library`), Phòng thử giọng (`/voice-lab`) và Không gian làm việc người lớn & chuyên viên (`/workspace`).

2. **Tầng API Nghiệp vụ & Lưu trữ (`apps/api` & `packages/contracts` — NestJS 11, Prisma 6, PostgreSQL 17, Redis 7, S3Proxy, cổng `4000`)**:
   - Hợp đồng dữ liệu dùng chung kiểm kiểu chặt bằng Zod và xuất OpenAPI tự động ([docs/contracts/generated/openapi.json](docs/contracts/generated/openapi.json)).
   - Xác thực đăng ký và bảo mật 2 lớp (`2FA`) bằng mã OTP 6 chữ số qua SMTP, quản lý vòng đời đồng thuận phụ huynh (`Parental Consent`), sự đồng ý của trẻ (`Child Assent`), hàng rào xóa dữ liệu `dataEpoch` và nhật ký kiểm toán bất biến.

3. **Tầng Dịch vụ Chấm Phát âm Âm vị & Thanh điệu Bắc Bộ (`services/speech` — Python FastAPI & ONNX Runtime `int8`, cổng `8001`)**:
   - Vận hành mô hình chính **`wav2vec2-vi-north-pron-v2`** ([models/registry.json](models/registry.json)): kết hợp bộ phân tích âm vị Bắc Bộ 48 token ([services/speech/pron/g2p_north.py](services/speech/pron/g2p_north.py)), mạng `Wav2Vec2` CTC 48 âm vị và đầu phân loại 6 thanh điệu Bắc Bộ ([services/speech/train/tone_head.py](services/speech/train/tone_head.py)) tích hợp 5 đặc trưng đường nét `F0` chuẩn hóa theo người nói (`[mean, slope, curvature, min_pos, glottal_drop]`).
   - Suy luận thuần CPU qua `onnxruntime` lượng tử hóa động `int8` (không cần cài `torch` ở môi trường chạy dịch vụ), đạt độ trễ trung vị **`P50 = 35,86–80,99 ms`** (`< 150 ms`) trên `/pronunciation/quick` và **`F1 = 1,0000`** trên nhóm cặp tối thiểu trọng tâm `l / n` ([docs/ai/eval-final.md](docs/ai/eval-final.md)).
   - Hỗ trợ chế độ dự phòng nhận dạng giọng nói tự do bằng `PhoWhisper` (`phowhisper-base-vi-5stage-v4`, bật qua biến môi trường `SPEECH_FALLBACK_WHISPER=1`).

---

## 2. Yêu cầu Môi trường

Trước khi cài đặt trên máy Windows hoặc Linux mới, cần chuẩn bị:

- **Node.js `>= 22.0`** (kèm `npm >= 10`)
- **Python `3.11+`** (hỗ trợ `venv` để tạo môi trường ảo `.venv` cô lập tại thư mục gốc)
- **Java `17+` (JDK hoặc JRE 17 trở lên)** để chạy dịch vụ lưu trữ đối tượng `S3Proxy` cục bộ khi dùng `npm run infra:portable` *(hoặc Docker Engine + Docker Compose nếu chạy hạ tầng qua [infra/compose.yml](infra/compose.yml) trên Linux)*
- **Google Chrome / Chromium** (dùng cho thu âm WebAudio `16 kHz` và chạy kiểm thử trình duyệt tự động Playwright)

---

## 3. Hướng dẫn Cài đặt Từ Đầu trên Máy Mới

### Bước 1: Sao chép kho mã nguồn và khởi tạo cấu hình cục bộ

```bash
git clone https://github.com/Tuanhimmnz/SpeakUp_Kids.git
cd SpeakUp_Kids
npm ci
npm run setup:local
```

*(Lệnh `npm run setup:local` tự động sinh tệp `.env` với khóa ngẫu nhiên an toàn cho môi trường phát triển cục bộ và không ghi đè nếu `.env` đã tồn tại).*

### Bước 2: Tạo môi trường ảo Python `.venv` và cài đặt thư viện

- **Trên Windows (PowerShell 5.1+)**:
  ```powershell
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install --upgrade pip
  .\.venv\Scripts\python.exe -m pip install -r services/speech/requirements.txt
  ```

- **Trên Linux (Bash)**:
  ```bash
  python3 -m venv .venv
  ./.venv/bin/python -m pip install --upgrade pip
  ./.venv/bin/python -m pip install -r services/speech/requirements.txt
  ```

### Bước 3: Khởi động hạ tầng lưu trữ cục bộ (PostgreSQL, Redis, S3Proxy)

- **Chế độ Portable tự quản lý (khuyến nghị trên Windows & môi trường không cần Docker)**:
  ```bash
  npm run infra:portable
  ```
  *(Khởi chạy PostgreSQL 17 tại `127.0.0.1:55432` — tự động chuyển sang `15432` nếu cổng bị hệ điều hành giữ — cùng Redis 7 và S3Proxy `127.0.0.1:4569` bên trong `.local/portable`; giữ cửa sổ terminal này mở trong suốt phiên làm việc và gõ `stop` hoặc nhấn `Ctrl+C` khi muốn tắt sạch).*

- **Chế độ Docker Compose (tùy chọn trên Linux)**:
  ```bash
  docker compose -f infra/compose.yml up -d
  ```
  *(Lưu ý: Chỉ chọn một trong hai chế độ Portable hoặc Docker Compose, không chạy song song).*

### Bước 4: Khởi tạo cơ sở dữ liệu, danh mục bài học và kho âm thanh mẫu tiếng Việt

Mở một cửa sổ terminal mới tại thư mục gốc dự án và chạy tuần tự:

```bash
npm run db:generate
npm run db:deploy
npm run db:seed
npm run audio:sync
npm run audio:verify
```

### Bước 5: Tạo tài khoản Quản trị viên (`ADMIN`) đầu tiên

Dự án không sử dụng bất kỳ tài khoản quản trị hay mật khẩu mẫu cố định nào trong mã nguồn. Hãy khởi tạo tài khoản `ADMIN` thật đầu tiên (tự động bật bảo mật 2 lớp OTP qua email và dọn sạch các tài khoản `demo.*@example.test` cũ nếu có) bằng lệnh:

```bash
npm run admin:create -- --purge-demo --email admin@ten-mien-cua-ban.vn --display-name "Quản trị viên Hệ thống"
```

Terminal sẽ yêu cầu nhập và xác nhận mật khẩu ở chế độ ẩn ký tự (`>= 12` ký tự, bao gồm cả chữ cái và chữ số).

---

## 4. Khởi chạy Hệ thống, Thu Mẫu Giọng & Huấn luyện Mô hình

### 4.1. Khởi chạy các dịch vụ ứng dụng

Sau khi hạ tầng lưu trữ (`npm run infra:portable`) đã sẵn sàng, khởi chạy 4 thành phần sau trên các cửa sổ terminal riêng:

1. **Hộp thư SMTP cục bộ nhận mã OTP (`127.0.0.1:1025` / giao diện xem thư `http://127.0.0.1:8025`)**:
   ```bash
   npx tsx scripts/dev-mailpit.ts
   ```

2. **Dịch vụ chấm phát âm âm vị Bắc Bộ Python ONNX (`127.0.0.1:8001`)**:
   - Windows PowerShell:
     ```powershell
     $env:PRON_MODEL_ID = "wav2vec2-vi-north-pron-v2"
     .\.venv\Scripts\python.exe -m uvicorn app:app --app-dir services/speech --host 127.0.0.1 --port 8001
     ```
   - Linux Bash:
     ```bash
     PRON_MODEL_ID=wav2vec2-vi-north-pron-v2 ./.venv/bin/python -m uvicorn app:app --app-dir services/speech --host 127.0.0.1 --port 8001
     ```
   *(Kiểm tra trạng thái sẵn sàng tại `http://127.0.0.1:8001/ready`).*

3. **Backend API (`127.0.0.1:4000`) và Tiến trình hàng đợi Worker**:
   ```bash
   npm run dev:api
   # (Tùy chọn mở thêm 1 cửa sổ cho hàng đợi xử lý nền):
   npm run dev:worker
   ```

4. **Giao diện Web Next.js (`http://localhost:3000`)**:
   ```bash
   npm run dev:web
   ```
   *(Hoặc chạy bản dựng tối ưu tốc độ tải trang: `npm run build:web` rồi `npm run start:web`).*

### 4.2. Thu mẫu giọng chuẩn 16 kHz tại `/quan-tri/thu-mau`

1. Mở `http://localhost:3000/workspace`, đăng nhập bằng tài khoản `ADMIN` vừa tạo và nhập mã OTP 6 chữ số gửi về hộp thư cục bộ (`http://127.0.0.1:8025`).
2. Chuyển tới **`/quan-tri/thu-mau`** (*Phòng thu mẫu phát âm*).
3. Đánh dấu xác nhận đồng thuận người đọc theo đúng quy chuẩn đạo đức tại [docs/data/recording-protocol.md](docs/data/recording-protocol.md) và nhập mã người đọc ẩn danh (ví dụ `nguoimau_bac_01`, `nguoimau_bac_02`, `nguoimau_bac_03` — không ghi họ tên thật vào tệp âm thanh).
4. Chọn cặp tối thiểu trong danh mục 100 cặp Bắc Bộ ([docs/data/word-pairs-v1.json](docs/data/word-pairs-v1.json)), chọn nhãn kiểu đọc (`dung`, `ngong:...`, `mat_am_cuoi`, `sai_thanh`), bấm thu trực tiếp qua micro trình duyệt (tự động xuất chuẩn **`16.000 Hz` Mono 16-bit PCM WAV**) hoặc tải lên tệp `.wav` có sẵn.
5. Nhấn **Xuất gói dữ liệu `60/20/20`** (`GET /v1/admin/voice-samples/export`) để tải manifest phân tập `train / val / test` đảm bảo nguyên tắc **bất giao người đọc (`Speaker-Disjoint`)** — toàn bộ bản thu của cùng một người đọc luôn nằm trọn vẹn trong một tập duy nhất.

### 4.3. Huấn luyện & Đánh giá mô hình (`services/speech/train/`)

Quy trình nghiên cứu, huấn luyện và kiểm định mô hình `wav2vec2-vi-north-pron-v2` được đóng gói hoàn chỉnh trong `services/speech/train/`:

- **Huấn luyện tinh chỉnh GPU, xuất ONNX `int8` & hiệu chuẩn ngưỡng GOP/LLR** ([services/speech/train/train_ctc.py](services/speech/train/train_ctc.py)):
  Tinh chỉnh đồng thời đầu CTC 48 âm vị Bắc Bộ và đầu phân loại 6 thanh điệu `NorthernToneHead` từ backbone `nguyenvulebinh/wav2vec2-base-vietnamese-250h` với tăng cường dữ liệu trực tuyến (`Child-VTLN`, tốc độ `0,9–1,1×`, nhiễu phòng `20–35 dB`), lượng tử hóa động `int8` sang `.cache/models/wav2vec2-vi-north-pron-v2/` và hiệu chuẩn ngưỡng trên `val_eval` để giữ tỷ lệ khen nhầm lỗi `falsePraiseRate <= 15%`.

- **Đánh giá thực nghiệm độc lập & đối sánh trực tiếp với `PhoWhisper`** ([services/speech/train/evaluate.py](services/speech/train/evaluate.py)):
  Chạy trực tiếp trên `.venv` bằng CPU (`onnxruntime`, không dùng PyTorch) để kiểm định `PER`, độ chính xác 6 thanh điệu Bắc Bộ, điểm `F1` từng nhóm lỗi phát âm, độ trễ `P50/P95` và cập nhật báo cáo tổng kết [docs/ai/eval-final.md](docs/ai/eval-final.md) cùng danh bạ mã băm [models/registry.json](models/registry.json):
  ```powershell
  # Windows PowerShell:
  .\.venv\Scripts\python.exe services/speech/train/evaluate.py --report docs/ai/eval-final.md
  ```
  ```bash
  # Linux Bash:
  ./.venv/bin/python services/speech/train/evaluate.py --report docs/ai/eval-final.md
  ```

---

## 5. Các Lệnh Kiểm thử Tự động

Trước khi nghiệm thu hoặc bàn giao mã nguồn, có thể chạy toàn bộ hệ thống cổng kiểm định tự động sau:

```powershell
# 1. Kiểm thử đơn vị dịch vụ giọng nói Python (G2P 48 âm vị Bắc Bộ, F0, ONNX GOP scorer, API endpoints)
.\.venv\Scripts\python.exe -m unittest discover -s services/speech -p "test_*.py"

# 2. Đánh giá thực nghiệm mô hình ONNX int8 trên tập test đóng băng & xuất báo cáo tổng kết
.\.venv\Scripts\python.exe services/speech/train/evaluate.py --report docs/ai/eval-final.md

# 3. Xuất hợp đồng OpenAPI & kiểm tra tính toàn vẹn tài liệu, liên kết nội bộ
npm run contracts:export
npm run validate:docs

# 4. Kiểm tra kiểu tĩnh TypeScript trên toàn bộ workspaces (contracts, api, web)
npm run typecheck

# 5. Chạy toàn bộ bộ kiểm thử đơn vị & tích hợp Node.js
npm test

# 6. Kiểm định nghiêm ngặt kho học liệu & quy tắc chính âm Bắc Bộ
npx tsx scripts/audit-content.ts --strict

# 7. Kiểm tra dựng giao diện Web Next.js ở chế độ production
npm run build:web

# 8. Kiểm thử đầu-cuối (E2E) 5 luồng người dùng trên Chromium thật + kiểm định a11y & LCP (< 2,5s)
npm run test:e2e

# 9. Quét an toàn chống lộ khóa bí mật, tệp âm thanh trẻ em hoặc dữ liệu nhạy cảm trước khi đẩy Git
npx tsx scripts/prepush-check.mjs
```

> **Lưu ý về `npm run test:e2e`** ([e2e/run-e2e.ts](e2e/run-e2e.ts)): Trình chạy E2E hoàn toàn tự chủ — nếu các dịch vụ cục bộ chưa bật, script sẽ tự khởi động hạ tầng di động, đồng bộ migration, dọn sạch tài khoản mẫu cũ, mở máy chủ bắt mã OTP nội bộ, bật dịch vụ ONNX `:8001`, API `:4000`, Web `:3000`, thực thi trọn vẹn 5 luồng nghiệm thu trên Chromium và tự động thu hồi sạch mọi tiến trình con khi kết thúc.

---

## 6. Tài liệu Tham khảo & Giới hạn Học thuật

- **Báo cáo đánh giá mô hình tổng kết**: [docs/ai/eval-final.md](docs/ai/eval-final.md)
- **Quy chuẩn thu âm 16 kHz & đồng thuận đạo đức**: [docs/data/recording-protocol.md](docs/data/recording-protocol.md)
- **Đề cương, kiến trúc & hợp đồng tích hợp**: [docs/proposal/SpeakUp_Kids_Proposal_v2.md](docs/proposal/SpeakUp_Kids_Proposal_v2.md), [docs/architecture/system-design.md](docs/architecture/system-design.md), [docs/contracts/integration.md](docs/contracts/integration.md), [GLOSSARY.md](GLOSSARY.md)
- **Giới hạn học thuật & hướng phát triển**: Mô hình `wav2vec2-vi-north-pron-v2` hiện được huấn luyện và kiểm định bất giao người đọc trên ngữ liệu giọng người thật công khai kết hợp kho chuẩn chính âm Bắc Bộ `16 kHz` và phép biến đổi chiều dài thanh quản `Child-VTLN` (`childConsentFieldDataUsed = false`). Việc thu thập ngữ liệu giọng trẻ em thực địa có phê duyệt đạo đức quy mô lớn và kiểm định lâm sàng cùng chuyên gia âm ngữ trị liệu vẫn là công việc nghiên cứu tương lai.
