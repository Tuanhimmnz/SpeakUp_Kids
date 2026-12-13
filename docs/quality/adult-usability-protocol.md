# Quy trình Kiểm thử Khả dụng Người lớn và Trợ năng (Adult Usability & Accessibility Protocol)

Tài liệu này định nghĩa giao thức thực thi và tiêu chí nghiệm thu cho nhiệm vụ `G5-03` (Usability và Accessibility), đáp ứng các yêu cầu `R-07`, `R-11` và `R-14` trong [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md), [Chiến lược kiểm thử](test-strategy.md), [Truy vết yêu cầu](traceability.md) và [Bảng trạng thái Backlog](../plan/backlog.md).

---

## 1. Phân định Đạo đức: Kiểm thử Khả dụng Người lớn vs. Pilot Trẻ em

> [!IMPORTANT]
> **Ranh giới đạo đức bắt buộc của đồ án SpeakUp Kids**:
> Hệ thống là công cụ giáo dục hỗ trợ luyện nói tiếng Việt dưới sự điều phối trực tiếp của người giám hộ (`PARENT`) và chuyên viên (`SPECIALIST`). Trong phạm vi đồ án tốt nghiệp này:
> 1. **Chỉ thực hiện kiểm thử khả dụng với Người lớn (Adult Usability Testing)**: Người tham gia đóng vai Phụ huynh và Chuyên viên, thao tác trên tài khoản kiểm thử tổng hợp (`synthetic profiles`) và chỉ sử dụng **giọng nói người lớn tình nguyện hoặc tệp âm thanh người lớn có bản quyền** để thử luồng ghi âm.
> 2. **Pilot trên trẻ em thật được giữ ở trạng thái `NOT_VERIFIED`**: Không tuyển chọn trẻ em, không thu thập giọng nói trẻ em thật và không suy diễn kết quả khả dụng giao diện của người lớn thành hiệu quả học tập hay độ chính xác lâm sàng trên trẻ em.

| Tiêu chí đối chiếu | Kiểm thử khả dụng Người lớn (`G5-03` — Trong phạm vi) | Pilot / Nghiên cứu với Trẻ em (`NOT_VERIFIED` — Ngoài phạm vi đồ án) |
|---|---|---|
| **Đối tượng tham gia** | Người lớn (đóng vai Phụ huynh / Người giám hộ và Giáo viên / Chuyên viên). | Trẻ em 4–8 tuổi cùng phụ huynh dưới sự giám sát của hội đồng đạo đức / chuyên môn. |
| **Nguồn dữ liệu âm thanh** | Giọng người lớn đọc mẫu từ/cụm từ tiếng Việt hoặc fixture WAV người lớn có bản quyền. | Giọng trẻ em thật có quy trình đồng ý pháp lý và bảo vệ dữ liệu riêng biệt. |
| **Mục tiêu đo lường** | Độ rõ ràng của luồng cấp consent, ghi âm, xem báo cáo 14 ngày, giải thích gợi ý, gán quyền chuyên viên, nghe lại và nhận xét; trợ năng bàn phím/vùng chạm. | Độ chính xác ASR trên giọng trẻ (`WER`/`CER` trẻ em) và mức độ duy trì hứng thú của trẻ. |
| **Cách công bố trong báo cáo** | Ghi rõ nguồn người tham gia (hoặc kiểm tra tự động + walkthrough kỹ thuật) trong `` `docs/evidence/usability-adult.json` ``. | Ghi rõ trạng thái `NOT_VERIFIED` trong [Truy vết yêu cầu](traceability.md). |

---

## 2. Năm (05) Kịch bản Tác vụ Chuẩn cho Người lớn (Standard Adult Task Scenarios)

Mỗi phiên đánh giá khả dụng yêu cầu người thực hiện hoàn thành 5 kịch bản cốt lõi theo đúng luồng nghiệp vụ từ đầu đến cuối trên giao diện Web (`http://localhost:3000` và `http://localhost:3000/workspace`) cũng như đối chiếu trên ứng dụng Android Native (`0.4.0`):

### Kịch bản T1 — Đăng ký tài khoản Phụ huynh, Tạo hồ sơ trẻ & Cấp đồng ý (`AUDIO_PRACTICE`)
- **Vai trò**: Phụ huynh (`PARENT`).
- **Mục tiêu tác vụ**: Đăng ký/đăng nhập, tạo hồ sơ luyện tập mới với biệt danh tổng hợp (không dùng họ tên thật của trẻ), chọn nhóm tuổi (`4-6` hoặc `7-8`), đọc thông tin minh bạch về quyền riêng tư và nhấn cấp đồng ý thu âm (`version: "audio-practice-v1"`).
- **Tiêu chí hoàn thành (Success Criteria)**:
  - Hệ thống chặn mọi thao tác tạo phiên/ghi âm khi `consentActive = false` và hiển thị thông báo hướng dẫn rõ ràng.
  - Sau khi cấp consent, `dataEpoch` tăng lên `1` và trạng thái đồng ý hiển thị minh bạch trên màn hình.
  - Không có thao tác nào cho phép trẻ tự tạo tài khoản hoặc tự bật consent.

### Kịch bản T2 — Chọn bài luyện từ danh sách Gợi ý, Ghi âm giọng người lớn & Nhận phản hồi thận trọng
- **Vai trò**: Phụ huynh mở phiên luyện tập cùng trẻ (dùng giọng người lớn để kiểm thử).
- **Mục tiêu tác vụ**: Xem danh sách gợi ý bài luyện (`practice-recommendation-v1`), đọc lý do gợi ý (ví dụ: `COLD_START` — theo kế hoạch đã chọn, hoặc `PINNED` — bài được chuyên viên ghim), chọn bài, thực hiện một lượt ghi âm rõ ràng và một lượt ghi âm lỗi kỹ thuật (im lặng hoặc quá ngắn).
- **Tiêu chí hoàn thành (Success Criteria)**:
  - Người dùng nhận biết rõ trạng thái microphone (`RECORDING`, `UPLOADING`, `WAITING`, `FEEDBACK`).
  - Với bản ghi âm hợp lệ: hiển thị phản hồi khích lệ trung tính (*"Mình đã nghe được"* hoặc *"Người lớn có thể xem giúp"*), hiển thị transcript gốc, `recognitionConfidence` (có thể `null`) và nhãn `calibrated: false`.
  - Với bản ghi âm im lặng/quá ngắn (`NO_SPEECH` / `TOO_SHORT`): hiển thị `RECORD_AGAIN` (*"Mình ghi âm lại nhé"*), **không trừ lượt luyện hợp lệ (`maxAttempts`)** và không báo là trẻ nói sai.

### Kịch bản T3 — Gán Chuyên viên (`SpecialistAssignment`) & Cập nhật Kế hoạch / Ghim bài luyện
- **Vai trò**: Phụ huynh phối hợp cùng Chuyên viên trên cổng `/workspace`.
- **Mục tiêu tác vụ**: Phụ huynh cấp quyền `ACTIVE` cho mã tài khoản chuyên viên trên hồ sơ đã có consent; sau đó Phụ huynh hoặc Chuyên viên chọn danh sách bài luyện (1–12 bài), ghim một bài ưu tiên (`pinnedExerciseId`) và nhập lý do cập nhật kế hoạch (10–500 ký tự).
- **Tiêu chí hoàn thành (Success Criteria)**:
  - Chuyên viên chỉ nhìn thấy hồ sơ sau khi được gán `ACTIVE`.
  - Khi lưu kế hoạch, hệ thống tạo `PracticePlanRevision` mới (tăng `revision` tuần tự); nếu hai tab lưu trùng `revision` với nội dung khác nhau, hệ thống cảnh báo `PLAN_CONFLICT` (`409`) và yêu cầu tải lại thay vì ghi đè mất dữ liệu.

### Kịch bản T4 — Chuyên viên nghe lại bản ghi âm qua Proxy bảo vệ & Gửi `ReviewRevision`
- **Vai trò**: Chuyên viên (`SPECIALIST` có assignment `ACTIVE`).
- **Mục tiêu tác vụ**: Mở lịch sử lượt luyện `COMPLETED` trong `/workspace`, nhấn nút nghe lại bản ghi âm của lượt luyện (qua route proxy có xác thực), đối chiếu với `targetText` và `automaticEvaluation`, sau đó gửi quyết định nhận xét (`TARGET_MATCHED`, `NOT_MATCHED` hoặc `NEEDS_REVIEW`) kèm lý do chuyên môn (10–500 ký tự).
- **Tiêu chí hoàn thành (Success Criteria)**:
  - Trình phát âm thanh không tự động phát (`autoplay = false`), không lộ URL lưu trữ tĩnh hay presigned URL dài hạn.
  - Bản ghi `ReviewRevision` mới được lưu bất biến, **giữ nguyên `automaticEvaluation` gốc** để đảm bảo kiểm toán (auditability), đồng thời cập nhật `effectiveDecision` ngay trên giao diện.
  - Hệ thống từ chối nhận xét trên các lượt lỗi kỹ thuật (`REVIEW_NOT_ALLOWED` `409`).

### Kịch bản T5 — Xem Báo cáo Tiến bộ 14 ngày (`/report`) & Thu hồi đồng ý (`Revoke Consent`)
- **Vai trò**: Phụ huynh (`PARENT`).
- **Mục tiêu tác vụ**: Xem báo cáo 14 ngày theo múi giờ địa phương (`Asia/Ho_Chi_Minh`), kiểm tra cách hiển thị tử số/mẫu số của từng chỉ số, sau đó thực hiện thu hồi đồng ý (`granted = false`) và quan sát hiệu lực tức thì trên cả màn hình Phụ huynh lẫn Chuyên viên.
- **Tiêu chí hoàn thành (Success Criteria)**:
  - Người dùng hiểu được các con số hiển thị đều kèm tử số/mẫu số (`numerator / denominator`) hoặc `INSUFFICIENT_DATA` / `null` khi mẫu số bằng `0` (xem [Định nghĩa Metrics](../architecture/metrics.md)).
  - Ngay sau khi nhấn thu hồi đồng ý: `dataEpoch` tăng lên, chuyên viên mất quyền truy cập ngay lập tức (UI `/workspace` xóa sạch dữ liệu báo cáo/review của hồ sơ đó), và các bản ghi âm/transcript/lý do review bị đưa vào hàng đợi dọn dẹp.

---

## 3. Tiêu chí Kiểm tra Tự động: Bàn phím, Vùng chạm và Ngôn ngữ Không phán xét

Ngoài quan sát trên người dùng, hệ thống áp dụng các bài kiểm tra tự động bằng Playwright Chromium (`1320x900` desktop và `390x844` mobile viewport) và kiểm tra tĩnh trên giao diện để bảo vệ các bất biến khả dụng/đạo đức:

### 3.1. Điều hướng bàn phím (`Tab` Focus Order & Keyboard Accessibility)
- Mọi phần tử tương tác chính trên trang luyện tập (`/`) và cổng chuyên viên (`/workspace`) — bao gồm nút Đăng nhập, Tạo hồ sơ, Cấp/Thu hồi đồng ý, Chọn bài, Ghi âm/Dừng, Lưu kế hoạch và Gửi nhận xét — phải là phần tử HTML chuẩn (`<button>`, `<input>`, `<select>`, `<textarea>`) có thể tiếp cận tuần tự bằng phím `Tab` và kích hoạt bằng `Enter` / `Space`.
- Mọi trường nhập liệu (`input`, `select`, `textarea`) phải gắn nhãn truy cập hợp lệ (`<label>` hoặc `aria-label`) để trình đọc màn hình và bộ định vị truy cập (`getByRole`, `getByLabel`) nhận diện chính xác, không có nút rỗng hay bẫy bàn phím (keyboard trap).

### 3.2. Kích thước vùng chạm (Touch Target Sizing) và Bố cục Đáp ứng (Responsive Layout)
- Trên cả khung nhìn di động (`390px`) và ứng dụng Android Native (`0.4.0`), các nút thao tác chính (đặc biệt là nút **Ghi âm / Dừng ghi âm**, **Chọn bài**, **Cấp / Thu hồi đồng ý**) phải có chiều cao vùng chạm tối thiểu đạt ngưỡng dễ bấm (`>= 40px–44px`), có khoảng cách tách biệt rõ ràng để tránh bấm nhầm giữa *"Thu hồi đồng ý"* và *"Ghi âm"*.
- Không xảy ra tràn ngang (`horizontal overflow`: `documentElement.scrollWidth <= window.innerWidth`) ở cả khung nhìn `1320px` và `390px`.

### 3.3. Ngôn ngữ Phản hồi Không phán xét (Non-Judgmental Feedback Invariants)
Giao diện người dùng (Web và Mobile) bị kiểm tra nghiêm ngặt bởi bộ quy tắc từ vựng đạo đức:
1. **Cấm hiển thị phần trăm phát âm đúng**: Không bao giờ biến đổi `recognitionConfidence` hoặc tỷ lệ `targetMatch` thành thông điệp kiểu *"Bé phát âm chuẩn 85%"* hay *"Điểm phát âm: 8/10"*.
2. **Cấm đổ lỗi kỹ thuật cho trẻ**: Khi xảy ra `NO_SPEECH`, `TOO_QUIET`, `CLIPPED`, `INVALID_AUDIO`, `MODEL_TIMEOUT` hoặc `SPEECH_UNAVAILABLE`, giao diện chỉ được hiển thị hướng dẫn kỹ thuật thân thiện (*"Mình ghi âm lại nhé"*, *"Hệ thống đang bận, người lớn thử lại sau nhé"*), tuyệt đối không hiển thị *"Sai rồi"* hay *"Bé đọc chưa đúng"*.
3. **Hiển thị rõ tính chất chưa hiệu chuẩn (`uncalibrated`)**: Ở chế độ xem của người lớn, luôn hiển thị rõ quy tắc `transcript-exact-v1` chỉ là kết quả so khớp văn bản nhận dạng (giữ nguyên dấu tiếng Việt NFC), không phải kết luận lâm sàng.

---

## 4. Thang đo SUS (System Usability Scale) 10 câu hỏi cho Người lớn

Khi thực hiện phiên đánh giá khả dụng với người lớn tình nguyện (chấm điểm từ `1 = Hoàn toàn không đồng ý` đến `5 = Hoàn toàn đồng ý`), sử dụng bộ 10 câu hỏi SUS chuẩn đã Việt hóa cho ngữ cảnh SpeakUp Kids:

| STT | Câu hỏi đánh giá (1 = Hoàn toàn không đồng ý ... 5 = Hoàn toàn đồng ý) | Nhóm câu |
|---|---|---|
| 1 | Tôi nghĩ mình sẽ muốn sử dụng hệ thống này thường xuyên để tổ chức việc luyện nói tại nhà / theo dõi hồ sơ. | Lẻ (+) |
| 2 | Tôi thấy hệ thống này phức tạp một cách không cần thiết. | Chẵn (-) |
| 3 | Tôi thấy hệ thống dễ sử dụng trong cả luồng cấp đồng ý, ghi âm và xem báo cáo. | Lẻ (+) |
| 4 | Tôi nghĩ mình sẽ cần sự hỗ trợ của một người am hiểu kỹ thuật để có thể sử dụng hệ thống này. | Chẵn (-) |
| 5 | Tôi thấy các chức năng (gợi ý bài, kế hoạch luyện, ghi âm, nhận xét chuyên viên) được tích hợp rất mạch lạc. | Lẻ (+) |
| 6 | Tôi nghĩ có quá nhiều sự thiếu nhất quán trong cách hiển thị trạng thái và số liệu của hệ thống. | Chẵn (-) |
| 7 | Tôi hình dung hầu hết phụ huynh và giáo viên sẽ học cách sử dụng hệ thống này rất nhanh. | Lẻ (+) |
| 8 | Tôi thấy hệ thống rất rườm rà và gây lúng túng khi thao tác. | Chẵn (-) |
| 9 | Tôi cảm thấy tự tin và yên tâm về quyền kiểm soát dữ liệu (cấp/thu hồi đồng ý) khi sử dụng hệ thống. | Lẻ (+) |
| 10 | Tôi đã phải tìm hiểu rất nhiều thứ trước khi có thể bắt đầu thực hiện phiên luyện tập đầu tiên. | Chẵn (-) |

**Công thức tính điểm SUS**:
$$\text{SUS} = 2.5 \times \left( \sum_{i \in \{1,3,5,7,9\}} (S_i - 1) + \sum_{j \in \{2,4,6,8,10\}} (5 - S_j) \right) \in [0, 100]$$
- Ngưỡng tham chiếu chấp nhận được cho công cụ MVP: $\text{SUS} \ge 68$, tỷ lệ hoàn thành 5 kịch bản tác vụ (Task Completion Rate) đạt $100\%$ và $0$ lỗi hiểu nhầm số liệu kỹ thuật thành chẩn đoán y khoa.

---

## 5. Quy tắc Ghi nhận Bằng chứng Trung thực trong `docs/evidence/usability-adult.json`

Mọi kết quả kiểm chứng thuộc `G5-03` được ghi vào tệp `` `docs/evidence/usability-adult.json` `` (cùng các bằng chứng trình duyệt liên quan đã có tại [web-audio.json](../evidence/web-audio.json), [workspace-web.json](../evidence/workspace-web.json), [recommendations-web.json](../evidence/recommendations-web.json) và [android-smoke.json](../evidence/android-smoke.json)) theo nguyên tắc trung thực tuyệt đối:

1. **Phân biệt Kiểm tra tự động (Automated Accessibility/Task Walkthrough) và Khảo sát người thật (Human Adult Evaluators)**:
   - Nếu tệp `` `docs/evidence/usability-adult.json` `` được sinh từ kịch bản kiểm tra tự động bằng Playwright/Node (kiểm tra đủ 5 luồng tác vụ T1–T5, thứ tự `Tab`, kích thước nút bấm, không tràn khung nhìn, và kiểm tra từ vựng không phán xét), trường `"evaluationMode"` phải ghi rõ `"AUTOMATED_TASK_AND_A11Y_VERIFICATION"` và `"humanSusParticipants": 0` (hoặc `null`), **tuyệt đối không tự điền điểm SUS giả lập của người dùng ảo**.
   - Chỉ khi người thực hiện đồ án tổ chức phiên đánh giá với người lớn thật và nhập kết quả khảo sát thực tế, trường `"humanSusParticipants"` mới ghi số người thật ($N \ge 1$) kèm điểm SUS từng phiếu ẩn danh.
2. **Bảo vệ dữ liệu cá nhân trong bằng chứng**:
   - Không ghi tên thật, email cá nhân hay giọng nói chưa xin phép của người tham gia vào `` `docs/evidence/usability-adult.json` ``; chỉ dùng mã định danh ẩn danh (`adult-evaluator-01`, `adult-evaluator-02`, ...).
   - Luôn giữ trường `"childPilotStatus": "NOT_VERIFIED"` để khẳng định bằng chứng này không thay thế kiểm thử trên trẻ em.
