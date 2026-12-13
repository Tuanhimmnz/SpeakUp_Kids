# CHƯƠNG 4: HIỆN THỰC HÓA SẢN PHẨM ĐA NỀN TẢNG, LỘ TRÌNH HỌC HẰNG NGÀY, GIÁO TRÌNH 5 BẬC VÀ HỆ THỐNG QUẢN TRỊ HỌC LIỆU & HỒ SƠ

Dựa trên bản thiết kế kiến trúc tại [Chương 3](./CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md), chương này trình bày chi tiết quá trình hiện thực hóa kỹ thuật toàn bộ sản phẩm **SpeakUp Kids (`v1.0.0 – v1.1.0`)**: từ tầng Backend NestJS + Prisma (`27` models) với **`98` OpenAPI operations (`0` route demo)** và CLI quản trị `npm run admin:create`, công cụ kiểm toán học liệu `scripts/audit-content.ts --strict` (`2.606 / 2.606` bài `16 kHz` hợp lệ), hiện thực hóa Lộ trình Học Hằng ngày `/hoc` (Leitner 5 Hộp + chế độ `ETHNIC_MINORITY`), Trò chơi `60fps` `/mua-chu` (*Mưa chữ* `WordRain`) cùng 3 Trò chơi Giọng nói 4D, Góc Phụ huynh định tính `/phu-huynh`, cho tới Phòng Thu Mẫu Nghiên cứu `/quan-tri/thu-mau`, Hệ thống Quản trị Học liệu & Hồ sơ `/workspace/admin` và kiến trúc triển khai HTTPS cô lập tài nguyên trên VPS.

---

## 4.1. Hiện Thực Hóa Backend NestJS, Hợp Đồng Zod và `98` OpenAPI Operations (`0` Route Demo)

### 4.1.1. Kiến trúc sinh hợp đồng tự động Contract-First (`@speakup/contracts`)

Để loại bỏ triệt để sự lệch pha kiểu dữ liệu giữa Backend (`apps/api`), Web (`apps/web`) và Mobile (`apps/mobile`), toàn bộ cấu trúc dữ liệu đầu vào/đầu ra được định nghĩa tập trung bằng thư viện **Zod** tại `packages/contracts/src/index.ts`, `packages/contracts/src/daily-path.ts` và `packages/contracts/src/speech-games.ts`. Công cụ `scripts/export-contracts.ts` tự động biên dịch các Zod schema này thành bộ JSON Schema và đặc tả chuẩn OpenAPI 3.1 tại [openapi.json](../contracts/generated/openapi.json) gồm chính xác **`98` HTTP operations** và **`0` endpoint demo/sandbox** (được kiểm tra bất biến tự động bởi `scripts/validate-docs.ts` đối chiếu cùng [Hợp đồng tích hợp](../contracts/integration.md)).

Bảng 4.1 tổng hợp phân bổ **`98` OpenAPI operations** theo 6 miền chức năng trong `apps/api/src/http.ts`:

| STT | Miền chức năng API | Số lượng Operations | Các Endpoint tiêu biểu (`/v1/...`) | Cơ chế bảo vệ & Đảm bảo kỹ thuật |
|---|---|---|---|---|
| **1** | **Xác thực, Thiết bị, OTP & 2FA (`0` Demo)** | `26` | `POST /auth/otp/register*`, `POST /auth/otp/login*`, `POST /auth/totp/{setup,enable}`, `POST /auth/refresh`, `POST /auth/password/change`, `GET/DELETE /auth/devices*` | Băm mật khẩu `scrypt` 64-byte + `timingSafeEqual`, mã hóa TOTP `AES-256-GCM`, bắt buộc OTP 2FA cho `ADMIN` (`ADMIN_FORCE_EMAIL_OTP=true`), không tồn tại bất kỳ tuyến đăng nhập giả lập nào. |
| **2** | **Tài khoản `/me`, Hồ sơ Trẻ, Lộ trình `/hoc`, Leitner & Chấm Âm vị** | `20` | `GET/DELETE /me`, `GET/POST /children`, `PUT /children/:id/{profile,consent,assent}`, `GET /children/:id/daily-path`, `POST /children/:id/daily-turn`, `GET /children/:id/review-queue`, `POST /children/:id/pronunciation-score`, `GET /children/:id/export` | Khóa dòng `SELECT ... FOR UPDATE` + `dataEpoch`, đồng thuận 2 tầng trẻ `7–8` tuổi, trộn 8 lượt `70/20/10` Leitner 5 hộp (`1/2/4/7/14d`), proxy chấm `wav2vec2-vi-north-pron-v2` ONNX tách 3 phần `(initial, rime, tone)`. |
| **3** | **Phiên Luyện nói & Xử lý Âm thanh Bất đồng bộ** | `10` | `POST/GET /sessions*`, `PUT /sessions/:id/{completion,cancellation}`, `POST/GET /attempts*`, `PUT/GET /attempts/:id/audio`, `GET/PUT /attempts/:id/reviews*` | Chống tạo trùng bằng header `Idempotency-Key` (`@@unique([childId, idempotencyKey])`), Transactional Outbox `dispatch()`, lọc ẩn transcript khi `?view=child`. |
| **4** | **Trò chơi `WordRain` `/mua-chu` & 3 Trò chơi 4D `VOICE_AI_LIVE`** | `5` | `POST /children/:id/pronunciation-quick`, `GET /children/:id/game-content`, `POST /children/:id/game-voice-turn`, `POST /children/:id/game-sessions`, `GET /children/:id/game-summary` | Chấm phản xạ từ rơi `<= 1,5s` độ trễ thấp (`P50 = 44,23 ms` ONNX `int8`) cho `/mua-chu` và căn chỉnh đa âm tiết cho `G1/G2/G3`, chống ghi trùng phiên bằng `clientSessionKey`. |
| **5** | **Kho Học liệu Công khai, Báo cáo Tiến bộ & Trợ lý AI** | `10` | `GET /health`, `GET /exercises`, `GET /children/:id/{progress,report,recommendations}`, `POST /ai/{content-draft,weekly-summary,help,filter-suggest,mascot-lines}` | Truy vấn kho `10.000` bài tập có bộ đệm TTL 5 giây, tính báo cáo 14 ngày theo múi giờ PostgreSQL `AT TIME ZONE`, chặn PII trẻ em `422` tại `ai-gateway.ts`. |
| **6** | **CMS Quản trị 360°, Kiểm toán & Phòng Thu Mẫu `/quan-tri/thu-mau`** | `27` | `GET /admin/overview`, `GET/POST/PUT /admin/users*`, `GET/POST/PUT/DELETE /admin/children*`, `GET/POST/PUT /admin/exercises*`, `GET/POST /admin/voice-samples`, `PUT /admin/voice-samples/:id/audio`, `GET /admin/voice-samples/export`, `GET /admin/{audit-events,ops-metrics,email-logs}` | Kiểm tra quyền `CHILD_ADMIN_ALL` / `CONTENT_EDIT`, thu mẫu `16 kHz WAV` ẩn danh Zero-PII xuất manifest bất giao người nói `60/20/20`, ghi vết bắt buộc `SystemAuditEvent` & `AuditEvent`. |
| **Tổng** | **Toàn bộ bề mặt RESTful API `/v1/*`** | **`98`** | Đồng bộ 100% giữa `apps/api/src/http.ts` và `openapi.json` (`0` route demo) | Bộ lọc ngoại lệ toàn cục `SafeErrorFilter` chuẩn hóa mã lỗi & `correlationId`, quét sạch log qua `redactSensitiveLogText`. |

### 4.1.2. Hiện thực hóa Idempotency, Transactional Outbox và Streaming Audio Proxy

Trong `apps/api/src/platform.ts` và `apps/api/src/http-surface.ts`, ba kỹ thuật hạ tầng quan trọng được hiện thực hóa nhằm đảm bảo độ tin cậy cấp sản phẩm thực tế:

1. **Idempotency & Chống mồ côi đối tượng lưu trữ**: Khi trình duyệt gửi `POST /v1/attempts` kèm `Idempotency-Key`, hệ thống trả lại đúng bản ghi cũ nếu khóa đã tồn tại trong cùng `childId`. Khi tải tệp âm thanh qua `PUT /v1/attempts/:id/audio`, mỗi lần truyền được cấp một `uploadToken` riêng gắn vào khóa S3 `childId/dataEpoch/attemptId/checksum/uploadToken`; nếu mạng đứt giữa chừng (`UPLOAD_FAILED`), lần gửi lại kế tiếp tự động đưa khóa S3 dở dang trước đó vào bảng `CleanupTask`.
2. **Transactional Outbox kết hợp Đẩy tức thì (Fast-Path + Reconcile Loop)**: Ngay khi tệp âm thanh được xác nhận lưu vào S3, giao dịch PostgreSQL chuyển trạng thái sang `QUEUED` dưới khóa tư vấn `pg_advisory_xact_lock(4901)` (chống quá tải khi hàng đợi đạt trần 20 tác vụ) và kích hoạt đẩy job BullMQ ngay lập tức (loại bỏ độ trễ chờ nhịp quét). Song song đó, tiến trình nền `dispatch()` quét định kỳ mỗi 2 giây để tự động phục hồi các bản ghi `QUEUED` nếu Redis từng gián đoạn tạm thời, đồng thời thu hồi các job bị treo quá `90 giây` (`STALE_LEASE`).
3. **Phục vụ Giọng mẫu `HTTP 206 Range` & Proxy Bản thu Trẻ em `no-store`**:
 - Đối với tệp giọng mẫu công khai `.wav` (`http-surface.ts`), máy chủ hỗ trợ đầy đủ RFC 9110 `Accept-Ranges: bytes` và `HTTP 206 Partial Content`, giúp thẻ `<audio>` trên Safari/iOS và Chrome tua lại câu mẫu hoặc phát tốc độ chậm `0.8x` tức thì không bị câm tiếng.
 - Đối với bản thu giọng nói nhạy cảm của trẻ em (`GET /v1/attempts/:id/audio` và `GET /v1/admin/children/:id/attempts/:attemptId/audio`), hệ thống **không bao giờ cấp presigned URL công khai**, mà truyền byte trực tiếp qua tầng kiểm tra quyền sở hữu/`CHILD_ADMIN_ALL`, kiểm tra hạn lưu trữ 30 ngày (`isAttemptExpiredByRetention`), đính kèm header `Cache-Control: no-store, private, max-age=0` + `X-Content-Type-Options: nosniff` và ghi bản ghi kiểm toán `ATTEMPT_AUDIO_PLAYBACK` / `ADMIN_ATTEMPT_AUDIO_PLAYBACK`.

---

## 4.2. Hiện Thực Hóa Giáo Trình 5 Bậc và Pipeline Kiểm Định Âm Thanh Mẫu (`16 kHz PCM WAV`)

Để khắc phục hạn chế của kho dữ liệu khởi tạo ban đầu vốn chỉ tập trung vào danh từ đơn 1 âm tiết, hệ thống mở rộng mô hình dữ liệu `Exercise` và quy trình biên soạn học liệu thành **Tháp Ngữ âm Khoa học 5 Bậc**:

1. **Siêu dữ liệu sư phạm giàu ngữ nghĩa trên từng bài tập**:
 - `curriculumStage`: Định vị bài học vào đúng một trong 5 bậc (`STAGE_1_ARTICULATION` → `STAGE_5_DIALOGUE_STORY`). Hàm `inferCurriculumStage` tự động phân loại chính xác cả các học liệu kế thừa dựa trên sự hiện diện của `dialoguePrompt` (Bậc 5), `minimalPairText` (Bậc 2) và số lượng âm tiết / `contentUnit` (Bậc 3 & Bậc 4).
 - `phonologicalPair`, `minimalPairText`, `southernModelAudio` & `storyBranches`: Liên kết bài tập với đúng nhóm trong **10 nhóm đối lập âm vị** (7 nhóm âm đầu/thanh `l/n`, `tr/ch`, `s/x`, `r/d/gi`, `ng/ngh`, `c/k/q`, `hỏi/ngã` cùng 3 nhóm âm cuối `-n/-ng`, `-t/-c`, `-m/-p`), từ đối chứng tối thiểu 2 chiều (`350` cặp đối âm hai chiều), giọng đọc mẫu miền Nam song song giọng miền Bắc (`320` bài song giọng Bắc – Nam) và cấu trúc phân nhánh lựa chọn cốt truyện bằng giọng nói cho Game `G3` (`56` truyện phân nhánh).
 - `articulatoryCue` & `dialoguePrompt`: Cung cấp cấu trúc JSON hướng dẫn đặt lưỡi, hình môi, luồng hơi, ảnh khẩu hình trực quan `mouthAsset4d` và lời thoại mở đầu tình huống của Chim Chích.
2. **Pipeline chuẩn hóa và kiểm định âm thanh mẫu tiếng Việt (`16 kHz PCM WAV`)**:
 - Mọi tệp âm thanh giọng mẫu phục vụ 5 Bậc học đều được chuẩn hóa về định dạng **RIFF WAVE PCM 16-bit có dấu, đơn kênh (mono), tần số lấy mẫu `16.000 Hz`** — đồng nhất tuyệt đối với đầu vào của `Silero VAD` và `PhoWhisper`, giúp trình duyệt giải mã nhẹ nhàng và không phát sinh sai số lấy mẫu lại.
 - Trước khi đưa vào sử dụng, mỗi tệp âm thanh bắt buộc đi qua kiểm định tự động: thời lượng nằm trong dải hợp lệ `[400 ms, 15.000 ms]` (Quy tắc 8 của `validateContentItem`), biên độ `RMS` rõ ràng không bị cắt đỉnh (`clippingRatio <= 0.08`), và đối chiếu hậu kiểm qua mô hình ASR nội bộ để đảm bảo phát âm dấu thanh chuẩn xác.
 - Tổ chức thư mục tách biệt sạch sẽ ([Quyết định kiến trúc](../overnight/20261127/DECISIONS.md)): giữ nguyên bộ `159` tệp giọng người thật bản quyền mở `CC0-1.0` tại `apps/web/public/audio/curated-vi/`, cô lập bộ âm thanh mở rộng của giáo trình 5 Bậc tại `apps/web/public/audio/curriculum-v30/` (tuân thủ quy tắc `.gitignore` không đẩy tệp nhị phân `.wav` lên kho Git, được bảo vệ bởi `scripts/prepush-check.mjs`), kết hợp cùng `504` tranh minh họa SVG hình học không chứa thẻ `<text>`, `474` ảnh PNG `240×240` cho di động và `16` ảnh thiết kế trực quan tại `apps/web/public/assets/4d/`.
 - **Cổng kiểm toán nội dung và tín hiệu nghiêm ngặt `scripts/audit-content.ts --strict`**: Phân tích trực tiếp toàn bộ kho học liệu đã duyệt (cấu trúc RIFF/WAVE PCM `16.000 Hz` mono `16-bit`, `duration > 0,15s`, `RMS > 0,002`, khớp mã băm `SHA-256`, chuẩn hóa Unicode `NFC` và phân rã hợp lệ âm tiết miền Bắc `decomposeNorthernVietnameseSyllable`), xuất báo cáo [content-audit.json](../data/content-audit.json) xác nhận **`2.606 / 2.606` bài `APPROVED` hợp lệ (`invalidCount = 0`)** phủ trọn 5 Bậc (`S1: 297`, `S2: 598`, `S3: 841`, `S4: 568`, `S5: 302`) và 10 nhóm âm vị.

---

## 4.3. Hiện Thực Hóa Giao Diện Thế Giới trực quan, Phòng Khẩu Hình Kèm Gương Soi Cục Bộ và Bảng Chấm Tức Thì Cho Phụ Huynh

### 4.3.1. Kiến trúc 8 Module CSS và Bản đồ Quần đảo 5 Bậc trực quan

Giao diện Web (`apps/web`) được chia tách sạch sẽ thành **8 module CSS miền** (`apps/web/app/styles/{tokens,base,primitives,guest,child,games,adult,pages}.css` — dùng duy nhất `1` khối biến `:root`, `0` từ khóa `!important`, độ sâu khung lồng nhau tối đa `maxBoxDepth <= 2`):
- **Bề mặt Gia đình & Bé (`/`, `/library`, `/about`)**: Áp dụng phong cách **trực quan Tactile Diorama kết hợp SpeakUp Pop** với bộ 16 tài nguyên đồ họa trực quan (`hero-archipelago-4d.png`, 5 đảo `island-stage1..5-*-4d.png`, 3 trạng thái linh vật `mascot-chich-{idle,listen,celebrate}-4d.png`), chữ tiêu đề lớn rõ nét, nút chạm tối thiểu `44×44px` – `56px` và gỡ bỏ hoàn toàn các thuật ngữ kỹ thuật nội bộ khỏi bề mặt người dùng phổ thông.
- **Bản đồ Quần đảo 5 Bậc (`adventure-map-view.tsx`)**: Hiển thị trực quan hành trình từ Đảo Khẩu Hình (Bậc 1) đến Đảo Hội Thoại & Truyện Kể (Bậc 5), tự động đánh dấu bậc học hiện tại (`currentStage`) của bé và liên kết 1 chạm sang đúng bài luyện hoặc trò chơi trực quan tương ứng.

### 4.3.2. Phòng Hướng dẫn Khẩu hình, Gương soi Cục bộ và Thanh Karaoke Âm tiết

Trong `ChildPracticeView` (`apps/web/app/_ui/child-practice-view.tsx`), màn hình luyện nói được thiết kế tuân thủ nghiêm ngặt ngân sách **"1 nhiệm vụ = 1 màn hình"** (`1.00` màn hình ở độ phân giải Desktop `1440×900`, cả tranh minh họa lẫn nút thu âm tròn `.record-orb` `121×121px` đều nằm trọn trong khung nhìn đầu tiên không cần cuộn trang):

1. **Mô hình Khẩu hình trực quan trực quan & Phát mẫu tốc độ chậm `0.8x`**: Hàm `resolveMouthStudioAsset` tự động nạp mặt cắt khẩu hình trực quan tương ứng với cặp âm của bài học (`mouth-l-alveolar-4d.png`, `mouth-n-nasal-4d.png`, `mouth-retroflex-tr-s-4d.png`, `mouth-dental-ch-x-4d.png`), kèm chỉ dẫn ngắn gọn về vị trí đặt đầu lưỡi, hình dáng môi, luồng hơi và nút chuyển đổi tốc độ nghe mẫu (`1.0x` tự nhiên / `0.8x` chậm rõ từng âm tiết).
2. **Gương soi Khẩu hình Cục bộ (Zero-Network Local Mirror)**: Khi bé và phụ huynh mở chế độ Gương soi để tập đặt lưỡi/môi theo hình mẫu trực quan, trình duyệt gọi `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })` và gắn trực tiếp luồng `MediaStream` vào phần tử `<video muted playsInline>` có phép biến đổi lật gương ngang `transform: scaleX(-1)`. Tuyệt đối **không có `MediaRecorder` video, không chụp khung hình Canvas gửi đi và tự động gọi `track.stop()` giải phóng phần cứng camera ngay khi đóng ngăn gương hoặc chuyển trang**.
3. **Bảng Chấm Khích lệ Tức thì 1 Chạm cho Phụ huynh (`child.practice.toggle-ai-grade`)**:
 - Trong suốt lúc bé đang nhìn hình và phát âm, thẻ điểm chi tiết luôn ẩn mặc định (`parentGradeOpen = false`) để bé hoàn toàn thoải mái, tự tin cất tiếng.
 - Khi phụ huynh ngồi cạnh bấm nút *"Phụ huynh bấm xem AI chấm mấy điểm & Nghe lại"*, hệ thống mở thẻ `child.practice.instant-grading-card` hiển thị kết quả từ hàm `computeEncouragingAiScore` (`packages/contracts/src/ui-guardrails.ts`): **`10/10 điểm · 5/5 Sao`** (khớp trọn chữ và thanh điệu), **`9/10 điểm · 4/5 Sao`** (khớp chữ, lệch nhẹ dấu thanh), **`8/10 điểm · 4/5 Sao`** (gần khớp âm vị), **`6/10 điểm khích lệ · 3/5 Sao`** (khi gián đoạn kỹ thuật — không đổ lỗi cho bé), và tối thiểu **`5/10 điểm nỗ lực · 2/5 Sao`** (khi thu nhỏ tiếng), đi kèm chuỗi âm tiết AI nhận diện được, mẹo chỉnh khẩu hình của Chim Chích và trình phát `<audio controls>` phát lại ngay bản thu vừa nói (đồng bộ nhất quán sang cả `apps/mobile/src/PracticePanel.tsx`).

---

## 4.4. Hiện Thực Hóa 3 Trò Chơi Giọng Nói trực quan Trên HTML5 Canvas 60fps

Phân hệ trò chơi tại `apps/web/app/components/speech-games/` được tái cấu trúc toàn diện trong để vận hành mặc định ở chế độ **`VOICE_AI_LIVE`**:

| Thành phần mã nguồn | Vai trò kỹ thuật trong Engine Trò chơi Giọng nói | Kỹ thuật tối ưu hiệu năng & An toàn bộ nhớ |
|---|---|---|
| **`hub.tsx` & `stage.tsx`** | Điều phối chọn trò chơi (`G1`, `G2`, `G3`), lọc theo Bậc học (`STAGE_1..5`) & 7 cặp âm (`GamePairFocus`), quản lý máy trạng thái `GameTurnState` và gửi kết quả phiên `POST /v1/children/:id/game-sessions` | Ghim `key={child.id}` và `activeSessionChildIdRef` chống ghi nhầm phiên khi đổi hồ sơ trẻ; tự động hủy phiên an toàn khi unmount. |
| **`voice-turn-recorder.ts`** | Quản lý `AudioContext`, bộ lọc `17-tap Sinc FIR` xuất `Lossless 16 kHz PCM WAV`, trích xuất `RMS` + cao độ `F0` (`estimatePitchHzFromTimeDomain`), VAD tự dừng co giãn theo âm tiết (`350 / 560 / 840 ms`) và thăm dò `fast_partial=1` (`104.88 ms`) | Ngắt hoàn toàn phát telemetry khi nghỉ/tạm dừng/chấm (**`0 Hz` idle React churn**; `15.6 Hz` G1/G3, `25 Hz` G2 khi đang nói); thu hồi `URL.revokeObjectURL` và hủy `AbortController` an toàn. |
| **`non-la-runner-arcade.tsx` & `mouth-gym-warmup.tsx`** | Điều khiển vật lý nhảy vượt cọc `0.42x Voice Bullet-Time` giữa hơi nói và bài khởi động vận động môi – lưỡi 30 giây | Cập nhật trực tiếp phép biến đổi `transform` trên phần tử DOM/SVG qua `useRef` ở **`60fps`**, loại bỏ hoàn toàn `20–60 Hz` chu kỳ so khớp lại cây Virtual DOM của React. |
| **`sky-nonla-canvas.tsx` (`G1`)** | Vẽ cảnh bầu trời bậc thang trực quan cuộn parallax vô tận, tàu bay Nón Lá nhấp nhô theo năng lượng & $F_0$, tia laser sao vàng 48 khung hình và hệ hạt pháo hoa `FireworkParticle` | Đọc dữ liệu telemetry qua `propsRef.current` bên trong vòng lặp `requestAnimationFrame` đơn nhất — **0 lần khởi tạo lại Canvas context khi state React cập nhật ở 60fps**. |
| **`tone-crystal-canvas.tsx` (`G2`)** | Phân tích thanh điệu câu mục tiêu, vẽ đường ray cao độ chuẩn 6 thanh màu sắc riêng biệt, kim cương pha lê và vệt cao độ giọng nói thời gian thực của bé | Giảm số lượng hạt nổ từ `28` xuống `8` và tắt cuộn nền tự động ngay khi phát hiện cài đặt trợ năng `prefers-reduced-motion: reduce`. |
| **`story-quest-stage.tsx` (`G3`)** | Dựng sân khấu truyện kể làng quê trực quan có 16 đom đóm phản ứng theo biên độ giọng nói, bong bóng lời thoại tình huống của Chim Chích và dải thẻ Karaoke từng âm tiết | Ánh xạ trực tiếp mảng `syllables[]` từ `GameVoiceTurnResponse` sang 5 lớp trạng thái thị giác khích lệ kèm mô hình khẩu hình trực quan. |
| **`adult-dock.tsx` & `summary.tsx`** | Cung cấp nút bấm thủ công *"Gửi giọng / Phóng tia sáng!"*, nút nghe lại bản thu vừa nói của bé, chế độ dự phòng `ADULT_CONFIRM` (nhấn giữ `600 ms` + hoàn tác `3s`) và màn tổng kết Sao | Gỡ bỏ hoàn toàn tỷ lệ phần trăm hay phân số thắng/thua trên màn hình của trẻ; kèm tuyên bố minh bạch sư phạm `summaryDisclaimer`. |

---

## 4.5. Hiện Thực Hóa Hệ thống Quản trị Học liệu & Hồ sơ (`/workspace/admin`)

Để phục vụ công tác vận hành thực tế của quản trị viên hệ thống và đội ngũ chuyên môn, thành phần `AdminConsole` (`apps/web/app/_ui/admin-console.tsx`, trên nền giao diện **Clean Bento** hỗ trợ cả chế độ sáng và tối `adult-dark`) hợp nhất trọn vẹn **6 phân hệ quản trị toàn diện**:

```mermaid
flowchart LR
    ADM["Quản trị viên Tổng (ADMIN) · /workspace/admin & /quan-tri/thu-mau"] --> M1["1. Tổng quan & Sức khỏe Dịch vụ (:4000 / :8001 ONNX / :8002)"]
    ADM --> M2["2. Quản trị Hồ sơ Trẻ 360 (Tạo / Sửa Bậc học & Hồ sơ / Xóa mềm)"]
    ADM --> M3["3. Nghe lại Bản thu Kiểm tra CL & Ghim Lộ trình Bài học Riêng"]
    ADM --> M4["4. Quản trị Tài khoản (npm run admin:create, OTP 2FA & Email Logs)"]
    ADM --> M5["5. CMS Kho Học liệu 5 Bậc (2.606 Bài Hợp lệ, AI Draft & Bulk Status)"]
    ADM --> M6["6. Phòng Thu Mẫu /quan-tri/thu-mau (100 Cặp Tối Thiểu · Xuất 60/20/20) & Kiểm Toán"]

    M2 --> AUD["Ghi vết bắt buộc SystemAuditEvent & AuditEvent"]
    M3 --> AUD
    M4 --> AUD
    M5 --> AUD
    M6 --> AUD
```

1. **Bảng điều khiển Tổng quan & Vận hành (`GET /v1/admin/overview`, `GET /v1/admin/ops-metrics`)**: Cung cấp cái nhìn tức thời trên `1.16` màn hình về tổng số gia đình, hồ sơ trẻ đang hoạt động, phân bố học liệu theo 5 Bậc và trạng thái duyệt, độ sâu hàng đợi BullMQ, tỷ lệ thành công/lỗi kỹ thuật của đường ống giọng nói và trạng thái sẵn sàng của mô hình `phowhisper-base-vi-5stage-v4` trên `:8001`.
2. **Quản trị Toàn diện Hồ sơ Trẻ em toàn diện (`/v1/admin/children*`)**: Cho phép tìm kiếm, lọc và mở hồ sơ chi tiết toàn diện (`AdminChildDetail360Response`) của bất kỳ bé nào trên hệ thống: xem biệt danh, nhóm tuổi (`4-6` / `7-8`), trạng thái đồng ý thu âm (`consentActive`), đồng thuận của trẻ (`assentGrantedAt`), bậc học hiện tại (`currentStage`), các cặp âm trọng tâm (`focusPhonemePairs`), lịch sử các lượt luyện nói gần nhất và thống kê phiên chơi 3 Trò chơi Giọng nói. Quản trị viên cũng có thể hỗ trợ tạo mới, cập nhật bậc học/cặp âm ưu tiên hoặc thực hiện xóa mềm tẩy định danh hồ sơ theo yêu cầu hỗ trợ của phụ huynh.
3. **Nghe lại Bản thu Kiểm tra Chất lượng & Gán Lộ trình Cá nhân hóa**: Ngay trong khung chi tiết toàn diện của bé, khi `consentActive === true`, quản trị viên có thể bấm phát lại bản thu âm thực tế của từng lượt luyện qua luồng bảo vệ `/v1/admin/children/:id/attempts/:attemptId/audio` để đối chứng chất lượng nhận dạng của AI, đồng thời chọn danh sách bài tập theo 5 Bậc và ghim bài ưu tiên (`pinnedExerciseId`, `targetSessionsPerWeek`) lưu thành phiên bản mới qua `PUT /v1/admin/children/:id/plan`.
4. **Quản trị Tài khoản Người dùng & Nhật ký Email OTP (`/v1/admin/users*`, `/v1/admin/email-logs`)**: Tạo tài khoản mới, phân quyền giữa 3 vai trò (`PARENT`, `CONTENT_EDITOR`, `ADMIN`), khóa/mở khóa tài khoản vi phạm, cấp mã đặt lại mật khẩu một lần và tra cứu trạng thái chuyển phát OTP (`recipientMasked` đã che định danh).
5. **CMS Học liệu Khoa học 5 Bậc & Kiểm duyệt Hàng loạt (`/v1/admin/exercises*`, `/v1/admin/content-review/*`)**: Hỗ trợ cả `CONTENT_EDITOR` (soạn thảo, sinh nháp bằng trợ lý AI Zero-PII `/v1/ai/content-draft`) và `ADMIN` (phê duyệt xuất bản). Hàm chốt chặn `hasRealReviewableMedia` bắt buộc kiểm tra bài tập phải có tệp giọng mẫu `.wav` hợp lệ (và tranh minh họa hợp lệ đối với bài gọi tên hình `PICTURE_NAMING`) kèm nguồn gốc bản quyền rõ ràng trước khi nút `Phê duyệt (APPROVED)` được kích hoạt, ngăn chặn tuyệt đối việc xuất bản học liệu rỗng ra giao diện của trẻ.
6. **Nhật ký Kiểm toán Bất biến, Phòng Thử Giọng `/voice-lab` & Phòng Thu Mẫu Nghiên cứu `/quan-tri/thu-mau` (`/v1/admin/audit-events`, `/v1/admin/voice-samples*`)**: Hiển thị toàn bộ lịch sử thao tác nhạy cảm trong 90 ngày, tích hợp bàn thử nghiệm nóng `/voice-lab` và phân hệ **`/quan-tri/thu-mau`** (`apps/web/app/quan-tri/thu-mau/page.tsx`) cho phép thu âm trực tiếp `100` cặp tối thiểu tiếng Việt miền Bắc (`docs/data/word-pairs-v1.json`) ở định dạng chuẩn `16 kHz PCM WAV` với mã người đọc ẩn danh Zero-PII (`speakerId`), hộp kiểm xác nhận đồng ý bắt buộc, lưu vào Docker volume `speakup_voicesamples` và xuất tệp manifest chia tách bất giao người nói **`60% train / 20% val / 20% test`** phục vụ kiểm định mô hình.

---

## 4.6. Hiện Thực Hóa Bốn Bề Mặt Mới (`/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau`), Ứng Dụng Di Động `apps/mobile` và Triển Khai VPS HTTPS

Trong phiên bản **`v1.0.0 – v1.1.0`**, toàn bộ hệ thống giao diện Web (Next.js `16.5.1`), ứng dụng di động React Native (`apps/mobile`) và kịch bản vận hành VPS đã được nâng cấp đồng bộ lên chuẩn sản xuất thực tế:

1. **Bốn bề mặt Web trọng tâm mới (`/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau`) & Liên thông Chủ đề Sáng/Tối (`adult-dark`)**:
 - **Lộ trình Học Hằng ngày `/hoc` (`apps/web/app/hoc/page.tsx`)**: Hiện thực hóa cây kỹ năng 5 chặng thích nghi theo `learnerProfile` (`NORTH_STANDARD` và `ETHNIC_MINORITY`), vòng tiến độ phút học hằng ngày (`DailyProgress`), huy hiệu Chuỗi ngày Nhân văn kèm khiên bảo lưu tuần (`streakFreezes`), phiên học 8 lượt trộn tự động `70/20/10` từ 5 hộp Leitner (`ReviewItem`), Bước 1 Nghe-Chọn ở tốc độ `0,8×` + sơ đồ SVG đường lượn cao độ & khép khẩu hình âm cuối cho học sinh `ETHNIC_MINORITY`, và thẻ phản hồi tô màu 3 phần âm tiết (**Âm đầu · Vần & Âm cuối · Thanh điệu**) từ `wav2vec2-vi-north-pron-v2`.
 - **Trò chơi Giọng nói `60fps` `/mua-chu` (*Mưa chữ* — `apps/web/app/mua-chu/page.tsx`)**: Kết xuất các thẻ từ rơi mượt ở `60fps` trên HTML5 Canvas, thu đoạn giọng ngắn `<= 1,5s` định dạng `16 kHz PCM WAV` gửi tới `POST /v1/children/:id/pronunciation-quick` để bắt từ thời gian thực và đồng bộ trực tiếp kết quả vào hộp Leitner.
 - **Góc Phụ huynh Định tính `/phu-huynh` (`apps/web/app/phu-huynh/page.tsx`)**: Hiển thị tiến bộ hoàn toàn định tính (`0` ký hiệu `%`), công tắc cấp/thu hồi đồng ý thu âm rõ ràng, danh sách các lượt thu chưa rõ (`UNCLEAR`) để cha mẹ nghe lại và bấm xác nhận bất biến (`idempotent`), bảng tách riêng tiến độ **Thanh điệu vs. Phụ âm cuối** cho hồ sơ `ETHNIC_MINORITY` và nút in phiếu tóm tắt tuần chuẩn khổ **A4** (`@media print`).
 - **Thư viện `/library`, Phòng Thử Giọng `/voice-lab` (`1.61` màn) & Chính sách Bảo mật Trình duyệt**: `/library` hỗ trợ lọc 5 Bậc và nghe đối chiếu song giọng Bắc – Nam; `/voice-lab` tích hợp 8 nhóm đối âm kèm mặt cắt giải phẫu thanh đạo `SagittalVocalTractCoach`; cấu hình `Permissions-Policy: camera=(self), microphone=(self), geolocation=()` đồng bộ từ `apps/web/next.config.mjs` tới `infra/vps/Caddyfile` và vượt qua trọn vẹn **`10/10` cổng đo định lượng bố cục Google Chrome (`G-L1..G-L10`)**.
2. **Đồng bộ Toàn diện Ứng dụng Di động `apps/mobile` (Expo / React Native — `53/53` bài kiểm thử `PASS`)**:
 - **Đấu trường 3 Game Giọng nói Di động (`speech-games-logic.ts`, `speech-games-ui.tsx`)**: Khởi chạy mặc định ở chế độ **`VOICE_AI_LIVE`**, hỗ trợ đầy đủ `G1`, `G2`, `G3`, bộ thanh lọc 5 Bậc học (`STAGE_1..5`) và phát đối chiếu giọng mẫu miền Bắc / miền Nam (`SOUTH_HOME`).
 - **Phòng Luyện nói & Bảo vệ Quyền riêng tư Di động (`PracticePanel.tsx`, `App.tsx`)**: Xác thực tài khoản thực qua Email OTP / JWT (không còn bất kỳ nút đăng nhập giả lập demo/sandbox nào), hiển thị dải căn chỉnh từng âm tiết và 3 bước mẹo đặt lưỡi – môi – hơi trong thẻ chấm khích lệ của Phụ huynh (ẩn chữ mục tiêu đối với bài `PICTURE_NAMING`). Bộ đếm khóa tuần tự `voiceTurnSeqRef` hủy và xóa tệp ghi âm tạm tức thời (`deleteLocalUriQuietly`) ngay khi ứng dụng chuyển xuống nền hoặc thoát màn hình, tuân thủ tuyệt đối yêu cầu `R-11`.
3. **Triển khai Sản xuất Cô lập Tài nguyên trên VPS Dùng chung (`scripts/vps/*.sh`, [vps-runbook.md](../ops/vps-runbook.md))**:
 - Vận hành ở chế độ `APP_ENV=production` tại **`https://speakup.160-250-133-168.sslip.io`** (kho mã chính thức `https://github.com/Tuanhimmnz/SpeakUp_Kids.git`) bằng bộ ghép 3 tệp Compose (`docker-compose.prod.yml` + `docker-compose.https-only.yml` chỉ mở `:443` qua Caddy TLS-ALPN + `docker-compose.resources.yml` áp trần cứng `mem_limit`/`cpus`), giữ nguyên vẹn 100% các dịch vụ đồng cư trú (`nginx :80`, `reading-practice-web`, `tg-relay`).
 - `deploy.sh` tự động chạy `scripts/seed-v30-5stage-curriculum.ts` nạp đủ `2.606` bài học 5 Bậc, kiểm chứng trực tiếp các tệp ONNX của **`wav2vec2-vi-north-pron-v2`** trong volume `speakup_models` (`/models/wav2vec2-vi-north-pron-v2/`), `healthcheck.sh` thăm dò nội bộ qua `docker exec` xác nhận `pronReady: true` + HTTPS công khai, và `backup.sh` sao lưu đồng thời cả `PostgreSQL` (`.sql.gz`) lẫn kho mẫu thu âm `speakup_voicesamples` (`speakup-voicesamples-<timestamp>.tar.gz`, `chmod 600`, xoay vòng 7 bản).

---

## 4.7. Tiểu Kết Chương 4

Chương 4 đã trình bày chi tiết cách thức hiện thực hóa đồng bộ toàn bộ hệ sinh thái **SpeakUp Kids (`v1.1.0`)**: Backend **`98` OpenAPI operations (`0` route demo)** trên **`27` Prisma models** tối ưu truy vấn `O(1)` an toàn tương tranh, Giáo trình Khoa học 5 Bậc `2.606 / 2.606` bài hợp lệ chuẩn `16 kHz PCM WAV`, bốn bề mặt mới (`/hoc` Leitner 5 hộp + `ETHNIC_MINORITY`, `/mua-chu` `WordRain` `60fps`, `/phu-huynh` `0` `%`, `/quan-tri/thu-mau` xuất `60/20/20`), 3 Game 4D Canvas `60fps`, CMS Tổng 360°, ứng dụng di động `apps/mobile` và hạ tầng triển khai HTTPS VPS cô lập tài nguyên. Toàn bộ hệ thống này được đặt dưới quy trình kiểm thử tự động và đánh giá thực nghiệm nghiêm ngặt trình bày tại [Chương 5](./CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md).
