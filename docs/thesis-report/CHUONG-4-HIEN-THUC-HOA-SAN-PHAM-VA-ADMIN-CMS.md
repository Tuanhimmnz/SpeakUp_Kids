# CHƯƠNG 4: XÂY DỰNG VÀ TRIỂN KHAI HỆ THỐNG

Dựa trên bản phân tích yêu cầu và thiết kế kiến trúc tại [Chương 3](./CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md), chương này trình bày chi tiết quá trình xây dựng và triển khai các phân hệ của nền tảng **SpeakUp Kids**: từ môi trường phát triển và kịch bản dựng hạ tầng cục bộ một lệnh, hiện thực hóa dịch vụ máy chủ chuẩn `OpenAPI 3.0.3` (`98` thao tác trên `87` đường dẫn), xây dựng quy trình kiểm toán kho học liệu 5 bậc (`2.606` bài), phát triển chức năng luyện nói tương tác và 5 trò chơi giọng nói, chức năng theo dõi tiến bộ cho phụ huynh và chuyên viên, chức năng quản trị – thu mẫu nghiên cứu, cho đến ứng dụng di động đa nền tảng và kiến trúc triển khai máy chủ trực tuyến HTTPS.

---

## 4.1. Môi Trường Phát Triển, Tổ Chức Kho Mã và Hạ Tầng Cục Bộ

Hệ thống được tổ chức trong một kho mã Monorepo thống nhất sử dụng `npm workspaces` trên Node.js `>= 22` kết hợp môi trường ảo Python `3.12` (`.venv`) dành cho xử lý tín hiệu và suy luận mô hình ONNX:

- `packages/contracts/`: Chứa toàn bộ lược đồ Zod, bộ phân tích âm tiết tiếng Việt chuẩn `NFC`, thuật toán gióng hàng Needleman–Wunsch, logic 5 hộp ôn tập Leitner, bộ sinh gợi ý đồng hành âm vị 10 nhóm và quy tắc lọc từ ngữ an toàn bề mặt trẻ em.
- `apps/api/`: Dịch vụ máy chủ NestJS (`:4000`), lược đồ Prisma (`27` mô hình và `14` bản di trú SQL), tiến trình nền BullMQ Worker, dịch vụ xác thực OTP/TOTP và tầng truyền phát âm thanh có kiểm toán.
- `apps/web/`: Ứng dụng giao diện Next.js `16.5.1` (`:3100`) gồm **13 tuyến trang** (`/`, `/about`, `/hoc`, `/library`, `/mua-chu`, `/non-la-jump`, `/phu-huynh`, `/quan-tri/thu-mau`, `/voice-lab`, `/workspace`, `/workspace/admin`, `/workspace/guardian`, `/workspace/specialist`) và `0` tệp tuyến API nội bộ (`route.ts`), tách biệt rõ giao diện khỏi tầng nghiệp vụ.
- `apps/mobile/`: Ứng dụng di động Expo SDK `57` / React Native `0.86` hỗ trợ xuất gói mã cho cả hai nền tảng `ios` và `android`.
- `services/speech/` và `services/ai/`: Dịch vụ chấm phát âm cấp âm vị `wav2vec2-vi-north-pron-v2` kết hợp nhánh dự phòng `PhoWhisper` (`127.0.0.1:8001`) và dịch vụ phân loại chỉ mục học liệu cục bộ (`127.0.0.1:8002`).
- `scripts/` và `e2e/`: Bộ công cụ dựng máy cục bộ, đồng bộ âm thanh, kiểm toán học liệu, kiểm toán pháp lý, kiểm tra sẵn sàng bảo vệ và bộ kiểm thử trình duyệt đầu-cuối Playwright (`e2e/run-e2e.ts`).

```mermaid
flowchart LR
    CL["Bản sao mã nguồn sạch (git clone)"] --> ST["Khởi tạo cấu hình & Kiểm tra trọng số SHA-256"]
    ST --> INF["Hạ tầng cục bộ: PostgreSQL :55432 · Redis :56379 · S3Proxy :4569 · Mailpit :1025/:8025"]
    INF --> DB["Di trú 27 bảng Prisma -> Đồng bộ âm thanh WAV -> Nạp 2.606 bài & Tài khoản mẫu @speakup.local"]
    DB --> RUN["Khởi chạy Speech ONNX :8001 -> API :4000 & Worker -> Web Production :3100"]
```

Để đảm bảo khả năng tái lập môi trường nhanh chóng trên máy tính mới mà không cần mở thủ công nhiều cửa sổ dòng lệnh, hệ thống cung cấp hai phương thức dựng hạ tầng: (1) kịch bản hợp nhất `scripts/local-stack.ts` cho môi trường Windows Portable (khởi tạo khóa ngẫu nhiên riêng cho cả `JWT_SECRET` và `OTP_HMAC_SECRET`, xác minh mã băm trọng số mô hình theo `models/registry.json`, khởi động cụm lưu trữ, chạy di trú CSDL, đồng bộ âm thanh trước khi nạp học liệu, khởi tạo ba tài khoản mẫu cục bộ `phuhuynh@speakup.local`, `chuyengia@speakup.local`, `quantri@speakup.local` và mở ứng dụng Web tại `http://localhost:3100`); và (2) tệp cấu hình `infra/compose.yml` dành cho môi trường container Docker.

---

## 4.2. Hiện Thực Hóa Dịch Vụ Máy Chủ và Hợp Đồng `OpenAPI 3.0.3` (`98` Thao Tác)

### 4.2.1. Đặc tả hợp đồng dữ liệu tập trung (`87` đường dẫn / `98` thao tác)

Toàn bộ giao diện lập trình RESTful `/v1/*` trong `apps/api/src/http.ts` được kiểm tra kiểu đầu vào – đầu ra bằng các lược đồ Zod trong `@speakup/contracts` và xuất ra tệp đặc tả chuẩn **`OpenAPI 3.0.3`** tại [openapi.json](../contracts/generated/openapi.json) thông qua `scripts/export-contracts.ts`. Công cụ `scripts/validate-docs.ts` tự động đối chiếu tệp đặc tả này với tài liệu [Hợp đồng tích hợp](../contracts/integration.md), xác nhận chính xác **87 đường dẫn**, **98 thao tác HTTP** và **0 đường dẫn bỏ qua xác thực**.

Bảng 4.1 tổng hợp phân bổ 98 thao tác HTTP theo 6 miền chức năng:

| STT | Miền chức năng trong `apps/api` | Số thao tác | Các đường dẫn tiêu biểu (`/v1/...`) | Cơ chế bảo mật và đảm bảo kỹ thuật |
|---|---|---:|---|---|
| **1** | **Xác thực, phiên đăng nhập, OTP & TOTP** | `26` | `POST /auth/otp/{register,login}*`, `POST /auth/totp/{setup,enable}`, `POST /auth/refresh`, `POST /auth/logout`, `GET/DELETE /auth/devices*` | Mật khẩu băm `scrypt` 64 byte + so sánh hằng thời gian, cắt khoảng trắng thư điện tử, làm sạch tiêu đề SMTP, đếm ngược gửi lại 60 giây, khóa `423 ACCOUNT_LOCKED` sau 5 lần sai, cookie `HttpOnly` khôi phục phiên khi nhấn `F5` (`0` khóa trong Web Storage). |
| **2** | **Tài khoản `/me`, hồ sơ trẻ, lộ trình `/hoc` & chấm âm vị** | `20` | `GET/DELETE /me`, `GET/POST /children`, `PUT /children/:id/{profile,consent,assent}`, `GET /children/:id/daily-path`, `POST /children/:id/daily-turn`, `GET /children/:id/review-queue`, `POST /children/:id/pronunciation-score`, `GET /children/:id/export` | Khóa dòng `FOR UPDATE` trên đường ghi + `dataEpoch`, đường đọc `/daily-path` dùng bộ đệm danh mục `O(1)` TTL 30 giây (`< 30 ms`), trộn bài `70/20/10` theo 5 hộp Leitner, chấm 3 thành phần âm tiết qua ONNX `:8001`. |
| **3** | **Phiên luyện nói, lượt thu bất đồng bộ & nhận xét** | `10` | `POST/GET /sessions*`, `PUT /sessions/:id/{completion,cancellation}`, `POST/GET /attempts*`, `PUT/GET /attempts/:id/audio`, `GET/PUT /attempts/:id/reviews*` | Khóa chống trùng `Idempotency-Key`, xác thực cấu trúc `RIFF/WAVE` (kể cả `WAVE_FORMAT_EXTENSIBLE` `0xFFFE`), hàng rào chặn đọc bản thu quá 30 ngày trên mọi nhánh truy vấn, ẩn văn bản chép lời khi `?view=child`. |
| **4** | **Trò chơi tương tác giọng nói thời gian thực** | `5` | `POST /children/:id/pronunciation-quick`, `GET /children/:id/game-content`, `POST /children/:id/game-voice-turn`, `POST /children/:id/game-sessions`, `GET /children/:id/game-summary` | Chấm phản xạ nhanh qua `/pronunciation-quick` (hỗ trợ thời lượng mặc định tới `3,0` giây cho từ ghép hai tiếng, độ trễ `P50 = 46,43 ms`), áp trần chống luyện quá sức `<= 150` điểm và `<= 20` phút/ngày/nguồn kèm quét sạch bộ đệm hạn mức khi qua nửa đêm `Asia/Ho_Chi_Minh`. |
| **5** | **Kho học liệu công khai, báo cáo tiến bộ & gợi ý** | `10` | `GET /health`, `GET /exercises`, `GET /children/:id/{progress,report,recommendations}`, `POST /ai/{content-draft,weekly-summary,help,filter-suggest,mascot-lines}` | Báo cáo tiến bộ 14 ngày tính một lượt `O(N)` theo múi giờ `Asia/Ho_Chi_Minh`, gợi ý bài học một lượt `O(E + S)`, lọc thư viện nhận diện âm cuối và từ vựng vùng miền, chặn mã `422` nếu đầu vào chứa trường dữ liệu trẻ em. |
| **6** | **Quản trị hệ thống, học liệu, kiểm toán & phòng thu mẫu** | `27` | `GET /admin/overview`, `GET/POST/PUT /admin/users*`, `GET/POST/PUT/DELETE /admin/children*`, `GET/POST/PUT /admin/exercises*`, `GET/POST /admin/voice-samples*`, `GET /admin/{audit-events,ops-metrics,email-logs}` | Phân tầng danh sách bài học quản trị phủ đủ 5 bậc và ưu tiên bài `DRAFT` mới biên tập, truy vấn gộp `O(1)` bảo toàn `dataEpoch`, thu mẫu `16 kHz WAV` ẩn danh xuất gói `60/20/20` và ghi vết `SystemAuditEvent` / `AuditEvent`. |
| **Tổng** | **Toàn bộ bề mặt giao tiếp `/v1/*`** | **`98`** | Khớp tuyệt đối giữa `apps/api/src/http.ts` và `openapi.json` | Bộ lọc ngoại lệ `SafeErrorFilter` gắn mã tương quan và bộ quét `redactSensitiveLogText` che giấu `Cookie` / khóa bí mật. |

### 4.2.2. Truyền phát âm thanh phân mảnh, kiểm định tệp đa phương tiện và dọn dẹp định kỳ

Trong `apps/api/src/http-surface.ts`, `apps/api/src/content-media.ts` và `apps/api/src/otp-auth-service.ts`, bốn kỹ thuật vận hành an toàn được triển khai:

1. **Truyền phát học liệu công khai qua `ETag` / `HTTP 206 Range` và luồng bản thu riêng tư `no-store`**: Đối với tệp giọng mẫu công khai `.wav`, máy chủ kiểm tra `stat()` kết hợp thẻ `ETag` (`304 Not Modified`) và chỉ đọc đúng lát cắt byte được yêu cầu qua `fs.open` / `handle.read` (`206 Partial Content`, không nạp toàn bộ tệp vào RAM), giúp trình duyệt trên cả máy tính và thiết bị di động tua lại hoặc phát chậm `0,8×` tức thì. Ngược lại, đối với bản thu riêng tư của trẻ em, hệ thống không bao giờ cấp đường dẫn S3 công khai mà truyền luồng trực tiếp sau khi xác minh quyền sở hữu/phân công, trạng thái `consentActive = true` và hạn 30 ngày, đính kèm `Cache-Control: no-store, private, max-age=0` và ghi bản ghi kiểm toán `ATTEMPT_AUDIO_PLAYBACK`.
2. **Kiểm định cấu trúc nhị phân WAV/SVG và bộ đệm tài nguyên LRU 512 mục**: Hàm `isStructurallyValidWav` kiểm tra toàn vẹn các khung con `RIFF/WAVE` cho cả định dạng PCM chuẩn lẫn `WAVE_FORMAT_EXTENSIBLE` (`0xFFFE`, 40 byte `fmt ` kèm mã GUID `KSDATAFORMAT`). Hàm `sniffMediaMime` từ chối mọi tệp SVG chứa thẻ thực thi hoặc nhúng tài liệu ngoại lai (`<script`, `onload=`, `<iframe`, `<object`, `<embed`, `data:text/html`), kết hợp bộ đệm LRU giới hạn 512 mục theo khóa `(fullPath, size, mtimeMs)` tự hủy hiệu lực ngay khi tệp trên đĩa thay đổi.
3. **Hạn mức yêu cầu công bằng theo tài khoản**: Các bộ giới hạn tốc độ tải âm thanh và gửi lượt chơi định khóa theo mã người dùng đã xác thực (`user:${userId}`, chỉ rơi về địa chỉ IP khi chưa đăng nhập), loại bỏ hiện tượng nhiều gia đình hoặc phòng máy trường học dùng chung một địa chỉ mạng NAT bị chặn nhầm mã `429`.
4. **Thu gọn định kỳ các bản ghi xác thực hết hạn**: Hàm `pruneExpiredAuthArtifacts` tự động dọn theo lô có biên (`take: 500`, điều tiết tối thiểu 15 phút/lần) các mã `OtpChallenge` quá 7 ngày, phiên `RefreshSession` hết hạn quá 30 ngày và nhật ký vận hành thư `EmailDeliveryLog` quá 90 ngày mà vẫn giữ nguyên toàn bộ sổ cái kiểm toán `SystemAuditEvent`.

---

## 4.3. Xây Dựng Chức Năng Luyện Nói Tương Tác và Năm Trò Chơi Giọng Nói

### 4.3.1. Chuẩn hóa và kiểm toán kho học liệu Giáo trình 5 Bậc (`2.606` bài hợp lệ)

Mỗi học liệu trong bảng `Exercise` được gắn đầy đủ siêu dữ liệu sư phạm: bậc học `curriculumStage` (`STAGE_1` đến `STAGE_5`), nhóm đối lập âm vị `phonologicalPair` (trong 10 nhóm chuẩn), từ đối chứng tối thiểu `minimalPairText`, chỉ dẫn cấu âm `articulatoryCue` (vị trí lưỡi, hình môi, luồng hơi), tệp giọng mẫu miền Bắc chuẩn `16 kHz PCM WAV` (cùng `320` bài có thêm giọng mẫu miền Nam `southernModelAudio`) và cấu trúc hội thoại phân nhánh `storyBranches` cho `56` bài kể chuyện ở Bậc 5.

Công cụ kiểm toán độc lập `scripts/audit-content.ts --strict` quét trực tiếp toàn bộ kho học liệu đã duyệt: kiểm tra chuẩn hóa Unicode `NFC`, phân rã hợp lệ âm tiết miền Bắc, kiểm tra tiêu đề nhị phân `16.000 Hz 16-bit mono PCM WAV`, thời lượng lớn hơn `0,15` giây, năng lượng hiệu dụng `RMS > 0,002`, đối chiếu mã băm `SHA-256` và đảm bảo tranh minh họa SVG thuần hình học không chứa thẻ `<text>`. Báo cáo [content-audit.json](../data/content-audit.json) xác nhận **`2.606 / 2.606` bài `APPROVED` hợp lệ (`invalidCount = 0`, `2.605` bài xác thực tệp âm thanh trực tiếp)**. Trên đĩa `apps/web/public/`, kho tài nguyên gồm **`3.227` tệp `.wav`** (`159` tệp giọng người thật `CC0-1.0` tại `audio/curated-vi/`, `378` tệp tại `audio/curriculum-v30/` và các gói mở rộng tại `ln-v1`, `v37-diverse`, `v39-expanded`, `v40-mega`), **`504` tranh SVG cơ sở** (`474` tranh vật thể + `30` tranh chủ đề, trên tổng số **`588` tệp `.svg`** toàn kho), **`474` ảnh `.png`** cho ứng dụng di động và **`16` hình minh họa** giao diện – khẩu hình.

### 4.3.2. Hiện thực hóa phòng luyện nói, lộ trình `/hoc`, `/library` và `/voice-lab`

Trên giao diện Web (`apps/web`), các bề mặt luyện tập được hiện thực hóa đồng bộ:

1. **Lộ trình học hằng ngày `/hoc` (`apps/web/app/hoc/`) và phòng luyện `ChildPracticeView`**:
   - Hiển thị ba nhiệm vụ nhỏ hằng ngày, vòng mục tiêu phút học (`DailyProgress`), chuỗi ngày luyện tập có khiên bảo lưu tuần (`streakFreezes`) và giỏ thẻ nhớ lâu 5 hộp Leitner (`ReviewItem`).
   - Tích hợp mô-đun **Gương soi khẩu hình tại máy** sử dụng `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })` hiển thị lật gương trực tiếp trên thẻ `<video muted playsInline>` trong bộ nhớ RAM trình duyệt và gọi `track.stop()` ngay khi đóng ngăn gương, tuyệt đối không ghi hình hay truyền dữ liệu hình ảnh qua mạng.
   - Đặt cạnh gương là mô hình **Mặt cắt dọc thanh đạo 10 nhóm âm vị** (`SagittalVocalTractCoach` gồm 19 tư thế giải phẫu sử dụng định danh `useId()` an toàn), giúp trẻ và phụ huynh nhìn rõ sự khác biệt giữa âm cuối tắc miệng `-p/-t/-c` (vòm mềm đóng kín) với âm cuối mũi `-m/-n/-ng` (vòm mềm mở cho hơi qua mũi), cũng như đường nét thanh hỏi và thanh ngã.
   - Sau mỗi lượt thu âm gửi qua `POST /v1/children/:id/pronunciation-score`, hệ thống hiển thị thẻ tô màu ba thành phần âm tiết (**Âm đầu · Vần/Âm cuối · Thanh điệu**), chỉ báo nhịp 3 phách cho cụm từ (*Nhịp mở · Nhịp nối · Nhịp ngân*), nút nghe đối chiếu giọng mẫu và giọng trẻ ở tốc độ chậm `0,8×` (bộ điều khiển `SamplePlaybackController` giữ bền cả `playbackRate` lẫn `preservesPitch = true` qua sự kiện `onloadedmetadata`) và mở vòng củng cố ngắn *Ôn lại từ chưa tròn* ở cuối buổi học. Khi mạng chập chờn, hàng đợi chỉ giữ trên RAM `HocPendingDailyTurnQueue` (`<= 32` mục, `0` lưu trữ Web Storage) bảo vệ không mất lượt hoàn thành và tự xóa sạch ngay khi thu hồi đồng ý.
2. **Kho học liệu `/library` và Phòng thử giọng `/voice-lab`**:
   - Tuyến `/library` hỗ trợ tìm kiếm ngữ âm (nhận diện cả truy vấn âm cuối `-n/-ng`, `-t/-c`, `-m/-p`, cặp `hỏi/ngã` và từ vựng vùng miền), lọc theo 5 bậc và 30 chủ đề, đồng bộ hai chiều tham số lọc lên địa chỉ URL để chia sẻ nhanh, nạp trước âm thanh 6 thẻ đầu khung nhìn và nút nghe đối âm 1 chạm (`Mẫu – Đối` cách nhau `320 ms`).
   - Tuyến `/voice-lab` cho phép khách và phụ huynh thử nghiệm trực tiếp bộ chấm âm vị `wav2vec2-vi-north-pron-v2` ONNX trên các thẻ cặp đối lập tối thiểu tiếng Việt kèm mô hình mặt cắt thanh đạo 10 nhóm âm vị và hiển thị nhãn âm vị theo đúng chính tả quốc ngữ học đường. Toàn bộ 11 bề mặt thu âm và phát mẫu của ứng dụng Web (`/`, `/hoc`, `/mua-chu`, `/non-la-jump`, `G1..G5`, `/voice-lab`, `/quan-tri/thu-mau`) nhúng tự chủ `9` tệp phông chữ tĩnh `.woff2` (`Be Vietnam Pro` `400..800` và `Nunito` `600..900`, hiển thị chuẩn `100%` dấu tiếng Việt 6 thanh điệu trên động cơ WebKit CoreText), tối ưu bố cục di động gọn màn đầu tiên (`above-the-fold` trên `390×844` với thanh đầu trang nền đặc `1` dòng, `0` gạch chân thẻ điều hướng, `0px` tràn ngang khi phóng chữ `200%`), đồng thời kích hoạt `navigator.mediaDevices.getUserMedia` đồng bộ ở dòng đầu tiên của sự kiện chạm (`0` lời gọi `fetch` mạng chạy trước `getUserMedia`) cho mọi vai trò (`Guest`, tài khoản người lớn chưa tạo hồ sơ trẻ và hồ sơ trẻ có đồng thuận) kèm thanh hướng dẫn mở Safari khi phát hiện trình duyệt nhúng (`Zalo`, `Messenger`, `Facebook`).

### 4.3.3. Hiện thực hóa năm trò chơi tương tác giọng nói trên HTML5 Canvas 2D

Bảng 4.2 tóm tắt cấu trúc kỹ thuật của 5 trò chơi tương tác giọng nói dùng chung bộ chấm âm vị ONNX:

| Trò chơi và tuyến/thành phần | Mục tiêu sư phạm âm ngữ | Cơ chế xử lý tín hiệu và đồ họa 60 khung hình/giây |
|---|---|---|
| **`G1` — Phi Đội Nón Lá** (`sky-nonla-canvas.tsx`, `ln-listening-round.tsx`) | Rèn phân biệt thính giác và phát âm cặp `l / n` qua 4 bậc từ nghe chọn tranh (`L0`) đến từ đơn, cặp tối thiểu 12 đôi từ và cụm ngắn đổi lưỡi (`L3`). | Vòng lặp `requestAnimationFrame` đọc dữ liệu qua `propsRef` không khởi tạo lại ngữ cảnh Canvas; quỹ đạo tàu phản hồi theo kết quả phát âm tự nhiên thay vì độ to tiếng hét; chặn mở micro nếu `consentActive = false`. |
| **`G2` — Vườn Pha Lê Sáu Thanh** (`tone-crystal-canvas.tsx`) | Trực quan hóa đường lượn tần số cơ bản $F_0$ của 6 thanh điệu tiếng Việt và cặp thanh `hỏi / ngã` ở Bậc 2–3. | Vẽ dải băng giai điệu mục tiêu 6 thanh theo từng âm tiết; ánh xạ cao độ `MPM/NSDF` chuẩn hóa bán âm của trẻ thành vệt sao thu thập pha lê; tự động tắt cuộn nền khi bật `prefers-reduced-motion`. |
| **`G3` — Truyện Kể Tương Tác** (`story-quest-stage.tsx`) | Rèn nói nối hơi cụm từ (Bậc 4) và phản xạ hội thoại chọn nhánh cốt truyện bằng giọng nói (Bậc 5). | Nạp trước âm thanh và hình minh họa các nhánh `storyBranches`; hiển thị dải thẻ âm tiết tô màu theo kết quả gióng hàng và câu gợi mở đối thoại mở rộng cho phụ huynh cùng đọc. |
| **`/mua-chu` — Mưa Chữ** (`apps/web/app/components/word-rain/`) | Phản xạ phát âm nhanh các từ đến hạn ôn tập trong giỏ thẻ Leitner và nhóm âm được phụ huynh ghim. | Nạp thẻ từ `/review-queue`, có nút nghe mẫu khởi động `0,8×` tự ngắt khi mở ván; gửi đoạn âm ngắn tới `/pronunciation-quick` (`P50 = 46,43 ms`) để bắt từ đang rơi và cập nhật trực tiếp hộp Leitner. |
| **`/non-la-jump` — Nón Lá Vượt Đồng** (`nonla-runner-arcade.tsx`) | Phản xạ bật âm gọn và rõ trên 5 bộ bài cặp đối lập tối thiểu đơn âm. | Kiểm tra đầy đủ cổng đồng ý thu âm và khóa chống mở micro song song; cập nhật chuyển động nhảy trực tiếp qua thuộc tính `transform` trên tham chiếu phần tử để không gây tính toán lại cây giao diện React. |

---

## 4.4. Xây Dựng Chức Năng Theo Dõi Tiến Bộ Cho Phụ Huynh và Chuyên Viên

Phân hệ đồng hành dành cho phụ huynh và chuyên viên được xây dựng tại `apps/web/app/phu-huynh/`, `apps/web/app/_ui/guardian-dashboard.tsx`, `apps/web/app/PracticePlanPanel.tsx` và `apps/web/app/_ui/adult-workspace-view.tsx`:

1. **Góc Phụ huynh định tính `/phu-huynh` (`0` ký hiệu `%`)**:
   - Hiển thị vòng mục tiêu ngày co giãn linh hoạt trên mọi kích thước màn hình (`0px` tràn ngang trên điện thoại `360×740`), thẻ tổng kết định tính *Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu* và biểu đồ hoạt động có gắn thẻ `<title>` / `<desc>` chuẩn trợ năng.
   - Trang bị lưới 10 nhóm âm vị biểu diễn theo **4 bậc thành thạo tiếng Việt ấm áp** (thay cho điểm số phần trăm), cho phép phụ huynh bấm ghim `1–3` nhóm âm trọng tâm đồng bộ tức thời sang lộ trình `/hoc` và trò chơi `/mua-chu`.
   - Cung cấp thẻ thực hành **Gợi ý 5 phút tối nay cùng con** tích hợp phát trực tiếp giọng mẫu miền Bắc `16 kHz` kèm công tắc nghe chậm `0,8×`, khay nghe lại ở tốc độ `0,8×` và xác nhận lũy đẳng (`idempotent`) cho các lượt thu ở trạng thái `UNCLEAR`, cùng chức năng in **Phiếu theo dõi tuần khổ A4 gấp đôi** (chỉ kèm dải ngữ cảnh bậc học và phương ngữ gia đình, hoàn toàn không in tên hay mã định danh của trẻ).
2. **Không gian Chuyên viên `/workspace/specialist` và báo cáo 14 ngày**:
   - Sau khi được phụ huynh phân công quyền `ACTIVE`, chuyên viên sử dụng bảng `PracticePlanPanel` (hỗ trợ lọc và gắn thẻ đủ 10 nhóm đối lập âm vị chuẩn) để lập kế hoạch bài luyện theo tuần và ghim bài ưu tiên với kiểm soát phiên bản chống ghi đè.
   - Báo cáo `/v1/children/:id/report` tính toán trực tiếp ranh giới ngày theo múi giờ `Asia/Ho_Chi_Minh` trong PostgreSQL, hiển thị rõ cả tử số và mẫu số của từng chỉ số quan sát, tách riêng số lượt lỗi kỹ thuật (`technicalExcluded`) và hợp nhất kết quả qua hàm `effectiveObservation()` để khi chuyên viên gửi nhiều bản hiệu đính `ReviewRevision`, báo cáo luôn phản ánh bản đánh giá mới nhất mà không bao giờ cộng trùng số lượt luyện.

---

## 4.5. Xây Dựng Chức Năng Quản Trị Học Liệu và Phòng Thu Mẫu Nghiên Cứu

Thành phần quản trị `apps/web/app/_ui/admin-console.tsx` (`/workspace/admin`) và phòng thu mẫu `apps/web/app/quan-tri/thu-mau/` cung cấp đầy đủ công cụ vận hành và chuẩn bị dữ liệu nghiên cứu:

```mermaid
flowchart LR
    ADM["Quản trị viên (ADMIN · Xác thực 2 lớp OTP) · /workspace/admin & /quan-tri/thu-mau"] --> M1["1. Tổng quan vận hành & Sức khỏe dịch vụ (:4000 / :8001)"]
    ADM --> M2["2. Quản lý hồ sơ & Nghe lại bản thu kiểm tra chất lượng (khi consentActive = true)"]
    ADM --> M3["3. Quản lý tài khoản người dùng & Nhật ký chuyển phát OTP ẩn danh"]
    ADM --> M4["4. Kiểm duyệt học liệu 5 bậc (Phím tắt J/K/Space/X & Lọc bài thiếu WAV/SVG)"]
    ADM --> M5["5. Phòng thu mẫu /quan-tri/thu-mau (100 cặp từ · Kiểm tra chất lượng & Xuất 60/20/20)"]
    ADM --> M6["6. Nhật ký kiểm toán 90 ngày & Xuất CSV chống chèn công thức"]
    M2 --> AUD["Ghi vết bắt buộc vào AuditEvent & SystemAuditEvent"]
    M3 --> AUD
    M4 --> AUD
    M5 --> AUD
```

- **Kiểm duyệt học liệu an toàn**: Chốt chặn `hasRealReviewableMedia` chỉ cho phép kích hoạt thao tác phê duyệt (`APPROVED`) trên các bài tập đã có đủ tệp âm thanh `.wav` hợp lệ, hình minh họa hợp lệ và thông tin bản quyền rõ ràng (kể cả khi duyệt theo lô). Bàn biên tập hỗ trợ lọc nhanh các bài còn thiếu tư liệu đa phương tiện, phím tắt bàn phím `J / K / Space / X` và tự động dừng mọi thẻ `<audio>` khi chuyển phân mục.
- **Phòng thu mẫu giọng nghiên cứu `/quan-tri/thu-mau`**: Phục vụ thu âm chuẩn `16 kHz mono PCM WAV` trên danh mục `100` cặp tối thiểu miền Bắc (`docs/data/word-pairs-v1.json`) với mã người đọc ẩn danh `speakerId` và hộp kiểm xác nhận đồng ý bắt buộc. Ngay sau khi thu, hệ thống tính toán tức thời các chỉ số chất lượng phòng thu (`snrDb`, `clippingRatio`, `activeSpeechMs`), cho phép bấm kiểm chứng nhất quán qua bộ chấm âm vị ONNX theo từng mẫu hoặc theo lô phiên thu (tối đa 32 mẫu giữ trong RAM), lọc theo người đọc hoặc cặp từ chưa thu và xuất gói manifest chia tách bất giao người đọc theo tỷ lệ **`60% train / 20% val / 20% test`**. Song hành cùng phòng thu là kịch bản tái lập `scripts/data/build_standard_vietnamese_corpus.py` tuyển chọn và chuẩn hóa **`360` mẫu giọng người lớn phòng thu nguồn mở `16 kHz`** (`36` mẫu × `10` nhóm âm Bắc Bộ từ `Lingua Libre CC0-1.0`, `LSVSC Northern CC-BY-4.0` và `Infore1 25h CC-BY-4.0`, lưu ngoại tuyến tại `.local/data/standard_corpora/`, khớp 100% lược đồ nhập/xuất của phòng thu; xem [standard-speech-corpora.md](../research/standard-speech-corpora.md) và [external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md)). Khi người dùng không mang vai trò `ADMIN` truy cập tuyến này, giao diện hiển thị thông báo phân quyền lịch sự và không tự động gọi API quản trị gây lỗi `403` trên bảng điều khiển trình duyệt.

---

## 4.6. Hiện Thực Hóa Ứng Dụng Di Động và Triển Khai Máy Chủ HTTPS

1. **Ứng dụng di động `apps/mobile` (Expo SDK 57 / React Native 0.86)**:
   - Cấu hình tường minh `"platforms": ["ios", "android"]` trong `apps/mobile/app.json`, vượt qua đồng thời kiểm tra kiểu TypeScript `5.9.3` ở gốc kho mã và TypeScript `6.0.3` lồng bên trong gói di động, đồng thời xuất thành công gói mã Hermes độc lập cho cả iOS và Android.
   - Đồng bộ đầy đủ lộ trình hằng ngày `MobileDailyPathPanel` (bài học âm vị, *Mưa chữ*, *Nhảy Nón Lá* và vòng *Ôn lại từ chưa tròn*, có hẹn giờ tự dừng thu an toàn ở 14 giây và quy trình khôi phục micro 1 chạm sau khi bị cuộc gọi hệ thống ngắt ngang), thẻ `MobileTonightPlanCard` phát 10 cặp giọng mẫu miền Bắc `16 kHz` tốc độ `0,8× / 1,0×` kèm ghi chú phương ngữ gia đình `dialectNoteVi`, sân khấu 3 trò chơi `G1..G3`, khay phụ huynh nghe lại lượt `UNCLEAR` trực tuyến trên RAM và bảng phân loại mã lỗi HTTP chính xác qua tầng proxy ngược.
   - Bảo vệ quyền riêng tư trên thiết bị: plugin `withLocalPrivacy.cjs` tắt sao lưu tự động hệ điều hành (`android:allowBackup="false"`), không dùng `AsyncStorage` hay `SecureStore` để lưu thông tin định danh trẻ em, tự động khóa lại cổng phụ huynh `<ParentGatePrompt>` ngay khi ứng dụng chuyển xuống nền (`AppState !== 'active'`) và xóa tệp ghi âm tạm trong khối `finally` bằng khóa tuần tự `voiceTurnSeqRef`.
2. **Triển khai máy chủ trực tuyến HTTPS cô lập tài nguyên ([vps-runbook.md](../ops/vps-runbook.md))**:
   - Hệ thống vận hành trực tuyến ở chế độ `APP_ENV=production` tại địa chỉ **`https://speakup.160-250-133-168.sslip.io`** thông qua ghép 3 tệp cấu hình Docker Compose (`docker-compose.prod.yml`, `docker-compose.https-only.yml` chỉ mở cổng `:443` qua Caddy TLS-ALPN và `docker-compose.resources.yml` giới hạn cứng dung lượng RAM/CPU cho từng container).
   - Toàn bộ 8 dịch vụ cốt lõi (`speakup-caddy-1`, `speakup-web-1`, `speakup-api-1`, `speakup-worker-1`, `speakup-speech-1`, `speakup-postgres-1`, `speakup-redis-1`, `speakup-s3proxy-1`) hoạt động ổn định trong mạng nội bộ riêng, hoàn toàn không ảnh hưởng tới các dịch vụ khác đang đồng cư trên cùng máy chủ vật lý.

---

## 4.7. Tiểu Kết Chương 4

Chương 4 đã trình bày toàn diện kết quả xây dựng và triển khai hệ thống **SpeakUp Kids**: từ kịch bản dựng hạ tầng cục bộ một lệnh trên cổng chuẩn `:3100`, dịch vụ máy chủ `OpenAPI 3.0.3` gồm 98 thao tác trên 27 mô hình Prisma, quy trình kiểm toán `2.606` bài học 5 bậc và `3.227` tệp âm thanh `16 kHz`, cho tới 13 tuyến trang giao diện Web, 5 trò chơi tương tác giọng nói, góc phụ huynh định tính, không gian chuyên viên, phòng thu mẫu nghiên cứu, ứng dụng di động Expo React Native và hạ tầng máy chủ HTTPS thực tế. Toàn bộ hệ thống sau khi xây dựng được đặt dưới quy trình kiểm thử đa tầng và thực nghiệm định lượng trình bày tại [Chương 5](./CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md).
