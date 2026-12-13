# Hợp đồng tích hợp hệ thống SpeakUp Kids (`v1.0.0 – v1.1.0` · `98` OpenAPI Operations · `27` Prisma Models)

## Cập nhật hiện hành (`v1.0.0 – v1.1.0` · 13/12/2026): Bộ Chấm Âm Vị `wav2vec2-vi-north-pron-v2` ONNX, Lộ trình Hằng ngày `/hoc` (Leitner 5 Hộp + `ETHNIC_MINORITY`), Game `60fps` `/mua-chu`, Góc Phụ huynh `/phu-huynh` & Phòng Thu Mẫu `/quan-tri/thu-mau` (`98` OpenAPI Operations, `27` Prisma Models, `0` route demo)

OpenAPI hiện có chính xác **98 operations** (`docs/contracts/generated/openapi.json`) trên nền cơ sở dữ liệu PostgreSQL **27 Prisma models** (`apps/api/prisma/schema.prisma`, bổ sung `DailyProgress`, `ReviewItem`, `VoiceSample`), vận hành 100% ở chế độ sản xuất không tồn tại bất kỳ endpoint đăng nhập nhanh demo/sandbox hay tuyến `/defense-demo` nào (`0` demo endpoints; khởi tạo quản trị qua `npm run admin:create`):
- **Lộ trình Hằng ngày `/hoc`, Chuỗi ngày Nhân văn & Ôn tập Leitner 5 Hộp (`DailyProgress`, `ReviewItem`, `ChildProfile.learnerProfile`)**:
  - `GET /v1/children/:id/daily-path`: Trả về `DailyPathResponse` phục vụ bề mặt `/hoc` và `/phu-huynh`, gồm 5 chặng kỹ năng sắp xếp theo hồ sơ học sinh (`NORTH_STANDARD` ưu tiên `l/n -> s/x -> tr/ch -> âm cuối -> thanh điệu`; `ETHNIC_MINORITY` ưu tiên `6 Thanh điệu -> Âm cuối -p/-t/-c/-ng/-nh -> l/n -> s/x -> tr/ch`), bài học hôm nay 8 lượt trộn `70%` bài mới + `20%` thẻ đến hạn ôn tập + `10%` nhóm âm dễ nhầm (áp dụng quy tắc *"nghe chọn trước, nói sau"* `LISTEN_SELECT` + phát mẫu `0.8×` cho `ETHNIC_MINORITY`), chuỗi ngày luyện tập nhân văn có 1 ngày nghỉ được bảo lưu mỗi tuần ISO (`streakFreezes`) và tách riêng tiến độ Thanh điệu vs Âm cuối (`ethnicMinorityBreakdown`).
  - `POST /v1/children/:id/daily-turn`: Ghi nhận kết quả từng lượt học trên `/hoc`, thẻ `/mua-chu` (`WordRain`) hoặc xác nhận bất biến (`idempotent`) của phụ huynh trên `/phu-huynh` (`CompleteDailyTurnInput`), cộng XP/phút vào `DailyProgress`, cập nhật chuỗi ngày khi đạt `dailyGoalMinutes` và chuyển hộp Leitner (`1 -> 2 -> 3 -> 4 -> 5` tương ứng `1, 2, 4, 7, 14` ngày; về hộp `1` khi `CONFUSED`; giữ nguyên hộp khi `UNCLEAR`).
  - `GET /v1/children/:id/review-queue`: Liệt kê danh sách thẻ `ReviewItem` đến hạn và sắp đến hạn theo 5 hộp Leitner.
- **Proxy Chấm Phát âm Mức Âm vị `wav2vec2-vi-north-pron-v2` & Phản xạ Nhanh `/mua-chu` (`WordRain`)**:
  - `POST /v1/children/:id/pronunciation-score`: Nhận âm thanh thô `audio/wav` dưới rào `consentActive` + đồng thuận trẻ `7–8` tuổi, chuyển tiếp tới dịch vụ Python `/pronunciation/score` chạy mô hình chính **`wav2vec2-vi-north-pron-v2`** (`int8` ONNX, `48` âm vị miền Bắc + `NorthernToneHead` 6 thanh + `Viterbi F0` + `Child-VTLN` + `Forced-Alignment GOP` & `Competitor LLR`, tự động dự phòng sang nhánh `PhoWhisper` `phowhisper-base-vi-5stage-v4` khi bật `SPEECH_FALLBACK_WHISPER=1`) kèm `learnerProfile`, trả `PronunciationScoreResponse` tách riêng 3 thành phần `(initial, rime, tone)`.
  - `POST /v1/children/:id/pronunciation-quick`: Nhận đoạn âm thanh ngắn `<= 1.5s` kèm danh sách từ ứng viên đang rơi trong trò chơi `60fps` `/mua-chu` (`WordRain`), gọi `/pronunciation/quick` (`wav2vec2-vi-north-pron-v2` `P50 = 44,23 ms`) để khớp từ hoặc phát hiện ngọng cặp tối thiểu độ trễ thấp.
- **Phòng Thu Mẫu Giọng Quản trị `/quan-tri/thu-mau` (`VoiceSample` — giới hạn `ADMIN` / `CONTENT_EDITOR`, ẩn danh Zero-PII)**:
  - `POST /v1/admin/voice-samples`: Tạo bản ghi siêu dữ liệu mẫu giọng trong bộ `100` cặp tối thiểu miền Bắc với `speakerId` ẩn danh (`^[a-z0-9_-]{3,32}$`, từ chối email/số điện thoại), từ mục tiêu NFC, nhóm cặp âm, nhãn phát âm (`dung`, `ngong:l`, `mat_am_cuoi`, `sai_thanh:nga->nang`...) và bắt buộc `consentConfirmed: true`.
  - `PUT /v1/admin/voice-samples/:id/audio`: Tải lên và kiểm định nghiêm ngặt tệp `RIFF WAVE PCM 16 kHz mono 16-bit`, lưu trữ vào volume `speakup_voicesamples` phục vụ kiểm thử mô hình.
  - `GET /v1/admin/voice-samples`: Liệt kê danh sách mẫu giọng đã thu kèm thống kê theo người đọc, nhóm cặp âm và phân loại lỗi.
  - `GET /v1/admin/voice-samples/export`: Xuất tệp manifest JSON phân chia bất giao người đọc (`speaker-disjoint`) tỷ lệ `60% train / 20% val / 20% test` sẵn sàng cho `evaluate.py`.

## Cập nhật lịch sử trước Milestone 4 & 6: Gỡ bỏ hoàn toàn chế độ Demo/Sandbox (`89` OpenAPI Operations thời điểm đó, `0` route demo)

OpenAPI tại cột mốc ngay sau khi gỡ demo (trước khi bổ sung 9 operations của Milestone 4 & 6 để đạt `98` operations hiện hành) có **89 operations** (`docs/contracts/generated/openapi.json`), không tồn tại bất kỳ endpoint đăng nhập nhanh demo/sandbox nào (`0` demo endpoints); tài khoản `ADMIN` đầu tiên được khởi tạo tường minh qua CLI cục bộ `npm run admin:create` (`scripts/admin-create.ts`), và kho học liệu đã duyệt được kiểm định qua `npm run content:audit` (`scripts/audit-content.ts --strict` -> `docs/data/content-audit.json`, `2.606 / 2.606` bài hợp lệ).

## Bổ sung 27/11/2026 (Checkpoint V30): Tháp Ngữ Âm Khoa Học 5 Bậc, Engine 3 Game Giọng Nói 4D Thời Gian Thực & Master Admin CMS Tổng 360° (`89` OpenAPI Operations sau khi gỡ demo)

OpenAPI bổ sung 12 endpoint chuẩn hóa cho luồng Game Giọng nói AI trực tiếp và Master Admin CMS 360° (xem [ADR 0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md)):
- **Luồng Hồ sơ Tiến độ 5 Bậc & Game Giọng nói AI Trực tiếp (`VOICE_AI_LIVE`)**:
  - `PUT /v1/children/:id/profile`: Phụ huynh cập nhật biệt danh, bậc học hiện tại (`STAGE_1_ARTICULATION`..`STAGE_5_DIALOGUE_STORY`), cặp âm ưu tiên và ghi chú gia đình.
  - `POST /v1/children/:id/game-voice-turn`: Nhận luồng âm thanh ngắn từ 3 Game 4D (`G1` Phi Đội Nón Lá 4D, `G2` Vườn Pha Lê 6 Thanh Điệu, `G3` Truyện Kể Giọng Nói 4D), kiểm tra quyền và `consentActive` + đồng thuận trẻ `7–8` tuổi, gọi trực tiếp `phowhisper-base-vi-short-v2` nội bộ và trả về kết quả đối sánh từng âm tiết (`analyzeVietnameseUtteranceAlignment`).
  - Các route tài nguyên tĩnh danh sách trắng mở rộng thêm `GET /audio/curriculum-v30/:file` (`.wav` hỗ trợ `HTTP 206`) và `GET /assets/4d/:file` (`.png/.webp`).
- **Master Admin CMS Tổng 360° (`CHILD_ADMIN_ALL`, `ACCOUNT_ADMIN`, `CONTENT_APPROVE` — mọi thao tác đều ghi `SystemAuditEvent`)**:
  - `GET /v1/admin/overview`: Bảng tổng hợp thời gian thực toàn hệ thống (tài khoản, hồ sơ trẻ theo nhóm tuổi & 5 bậc, học liệu 5 bậc, hoạt động 7 ngày và trạng thái sống của `PhoWhisper :8001` & `Hybrid AI :8002`).
  - `POST /v1/admin/users`: Tạo tài khoản mới (`PARENT`, `CONTENT_EDITOR`, `ADMIN`) trực tiếp từ CMS; `PUT /v1/admin/users/:id` mở rộng cập nhật `displayName` và đặt lại mật khẩu.
  - `POST /v1/admin/exercises/bulk-status`: Duyệt hoặc chuyển trạng thái hàng loạt bài học 5 Bậc sau khi thẩm định media.
  - `GET /v1/admin/children` & `POST /v1/admin/children`: Tra cứu toàn bộ hồ sơ các bé trên nền tảng và khởi tạo hồ sơ bé mới gắn với tài khoản phụ huynh.
  - `GET /v1/admin/children/:id`, `PUT /v1/admin/children/:id` & `DELETE /v1/admin/children/:id`: Xem chi tiết Hồ sơ 360° của từng bé (tiến độ 5 bậc, thống kê 7 cặp âm vị, lịch sử lượt thu âm kèm điểm khích lệ, lịch sử chơi 3 Game 4D, lộ trình cá nhân), cập nhật thông tin/bậc học/consent và thu hồi xóa an toàn qua Tombstone Ledger.
  - `PUT /v1/admin/children/:id/plan`: Thiết lập và ghim lộ trình bài học 5 Bậc riêng cho từng bé từ Master Admin CMS.
  - `GET /v1/admin/children/:id/attempts/:attemptId/audio`: Phát lại bản ghi âm thực tế của bé trong Master Admin CMS dưới hàng rào `consentActive` + ghi nhận kép vào `AuditEvent` và `SystemAuditEvent`.

## Bổ sung 25/11/2026 (Checkpoint V25–V26): Cổng Thử Giọng Phi-PII `/voice-lab/*`, Tham số `pair` trên `GET /v1/children/{id}/game-content`, RFC 9110 WAV `Range`, `phowhisper-small` & Thác AI 3 Tầng Zero-PII

OpenAPI giữ nguyên chính xác **78 operations** trên **72 đường dẫn `/v1/*`** (`docs/contracts/generated/openapi.json`):
- **Đồng bộ tham số `pair` cho Góc Trò chơi Nón Lá (`GET /v1/children/{id}/game-content`)**:
  - Bổ sung tham số truy vấn tùy chọn `pair` (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `ng/ngh`, `c/k/q`, `hỏi/ngã`) vào schema `GameContentQuery` và OpenAPI để người lớn ưu tiên cặp âm tối thiểu trên cả Web lẫn Mobile mà vẫn giữ bất biến không phụ thuộc biệt danh trẻ, đồng thời lọc bỏ `promptImage` không thuộc danh sách trắng an toàn.
- **Route phụ trợ Phi-PII cho Người lớn ngoài không gian `/v1/*` (`GET /voice-lab/ready`, `POST /voice-lab/transcribe`) & RFC 9110 Byte-Range**:
  - Phục vụ Phòng Thử Giọng `/voice-lab` của người lớn/Hội đồng bảo vệ (bắt buộc header `X-Adult-Voice-Consent: confirmed`, giới hạn `<= 4 MiB`, tối đa `4` yêu cầu đồng thời `503 SPEECH_UNAVAILABLE / MODEL_BUSY`, kiểm tra JWT khi gửi `Authorization` hoặc ở `APP_ENV=production`, không lưu DB/S3, luôn trả `calibrated: false`).
  - Route tĩnh `.wav` hỗ trợ đầy đủ `HTTP 206 Partial Content` (`Accept-Ranges: bytes`, `416` khi vượt kích thước, bỏ qua `Range` sai cú pháp về `200 OK` theo RFC 9110), và `.svg` gắn chặt `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` + `X-Frame-Options: DENY`.
- **Mở rộng `phowhisper-small` (`services/speech`) & Thác AI 3 Tầng Zero-PII (`services/ai`)**:
  - Dịch vụ `services/speech` hỗ trợ cấu hình thứ 6 `phowhisper-small` (`mad1999/pho-whisper-small-ct2` int8, ghim revision `9b086d1fca43d39efa2fde11f75b3968151d7d09` + SHA-256), giữ âm thanh multipart thuần trong RAM (`spool_max_size > 4 MiB + 64 KiB`) và chặn sớm `413 PAYLOAD_TOO_LARGE` trên cả luồng chunked.
  - Dịch vụ `services/ai` (`127.0.0.1:8002`) bổ sung tầng `GeminiHybridGenerator` (`x-goog-api-key` header-only, không chuyển hướng, tái sử dụng `SSLContext`, tự động rơi về `LocalQwenOnnxGenerator` và `speakup-vi-10k-brain-v1` — SHA-256 hiện hành `2d99f46bd3f5c60178cb741d0d9557da3cd8e2914d4cf8f8c97be032c9596d6e`, `7,298,377` bytes) chỉ sau khi vượt qua `assert_no_forbidden_fields` (`422`), chuẩn hóa NFKC + gấp ký tự đồng tự Kirin/Hy Lạp, kiểm tra PII/tên riêng/số điện thoại trên cả `system_prompt` & `user_prompt` và rào y khoa, đảm bảo `zeroThirdPartyCloudTransfer = true` cho toàn bộ dữ liệu trẻ em.
  - Máy chủ Backend (`apps/api/src/platform.ts`) cưỡng chế đồng thuận hai tầng phía máy chủ cho nhóm tuổi `7–8` (`409 CONSENT_REQUIRED` / `reasonCode: "CHILD_ASSENT_REQUIRED"` trên `POST /v1/sessions`, `POST /v1/attempts`, `PUT /v1/attempts/:id/audio`, `POST /v1/children/:id/game-sessions`), loại bỏ `candidateText` từ đầu vào công khai `POST /v1/ai/weekly-summary`, và ghi nhận sổ cái xóa ngoài cơ sở dữ liệu (`TOMBSTONE_LEDGER_PATH`) khi thu hồi đồng ý hoặc xóa tài khoản.

## Bổ sung 18/11/2026 (Checkpoint V17–V19): Đồng bộ tham số `sort` OpenAPI (`78` operations), Mở rộng Danh mục `10k+` & Cứng hóa `speakup-vi-10k-brain-v1` Không-rò-rỉ

OpenAPI giữ nguyên chính xác **78 operations** trên **72 đường dẫn `/v1/*`** (`docs/contracts/generated/openapi.json`):
- **Đồng bộ tham số `sort` và danh mục đầy đủ trên `GET /v1/exercises`**:
  - `scripts/export-contracts.ts` xuất đầy đủ tham số truy vấn `sort` (`pedagogical` mặc định, `phonological`, `syllables`, `topic`, `alphabetical`) trên `GET /v1/exercises`.
  - `Platform.queryExercises` nâng giới hạn đọc DB lên `12000` (loại bỏ cắt ngưỡng `5000` khi danh mục vượt 5.000 mục từ trước khi sắp xếp và phân trang), đồng thời bổ sung bộ đệm kiểm tra tệp công khai TTL `5s` (`publicAssetExistsCache`) và giữ nguyên cơ chế fallback về trang 1 khi `cursor` cũ (`SP9-15`).
- **Tăng cường rào dữ liệu & tính nhất quán trợ lý AI cục bộ (`POST /v1/ai/weekly-summary`, `POST /v1/ai/content-draft`, `POST /v1/ai/help`, `POST /v1/ai/filter-suggest`)**:
  - Bổ sung khóa `assentGrantedAt` vào danh sách khóa cấm đệ quy `422 AI_FORBIDDEN_INPUT_FIELD` trên cả Backend API (`ai-gateway.ts`) và dịch vụ `services/ai` (`127.0.0.1:8002`); sửa `usedFallback` trên `AI-06` và giữ `routedCitations` ở nhánh `PASS_NEURAL_LOCAL` trên `AI-07`.
  - Mô hình neural cục bộ `speakup-vi-10k-brain-v1` (SHA-256 `be1ab3d098a27af0c2bd61e5ab394e2396db8ea7b501b45a25106129479d94dd`) tái huấn luyện theo nhóm `targetText` không rò rỉ train/val/test (`zeroSplitTextLeakage: true`), lượng tử `float16` (`4,960,155` bytes), khử trùng lặp `lookup_exemplars` và đồng bộ mã chủ đề 30 nhóm tiếng Anh ↔ tiếng Việt trên giao diện `/library`.

## Bổ sung 29/10/2026 (Checkpoint V10): Đồng bộ 100% schema OpenAPI (78 operations), siết chặt Auth/OTP/Rate-limit, tranh minh họa không lộ chữ & parity âm thanh Mobile

OpenAPI thời điểm V10 có **78 operations** trên **72 đường dẫn `/v1/*`** (`docs/contracts/generated/openapi.json`), được kiểm chéo tự động với tài liệu này qua `scripts/validate-docs.ts`:
- **Siết chặt rào xác thực, trạng thái tài khoản & OTP nguyên tử**:
  - `POST /v1/auth/token`, `POST /v1/auth/login` và `POST /v1/auth/register` đều chịu rào `LEGACY_PASSWORD_AUTH=false` (`403 OTP_REQUIRED`), chặn tài khoản `PENDING_VERIFICATION` (`403 EMAIL_VERIFICATION_REQUIRED`), chặn tài khoản `LOCKED` (`423 ACCOUNT_LOCKED`), và bắt buộc `403 OTP_REQUIRED` khi `emailOtpEnabled = true` hoặc `role === 'ADMIN'` (mọi tài khoản `ADMIN` kể cả được nâng quyền qua `PUT /v1/admin/users/:id` đều bắt buộc xác thực 2 bước qua OTP email).
  - Mọi truy vấn mang Bearer JWT đi qua `verifyAuthenticatedActor` đều kiểm tra trực tiếp trạng thái DB hiện hành (`401 UNAUTHENTICATED` nếu xóa/lệch `tokenVersion`, `423 ACCOUNT_LOCKED` nếu khóa, `403 EMAIL_VERIFICATION_REQUIRED` nếu chưa xác minh email).
  - *(Lịch sử V10, đã gỡ bỏ khỏi OpenAPI)* Route demo cũ từng áp dụng giới hạn tần suất cửa sổ trượt; hiện hệ thống đã xóa hoàn toàn chế độ demo/sandbox.
  - `OtpAuthService` bọc toàn bộ phát hành (`POST /v1/auth/otp/register`, `POST /v1/auth/otp/login`, `POST /v1/auth/otp/password-reset/request`, `POST /v1/auth/otp/email-change/request`, `POST /v1/auth/otp/resend`) và xác minh (`POST /v1/auth/otp/register/verify`, `POST /v1/auth/otp/login/verify`, `POST /v1/auth/otp/password-reset/confirm`, `POST /v1/auth/otp/email-change/confirm`) trong giao dịch cơ sở dữ liệu có khóa chống đua song song, đồng nhất độ dài mật khẩu mới tối thiểu `12` ký tự.
- **Đồng bộ đầy đủ schema OpenAPI & kiểm soát tranh minh họa trẻ em**:
  - Toàn bộ 78 operations khai báo đúng schema Zod đầu vào/đầu ra, tham số đường dẫn (`{batchKey}` trên `PUT /v1/admin/content-review/sample-batches/{batchKey}`), tham số truy vấn (`view`, `game`, `from`, `to`, `timeZone`, bộ lọc phân trang) và mã `200` idempotent replay trên `POST /v1/children/{id}/game-sessions`.
  - Bộ thẩm định media (`content-media.ts`) từ chối duyệt bài `PICTURE_NAMING` / `CHOICE_SPEAK` nếu tệp `.svg` chứa thẻ `<text` hoặc `<tspan` (`SVG_CONTAINS_TEXT_LABEL`) nhằm ngăn lộ đáp án chữ cho trẻ.
  - Máy chủ HTTP API phục vụ thêm các route tĩnh chỉ đọc theo danh sách trắng chặt chẽ (`GET /cat.svg`, `GET /audio/curated-vi/:file`, `GET /illustrations/items/:file`, `GET /illustrations/topics/:file`, không thuộc nhóm `/v1/*` JSON API) để ứng dụng di động phát trực tiếp âm thanh mẫu `LISTEN_REPEAT` và hiển thị tranh minh họa tương đương Web.

## Bổ sung 29/10/2026 (Checkpoint V9): 78 OpenAPI operations, che dữ liệu `?view=child`, đăng nhập Demo phía máy chủ, `speechFunnel` và `PhoWhisper` CTranslate2

OpenAPI thời điểm V9 đạt **78 operations** (`docs/contracts/generated/openapi.json`), đồng bộ với `@speakup/contracts` và `scripts/export-contracts.ts`:
- **Đổi mật khẩu đã xác thực (`POST /v1/auth/password/change`, `PUT /v1/auth/password`)**:
  - *(Lịch sử V9, đã gỡ bỏ khỏi OpenAPI)* Chế độ đăng nhập nhanh sandbox và khóa bảo vệ tài khoản demo dùng chung đã được gỡ bỏ hoàn toàn khỏi hệ thống thực tế.
  - `POST /v1/auth/password/change` được chuẩn hóa vào OpenAPI song song với `PUT /v1/auth/password`, bắt buộc kiểm tra mật khẩu hiện tại, tăng `tokenVersion` và thu hồi toàn bộ `RefreshSession` khác.
- **Che dữ liệu đánh giá & transcript trên luồng giao diện trẻ (`?view=child`)**:
  - `AttemptQuery` (`view?: 'child' | 'adult'`) áp dụng trên `GET /v1/attempts/:id`, `PUT /v1/attempts/:id/audio` và `GET /v1/children/:id/progress`.
  - Khi `view=child`: máy chủ xóa sạch trên đường mạng (`evaluation = null` hoặc chuẩn hóa `NOT_MATCHED` thành `NEEDS_REVIEW` tùy bề mặt, `speech.transcript = null`, `speech.recognitionConfidence = null`, `speech.confidenceKind = null`, `speech.rawSignals = {}`, `matchedObservations = 0`, và xóa `evaluation` trên `history` trong `/progress?view=child`) để trẻ hoặc DevTools trên màn hình trẻ không nhìn thấy transcript thô hay nhãn so khớp, trong khi cơ sở dữ liệu vẫn lưu đầy đủ phục vụ phụ huynh/chuyên viên.
- **Giám sát phễu nhận diện âm thanh không chứa PII (`opsMetrics.speechFunnel` trên `GET /v1/admin/ops-metrics`)**:
  - Bổ sung khối `speechFunnel` tổng hợp ẩn danh 24 giờ gần nhất (`noSpeechLast24h`, `qualityRejectedLast24h`, `asrEmptyLast24h`, `needsReviewLast24h`, `targetMatchedLast24h`, `e2eLatencyMsP50`, `e2eLatencyMsP95`) cho `ADMIN` và `AUDITOR`, tuyệt đối không chứa `childId`, biệt danh hay transcript.
- **Ứng viên ASR tiếng Việt cục bộ (`services/speech`, `PhoWhisper` CTranslate2 `int8`)**:
  - Giữ nguyên hợp đồng nội bộ `POST /v1/transcriptions` (chỉ trả `transcript`, `recognitionConfidence: null`, `quality`, `provenance`, `rawSignals`; backend vẫn độc quyền `evaluateTranscript` theo `transcript-exact-v1`).
  - Bổ sung các mô hình tiếng Việt chuyên biệt `phowhisper-tiny` (`vinai/PhoWhisper-tiny`, `BSD-3-Clause`, ghim revision `cc51d32be916efebde04ff549854fa1741cb5c02`, `model.bin` SHA-256 `f8439f782dcd4b51dfcc906d5688b10470cee3b2a7d31021d4797533f38f14d9`), `phowhisper-base` (`vinai/PhoWhisper-base`, revision `7ebdb9e88f5cc5271fb88f4d642c82ff9388650e`, `model.bin` SHA-256 `8b039b26e4e640942900d93f1094ee83a2d71c0245e398bc83b02494e868e588`) và mô hình tinh chỉnh cụm từ ngắn tiếng Việt trên ngữ liệu mở `CC0-1.0` (`phowhisper-tiny-vi-short`) bên cạnh `tiny` và `base`, có kiểm chứng SHA-256 ngoại tuyến (`SPEECH_ALLOW_MODEL_DOWNLOAD=0`).

## Bổ sung 23/10/2026 (V0–V9 / G7–G8): 57 OpenAPI operations thời điểm G8, RBAC 7 vai trò, thư viện 10.000 bài tập và AI cục bộ

OpenAPI thời điểm 23/10/2026 có **57 operations** (`docs/contracts/generated/openapi.json`). Bên cạnh 30 route G1–G6 (`GET /v1/attempts/:id/audio`, `GET /v1/admin/exercises`, `POST /v1/admin/exercises`, `PUT /v1/admin/exercises/:id`, `PUT /v1/admin/exercises/:id/status`, `targetSessionsPerWeek` & `adherence`), hệ thống bổ sung 27 route V2 (`G7`–`G8`):
- **Xác thực, phiên thiết bị, TOTP, lời mời & quản trị (`A1–A6`, `B1–B3`)**: `POST /v1/auth/refresh` (rotating refresh token + reuse family revocation `401 REFRESH_REUSED`), `GET /v1/auth/devices`, `DELETE /v1/auth/devices`, `DELETE /v1/auth/devices/:id`, `POST /v1/auth/password-reset/issue` & `POST /v1/auth/password-reset/redeem` (`FOR UPDATE` single-use), `PUT /v1/auth/password`, `POST /v1/auth/totp/setup`, `POST /v1/auth/totp/enable`, `POST /v1/auth/invitations`, `POST /v1/auth/invitations/accept` (`FOR UPDATE`), `GET /v1/admin/users`, `PUT /v1/admin/users/:id`, `GET /v1/admin/audit-events`, `GET /v1/admin/ops-metrics`. Áp dụng RBAC 7 vai trò (`PARENT`, `CO_GUARDIAN`, `SPECIALIST`, `CONTENT_EDITOR`, `REVIEWER`, `ADMIN`, `AUDITOR`) và zero child data access cho vai trò hệ thống.
- **Lịch luyện tập, child assent, sticker album, xuất/xóa dữ liệu & danh mục 10k (`C1–C4`, `D1–D6`)**: `GET /v1/exercises` hỗ trợ phân trang cursor (`paginated=1`, `limit`, `cursor`, `topic`, `interactionMode`, `difficulty`, `ageBand`, `reviewTier`, `q`, P95 < 500ms trên 10.001 bài); `GET /v1/children/:id/schedule`, `PUT /v1/children/:id/schedule`, `PUT /v1/children/:id/assent`, `GET /v1/children/:id/stickers`, `GET /v1/children/:id/export`, `DELETE /v1/me`.
- **Trợ lý AI cục bộ không chấm điểm (`AI-01…AI-12`)**: `POST /v1/ai/weekly-summary`, `POST /v1/ai/help`, `POST /v1/ai/filter-suggest`, `POST /v1/ai/content-draft`, `POST /v1/ai/mascot-lines`. Chỉ dành cho người lớn đã xác thực; `PII Redactor` + `ChildDataFirewall` chặn tuyệt đối audio/nickname/childId/transcript thô; `SafetyOutputFilter` chặn từ khóa chẩn đoán/điểm số/phần trăm và luôn có deterministic fallback khi `services/ai` (`127.0.0.1:8002`) tắt.
- **Route G4 trước đó**: `GET /v1/attempts/:id/audio` (proxy phát lại âm thanh riêng tư dưới `ChildProfile FOR UPDATE` + `AuditEvent`), `GET /v1/admin/exercises` và `adherence` trên `GET /v1/children/:id/report`.

## Bổ sung 16/10/2026: kế hoạch và gợi ý

OpenAPI thời điểm 16/10 có 25 operations. GET children/:id/plan trả dataEpoch và revisions; PUT children/:id/plan/revisions/:revision nhận dataEpoch, exerciseIds 1–12 mã duy nhất có thứ tự, pinnedExerciseId null hoặc thuộc danh sách, reason 10–500 ký tự. Guardian hoặc SPECIALIST có assignment active, consent hiện hành; kiểm dưới child lock. Revision 1–100 nối tiếp, cùng actor và payload replay; khác payload/actor hoặc không nối tiếp trả PLAN_CONFLICT409. Epoch cũ trả CONSENT_REQUIRED409 kể cả đã regrant. Revoke/delete xóa revisions và reason.

GET children/:id/recommendations nhận interactionMode tùy chọn, trả RecommendationResponse canonical: ruleVersion practice-recommendation-v1, calibrated=false, dataEpoch, planRevision, cửa sổ 14 ngày trượt UTC, tối đa 12 items có rank/reason/counts và availableExercises tối đa 200 cho editor. Quan sát dùng effective review hiện tại, chỉ attempt current epoch và phiên bản bài hiện tại. Không đồng nhất với cửa sổ cohort ngày local của /report. Catalogue >200 trả CATALOG_TOO_LARGE409; >1000 phiên chứa attempt trong cửa sổ trả REPORT_TOO_LARGE409, không cắt âm thầm. Tất cả response no-store.

Exercise DB có ageBands, mặc định hai nhóm của demo cũ để giữ tương thích snapshot Exercise v1. Gợi ý, plan write và createSession kiểm approved/enabled/tuổi/media đúng mode. Bài không hợp lệ trả EXERCISE_UNAVAILABLE409. Legacy GET /exercises vẫn cùng schema; eligibility theo hồ sơ phải dùng endpoint gợi ý hoặc tạo session. Chi tiết và giới hạn ở ../recommendations-runbook.md; đây không phải CMS hoàn chỉnh.

## Cập nhật14/10/2026: session lifecycle

Checkpoint session ban đầu có16 operations: bổ sung GET /sessions/:id, PUT /sessions/:id/completion và PUT /sessions/:id/cancellation, cùng SessionResponse. Guardian-only; timestamp completedAt cho mọi terminal session. Completion busy trả409 SESSION_BUSY; replay cùng action giữ timestamp. Hủy/hết hạn chỉ terminalize attempts chưa xong, giữ completed result. Finalize/claim/upload fence theo state/expiresAt dưới child lock; consent ưu tiên trước state khi thu hồi. Quota tự đóng khi không pending;20 attempts kỹ thuật không thành failure trẻ. Chi tiết ADR0004 và evidence/session-lifecycle.json. Các đoạn mang nhãn G1 phía dưới là phạm vi checkpoint12/10 trước bổ sung này, không mô tả giới hạn của route hiện tại.

MVP contract v1. packages/contracts/src/index.ts là canonical enum/validation cho request và response; scripts/export-contracts.ts sinh JSON Schema/OpenAPI của 13 routes G1 đã triển khai. Web lấy response types từ schema này; live test parse response HTTP thật. Bản này mô tả invariants và lifecycle, không tự sửa payload khác schema. Error HTTP API công khai {code, message, correlationId}, gồm rate-limit và malformed JSON; timestamp ISO8601 UTC; auth Bearer JWT. Client không được chọn guardian role hoặc trusted confidence. Routes đích chưa code được ghi rõ, không đưa vào OpenAPI G1.

## Bổ sung G4 local ngày14/10/2026

OpenAPI thời điểm G4 có 22 operations. GET /me trả live database role; POST children chỉ PARENT. GET children gồm guardian-owned và assigned specialist active+consent, không trả revoked/deleted. Guardian PUT children/:id/assignments/:specialistId {active} chỉ đối tượng role SPECIALIST; GET assignments guardian-only. Không public role provisioning; CLI admin:role yêu cầu cờ xác nhận local.

GET attempts/:id/reviews trả automaticEvaluation và latest effective decision/revision, snapshot, audit. PUT attempts/:id/reviews/:revision nhận decision/reason10..500, role SPECIALIST+ACTIVE assignment, COMPLETED+qualityOK/speechDetected/evaluation hợp lệ. Số liền sau mới tạo; cùng actor/payload/number replay, cạnh tranh/khác payload ->REVIEW_CONFLICT409. REVIEW_NOT_ALLOWED409 không biến lỗi audio thành trẻ sai. Max100 revisions. Guardian đọc audit nhưng không review. Automatic AttemptResponse giữ nguyên để tương thích, report dùng effective kết quả.

GET children/:id/report nhận from/to YYYY-MM-DD paired exclusive end, tối đa31 local days, default14 ngày và timeZone IANA (default Asia/Ho_Chi_Minh). PostgreSQL chuyển hai local midnight ra UTC. Cohort session-created-in-window/current epoch, attempts trước endUtc; latest review hiện tại không as-of. Aggregate không truncate100: cap1000 sessions->REPORT_TOO_LARGE409; history100. Ratios có numerator/denominator/value=null khi denominator0. Metrics canonical trong architecture/metrics.md; calibrated=false, adherence null. Legacy /progress không thay đổi schema/counts và không phản ánh revisions.

Assignment/review/report/getAttempt đều kiểm scope và epoch trong child-row transaction; revoke/unassign khóa cùng row. Request đã serialize trước revoke có thể hoàn tất; mọi read/write serialize sau bị từ chối. HTTP Cache-Control:no-store. Revocation xóa review reasons, speech/evaluation và inactive assignments; regrant không khôi phục. Không media playback route hoặc signed public URL. Metadata review chưa đủ gate chuyên viên nghe thật.

## Payload và routes

| Route | Input và output | Ownership |
|---|---|---|
| POST /v1/auth/register, /login | email/password -> accessToken/userId, parent-only registration | API |
| POST /v1/children, GET /v1/children | nickname/ageBand -> id, nickname, ageBand, consentActive=false, dataEpoch; GET list cùng ChildResponse | Guardian |
| PUT /v1/children/:id/consent | granted/version -> new epoch; grant explicit disclosure | Guardian |
| DELETE /v1/children/:id | logical tombstone, cleanup state | Guardian |
| GET /v1/exercises | APPROVED library, contentUnit/interactionMode/acceptedAnswers/media/version | API |
| POST /v1/sessions | childId/exerciseId -> persisted active session, snapshot | API |
| POST /v1/attempts | sessionId + Idempotency-Key UUID -> attemptId/PENDING_UPLOAD | Guardian context |
| PUT /v1/attempts/:id/audio | binary <=4MiB, actual Content-Type; same attemptId, SHA256 replay semantics | API verifies S3 put and consent fence |
| GET /v1/attempts/:id | jobStatus + feedbackCode + evaluation nullable + provenance | Auth + scope |
| GET /v1/children/:id/progress | counts + exclusion metadata, no double counter | API |
| POST /v1/attempts/:id/reviews | expectedRevision + decision + reason -> immutable revision | ĐÍCH G4, chưa route/OpenAPI |

GET /v1/health là route G1 thứ 13. Đọc lại canonical SessionResponse: có id/childId/exerciseId/snapshot/state/createdAt/expiresAt/**completedAt nullable**. G1 không có route đọc audio, specialist reviews, content admin hay explicit session close; không diễn giải mô tả đích như payload đã hỗ trợ.

Equivalent proxy upload replaces upload-init/complete for G1. attempt creation reserves an ID; successful private upload is confirmed by API only after checksum/size and metadata commit. Client cannot mark upload complete by itself. Content mismatch on replay -> IDEMPOTENCY_CONFLICT, never silently accepts different recording under same logical attempt. HTTP lost response after commit must be recoverable with GET.

## Technical/business states

jobStatus: PENDING_UPLOAD/UPLOAD_FAILED/QUEUED/PROCESSING/COMPLETED/REJECTED/FAILED/TIMED_OUT/CANCELLED/EXPIRED. feedbackCode: TARGET_MATCHED/NEEDS_REVIEW/RECORD_AGAIN/TECHNICAL_ERROR/CANCELLED/NOT_MATCHED. NOT_MATCHED is reviewed or future calibrated output, not uncalibrated ASR certainty. evaluation=null on technical errors/reject/cancel. recognitionConfidence=null valid, raw token/log probability are distinct fields. No universal SUCCESS.

Speech job speech.evaluate.v1: {schemaVersion:1, attemptId, childId, dataEpoch, correlationId}. Redis jobId uses attemptId-epoch, no colon. Targets, transcripts, object URLs and credentials forbidden in queue. Backend reloads authoritative snapshot and permission. Max3 delivery attempts, exponential backoff starting1s; concurrency1; cap pending20 initial. Dispatcher checks persisted QUEUED attempts to recover DB commit/Redis gap. Upload reservation expires after15min. PROCESSING lease lasts90s; dispatcher marks an expired processing lease FAILED + STALE_LEASE (technical, not child failure), rather than automatically reclaiming a terminal attempt. Claim can replace an expired lease only before dispatcher has terminalized it. A late/replaced lease cannot finalize. Retry/recovery uses a fresh logical attempt after terminal failure.

Python POST /v1/transcriptions takes multipart file only with X-Correlation-ID; service configured language vi, no expectedAnswer/prompt. Max4MiB, decode/resample to mono16k, duration0.4–15s. Response {schemaVersion, transcript, recognitionConfidence:null|number, confidenceKind:null|string, quality:{durationSeconds,rms,clippingRatio,speechDetected,code}, provenance:{provider,model,revision,engine,preprocessingVersion,language,promptUsed:false}, latencyMs, rawSignals}. Quality fail returns transcript=null and quality.code, not a score. Invalid file maps INVALID_AUDIO; unavailable model MODEL_UNAVAILABLE; timeout maps MODEL_TIMEOUT and exhausted state TIMED_OUT. Internal service is not publicly routed; public API is the only client.

Example success: COMPLETED + TARGET_MATCHED, transcript “con mèo”, confidence null, ruleVersion transcript-exact-v1, eligibility true, calibrated false. Example uncertainty: COMPLETED + NEEDS_REVIEW, transcript “con meo”, confidence null, eligibility false, similarity descriptive only. Example silence: REJECTED + RECORD_AGAIN + NO_SPEECH, no evaluation. Example model timeout: TIMED_OUT + TECHNICAL_ERROR + MODEL_TIMEOUT, no eligible observation.

## Security invariants

Correlation ID may come from well-formed UUID header or server-generated; logs never body/token/audio. Idempotency unique(child,key) and request signature(sessionId/exercise snapshot); different input same key ->409. Identical upload replay uses checksum and terminal result; no enqueue duplicate. Session maxAttempts counts eligible evaluations per target; technical request rate/quota separate. Reservation cannot overrun concurrently because child/session row is locked.

Consent/revoke/delete use child row lock and epoch increment. Claim and finalize lock same child; finalize requires ACTIVE consent/current epoch/not deleted/current lease and nonterminal state. If any fail discard result, never upsert. Job cancellation does not guarantee CPU inference stops, so commit fence is mandatory. Future media-read route must check current scope/consent; G1 has no audio-read route or signed upload URL. Orphan cleanup is durable/retryable; revoke/delete response currently reports PENDING_VERIFICATION, not a completed physical-purge promise. Regrant does not recover old data. DB migrations and generated contracts have integrator ownership.

Upload confirmation also requires PENDING_UPLOAD/UPLOAD_FAILED, current upload token, unexpired90s upload lease and reservation deadline. An expired upload cannot return to QUEUED. Each upload lease owns a distinct private object key; cleaning up a superseded upload cannot delete the replacement recording. Cleanup tasks use a monotonically increasing generation: rearming while an older delete is in flight cannot be acknowledged by the old generation. Completion requires S3 HEAD404 after delete; completed tombstones remain durable and are rechecked in bounded batches after60s to catch late storage commits. This proves API-level absence, not erasure from disks/backups and not a maximum purge SLA. UPLOAD_SUPERSEDED409 requires retry/requery; terminal EXPIRED requires a new attempt.

## Error mapping

Public G1 API: INVALID_INPUT400 (including malformed JSON); UNAUTHENTICATED401; NOT_FOUND404 to avoid enumeration; ACCOUNT_EXISTS409; CONSENT_REQUIRED409; IDEMPOTENCY_CONFLICT409; ATTEMPTS_EXHAUSTED409; SESSION_CLOSED409; UPLOAD_IN_PROGRESS409; UPLOAD_SUPERSEDED409; UPLOAD_EXPIRED410; PAYLOAD_TOO_LARGE413; UNSUPPORTED_MEDIA415; QUEUE_BUSY/TECHNICAL_QUOTA/RATE_LIMITED429; STORAGE_UNAVAILABLE503. Exact schemas/statuses are in generated OpenAPI.

Speech is asynchronous: malformed decoded audio yields private Python INVALID_AUDIO422, then public attempt REJECTED/RECORD_AGAIN through GET200. Model timeout/unavailable are persisted TIMED_OUT/FAILED with MODEL_TIMEOUT/SPEECH_UNAVAILABLE after retry, not synchronous public upload504/503. A future direct speech route must not be inferred from this contract. Consumer renders technical/help states, not wrong speech. See test strategy for real/fake paths and status for implemented routes.
