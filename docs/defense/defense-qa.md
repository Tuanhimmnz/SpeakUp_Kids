# Bộ 21 Câu Hỏi Phản Biện Chuyên Sâu và Đáp Án Kỹ Thuật — SpeakUp Kids (`v3.3.0`)

- **Tên đề tài đăng ký**: *"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"* (Hệ thống phần mềm: **SpeakUp Kids `v3.3.0`**)
- **Sinh viên thực hiện**: **Dương Trọng Tuấn** (MSV `1771020715`, Lớp `CNTT 17-08`, Khoa Công nghệ thông tin — Trường Đại học Đại Nam) · Giảng viên hướng dẫn: **ThS. Lê Tuấn Anh**

Tài liệu này tổng hợp câu trả lời súc tích, chính xác về mặt kỹ thuật kèm dẫn chứng tệp mã nguồn và bằng chứng kiểm thử cho **21 câu hỏi chuyên môn trọng tâm** dự kiến từ Hội đồng Chấm Đồ án Tốt nghiệp.

---

## Câu 1 (Đạo đức & Hiệu chuẩn mô hình): Tại sao hệ thống không hiển thị "Phần trăm phát âm chuẩn (ví dụ: 85%)" cho trẻ và phụ huynh, đồng thời phân biệt cơ chế hiệu chuẩn giữa `wav2vec2-vi-north-pron-v2` và `PhoWhisper` như thế nào?

**Trả lời kỹ thuật**:
1. **Loại bỏ con số phần trăm giả lâm sàng trên bề mặt người dùng**:
   - Trẻ 4–8 tuổi đang tập nói rất dễ nản lòng trước các nhãn phán xét dạng *"Đạt 42%"*, trong khi phụ huynh dễ nhầm lẫn một tỷ lệ phần trăm chưa qua kiểm định lâm sàng trẻ em (IRB) với kết luận chẩn đoán y khoa.
   - Toàn bộ bề mặt trẻ (`/hoc`, `/mua-chu`, `/non-la-jump`) và Góc Phụ huynh (`/phu-huynh`) cam kết **`0` ký hiệu `%`** và **`0` từ ngữ chê trách** (cưỡng chế tự động qua hàm `scanChildSurfaceTextForForbiddenTerms` kèm bộ lọc ký tự ẩn `stripInvisibleFormatChars` trong `packages/contracts/src/ui-guardrails.ts`); khi trẻ đang tập, chi tiết điểm số kỹ thuật luôn ẩn dưới cổng khóa `ParentGateModal`.
2. **Phân định minh bạch hai cơ chế đánh giá (`childConsentFieldDataUsed = false`)**:
   - **Bộ chấm âm vị chính `wav2vec2-vi-north-pron-v2` (`int8` ONNX)**: Chỉ hiệu chuẩn ngưỡng quyết định `GOP + DSP-Fused Competitor LLR v2.1` trên tập giữ lại bất giao người đọc và bất giao họ từ `val_eval` (`calibration.json` khóa mã băm `SHA-256 = 30e483c2...` trong [registry.json](../../models/registry.json), kiểm soát tỷ lệ khen nhầm `falsePraiseRate = 1,59% <= 15%` trên tập mù `test_eval`) để xuất phản hồi định tính 3 thành phần âm tiết (`Âm đầu · Vần & Âm cuối · Thanh điệu`: `GOOD` / `RETRY` / `UNCLEAR`) và gợi ý khẩu hình, không xuất điểm `%`.
   - **Nhánh chép lời tự do dự phòng `PhoWhisper` (`faster-whisper`)**: Xác suất token subword người lớn chưa hiệu chuẩn luôn giữ trung thực `recognitionConfidence: null` và `Evaluation.calibrated: false`, chỉ trả về trạng thái hành động thận trọng (`TARGET_MATCHED`, `NEEDS_REVIEW`, `RECORD_AGAIN`).
- **Dẫn chứng**: [SpeakUp_Kids_Proposal_v2.md](../proposal/SpeakUp_Kids_Proposal_v2.md), [eval-final.md](../ai/eval-final.md), [registry.json](../../models/registry.json), `packages/contracts/src/ui-guardrails.ts`.

---

## Câu 2 (Xử lý ngữ âm Tiếng Việt): Tại sao quy tắc đánh giá văn bản `transcript-exact-v1` và bộ phân tích G2P bắt buộc giữ nguyên dấu tiếng Việt (Unicode NFC) thay vì bỏ dấu để dễ khớp hơn?

**Trả lời kỹ thuật**:
1. **Vai trò khu biệt nghĩa của thanh điệu và dấu phụ nguyên âm tiếng Việt**:
   - Tiếng Việt là ngôn ngữ thanh điệu phân tiết tính; dấu thanh và dấu phụ nguyên âm quyết định trực tiếp mục tiêu rèn phát âm (`"con mèo"` khác `"con meo"`, `"quyển vở"` khác `"quyển vỡ"`, `"nón lá"` khác `"lón lá"`). Nếu bỏ dấu hoặc dùng khoảng cách ký tự không dấu để chấm đạt, hệ thống sẽ mắc lỗi **khen nhầm phát âm sai (`False Praise`)**.
2. **Chuẩn hóa chính tả dùng chung & Gióng hàng cấp âm tiết (`NFC` + Needleman–Wunsch)**:
   - Cả `evaluateTranscript()`, thuật toán quy hoạch động `analyzeVietnameseUtteranceAlignment()` (`packages/contracts/src/vietnamese.ts`) và bộ chuyển đổi `g2p_north.py` (`48` âm vị miền Bắc) đều chuẩn hóa chuỗi về `Unicode NFC`, thống nhất quy tắc đặt dấu thanh tiếng Việt (`òa/oà`, `ủy/uỷ`, `khỏe/khoẻ`, `thúy/thuý`, phân biệt rạch ròi `"gì"` và `"gi"`), đồng thời chuyển toàn bộ mã kỹ thuật sang **nhãn chính tả học đường** qua `formatVietnameseG2pUnitDisplay` (`"∅" → "âm mở"`, `"d_" → "đ"`, `"aj" → "ai"`, `"waj" → "oai"`).
   - Với cụm từ và câu dài (Bậc 4–5), thuật toán quy hoạch động Needleman–Wunsch phân rã từng tiếng thành `(Âm đầu, Vần & Âm cuối, Thanh điệu 1..6)`, khoan dung từ đệm lễ phép đầu câu (*"dạ..."*) nhưng khóa chặt âm tiết mang cặp âm trọng tâm.
- **Dẫn chứng**: `packages/contracts/src/vietnamese.ts`, `services/speech/pron/g2p_north.py`, [integration.md](../contracts/integration.md).

---

## Câu 3 (Ranh giới kiến trúc 4 tầng): Tại sao dịch vụ xử lý tiếng nói Python (`:8001`) không kết nối trực tiếp vào PostgreSQL, và Backend NestJS (`:4000`) kiểm soát hợp đồng dữ liệu như thế nào?

**Trả lời kỹ thuật**:
1. **Nguyên tắc một nguồn sự thật duy nhất (`Single Source of Truth`)**:
   - Dịch vụ Python `services/speech` (`127.0.0.1:8001`) được thiết kế là bộ xử lý tín hiệu phi trạng thái chạy hoàn toàn trên RAM (`Zero-Disk`, không ghi tệp tạm và không có chuỗi kết nối PostgreSQL).
   - Toàn bộ **`87` đường dẫn / `98` thao tác `OpenAPI 3.0.3`** và **`27` mô hình dữ liệu quan hệ Prisma** trên PostgreSQL 17 thuộc quyền quản lý độc quyền của Backend NestJS (`apps/api/src/platform.ts`). Mọi thao tác đọc/ghi kết quả luyện tập của trẻ bắt buộc đi qua tầng kiểm tra quyền sở hữu RBAC, trạng thái `consentActive` và kỷ nguyên dữ liệu `dataEpoch`.
2. **Tách bạch chấm âm vị có mục tiêu và chép lời mù không gợi mồi**:
   - Các tuyến `/pronunciation/score` và `/pronunciation/quick` dùng `wav2vec2-vi-north-pron-v2` căn chỉnh cưỡng bức chuỗi âm vị để đo tỷ số hợp lý đối thủ (`GOP + Competitor LLR`), hoàn toàn không có bộ sinh chữ nên không thể bịa từ.
   - Tuyến chép lời tự do dự phòng `/v1/transcriptions` (`PhoWhisper`) cưỡng chế bất biến hợp đồng `promptUsed: z.literal(false)` — tuyệt đối không truyền từ mục tiêu vào `initial_prompt` nhằm loại bỏ hiện tượng chép lời ảo theo mồi.
- **Dẫn chứng**: [system-design.md](../architecture/system-design.md), [openapi.json](../contracts/generated/openapi.json), `services/speech/app.py`, `apps/api/prisma/schema.prisma`.

---

## Câu 4 (Tương tranh & Quyền riêng tư): Điều gì xảy ra nếu Phụ huynh bấm "Thu hồi đồng ý" trên `/phu-huynh` đúng vào mili-giây mà Worker vừa chấm xong âm thanh và chuẩn bị ghi kết quả vào CSDL, đồng thời làm sao tránh nghẽn khóa khi tải trang?

**Trả lời kỹ thuật**:
Hệ thống kết hợp **khóa dòng bi quan (`SELECT ... FOR UPDATE`) trên mọi đường ghi/thay đổi đồng thuận** với **truy vấn đọc không giữ khóa** và **hàng rào kỷ nguyên dữ liệu (`dataEpoch` + `leaseToken`)**:
1. Các truy vấn chỉ đọc như `GET /v1/children/:id/daily-path` thực thi kiểm tra quyền xem mà không khóa dòng `FOR UPDATE`, kết hợp bộ đệm danh mục bài học `O(1)` giúp thời gian đáp ứng khi ấm đạt `< 30 ms` và triệt tiêu lỗi tranh chấp giao dịch `P2028`.
2. Ngược lại, khi Worker nhận xử lý một lượt thu (`claim()`), giao dịch ghi khóa dòng `ChildProfile FOR UPDATE`, đối chiếu `child.dataEpoch === payload.dataEpoch` và cấp `leaseToken` có hạn 90 giây.
3. Nếu Phụ huynh gọi `PUT /v1/children/:id/consent` (`granted: false`) trong lúc Worker đang gọi sang `:8001`, giao dịch thu hồi khóa dòng `ChildProfile FOR UPDATE`, **tăng `dataEpoch` lên `dataEpoch + 1`**, đặt `consentActive = false`, xóa dữ liệu dẫn xuất của kỷ nguyên cũ, cắt `leaseToken = null`, chuyển các lượt đang chạy sang `CANCELLED` và tạo `CleanupTask` xóa đối tượng S3.
4. Khi Worker quay lại gọi `finalize()`, nó bắt buộc xin khóa `ChildProfile FOR UPDATE`; hàm `canFinalizeResult()` phát hiện `dataEpoch` đã đổi và `leaseToken` không còn khớp nên lập tức hủy bỏ kết quả trong RAM, không ghi bất kỳ byte nào xuống CSDL.
- **Dẫn chứng**: `apps/api/src/platform.ts`, `apps/api/src/lifecycle.ts`, [privacy-races.json](../evidence/privacy-races.json).

---

## Câu 5 (Sao lưu & Khôi phục): Làm sao đảm bảo một hồ sơ trẻ đã xóa hoặc thu hồi đồng ý không bị "hồi sinh" khi khôi phục (`pg_restore`) từ bản sao lưu hôm trước, và tại sao sổ cái xóa được lưu ngoài cơ sở dữ liệu chính?

**Trả lời kỹ thuật**:
1. **Sổ cái sự kiện xóa lưu trên tệp JSONL độc lập ngoài cơ sở dữ liệu chính**:
   - Nếu lưu danh sách xóa bên trong chính cơ sở dữ liệu PostgreSQL, thao tác `pg_restore` từ bản sao lưu ngày hôm trước sẽ ghi đè và làm mất luôn cả các bản ghi xóa mới phát sinh sau thời điểm sao lưu!
   - Vì vậy, `apps/api/prisma/schema.prisma` giữ đúng **27 mô hình nghiệp vụ**, còn sổ cái sự kiện xóa/thu hồi đồng ý được lưu độc lập ngoài bản chụp CSDL dưới dạng tệp dòng JSONL và đối chiếu qua hàm `reconcileTombstoneLedgerEntries` (`apps/api/src/platform.ts`). Khi khôi phục vào CSDL cô lập, hệ thống bắt buộc chạy bước đối chiếu sổ cái JSONL này để nâng `dataEpoch`, tẩy sạch dữ liệu dẫn xuất (`nickname = 'deleted'`) và xếp lại `CleanupTask` xóa đối tượng S3 trước khi mở lưu lượng HTTP.
2. **Phân biệt trung thực giữa S3 `HEAD 404` và xóa vật lý ổ cứng SSD**:
   - Lệnh `DeleteObjectCommand` kèm kiểm tra lặp `HeadObjectCommand → 404` sau 60 giây chứng minh đối tượng đã biến mất ở tầng giao diện lưu trữ và ứng dụng. Tuy nhiên, do cơ chế cân bằng hao mòn (`wear-leveling`) của bộ điều khiển Flash trên ổ SSD, đồ án công bố trung thực đây là xóa mức giao diện lưu trữ/CSDL chứ không tuyên bố quá mức là xóa từ tính cấp phần cứng.
- **Dẫn chứng**: [backup-retention.md](../architecture/backup-retention.md), `apps/api/src/platform.ts`, `apps/api/prisma/schema.prisma`.

---

## Câu 6 (Chịu lỗi hạ tầng): Hệ thống xử lý thế nào nếu kho S3 gặp sự cố giữa lúc tải tệp âm thanh lên, hoặc nếu Redis bị ngắt ngay sau khi API vừa nhận xong tệp?

**Trả lời kỹ thuật**:
1. **Sự cố S3 giữa lúc tải lên (`PutObjectCommand` thất bại)**:
   - API cấp `uploadToken` tạm thời (90 giây) và định danh khóa đối tượng theo `childId/dataEpoch/attemptId/checksum/uploadToken`. Nếu ghi S3 lỗi, lượt thu chuyển sang `UPLOAD_FAILED` (`503 STORAGE_UNAVAILABLE`) để ứng dụng khách thử gửi lại vào cùng `attemptId` mà không làm mất lượt luyện; đối tượng mồ côi (nếu có) được gom qua `CleanupTask`.
2. **Sự cố Redis sau khi PostgreSQL đã ghi `status = 'QUEUED'` (`Transactional Outbox / Reconcile`)**:
   - PostgreSQL là nguồn sự thật duy nhất: `platform.upload()` chốt trạng thái `QUEUED` trong CSDL, còn nhịp điều phối nền `platform.dispatch()` (mỗi 2 giây) quét các bản ghi `QUEUED` đẩy sang BullMQ với mã công việc tất định `jobId = "${attempt.id}-${attempt.dataEpoch}"`. Khi Redis phục hồi, các lượt đang chờ được đẩy tiếp tự động mà không mất dữ liệu và không tạo tác vụ trùng.
- **Dẫn chứng**: `apps/api/src/platform.ts` (`upload`, `dispatch`), [recovery-security.json](../evidence/recovery-security.json).

---

## Câu 7 (Hiệu năng CPU `int8` ONNX & Điều tiết tải): Làm thế nào dịch vụ chấm phát âm đạt độ trễ `~30–46 ms` trên CPU phổ thông không cần GPU rời, và kiểm soát quá tải đồng thời ra sao?

**Trả lời kỹ thuật**:
1. **Tối ưu hóa đồ thị ONNX `int8` và vector hóa lô CTC**:
   - Mô hình `wav2vec2-vi-north-pron-v2` được lượng tử hóa động các phép nhân ma trận sang `QUInt8` (`121,3 MB`, giữ `fp32` ở bộ trích đặc trưng sóng âm 1D) và chạy thuần trên `onnxruntime` CPU (`0` phụ thuộc `torch` lúc chạy, `165/165` bài kiểm thử giọng nói Python đạt).
   - Hệ thống kết hợp suy luận phi khóa (`1,59×` thông lượng 2 luồng), bộ đệm `@lru_cache(2048)` cho bộ tách âm vị G2P, hồ vùng đệm nháp FFT/Viterbi theo luồng giảm `78,9%` cấp phát đỉnh NumPy, cùng hàm quy hoạch động tiến CTC theo lô `ctc_forward_log_likelihood_batch` (**tăng tốc `3,4×–3,9×`** cho `/pronunciation/quick`). Nhờ đó `/pronunciation/score` đạt **`P50 = 29,87 ms`** (`P95 = 42,55 ms`) và `/pronunciation/quick` đạt **`P50 = 46,43 ms`** (`P95 = 51,45 ms`).
2. **Chốt chặn quá tải trực tiếp & Kiểm soát áp lực ngược (`Backpressure`)**:
   - Dịch vụ `:8001` giới hạn số lượt suy luận đồng thời và trả ngay `503 SPEECH_UNAVAILABLE` (`MODEL_BUSY`) kèm vòng đệm đo độ trễ `pronTelemetry` (`maxlen = 128`) trên `GET /ready`.
   - Với hàng đợi chép lời bất đồng bộ BullMQ, API kiểm tra tải dưới khóa tư vấn `pg_advisory_xact_lock(4901)` và từ chối sớm với mã `429 QUEUE_BUSY` khi số tác vụ chờ chạm ngưỡng trần `20`, đồng thời tự thu hồi khóa thuê quá 90 giây (`STALE_LEASE`).
- **Dẫn chứng**: [eval-final.md](../ai/eval-final.md), `services/speech/pron/scorer.py`, `services/speech/app.py`, `apps/api/src/worker.ts`.

---

## Câu 8 (Nghiệp vụ sư phạm): Làm sao hệ thống phân biệt giữa "trẻ phát âm chưa tròn" với "lỗi kỹ thuật hoặc tạp âm" để không trừ oan lượt luyện và không hạ hộp ôn tập Leitner của trẻ?

**Trả lời kỹ thuật**:
1. **Tách biệt hạn mức đánh giá hợp lệ (`maxAttempts = 3`) và hạn mức lỗi kỹ thuật (`20` lượt/phiên)**:
   - Khi bản thu vi phạm cổng tín hiệu (`NO_SPEECH`, `TOO_QUIET`, `CLIPPED`, `TOO_SHORT`, `TOO_LONG`, `INVALID_AUDIO`) hoặc dịch vụ bận, lượt thu mang trạng thái `REJECTED` / `FAILED` với `evaluation = null`.
   - Công thức đếm trong `createAttempt()` chỉ tính các lượt có `evaluation.eligible === true`; vì vậy lỗi kỹ thuật chỉ nhắc trẻ thu lại (`RECORD_AGAIN`), giữ nguyên số cơ hội luyện tập và loại khỏi mẫu số thống kê tiến bộ (`technicalExcluded`).
2. **Bảo vệ giỏ thẻ nhớ lâu Leitner (`ReviewItem`) khi kết quả rơi vào vùng biên `UNCLEAR`**:
   - Trên lộ trình `/hoc`, các bản thu ở vùng biên chưa chắc chắn (`UNCLEAR`) không bị hạ hộp Leitner mà giữ nguyên hộp hiện hành và chuyển vào khay để phụ huynh nghe lại ở tốc độ `0,8×` trên `/phu-huynh`.
- **Dẫn chứng**: `apps/api/src/platform.ts`, [session-lifecycle.json](../evidence/session-lifecycle.json).

---

## Câu 9 (Báo cáo tiến bộ & Múi giờ): Khi người lớn xác nhận lại các lượt thu `UNCLEAR` hoặc chuyên viên gửi nhiều bản hiệu đính (`ReviewRevision`), làm sao báo cáo 14 ngày không cộng trùng và tính đúng ngày theo giờ Việt Nam?

**Trả lời kỹ thuật**:
1. **Nguyên lý quan sát có hiệu lực duy nhất (`effectiveObservation` & Xác nhận lũy đẳng)**:
   - Thao tác phụ huynh xác nhận lượt `UNCLEAR` trên `/phu-huynh` có tính lũy đẳng (`idempotent`), không sinh bản ghi trùng khi nhấn lặp.
   - Với chuỗi hiệu đính `ReviewRevision` (`1..100`), truy vấn báo cáo một lượt `O(N)` (`buildProgressReport` trong `apps/api/src/progress.ts`) chỉ lấy bản hiệu đính có `revision` cao nhất và hợp nhất qua `effectiveObservation(attempt)` trong khi vẫn bảo toàn kết quả tự động ban đầu để kiểm toán. Mỗi `attemptId` chỉ đóng góp tối đa 1 quan sát hợp lệ.
2. **Neo ranh giới ngày theo múi giờ IANA `Asia/Ho_Chi_Minh`**:
   - Hệ thống kiểm tra tên múi giờ qua `Intl.DateTimeFormat` và tính mốc nửa đêm bằng `AT TIME ZONE` của PostgreSQL cùng bộ quét xóa bộ đệm hạn mức ngày cũ `sweepStaleVnDayDailyPathCaches`, đảm bảo biểu đồ 7 ngày `DailyProgress` và báo cáo 14 ngày chính xác theo giờ Việt Nam.
- **Dẫn chứng**: [metrics.md](../architecture/metrics.md), `apps/api/src/progress.ts`, [specialist-review.json](../evidence/specialist-review.json).

---

## Câu 10 (Phát triển di động từ Windows): Làm thế nào đồ án kiểm chứng ứng dụng di động cho cả Android và iOS trên máy phát triển Windows với chi phí `$0`?

**Trả lời kỹ thuật**:
Đồ án kết hợp kiểm chứng cục bộ toàn diện trên Windows với đường ống biên dịch không ký trên GitHub Actions ([ADR-0007](../adr/0007-github-private-ios-ci.md)):
1. **Kiểm tra kiểu tĩnh, đơn vị và đóng gói bundle Hermes ngay trên Windows**:
   - Chạy kiểm kiểu TypeScript đồng thời trên `5.9.3` và `6.0.3` (`npm run typecheck:mobile`), chạy **`147/147` bài kiểm thử đơn vị** (`npm run test:mobile`) và đóng gói thực tế bundle sản xuất Hermes cho cả hai nền tảng `ios` và `android` qua `npx expo export` (`0` lỗi).
2. **Chốt chặn bảo mật và biên dịch `.ipa` không ký**:
   - Trước khi đẩy mã lên nhánh chính thức, `node scripts/prepush-check.mjs --all` quét chặn tuyệt đối tệp `.env`, khóa bí mật và tệp âm thanh/nhị phân cá nhân.
   - Workflow `.github/workflows/ios-unsigned.yml` trên máy chủ macOS của GitHub Actions chạy `expo prebuild --platform ios` và `xcodebuild CODE_SIGNING_ALLOWED=NO` để xuất tạo tác `.ipa`, sau đó ký cục bộ qua Sideloadly bằng tài khoản Apple cá nhân miễn phí khi cần cài lên thiết bị thật.
- **Dẫn chứng**: [ADR-0007](../adr/0007-github-private-ios-ci.md), `apps/mobile/app.json`, `scripts/prepush-check.mjs`.

---

## Câu 11 (Vòng đời ghi âm trên Mobile `R-11`): Ứng dụng di động xử lý ra sao khi bị từ chối quyền mic, trẻ nói quá dài quên bấm dừng, thoát ứng dụng ra nền giữa lúc đang thu âm hoặc đăng xuất khi gói tin đang bay?

**Trả lời kỹ thuật**:
Ứng dụng `apps/mobile` cưỡng chế 4 cơ chế bảo vệ vòng đời:
1. **Từ chối quyền Microphone**: Hiển thị thông báo tiếng Việt hướng dẫn người lớn mở quyền trong Cài đặt, không tạo `PracticeAttempt` rỗng lên máy chủ.
2. **Trần thời lượng thu tự động `14` giây & Khôi phục sau ngắt âm thanh**: Hẹn giờ tự động chốt lượt thu ở mốc `14s` (dưới trần `15s` của máy chủ để tránh lỗi `AUDIO_TOO_LONG`) và hỗ trợ khôi phục micro một chạm `recoverAfterAudioInterruption` sau khi có cuộc gọi hoặc mất tiêu điểm âm thanh.
3. **Tự dừng thu, xóa tệp tạm và khóa cổng phụ huynh khi xuống nền (`AppState`)**: Ngay khi `AppState` rời `'active'`, khóa tuần tự `voiceTurnSeqRef` tăng lên, bộ ghi âm dừng tức thì, tệp ghi âm tạm trên bộ nhớ máy bị xóa sạch trong khối `finally`, đồng thời cổng `<ParentGatePrompt>` tự động khóa lại (`adultSectionUnlocked = false`).
4. **Rào phạm vi phiên (`requestScope`) & Không sao lưu đám mây**: Mọi phản hồi mạng trả về sau khi người dùng đã đăng xuất hoặc đổi hồ sơ đều bị loại bỏ; `withLocalPrivacy.cjs` đặt `android:allowBackup="false"` và không lưu dữ liệu định danh trẻ vào bộ đệm ngoại tuyến.
- **Dẫn chứng**: `apps/mobile/App.tsx`, `apps/mobile/plugins/withLocalPrivacy.cjs`, [android-runbook.md](../android-runbook.md).

---

## Câu 12 (Phương pháp kiểm chứng & Chuẩn bị IRB): Tại sao đồ án tách thành 4 cấp độ bằng chứng (`E-1..E-4`), giữ `G5-01`/`G5-03 = NOT_VERIFIED` và xây dựng phòng thu `/quan-tri/thu-mau` như thế nào?

**Trả lời kỹ thuật**:
1. **Không suy diễn chéo giữa 4 cấp độ bằng chứng**:
   - `E-1` kiểm chứng máy trạng thái và quy tắc tính toán bằng bộ cung cấp giả lập; `E-2` kiểm chứng mô hình thật `wav2vec2-vi-north-pron-v2` (`F1 = 89,86%`, `PER = 9,95%`) trên ngữ liệu người đọc độc lập hợp pháp; `E-3` kiểm chứng đầu-cuối `13/13` tuyến Web trên trình duyệt thật và gói Mobile Hermes; còn `E-4` là kiểm định thực địa trên giọng nói trẻ em 4–8 tuổi.
2. **Tuân thủ đạo đức nghiên cứu và sẵn sàng hạ tầng thu mẫu có IRB (`/quan-tri/thu-mau`)**:
   - Việc tự ý thu thập giọng nói trẻ em khi chưa có phê duyệt của Hội đồng Đạo đức (IRB) vi phạm Điều 24 Luật `91/2025/QH15`; do đó đồ án giữ nguyên `childConsentFieldDataUsed = false` và `G5-01`, `G5-03 = NOT_VERIFIED`.
   - Để sẵn sàng cho giai đoạn thử nghiệm chính thức, phân hệ `/quan-tri/thu-mau` lưu mô hình `VoiceSample` chuẩn `16 kHz mono PCM WAV` trên 100 cặp từ tối thiểu, đo tự động tỷ số tín hiệu trên nhiễu (`snrDb`), tỷ lệ cắt đỉnh (`clippingRatio`), đối chứng ONNX theo lô và xuất tệp kê khai chia tách **bất giao người đọc `60/20/20`** phục vụ tái hiệu chuẩn `calibration.json` ngay khi có IRB.
- **Dẫn chứng**: [limitations-matrix.md](limitations-matrix.md), [recording-protocol.md](../data/recording-protocol.md), `apps/api/src/voice-samples.ts`.

---

## Câu 13 (Cách ly dữ liệu trẻ em & Tuân thủ Luật `91/2025/QH15`, `134/2025/QH15`): Dịch vụ hỗ trợ tra cứu và biên tập học liệu cho người lớn (`:8002`) đảm bảo không rò rỉ dữ liệu trẻ em và vận hành ngoại tuyến bằng cách nào?

**Trả lời kỹ thuật**:
1. **Tường lửa chặn dữ liệu trẻ em đa tầng (`ChildDataFirewall`)**:
   - Mọi trường liên quan tới trẻ em (âm thanh, lời chép, `childId`, `nickname`, `email`, `assentGrantedAt`, `dataEpoch`) đều bị từ chối cứng ở cả tầng Backend (`apps/api/src/ai-gateway.ts`) lẫn dịch vụ `:8002` với mã lỗi `422` trước khi thực hiện bất kỳ bước xử lý nào (`childZeroCloudTransfer = true`).
   - Hệ thống mặc định vận hành hoàn toàn cục bộ (`AI_FEATURES_ENABLED=false` trong cấu hình chuẩn cục bộ), không phụ thuộc kết nối đám mây bên ngoài.
2. **Bộ phân loại chỉ mục học liệu cục bộ 6 đầu (`vi_10k_brain_v1.npz`)**:
   - Tệp trọng số lượng tử hóa `STE-FP16` dung lượng `7,16 MiB` (`10.493` mẫu chỉ mục, `zeroSplitTextLeakage = true`) phân loại truy vấn theo 6 đầu (ý định, thanh điệu, cặp âm vị, bậc học, chủ đề, đơn vị nội dung) với độ trễ trung bình `0,64 ms/truy vấn`, đồng thời mọi gợi ý văn bản dành cho người lớn đều đi qua bộ quét chặn ký hiệu `%` và từ ngữ chẩn đoán y khoa đúng quy định của Luật `134/2025/QH15`.
- **Dẫn chứng**: `apps/api/src/ai-gateway.ts`, `services/ai/app.py`, `scripts/vn-law-audit.ts`.

---

## Câu 14 (Nhánh chép lời dự phòng `PhoWhisper`): Tại sao mô hình `PhoWhisper` gốc hay gặp lỗi lặp chữ vô tận trên các từ đơn ngắn, và 14 cấu hình tinh chỉnh đã xử lý hiện tượng này ra sao?

**Trả lời kỹ thuật**:
1. **Nguyên nhân kỹ thuật**:
   - `PhoWhisper` gốc được huấn luyện chủ yếu trên câu đọc dài; khi nhận âm thanh từ đơn 1–2 âm tiết ngắn (`0,5–1,2s`) sau cắt khoảng lặng, bộ giải mã tự hồi quy dễ đánh mất dấu thời gian kết thúc `<|t_end|>` và rơi vào vòng lặp sinh chữ lặp, kết hợp với suy hao dải tần cao khi nén `WebM/Opus`.
2. **Giải pháp bảo toàn dấu thời gian & Nội suy trọng số `WiSE-FT`**:
   - Bộ gom mẫu `TimestampPreservingWhisperCollator` giữ nghiêm ngặt cặp thẻ `<|0.00|> ... <|t_end|><|endoftext|>` (giảm hơn `5,6×` tỷ lệ lỗi ký tự trên tập giữ lại), kết hợp tăng cường nén `libopus`, cắt khoảng lặng `Silero VAD` một lượt bất đối xứng (`[-360 ms, +260 ms]`) và nội suy trọng số `WiSE-FT` trên ngữ liệu người lớn bản quyền mở (`0%` dữ liệu trẻ em).
   - Toàn bộ **14 cấu hình** đều được ghim mã băm `SHA-256` trong `services/speech/engine.py`, trong đó `phowhisper-base-vi-5stage-v4` ($\alpha^*=0,35$) và `phowhisper-small-vi-5stage-v3` ($\alpha^*=0,50$, đạt `83,62%` khớp chính xác trên tập sạch và `65,61%` trên 5 Bậc) đóng vai trò nhánh dự phòng giải mã câu mở.
- **Dẫn chứng**: `services/speech/engine.py`, [benchmark-report.md](../ai/benchmark-report.md).

---

## Câu 15 (Thiết kế sư phạm `/hoc` & `/phu-huynh`): Lộ trình `/hoc` kết hợp 5 hộp Leitner, chuỗi ngày nhân văn và chế độ *Tăng cường Tiếng Việt vùng đa ngữ* hỗ trợ duy trì thói quen luyện nói tại gia đình như thế nào?

**Trả lời kỹ thuật**:
1. **Nhịp học ngắn 5–10 phút không áp lực trên `/hoc`**:
   - Mỗi ngày trẻ thực hiện 3 nhiệm vụ nhỏ, soi khẩu hình qua gương camera cục bộ trên RAM, quan sát 10 mặt cắt thanh đạo, nghe lại đối chiếu chậm `0,8× (Mẫu → Con)` và ôn lại các từ chưa tròn ở cuối buổi.
   - Giỏ thẻ nhớ lâu **Leitner 5 hộp (`1 / 2 / 4 / 7 / 14` ngày)** tự động lặp lại ngắt quãng các cặp âm trẻ hay nhầm; cơ chế **chuỗi ngày nhân văn (`Humane Streak`)** có sẵn khiên bảo lưu tuần để trẻ nghỉ ốm không bị mất chuỗi ngày.
2. **Thích nghi đa phương ngữ & Phiếu tóm tắt tuần A4 không PII**:
   - Với hồ sơ chọn chế độ *Tăng cường Tiếng Việt vùng đa ngữ*, lộ trình tự động ưu tiên **6 thanh điệu và các phụ âm cuối khép (`-p/-t/-c/-m/-n/-ng`)**, mở bước rèn tai nghe – chọn ở tốc độ `0,8×` và cung cấp hướng dẫn đồng hành không lưu thông tin nhạy cảm cho phụ huynh.
   - Trên `/phu-huynh`, cha mẹ nghe mẫu `16 kHz` trong thẻ *Gợi ý 5 phút tối nay cùng con* và có thể in **Phiếu tóm tắt tuần khổ A4 gấp đôi** (`0` biệt danh trẻ, `0` ký hiệu `%`, `0` nhãn nhạy cảm) để trao đổi với giáo viên.
- **Dẫn chứng**: `apps/web/app/hoc/`, `apps/web/app/phu-huynh/`, `packages/contracts/src/phonological-hints.ts`.

---

## Câu 16 (Bảo mật phiên qua `F5`, Phân quyền 7 vai trò & Vận hành): Hệ thống làm thế nào để giữ nguyên phiên đăng nhập khi nhấn `F5` mà vẫn tuân thủ quy tắc `0` khóa lưu trong `localStorage`/`sessionStorage`, đồng thời phân quyền 7 vai trò ra sao?

**Trả lời kỹ thuật**:
1. **Khôi phục phiên qua cookie `HttpOnly` `speakup_rt` (`0` khóa Web Storage)**:
   - Không lưu JWT hay thông tin hồ sơ trẻ vào `localStorage` hoặc `sessionStorage` để loại bỏ nguy cơ đánh cắp khóa qua mã độc chèn trang (XSS).
   - Khi đăng nhập thành công, máy chủ `:4000` giữ `accessToken` (mặc định `2h`) trong bộ nhớ RAM của thẻ trình duyệt và gắn cookie `Set-Cookie: speakup_rt=...; HttpOnly; SameSite=Lax; Path=/v1/auth`. Khi người dùng nhấn `F5`, `session-store.ts` gọi `POST /v1/auth/refresh` kèm `credentials: 'include'`: nếu có cookie hợp lệ, máy chủ xoay vòng phiên làm mới và cấp lại `accessToken` trong RAM; nếu là khách chưa đăng nhập, máy chủ trả `204 No Content` êm ái (`0` lỗi console); khi bấm Đăng xuất, cookie được thu hồi và xóa sạch (`Max-Age=0`).
2. **Bảy mã vai trò RBAC trên 3 không gian làm việc & Dựng máy một lệnh**:
   - Tầng bảo mật `apps/api/src/security.ts` kiểm soát chặt **7 vai trò hợp đồng** (`PARENT`, `GUARDIAN`, `SPECIALIST`, `TEACHER`, `CONTENT_EDITOR`, `CONTENT_ADMIN`, `ADMIN`) ánh xạ vào 3 không gian người lớn (`/workspace/guardian`, `/workspace/specialist`, `/workspace/admin`). Toàn bộ cụm dịch vụ cục bộ được dựng chỉ bằng một lệnh `npx tsx scripts/local-stack.ts` (khởi tạo sẵn 3 tài khoản mẫu `@speakup.local` với mật khẩu ngẫu nhiên theo máy) và vận hành sản xuất HTTPS tại `https://speakup.160-250-133-168.sslip.io`.
- **Dẫn chứng**: `apps/api/src/security.ts`, `apps/api/src/otp-auth-service.ts`, `apps/web/app/_ui/session-store.ts`, `scripts/local-stack.ts`.

---

## Câu 17 (So sánh mô hình âm học): Vì sao mô hình Whisper thông thường hay tự "sửa lỗi nói ngọng" (`"lón lá" → "nón lá"`, rơi âm cuối `-t/-c/-ng`), và `wav2vec2-vi-north-pron-v2` đã vượt `PhoWhisper` `+19,05` điểm phần trăm `F1` nhờ cơ chế nào?

**Trả lời kỹ thuật**:
1. **Thiên kiến tiên nghiệm ngôn ngữ của bộ giải mã Seq2Seq (`PhoWhisper`)**:
   - `PhoWhisper` giải mã tự hồi quy trên đơn vị subword BPE có tích hợp mô hình ngôn ngữ ở Decoder: khi người học phát âm lệch tạo thành tổ hợp âm hiếm gặp (`"lón lá"`, `"bắ"` thiếu âm cuối `-c`), xác suất ngôn ngữ tự động kéo kết quả chép lời về từ đúng quen thuộc, dẫn tới khen nhầm.
2. **Cơ chế chấm âm vị – thanh điệu trực tiếp của `wav2vec2-vi-north-pron-v2`**:
   - Mô hình tinh chỉnh từ `wav2vec2-base-vietnamese-250h` với **đầu CTC `48` âm vị Bắc Bộ** (tách riêng 10 âm cuối không bật hơi) và **đầu `NorthernToneHead` 6 thanh** hợp nhất biểu diễn hai nửa âm tiết `512-D` cùng quỹ đạo `1D-Viterbi F0` và chuẩn hóa `Child-VTLN`.
   - Bộ chấm tính trực tiếp tỷ số hợp lý đối thủ **`Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`** (kết hợp tỷ số năng lượng dải tần cao `4,3–7,8 kHz` cho `s/x`, bắc cầu điểm khép thanh hầu `[ʔ]` cho thanh `ngã` và đặc trưng `LPC-8` cho âm cuối). Nhờ đó trên `126` ca `test_eval.jsonl` đóng băng mù, mô hình đạt **`F1 = 89,86%`** (so với `70,81%` của `PhoWhisper`), **`Accuracy = 88,89%`** (so với `62,70%`), thắng kiểm định cặp **McNemar `35 : 2`** và giữ tỷ lệ khen nhầm chỉ **`1,59%`** (`1/63` ca).
- **Dẫn chứng**: [eval-final.md](../ai/eval-final.md), [registry.json](../../models/registry.json), `services/speech/pron/scorer.py`.

---

## Câu 18 (Xử lý tín hiệu thu âm trình duyệt): Vì sao phụ âm xát tần số cao (`s/x`, `tr/ch`) và âm cuối suy giảm mạnh khi thu qua `MediaRecorder Opus 32 kbps`, và bộ trích mẫu `16 kHz PCM FIR` khắc phục điều đó như thế nào?

**Trả lời kỹ thuật**:
1. **Suy hao phổ tần số cao do bộ nén âm thanh mặc định của trình duyệt**:
   - Thực nghiệm tách biến trên `N = 630` mẫu cho thấy bộ mã hóa mặc định `MediaRecorder WebM/Opus 32 kbps` làm suy giảm trung bình **`-6,780 dB`** năng lượng ở dải tần cao `4,0–7,6 kHz` — đúng vùng mang năng lượng ma sát đặc trưng của phụ âm xát (`s/x`, `tr/ch`) và xung đóng của phụ âm cuối (`-p/-t/-c`).
2. **Thu trực tiếp `16 kHz PCM WAV` qua bộ lọc chống răng cưa `17-tap Hann-Windowed Sinc FIR`**:
   - Tầng thu âm WebAudio trích trực tiếp luồng mẫu PCM từ nút âm thanh, lọc thông thấp chống gập phổ bằng bộ lọc đối xứng `17-tap Sinc` cửa sổ Hann (`fc = 7.600 Hz`) trước khi hạ mẫu xuống `16.000 Hz` và đóng gói `RIFF PCM WAV` không nén (`attachWebAudioLosslessWavTap`).
   - Giải pháp này bảo toàn thêm **`+5,671 dB`** năng lượng dải cao `4,0–7,6 kHz`, đồng thời giúp dịch vụ Python `:8001` đi thẳng vào đường giải mã nhanh `Zero-PyAV` chỉ tốn **`0,341 ms`** thay vì phải giải mã container nén phức tạp.
   - Trên trình duyệt Safari của iPhone và WKWebView, mô-đun `ios-safe-audio.ts` gọi đồng bộ `navigator.mediaDevices.getUserMedia` ngay ở dòng đầu tiên của sự kiện chạm (`0` lời gọi `fetch` mạng chạy trước `getUserMedia`) cho mọi vai trò, mở khóa `AudioContext` ở tần số gốc phần cứng (`44,1/48 kHz`), tự phục hồi trạng thái `'interrupted'`, nhận diện trình duyệt nhúng (`Zalo`, `Messenger`, `Facebook`) và hỗ trợ giải mã đa container (`fMP4 AAC`, `ADTS AAC`, `CoreAudio CAF`, `WAV`) xuyên suốt 11 bề mặt thu âm.
- **Dẫn chứng**: `apps/web/app/_ui/ios-safe-audio.ts`, `apps/web/app/components/speech-games/voice-turn-recorder.ts`, `services/speech/audio.py`, [eval-final.md](../ai/eval-final.md).

---

## Câu 19 (Ranh giới dữ liệu trẻ em & Thực nghiệm độ bền mô phỏng): Vì sao đồ án chưa tự thu âm trẻ em 4–8 tuổi để huấn luyện mô hình ngay, đã đánh giá độ bền trước giọng cao/formant cao như thế nào, và kế hoạch tiếp cận ngữ liệu trẻ thật ra sao?

**Trả lời kỹ thuật**:
1. **Ràng buộc pháp lý và đạo đức nghiên cứu (`childConsentFieldDataUsed = false`)**:
   - Giọng nói trẻ em là dữ liệu cá nhân nhạy cảm thuộc diện bảo vệ đặc biệt theo **Điều 24 Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`**, **Nghị định `356/2025/NĐ-CP`** và **Điều 21, Điều 54 Luật Trẻ em `102/2016/QH13`**. Trong khuôn khổ thời gian đồ án đại học chưa có hội đồng thẩm định đạo đức (IRB) và văn bản chấp thuận thu mẫu thực địa tại trường mầm non, việc tự ý thu âm trẻ nhỏ để huấn luyện mô hình là vi phạm chuẩn mực đạo đức; do đó đồ án giữ trung thực cờ `childConsentFieldDataUsed = false` và trạng thái `G5-01 / G5-03 = NOT_VERIFIED`.
2. **Thực nghiệm đánh giá độ bền mô phỏng biến đổi cao độ và formant trên `val_eval.jsonl` (`N = 94`, `0` chạm tập `test`)**:
   - Để kiểm tra khách quan hành vi của bộ chấm `wav2vec2-vi-north-pron-v2` trước đặc trưng thanh đạo ngắn và tần số cơ bản $F_0$ cao của trẻ nhỏ (dựa trên cơ sở VTLN của Lee & Rose, 1998 và tăng cường $F_0$/formant của Yeung et al., ICASSP 2021; Johnson et al., ICASSP 2022), đồ án xây dựng kịch bản thực nghiệm tái lập `100%` (`scripts/experiments/eval_child_robustness_val.py`) chạy **độc quyền trên tập xác thực `.local/data/manifests/val_eval.jsonl` (`N = 94`, tuyệt đối không chạm `test.jsonl` / `test_eval.jsonl`)**.
   - Thực nghiệm đo lường đầy đủ `F1`, `Accuracy`, `falsePraiseRate`, `Tone Acc` và phân rã 5 nhóm lỗi Bắc Bộ (`l/n`, `s/x`, `tr/ch`, `thanh điệu / hỏi-ngã`, `âm cuối`) qua các mức nâng cao độ **`+2`, `+4`, `+6` nửa cung**, dịch bao hình formant **`×1,10`, `×1,20`** và co giãn đồng thời trục tần số – tốc độ phổ **`×1,10`, `×1,20`**: nhờ nâng trần theo dõi `MAX_F0_HZ = 620 Hz` và bổ sung chuẩn hóa bao hình formant cepstral 2 chiều (`normalize_child_acoustic_2d_16k`), mô hình giữ **`0 / 94` lệch phán quyết** trên `val_eval.jsonl` gốc (`F1 = 86,87%`), giữ cặp trọng tâm **`l/n` ở mức `F1 = 96,30%` với `0,00%` khen nhầm** trên toàn bộ biến thể formant/trục tần số, cải thiện `formant_x1.20` thêm **`+1,49` điểm phần trăm** và `freq_axis_x1.20` thêm **`+1,94` điểm phần trăm** (`+2,00 pp` lên `86,21%` trên `adult_clean` `N = 54`), đồng thời khống chế tỷ lệ khen nhầm luôn **`<= 12,77% < 15%`**. Toàn bộ báo cáo đóng dấu minh bạch là **DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN** (không gọi là giọng trẻ thật). Khi tín hiệu vượt ngưỡng tin cậy âm học, hệ thống chủ động đưa lượt thu vào vùng an toàn `UNCLEAR` để phụ huynh nghe lại ở tốc độ `0,8×` thay vì chấm sai hoặc khen nhầm.
3. **Hạ tầng sẵn sàng và văn bản xin cấp quyền ngữ liệu nghiên cứu**:
   - Hệ thống đã hoàn thiện sẵn phân hệ thu mẫu ẩn danh `/quan-tri/thu-mau` (kiểm định tức thời `SNR`, tỷ lệ cắt đỉnh, chia gói bất giao người đọc `60/20/20`) cùng bộ dự thảo công văn học thuật xin tiếp cận phi thương mại tập ngữ liệu giọng trẻ 5–7 tuổi của kỳ thi **VLSP 2023 Vietnamese Mispronunciation Detection** (do Trường CNTT&TT – ĐH Bách khoa Hà Nội `SoICT–HUST` và Hội Tâm lý – Giáo dục học Việt Nam xây dựng) và đề cương xin phép trường mầm non tại `docs/research/data-request-letters.md`.
- **Dẫn chứng**: [limitations-matrix.md](limitations-matrix.md), [recording-protocol.md](../data/recording-protocol.md), [data-request-letters.md](../research/data-request-letters.md), [standard-speech-corpora.md](../research/standard-speech-corpora.md), [child-robustness-v31.md](../ai/experiments/child-robustness-v31.md), [external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md), `scripts/experiments/eval_child_robustness_val.py`.

---

## Câu 20 (Âm ngữ học phương ngữ Bắc Bộ): Hiện tượng nói lẫn `l/n` ở đồng bằng Bắc Bộ khác gì rối loạn âm lời nói bệnh lý theo khung `PCC-S` / `PCC-D`, và hệ thống phản ánh điều đó vào lời dẫn phụ huynh như thế nào?

**Trả lời kỹ thuật**:
1. **Phân biệt biến thể phương ngữ cộng đồng với rối loạn âm lời nói bệnh lý (`PCC-S` vs `PCC-D`)**:
   - Các nghiên cứu chuẩn hóa phát triển âm lời nói trẻ em miền Bắc Việt Nam của **Ben Phạm & Sharynne McLeod** (*IJSLP 2016*; *JSLHR 2019* trên `N = 195` trẻ Bắc Bộ) và **McLeod et al.** (*JSLHR 2023*) chỉ ra rằng tại nhiều cộng đồng vùng đồng bằng sông Hồng, hiện tượng hoán đổi hoặc đồng nhất cặp phụ âm đầu `/l/` – `/n/` xuất hiện ngay trong môi trường giao tiếp gia đình của người lớn.
   - Vì vậy, âm ngữ học hiện đại sử dụng cặp chỉ số kép: **`PCC-S` (Percentage of Consonants Correct – Standard)** đối chiếu với chuẩn phát âm – chính tả học đường, và **`PCC-D` (Percentage of Consonants Correct – Dialect)** chấp nhận các biến thể phương ngữ tự nhiên của cộng đồng để **không chẩn đoán nhầm biến thể phương ngữ là rối loạn âm lời nói bệnh lý (Speech Sound Disorder)**.
2. **Thiết kế sư phạm rèn chuẩn chính tả học đường, tôn trọng phương ngữ trên `/hoc` và `/phu-huynh`**:
   - SpeakUp Kids định vị bài tập cặp `l/n` là công cụ hỗ trợ trẻ **làm quen chuẩn phát âm – phân biệt chính tả trường học** khi chuẩn bị vào lớp 1 (tương ứng mục tiêu `PCC-S` trong giờ tập đọc – chính tả), hoàn toàn không dùng thuật ngữ bệnh lý hay gán nhãn *"rối loạn"* trên thẻ theo dõi tuần `L/N`, thẻ *Gợi ý 5 phút tối nay cùng con* và chân trang **Phiếu theo dõi tuần A4**.
   - Lời dẫn trên `/phu-huynh` hướng dẫn phụ huynh đồng hành nhẹ nhàng qua cảm nhận vị trí đầu lưỡi (`hai bên lưỡi`, `cánh mũi`, nghe đối chiếu chậm `0,8×`) và chỉ khuyến nghị tham vấn chuyên viên âm ngữ khi trẻ gặp khó khăn kéo dài trên nhiều nhóm âm làm ảnh hưởng khả năng giao tiếp hằng ngày.
- **Dẫn chứng**: `apps/web/app/phu-huynh/guardian-tonight-plan.ts`, `apps/web/app/_ui/guardian-dashboard.tsx`, `apps/web/app/phu-huynh/guardian-overview-helpers.ts`, [related-work.md](../research/related-work.md).

---

## Câu 21 (Đối sánh sản phẩm & Đóng góp thực tiễn): SpeakUp Kids khác biệt cụ thể ở những điểm nào so với Speech Blubs, Duolingo ABC, Khan Academy Kids và bộ công cụ VietSLP?

**Trả lời kỹ thuật**:
1. **So với các ứng dụng luyện nói và học vần quốc tế (`Speech Blubs`, `Duolingo ABC`, `Khan Academy Kids`)**:
   - **Ngôn ngữ và tầng chấm âm học**: Cả `Speech Blubs`, `Duolingo ABC` và `Khan Academy Kids` đều tập trung vào tiếng Anh (hoặc một số ngôn ngữ châu Âu), **chưa hỗ trợ tiếng Việt**, không có bộ phân tích 6 thanh điệu quỹ đạo $F_0$ hay 10 âm cuối không bật hơi tiếng Việt; hoạt động trong `Duolingo ABC` và `Khan Academy Kids` chủ yếu là chạm màn hình, còn `Speech Blubs` xử lý trên đám mây thuê bao thương mại.
   - **Đóng góp của SpeakUp Kids**: Vận hành mô hình chấm âm vị – 6 thanh Bắc Bộ `wav2vec2-vi-north-pron-v2` (`int8` ONNX) ngay trên CPU nội bộ (`P50 = 29,87 ms`, `0` truyền âm thanh trẻ lên đám mây bên thứ ba), điều khiển trực tiếp 5 trò chơi tương tác giọng nói 60 FPS và kết nối Giáo trình 5 Bậc (`2.606` bài) với thuật toán ôn tập ngắt quãng 5 hộp Leitner.
2. **So với bộ công cụ đánh giá âm ngữ lâm sàng tiếng Việt (`VietSLP` / `Vietnamese Speech Assessment – VSA` của TS. Giang T. Pham & TS. Ben Phạm)**:
   - `VietSLP / VSA` là bộ công cụ và bảng từ chuẩn hóa phục vụ **nhà chuyên môn / chuyên viên âm ngữ** thực hiện lượng giá lâm sàng thủ công, không phải nền tảng phần mềm tương tác tự luyện hằng ngày tại gia đình và không tích hợp động cơ chấm phát âm thời gian thực.
   - **SpeakUp Kids đóng vai trò bổ khuyết phi lâm sàng**: Kế thừa trực tiếp nền tảng lý thuyết âm vị Bắc Bộ (`PCC-S`/`PCC-D`) từ các công trình học thuật của nhóm tác giả VietSLP để chuyển hóa thành lộ trình luyện tập vui vẻ 5–10 phút mỗi tối tại nhà cho trẻ và phụ huynh (`0` ký hiệu `%`, gương khẩu hình RAM, phiếu tuần A4), đồng thời cung cấp không gian `/workspace/specialist` để chuyên viên xem lịch sử 14 ngày và ghi nhận xét hiệu đính `ReviewRevision` khi gia đình chủ động chia sẻ.
- **Dẫn chứng**: [related-work.md](../research/related-work.md), [CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md](../thesis-report/CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md), `services/speech/pron/scorer.py`.
