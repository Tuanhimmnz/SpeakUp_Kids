# Bộ 18 Câu hỏi Phản biện Chuyên sâu và Đáp án Kỹ thuật (`G6-02` · Kiến trúc Sản xuất `v2.9.0`)

- **Tên đề tài đăng ký**: *"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"* (Hệ thống **SpeakUp Kids `v2.9.0`**)
- **Sinh viên thực hiện**: **Dương Trọng Tuấn** (MSV `1771020715`, Lớp `CNTT 17-08`, Khoa CNTT — Trường Đại học Đại Nam) · GVHD: **ThS. Lê Tuấn Anh**

Tài liệu này chuẩn bị câu trả lời súc tích, chính xác về mặt kỹ thuật kèm dẫn chứng mã nguồn và bằng chứng kiểm thử đã theo dõi trong Git cho **18 câu hỏi phản biện chuyên sâu nhất** dự kiến từ Hội đồng Chấm Đồ án Tốt nghiệp (xem thêm bộ câu hỏi tóm tắt theo mạch 6 chương tại [Chương 6 Thuyết minh](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)).

---

## Câu 1 (Đạo đức, Định vị AI & Hiệu chuẩn Bất giao): Tại sao hệ thống không hiển thị "Phần trăm phát âm chuẩn (ví dụ: 85%)" cho trẻ và phụ huynh, và cơ chế hiệu chuẩn giữa `wav2vec2-vi-north-pron-v2` với `PhoWhisper` được phân định minh bạch như thế nào?

**Trả lời kỹ thuật**:
1. **Không dùng con số phần trăm giả lâm sàng trên bề mặt trẻ và phụ huynh**:
   - Trẻ 4–8 tuổi gặp khó khăn trong phát triển ngôn ngữ rất nhạy cảm với nhãn phán xét kiểu *"Đạt 42% / Sai rồi"*, còn phụ huynh dễ hiểu lầm một con số phần trăm chưa qua thẩm định lâm sàng trẻ em (IRB) là chẩn đoán âm ngữ trị liệu.
   - Do đó, toàn bộ bề mặt học tập `/hoc`, trò chơi `/mua-chu` và Góc Phụ huynh `/phu-huynh` cam kết **`0` ký hiệu `%`** và **`0` từ ngữ chê trách** (được kiểm tra tự động qua `scanChildSurfaceTextForForbiddenTerms`).
2. **Phân định trung thực hai tầng mô hình (`childConsentFieldDataUsed = false`)**:
   - **Bộ chấm âm vị chính `wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1` + Cổng A/B Tập Mù `v2.2`)**: Chỉ hiệu chuẩn ngưỡng quyết định GOP & DSP-Fused Competitor LLR v2.1 trên tập giữ lại bất giao người đọc và bất giao họ từ `val_eval` (`calibrated: true`, `calibration.json` `SHA-256 = 30e483c2...` trong [registry.json](../../models/registry.json), kiểm soát trần khen nhầm `falsePraiseRate = 1.59% <= 15%`, chỉ `1/63` ca trên tập `test_eval` đóng băng mù; bác bỏ trung thực các bộ ngưỡng quá khớp `val_eval` ở cổng A/B mù đơn lần để chống rò rỉ tập `test`) nhằm xuất **phản hồi định tính 3 phần âm tiết (`Âm đầu · Vần & Âm cuối · Thanh điệu`: `GOOD` / `RETRY` / `UNCLEAR`)** và hướng dẫn khẩu hình SVG cụ thể, tuyệt đối không xuất điểm `%`.
   - **Nhánh chép lời tự do dự phòng `PhoWhisper` (`faster-whisper`)**: Trong gói `@speakup/contracts` (`packages/contracts/src/index.ts`), xác suất token BPE người lớn chưa hiệu chuẩn luôn giữ trung thực `recognitionConfidence: null` và `Evaluation.calibrated: false`, chỉ trả về trạng thái hành động thận trọng (`TARGET_MATCHED`, `NEEDS_REVIEW`, `RECORD_AGAIN`).
- **Dẫn chứng**: [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md), [Báo cáo `eval-final`](../ai/eval-final.md), [registry.json](../../models/registry.json), [speech-http.json](../evidence/speech-http.json).

---

## Câu 2 (Xử lý Tiếng Việt): Tại sao quy tắc đánh giá văn bản `transcript-exact-v1` và bộ phân tích G2P bắt buộc giữ nguyên dấu tiếng Việt (Unicode NFC) mà không bỏ dấu hoặc dùng khoảng cách Levenshtein ký tự thô để dễ khớp hơn?

**Trả lời kỹ thuật**:
1. **Đặc thù thanh điệu và nguyên âm tiếng Việt**:
   - Tiếng Việt là ngôn ngữ thanh điệu phân tiết tính; dấu thanh và dấu phụ nguyên âm quyết định hoàn toàn nghĩa của từ và mục tiêu rèn phát âm (ví dụ: `"con mèo"` khác hẳn `"con meo"`, `"quyển vở"` khác `"quyển vỡ"`, `"cá"` khác `"ca"`).
   - Nếu hệ thống tự động bỏ dấu tiếng Việt (strip diacritics) hoặc dùng Levenshtein ký tự không phân biệt dấu để chấm đạt, hệ thống sẽ mắc lỗi **Khen nhầm phát âm sai (False Praise / False Accept)** — báo khớp mục tiêu trong khi nguyên âm hoặc thanh điệu thực tế bị lệch.
2. **Cách triển khai bảo thủ & Căn chỉnh cấp âm tiết (`NFC` + Needleman–Wunsch)**:
   - Cả hàm `evaluateTranscript()`, thuật toán quy hoạch động `analyzeVietnameseUtteranceAlignment()` trong `packages/contracts/src/vietnamese.ts` lẫn bộ phân tích `g2p_north.py` (`48` âm vị miền Bắc) đều chuẩn hóa chuỗi theo `Unicode NFC`, đồng bộ bộ quy tắc chuẩn hóa chính tả tiếng Việt dùng chung (`òa/oà`, `ủy/uỷ`, `óe/oé`, `khỏe/khoẻ`, `thúy/thuý`, `quý/qúy`, `gía/giá`, `xoài/xòai`, `khuỷu/khủyu`, phân biệt rạch ròi `"gì"` vs `"gi"`), hiển thị nhãn âm vị theo chính tả học đường `formatVietnameseG2pUnitDisplay` (`∅→âm mở`, `d_→đ`, `f→ph`, `aj→ai`) và **giữ nguyên 100% 6 thanh điệu cùng dấu phụ nguyên âm**.
   - Với câu nhiều tiếng (Bậc 4–5), quy hoạch động Needleman–Wunsch phân rã từng tiếng thành `(Âm đầu, Vần & Âm cuối, Thanh điệu 1..6)`, khoan dung nhẹ từ đệm lễ phép đầu câu (*"dạ..."*) nhưng khóa chặt âm tiết mang cặp âm trọng tâm; các trường hợp chưa rõ đều chuyển sang `UNCLEAR` / `NEEDS_REVIEW` để phụ huynh nghe lại trên `/phu-huynh`.
- **Dẫn chứng**: `packages/contracts/src/index.ts`, `packages/contracts/src/vietnamese.ts`, `services/speech/pron/g2p_north.py`, [Hợp đồng tích hợp](../contracts/integration.md).

---

## Câu 3 (Kiến trúc Sản xuất `98` OpenAPI Ops & `27` Models): Tại sao dịch vụ Speech Python (`:8001`) không được kết nối trực tiếp vào PostgreSQL, và hai đường ống ONNX `wav2vec2-vi-north-pron-v2` cùng `PhoWhisper` phân chia trách nhiệm với NestJS (`:4000`) như thế nào?

**Trả lời kỹ thuật**:
1. **Đảm bảo một nguồn sự thật duy nhất & Ranh giới bảo mật (`Single Source of Truth`)**:
   - Dịch vụ Python `services/speech` (`127.0.0.1:8001`) là bộ xử lý tín hiệu thuần túy phi trạng thái (`stateless Zero-Disk signal processor`, nhận tệp âm thanh hoàn toàn trên RAM, không spool ra `/tmp` và không có chuỗi kết nối PostgreSQL).
   - Toàn bộ **`98` thao tác hợp đồng OpenAPI** (`0` route demo/sandbox) và **`27` mô hình dữ liệu Prisma PostgreSQL** (`User`, `ChildProfile`, `Exercise`, `DailyProgress`, `ReviewItem`, `PracticeAttempt`, `VoiceSample`, `DatasetRelease`, `DeletionTombstone`...) thuộc quyền sở hữu độc quyền của Backend NestJS (`apps/api/src/platform.ts`). Cách tách này đảm bảo mọi lệnh đọc/ghi kết quả của trẻ bắt buộc đi qua RBAC, khóa dòng `ChildProfile FOR UPDATE` và kiểm tra `consentActive` / `dataEpoch`.
2. **Phối hợp bộ chấm âm vị có mục tiêu & nhánh chép lời mù chống ảo giác**:
   - Khi chấm phát âm trên `/hoc`, `/voice-lab` và toàn bộ 5 trò chơi giọng nói (`G1`, `G2`, `G3`, `/mua-chu`, `/non-la-jump`), `/pronunciation/score` và `/pronunciation/quick` dùng `wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1`) căn chỉnh cưỡng bức chuỗi âm vị G2P để đo tỷ số hợp lý đối thủ (`GOP + DSP-Fused Competitor LLR v2.1`) trên từng âm đầu, âm cuối và thanh điệu — hoàn toàn không có mô hình ngôn ngữ sinh chữ nên không thể "bịa chữ".
   - Khi chạy nhánh chép lời tự do `/v1/transcriptions` (`PhoWhisper`), hợp đồng cưỡng chế bất biến `promptUsed: z.literal(false)` — tuyệt đối không truyền `targetText` vào `initial_prompt` của Whisper để chống ảo giác theo mồi (*prompt-induced hallucination*).
- **Dẫn chứng**: [Thiết kế hệ thống](../architecture/system-design.md), [openapi.json](../contracts/generated/openapi.json), `services/speech/app.py`, `apps/api/prisma/schema.prisma`.

---

## Câu 4 (Đồng thời & Quyền riêng tư): Điều gì xảy ra nếu Phụ huynh bấm "Thu hồi đồng ý (Revoke Consent)" trên `/phu-huynh` đúng vào mili-giây mà Worker vừa xử lý xong âm thanh và chuẩn bị ghi kết quả vào DB?

**Trả lời kỹ thuật**:
Hệ thống giải quyết bài toán đua đồng thời (Race Condition) này bằng **Khóa dòng bi quan (`SELECT ... FOR UPDATE`) kết hợp Hàng rào Kỷ nguyên dữ liệu (`dataEpoch`) và `leaseToken`**:
1. Khi Worker bắt đầu nhận job (`claim()`), nó mở giao dịch, khóa dòng `ChildProfile FOR UPDATE`, kiểm tra `child.dataEpoch === payload.dataEpoch` và cấp một `leaseToken` ngẫu nhiên có thời hạn 90 giây.
2. Trong lúc Worker đang gọi sang Python `:8001` ngoài giao dịch DB, Phụ huynh tắt công tắc đồng ý thông qua `PUT /v1/children/:id/consent` (`granted: false`). Giao dịch thu hồi khóa dòng `ChildProfile FOR UPDATE`, **tăng `dataEpoch` lên `dataEpoch + 1`**, đặt `consentActive = false`, xóa toàn bộ dữ liệu dẫn xuất của kỷ nguyên cũ, cắt `leaseToken = null`, chuyển các attempt đang chạy sang `CANCELLED` và tạo `CleanupTask` xóa object S3.
3. Khi Worker nhận kết quả từ Python và gọi `finalize(attemptId, leaseToken, result)`, hàm `finalize()` bắt buộc phải xin lại khóa `SELECT id FROM "ChildProfile" WHERE id = $1::uuid FOR UPDATE`.
4. Sau khi lấy được khóa, hàm `canFinalizeResult()` phát hiện `child.consentActive === false`, `child.dataEpoch !== attempt.dataEpoch` và `attempt.leaseToken !== leaseToken`. Giao dịch lập tức trả về `false` và **vứt bỏ hoàn toàn kết quả trong RAM**, không ghi một byte nào xuống đĩa.
- **Dẫn chứng**: `apps/api/src/platform.ts` (`lockChild`, `consent`, `claim`, `finalize`), `apps/api/src/lifecycle.ts`, bằng chứng thực nghiệm [privacy-races.json](../evidence/privacy-races.json).

---

## Câu 5 (Sao lưu & Khôi phục): Làm sao đảm bảo một hồ sơ trẻ đã bị xóa hoặc thu hồi đồng ý không bị "hồi sinh" khi quản trị viên khôi phục (`pg_restore`) từ bản sao lưu hôm trước? Và tại sao S3 `HEAD 404` không được gọi là xóa vật lý cấp pháp y (forensic erasure)?

**Trả lời kỹ thuật**:
1. **Cơ chế chống hồi sinh sau khôi phục (Post-Restore Reconciliation & Purge với Tombstone Ledger)**:
   - Quy trình khôi phục trong [Chính sách Backup & Retention](../architecture/backup-retention.md) nghiêm cấm mở cổng HTTP hoặc bật Worker ngay sau khi chạy `pg_restore`.
   - Bản khôi phục được nạp vào cơ sở dữ liệu cô lập, sau đó bắt buộc chạy bước đối chiếu với **Sổ cái Tombstone (`DeletionTombstone`)** lưu độc lập ngoài bản chụp chính: mọi `childId` đã có sự kiện thu hồi hoặc xóa ở `dataEpoch` cao hơn bản backup sẽ bị nâng `dataEpoch`, xóa sạch `speech`, `evaluation`, `ReviewRevision`, `PracticePlanRevision`, tẩy trắng định danh (`nickname = 'deleted'`) và kích hoạt lại `CleanupTask` xóa sạch object S3 trước khi hệ thống mở lưu lượng truy cập.
2. **Sự trung thực giữa S3 `HEAD 404` và Forensic Disk Erasure**:
   - Khi hệ thống gọi `DeleteObjectCommand` và kiểm tra `HeadObjectCommand` trả về `404` (kèm lượt kiểm tra lặp `recheck` sau 60 giây), điều đó chứng minh chắc chắn rằng **object đã biến mất ở tầng giao diện lập trình (API-level absence)** và không ai truy xuất được nữa.
   - Tuy nhiên, ở tầng vật lý của ổ cứng SSD (do cơ chế wear-leveling của bộ điều khiển Flash và các khối chưa bị ghi đè trong filesystem/WAL), các byte cũ có thể chưa bị xóa từ tính ngay lập tức. Đồ án phân biệt rõ hai khái niệm này để không tuyên bố quá sự thật kỹ thuật.
- **Dẫn chứng**: [Chính sách Backup & Retention](../architecture/backup-retention.md), [Thiết kế hệ thống](../architecture/system-design.md).

---

## Câu 6 (Độ tin cậy Hạ tầng): Chuyện gì xảy ra nếu Redis bị sập ngay sau khi API vừa nhận xong tệp âm thanh, hoặc nếu kho lưu trữ S3 bị ngắt kết nối giữa lúc upload?

**Trả lời kỹ thuật**:
1. **Trường hợp S3 gặp sự cố giữa lúc upload (`PutObjectCommand` lỗi)**:
   - Trước khi gửi byte lên S3, API cấp một `uploadToken` tạm thời (hạn 90 giây) và tạo khóa object riêng biệt theo từng lần tải: `childId/dataEpoch/attemptId/checksum/uploadToken`.
   - Nếu `PutObjectCommand` thất bại, khối `catch` trong `platform.upload()` cập nhật trạng thái attempt sang `UPLOAD_FAILED` (`errorCode: "STORAGE_UNAVAILABLE"`, xóa `uploadToken`) và trả về mã HTTP `503`.
   - Khi mạng/S3 phục hồi, client gửi lại đúng tệp âm thanh vào cùng `attemptId`: hệ thống cấp `uploadToken` mới, đẩy lại lên S3 và nếu có object mồ côi từ lần trước thì tự động đưa vào `CleanupTask` mà không làm mất lượt luyện của trẻ.
2. **Trường hợp Redis bị sập ngay sau khi DB đã lưu trạng thái `QUEUED` (Transactional Outbox / Reconcile Pattern)**:
   - Trong `platform.upload()`, việc xác nhận upload ghi chắc chắn trạng thái trong PostgreSQL sang `status = 'QUEUED'` (PostgreSQL là nguồn sự thật duy nhất).
   - Bộ điều phối nền `platform.dispatch()` (chạy định kỳ mỗi 2 giây) quét tối đa 20 bản ghi có `status = 'QUEUED'` và đẩy vào Redis BullMQ với mã công việc tất định `jobId = "${attempt.id}-${attempt.dataEpoch}"`.
   - Nếu Redis tạm thời ngừng hoạt động, các lượt luyện vẫn nằm an toàn ở trạng thái `QUEUED` trong PostgreSQL; ngay khi Redis sống lại, nhịp `dispatch()` kế tiếp sẽ tự động đẩy job vào hàng đợi mà không mất bất kỳ lượt luyện nào và không tạo job trùng lặp.
- **Dẫn chứng**: `apps/api/src/platform.ts` (các phương thức `upload` và `dispatch`).

---

## Câu 7 (Hiệu năng Suy luận CPU `int8` ONNX & Kiểm soát Hàng đợi): Làm thế nào hệ thống đạt độ trễ chấm phát âm dưới `30–45 ms` trên CPU phổ thông mà không cần GPU rời, và xử lý ra sao khi nhiều người dùng truy cập đồng thời?

**Trả lời kỹ thuật**:
1. **Tối ưu hóa đồ thị ONNX `int8` cho đường nóng thời gian thực (`/hoc` & `/mua-chu`)**:
   - Bộ chấm chính `wav2vec2-vi-north-pron-v2` được lượng tử hóa động `MatMul/Gemm` sang `QUInt8` (`121.3 MB`, giữ `fp32` cho 7 tầng CNN sóng âm 1D) và chạy thuần trên `onnxruntime` CPU phi khóa (`0` phụ thuộc `torch`, `1.59×` thông lượng 2 luồng, bộ đệm `@lru_cache(2048)` CTC G2P & phản chiếu chính tả học đường Python `format_vietnamese_g2p_unit_display`, vòng đệm tròn đo lường sức khỏe luồng an toàn `PronunciationTelemetryRing` `maxlen = 128` trên `GET /ready`, giải mã nhanh WAV đa định dạng `24-bit` / `float32` / `32–48 kHz` FIR Blackman `31-tap` không qua PyAV `5.1×`, hồ đệm nháp FFT/Viterbi theo luồng `_F0ScratchBuffers` giảm `78.9%` cấp phát đỉnh NumPy, đo nhịp điệu câu nói `< 0.15 ms` `compute_utterance_prosody` kèm gắn nhãn hình dạng đường nét `F0` 6 thanh không đổi phán quyết `syllableContourShapes`, `161/161` unit tests Python giọng nói + `47/47` tests kịch bản Python) với `ORT_SEQUENTIAL`, tắt `allow_spinning`, gộp lô `tone_session`, chốt chặn quá tải đồng thời `503 SPEECH_UNAVAILABLE` (`MODEL_BUSY`), chuỗi chống nhiễu & khử vang lớp học `v2.9.0` (`< 8 ms` click despiker + lọc hài nguồn SMPS `50/60 Hz` `1..5×` + cổng Wiener nhiễu quạt `< 4.2 kHz` + liftering khử đuôi vang lớp học có điều kiện `RT60_est >= 240 ms` + HPF `70 Hz` + AGC mềm + Limiter `1 dB`, giữ `0/94` sai khác `0.000000` trên mẫu sạch `val` & `val_eval` và phục hồi giọng nhỏ + xung & nhiễu nguồn lên `F1 = 0.8687`, nhiễu quạt `18 dB` lên `0.8317` cùng vang lớp học `350 ms` từ `0.7788 → 0.8491`), căn chỉnh Viterbi vector hóa cùng quy hoạch động tiến CTC theo lô **`ctc_forward_log_likelihood_batch`** và cắt tỉa ứng viên Tầng 1 (`Levenshtein <= 2`) trên `/pronunciation/quick` (**tăng tốc `3.4×–3.9×`** dưới tải đa ứng viên với `0.0000` sai lệch điểm số).
   - Nhờ đó, trên CPU 4 luồng cục bộ, `/pronunciation/score` đạt **`P50 = 29.87 ms` (`P95 = 42.55 ms`)** và `/pronunciation/quick` (bắt 3 thẻ từ rơi `/mua-chu`) đạt **`P50 = 46.43 ms` (`P95 = 51.45 ms`)** — nhanh gấp **`8.8×–13.6×`** so với giải mã `PhoWhisper`.
2. **Tuần tự hóa `concurrency = 1` & Chống tràn hàng đợi (`Backpressure`) cho luồng chép lời bất đồng bộ**:
   - Với các tác vụ chép lời `faster-whisper` nặng trên BullMQ Worker (`apps/api/src/worker.ts`), việc đặt `concurrency = 1` ngăn tranh chấp bộ nhớ đệm L3 và tránh OOM trên VPS/máy trạm nhỏ.
   - Ngay khi xác nhận upload, hệ thống kiểm soát tải bằng khóa tư vấn `SELECT pg_advisory_xact_lock(4901)`: nếu tổng số lượt `QUEUED` + `PROCESSING` chạm ngưỡng trần (`20` lượt đang chờ), API từ chối nhận thêm với mã `429 QUEUE_BUSY` để client backoff an toàn, đồng thời tự thu hồi mọi job treo quá 90 giây (`STALE_LEASE`).
- **Dẫn chứng**: [eval-final.md](../ai/eval-final.md), `services/speech/pron/scorer.py`, `apps/api/src/worker.ts`, `apps/api/src/platform.ts`.

---

## Câu 8 (Nghiệp vụ Luyện tập): Làm sao hệ thống phân biệt giữa "trẻ đọc chưa khớp mục tiêu" với "lỗi kỹ thuật hoặc âm thanh quá nhỏ/im lặng" để không trừ oan số lượt luyện và không hạ hộp Leitner của trẻ?

**Trả lời kỹ thuật**:
Hệ thống tách biệt rõ **Quota đánh giá hợp lệ của bài tập (`maxAttempts`, mặc định 3 lượt)**, **Trạng thái hộp ôn tập Leitner (`ReviewItem`)** và **Quota bảo vệ kỹ thuật của phiên (`20` lượt/phiên)**:
1. Khi âm thanh bị lỗi kỹ thuật hoặc không đạt cổng chất lượng (`NO_SPEECH`, `TOO_QUIET`, `CLIPPED`, `TOO_SHORT`, `TOO_LONG`, `INVALID_AUDIO`, `MODEL_TIMEOUT`, `SPEECH_UNAVAILABLE`), trạng thái lượt luyện là `REJECTED`, `FAILED` hoặc `TIMED_OUT` với `evaluation = null` (`eligible` không phải `true`).
2. Trong `platform.createAttempt()`, công thức đếm lượt chỉ tính các lượt đang xử lý và các lượt hoàn tất có `evaluation.eligible === true`. Khi một lượt bị `REJECTED` (ví dụ trẻ chưa kịp nói -> `RECORD_AGAIN`), **số lượt luyện còn lại được giữ nguyên** và lượt đó bị loại khỏi mẫu số tiến bộ (`technicalExcluded`).
3. Trên lộ trình `/hoc`, khi bản thu rơi vào vùng biên chưa chắc chắn (`UNCLEAR`), hệ thống **không hạ hộp Leitner** của từ đó mà giữ nguyên hộp hiện tại và chuyển lượt thu sang khay nghe lại cho phụ huynh trên `/phu-huynh`.
- **Dẫn chứng**: `apps/api/src/platform.ts`, bằng chứng [session-lifecycle.json](../evidence/session-lifecycle.json).

---

## Câu 9 (Báo cáo 14 Ngày, Xác nhận `UNCLEAR` & Múi giờ): Khi người lớn xác nhận lại các lượt thu `UNCLEAR` hoặc gửi nhiều bản hiệu đính (`ReviewRevision`), làm sao Báo cáo (`/report`) và Gợi ý (`/recommendations`) không bị cộng trùng và tính đúng ngày theo giờ Việt Nam?

**Trả lời kỹ thuật**:
1. **Nguyên lý Quan sát có hiệu lực duy nhất (`Effective Observation` & Idempotent Review)**:
   - Trên Góc Phụ huynh `/phu-huynh`, thao tác phụ huynh nghe lại và xác nhận một lượt thu `UNCLEAR` được thiết kế **bất biến và lũy đẳng (`idempotent`)**, tránh tạo bản ghi trùng khi bấm nhiều lần.
   - Với luồng hiệu đính nhiều phiên bản (`ReviewRevision` đánh số `1..100`), truy vấn cho `/report` và `/recommendations` chỉ lấy bản ghi có `revision` cao nhất (`orderBy: { revision: 'desc' }, take: 1`) và hợp nhất qua hàm `effectiveObservation(attempt)` trong `apps/api/src/progress.ts`. Mỗi `attemptId` chỉ sinh đúng **tối đa 1 quan sát có hiệu lực**, tuyệt đối không làm phình mẫu số hay cộng trùng tử số.
2. **Xử lý múi giờ IANA chính xác trong PostgreSQL & Biểu đồ 7 Ngày `DailyProgress`**:
   - Thay vì cộng cứng `+7` giờ bằng JavaScript, hệ thống xác thực tên múi giờ IANA (mặc định `Asia/Ho_Chi_Minh`) qua `Intl.DateTimeFormat` và giao cho PostgreSQL tính ranh giới nửa đêm địa phương bằng biểu thức `AT TIME ZONE`: `date_trunc('day', now() AT TIME ZONE $timeZone)`, đồng thời neo chuỗi 7 ngày gần nhất `recentDays` của `DailyProgress` trên `/phu-huynh` chính xác theo lịch `Asia/Ho_Chi_Minh`.
- **Dẫn chứng**: [Định nghĩa Metrics](../architecture/metrics.md), `apps/api/src/platform.ts`, `apps/api/src/progress.ts`, [specialist-review.json](../evidence/specialist-review.json), [recommendations.json](../evidence/recommendations.json).

---

## Câu 10 (Phát triển iOS trên Windows): Làm thế nào đồ án phát triển và cài đặt được ứng dụng iOS lên iPhone thật khi máy tính phát triển chạy Windows, không có máy Mac và ngân sách bằng `\$0`?

**Trả lời kỹ thuật**:
Đồ án thiết kế quy trình lai (**Hybrid Zero-Cost iOS Pipeline**) được quy định tại [ADR 0007](../adr/0007-github-private-ios-ci.md) và [Kế hoạch hoàn thiện](../plan/completion-plan.md):
1. **Kiểm tra tĩnh và sinh dự án tại chỗ trên Windows**: Chạy `npm run typecheck:mobile` (chuẩn hóa TypeScript `5.9` & `6.0`), `npm run test:mobile` (`142/142 PASS`, mục tiêu chạm `>= 48dp`, phân loại mã lỗi HTTP qua proxy ngược không trả JSON, thông báo tiếng Việt điềm tĩnh OTP/xác thực/tải tệp, ghi chú phương ngữ tối nay `dialectNoteVi`, đếm ngược `60s` gửi lại OTP & lọc dán mã `OtpCodeInput`, khóa chặt cổng phụ huynh `ParentGatePrompt` kèm tiến độ đọc màn hình `accessibilityValue` (`0` `%`) trong phiên trẻ & tự khóa khi xuống nền `AppState`, sắp xếp nhãn dán đã mở lên trước `StickerAlbumCard`, đồng bộ khích lệ nhịp truyện `G3`, đồng bộ đồng hành 10 nhóm âm/phương ngữ, viên chọn nhánh truyện `G3` `storyBranches`, bộ đệm danh mục & bộ bài luyện công khai không dữ liệu định danh `offline-catalog-cache.ts`, khôi phục micro 1 chạm sau ngắt âm thanh, đồng bộ trọn vẹn `Lộ trình hôm nay` đủ `LESSON | WORD_RAIN | NON_LA_JUMP` có `0,78×`/`0,8×`, *Ôn từ chưa tròn*, bắt chữ giọng nói & khay duyệt lượt `UNCLEAR` chậm `0,8×`, `MobileTonightPlanCard` 10 cặp mẫu Bắc `16 kHz`, hàng đợi RAM chống đua `MobilePendingDailyTurnQueue` và 10 nhóm âm vị) và `npx expo prebuild --platform ios --no-install` ngay trên Windows để kiểm tra toàn bộ cấu hình plugin `withLocalPrivacy.cjs` và `Info.plist` trước khi tốn phút CI.
2. **Chốt chặn bảo mật trước khi đẩy mã (`npm run check:prepush`)**: Script `scripts/prepush-check.mjs` tự động quét toàn bộ Git index và tệp mới, chặn tuyệt đối mọi file âm thanh (`.wav`, `.m4a`, `.webm`, `.mp3`), file nhị phân (`.apk`, `.ipa`), file `.env` và mọi mẫu khóa bí mật.
3. **Biên dịch không ký (`Unsigned Build`) trên GitHub Actions macOS**: Đẩy mã nguồn sạch lên kho GitHub và kích hoạt thủ công (`workflow_dispatch`) workflow `.github/workflows/ios-unsigned.yml` với cờ `CODE_SIGNING_ALLOWED=NO`, không cần chứng chỉ Apple trả phí trên đám mây.
4. **Ký cục bộ bằng Sideloadly**: Tải artifact `.ipa` không ký về máy Windows, dùng Sideloadly kết hợp Apple ID cá nhân miễn phí để ký và cài qua cáp USB lên iPhone (đã bật `Developer Mode`).
- **Dẫn chứng**: [ADR 0007](../adr/0007-github-private-ios-ci.md), `scripts/prepush-check.mjs`, `apps/mobile/plugins/withLocalPrivacy.cjs`.

---

## Câu 11 (Bảo mật & Vòng đời Mobile): Điều gì xảy ra trên ứng dụng di động khi người dùng từ chối quyền mic, thoát ứng dụng ra nền giữa lúc đang ghi âm, hoặc đăng xuất ngay khi một request mạng đang bay?

**Trả lời kỹ thuật**:
Ứng dụng di động (`apps/mobile`) áp dụng 4 lớp bảo vệ vòng đời nghiêm ngặt (đối chiếu yêu cầu `R-11`):
1. **Từ chối quyền Microphone (`Mic Permission Deny`)**: Hiển thị thông báo hướng dẫn người lớn cấp quyền trong Cài đặt, **không tạo `PracticeAttempt` rỗng** lên server và không báo lỗi chấm điểm.
2. **Chuyển xuống nền (`AppState` background) hoặc đóng màn hình Game**: Bộ đếm khóa tuần tự `voiceTurnSeqRef` tăng giá trị ngay khi `AppState` rời `active`, lập tức dừng recorder, xóa sạch tệp ghi âm tạm trong khối `finally` và lần mở ứng dụng tiếp theo tự động quét dọn mọi tệp mồ côi (`orphan cleanup`).
3. **Chống phản hồi mạng đến muộn (`Request-Scope Fencing`)**: Mỗi phiên đăng nhập và mỗi hồ sơ đang chọn gắn với bộ đếm `requestScope`. Khi bấm **Đăng xuất** hoặc đổi hồ sơ/thu hồi đồng ý, trạng thái trong RAM bị xóa ngay lập tức; mọi HTTP response của phiên cũ trả về muộn đều bị chặn đứng.
4. **Cấu hình quyền riêng tư cấp hệ điều hành (`withLocalPrivacy.cjs`)**: Tắt hoàn toàn sao lưu đám mây tự động (`android:allowBackup="false"`), không bật thu âm nền (`UIBackgroundModes`) và chỉ giữ JWT token trong RAM.
- **Dẫn chứng**: [Sổ tay Android](../android-runbook.md), [android-smoke.json](../evidence/android-smoke.json), `apps/mobile/plugins/withLocalPrivacy.cjs`.

---

## Câu 12 (Phương pháp Kiểm chứng & Hạ tầng Thu Mẫu IRB `/quan-tri/thu-mau`): Tại sao đồ án tách thành 4 lớp bằng chứng, giữ `G5-01`/`G5-03 = NOT_VERIFIED`, và phân hệ `/quan-tri/thu-mau` chuẩn bị cho nghiên cứu thực địa như thế nào?

**Trả lời kỹ thuật**:
1. **Tách bạch nghiêm ngặt 4 lớp bằng chứng (`E-1` → `E-4`)**:
   - `E-1` (`Fake-provider deterministic test`): Chứng minh máy trạng thái 10 bước, idempotency, hạn mức lỗi kỹ thuật và khóa tương tranh PostgreSQL.
   - `E-2` (`Real-model open & speaker-disjoint benchmark`): Chứng minh mô hình `wav2vec2-vi-north-pron-v2` ONNX `int8` (`F1 = 0.8986`, `Accuracy = 88.89%`, `falsePraiseRate = 1.59%`, McNemar `35 : 2` trên `126` ca `test_eval.jsonl`; `PER = 9.95%`, `Tone = 91.25%` trên `804` câu `test.jsonl`) và `PhoWhisper` hoạt động thật trên ngữ liệu hợp pháp bất giao người nói.
   - `E-3` (`Browser Playwright & Android APK 0.4.0 live E2E`): Chứng minh toàn bộ luồng thực tế `/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau` và ứng dụng di động.
   - `E-4` (`Clinical child-speech field benchmark` — `G5-01`, `G5-03`): Đánh giá lâm sàng quy mô lớn trên giọng nói trẻ em 4–8 tuổi thực địa.
2. **Liêm chính học thuật kết hợp hạ tầng thu mẫu sẵn sàng IRB (`/quan-tri/thu-mau`)**:
   - Thu thập giọng nói trẻ em 4–8 tuổi khi chưa có phê duyệt của Hội đồng Đạo đức (IRB) là vi phạm đạo đức nghiên cứu và Điều 24 Luật `91/2025/QH15`. Vì vậy đồ án trung thực giữ `childConsentFieldDataUsed = false` và `G5-01` / `G5-03 = NOT_VERIFIED`.
   - Đồng thời, đồ án đã xây dựng hoàn chỉnh **Phòng Thu Mẫu `/quan-tri/thu-mau`** (`VoiceSample`, `DatasetRelease`) thu âm chuẩn `16 kHz mono PCM WAV` trên `100` cặp đối lập tối thiểu với tổng hợp thống kê trên **`5.000` bản ghi**, **Auto-QC phòng thu tức thời** (`snrDb`, `clippingRatio`, `activeSpeechMs`), **công tắc tự chuyển cặp kế tiếp**, **bộ lọc người đọc Bước 3 & lọc cặp từ chưa thu âm**, **nghe giọng mẫu miền Bắc chuẩn**, kiểm chứng âm vị ONNX 1 chạm, bộ đếm tiến độ **`X / 100 cặp từ đã thu`** và tự động xuất gói dữ liệu chia tách **bất giao người nói `60/20/20` (`train/val/test`)** để nhóm nghiên cứu có thể tái hiệu chuẩn `calibration.json` ngay khi có IRB.
- **Dẫn chứng**: [Truy vết yêu cầu](../quality/traceability.md), [Chiến lược kiểm thử](../quality/test-strategy.md), [Ma trận giới hạn](limitations-matrix.md), [eval-final.md](../ai/eval-final.md).

---

## Câu 13 (Trợ lý AI Hybrid & Luật BVDLCN `91/2025/QH15` / Luật AI `134/2025/QH15`): Khi tích hợp Gemini Hybrid cho người lớn, hệ thống đảm bảo không rò rỉ dữ liệu trẻ em và không phụ thuộc đám mây bằng cách nào?

**Trả lời kỹ thuật**:
1. **Hàng rào Zero-PII đa tầng (`ChildDataFirewall` + `contains_potential_pii_or_child_speech`)**:
   - Toàn bộ âm thanh thu âm của trẻ, transcript, `childId`, `nickname`, `email`, `assentGrantedAt`, `dataEpoch` bị chặn cứng ở cả Backend (`apps/api/src/ai-gateway.ts`) lẫn `services/ai/app.py` với mã `422 AI_FORBIDDEN_INPUT_FIELD` trước khi bất kỳ mô hình nào được gọi (`childZeroCloudTransfer = true`).
   - Trước khi gọi tầng Gemini (`services/ai/gemini_provider.py`), văn bản đầu vào của người lớn tiếp tục được chuẩn hóa và quét số điện thoại, email, tên riêng/biệt danh trẻ và từ khóa y khoa/chẩn đoán; nếu phát hiện nghi vấn PII hoặc y khoa, yêu cầu bị giữ hoàn toàn nội bộ.
2. **Thác dự phòng 3 tầng không gián đoạn & Minh bạch nhãn AI**:
   - Tầng 1 (`GeminiHybridGenerator`, truyền khóa duy nhất qua header `x-goog-api-key`, tắt redirect) → tự động rơi về Tầng 2 (`LocalQwenOnnxGenerator` lượng tử cục bộ) → Tầng 3 (não bộ 6 đầu `speakup-vi-10k-brain-v1` `STE-FP16 QAT`, `7.16 MiB < 8 MiB`, `10.493` mẫu, `queryTestAcc = 1.0000` trên cả 6 đầu truy vấn/ý định, độ trễ `0.64 ms/truy vấn` + mẫu tất định). Đầu ra bắt buộc vượt qua `scan_forbidden_output` (`0` ký hiệu `%`, `0` từ chẩn đoán) và gắn nhãn `"Do AI tạo · Có thể chưa chính xác"` đúng Luật `134/2025/QH15`.
- **Dẫn chứng**: `services/ai/gemini_provider.py`, `services/ai/app.py`, `apps/api/src/ai-gateway.ts`, `scripts/vn-law-audit.ts`.

---

## Câu 14 (Nhánh Chép lời Tự do `PhoWhisper` & Tinh chỉnh GPU WiSE-FT): Tại sao các mô hình `PhoWhisper` gốc lại bị lặp chữ vô tận trên từ đơn ngắn thu qua trình duyệt, và nhánh dự phòng `14` mô hình đã khắc phục bằng cách nào?

**Trả lời kỹ thuật**:
1. **Hai căn nguyên kỹ thuật thực tế phát hiện qua thực nghiệm**:
   - **Mất dấu thời gian đóng (`<|t_end|>`) sau khi cắt `Silero VAD`**: Các mô hình `PhoWhisper` gốc được huấn luyện chủ yếu trên câu đọc dài. Khi nhận đoạn âm thanh từ đơn 1–2 âm tiết ngắn (`0.5s–1.2s`), bộ giải mã dễ đánh mất token thời gian kết thúc, rơi vào vòng lặp sinh lặp vô tận (`"hoa"` → `"hà. ofin. ofin."`, đẩy `CER` lên `1.30–1.73`).
   - **Lệch miền âm học khi nén `WebM/Opus`**: Nén tốc độ bit thấp kèm tạp âm phòng làm suy giảm phổ tần số cao của phụ âm xát tiếng Việt.
2. **Giải pháp huấn luyện trên GPU `RTX 3060` (`14` cấu hình ghim cứng `SHA-256`)**:
   - **`TimestampPreservingWhisperCollator`**: Bảo toàn nghiêm ngặt cặp token `<|0.00|> ... <|t_end|><|endoftext|>` với trần `448` tokens, giảm `5.6×–5.7×` lỗi ký tự trên tập `holdout` mù (`CER` từ `1.7290` xuống `0.3041`).
   - **Tăng cường âm học `PyAV libopus` + Silero VAD 1-Pass (`[-360ms, +260ms]`) + Nội suy trọng số `WiSE-FT`**: Đưa dữ liệu người lớn `CC0-1.0` (`0%` dữ liệu trẻ em, `0` rò rỉ văn bản trên `745` mục đánh giá, `lmHeadMaxAbsDiff = 0.0`) tạo ra **`phowhisper-base-vi-5stage-v4`** ($\alpha^*=0.35$, đạt `90/116 = 77.59%` clean & Opus, `40/77 = 51.95%` holdout, `8/8` nhiễu, `7/7` cặp âm, `P50 = 432 ms`) làm mô hình dự phòng giải mã tự do (`SPEECH_FALLBACK_WHISPER=1`), và **`phowhisper-small-vi-5stage-v3`** ($\alpha^*=0.50$) đạt `97/116` (`83.62%`) clean, `92/116` (`79.31%`) Opus và `248/378` (`65.61%`) trên 5 Bậc.
- **Dẫn chứng**: `scripts/speech_training/train_vietnamese_whisper.py`, `services/speech/engine.py`, [v32-wiseft-asr-benchmark.json](../overnight/20261127/evidence/v32-wiseft-asr-benchmark.json), [v33-phowhisper-small-5stage-wiseft.json](../overnight/20261127/evidence/v33-phowhisper-small-5stage-wiseft.json).

---

## Câu 15 (Thiết kế Sư phạm `/hoc` & `/phu-huynh`): Lộ trình học hằng ngày `/hoc` kết hợp Ôn tập Leitner 5 Hộp, Chuỗi ngày Nhân văn và Hồ sơ `ETHNIC_MINORITY` giải quyết bài toán duy trì thói quen luyện nói tại gia đình như thế nào?

**Trả lời kỹ thuật**:
1. **Duy trì động lực bền vững không gây áp lực điểm số (`/hoc`)**:
   - Mỗi phiên học hằng ngày trên `/hoc` chỉ kéo dài 5–10 phút với **3 nhiệm vụ nhỏ mỗi ngày (Daily Micro-Quests)**, **Gương khẩu hình tại máy RAM-only** (*Gương khẩu hình tại máy — không lưu/gửi hình*), **Gương phản chiếu thính giác giọng tự thân** (`Nghe lại giọng con` & `So sánh chậm 0,8× (Mẫu → Con)`), vòng mini cuối bài ***Ôn lại từ chưa tròn* (`+5 XP`)** và *Giỏ thẻ nhớ lâu* **5 Hộp ôn tập ngắt quãng Leitner (`1 / 2 / 4 / 7 / 14` ngày)**.
   - Cơ chế **Chuỗi ngày Nhân văn (`Humane Streak`)** cấp sẵn khiên bảo lưu tuần (`streakFreezes`) để trẻ nghỉ ốm hoặc bận cuối tuần không bị "mất trắng chuỗi ngày" gây nản chí.
   - Phản hồi sau mỗi lượt thu tô màu trực quan **3 thành phần âm tiết (`Âm đầu · Vần & Âm cuối · Thanh điệu`)** kèm **SVG giải phẫu mặt cắt dọc lưỡi – vòm mềm – môi** (tách bạch rõ âm tắc miệng `-p/-t/-c` đóng kín vòm mềm với âm mũi `-m/-n/-ng` mở vòm mềm, đường nét thanh `hỏi` võng xuống rồi lên `Cả → Cà… a↑` và thanh `ngã` gãy `Sữa → Sựa-á`) thay vì hiển thị điểm `%`.
2. **Thích nghi chuyên biệt cho trẻ dân tộc thiểu số (`ETHNIC_MINORITY`) & Đồng hành Không Màn hình trên `/phu-huynh`**:
   - Khi chọn hồ sơ **`ETHNIC_MINORITY`**, lộ trình `/hoc` tự động đảo ưu tiên sang **6 Thanh điệu Bắc Bộ & Phụ âm cuối khép vần (`-p/-t/-c/-m/-n/-ng`)**, mở **Bước 1 Nghe-Chọn ở tốc độ chậm `0.8×`** và cung cấp **Ghi chú hỗ trợ tiếng mẹ đẻ vùng cao Zero-PII** (*Chung vùng cao phía Bắc*, *Tày – Nùng*, *Thái – Mường*, *H'Mông – Dao* kèm kỹ thuật *"Giữ khẩu hình"* khép âm cuối & cử chỉ tay 6 thanh điệu).
   - Trên `/phu-huynh`, cha mẹ xem biểu đồ **`DailyProgress` 7 ngày (`recentDays` theo `Asia/Ho_Chi_Minh`)**, thẻ tổng kết định tính ***Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu***, thẻ hướng dẫn thực hành ***Gợi ý 5 phút tối nay cùng con*** tích hợp **nghe giọng mẫu miền Bắc `16 kHz` 1 chạm + công tắc chậm `0.8×`**, theo dõi **4 bậc thành thạo tiếng Việt** trên lưới 10 nhóm âm vị, bấm **ghim `1–3` nhóm âm trọng tâm** đồng bộ thẳng sang `/hoc` và `/mua-chu`, nghe chậm **`0.8×`** các lượt `UNCLEAR` và in **Phiếu Tóm tắt Tuần chuẩn A4 gấp đôi hoàn toàn không chứa PII** (`0` biệt danh trẻ, `0` nhãn dân tộc nhạy cảm) để phối hợp an toàn cùng giáo viên.
- **Dẫn chứng**: `apps/web/app/hoc/`, `apps/web/app/phu-huynh/`, `packages/contracts/src/ui-guardrails.ts`, [Hợp đồng tích hợp](../contracts/integration.md).

---

## Câu 16 (Trò chơi 60fps `/mua-chu`, Master Admin CMS 360° & Vận hành Sản xuất Không Demo): Hệ thống đảm bảo hiệu năng 60fps cho trò chơi giọng nói và quản trị an toàn ở môi trường sản xuất HTTPS thực tế như thế nào?

**Trả lời kỹ thuật**:
1. **Tổ hợp 5 Game Giọng nói 60fps Hợp nhất ONNX (`G1..G5`: `/mua-chu` Adaptive `WordRain 2.0`, `/non-la-jump` + 3 Game 4D `G1/G2/G3`)**:
   - Trò chơi **`/mua-chu` (Adaptive `WordRain 2.0`)** dựng trên HTML5 Canvas `60fps`, nạp động thẻ đến hạn ôn tập & nhóm âm ghim từ PostgreSQL (`GET /v1/children/:id/review-queue`), cắt các đoạn giọng nói ngắn `<= 1.5s` gửi về `/pronunciation/quick` (`wav2vec2-vi-north-pron-v2` ONNX `int8`, **`P50 = 46.43 ms`**, `P95 = 51.45 ms`) để bắt nổ tức thì thẻ từ đang rơi và cập nhật hộp Leitner; **`/non-la-jump`** tích hợp cổng đồng ý thu âm bắt buộc + **5 bộ bài cặp tối thiểu đơn âm**; toàn bộ 5 trò chơi áp dụng **trần chống cày điểm phía máy chủ (`<= 150 XP` & `<= 20 phút`/ngày/nguồn kèm giới hạn `60 req/phút`)**.
   - Bộ thu `VoiceTurnRecorder` (`apps/web/app/components/speech-games/voice-turn-recorder.ts`) dùng vòng đệm tiền ghi **`PcmPreRollRingBuffer` `350 ms`** giữ trọn phụ âm đầu, ước lượng cao độ **McLeod Pitch Method (`NSDF 85–520 Hz`)** chuẩn hóa bán âm thích nghi người nói và truyền telemetry qua `useRef` (`0 Hz` React churn khi nghỉ).
2. **Kiến trúc Sản xuất Zero-Demo, Master Admin CMS 360° Truy vấn `O(1)` & HTTPS VPS**:
   - Toàn bộ các tuyến và tài khoản demo/sandbox giả lập (như `/defense-demo`) đã được loại bỏ hoàn toàn (`0` demo endpoints trong `openapi.json`); tài khoản `ADMIN` được khởi tạo an toàn qua CLI `npm run admin:create` kèm xác thực OTP/TOTP 2FA, khóa tạm tài khoản `423 ACCOUNT_LOCKED` (5 lần sai / 15 phút), kiểm định biên nhị phân `RIFF/WAV`, trần luồng Worker `512 KiB` và hàng rào đọc quá hạn `30` ngày toàn diện.
   - Trang `/workspace/admin` hợp nhất quản trị cho 3 vai trò (`PARENT`, `CONTENT_EDITOR`, `ADMIN`), dùng **3 truy vấn SQL gộp `$queryRaw` độ phức tạp `O(1)`** nối chặt theo `c."consentActive" = true AND c."dataEpoch" = a."dataEpoch"` và ghi vết bất biến `AuditEvent` cho mọi lượt nghe lại âm thanh. Hệ thống vận hành trực tuyến qua HTTPS TLS tại **https://speakup.160-250-133-168.sslip.io**.
- **Dẫn chứng**: [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [vps-runbook.md](../ops/vps-runbook.md), `apps/web/app/mua-chu/`, `apps/api/src/platform.ts`.

---

## Câu 17 (Đột phá `wav2vec2-vi-north-pron-v2` ONNX `int8` `DSP v2.1` Đối sánh `PhoWhisper`): Vì sao mô hình Whisper thông thường hay tự "sửa lỗi nói ngọng" (`"lón lá" → "nón lá"`, rơi âm cuối `-t/-c/-ng`), và `wav2vec2-vi-north-pron-v2` đã vượt `PhoWhisper` `+19.05 pp F1` như thế nào?

**Trả lời kỹ thuật**:
1. **Căn nguyên thiên kiến mô hình ngôn ngữ của ASR Seq2Seq (`PhoWhisper`)**:
   - `PhoWhisper` giải mã tự hồi quy trên đơn vị subword BPE có tích hợp mô hình ngôn ngữ ở Decoder: khi người học đọc sai âm vị tạo thành tiếng hiếm hoặc vô nghĩa (`"lón lá"`, `"bắ"` mất âm cuối `-c`, `"xôi"` thay `"sôi"`), xác suất tiên nghiệm ngôn ngữ kéo kết quả chép lời về từ đúng phổ biến. Ngay cả khi ép căn chỉnh 2 ứng viên BPE (`V39/V42 2AFC`, đạt `58.57%` trên `N = 420` mẫu), đơn vị token BPE vẫn gộp chung cả âm đầu – vần – thanh điệu nên không thể tách độc lập từng thành tố cấu âm.
2. **Kiến trúc Chấm Âm vị – Thanh điệu `wav2vec2-vi-north-pron-v2` (`int8` ONNX CTC + GOP + DSP-Fused LLR v2.1 + Viterbi F0 + Child-VTLN)**:
   - Mô hình loại bỏ hoàn toàn Decoder ngôn ngữ mức từ, tinh chỉnh trực tiếp từ `nguyenvulebinh/wav2vec2-base-vietnamese-250h` trên GPU `RTX 3060` (`6.254` mẫu `train`, `75` người đọc độc lập) với **Đầu CTC `48` âm vị Bắc Bộ** (tách riêng 10 âm cuối không bật hơi `-m, -n, -ng, -nh, -p, -t, -c, -ch, -w, -j`) và **Đầu 6 Thanh điệu `NorthernToneHead`** kết hợp vector hai nửa âm tiết `512-D` (bắt hiện tượng nghẹn thanh hầu *creaky voice* của thanh ngã/nặng) cùng **5 đặc trưng quỹ đạo `1D-Viterbi F0`**.
   - Lúc suy luận, bộ chấm áp dụng chuẩn hóa thanh đạo mù mục tiêu **`Child-VTLN` (`ref_f0_hz >= 255 Hz → 232 Hz`, kết hợp bách phân vị thứ `85` của $F_0$ hữu thanh)**, bắc cầu qua điểm khép thanh hầu `1–3` khung `[ʔ]` của thanh `ngã [32ʔ4]` và tính **`Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`** (đảo dấu locus âm cuối trên nguyên âm tròn môi sau & `LPC-8 F3-F2 velar pinch`) cho từng âm vị đối thủ.
3. **Kết quả đối sánh trực diện trên tập kiểm thử đóng băng mù (`126` ca `test_eval.jsonl` & `804` câu `test.jsonl`)**:
   - **`overallMispronunciationF1 = 0.8986`**, vượt xa `PhoWhisper` (`0.7081`) tới **`+19.05 pp`**, **`overallAccuracy = 88.89%`** (so với `62.70%`), kiểm định cặp **McNemar thắng `35 : 2`** (`PER = 9.95%`, `Tone Acc = 91.25%`).
   - Vượt trội trên mọi nhóm lỗi và miền thanh quản: **`l/n F1 = 1.0000`** (`vs 0.8750`), **`tr/ch F1 = 1.0000`** (`vs 0.6667`), **`final_coda F1 = 0.9231`** (`vs 0.6809`, `+24.22 pp`), **`s/x F1 = 0.8571`** (`vs 0.5882`, `+26.89 pp`), **`tone F1 = 0.8163`** (`vs 0.6786`), **`adult_clean F1 = 0.9067`** (`vs 0.7342`), **`child_vtln F1 = 0.8889`** (`vs 0.6829`, `+20.60 pp`), đồng thời kéo tỷ lệ khen nhầm xuống **`falsePraiseRate = 1.59% <= 15%`** (`1/63` ca) ở độ trễ **`P50 = 29.87 ms`**.
- **Dẫn chứng**: [eval-final.md](../ai/eval-final.md), [registry.json](../../models/registry.json), `services/speech/pron/scorer.py`, [v42-latency-and-recognition-benchmark.json](../overnight/20261208/v42-latency-and-recognition-benchmark.json).

---

## Câu 18 (Vật lý Tín hiệu Thu âm Trình duyệt `Lossless 16 kHz PCM FIR`): Vì sao các phụ âm xát tần số cao (`s/x`, `tr/ch`) và âm cuối suy giảm mạnh khi thu qua `MediaRecorder Opus 32 kbps`, và đường ống `Lossless 16 kHz PCM FIR` hiệp đồng với bộ chấm ONNX như thế nào?

**Trả lời kỹ thuật**:
1. **Đo lường suy hao phổ tần cao của Codec Trình duyệt (`N = 630` lượt Ablation)**:
   - Bộ mã hóa mặc định `MediaRecorder WebM/Opus 32 kbps` của trình duyệt làm suy hao trung bình **`-6.780 dB`** năng lượng dải tần cao `4.0–7.6 kHz` — đúng vùng tập trung năng lượng ma sát rối của phụ âm xát răng/quặt lưỡi (`s/x`, `tr/ch`) và xung tắt của phụ âm cuối (`-p/-t/-c`).
   - Hệ thống thu trực tiếp luồng PCM từ WebAudio qua **bộ lọc thông thấp chống răng cưa `17-tap Hann-Windowed Sinc FIR (fc = 7.600 Hz)`** xuất tệp `16 kHz PCM WAV` không nén (`attachWebAudioLosslessWavTap`), phục hồi **`+5.671 dB`** năng lượng dải `4.0–7.6 kHz` (`~3.69×` công suất tuyến tính) và đi thẳng vào bộ giải mã **`Zero-PyAV RIFF PCM16k` (`P50 = 0.341 ms`)**.
2. **Hiệp đồng trực tiếp với đặc trưng DSP vật lý trong `wav2vec2-vi-north-pron-v2`**:
   - Nhờ bảo toàn nguyên vẹn phổ tần số đến sát tần số Nyquist `8.000 Hz` ngay từ micro trình duyệt, các bộ trích xuất đặc trưng vật lý `DSP v2.1` trong `services/speech/pron/scorer.py` — gồm tỷ số năng lượng dải xát **`SBER (4.3–7.8 kHz / 1.7–3.9 kHz)`** phân biệt `/s/` với `/x/`, độ nghiêng phổ bật hơi cho `/tr/–/ch/`, đảo dấu locus âm cuối trên nguyên âm tròn môi sau và `LPC-8 F3-F2 velar pinch` cho `-p/-t/-c/-m/-n/-ng` — nhận được tín hiệu không suy hao, góp phần quyết định đưa **`s/x F1` lên `0.8571`**, **`tr/ch F1` lên `1.0000`** và **`final_coda F1` lên `0.9231`**.
- **Dẫn chứng**: `apps/web/app/components/speech-games/voice-turn-recorder.ts`, `services/speech/pron/scorer.py`, [v40-pcm16k-vs-opus32k-ablation.json](../overnight/20261208/v40-pcm16k-vs-opus32k-ablation.json), [eval-final.md](../ai/eval-final.md).
