# Kịch bản Demo Trực tiếp 5–7 Phút và Phương án Dự phòng (`G6-02` · `v2.6.0`)

Tài liệu này hướng dẫn từng bước thực hiện phần trình diễn trực tiếp (**Live Demo 5–7 phút** trên kiến trúc sản xuất thực tế **`v2.6.0`** — `0` chế độ demo/sandbox, tài khoản `ADMIN` tạo qua `npm run admin:create` và tài khoản Phụ huynh xác minh Email OTP thật) trước Hội đồng Bảo vệ Đồ án, bám sát Mục 12 của [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md), [Thiết kế hệ thống](../architecture/system-design.md) và [Hợp đồng tích hợp](../contracts/integration.md).

---

## 1. Nguyên tắc Vàng trong Buổi Demo

1. **Tuyệt đối không dùng AI giả lập (No Fake AI in Demo)**:
   - Dịch vụ Speech Python (`127.0.0.1:8001`) chạy engine thật `faster-whisper` trên CPU local, không nhận `targetText` hay prompt gợi ý (`promptUsed: false`).
   - Không bật chế độ fake provider trong buổi demo trực tiếp (fake provider chỉ dùng trong các bộ test tiêm lỗi tự động và được gắn nhãn rõ ràng).
2. **Nói rõ nguồn âm thanh ngay trên bục bảo vệ**:
   - Người thuyết trình tuyên bố rõ với Hội đồng: *"Để tuân thủ đạo đức nghiên cứu và bảo vệ dữ liệu trẻ em, phiên demo hôm nay sử dụng hồ sơ kiểm thử tổng hợp và thu âm trực tiếp bằng giọng người lớn của em (hoặc tệp âm thanh người lớn có bản quyền)."*

---

## 2. Phân bổ Thời gian Tổng thể (Tổng: 6 phút 45 giây — 8 Bước Khép Kín)

```mermaid
flowchart LR
    S1["Bước 1 (0:00–0:45): Định vị & Cấp Consent"] --> S2["Bước 2 (0:45–1:30): Gán Chuyên viên & Ghim bài"]
    S2 --> S3["Bước 3 (1:30–2:35): Ghi âm thật & Điểm khích lệ AI"]
    S3 --> S4["Bước 4 (2:35–3:15): Biên chất lượng (Im lặng/Quá ngắn)"]
    S4 --> S5["Bước 5 (3:15–4:10): Báo cáo 14 ngày & Gợi ý có lý do"]
    S5 --> S6["Bước 6 (4:10–5:05): Chuyên viên nghe Audio & ReviewRevision"]
    S6 --> S7["Bước 7 (5:05–6:00): Thu hồi Consent khi Job đang chạy"]
    S7 --> S8["Bước 8 (6:00–6:45): Phòng Thử Giọng Nón Lá & Game G1"]
```

---

## 3. Kịch bản Chi tiết 8 Bước (Step-by-Step Live Script)

### Bước 1 (0:00 – 0:45): Định vị sản phẩm, Tạo hồ sơ & Cấp đồng ý (`AUDIO_PRACTICE`)
- **Màn hình hiển thị**: Cửa sổ Phụ huynh (`http://localhost:3000`).
- **Thao tác**:
  1. Đăng nhập tài khoản Phụ huynh đã xác minh Email OTP thật trên `/workspace` (`0` tài khoản demo giả lập), tạo hồ sơ mới với biệt danh tổng hợp `"Bé Minh"`, nhóm tuổi `"4-6"`.
  2. Thử nhấn tạo phiên luyện khi `consentActive = false` để Hội đồng thấy hệ thống chặn ngay (`CONSENT_REQUIRED` `409`).
  3. Nhấn nút **Cấp đồng ý thu âm (`audio-practice-v1`)** -> chỉ ra `dataEpoch` tăng từ `0` lên `1`.
- **Điểm nhấn với Hội đồng**:
  - Trẻ không tự tạo tài khoản và không tự cấp consent. Mọi thao tác đọc/ghi dữ liệu trẻ đều kiểm tra quyền sở hữu của người giám hộ dưới khóa dòng `ChildProfile FOR UPDATE`.

### Bước 2 (0:45 – 1:30): Gán Chuyên viên (`SpecialistAssignment`) & Ghim bài luyện ưu tiên
- **Màn hình hiển thị**: Chuyển sang tab `/workspace` của Phụ huynh và cửa sổ `/workspace` của Chuyên viên.
- **Thao tác**:
  1. Ở cửa sổ Chuyên viên, ban đầu danh sách hồ sơ trống (hoặc không thấy `"Bé Minh"`).
  2. Ở cửa sổ Phụ huynh (`/workspace`), nhập mã tài khoản của Chuyên viên và nhấn **Cấp quyền chuyên viên (`ACTIVE`)**.
  3. Tải lại cửa sổ Chuyên viên: hồ sơ `"Bé Minh"` xuất hiện. Chuyên viên mở mục **Chỉnh kế hoạch và ghim bài**, chọn bài luyện `"Con mèo"`, bật **Ghim bài ưu tiên (`pinnedExerciseId`)**, nhập lý do `"Ưu tiên luyện gọi tên con vật quen thuộc tuần này"` và lưu `revision 1`.
- **Điểm nhấn với Hội đồng**:
  - Kế hoạch luyện tập lưu theo số thứ tự `revision` nối tiếp kèm `dataEpoch` và chống ghi đè đồng thời (`PLAN_CONFLICT` `409`).

### Bước 3 (1:30 – 2:35): Ghi âm giọng người lớn trực tiếp & Kiểm tra Provenance thật
- **Màn hình hiển thị**: Trang luyện tập Web (`http://localhost:3000`) hoặc ứng dụng Android (`0.4.0`), kèm tab Network/JSON response.
- **Thao tác**:
  1. Nhấn **Tải gợi ý bài**: bài `"Con mèo"` đứng hạng `1` với `reasonCode: "PINNED"`.
  2. Chọn bài, bắt đầu phiên luyện (`PracticeSession` chụp `snapshot` bất biến của bài tập) và nhấn **Ghi âm**, đọc rõ vào microphone.
  3. Khi trạng thái chuyển từ `PENDING_UPLOAD` -> `QUEUED` -> `PROCESSING` -> `COMPLETED`, mở chi tiết kết quả lượt luyện (`AttemptResponse`).
- **Điểm nhấn với Hội đồng**:
  - Trong lúc bé đang luyện trên màn hình chính (`/`), **bảng kết quả được ẩn hoàn toàn theo mặc định** để bé tập trung; khi Phụ huynh bấm 1 chạm vào nút `"Phụ huynh bấm xem AI chấm mấy điểm & Nghe lại"`, giao diện mở ngay **dải 5 sao vàng + điểm khích lệ `10/10 điểm · 5/5 Sao`** kèm bản ghi âm `<audio controls>` nghe lại trực tiếp.
  - Chỉ trực tiếp vào khối `speech.provenance`:
    - `engine`: `"faster-whisper"`, `model`: `"phowhisper-base-vi-5stage-v4"` (1 trong `14` mô hình ghim `SHA-256` trong `services/speech/engine.py`), `language`: `"vi"`, `promptUsed`: **`false`** (dịch vụ Python hoàn toàn không biết đáp án mục tiêu để tránh hallucination).
    - `recognitionConfidence`: **`null`** trên hợp đồng đánh giá thận trọng (không bịa phần trăm độ tự tin khi chưa hiệu chuẩn).
  - Chỉ vào khối `evaluation`: `ruleVersion: "transcript-exact-v1"`, `calibrated: false`, chuẩn hóa Unicode `NFC` giữ nguyên dấu tiếng Việt (không bỏ dấu biến `"con meo"` thành `"con mèo"`).

### Bước 4 (2:35 – 3:15): Thử biên chất lượng âm thanh (`NO_SPEECH` / `TOO_SHORT`) — Không phạt trẻ
- **Màn hình hiển thị**: Trang luyện tập Web.
- **Thao tác**:
  1. Nhấn **Ghi âm** nhưng giữ im lặng hoàn toàn (hoặc dừng ngay dưới `0.4s`).
  2. Quan sát kết quả trả về: `jobStatus: "REJECTED"`, `errorCode: "NO_SPEECH"` (hoặc `"TOO_SHORT"`), `feedbackCode: "RECORD_AGAIN"`, `evaluation: null`.
- **Điểm nhấn với Hội đồng**:
  - Phản hồi trên giao diện là *"Mình ghi âm lại nhé"*, **tuyệt đối không báo là trẻ nói sai** (`NOT_MATCHED`) và **không làm giảm số lượt luyện hợp lệ (`maxAttempts = 3`)** của trẻ trong phiên; đồng thời bị loại trừ khỏi mẫu số báo cáo tiến bộ (`technicalExcluded`).

### Bước 5 (3:15 – 4:10): Xem Báo cáo 14 ngày (`/report`) & Gợi ý có lý do (`/recommendations`)
- **Màn hình hiển thị**: Cổng `/workspace` (và màn hình Nhật ký trên ứng dụng Android `0.4.0`).
- **Thao tác**:
  1. Mở **Báo cáo 14 ngày** (`Asia/Ho_Chi_Minh`): chỉ rõ từng chỉ số (`targetMatch`, `firstAttemptMatch`, `retryRate`, `completedPracticedSessions`) đều hiển thị cả **tử số và mẫu số (`numerator / denominator`)**.
  2. Chỉ vào `totals.technicalExcluded` (đã tăng thêm `1` từ lượt im lặng ở Bước 4, nhưng không làm bẩn `eligibleObservations`).
  3. Chỉ vào trạng thái `practiceCriteria: "INSUFFICIENT_DATA"` (vì chưa đủ tối thiểu 5 quan sát hợp lệ qua 3 phiên trong 14 ngày) và đối tượng `adherence: { value: null, reason: "NO_SCHEDULE_IMPLEMENTED" }` (hoặc `reason: "SCHEDULED_PLAN_SESSIONS"` nếu đã bật mục tiêu số buổi/tuần ở Bước 2).
- **Điểm nhấn với Hội đồng**:
  - Hệ thống không vẽ biểu đồ phần trăm tiến bộ ảo khi mẫu số nhỏ, không dùng LLM tự bịa nhận xét tiến bộ.

### Bước 6 (4:10 – 5:05): Chuyên viên nghe lại Audio qua Proxy bảo vệ & Gửi `ReviewRevision`
- **Màn hình hiển thị**: Cửa sổ Chuyên viên tại `http://localhost:3000/workspace`.
- **Thao tác**:
  1. Chọn lượt luyện `COMPLETED` của `"Bé Minh"`, nhấn nút nghe lại bản ghi âm (stream qua proxy xác thực với `Cache-Control: no-store`, kiểm tra quyền `ACTIVE` và `dataEpoch` ngay tại thời điểm đọc).
  2. Chuyên viên chọn quyết định nhận xét (ví dụ chuyển từ `NEEDS_REVIEW` sang `TARGET_MATCHED` hoặc `NOT_MATCHED`), nhập lý do `"Nghe rõ âm đầu và thanh điệu phù hợp mục tiêu bài luyện"` và nhấn **Lưu nhận xét (`revision 1`)**.
- **Điểm nhấn với Hội đồng**:
  - Mở lịch sử `reviews`: bản ghi `automaticEvaluation` ban đầu **vẫn được giữ nguyên vẹn**, trong khi `effectiveDecision` và báo cáo `/report` tự động cập nhật theo `ReviewRevision` mới nhất mà không cộng trùng (`double-count`) số lượt luyện.

### Bước 7 (5:05 – 6:00): Thu hồi đồng ý (`Revoke Consent`) ngay khi Job đang chạy — Hàng rào `dataEpoch`
- **Màn hình hiển thị**: Chia đôi màn hình: Cửa sổ Phụ huynh (bên trái) và Cửa sổ Chuyên viên + Terminal Worker (bên phải).
- **Thao tác**:
  1. Ở cửa sổ Phụ huynh, gửi một bản ghi âm mới (trạng thái `QUEUED` / `PROCESSING` trên worker).
  2. Ngay khi worker đang xử lý, Phụ huynh nhấn **Thu hồi đồng ý (`Revoke Consent`)**.
  3. Quan sát kết quả tức thì:
     - `dataEpoch` tăng lên `2`, `consentActive = false`, trạng thái `cleanup: "PENDING_VERIFICATION"`.
     - Worker hoàn tất inference muộn nhưng khi gọi `finalize()` dưới khóa `ChildProfile FOR UPDATE`, giao dịch phát hiện `child.dataEpoch !== attempt.dataEpoch` nên **hủy bỏ kết quả (`discarded`)**, không ghi transcript/evaluation vào DB.
     - Ở cửa sổ Chuyên viên, nhấn tải lại báo cáo/review -> bị từ chối ngay lập tức và giao diện xóa sạch dữ liệu trên màn hình.
     - Dispatcher chạy `CleanupTask`: xóa object trên S3Proxy và xác nhận `HEAD 404`.

### Bước 8 (6:00 – 6:45): Lộ trình `/hoc`, 5 Game Giọng Nói Hợp Nhất ONNX (`G1..G5`), `/phu-huynh` & Phòng Thu Mẫu `/quan-tri/thu-mau`
- **Màn hình hiển thị**: Chuyển sang `/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau`, không gian Quản trị viên Tổng `/workspace/admin` và `/voice-lab`.
- **Thao tác**:
  1. Mở **`/hoc` & 5 Game Giọng nói Hợp nhất ONNX (`wav2vec2-vi-north-pron-v2` `int8`, `P50 = 29,87 ms` / `46,43 ms`)**: thử nhanh `/mua-chu` (Adaptive `WordRain 2.0`), **`G1` Phi Đội Nón Lá 4D**, **`G2` Vườn Pha Lê 6 Thanh** (`MPM/NSDF 85–520 Hz`), **`G3` Truyện Kể Tương Tác 4D** và bấm **So sánh chậm `0,8×` (`Mẫu → Con`)**.
  2. Trên **`/phu-huynh`** (`0` `%`): xem thẻ tổng kết *Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu*, bấm **nghe giọng mẫu miền Bắc `16 kHz` 1 chạm + chuyển công tắc chậm `0,8×`** ngay trên thẻ *Gợi ý 5 phút tối nay cùng con*, ghim `1–3` nhóm âm và mở Phiếu in tuần A4 gấp đôi không PII.
  3. Chuyển nhanh sang **`/quan-tri/thu-mau` & Master Admin CMS Tổng 360° (`/workspace/admin`, tinh gọn 3 vai trò `PARENT`, `CONTENT_EDITOR`, `ADMIN`)**: bật tự chuyển cặp / lọc người đọc + lọc cặp từ chưa thu + nghe giọng mẫu miền Bắc + xem Auto-QC `16 kHz` PCM & xuất gói `60/20/20`, mở hồ sơ 360° của bé (truy vấn gộp `O(1)` bảo toàn `dataEpoch` & hàng rào đọc 30 ngày) và kiểm tra `/voice-lab` (`8` nhóm âm vị).

---

## 4. Phương án Dự phòng Kỹ thuật (Contingency Plans B1 & B2)

Trong trường hợp môi trường âm thanh tại phòng bảo vệ gặp sự cố khách quan, áp dụng theo thứ tự ưu tiên sau (cam kết **không bao giờ dùng fake transcript**):

### Phương án B1 — Lỗi Microphone phần cứng hoặc phòng bảo vệ quá ồn (Hardware Mic Failure)
- **Khi nào kích hoạt**: Microphone của máy tính/điện thoại bị lỗi driver tại chỗ hoặc tiếng ồn hội trường làm mọi bản thu trực tiếp rơi vào `CLIPPED` / `NO_SPEECH`.
- **Cách thực hiện**:
  1. Thông báo rõ với Hội đồng chuyển sang dùng tệp âm thanh giọng người lớn có bản quyền đã chuẩn bị sẵn.
  2. Chạy luồng trình duyệt với cờ virtual media stream của Chromium (tương tự `npm run test:web:audio`) hoặc đẩy trực tiếp tệp WAV/WebM người lớn đó qua đúng giao diện `PUT /v1/attempts/:id/audio`.
  3. Toàn bộ pipeline phía sau (**S3Proxy -> Redis BullMQ -> Node Worker -> FastAPI `faster-whisper` -> PostgreSQL -> UI**) vẫn chạy trực tiếp 100% trước mặt Hội đồng.

### Phương án B2 — Sự cố máy chiếu, mất nguồn hoặc xung đột cổng cục bộ (Full Video + Evidence Inspection)
- **Khi nào kích hoạt**: Máy tính gặp sự cố hệ điều hành đột xuất hoặc thời gian hỏi đáp bị rút ngắn theo yêu cầu của Chủ tịch Hội đồng.
- **Cách thực hiện**:
  1. Phát video ghi màn hình phiên chạy thật (không cắt ghép) của đủ 8 bước trên, đối chiếu trực tiếp với các tệp bằng chứng JSON có đóng dấu thời gian và mã băm trong kho:
     - Luồng ASR thật từ đầu đến cuối: [live-integration.json](../evidence/live-integration.json), [web-audio.json](../evidence/web-audio.json), [speech-http.json](../evidence/speech-http.json).
     - Hàng rào thu hồi đồng ý và đua đồng thời: [privacy-races.json](../evidence/privacy-races.json).
     - Vòng đời phiên và hạn mức lỗi kỹ thuật: [session-lifecycle.json](../evidence/session-lifecycle.json).
     - Chuyên viên nhận xét và báo cáo 14 ngày: [specialist-review.json](../evidence/specialist-review.json), [workspace-web.json](../evidence/workspace-web.json).
     - Gợi ý bài luyện có lý do và ứng dụng Android `0.4.0`: [recommendations.json](../evidence/recommendations.json), [android-smoke.json](../evidence/android-smoke.json).
