# CHƯƠNG 3: PHÂN TÍCH, THIẾT KẾ HỆ THỐNG, BẢO MẬT DỮ LIỆU TRẺ EM VÀ CƠ CHẾ LỘ TRÌNH HỌC & TRÒ CHƠI GIỌNG NÓI

Từ nền tảng ngữ âm học tiếng Việt, bộ chấm âm vị **`wav2vec2-vi-north-pron-v2` (`int8` ONNX phi khóa `1,59×` · Bộ đệm `@lru_cache(2048)` CTC G2P · Vòng đệm đo lường `/ready` `maxlen = 128` · Giải mã WAV Đa Định Dạng `5,1×` · `DSP v2.1` + Vector Hóa Lô CTC `v2.2` + Chống Nhiễu, Khử Vang Lớp Học, Đo Nhịp Điệu & Hình Dạng Đường Nét `F0` 6 Thanh `v2.3.0–v2.9.0`)** và mô hình dự phòng `PhoWhisper` đã xác lập tại [Chương 2](./CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md), chương này trình bày chi tiết phân tích và thiết kế kiến trúc tổng thể của hệ thống **SpeakUp Kids (`v2.9.0`)**: kiến trúc Monorepo đa dịch vụ vận hành chuẩn sản xuất (`0` chế độ demo/sandbox, bộ đệm danh mục bài học `O(1)` TTL `30s`, hỗ trợ tiêu đề `WAVE_FORMAT_EXTENSIBLE` `0xFFFE`, rào chống chèn mã SVG & bộ đệm LRU `512` mục tài nguyên công khai, che giấu `Cookie`/`Set-Cookie` & khóa bí mật trong nhật ký, hạn mức công bằng theo tài khoản chống lỗi `429` mạng NAT dùng chung, truyền phát âm thanh phân mảnh `Range`/`ETag` giới hạn bộ nhớ, báo cáo tiến bộ một lượt `O(N)`, gợi ý bài học một lượt `O(E + S)` nhanh gấp `50×–150×` & lọc thư viện nhận diện âm cuối/cặp `hỏi–ngã`/từ vùng miền, thu gọn định kỳ có biên `pruneExpiredAuthArtifacts` `take: 500`, quét thu hồi chủ động bộ đệm hạn mức qua nửa đêm `Asia/Ho_Chi_Minh` `sweepStaleVnDayDailyPathCaches`, lọc sạch ký tự xuống dòng tiêu đề thư SMTP `sanitizeMailHeaderField`, hạn ngạch `consumeQuota` kèm thu hồi xô hết hạn `O(1)` `maxKeys = 10.000`, trần `consumedMfaTokens <= 10.000`, bảng kế hoạch bài học `PracticePlanPanel` đủ 10 nhóm âm vị, đếm ngược gửi lại OTP `60s` `AdultAuthPanel`, phím tắt duyệt hàng đợi `J/K/Space/X` & xuất CSV chống chèn công thức trên `/workspace`, telemetry bộ nhớ Worker không PII, cứng hóa kiểm tra nhị phân `RIFF/WAV`, khóa tài khoản `423 ACCOUNT_LOCKED`, hàng rào đọc quá hạn `30` ngày, trần luồng Worker `512 KiB` & `503 MODEL_BUSY`), mô hình phân quyền tinh gọn 3 vai trò thực tế gắn với Hệ thống Quản trị Học liệu & Hồ sơ, thiết kế cơ sở dữ liệu quan hệ **`27` models** (+ migration `perf_composite_indexes`), thiết kế lộ trình học hằng ngày `/hoc` (nhãn âm vị chính tả học đường hợp nhất xuyên suốt `/hoc` & `/voice-lab`, giữ bền tốc độ nghe chậm `0,78×`/`0,8×` & `preservesPitch` qua `onloadedmetadata`, nghe chậm `0,8×` thử nhanh trang chủ, đoàn tàu tách tiếng khớp thời lượng âm thanh, khởi tạo 10 nhóm âm, nhịp 3 phách cụm từ, nạp trước âm thanh dự đoán, nghe đối chiếu cặp âm 1 chạm, trình nghe đối âm `Mẫu ↔ Đối` & URL lọc chia sẻ trên `/library`, hàng đợi RAM `HocPendingDailyTurnQueue`, mặc định tiền đọc viết `4–6` tuổi, WAI-ARIA `aria-live` & phím tắt, Gương khẩu hình tại máy RAM-only, mặt cắt thanh đạo đủ `10/10` nhóm âm gồm `c/k/q`, `Mouth Gym` chuẩn hóa cao độ trượt, vòng *Ôn lại từ chưa tròn* `+5 XP`, Gương giọng tự thân `0,8×`, 3 Nhiệm vụ nhỏ hằng ngày, Giỏ thẻ nhớ lâu Leitner 5 hộp + Ghi chú hỗ trợ tiếng mẹ đẻ vùng cao Zero-PII `ETHNIC_MINORITY`), tổ hợp **5 Trò chơi Giọng nói `60fps` hợp nhất ONNX (`G1..G5`)** (ước lượng cao độ `MPM` không cấp phát nhanh gấp `4,0×`, `/mua-chu` Adaptive WordRain 2.0 & `/non-la-jump` Nón Lá Vượt Đồng tích hợp nghe khởi động `0,8×` 1 chạm, cổng đồng ý & 5 bộ cặp đơn âm cùng 3 trò chơi 4D `G1/G2/G3` có phát chậm `0,78×`, dải giai điệu mục tiêu 6 thanh trên `G2`, nạp trước nhánh truyện & gợi mở đối thoại `PEER` trên `G3`, đi kèm trần chống cày điểm máy chủ `<= 150 XP` & `<= 20 phút`/ngày/nguồn), Góc Phụ huynh `/phu-huynh` (biểu đồ 7 ngày `Asia/Ho_Chi_Minh` kèm trợ năng SVG `<title>`/`<desc>`, tổng kết *Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu*, thẻ *Gợi ý 5 phút tối nay cùng con* có nghe giọng mẫu Bắc `16 kHz` 1 chạm + `0,8×`, ghim `1–3` nhóm âm trọng tâm, phiếu A4 gấp đôi kèm dải ngữ cảnh không PII), Phòng Thu Mẫu `/quan-tri/thu-mau` (Auto-QC 16 kHz PCM + tổng hợp `5.000` mẫu + tự chuyển cặp + lọc người đọc + giọng mẫu Bắc + kiểm lô ONNX phiên thu 1 chạm) và kiến trúc bảo mật Zero-PII tuân thủ pháp luật Việt Nam giai đoạn 2025–2026.

---

## 3.1. Thiết Kế Kiến Trúc Tổng Thể Monorepo và Ranh Giới Dịch Vụ

Hệ thống được thiết kế theo kiến trúc **Modular Monolith cho miền nghiệp vụ cốt lõi kết hợp các dịch vụ xử lý tín hiệu Python phi trạng thái cô lập trên mạng nội bộ (`127.0.0.1`)** ([Thiết kế hệ thống](../architecture/system-design.md), [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md)):

```mermaid
flowchart TB
    subgraph Clients["Tầng Giao Diện Người Dùng (Client Layer)"]
        WEB["Web App (apps/web) · Next.js 16.5.1 + React 19 + Canvas 60fps · /hoc | /mua-chu | /phu-huynh | /quan-tri/thu-mau | CMS 360"]
        MOB["Mobile App (apps/mobile) · Expo / React Native · withLocalPrivacy + Đồng bộ Điểm Khích Lệ"]
    end

    subgraph Contracts["Tầng Hợp Đồng Dùng Chung (Shared Contracts)"]
        ZOD["@speakup/contracts · 98 OpenAPI Operations (0 Demo) | Leitner 5 Hộp | Ngữ âm 5 Bậc | Guardrails"]
    end

    subgraph Backend["Tầng Nghiệp Vụ & Điều Phối (apps/api - NestJS :4000)"]
        HTTP["API Controller & Media Proxy · Auth/OTP/2FA | RBAC 3 Vai trò | Audio Range/No-Store"]
        CORE["Platform Core Service · Khóa FOR UPDATE + dataEpoch | DailyPath & Leitner | Admin 360"]
        WRK["BullMQ Worker (concurrency = 1) · Lease 90s | Đối sánh NFC & Căn chỉnh Âm tiết"]
    end

    subgraph DataInfra["Tầng Lưu Trữ & Hàng Đợi Nội Bộ (Portable / VPS Infra)"]
        PG[("PostgreSQL 17 · 27 Models + Tombstone Ledger")]
        RD[("Redis + BullMQ · Hàng đợi Xử lý Âm thanh")]
        S3[("S3Proxy & speakup_voicesamples · Audio Trẻ <= 30d + Mẫu Thu Ẩn Danh")]
    end

    subgraph LocalAI["Tầng Trí Tuệ Nhân Tạo Nội Bộ (Loopback 127.0.0.1)"]
        ASR["Speech Service (:8001) · Zero-Disk | wav2vec2-vi-north-pron-v2 ONNX int8 (48 Âm vị + 6 Thanh) + PhoWhisper Fallback"]
        AIB["AI Service (:8002) · ChildDataFirewall (Zero-PII) | vi_10k_brain_v1 (6-Head STE-FP16) + Qwen ONNX + Gemini Hybrid"]
    end

    WEB --> HTTP
    MOB --> HTTP
    WEB -.-> ZOD
    MOB -.-> ZOD
    HTTP -.-> ZOD
    HTTP --> CORE
    CORE --> PG
    CORE --> S3
    CORE --> RD
    RD --> WRK
    WRK --> PG
    WRK --> S3
    WRK --> ASR
    HTTP --> ASR
    CORE --> AIB
```

### Bảng phân định trách nhiệm các phân hệ trong Monorepo

| Phân hệ | Đường dẫn kho mã | Công nghệ chủ đạo | Trách nhiệm thiết kế & Ranh giới bảo mật |
|---|---|---|---|
| **Giao diện Web trực quan, `/hoc` & CMS** | `apps/web` | Next.js `16.5.1`, React `19.2.3`, HTML5 Canvas, WebAudio | Phục vụ Trang chủ, Lộ trình Hằng ngày `/hoc` (Leitner 5 hộp + `ETHNIC_MINORITY`), Game `60fps` `/mua-chu` (`WordRain`) & 3 Game 4D, Góc Phụ huynh `/phu-huynh`, Phòng Thu Mẫu `/quan-tri/thu-mau` và CMS Tổng 360° `/workspace/admin`. Lưu JWT thuần trong RAM. |
| **Ứng dụng Di động** | `apps/mobile` | Expo / React Native, TypeScript | Trải nghiệm luyện nói và trò chơi trên iOS/Android, cưỡng chế `allowBackup=false`, tự động xóa tệp ghi âm tạm khi xuống nền hoặc đăng xuất. |
| **Gói Hợp đồng & Ngữ âm** | `packages/contracts` | TypeScript `5.9.3`, Zod | Nguồn sự thật duy nhất sinh tự động `openapi.json` (**`98` operations**, `0` route demo), hợp đồng lộ trình hằng ngày `daily-path.ts`, phân tích âm tiết NFC, căn chỉnh `analyzeVietnameseUtteranceAlignment` và rào từ cấm. |
| **Backend API & Worker** | `apps/api` | NestJS `11.2.12`, Prisma `6.19.3`, BullMQ `5.81.5` | Kiểm soát độc quyền cơ sở dữ liệu PostgreSQL (**`27` models**), xác thực OTP/TOTP, RBAC 3 vai trò, khóa dòng `FOR UPDATE` + `dataEpoch`, máy trộn Leitner `70/20/10`, Transactional Outbox và quản lý mẫu giọng nghiên cứu ẩn danh. |
| **Dịch vụ Chấm Âm vị & ASR Nội bộ** | `services/speech` | Python FastAPI, `onnxruntime` CPU `int8`, `faster-whisper` (`int8`), `Silero VAD` | Bộ xử lý tín hiệu phi trạng thái tại `127.0.0.1:8001`: chạy bộ chấm chính **`wav2vec2-vi-north-pron-v2`** (`48` âm vị miền Bắc + `NorthernToneHead` 6 thanh + `Forced-Alignment GOP` & `LLR`, `0` PyTorch runtime) cùng nhánh dự phòng `PhoWhisper` ghim `SHA-256`, **không kết nối DB**. |
| **Dịch vụ Trợ lý AI Sư phạm** | `services/ai` | Python FastAPI, NumPy `float16`, ONNX, Gemini Hybrid | Hoạt động tại `127.0.0.1:8002`: chặn cứng mọi trường dữ liệu trẻ em (`422 AI_FORBIDDEN_INPUT_FIELD`) trước khi cung cấp gợi ý lọc chủ đề, tóm tắt tuần cho phụ huynh và nháp học liệu cho biên tập viên. |

---

## 3.2. Thiết Kế Mô Hình Phân Quyền 3 Vai Trò Thực Tế và Hàng Rào `dataEpoch`

### 3.2.1. Tinh gọn mô hình phân quyền 3 vai trò gắn với Hệ thống Quản trị Học liệu & Hồ sơ

Trong các phiên bản thử nghiệm trước, hệ thống chia nhỏ tới 7 vai trò người lớn (`PARENT`, `CO_GUARDIAN`, `SPECIALIST`, `SUPERVISOR`, `CONTENT_EDITOR`, `AUDITOR`, `ADMIN`), dẫn đến sự phân mảnh giao diện nghiêm trọng và nghịch lý vận hành: quản trị viên cao nhất (`ADMIN`) lại bị chặn `403/404` không thể xem danh sách trẻ, không kiểm tra được lịch sử bản thu hay hỗ trợ gán lộ trình bài học ([AUDIT.md](../overnight/20261127/AUDIT.md) — `GAP-04`).

Theo quyết định kiến trúc [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), hệ thống tinh gọn bề mặt sản phẩm về đúng **3 vai trò vận hành thực tế** (trong khi tầng `apps/api/src/security.ts` vẫn duy trì bảng ánh xạ `ROLE_ALIASES` để tương thích ngược tuyệt đối với dữ liệu lịch sử):

| Vai trò chính | Tên hiển thị sản phẩm | Tập quyền hạn (`PermissionName` trong `security.ts`) | Phạm vi thao tác & Cơ chế kiểm soát |
|---|---|---|---|
| **`PARENT`** | **Gia đình & Bé** | `CHILD_READ_OWNED`, `CHILD_WRITE_OWNED`, `CHILD_DELETE_OWNED` | Tạo và quản lý hồ sơ con ruột, cấp/thu hồi đồng ý thu âm, đồng hành cùng bé luyện 5 Bậc & chơi 3 Trò chơi Giọng nói, mở thẻ chấm khích lệ 1 chạm, xem báo cáo 14 ngày và xuất/xóa dữ liệu của con. |
| **`CONTENT_EDITOR`** | **Biên tập Học liệu** | `CONTENT_EDIT` | Truy cập Studio Học liệu để biên soạn bài tập theo 5 Bậc, gắn cặp âm tối thiểu, cấu hình mẹo khẩu hình trực quan, kiểm tra tệp giọng mẫu `.wav` / tranh `.svg` và gửi vào hàng đợi chờ duyệt. Tuyệt đối không truy cập dữ liệu trẻ em. |
| **`ADMIN`** | **Quản trị viên Tổng (Master CMS toàn diện)** | `CHILD_ADMIN_ALL`, `ACCOUNT_ADMIN`, `CONTENT_EDIT`, `CONTENT_APPROVE`, `AUDIT_READ_SYSTEM`, `OPS_METRICS_READ` | Quản trị toàn diện hệ thống trên `/workspace/admin`: quản lý tài khoản người dùng, xem/cập nhật hồ sơ chi tiết của tất cả các bé, nghe lại bản thu kiểm tra chất lượng, gán kế hoạch bài học riêng, phê duyệt hàng loạt học liệu 5 Bậc và giám sát nhật ký kiểm toán. |

**Ràng buộc kiểm toán bất biến, Gỡ bỏ hoàn toàn Chế độ Demo, Cứng hóa Bảo mật Nhị phân & Bộ đệm Danh mục `O(1)` (`v2.9.0`)**:
- **Không vượt rào đồng ý gia đình & Hàng rào đọc 30 ngày toàn diện**: Quyền quản trị tổng của `ADMIN` không vượt qua quyền tự quyết của gia đình. Khi phụ huynh chưa cấp đồng ý hoặc đã thu hồi đồng ý (`consentActive = false`), ngay cả `ADMIN` cũng bị từ chối phát âm thanh (`409 CONSENT_REQUIRED`) vì bản thu đã bị hủy theo kỷ nguyên dữ liệu; đồng thời mọi truy vấn đọc (`getAttempt`, `streamAttemptAudio`, `reviews`, `legacyProgress`, `progressReport`, `adminChildDetail360`) đều cưỡng chế **hàng rào hết hạn lưu trữ `30` ngày ngay tại thời điểm đọc**. Mọi thao tác đọc chi tiết hồ sơ, sửa lộ trình học hoặc phát lại âm thanh từ Master Admin CMS đều bắt buộc ghi bản ghi bất biến vào bảng `SystemAuditEvent` và `AuditEvent`.
- **Xóa bỏ triệt để Cửa hậu Đăng nhập Demo, Khóa Tài khoản `423 ACCOUNT_LOCKED` Thu hồi Xô `O(1)` & Chống Fuzz Nhị phân (`npm run admin:create`)**: Toàn bộ cơ chế đăng nhập nhanh giả lập và tài khoản mẫu `demo.*@example.test` đã được gỡ bỏ hoàn toàn khỏi hệ thống sản xuất (`0` route demo trên OpenAPI). Hệ thống áp dụng khóa tạm tài khoản sau `5` lần xác thực sai liên tiếp trong `15` phút (`423 ACCOUNT_LOCKED`, tách riêng `lockedBuckets` và `failureBuckets` với quét thu hồi `O(1)` & trần cứng `maxKeys = 10.000` chống tấn công phun khóa lỗi đơn lẻ đẩy bật khóa `423`), kiểm tra đầy đủ biên subchunk và thời lượng `RIFF/WAV` trên API/Web/audit, giới hạn luồng phản hồi tại Worker tối đa `512 KiB` kèm telemetry bộ nhớ chuẩn hóa mã tương quan không PII và bảo vệ đồng thời tại dịch vụ tiếng nói với mã `503 SPEECH_UNAVAILABLE` (`MODEL_BUSY`). Tài khoản `ADMIN` đầu tiên được khởi tạo tường minh thông qua công cụ CLI tương tác `scripts/admin-create.ts` (`npm run admin:create`): nhập mật khẩu ẩn qua TTY (`>= 12` ký tự gồm chữ và số, không ghi xuống đĩa), tự động kích hoạt xác thực hai bước qua Email OTP (`emailOtpEnabled = true`, `ADMIN_FORCE_EMAIL_OTP=true`), ghi vết `ADMIN_CLI_CREATED` / `ADMIN_CLI_PROMOTED` vào `SystemAuditEvent` và hỗ trợ cờ `--purge-demo` dọn sạch dữ liệu mẫu di sản.
- **Khử truy vấn N+1 bằng 3 Truy vấn Gộp `O(1)` An toàn Kỷ nguyên (`adminListChildren`), Bộ đệm Danh mục Bài học `O(1)` TTL `30s` & Hệ thống Chỉ mục Tổ hợp (`perf_composite_indexes`)**: Thay vì lặp $4N + 2$ câu truy vấn theo từng trẻ (lên tới `452` câu truy vấn với 150 hồ sơ), hệ thống gộp toàn bộ thống kê lượt luyện, phiên chơi Trò chơi Giọng nói và lịch sử đồng ý mới nhất về **đúng 3 truy vấn SQL `$queryRaw` độ phức tạp `O(1)`**, kết nối chặt qua điều kiện `JOIN "ChildProfile" c ON c.id = a."childId" AND c."consentActive" = true AND c."dataEpoch" = a."dataEpoch"` kết hợp `LEFT JOIN LATERAL` và các migration chỉ mục tổ hợp PostgreSQL (`20261127235000_v31_composite_indexes` & `20261213223000_perf_composite_indexes`), đồng thời bổ sung `projectedEligibleCatalogCache` (TTL `30s` + chỉ mục từ chuẩn hóa `Map<string, string>` tự hủy tức thì khi sửa/duyệt bài học) loại bỏ quét `1.500–2.000` dòng trên `dailyPath` và `completeDailyTurn` kèm hạn ngạch `consumeQuota` theo tài khoản.

### 3.2.2. Kiểm soát tương tranh bi quan `SELECT ... FOR UPDATE` và hàng rào `dataEpoch`

Để giải quyết triệt để bài toán đua đồng thời (*Race Condition*) khi Phụ huynh bấm **"Thu hồi đồng ý"** đúng vào khoảnh khắc Worker vừa chạy xong mô hình `PhoWhisper` và chuẩn bị ghi kết quả xuống cơ sở dữ liệu, hệ thống thiết kế cơ chế khóa dòng bi quan kết hợp kỷ nguyên dữ liệu đơn điệu `dataEpoch`:

```mermaid
sequenceDiagram
    autonumber
    participant P as "Phụ huynh (Web/Mobile)"
    participant API as "NestJS API (Platform)"
    participant DB as "PostgreSQL (FOR UPDATE)"
    participant W as "BullMQ Worker"
    participant ASR as "PhoWhisper (:8001)"

    W->>DB: BEGIN · SELECT ChildProfile FOR UPDATE (epoch = 1)
    DB-->>W: Cấp leaseToken (TTL 90s), status = PROCESSING · COMMIT
    W->>ASR: POST /v1/transcriptions (audio bytes trong RAM)
    Note over P,DB: Trong lúc ASR đang suy luận, Phụ huynh bấm Thu hồi đồng ý!
    P->>API: PUT /v1/children/:id/consent (granted = false)
    API->>DB: BEGIN · SELECT ChildProfile FOR UPDATE
    API->>DB: Tăng dataEpoch = 2, consentActive = false, assentGrantedAt = null
    API->>DB: Xóa speech/evaluation cũ, leaseToken = null, tạo CleanupTask xóa S3 · COMMIT
    API-->>P: 200 OK (Đã thu hồi tức thời)
    ASR-->>W: Trả về transcript tiếng Việt
    W->>DB: BEGIN · SELECT ChildProfile FOR UPDATE (xin khóa lại trước khi ghi)
    DB-->>W: Đọc thấy consentActive = false & child.dataEpoch (2) != attempt.dataEpoch (1)
    Note over W: canFinalizeResult() == false -> Vứt bỏ hoàn toàn transcript!
    W->>DB: COMMIT (0 byte transcript được ghi xuống đĩa)
```

---

## 3.3. Thiết Kế Cơ Sở Dữ Liệu Quan Hệ và Lộ Trình Khoa Học 5 Bậc

### 3.3.1. Sơ đồ thực thể liên kết (ERD) trọng tâm (`27` Models)

Cơ sở dữ liệu PostgreSQL (`apps/api/prisma/schema.prisma`) gồm chính xác **`27` models** (cùng `1` enum `JobStatus` và migration tối ưu truy vấn `20261213223000_perf_composite_indexes`) được chuẩn hóa chặt chẽ với khóa ngoại UUID, chỉ mục tổ hợp phục vụ truy vấn độ trễ thấp và ràng buộc duy nhất chống ghi trùng. Bên cạnh 24 thực thể quản lý người dùng, đồng thuận, phiên luyện nói, trò chơi, thông báo, lịch tập, OTP/Email và kiểm toán, hệ thống **`v2.9.0`** vận hành 3 thực thể chuyên biệt là **`DailyProgress`** (theo dõi mục tiêu phút học, nhiệm vụ nhỏ & XP từng ngày kèm trần chống cày điểm theo nguồn), **`ReviewItem`** (quản lý *Giỏ thẻ nhớ lâu* 5 hộp Leitner đồng bộ giữa `/hoc` và `/mua-chu`) và **`VoiceSample`** (lưu siêu dữ liệu mẫu giọng nghiên cứu ẩn danh Zero-PII kèm chỉ số Auto-QC phục vụ `/quan-tri/thu-mau`). Sơ đồ dưới đây thể hiện các thực thể cốt lõi của hệ thống:

```mermaid
erDiagram
    USER ||--o{ CHILD_PROFILE : "quản hộ (guardianId)"
    USER ||--o{ AUDIT_EVENT : "thực hiện (actorId)"
    USER ||--o{ SYSTEM_AUDIT_EVENT : "kiểm toán (actorId)"
    CHILD_PROFILE ||--o{ CONSENT_EVENT : "lịch sử đồng ý"
    CHILD_PROFILE ||--o{ PRACTICE_SESSION : "tham gia phiên học"
    CHILD_PROFILE ||--o{ PRACTICE_ATTEMPT : "ghi nhận lượt nói"
    CHILD_PROFILE ||--o{ PRACTICE_PLAN_REVISION : "lộ trình bài học"
    CHILD_PROFILE ||--o{ GAME_SESSION : "chơi game 4D"
    CHILD_PROFILE ||--o{ DAILY_PROGRESS : "mục tiêu hằng ngày (/hoc)"
    CHILD_PROFILE ||--o{ REVIEW_ITEM : "thẻ Leitner 5 hộp"
    CHILD_PROFILE ||--o{ STICKER_UNLOCK : "nhận huy hiệu"
    EXERCISE ||--o{ PRACTICE_SESSION : "áp dụng học liệu"
    EXERCISE ||--o{ REVIEW_ITEM : "ôn tập ngắt quãng"
    PRACTICE_SESSION ||--o{ PRACTICE_ATTEMPT : "chứa các lượt thu"
    PRACTICE_ATTEMPT ||--o{ REVIEW_REVISION : "nhận xét người lớn"
    PRACTICE_ATTEMPT ||--o{ AUDIT_EVENT : "ghi vết nghe lại audio"

    USER {
        uuid id PK
        string email UK
        string role "PARENT | CONTENT_EDITOR | ADMIN"
        int tokenVersion
        boolean emailOtpEnabled
        boolean totpEnabled
    }
    CHILD_PROFILE {
        uuid id PK
        uuid guardianId FK
        string nickname
        string ageBand "4-6 | 7-8"
        string learnerProfile "NORTH_STANDARD | ETHNIC_MINORITY"
        int dailyGoalMinutes "Mặc định 5 phút"
        int streakDays
        int streakFreezes "Bảo lưu tuần ISO"
        string currentStage "STAGE_1..STAGE_5"
        boolean consentActive
        int dataEpoch
        datetime assentGrantedAt
    }
    EXERCISE {
        uuid id PK
        string slug UK
        string targetText
        string contentUnit "WORD | PHRASE | SENTENCE"
        string curriculumStage "STAGE_1..STAGE_5"
        string phonologicalPair "l/n | tr/ch | s/x | ..."
        string minimalPairText
        json articulatoryCue
        boolean approved
    }
    DAILY_PROGRESS {
        uuid id PK
        uuid childId FK
        date day "UNIQUE(childId, day)"
        int xp
        int minutes
        int lessonsCompleted
        boolean goalMet
    }
    REVIEW_ITEM {
        uuid id PK
        uuid childId FK
        uuid exerciseId FK
        int box "Hộp Leitner 1..5 (1/2/4/7/14 ngày)"
        datetime dueAt
        string lastVerdict "CORRECT | CONFUSED | UNCLEAR"
        int reviewCount
    }
    VOICE_SAMPLE {
        uuid id PK
        string speakerId "Mã ẩn danh Zero-PII"
        string word
        string pairGroup
        string kind "dung | ngong:* | mat_am_cuoi | sai_thanh:*"
        string objectKey
        float durationSeconds
        datetime consentAt
    }
    PRACTICE_ATTEMPT {
        uuid id PK
        uuid childId FK
        uuid sessionId FK
        int dataEpoch
        uuid idempotencyKey
        enum status "10 trạng thái JobStatus"
        string objectKey
        json speech
        json evaluation
    }
    GAME_SESSION {
        uuid id PK
        uuid childId FK
        int dataEpoch
        uuid clientSessionKey
        string gameType "G1 | G2 | G3"
        string mode "VOICE_AI_LIVE | ADULT_CONFIRM"
        int starsEarned
    }
```

### 3.3.2. Thiết kế Lộ trình Ngữ âm Khoa học 5 Bậc (`CurriculumStage`)

Toàn bộ kho học liệu, bản đồ quần đảo trực quan của bé và lộ trình gợi ý bài học được tổ chức thống nhất theo **5 Bậc khoa học** (`packages/contracts/src/vietnamese.ts`):

| Mã Bậc (`CurriculumStage`) | Bậc | Tên hiển thị & Bản đồ Quần đảo 5 Chặng | Cơ sở Âm ngữ học | Độ dài mục tiêu | Trò chơi Giọng nói gắn kết |
|---|---|---|---|---|---|
| **`STAGE_1_ARTICULATION`** | Bậc 1 | **Đảo Khẩu Hình & Âm Vị** (`island-stage1-mouth-4d.png`) | *Isolation & Articulatory Placement*: Đặt đúng vị trí đầu lưỡi, môi và luồng hơi trước khi ghép vần | 1 âm tiết mở / âm khởi động | `G1` — Phi Đội Nón Lá |
| **`STAGE_2_SYLLABLE_TONE`** | Bậc 2 | **Đảo Đánh Vần & 6 Thanh** (`island-stage2-tones-4d.png`) | *Syllable Blending & Minimal Contrast*: Ghép Âm đầu + Vần + 6 Thanh điệu, đối lập cặp tối thiểu | 1–2 âm tiết cặp đối lập (`minimalPairText`) | `G2` — Vườn Pha Lê 6 Thanh |
| **`STAGE_3_WORD_POSITION`** | Bậc 3 | **Đảo Từ Đơn & Từ Ghép** (`island-stage3-words-4d.png`) | *Lexical Stabilization*: Ổn định âm mục tiêu ở đầu từ, giữa từ ghép và từ láy hai tiếng theo 30 chủ đề | 1–2 âm tiết từ vựng chủ đề | `G1` — Phi Đội Nón Lá |
| **`STAGE_4_PHRASE_CARRIER`** | Bậc 4 | **Đảo Cụm Từ & Câu Khung** (`island-stage4-phrases-4d.png`) | *Carrier Phrases & Connected Prosody*: Nối hơi liên tục, giữ thanh điệu ổn định trong cụm từ & câu ngắn | 3–8 âm tiết cụm từ / câu khung | `G3` — Truyện Kể trực quan |
| **`STAGE_5_DIALOGUE_STORY`** | Bậc 5 | **Đảo Hội Thoại & Truyện Kể** (`island-stage5-story-4d.png`) | *Pragmatic Generalization*: Nghe câu hỏi tình huống (`dialoguePrompt`) của Chim Chích và phản xạ trả lời trọn câu | 4–10 âm tiết hội thoại ngữ cảnh | `G3` — Truyện Kể trực quan |

### 3.3.3. Máy trạng thái 10 bước của lượt luyện tập (`PracticeAttempt`)

Mỗi lượt thu âm trong phòng luyện nói tuân theo máy trạng thái hữu hạn 10 bước, tách biệt rạch ròi giữa **lỗi kỹ thuật / chất lượng thu âm** (`UPLOAD_FAILED`, `REJECTED`, `FAILED`, `TIMED_OUT` — hoàn toàn không trừ lượt luyện hợp lệ của trẻ) và **kết quả đã đánh giá** (`COMPLETED`):

```mermaid
stateDiagram-v2
    [*] --> PENDING_UPLOAD: POST /v1/attempts (Idempotency-Key)
    PENDING_UPLOAD --> QUEUED: PUT /v1/attempts/{id}/audio (Lưu S3 thành công)
    PENDING_UPLOAD --> UPLOAD_FAILED: Lỗi kết nối S3 (HTTP 503 - cho phép gửi lại)
    UPLOAD_FAILED --> QUEUED: Client tải lại thành công
    PENDING_UPLOAD --> EXPIRED: Quá hạn uploadDeadline
    PENDING_UPLOAD --> CANCELLED: Thu hồi đồng ý / Đóng phiên
    QUEUED --> PROCESSING: Worker claim() + cấp leaseToken 90s
    QUEUED --> CANCELLED: Thu hồi đồng ý (tăng dataEpoch)
    PROCESSING --> COMPLETED: VAD có tiếng nói & ASR hoàn tất
    PROCESSING --> REJECTED: NO_SPEECH / TOO_QUIET / CLIPPED (Giữ nguyên lượt)
    PROCESSING --> TIMED_OUT: Quá hạn leaseUntil / MODEL_TIMEOUT
    PROCESSING --> FAILED: SPEECH_UNAVAILABLE / STALE_LEASE
    PROCESSING --> CANCELLED: Lệch dataEpoch khi finalize()
```

---

## 3.4. Thiết Kế Cơ Chế Điều Khiển Giọng Nói Thời Gian Thực (`VOICE_AI_LIVE`) và 3 Trò chơi Giọng nói

### 3.4.1. Kiến trúc luồng tương tác giọng nói độ trễ thấp cho Trò chơi Giọng nói

Khác với phòng luyện nói truyền thống sử dụng hàng đợi bất đồng bộ để lưu trữ bản thu dài hạn, một trò chơi tương tác giọng nói trực quan đòi hỏi **phản hồi thị giác tức thì ở 60fps trong lúc bé đang phát âm** và **kết quả chấm âm vị trả về ngay sau khi bé dứt lời (< 1 giây)** để phóng tia sáng, nổ pháo hoa hoặc mở cổng truyện. Do đó, hệ thống thiết kế đường ống đồng bộ chuyên biệt `VOICE_AI_LIVE` kết hợp `VoiceTurnRecorder` và endpoint `POST /v1/children/:id/game-voice-turn`:

```mermaid
sequenceDiagram
    autonumber
    participant Child as "Trẻ & Phụ huynh"
    participant Canvas as "Sân khấu Canvas 60fps (G1 / G2 / G3)"
    participant Rec as "VoiceTurnRecorder (WebAudio RMS + F0)"
    participant API as "NestJS API (POST /game-voice-turn)"
    participant ASR as "PhoWhisper (:8001 int8 + Silero VAD)"

    Canvas->>Child: Phát giọng mẫu câu mục tiêu (LISTEN_PROMPT)
    Canvas->>Rec: armTurn(target, ANTI_ECHO_MUTE_MS = 180ms)
    Note over Rec: Mở lắng nghe ngay sau 180ms (không cắt phụ âm đầu)
    Child->>Rec: Cất tiếng đọc vào Microphone
    loop Mỗi khung hình ~16.6ms (60fps)
        Rec->>Canvas: onTelemetry({ rms, normalizedEnergy, pitchHz, isSpeaking })
        Canvas->>Canvas: Nâng độ cao tàu Nón Lá / Vẽ vệt cao độ F0 6 thanh
    end
    Note over Rec: Phát hiện ngắt hơi cuối câu (620ms từ đơn / 850ms câu dài)
    Rec->>API: POST /v1/children/:id/game-voice-turn (WebM/Opus hoặc WAV 16kHz)
    API->>API: Kiểm tra quyền, consentActive & đồng thuận trẻ 7-8 tuổi
    API->>ASR: Gửi buffer âm thanh trong RAM (Zero-Disk)
    ASR-->>API: Transcript NFC + thông số VAD/chất lượng
    API->>API: Chạy analyzeVietnameseUtteranceAlignment(target, transcript, ageBand)
    API-->>Rec: GameVoiceTurnResponse (BULLSEYE / CLOSE_HIT / EFFORT_RETRY + syllables[])
    Rec->>Canvas: Kích hoạt hiệu ứng thắng / Mẹo khẩu hình 4D + Cộng Sao khích lệ
```

### 3.4.2. Máy trạng thái phối hợp giữa Bộ thu `VoiceTurnRecorder` và Lượt chơi `GameTurnMachine`

```mermaid
stateDiagram-v2
    state "IDLE (Chờ mở phiên)" as IDLE
    state "MUTED_ECHO_GUARD (Chắn vọng loa 180ms)" as MUTE
    state "LISTENING_READY (Đo nền nhiễu & chờ giọng nói)" as READY
    state "CAPTURING_VOICE (Thu âm + Truyền RMS & F0 60fps)" as CAPTURE
    state "ANALYZING_AI (Gửi PhoWhisper & Căn chỉnh Âm tiết)" as ANALYZE
    state "PAUSED (Tạm dừng an toàn / Hủy request đang bay)" as PAUSED
    state "MIC_ERROR (Tự động mở Bảng hỗ trợ Phụ huynh)" as ERR

    [*] --> IDLE
    IDLE --> MUTE: armTurn() sau khi phát mẫu
    MUTE --> READY: Hết 180ms chống vọng
    READY --> CAPTURE: Năng lượng vượt nền nhiễu + 12dB (>= 150ms)
    CAPTURE --> ANALYZE: Ngắt hơi 620ms/850ms hoặc bấm Phóng tia sáng
    ANALYZE --> MUTE: Chuyển sang mục tiêu kế tiếp
    READY --> PAUSED: Người dùng tạm dừng
    CAPTURE --> PAUSED: Người dùng tạm dừng
    IDLE --> ERR: Thiết bị từ chối quyền Micro
```

Thiết kế này đảm bảo **khả năng suy giảm duyên dáng (*Graceful Degradation*)**: mặc định trò chơi luôn khởi chạy ở `VOICE_AI_LIVE`, nhưng nếu máy tính để bàn không gắn microphone (`MIC_ERROR`), hệ thống tự động thông báo nhẹ nhàng và mở thanh xác nhận cho bố mẹ bấm cùng bé (`ADULT_CONFIRM`, nhấn giữ `600 ms` kèm cửa sổ hoàn tác `UNDO_WINDOW_MS = 3000 ms`) mà không bao giờ làm sập phiên chơi của trẻ. Mỗi phiên chơi giới hạn tối đa `8` mục tiêu hoặc `6` phút (`MAX_SESSION_DURATION_MS = 360_000 ms`) để bảo vệ sức khỏe giọng nói và thị lực cho trẻ 4–8 tuổi.

Đặc biệt, để xóa bỏ hoàn toàn độ trễ cảm nhận trên cả Sân khấu Luyện nói lẫn Đấu trường Trò chơi 60fps, phiên bản **V42** thiết kế **Kiến trúc Giao diện Zero-Lag 5 Tầng**:
1. **Mở thu Microphone tức thì `0 ms` sau `getUserMedia()`**: Thay vì tuần tự chờ chuỗi 3 lời gọi HTTP (`PUT /assent` → `POST /sessions` → `POST /attempts`, tốn `180–350 ms` khiến trẻ nói sớm bị mất tiếng đầu), trình duyệt bắt đầu ghi mẫu PCM ngay lập tức tại `0 ms` khi có luồng micro trong khi khởi tạo phiên/lượt chạy song song dưới nền; khi bấm Dừng, bộ lọc hạ mẫu `16 kHz WAV FIR` chạy song song và giao diện chuyển sang trạng thái `'UPLOADING'` trong `< 16 ms` (1 khung hình màn hình).
2. **Ngắt câu VAD cục bộ co giãn theo độ dài âm tiết**: Tự động chốt lượt sau `350 ms` khoảng lặng cho bài 1 tiếng, `560 ms` cho bài 2–3 tiếng và `840 ms` cho câu từ 4 tiếng trở lên — vừa nhạy bén trên từ đơn vừa không cắt ngang nhịp lấy hơi tự nhiên của trẻ ở câu dài.
3. **Thăm dò kết quả Worker lũy tiến & Làm mới song song không chặn**: Thay thế chu kỳ hỏi cố định `120 ms` bằng vi trễ khởi đầu `30 ms` nối tiếp dãy khoảng cách lũy tiến `[35, 55, 75, 95, 120, 150, 190, 240] ms`, đồng thời dùng `Promise.allSettled` cho các truy vấn làm mới thống kê sau lượt nói để kết quả hiển thị ngay khi Worker vừa hoàn tất.
4. **Đưa nhiễu cập nhật React Telemetry về `0 Hz` khi nghỉ & Biến đổi DOM/SVG qua `ref` ở `60fps`**: Ngắt hoàn toàn việc phát sự kiện cập nhật state React khi bộ thu ở trạng thái chờ, tạm dừng hoặc đang chờ AI chấm (`0 Hz`, giảm từ `20–60 Hz` trước V42; khi đang nói thực tế chỉ đồng bộ state nhẹ ở `15.6 Hz` cho `G1/G3` và `25 Hz` cho đường cao độ `G2`), trong khi chuyển động vật lý mượt `60fps` trên `NonLaRunnerArcade` và `MouthGymWarmup` cập nhật trực tiếp thuộc tính `transform` trên phần tử DOM/SVG qua `useRef`, triệt tiêu chi phí so khớp cây Virtual DOM mỗi khung hình.
5. **Bộ đệm nạp trước âm mẫu giới hạn `18` mục (`LRU preloadAudioUrls`) nhường băng thông**: Tự động nạp trước các tệp WAV giọng mẫu sắp tới theo cơ chế Least-Recently-Used tối đa `18` mục, và tự động tạm dừng mọi lượt tải nạp trước ngay khi trẻ đang thu âm hoặc đang tải bản thu lên máy chủ để đảm bảo `0` tranh chấp băng thông mạng.

### 3.4.3. Thiết kế 4 bậc sư phạm sửa ngọng `L / N` và Chấm đối chiếu mù (`ADR-0018`)

Trên thực tế, khi trẻ 4–8 tuổi nói ngọng phụ âm đầu `l <-> n` (ví dụ nói *"lón lá"* thay cho *"nón lá"*), mô hình ngôn ngữ bên trong bộ giải mã tự do của `PhoWhisper` có xu hướng tự "sửa hộ" chuỗi âm vô nghĩa *"lón"* về từ có nghĩa phổ biến *"nón"*. Để giải quyết triệt để bài toán này mà không vi phạm bất biến `promptUsed = false`, hệ thống thiết kế kiến trúc **Căn chỉnh cưỡng bức xáo trộn ứng viên mù kết hợp vùng từ chối chấm `UNSURE`** ([ADR-0018](../adr/0018-contrastive-ln-minimal-pair-scoring.md)):

```mermaid
sequenceDiagram
    autonumber
    participant Browser as "Trình duyệt (G1 Nón Lá L/N)"
    participant API as "NestJS API (ln-contrast-fusion)"
    participant Speech as "PhoWhisper (:8001 /v1/contrast-scores)"
    participant Dock as "Khay Xác nhận Phụ huynh"

    Browser->>API: POST /game-voice-turn (audio, target="no", foil="lo")
    API->>API: Sinh ứng viên đối xứng & xáo trộn thứ tự CSPRNG
    API->>Speech: Gửi RAM buffer + candidates=["lo","no"] (promptUsed=false)
    Speech->>Speech: Zero-PyAV 0.34ms + Child-VTLN (245-540Hz) + encode(400/3000 frames) + align()
    Speech-->>API: transcript + avgLogProb + wordLogProbs[] từng ứng viên
    API->>API: Hợp nhất trọng tâm Δ_eff = 0.75·Δ_focus + 0.25·Δ_mean & BPE Prior Guard
    alt Δ >= +0.28 và âm đầu khớp mục tiêu
        API-->>Browser: focusVerdict = TARGET_HEARD (Trao sao khích lệ)
    else Δ <= -0.22 hoặc nghe rõ vế đối L <-> N
        API-->>Browser: focusVerdict = FOIL_HEARD (0 sao · Mẹo đặt lưỡi N/L)
    else -0.22 < Δ < +0.28 (Vùng biên chưa chắc chắn)
        API-->>Browser: focusVerdict = UNSURE, requiresAdultConfirm = true
        Browser->>Dock: Mở khay mời bố mẹ nghe lại & xác nhận 1 chạm
    end
```

Trên nền tảng chấm đối chiếu đó, trò chơi trọng tâm **`G1` — Phi Đội Nón Lá `L / N`** được tổ chức thành **4 bậc tiến triển âm ngữ học** nối tiếp nhau:
- **Bậc `L0` — Tai Tinh (`L0_DISCRIMINATION`)**: Trẻ nghe máy đọc 1 từ và chạm chọn 1 trong 2 tranh lớn không cần biết chữ (`Cái nón` cho âm `N` hay `Chiếc lá` cho âm `L`) để xây dựng nhận thức thính giác trước khi tập phát âm.
- **Bậc `L1` — Một Tiếng Rõ (`L1_WORD`)**: Tập bật rõ từng từ đơn mang âm `N` hoặc `L` kèm hướng dẫn đặt đầu lưỡi chạm lợi trên (`L`) hoặc hạ nhẹ luồng hơi qua mũi (`N`).
- **Bậc `L2` — Hai Hình Khác Nghĩa (`L2_MINIMAL_PAIR`)**: Hiển thị song song **12 cặp tối thiểu có nghĩa thật** (`na/la`, `no/lo`, `nửa/lửa`, `nồi/lồi`, `nàng/làng`, `nên/lên`, `nông/lông`, `nạc/lạc`, `năm/lăm`, `nặng/lặng`, `nấp/lấp`, `nối/lối`) để khi trẻ nói nhầm sang vế kia, hệ thống chỉ nhẹ nhàng vào bức tranh tương ứng thay vì chê trách.
- **Bậc `L3` — Cụm Ngắn Đổi Lưỡi (`L3_PHRASE`)**: Luyện chuyển vị trí lưỡi liên tiếp giữa `N` và `L` trong cùng cụm ngắn (*"nón lá"*, *"lá non"*, *"bé đội nón lá"*) với quy tắc khóa chặt mọi âm tiết trọng tâm `L/N`.

### 3.4.4. Thiết kế cơ chế tương tác chuyên biệt của 3 Trò chơi Giọng nói

1. **`G1` — Phi Đội Nón Lá `L / N` (`SkyNonLaCanvas`)**:
 - **Mục tiêu sư phạm**: Rèn phân biệt thính giác và sửa ngọng trực tiếp cặp phụ âm đầu `L / N` qua 4 bậc `L0 -> L3`.
 - **Cơ chế phản hồi hệ quả tự nhiên 60fps (`computeShipVerdictTrajectory`)**: Tách biệt hoàn toàn quỹ đạo tàu khỏi độ to tiếng hét để trẻ không cố gào to gây khàn giọng — trong lúc lắng nghe tàu bay lơ lửng êm ở giữa khung hình; chỉ khi `focusVerdict = TARGET_HEARD` tàu mới lướt lên cổng sao vàng phía trên trao sao, còn khi `FOIL_HEARD` tàu đáp nhẹ xuống đám mây đối ứng bên dưới (không bắn pháo hoa, `0` sao) kèm hình minh họa vị trí đầu lưỡi và nút nghe đối chiếu `Nghe mẫu rồi nghe con`.
2. **`G2` — Vườn Pha Lê 6 Thanh Điệu (`ToneCrystalCanvas`)**:
 - **Mục tiêu sư phạm**: Trực quan hóa đường lượn cao độ $F_0$ của 6 thanh điệu tiếng Việt và cặp thanh `hỏi/ngã` (Bậc 2 & Bậc 3).
 - **Cơ chế điều khiển giọng nói 60fps**: Hệ thống phân tích chuỗi thanh điệu của từ/cụm mục tiêu qua `analyzeVietnameseText`, dựng đường ray ánh sáng chuẩn `sampleVietnameseToneContour(tones, t)` đính các viên kim cương pha lê dọc theo chiều ngang sân khấu. Khi trẻ phát âm, cao độ $F_0$ thực tế của trẻ vẽ nên dải đuôi sao chổi thời gian thực (`PitchTrailPoint[]`) dẫn Chim Chích lướt dọc đường ray thu thập kim cương pha lê.
3. **`G3` — Sân Khấu Truyện Kể Tương Tác (`StoryQuestStage`)**:
 - **Mục tiêu sư phạm**: Rèn nói nối hơi cụm từ ngắn (ưu tiên `<= 3` tiếng cho lứa tuổi `4–6`), câu khung giao tiếp (Bậc 4) và phản xạ hội thoại theo tình huống (Bậc 5).
 - **Cơ chế điều khiển giọng nói 60fps**: Trên phông nền làng quê đêm có đàn đom đóm phát sáng rực lên theo nhịp năng lượng giọng nói của bé, Chim Chích đặt câu hỏi ngữ cảnh trong bong bóng hội thoại (`dialoguePrompt`). Phía dưới là **Dải thẻ âm tiết Karaoke** (`sg-g3-karaoke-strip`): ngay khi bé nói xong câu, từng tiếng được tô màu khích lệ theo kết quả căn chỉnh Needleman–Wunsch đi kèm hình minh họa khẩu hình giúp bé điều chỉnh nhẹ nhàng.

### 3.4.5. Thiết kế Lộ trình Học Hằng ngày `/hoc` (`v2.9.0`), Ghi chú Hỗ trợ Tiếng Mẹ đẻ Vùng cao Zero-PII, Tổ hợp 5 Trò chơi Giọng nói Hợp nhất ONNX (`G1..G5`), Góc Phụ huynh `/phu-huynh` & Phòng Thu Mẫu Auto-QC `/quan-tri/thu-mau`

Để duy trì thói quen luyện nói tự giác 5–10 phút mỗi ngày tại gia đình mà không tạo áp lực điểm số, phiên bản **`v2.9.0`** hợp nhất bộ chấm âm vị chính **`wav2vec2-vi-north-pron-v2` (`int8` ONNX phi khóa `1,59×` · Bộ đệm `@lru_cache(2048)` CTC G2P · Vòng đệm đo lường `/ready` `maxlen = 128` · Giải mã WAV Đa Định Dạng `5,1×` · `DSP v2.1` + Vector Hóa Lô CTC `v2.2` + Khử vang Lớp học, Nhịp điệu Câu nói & Hình dạng Đường nét `F0` 6 Thanh `v2.9.0`)** xuyên suốt toàn bộ **5 Trò chơi Giọng nói (`G1..G5`)** (`G1` Phi Đội Nón Lá, `G2` Vườn Pha Lê 6 Thanh, `G3` Truyện Kể, `/mua-chu` Mưa Chữ 60fps, `/non-la-jump` Nón Lá Vượt Đồng) cùng `/hoc` và `/voice-lab`, đồng thời hoàn thiện 4 phân hệ sư phạm và nghiên cứu liên hoàn:

1. **Lộ trình Học Hằng ngày `/hoc` (Gương Khẩu Hình RAM-Only, SVG Lưỡi/Vòm Mềm/Môi, Vòng *Ôn Lại Từ Chưa Tròn* & Leitner 5 Hộp)**:
   - **3 Nhiệm vụ Nhỏ Hằng ngày (Daily Micro-Quests), Vòng Mục tiêu Ngày & Chuỗi ngày Nhân văn (`DailyProgress` & `Humane Streak`)**: Mỗi ngày học được theo dõi qua bảng `DailyProgress` (`@@unique([childId, day])`) kết hợp 3 nhiệm vụ nhỏ trực quan giúp trẻ cảm nhận rõ thành tựu ngắn hạn. Khi tổng thời gian luyện đạt `dailyGoalMinutes` (mặc định `5` phút), `goalMet` bật `true` và tăng `streakDays`, kèm khiên bảo lưu tự động `streakFreezes` trong tuần ISO.
   - **Gương Khẩu hình Tại máy RAM-Only, SVG Giải phẫu Mặt cắt Dọc & Gương Giọng Tự Thân `0,8×`**: Bổ sung ***Gương khẩu hình tại máy — không lưu/gửi hình*** (chỉ giữ luồng camera trên RAM trình duyệt, giải phóng ngay khi đóng) đặt cạnh bộ **SVG mặt cắt dọc lưỡi – vòm mềm – môi** tách bạch tường minh **âm tắc miệng `-p/-t/-c` (vòm mềm đóng kín)** với **âm mũi `-m/-n/-ng` (hạ vòm mềm mở luồng hơi mũi)**, biểu diễn chính xác đường cong thanh **`hỏi` võng xuống rồi nâng lên (`Cả → Cà… a↑`)** và thanh **`ngã` gãy thanh hầu (`Sữa → Sựa-á`)**, kết hợp nút **`Nghe lại giọng con`** & **`So sánh chậm 0,8× (Mẫu → Con)`**.
   - **Máy trộn Bài học `70 / 20 / 10`, *Giỏ Thẻ Nhớ Lâu* 5 Hộp Leitner (`1 / 2 / 4 / 7 / 14` ngày) & Vòng Mini Cuối Bài *Ôn Lại Từ Chưa Tròn* (`+5 XP`)**: Mỗi phiên học trên `/hoc` ưu tiên trực tiếp `1–3` nhóm âm trọng tâm do phụ huynh ghim trên `/phu-huynh` cùng bộ trộn `70/20/10` (`CORRECT` nâng hộp, `CONFUSED` về `Box 1`, `UNCLEAR` giữ nguyên hộp). Trước khi khép phiên, hệ thống mở vòng mini nhẹ nhàng ***Ôn lại từ chưa tròn* (`+5 XP`)** để trẻ tự tin củng cố lại các từ vừa vấp kèm tô màu 3 phần **Âm đầu · Vần & Âm cuối · Thanh điệu** (`P50 = 29,87 ms`).
2. **Thiết kế Chế độ `ETHNIC_MINORITY` & Ghi chú Hỗ trợ Tiếng Mẹ đẻ Vùng cao Zero-PII (Regional L1 Support Notes)**:
   - Khi hồ sơ đặt `learnerProfile = 'ETHNIC_MINORITY'`, `GET /v1/children/:id/daily-path` tự động đảo thứ tự cây kỹ năng sang ưu tiên **6 Thanh điệu → Phụ âm cuối → `l/n` → `s/x` → `tr/ch`**, mở đầu bằng **Bước 1 Nghe – Chọn (`LISTEN_SELECT`)** ở tốc độ chậm **`0,8×`**, đồng thời cung cấp **Ghi chú Hỗ trợ Chuyển di Ngôn ngữ Mẹ đẻ Vùng cao hoàn toàn Zero-PII** (*Chung vùng cao phía Bắc*, *Tày – Nùng*, *Thái – Mường*, *H'Mông – Dao* với kỹ thuật *"Giữ khẩu hình"* khép âm cuối `-p/-t/-c/-m/-n/-ng` và cử chỉ bàn tay mô phỏng 6 thanh điệu).
3. **Thống nhất Toàn diện 5 Trò chơi Giọng nói `60fps` (`G1..G5`) & Trần Chống Cày điểm Máy chủ**:
   - Bên cạnh `G1/G2/G3` và Adaptive `WordRain 2.0` **`/mua-chu`** (`GET /v1/children/:id/review-queue` + `/pronunciation-quick` `P50 = 46,43 ms`), trò chơi **`/non-la-jump`** được chuẩn hóa đầy đủ **cổng đồng ý thu âm (`consentActive` & đồng thuận trẻ `7–8` tuổi)** cùng **5 bộ bài cặp tối thiểu đơn âm**; toàn bộ cầu nối ghi nhận lượt học hằng ngày từ trò chơi áp đặt **trần chống cày điểm phía máy chủ (`<= 150 XP` & `<= 20 phút`/ngày/nguồn kèm bộ giới hạn tốc độ `60 lượt/phút`)**.
4. **Góc Phụ huynh Định tính `/phu-huynh` (`0` `%`), Phiếu A4 Không PII & Phòng Thu Mẫu Auto-QC `/quan-tri/thu-mau`**:
   - **`/phu-huynh` & Khử Thuật ngữ Kỹ thuật Liên Tuyến**: Hiển thị biểu đồ **`DailyProgress` 7 ngày (`recentDays` neo chính xác theo múi giờ `Asia/Ho_Chi_Minh`)**, thẻ tổng kết định tính ***Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu*** (`phu-huynh.weekly-habit-summary`), thẻ hướng dẫn thực hành gia đình ***Gợi ý 5 phút tối nay cùng con*** tích hợp **nghe giọng mẫu miền Bắc `16 kHz` 1 chạm + công tắc chậm `0,8×`** (đồng bộ 10 cặp mẫu sang `MobileTonightPlanCard`), **4 bậc thành thạo tiếng Việt** ấm áp (`0` ký hiệu `%`), **ghim 1 chạm `1–3` nhóm âm trọng tâm**, trình nghe chậm **`0,8×`** cho lượt thu `UNCLEAR` kèm xác nhận bất biến (`idempotent`), và **Phiếu tóm tắt tuần chuẩn A4 gấp đôi hoàn toàn không chứa PII** (`0` biệt danh trẻ, `0` nhãn nguồn gốc dân tộc nhạy cảm).
   - **`/quan-tri/thu-mau`**: Cung cấp danh mục `100` cặp tối thiểu tiếng Việt miền Bắc (`docs/data/word-pairs-v1.json`) với tổng hợp thống kê trên **`5.000` bản ghi** (ưu tiên đại diện đủ 100 cặp từ có âm thanh), bộ **Auto-QC 16 kHz PCM tức thời** (`snrDb`, `clippingRatio`, `activeSpeechMs`), **công tắc tự chuyển cặp kế tiếp**, **bộ lọc người đọc Bước 3 & lọc cặp chưa thu**, **nút nghe giọng mẫu miền Bắc chuẩn**, kiểm chứng âm vị ONNX 1 chạm & **kiểm tra nhất quán ONNX theo lô phiên thu 1 chạm** (`thu-mau.batch-verify-btn`), thanh tiến độ **`X / 100 cặp từ đã thu`** và xuất manifest chia tách **bất giao người nói `60% train / 20% val / 20% test`**.

---

## 3.5. Thiết Kế Bảo Mật Zero-PII và Tuân Thủ Pháp Luật Việt Nam 2025–2026

Toàn bộ kiến trúc lưu trữ, truyền tải và xử lý AI của SpeakUp Kids được thiết kế theo nguyên tắc **Privacy-by-Design**, đối chiếu trực tiếp và kiểm chứng tự động qua `scripts/vn-law-audit.ts` trên các văn bản pháp luật Việt Nam đang có hiệu lực thi hành trong giai đoạn 2025–2026:

| Mã kiểm toán | Văn bản pháp luật Việt Nam hiện hành | Yêu cầu pháp lý cốt lõi | Thiết kế kỹ thuật cưỡng chế trong hệ thống |
|---|---|---|---|
| **`VNL-PDP-01`** | **Luật Bảo vệ dữ liệu cá nhân số `91/2025/QH15`** (Điều 24, hiệu lực `01/01/2026`) & **Nghị định số `356/2025/NĐ-CP`** (hiệu lực `01/01/2026`) | Bảo vệ đặc biệt dữ liệu cá nhân của trẻ em và dữ liệu âm thanh sinh trắc học nhạy cảm | Định danh cứng loại dữ liệu là `SENSITIVE_CHILD_PERSONAL_DATA` trong `VN_DATA_PROTECTION_COMPLIANCE`; công bố đầy đủ mục đích xử lý phi thương mại trước khi thu thập. |
| **`VNL-PDP-02`** | **Luật BVDLCN `91/2025/QH15`** & **Nghị định `356/2025/NĐ-CP`** | Sự đồng ý của người giám hộ phải tự nguyện, rõ ràng, khẳng định chủ động (không gán sẵn dấu tích) | Hộp kiểm đồng ý trên cả Web (`onboarding.consent-checkbox`) và Mobile (`guardian-consent-checkbox`) khởi tạo cứng `false`; khóa hoàn toàn API tạo phiên/thu âm khi `consentActive = false`. |
| **`VNL-PDP-03`** | **Luật Trẻ em số `102/2016/QH13`** (Điều 21, Điều 54), **Nghị định `56/2017/NĐ-CP`** & **Luật `91/2025/QH15`** | Trẻ em từ đủ 7 tuổi trở lên phải được hỏi ý kiến đồng thuận song song với sự đồng ý của cha mẹ | Cưỡng chế đồng thuận hai tầng cho nhóm `ageBand === '7-8'` qua `PUT /v1/children/:id/assent` và thẻ `child.assent-card` (*"Con sẵn sàng!"* / *"Để lúc khác nhé"*) trên cả Luyện nói lẫn Trò chơi Giọng nói. |
| **`VNL-PDP-04` & `05`** | **Luật BVDLCN `91/2025/QH15`** & **Nghị định `356/2025/NĐ-CP`** ([ADR-0009](../adr/0009-audit-retention-and-child-assent.md)) | Quyền rút lại sự đồng ý bất kỳ lúc nào, giới hạn thời gian lưu trữ và quyền xuất/xóa dữ liệu | Thu hồi tức thời dưới khóa `SELECT ... FOR UPDATE` + tăng `dataEpoch`; tự động hết hạn và dọn bản thu thô sau **30 ngày** (`rawAudioRetentionDays = 30`); xuất JSON sạch URL công khai (`GET /v1/children/:id/export`); đối chiếu **Tombstone Ledger** sau sao lưu. |
| **`VNL-CYB-01`..`03`** | **Luật An ninh mạng số `24/2018/QH14` & `116/2025/QH15`** (kèm **Nghị định `53/2022/NĐ-CP` & `333/2026/NĐ-CP`**) | Nội địa hóa/cô lập dữ liệu nhạy cảm, kiểm soát truy cập chặt chẽ và chống rò rỉ thông tin định danh trong log | Xử lý giọng nói trẻ em 100% nội bộ tại `127.0.0.1:8001` (`zeroThirdPartyCloudTransfer = true`), ghim `SHA-256` 14 mô hình, lưu `SystemAuditEvent` **90 ngày** chỉ chứa UUID kỹ thuật, quét che tự động bằng `scanLogTextForSensitiveData`. |
| **`VNL-AI-01`** | **Luật Công nghiệp công nghệ số / Trí tuệ nhân tạo số `134/2025/QH15`** (kèm **Nghị định `142/2026/NĐ-CP`**) | Minh bạch nội dung do AI tạo sinh, kiểm soát rủi ro và không mạo danh chẩn đoán y tế | Tường lửa `ChildDataFirewall` chặn cứng dữ liệu trẻ em trước `GeminiHybridGenerator`; gắn nhãn rõ ràng `"Do AI tạo"` và `"Có thể chưa chính xác"`; công bố rào minh định phi lâm sàng `about.evidence-fence`. |
| **`VNL-ADS-01`** | **Luật Quảng cáo sửa đổi số `75/2025/QH15`**, **Nghị định `342/2025/NĐ-CP`** & **Luật Trẻ em `102/2016/QH13`** | Nghiêm cấm theo dõi hành vi để nhắm mục tiêu quảng cáo thương mại tới trẻ em | Tuyệt đối không nhúng trình theo dõi bên thứ ba (`0` Google Analytics / Meta Pixel / TikTok Pixel / Hotjar), tắt proxy ảnh từ xa (`remotePatterns: []`). |

---

## 3.6. Tiểu Kết Chương 3

Chương 3 đã đặc tả toàn diện thiết kế kiến trúc của **SpeakUp Kids (`v2.9.0`)**, giải quyết trọn vẹn bài toán kết hợp giữa bộ chấm âm vị `wav2vec2-vi-north-pron-v2` ONNX phi khóa (Bộ đệm `@lru_cache(2048)` CTC G2P + Vòng đệm đo lường `/ready` `maxlen = 128` + Giải mã WAV đa định dạng `5,1×` + `DSP v2.1` + Vector Hóa Lô CTC `v2.2` + Khử vang Lớp học, Nhịp điệu Câu nói & Hình dạng Đường nét `F0` 6 Thanh `v2.9.0`, độ trễ thấp `P50 = 29,87 ms`), lộ trình học hằng ngày `/hoc` (giữ bền tốc độ nghe chậm `preservesPitch` qua `onloadedmetadata`, nghe chậm `0,8×` thử nhanh trang chủ, `10/10` mặt cắt thanh đạo gồm `c/k/q`, đoàn tàu tách tiếng đồng bộ thời lượng, khởi tạo 10 nhóm âm, nhịp 3 phách cụm từ, `Mouth Gym` chuẩn hóa cao độ trượt, nhãn âm vị học đường hợp nhất `/hoc` & `/voice-lab`, trình nghe đối âm & URL lọc chia sẻ `/library`, nạp trước âm thanh dự đoán, nghe đối chiếu cặp âm, hàng đợi RAM `HocPendingDailyTurnQueue`, Gương khẩu hình tại máy RAM-only, vòng *Ôn lại từ chưa tròn* `+5 XP`, Gương giọng con `0,8×`, 3 Micro-Quests, Giỏ thẻ nhớ lâu Leitner 5 hộp + Ghi chú hỗ trợ tiếng mẹ đẻ vùng cao Zero-PII), tổ hợp 5 trò chơi giọng nói `60fps` hợp nhất ONNX (`G1..G5` với ước lượng cao độ `MPM` không cấp phát nhanh gấp `4,0×`, phát chậm `0,78×`/`0,8×`, dải giai điệu mục tiêu 6 thanh trên `G2`, nạp trước nhánh truyện & gợi mở đối thoại `PEER` trên `G3`, cùng trần chống cày điểm máy chủ `<= 150 XP` & `<= 20 phút`/ngày/nguồn), cơ sở dữ liệu **`27` models** (+ `perf_composite_indexes`, bộ đệm danh mục `O(1)` TTL `30s`, hỗ trợ `WAVE_FORMAT_EXTENSIBLE` `0xFFFE`, rào chống chèn mã SVG & bộ đệm LRU `512` mục tài nguyên, che giấu `Cookie` & khóa bí mật nhật ký, báo cáo một lượt `O(N)`, gợi ý bài học một lượt `O(E + S)` `~50×–150×`, thu gọn định kỳ có biên `pruneExpiredAuthArtifacts` `take: 500`, quét thu hồi chủ động bộ đệm qua nửa đêm `Asia/Ho_Chi_Minh` `sweepStaleVnDayDailyPathCaches`, lọc tiêu đề thư SMTP `sanitizeMailHeaderField` & truyền phát phân mảnh `Range`/`ETag` giới hạn bộ nhớ), Góc Phụ huynh `/phu-huynh` (trợ năng SVG `<title>`/`<desc>`, nhịp đồng hành 7 ngày & giỏ thẻ nhớ lâu, thẻ *Gợi ý 5 phút tối nay cùng con* có nghe mẫu Bắc `16 kHz` + `0,8×`, phiếu A4 gấp đôi kèm dải ngữ cảnh không PII), Phòng Thu Mẫu Auto-QC `/quan-tri/thu-mau` (`5.000` mẫu, tự chuyển cặp, lọc người đọc, kiểm lô ONNX phiên thu 1 chạm & mẫu Bắc), Hệ thống Quản trị Học liệu & Hồ sơ không chế độ demo (bảng kế hoạch `PracticePlanPanel` đủ 10 nhóm âm vị, đếm ngược gửi lại OTP `60s` `AdultAuthPanel`, phím tắt duyệt hàng đợi `J/K/Space/X`, lọc bài thiếu học liệu đa phương tiện & xuất CSV chống chèn công thức) và hàng rào an toàn dữ liệu trẻ em cấp giao dịch cơ sở dữ liệu (hạn mức theo tài khoản, `423 ACCOUNT_LOCKED` thu hồi xô `O(1)`, rào đọc 30 ngày toàn diện). Chương tiếp theo ([Chương 4](./CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md)) trình bày chi tiết kỹ thuật hiện thực hóa từng phân hệ và **`98` OpenAPI operations** trong mã nguồn thực tế.
