# Bộ 18 Câu hỏi Phản biện Chuyên sâu và Đáp án Kỹ thuật (`G6-02` · Cập nhật V40)

Tài liệu này chuẩn bị câu trả lời súc tích, chính xác về mặt kỹ thuật kèm dẫn chứng mã nguồn và bằng chứng kiểm thử cho **18 câu hỏi phản biện hóc búa nhất** dự kiến từ Hội đồng Chấm Đồ án Tốt nghiệp (xem thêm bộ câu hỏi theo mạch 6 chương tại [Chương 6 Thuyết minh](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)).

---

## Câu 1 (Đạo đức & Định vị AI): Tại sao hệ thống không hiển thị "Phần trăm phát âm chuẩn (ví dụ: 85%)" và tại sao trường `recognitionConfidence` lại trả về `null`?

**Trả lời kỹ thuật**:
1. **Sự khác biệt bản chất giữa ASR Confidence và Độ chuẩn phát âm**:
   - Xác suất trung bình của token (log-probability) từ mô hình nhận dạng tiếng nói đa dụng (`faster-whisper`) phản ánh mức độ khớp ngữ âm/ngôn ngữ với tập dữ liệu huấn luyện (vốn chủ yếu là giọng người lớn), **hoàn toàn không phải là đại lượng đo độ chính xác cấu âm hay mức độ phát triển ngôn ngữ của trẻ em**.
   - Khi chưa có tập dữ liệu giọng trẻ em tiếng Việt được chuyên gia âm ngữ trị liệu gán nhãn và hiệu chuẩn (calibration), việc hiển thị một con số như *"85% phát âm đúng"* là sai lệch khoa học và dễ gây hoang mang hoặc hiểu lầm lâm sàng cho phụ huynh.
2. **Cách triển khai trong hệ thống**:
   - Trong gói hợp đồng `@speakup/contracts` (`packages/contracts/src/index.ts`), schema `SpeechResponse` định nghĩa rõ `recognitionConfidence: z.number().min(0).max(1).nullable()` và `Evaluation` gắn cờ cố định `calibrated: z.literal(false)`.
   - Khi engine chưa được hiệu chuẩn xác suất cho giọng trẻ, hệ thống trung thực giữ `recognitionConfidence: null` và chỉ trả về phản hồi hành động thận trọng (`TARGET_MATCHED`, `NEEDS_REVIEW`, `RECORD_AGAIN`).
- **Dẫn chứng**: [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md) (Mục 1, 7), [Hợp đồng tích hợp](../contracts/integration.md), [speech-http.json](../evidence/speech-http.json).

---

## Câu 2 (Xử lý Tiếng Việt): Tại sao quy tắc `transcript-exact-v1` bắt buộc giữ nguyên dấu tiếng Việt (Unicode NFC) mà không bỏ dấu hoặc dùng khoảng cách Levenshtein để dễ khớp hơn?

**Trả lời kỹ thuật**:
1. **Đặc thù thanh điệu và nguyên âm tiếng Việt**:
   - Tiếng Việt là ngôn ngữ thanh điệu; dấu thanh và dấu phụ nguyên âm quyết định hoàn toàn nghĩa của từ và mục tiêu luyện phát âm (ví dụ: `"con mèo"` khác hẳn `"con meo"`, `"cá"` khác `"ca"`).
   - Nếu hệ thống tự động bỏ dấu tiếng Việt (strip diacritics) hoặc dùng ngưỡng tương đồng chuỗi (fuzzy matching) chưa hiệu chuẩn để chấm `TARGET_MATCHED`, hệ thống sẽ mắc lỗi **False Accept (Chấp nhận sai)** — báo là khớp mục tiêu trong khi âm tiết hoặc thanh điệu thực tế bị lệch.
2. **Cách triển khai bảo thủ (`Conservative Evaluation`)**:
   - Hàm `evaluateTranscript()` trong `packages/contracts/src/index.ts` chuẩn hóa chuỗi theo `text.normalize('NFC').toLocaleLowerCase('vi-VN')`, loại bỏ dấu câu/ký hiệu và khoảng trắng thừa, nhưng **giữ nguyên 100% dấu tiếng Việt**.
   - Nếu chuỗi sau chuẩn hóa khớp chính xác với một trong các `acceptedAnswers` đã duyệt -> `TARGET_MATCHED` (`eligible: true`).
   - Nếu không khớp chính xác (ví dụ nhận dạng ra `"con meo"`) -> hệ thống **không kết luận trẻ nói sai** (`NOT_MATCHED`), mà chuyển sang trạng thái `NEEDS_REVIEW` (`eligible: false`) để người lớn/chuyên viên nghe lại và quyết định.
- **Dẫn chứng**: `packages/contracts/src/index.ts` (hàm `evaluateTranscript`), `packages/contracts/test/evaluation.test.ts`, [Hợp đồng tích hợp](../contracts/integration.md).

---

## Câu 3 (Kiến trúc & Quyền sở hữu): Tại sao dịch vụ Speech Python không được nhận `targetText` làm prompt gợi ý cho Whisper và không được ghi trực tiếp vào PostgreSQL?

**Trả lời kỹ thuật**:
1. **Chống hiện tượng "ảo giác theo mồi" (Prompt-Induced Hallucination)**:
   - Nếu truyền `targetText` (ví dụ `"con mèo"`) vào tham số `initial_prompt` của Whisper, mô hình ngôn ngữ bên trong decoder sẽ bị thiên kiến mạnh về từ mục tiêu đó. Ngay cả khi người nói phát âm sai hoặc âm thanh nhiễu, Whisper vẫn có xu hướng sinh ra đúng từ trong prompt, làm mất giá trị kiểm tra khách quan. Do đó, schema `SpeechResponse.provenance` cưỡng chế bất biến `promptUsed: z.literal(false)`.
2. **Đảm bảo một nguồn sự thật duy nhất (Single Source of Truth & Security Boundary)**:
   - Dịch vụ Python chỉ là bộ xử lý tín hiệu thuần túy (`stateless signal processor`): nhận tệp âm thanh qua mạng loopback nội bộ (`127.0.0.1:8001`), kiểm tra định dạng/chất lượng (`durationSeconds`, `rms`, `clippingRatio`, `speechDetected`), chạy ASR và trả kết quả về Node Worker.
   - Toàn bộ quyền kiểm tra `consentActive`, khóa dòng `ChildProfile FOR UPDATE`, đối chiếu `dataEpoch` và chạy `evaluateTranscript()` thuộc độc quyền của Backend Node.js (`apps/api/src/platform.ts`). Cách tách này ngăn chặn hoàn toàn nguy cơ dịch vụ Python ghi đè dữ liệu trái phép sau khi phụ huynh đã thu hồi đồng ý.
- **Dẫn chứng**: [Thiết kế hệ thống](../architecture/system-design.md), `services/speech/app.py`, `apps/api/src/worker.ts`.

---

## Câu 4 (Đồng thời & Quyền riêng tư): Điều gì xảy ra nếu Phụ huynh bấm "Thu hồi đồng ý (Revoke Consent)" đúng vào mili-giây mà Worker vừa chạy xong mô hình ASR và chuẩn bị ghi kết quả vào DB?

**Trả lời kỹ thuật**:
Hệ thống giải quyết bài toán đua đồng thời (Race Condition) này bằng **Khóa dòng bi quan (`SELECT ... FOR UPDATE`) kết hợp Hàng rào Kỷ nguyên dữ liệu (`dataEpoch`) và `leaseToken`**:
1. Khi Worker bắt đầu nhận job (`claim()`), nó mở giao dịch, khóa dòng `ChildProfile FOR UPDATE`, kiểm tra `child.dataEpoch === payload.dataEpoch` và cấp một `leaseToken` ngẫu nhiên có thời hạn 90 giây.
2. Trong lúc Worker đang gọi sang Python (mất vài giây ngoài giao dịch DB), Phụ huynh gọi `PUT /v1/children/:id/consent` (`granted: false`). Giao dịch thu hồi khóa dòng `ChildProfile FOR UPDATE`, **tăng `dataEpoch` lên `dataEpoch + 1`**, đặt `consentActive = false`, xóa toàn bộ `speech`/`evaluation`/`ReviewRevision`/`PracticePlanRevision`, cắt `leaseToken = null`, chuyển các attempt đang chạy sang `CANCELLED` và tạo `CleanupTask` xóa object S3.
3. Khi Worker nhận kết quả từ Python và gọi `finalize(attemptId, leaseToken, result)`, hàm `finalize()` bắt buộc phải xin lại khóa `SELECT id FROM "ChildProfile" WHERE id = $1::uuid FOR UPDATE`.
4. Sau khi lấy được khóa, hàm `canFinalizeResult()` kiểm tra thấy `child.consentActive === false`, `child.dataEpoch !== attempt.dataEpoch` và `attempt.leaseToken !== leaseToken`. Giao dịch lập tức trả về `false` và **vứt bỏ hoàn toàn transcript vừa nhận**, không bao giờ ghi xuống đĩa.
- **Dẫn chứng**: `apps/api/src/platform.ts` (các phương thức `lockChild`, `consent`, `claim`, `finalize`), `apps/api/src/lifecycle.ts`, bằng chứng thực nghiệm [privacy-races.json](../evidence/privacy-races.json).

---

## Câu 5 (Sao lưu & Khôi phục): Làm sao đảm bảo một hồ sơ trẻ đã bị xóa hoặc thu hồi đồng ý không bị "hồi sinh" khi quản trị viên khôi phục (`pg_restore`) từ bản sao lưu hôm trước? Và tại sao S3 `HEAD 404` không được gọi là xóa vật lý cấp pháp y (forensic erasure)?

**Trả lời kỹ thuật**:
1. **Cơ chế chống hồi sinh sau khôi phục (Post-Restore Reconciliation & Purge với Tombstone Ledger)**:
   - Quy trình khôi phục trong [Chính sách Backup & Retention](../architecture/backup-retention.md) nghiêm cấm mở cổng HTTP hoặc bật Worker ngay sau khi chạy `pg_restore`.
   - Bản khôi phục được nạp vào một cơ sở dữ liệu cô lập, sau đó bắt buộc chạy bước đối chiếu với **Sổ cái Tombstone (Tombstone Ledger)**: mọi `childId` đã có sự kiện thu hồi hoặc xóa ở `dataEpoch` cao hơn bản backup sẽ bị nâng `dataEpoch`, xóa sạch `speech`, `evaluation`, `ReviewRevision`, `PracticePlanRevision`, ghi đè định danh (`nickname = 'deleted'`) và kích hoạt lại `CleanupTask` xóa sạch object S3 trước khi hệ thống được phép nhận request.
2. **Sự trung thực giữa S3 `HEAD 404` và Forensic Disk Erasure**:
   - Khi hệ thống gọi `DeleteObjectCommand` và kiểm tra `HeadObjectCommand` trả về `404` (kèm lượt kiểm tra lại `recheck` sau 60 giây), điều đó chứng minh chắc chắn rằng **object đã biến mất ở tầng giao diện lập trình (API-level absence)** và không ai đọc được nữa.
   - Tuy nhiên, ở tầng vật lý của hệ điều hành và ổ cứng SSD (do cơ chế wear-leveling của bộ điều khiển Flash và các khối chưa bị ghi đè trong filesystem/WAL), các byte cũ vẫn có thể tồn tại trên chip nhớ cho đến khi bị ghi đè. Đồ án phân biệt rõ hai khái niệm này để không tuyên bố quá sự thật kỹ thuật.
- **Dẫn chứng**: [Chính sách Backup & Retention](../architecture/backup-retention.md), [Thiết kế hệ thống](../architecture/system-design.md).

---

## Câu 6 (Độ tin cậy Hạ tầng): Chuyện gì xảy ra nếu Redis bị sập ngay sau khi API vừa nhận xong tệp âm thanh, hoặc nếu kho lưu trữ S3 bị ngắt kết nối giữa lúc upload?

**Trả lời kỹ thuật**:
1. **Trường hợp S3 gặp sự cố giữa lúc upload (`PutObjectCommand` lỗi)**:
   - Trước khi gửi byte lên S3, API cấp một `uploadToken` tạm thời (hạn 90 giây) và tạo khóa object riêng biệt theo từng lần tải: `childId/dataEpoch/attemptId/checksum/uploadToken`.
   - Nếu `PutObjectCommand` thất bại, khối `catch` trong `platform.upload()` cập nhật trạng thái attempt sang `UPLOAD_FAILED` (`errorCode: "STORAGE_UNAVAILABLE"`, xóa `uploadToken`) và trả về mã HTTP `503`.
   - Khi mạng/S3 phục hồi, client gửi lại đúng tệp âm thanh vào cùng `attemptId`: hệ thống cấp `uploadToken` mới, đẩy lại lên S3 và nếu có object mồ côi từ lần trước thì tự động đưa vào `CleanupTask` mà không làm mất lượt luyện của trẻ.
2. **Trường hợp Redis bị sập ngay sau khi DB đã lưu trạng thái `QUEUED` (Outbox / Reconcile Pattern)**:
   - Trong `platform.upload()`, việc xác nhận upload chỉ cập nhật trạng thái trong PostgreSQL sang `status = 'QUEUED'` (PostgreSQL là nguồn sự thật duy nhất).
   - Bộ điều phối nền `platform.dispatch()` (chạy định kỳ mỗi 2 giây) quét tối đa 20 bản ghi có `status = 'QUEUED'` và đẩy vào Redis BullMQ với mã công việc tất định `jobId = "${attempt.id}-${attempt.dataEpoch}"`.
   - Nếu Redis tạm thời ngừng hoạt động, các lượt luyện vẫn nằm an toàn ở trạng thái `QUEUED` trong PostgreSQL; ngay khi Redis sống lại, nhịp `dispatch()` kế tiếp sẽ tự động đẩy job vào hàng đợi mà không mất bất kỳ lượt luyện nào và không tạo job trùng lặp.
- **Dẫn chứng**: `apps/api/src/platform.ts` (các phương thức `upload` và `dispatch`).

---

## Câu 7 (Hiệu năng & Hàng đợi): Tại sao Node Worker và dịch vụ Speech lại đặt `concurrency = 1`? Nếu có nhiều người dùng cùng lúc thì hệ thống xử lý thế nào?

**Trả lời kỹ thuật**:
1. **Lý do chọn `concurrency = 1` trên môi trường CPU cục bộ**:
   - Suy luận mô hình ASR (`faster-whisper` với CTranslate2 trên CPU) là tác vụ tính toán nặng (CPU-bound) sử dụng đa luồng nội bộ (intra-op threads). Nếu chạy song song nhiều tiến trình inference trên cùng một CPU laptop/server nhỏ, hiện tượng tranh chấp bộ nhớ đệm L3 và chuyển ngữ cảnh (context switching) sẽ làm tăng vọt độ trễ P95 của tất cả các yêu cầu và dễ gây hết bộ nhớ (OOM).
   - Đặt `concurrency = 1` tại BullMQ Worker (`apps/api/src/worker.ts`) giúp tuần tự hóa các lượt inference, giữ độ trễ của từng lượt ổn định và dự đoán được.
2. **Cơ chế chống tràn hàng đợi (Backpressure & Rate Limiting)**:
   - `50 active sessions` không có nghĩa là 50 lượt gửi âm thanh cùng một giây (vì trẻ nghe mẫu, nhìn hình và thao tác mất nhiều giây giữa các lượt).
   - Hệ thống kiểm soát tải bằng khóa tư vấn `SELECT pg_advisory_xact_lock(4901)` ngay khi xác nhận upload: nếu tổng số lượt đang ở trạng thái `QUEUED` + `PROCESSING` chạm ngưỡng trần (`20` lượt đang chờ), API từ chối nhận thêm vào hàng đợi với mã `429 QUEUE_BUSY` để client lùi lại (backoff), bảo vệ worker không bị treo.
   - Nếu một job bị treo quá 90 giây (`leaseUntil < now()`), `dispatch()` tự động thu hồi và đánh dấu `FAILED` (`STALE_LEASE`) để giải phóng hàng đợi.
- **Dẫn chứng**: `apps/api/src/worker.ts` (cấu hình `concurrency: 1`), `apps/api/src/platform.ts` (khóa tư vấn `pg_advisory_xact_lock(4901)` trong `upload` và thu hồi `STALE_LEASE` trong `dispatch`).

---

## Câu 8 (Nghiệp vụ Luyện tập): Làm sao hệ thống phân biệt giữa "trẻ đọc chưa khớp mục tiêu" với "lỗi kỹ thuật hoặc âm thanh quá nhỏ/im lặng" để không trừ oan số lượt luyện của trẻ?

**Trả lời kỹ thuật**:
Hệ thống tách biệt rõ **Quota đánh giá hợp lệ của bài tập (`maxAttempts`, mặc định 3 lượt)** và **Quota bảo vệ kỹ thuật của phiên (`20` lượt/phiên)**:
1. Khi âm thanh bị lỗi kỹ thuật hoặc không đạt cổng chất lượng (`NO_SPEECH`, `TOO_QUIET`, `CLIPPED`, `TOO_SHORT`, `TOO_LONG`, `INVALID_AUDIO`, `MODEL_TIMEOUT`, `SPEECH_UNAVAILABLE`), trạng thái lượt luyện là `REJECTED`, `FAILED` hoặc `TIMED_OUT` với `evaluation = null` (trong đó `eligible` không phải là `true`).
2. Trong `platform.createAttempt()`, công thức đếm lượt đã dùng của trẻ chỉ tính:
   - Các lượt đang xử lý (`PENDING_UPLOAD`, `UPLOAD_FAILED`, `QUEUED`, `PROCESSING`), và
   - Các lượt đã hoàn tất có `evaluation.eligible === true`.
3. Nhờ vậy, khi một lượt bị `REJECTED` (ví dụ trẻ chưa kịp nói hoặc mic bị ồn -> `RECORD_AGAIN`), lượt đó thoát khỏi nhóm đang xử lý và không có `eligible = true`, nên **số lượt luyện còn lại của trẻ được giữ nguyên**, đồng thời lượt đó bị loại khỏi mẫu số đánh giá tiến bộ của trẻ.
- **Dẫn chứng**: `apps/api/src/platform.ts` (phương thức `createAttempt`), bằng chứng [session-lifecycle.json](../evidence/session-lifecycle.json).

---

## Câu 9 (Báo cáo & Gợi ý): Khi Chuyên viên gửi nhiều lần nhận xét (`ReviewRevision`) cho một lượt luyện, làm sao Báo cáo 14 ngày (`/report`) và Gợi ý (`/recommendations`) không bị cộng trùng số lần luyện và xử lý đúng múi giờ?

**Trả lời kỹ thuật**:
1. **Nguyên lý Quan sát có hiệu lực duy nhất (`Effective Observation`)**:
   - Mỗi `PracticeAttempt` có thể có tối đa 1 `automaticEvaluation` và tối đa 100 bản ghi `ReviewRevision` (đánh số thứ tự `1..100`).
   - Khi truy vấn dữ liệu cho cả `/report` và `/recommendations`, Prisma chỉ lấy bản ghi nhận xét có số `revision` cao nhất (`reviews: { orderBy: { revision: 'desc' }, take: 1 }`).
   - Hàm dùng chung `effectiveObservation(attempt)` trong `apps/api/src/progress.ts` hợp nhất kết quả: nếu có `ReviewRevision` mới nhất thì dùng quyết định của chuyên viên (`TARGET_MATCHED`, `NOT_MATCHED`, `NEEDS_REVIEW`), nếu chưa có thì dùng `automaticEvaluation`. Do mỗi `attemptId` chỉ sinh ra đúng **tối đa 1 quan sát có hiệu lực**, việc chuyên viên sửa nhận xét nhiều lần hoàn toàn không làm tăng mẫu số hay cộng trùng tử số.
2. **Xử lý múi giờ IANA chính xác trong PostgreSQL**:
   - Thay vì cộng cứng `+7` giờ bằng JavaScript, hệ thống xác thực tên múi giờ IANA (mặc định `Asia/Ho_Chi_Minh`) qua `Intl.DateTimeFormat` và giao cho PostgreSQL tính ranh giới nửa đêm địa phương bằng biểu thức `AT TIME ZONE`: `date_trunc('day', now() AT TIME ZONE $timeZone)`. Cách này chính xác ngay cả với các múi giờ có đổi giờ mùa hè (DST 23 giờ hoặc 25 giờ/ngày).
- **Dẫn chứng**: [Định nghĩa Metrics](../architecture/metrics.md), `apps/api/src/platform.ts` (các phương thức `report` và `recommendations`), `apps/api/src/progress.ts`, [specialist-review.json](../evidence/specialist-review.json), [recommendations.json](../evidence/recommendations.json).

---

## Câu 10 (Phát triển iOS trên Windows): Làm thế nào đồ án phát triển và cài đặt được ứng dụng iOS lên iPhone thật khi máy tính phát triển chạy Windows, không có máy Mac và ngân sách bằng `$0`?

**Trả lời kỹ thuật**:
Đồ án thiết kế quy trình lai (**Hybrid Zero-Cost iOS Pipeline**) được quy định tại [ADR 0007](../adr/0007-github-private-ios-ci.md) và [Kế hoạch hoàn thiện](../plan/completion-plan.md):
1. **Kiểm tra tĩnh và sinh dự án tại chỗ trên Windows**: Chạy `npm run typecheck:mobile`, `npm run test:mobile` và `npx expo prebuild --platform ios --no-install` ngay trên Windows để kiểm tra toàn bộ cấu hình plugin `withLocalPrivacy.cjs` và `Info.plist` trước khi tốn phút CI.
2. **Chốt chặn bảo mật trước khi đẩy mã (`npm run check:prepush`)**: Script `scripts/prepush-check.mjs` tự động quét toàn bộ Git index, chặn tuyệt đối mọi file âm thanh (`.wav`, `.m4a`, `.webm`, `.mp3`), file nhị phân (`.apk`, `.ipa`), file `.env` và các chuỗi khớp mẫu khóa bí mật.
3. **Biên dịch không ký (`Unsigned Build`) trên GitHub Actions macOS**: Đẩy mã nguồn sạch lên kho GitHub **private** và kích hoạt thủ công (`workflow_dispatch`) workflow `.github/workflows/ios-unsigned.yml` với cờ `CODE_SIGNING_ALLOWED=NO`. Không cần bất kỳ chứng chỉ Apple trả phí hay GitHub Secret nào trên đám mây.
4. **Ký cục bộ bằng Sideloadly**: Tải artifact `.ipa` không ký về máy Windows, dùng công cụ Sideloadly kết hợp Apple ID miễn phí của cá nhân để ký và cài qua cáp USB lên iPhone (đã bật `Developer Mode`).
- **Dẫn chứng**: [ADR 0007](../adr/0007-github-private-ios-ci.md), `scripts/prepush-check.mjs`, `apps/mobile/plugins/withLocalPrivacy.cjs`.

---

## Câu 11 (Bảo mật & Vòng đời Mobile): Điều gì xảy ra trên ứng dụng di động khi người dùng từ chối quyền mic, thoát ứng dụng ra nền giữa lúc đang ghi âm, hoặc đăng xuất ngay khi một request mạng đang bay?

**Trả lời kỹ thuật**:
Ứng dụng di động (`apps/mobile`) áp dụng 4 lớp bảo vệ vòng đời nghiêm ngặt (đối chiếu yêu cầu `R-11`):
1. **Từ chối quyền Microphone (`Mic Permission Deny`)**: Hiển thị thông báo hướng dẫn người lớn cấp quyền trong Cài đặt, **không tạo `PracticeAttempt` rỗng** lên server và không báo lỗi chấm điểm.
2. **Chuyển xuống nền (`AppState` background) hoặc bị ngắt quãng**: Ngay khi `AppState` rời trạng thái `active` trong lúc đang ghi âm, ứng dụng dừng recorder, giải phóng tài nguyên âm thanh và xóa tệp ghi âm dở dang trong bộ nhớ đệm cục bộ; lần mở ứng dụng tiếp theo tự động quét và dọn sạch mọi tệp ghi âm mồ côi (`orphan cleanup`).
3. **Chống phản hồi mạng đến muộn (`Request-Scope Fencing`)**: Mỗi phiên đăng nhập và mỗi hồ sơ đang chọn gắn với một bộ đếm phạm vi (`requestScope`). Khi người dùng bấm **Đăng xuất (Logout)** hoặc đổi hồ sơ/thu hồi đồng ý, trạng thái trong bộ nhớ được xóa ngay lập tức trước khi dọn file; mọi HTTP response của tài khoản cũ trả về muộn sau thời điểm đó đều bị hàm kiểm tra scope chặn đứng, không bao giờ làm "hồi sinh" dữ liệu của phiên trước trên giao diện.
4. **Cấu hình quyền riêng tư cấp hệ điều hành (`withLocalPrivacy.cjs`)**: Tắt hoàn toàn sao lưu tự động của hệ điều hành (`android:allowBackup="false"`), không bật chế độ thu âm nền (`UIBackgroundModes`), và chỉ giữ JWT token trong RAM.
- **Dẫn chứng**: [Sổ tay Android](../android-runbook.md), [android-smoke.json](../evidence/android-smoke.json), `apps/mobile/plugins/withLocalPrivacy.cjs`.

---

## Câu 12 (Phương pháp Kiểm chứng): Tại sao đồ án phải tách thành 4 loại bằng chứng riêng biệt và việc công bố `child-data benchmark` ở trạng thái `NOT_VERIFIED` có làm giảm tính hoàn thiện của đồ án không?

**Trả lời kỹ thuật**:
1. **Tại sao phải tách bạch 4 loại bằng chứng**:
   - Trong nhiều hệ thống có tích hợp AI, một lỗi phương pháp phổ biến là dùng bài kiểm thử giả lập (`mock/fake provider`) hoặc dùng giọng đọc mẫu của người lớn để tuyên bố rằng *"AI nhận dạng giọng trẻ em đạt độ chính xác cao"*.
   - Đồ án SpeakUp Kids tách bạch tuyệt đối:
     - `Fake-provider test`: Chứng minh tính đúng đắn của máy trạng thái, idempotency, hạn mức lỗi kỹ thuật và tương tranh DB.
     - `Real-model smoke`: Chứng minh toàn bộ đường ống kỹ thuật (Web/Mobile -> API -> S3 -> Redis -> Worker -> `faster-whisper` -> PostgreSQL) hoạt động thật với âm thanh thật.
     - `Native-silence / emulator`: Chứng minh bản dựng APK native, quyền hệ điều hành và cơ chế dọn file trên Android.
     - `Child-data benchmark`: Đánh giá chất lượng nhận dạng trên giọng nói trẻ em thật.
2. **Giá trị của việc công bố `NOT_VERIFIED` cho dữ liệu trẻ em**:
   - Việc thu thập và lưu trữ giọng nói trẻ em 4–8 tuổi đòi hỏi quy trình thẩm định đạo đức nghiên cứu, sự đồng ý pháp lý của phụ huynh và sự giám sát của chuyên gia âm ngữ. Việc **không tự ý thu thập trái phép hoặc dùng dữ liệu không rõ bản quyền**, đồng thời xây dựng sẵn toàn bộ khung đánh giá (`WER`/`CER` giữ dấu tiếng Việt, `false accept/reject/abstain`, độ trễ P50/P95) và gắn cờ `calibrated: false` / `NOT_VERIFIED` một cách trung thực chính là chuẩn mực kỹ thuật và đạo đức phần mềm nghiêm túc nhất của một đồ án kỹ sư.
- **Dẫn chứng**: [Truy vết yêu cầu](../quality/traceability.md), [Chiến lược kiểm thử](../quality/test-strategy.md), [Ma trận giới hạn](limitations-matrix.md).

---

## Câu 13 (Trợ lý AI Hybrid & Luật BVDLCN `91/2025/QH15` / Luật AI `134/2025/QH15`): Khi tích hợp Gemini Hybrid cho người lớn, hệ thống đảm bảo không rò rỉ dữ liệu trẻ em và không phụ thuộc đám mây bằng cách nào?

**Trả lời kỹ thuật**:
1. **Hàng rào Zero-PII đa tầng (`ChildDataFirewall` + `contains_potential_pii_or_child_speech`)**:
   - Toàn bộ âm thanh thu âm của trẻ, transcript ASR, `childId`, `nickname`, `email`, `assentGrantedAt`, `dataEpoch` bị chặn cứng ở cả Backend (`apps/api/src/ai-gateway.ts`) lẫn `services/ai/app.py` với mã `422 AI_FORBIDDEN_INPUT_FIELD` trước khi bất kỳ mô hình nào được gọi (`zeroThirdPartyCloudTransfer = true` cho dữ liệu trẻ em).
   - Trước khi gọi tầng Gemini (`services/ai/gemini_provider.py`), văn bản đầu vào của người lớn tiếp tục được quét số điện thoại, email, tên riêng/biệt danh trẻ (`bé tên...`, `tên là...`, lời trích dẫn của trẻ) và từ khóa y khoa/chẩn đoán; nếu phát hiện nghi vấn PII hoặc y khoa, yêu cầu bị giữ hoàn toàn nội bộ.
2. **Thác dự phòng 3 tầng không gián đoạn & Minh bạch nhãn AI**:
   - Tầng 1 (`GeminiHybridGenerator`, truyền khóa duy nhất qua header `x-goog-api-key`, tắt redirect) -> tự động rơi về Tầng 2 (`LocalQwenOnnxGenerator` lượng tử cục bộ) -> Tầng 3 (não bộ 6 đầu `speakup-vi-10k-brain-v1` V33.2 STE-FP16 QAT, `7.511.497` bytes = `7.16 MiB < 8 MiB`, `revision = 1bbeee2ff4af09da44539cd3966700e6a9bdb78c`, đạt `100.0%` trên cả 6 đầu truy vấn/ý định [`queryTestAcc = 1.0000`], tổng hợp `intent = 100.0%`, `tone = 99.21%`, `pair = 99.13%`, `stage = 98.59%`, `topic = 98.38%`, `unit = 97.01%`, `testEce = 0.0236–0.0809`, `unit itemTestAcc = 89.25%` trần Bayes, `0.64 ms/truy vấn` + mẫu tất định). Đầu ra bắt buộc vượt qua bộ lọc `scan_forbidden_output` (0 ký hiệu `%`, 0 từ chẩn đoán/chấm điểm) và gắn nhãn `"Do AI tạo"` + `"Có thể chưa chính xác"` đúng Luật `134/2025/QH15`.
- **Dẫn chứng**: `services/ai/gemini_provider.py`, `services/ai/app.py`, `apps/api/src/ai-gateway.ts`, `scripts/vn-law-audit.ts`.

---

## Câu 14 (Huấn luyện GPU & Tín hiệu Âm thanh): Tại sao các mô hình `PhoWhisper` gốc lại bị lặp chữ vô tận hoặc giảm độ chính xác khi nhận dạng từ đơn thu qua microphone trình duyệt, và đồ án đã khắc phục bằng cách nào?

**Trả lời kỹ thuật**:
1. **Hai căn nguyên kỹ thuật thực tế phát hiện qua thực nghiệm**:
   - **Mất dấu thời gian đóng (`<|t_end|>`) sau khi cắt `Silero VAD`**: Các mô hình `PhoWhisper` gốc được huấn luyện chủ yếu trên câu đọc dài. Khi nhận đoạn âm thanh từ đơn 1–2 âm tiết ngắn (`0.5s–1.2s`), bộ giải mã dễ đánh mất token thời gian kết thúc, rơi vào vòng lặp sinh lặp vô tận (`"hoa"` -> `"hà. ofin. ofin."`, đẩy `CER` lên `1.30–1.73`).
   - **Lệch miền âm học của `MediaRecorder` trình duyệt**: Trình duyệt nén giọng thu microphone bằng codec `audio/webm;codecs=opus` (`32–48 kbps`) kèm tạp âm phòng và độ trễ nhả nút thu, làm suy giảm phổ tần số cao của phụ âm xát tiếng Việt (`s/x`, `tr/ch`) so với tệp WAV phòng thu.
2. **Giải pháp huấn luyện 2 pha trên GPU `RTX 3060`**:
   - **Pha V27 (`TimestampPreservingWhisperCollator`)**: Bảo toàn nghiêm ngặt cặp token `<|0.00|> ... <|t_end|><|endoftext|>` với trần cứng `448` tokens trong `scripts/speech_training/train_vietnamese_whisper.py`, khắc phục căn bản hiện tượng lặp đuôi hàng loạt và giảm `5.6x`–`5.7x` lỗi ký tự trên tập `holdout` mù (`CER` từ `1.7290` xuống `0.3041` ở V27 / `0.3087` ở V28; chỉ còn cá biệt `1` mẫu đơn âm tiết nhiễu `"gà"` trên tập con `dev` `30` mẫu).
   - **Pha V28–V33 (Tăng cường âm học `PyAV libopus` + Đường ống Silero VAD 1-Pass + Nội suy Không gian Trọng số `WiSE-FT` xuyên 2 họ mô hình)**: Đưa dữ liệu người lớn `CC0-1.0` (`0%` dữ liệu trẻ em, `0` rò rỉ văn bản trên `745` mục đánh giá, `lmHeadMaxAbsDiff = 0.0`) đi qua bộ nén `libopus` thật (`28/40 kbps`), nhiễu phòng `SNR 22–35 dB`, đệm bất đối xứng 1 lượt `[-360ms, +260ms]` và nội suy $W(\alpha) = (1-\alpha)W_0 + \alpha W_{\text{ft}}$ mở rộng lên **`14` cấu hình ghim `SHA-256`**: mô hình **`phowhisper-base-vi-5stage-v4`** ($\alpha^*=0.35$, chạy trực tiếp trên `:8001`) đạt `90/116` (`77.59%`) clean & Opus, `40/77` (`51.95%`, `CER = 0.2186`) trên `holdout` mù, `211/378` (`55.82%`, `CER = 0.1056`, Bậc 5 `0.0371`) trên 5 Bậc với `8/8` nhiễu & `7/7` chống giả mạo cặp tối thiểu (`P50 = 432 ms`), trong khi **`phowhisper-small-vi-5stage-v3`** ($\alpha^*=0.50$) lập đỉnh `97/116` (`83.62%`, `CER = 0.0689`) `clean dev`, `92/116` (`79.31%`, `CER = 0.0872`) `Opus` mic, `46/77` (`59.74%`, `CER = 0.1732`) `holdout` mù và `248/378` (`65.61%`, `CER = 0.1111`) trên toàn bộ Giáo trình 5 Bậc (`8/8` nhiễu, `6/7` cặp âm).
- **Dẫn chứng**: `scripts/speech_training/train_vietnamese_whisper.py`, `services/speech/engine.py`, [v32-wiseft-asr-benchmark.json](../overnight/20261127/evidence/v32-wiseft-asr-benchmark.json), [v33-phowhisper-small-5stage-wiseft.json](../overnight/20261127/evidence/v33-phowhisper-small-5stage-wiseft.json).

---

## Câu 15 (Thiết kế Sư phạm Tương tác): Tại sao phần kết quả AI chấm khích lệ (`10/10 điểm · 5/5 Sao`) lại được ẩn mặc định trong lúc trẻ đang luyện, chỉ mở khi phụ huynh bấm vào, và điều này có mâu thuẫn với nguyên tắc "không chấm phần trăm phát âm" không?

**Trả lời kỹ thuật**:
1. **Tách biệt khoảnh khắc tập trung của trẻ và khoảnh khắc phản hồi của phụ huynh**:
   - Trong lúc trẻ nhìn hình hoặc nghe mẫu để phát âm, nếu màn hình liên tục nhảy bảng phân tích chữ đúng/chữ lệch sẽ làm trẻ mất tập trung hoặc e dè ở lượt nói kế tiếp. Do đó trạng thái `parentGradeOpen` trên cả Web và Mobile luôn mặc định bằng `false`, chỉ hiển thị khi người lớn đang ở chế độ đồng hành giám sát (`supervisingAdultMode`) và tự động đóng lại ngay khi sang bài mới hoặc bấm thu lượt mới.
2. **Sự khác biệt rõ ràng giữa Điểm khích lệ Sư phạm Thang 10 / 5 Sao và Điểm phần trăm Lâm sàng**:
   - Hệ thống **tuyệt đối không dùng xác suất log-prob hay GOP để bịa ra con số phần trăm giả khoa học (như `83.4%`)** và không dùng bất kỳ từ phán xét tiêu cực nào (`sai`, `kém`, `yếu`, `lỗi` — được kiểm tra tự động bằng `scanChildSurfaceTextForForbiddenTerms` = `0` vi phạm).
   - Khi phụ huynh ngồi cạnh chủ động bấm nút `Phụ huynh bấm xem AI chấm mấy điểm & Nghe lại`, hệ thống hiển thị thang sao khích lệ dễ hiểu cho trẻ nhỏ (`10/10 điểm · 5/5 Sao` khi khớp từ và thanh điệu, `9/10 điểm · 4/5 Sao` khi đúng chữ lệch nhẹ dấu thanh, `6/10 điểm khích lệ · 3/5 Sao` không đổ lỗi khi gián đoạn kỹ thuật, và tối thiểu `5/10 điểm nỗ lực · 2/5 Sao` khi micro thu nhỏ tiếng) đi kèm bản ghi âm `<audio controls>` để phụ huynh nghe đối chiếu trực tiếp và khích lệ con.
- **Dẫn chứng**: `packages/contracts/src/ui-guardrails.ts` (`computeEncouragingAiScore`), `apps/web/app/_ui/child-practice-view.tsx`, `apps/mobile/src/PracticePanel.tsx`, live-e2e-instant-grading-and-replay-v27.json (artifacts/v27-5h-train-and-fix-20261125/live-e2e-instant-grading-and-replay-v27.json).

---

## Câu 16 (Xử lý Tín hiệu V31 & Master Admin CMS 360°): Tại sao ở phiên bản V30–V31 đồ án nâng cấp bộ thu Game 4D lên `MPM/NSDF` + vòng đệm tiền ghi `350 ms` và tinh gọn về 3 vai trò gắn với Master Admin CMS Tổng 360° truy vấn `O(1)`?

**Trả lời kỹ thuật**:
1. **Đường ống DSP thời gian thực cho giọng trẻ em (`voice-turn-recorder.ts`, `tone-crystal-canvas.tsx`)**:
   - Việc thu PCM trực tiếp trên Audio Thread qua `ScriptProcessorNode(2048, 1, 1)` kèm vòng đệm tròn tiền ghi **`PcmPreRollRingBuffer` `350 ms`** giúp loại bỏ hoàn toàn hiện tượng nhân bản mẫu (*comb-filtering*) của `requestAnimationFrame` và giữ nguyên 100% phụ âm đầu bật hơi/xát tiếng Việt (`s/x`, `tr/ch`).
   - Thuật toán **McLeod Pitch Method (`NSDF 85–520 Hz`, $k = 0.82$)** kết hợp **Chuẩn hóa Bán âm Thích nghi Người nói** ($\Delta_{\text{st}} = 12\log_2(F_0 / F_{0,\text{median}})$) chống nhảy quãng tám ở thanh Sắc/Ngã của trẻ nhỏ và cho phép cả phụ huynh lẫn bé cùng vẽ mượt lên đường ray 6 thanh điệu ở `60fps`, đi kèm nút **Gương giọng nói 1 chạm (`Mẫu → Bé`)**.
2. **Master Admin CMS Tổng 360° An toàn Kỷ nguyên & Truy vấn Gộp `O(1)` (`ADR-0017`, `platform.ts`)**:
   - Tinh gọn về 3 vai trò thực tế (`PARENT`, `CONTENT_EDITOR`, `ADMIN`) giải quyết triệt để lỗi phân mảnh quyền hạn, đồng thời đặt quyền `CHILD_ADMIN_ALL` dưới hai chốt chặn cứng: không bao giờ vượt rào khi `consentActive = false` và bắt buộc ghi vết `SystemAuditEvent` / `AuditEvent`.
   - Hàm `adminListChildren` sử dụng **3 truy vấn SQL gộp `$queryRaw` độ phức tạp `O(1)`** nối qua `c."consentActive" = true AND c."dataEpoch" = a."dataEpoch"` cùng 6 chỉ mục tổ hợp PostgreSQL (`20261127235000_v31_composite_indexes`), khử hoàn toàn N+1 mà không bao giờ cộng lẫn dữ liệu của kỷ nguyên đã thu hồi.
- **Dẫn chứng**: [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [RESEARCH_V31.md](../overnight/20261127/RESEARCH_V31.md), `apps/web/app/components/speech-games/voice-turn-recorder.ts`, `apps/api/src/platform.ts`.

---

## Câu 17 (Đối chiếu Âm học 10 Nhóm Âm vị & Phương ngữ `DialectMode`): Vì sao mô hình Whisper thông thường hay tự "sửa lỗi nói ngọng" (`"lón lá" -> "nón lá"`), và cơ chế `Fast-Partial 2AFC Forced-Alignment` xử lý đồng thời lỗi chính âm với phương ngữ Bắc – Trung – Nam như thế nào?

**Trả lời kỹ thuật**:
1. **Khắc phục thiên kiến mô hình ngôn ngữ (Decoder LM Auto-Correction) bằng Căn chỉnh Cưỡng bức 2 Ứng viên Mù (`2AFC`)**:
   - Khi giải mã tự do (`Free-Decode`), decoder của Whisper ưu tiên xác suất ngôn ngữ $P_{\text{LM}}(\text{"nón lá"}) \gg P_{\text{LM}}(\text{"lón lá"})$ nên bỏ lọt tới `83.33%`–`87.14%` ca nói lẫn âm vị.
   - Cơ chế **`Fast-Partial 2AFC`** (`POST /v1/contrast-scores` + `apps/api/src/ln-contrast-fusion.ts`) sinh vế đối âm tối thiểu (hoặc âm cuối `-n/-ng`, `-t/-c`, `-m/-p`), xáo trộn thứ tự bằng `CSPRNG` (`promptUsed = false`) và tính hiệu log-probability âm học $\Delta = \ell(\text{mục tiêu}) - \ell(\text{đối âm})$ qua `CTranslate2 model.align()` với ma trận ngưỡng chuyên biệt `PER_PHONEME_CONTRAST_MARGINS`. Trên tập **`N = 420` mẫu phủ đủ 10 nhóm âm vị** (`Adult Clean` + `Child-VTLN`), độ chính xác tăng từ `141/420` (`33.57%`) lên **`222/420` (`52.86%`)**, bắt lỗi tăng **`3.26x`** với kiểm định chính xác McNemar **`n10 = 81` thắng — `n01 = 0` suy giảm** ($p = 8.27 \times 10^{-25}$).
2. **Tôn trọng phương ngữ gia đình (`DialectMode`) nhưng giữ chuẩn chính tả `L/N`**:
   - Hệ thống cung cấp 4 chế độ `regionalDialectMode` (`STANDARD_SCHOOL`, `NORTH_HOME`, `CENTRAL_HOME`, `SOUTH_HOME`): cặp `l/n` luôn được kiểm tra chặt ở mọi chế độ, trong khi các biến thể phương ngữ tự nhiên tại nhà (như `tr/ch`, `s/x`, `r/d/gi` ở `NORTH_HOME` hoặc `hỏi/ngã`, `-n/-ng`, `-t/-c` ở `SOUTH_HOME` khi phụ huynh chưa ghim vào mục tiêu trọng tâm) được chuyển nhẹ nhàng sang gợi ý tham khảo thay vì bắt lỗi cứng nhắc.
- **Dẫn chứng**: `apps/api/src/ln-contrast-fusion.ts`, [v39-multigroup-vtln-benchmark.json](../overnight/20261208/v39-multigroup-vtln-benchmark.json).

---

## Câu 18 (Vật lý Tín hiệu Thu âm Trình duyệt V40): Vì sao các phụ âm xát tần số cao (`s/x`, `tr/ch`) suy giảm mạnh khi thu qua `MediaRecorder Opus 32 kbps`, và đường ống `Lossless 16 kHz PCM FIR` giải quyết được bao nhiêu phần của bài toán giọng trẻ em?

**Trả lời kỹ thuật**:
1. **Phân tách định lượng giữa Suy hao Codec Trình duyệt và Lệch Thanh đạo Trẻ em (`N = 630` lượt Ablation)**:
   - Bộ mã hóa mặc định `MediaRecorder WebM/Opus 32 kbps` của trình duyệt làm suy hao trung bình **`-6.780 dB`** năng lượng dải tần cao `4.0–7.6 kHz` (nơi tập trung năng lượng ma sát của phụ âm xát `s/x`, `tr/ch`).
   - Ở bản V40, hệ thống thu trực tiếp luồng PCM từ WebAudio qua **bộ lọc thông thấp chống răng cưa `17-tap Hann-Windowed Sinc FIR (fc = 7.600 Hz)`** xuất tệp `16 kHz PCM WAV` không nén (`attachWebAudioLosslessWavTap`), phục hồi **`+5.671 dB`** năng lượng dải `4.0–7.6 kHz` (`~3.69x` công suất tuyến tính), mở rộng biên log-prob 2AFC có ý nghĩa thống kê (**`+0.0795`**, 95% CI `[+0.0413, +0.1184]`), nâng độ chính xác nhóm `s/x` thêm **`+13.64 pp`** (`22.73% -> 36.36%`) và nhóm `-n/-ng` thêm **`+20.00 pp`** (`15.00% -> 35.00%`).
2. **Cơ sở khoa học cho ranh giới `calibrated = false`**:
   - Sau khi đã triệt tiêu suy hao codec trình duyệt, khoảng cách còn lại giữa miền `Child-VTLN` (`41.43%`–`45.24%`) và `Adult Clean` (`60.48%`) được chứng minh là do sự dịch chuyển formant thanh quản ngắn của trẻ nhỏ ($\alpha = 0.86$, $F_0 = 290.9\,\text{Hz}$) so với encoder huấn luyện trên giọng người lớn — khẳng định tính tất yếu khoa học của vùng hoãn `UNSURE` mời phụ huynh nghe lại và cờ `calibrated = false`.
- **Dẫn chứng**: `apps/web/app/components/speech-games/voice-turn-recorder.ts`, [v40-pcm16k-vs-opus32k-ablation.json](../overnight/20261208/v40-pcm16k-vs-opus32k-ablation.json).

