# Kịch Bản Trình Diễn Trực Tiếp 5–7 Phút và Phương Án Dự Phòng (`v3.1.0`)

Tài liệu này hướng dẫn từng bước thực hiện phần trình diễn trực tiếp (**5–7 phút**) trước Hội đồng Chấm Đồ án Tốt nghiệp trên hệ thống **SpeakUp Kids** đang vận hành thật tại địa chỉ cục bộ **`http://localhost:3100`** (hoặc máy chủ trực tuyến dự phòng **`https://speakup.160-250-133-168.sslip.io`**), bao phủ trọn vẹn 5 luồng nghiệp vụ cốt lõi và đối chiếu khớp 100% với giao diện hiện hành.

---

## 1. Nguyên Tắc Trình Diễn Trước Hội Đồng

1. **Vận hành mô hình thật, không dùng kết quả chấm giả lập**:
   - Toàn bộ lượt thu âm đi qua đường ống thật: trình duyệt thu `16 kHz PCM WAV` qua bộ lọc `17-tap Sinc FIR` → dịch vụ máy chủ NestJS (`:4000`) kiểm tra đồng thuận và hạn mức → dịch vụ xử lý tiếng nói Python (`127.0.0.1:8001`) suy luận trực tiếp trên mô hình âm vị miền Bắc **`wav2vec2-vi-north-pron-v2` (`int8` ONNX)** (và nhánh dự phòng `PhoWhisper` với `promptUsed: false`).
   - Hệ thống không có bất kỳ đường dẫn bỏ qua xác thực nào trong `openapi.json` (`98` thao tác chuẩn); việc đăng nhập nhanh trên máy cục bộ sử dụng 3 tài khoản mẫu `@speakup.local` được tạo qua quy trình băm mật khẩu `scrypt` và xác thực OTP thật bởi `scripts/seed-demo-accounts.ts` (thông tin đăng nhập cục bộ in tại `.local/demo-accounts.md`).
2. **Tuyên bố rõ nguồn âm thanh để đảm bảo đạo đức nghiên cứu**:
   - Ngay đầu phần trình diễn, sinh viên trình bày ngắn gọn với Hội đồng: *"Để tuân thủ đạo đức nghiên cứu và Điều 24 Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 đối với trẻ em, phần trình diễn hôm nay sử dụng hồ sơ mẫu tổng hợp và thu âm trực tiếp bằng giọng người lớn của em trên microphone tại hội trường."*

---

## 2. Phân Bổ Thời Gian Tổng Thể (6 Phút 45 Giây — 5 Chặng Khép Kín)

```mermaid
flowchart LR
    S1["Chặng 1 (0:00–1:15): Trang chủ, /voice-lab & Đăng nhập + Khôi phục phiên F5"] --> S2["Chặng 2 (1:15–2:25): Tạo hồ sơ bé & Hàng rào đồng thuận hai tầng dataEpoch"]
    S2 --> S3["Chặng 3 (2:25–4:15): Lộ trình /hoc (Gương RAM, Chấm 3 phần, Leitner) & /mua-chu"]
    S3 --> S4["Chặng 4 (4:15–5:30): Góc /phu-huynh (0%, Thẻ 5 phút, Phiếu A4) & Chuyên viên"]
    S4 --> S5["Chặng 5 (5:30–6:45): Quản trị OTP 2 lớp duyệt học liệu -> /library & /quan-tri/thu-mau"]
```

### 2.1. Chế độ trình diễn trọng tâm `7 phút` cho Kỳ kiểm tra tiến độ `50–60%` (`11–15/01/2027`)

Khi trình bày tại đợt kiểm tra tiến độ giữa kỳ của Khoa CNTT hoặc buổi làm việc trực tiếp với Giảng viên hướng dẫn (chi tiết tại [progress-check-2027-01.md](progress-check-2027-01.md) và [advisor-meeting-brief.md](advisor-meeting-brief.md)), sinh viên ưu tiên nhấn sâu luồng **phát hiện và theo dõi lỗi phát âm miền Bắc (`l/n`, `s/x`, `tr/ch`, `hỏi/ngã`, âm cuối)** theo thứ tự tinh gọn:
1. **`0:00 – 1:30` (`/voice-lab`)**: Thu trực tiếp cặp *"nón lá"* (chuẩn) và *"lón lá"* (cố ý lẫn `n → l`) cùng một cặp âm cuối (`-t/-c`) để chứng minh `wav2vec2-vi-north-pron-v2` (`int8` ONNX, `~30 ms`) bắt trúng vị trí âm đầu/vần thay vì tự sửa hộ như mô hình chép lời mức từ.
2. **`1:30 – 3:00` (Đăng nhập + `F5` + `/hoc`)**: Kiểm chứng khôi phục phiên cookie `HttpOnly` (`0` khóa Web Storage), mở gương khẩu hình cục bộ trong RAM, nghe đối chiếu chậm `0,8×` (`Mẫu → Con`) và quan sát thẻ từ đi vào hộp ôn tập Leitner.
3. **`3:00 – 4:15` (`/mua-chu`)**: Chơi trực tiếp 1 lượt bắt từ rơi bằng giọng nói thật ở 60 khung hình/giây qua `/pronunciation-quick` (`P50 = 46,43 ms`).
4. **`4:15 – 5:45` (`/phu-huynh`)**: Chỉ rõ thẻ theo dõi tuần cặp `L/N`, thẻ *Gợi ý 5 phút tối nay cùng con* và bản xem in **Phiếu theo dõi tuần A4** diễn đạt theo khung âm ngữ học **`PCC-S` / `PCC-D`** (rèn chuẩn phát âm – chính tả học đường, tôn trọng phương ngữ Bắc Bộ, `0` ký hiệu `%`, `0` nhãn bệnh lý) cùng hàng rào đồng thuận `dataEpoch`.
5. **`5:45 – 7:00` (`/workspace/specialist` & `/quan-tri/thu-mau`)**: Điểm nhanh báo cáo 14 ngày của chuyên viên và phòng thu mẫu bất giao người đọc `60/20/20` sẵn sàng cho giai đoạn thu mẫu hợp pháp tiếp theo.

---

## 3. Kịch Bản Thao Tác Chi Tiết Từng Chặng

### Chặng 1 (`0:00 – 1:15`): Trải nghiệm thử nhanh, Phòng thử giọng `/voice-lab` và Xác thực khôi phục phiên `F5`

- **Màn hình hiển thị**: Mở trình duyệt tại `http://localhost:3100` và `http://localhost:3100/voice-lab`.
- **Thao tác trực tiếp**:
  1. Trên trang chủ (`/`), bấm công tắc nghe chậm **`0,8× / 1,0×`** ở khung dùng thử nhanh để Hội đồng nghe rõ sự bảo toàn cao độ giọng mẫu miền Bắc (`preservesPitch = true`).
  2. Chuyển sang **`/voice-lab`**: chọn cặp đối lập `l / n` (*"nón lá"*), quan sát mô hình mặt cắt dọc thanh đạo 10 nhóm âm vị (`SagittalVocalTractCoach`), bấm thu âm trực tiếp và xem huy hiệu kết quả 3 thành phần âm tiết hiển thị nhãn chính tả học đường thân thiện (`âm mở`, `đ`, `ph`, `ai` — không lộ mã kỹ thuật thô).
  3. Mở **`/workspace`** (hoặc `/workspace/guardian`), đăng nhập tài khoản phụ huynh mẫu `phuhuynh@speakup.local` (hoặc bấm đăng ký nhanh tài khoản mới và mở hộp thư cục bộ `http://127.0.0.1:8025` để lấy mã OTP 6 chữ số).
  4. Ngay sau khi đăng nhập thành công, **nhấn phím `F5` tải lại trang** và mở thẻ Application trong DevTools trình duyệt.
- **Điểm nhấn chỉ rõ cho Hội đồng**:
  - Phiên đăng nhập được giữ nguyên liền mạch qua `F5` nhờ cookie `HttpOnly` làm mới phiên vào bộ nhớ RAM, trong khi `localStorage` và `sessionStorage` có **`0` khóa lưu trữ** để chống đánh cắp khóa phiên.

### Chặng 2 (`1:15 – 2:25`): Hồ sơ trẻ em, Cổng khóa phụ huynh và Hàng rào đồng thuận `dataEpoch`

- **Màn hình hiển thị**: Trang chủ khi đã đăng nhập (`/`) và Góc Phụ huynh (`http://localhost:3100/phu-huynh`).
- **Thao tác trực tiếp**:
  1. Trên màn hình luyện tập của trẻ tại `/`, chỉ cho Hội đồng thấy giao diện của bé chỉ có một nhiệm vụ tập trung, **không có ký hiệu `%` và không lộ điểm số/văn bản chép lời** khi chưa mở khóa cổng phụ huynh (`ParentGateModal`).
  2. Chuyển sang **`/phu-huynh`**: tạo nhanh một hồ sơ thử nghiệm mới (hoặc tắt công tắc đồng ý thu âm trên hồ sơ thử) với hộp kiểm đồng ý mặc định bỏ trống (`false`). Thử gửi yêu cầu thu âm khi `consentActive = false` để thấy hệ thống chặn ngay với mã `409 CONSENT_REQUIRED`.
  3. Tích chọn chủ động hộp kiểm đồng ý của người giám hộ để kích hoạt thu âm (với hồ sơ nhóm tuổi `7-8`, chỉ ra thêm thẻ hỏi ý kiến đồng thuận riêng của trẻ theo Luật Trẻ em `102/2016/QH13`), sau đó chọn lại hồ sơ có sẵn lịch sử **`Bé Minh An`**.
- **Điểm nhấn chỉ rõ cho Hội đồng**:
  - Mọi thao tác cấp hoặc thu hồi đồng ý đều khóa dòng `SELECT ... FOR UPDATE` trên bảng `ChildProfile` và nâng đơn điệu `dataEpoch`, đảm bảo nếu có tiến trình nền trả kết quả về muộn sau khi phụ huynh đã rút đồng ý thì kết quả đó bị hủy bỏ hoàn toàn trong RAM.

### Chặng 3 (`2:25 – 4:15`): Lộ trình học hằng ngày `/hoc` (Chấm âm vị 3 phần, Leitner 5 hộp) và Trò chơi `/mua-chu`

- **Màn hình hiển thị**: `http://localhost:3100/hoc` và `http://localhost:3100/mua-chu`.
- **Thao tác trực tiếp**:
  1. Mở **`/hoc`**: quan sát 3 nhiệm vụ nhỏ hằng ngày, vòng mục tiêu phút học, chuỗi ngày luyện tập có bảo lưu và *Giỏ thẻ nhớ lâu* 5 hộp Leitner.
  2. Bấm vào bài học hôm nay: mở ngăn **Gương khẩu hình tại máy** (luồng camera chỉ hiển thị cục bộ trong RAM, tắt ngay khi đóng) đặt cạnh mặt cắt thanh đạo phân biệt âm cuối tắc miệng `-p/-t/-c` với âm cuối mũi `-m/-n/-ng`.
  3. Lượt 1: đọc chuẩn từ mục tiêu (ví dụ *"nón lá"*) vào microphone → sau khoảng `30 ms` suy luận ONNX, cả ba phần **Âm đầu · Vần/Âm cuối · Thanh điệu** sáng màu xanh khích lệ và thẻ từ được nâng hộp Leitner.
  4. Lượt 2: cố ý phát âm lẫn phụ âm đầu (*"lón lá"*) → phần **Âm đầu** chuyển màu cam ấm chỉ rõ sự nhầm lẫn `n → l` kèm gợi ý đặt lưỡi; bấm nút **So sánh chậm `0,8×` (`Mẫu → Con`)** để nghe nối tiếp giọng mẫu chuẩn và giọng vừa thu, đồng thời quan sát từ này được đưa vào vòng củng cố *Ôn lại từ chưa tròn* cuối buổi.
  5. Chuyển sang trò chơi **`/mua-chu`** (*Mưa Chữ* trên Canvas 2D 60 khung hình/giây): bấm nghe khởi động `0,8×`, bắt đầu ván chơi và đọc nhanh từ đang rơi để bắt thẻ qua `/pronunciation-quick` (`P50 = 46,43 ms`).
- **Điểm nhấn chỉ rõ cho Hội đồng**:
  - Mô hình `wav2vec2-vi-north-pron-v2` (`int8` ONNX, `F1 = 89,86%`, tỷ lệ khen nhầm `1,59%`) đánh giá trực tiếp ở tầng âm học – âm vị nên bắt chính xác lỗi nói ngọng *"lón lá"* mà các mô hình chép lời mức từ thường tự sửa hộ thành *"nón lá"*.

### Chặng 4 (`4:15 – 5:30`): Góc Phụ huynh `/phu-huynh` (`0` `%`, Phiếu tuần A4) và Không gian Chuyên viên

- **Màn hình hiển thị**: `http://localhost:3100/phu-huynh` và `http://localhost:3100/workspace/specialist`.
- **Thao tác trực tiếp**:
  1. Trên **`/phu-huynh`**: xem thẻ *Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu*, biểu đồ hoạt động tuần và lưới 10 nhóm âm vị biểu diễn theo 4 bậc thành thạo định tính (`0` ký hiệu `%`, `0` từ phán xét).
  2. Trên thẻ **Gợi ý 5 phút tối nay cùng con**, bấm phát giọng mẫu miền Bắc `16 kHz` 1 chạm (`1,0× / 0,8×`), bấm ghim nhóm âm trọng tâm, nghe chậm `0,8×` một lượt thu ở trạng thái `UNCLEAR` và mở chế độ xem in **Phiếu theo dõi tuần (A4)** (chỉ ra phiếu in hoàn toàn không chứa tên riêng hay mã định danh của trẻ).
  3. Mở cửa sổ trình duyệt ẩn danh tại **`/workspace/specialist`**, đăng nhập tài khoản `chuyengia@speakup.local` (đã được phân công theo dõi `Bé Minh An`): xem báo cáo 14 ngày hiển thị rõ tử số/mẫu số theo múi giờ `Asia/Ho_Chi_Minh`, mở bảng kế hoạch 10 nhóm âm vị và ghi một nhận xét chuyên môn `ReviewRevision` (giữ nguyên kết quả tự động ban đầu và không cộng trùng lượt luyện).

### Chặng 5 (`5:30 – 6:45`): Quản trị viên duyệt học liệu đầu-cuối và Phòng thu mẫu `/quan-tri/thu-mau`

- **Màn hình hiển thị**: `http://localhost:3100/workspace/admin`, `http://localhost:3100/library` và `http://localhost:3100/quan-tri/thu-mau`.
- **Thao tác trực tiếp**:
  1. Đăng nhập tài khoản quản trị cục bộ `quantri@speakup.local` tại **`/workspace/admin`**, lấy mã OTP xác thực 2 lớp 6 chữ số từ hộp thư `http://127.0.0.1:8025` để mở bảng quản trị.
  2. Mở phân mục kiểm duyệt học liệu (thử phím tắt `J / K / Space`), tạo hoặc chọn một bài nháp `DRAFT` đã có đủ tệp WAV/SVG hợp lệ và bấm **Phê duyệt** → chuyển sang **`/library`** xác nhận bài học vừa duyệt xuất hiện tức thì và bấm nút **Nghe đối âm** (`Mẫu – Đối`).
  3. Mở **`/quan-tri/thu-mau`**: lọc cặp từ, nghe giọng mẫu Bắc chuẩn, tích xác nhận đồng thuận người đọc ẩn danh, thu thử 1 mẫu `16 kHz PCM WAV` để xem chỉ số kiểm định chất lượng tức thời (`snrDb`, `clippingRatio`, `activeSpeechMs`), bấm kiểm chứng nhất quán ONNX 1 chạm và chỉ ra nút xuất gói dữ liệu bất giao người đọc **`60/20/20`** sẵn sàng cho nghiên cứu hậu tốt nghiệp.

---

## 4. Phương Án Dự Phòng Kỹ Thuật (B1 & B2)

### Phương án B1 — Sự cố Microphone phần cứng hoặc tạp âm hội trường quá lớn

- **Tình huống kích hoạt**: Microphone máy tính gặp trục trặc trình điều khiển tại phòng bảo vệ hoặc tiếng ồn hội trường lớn làm bản thu trực tiếp bị cổng chất lượng gắn nhãn `CLIPPED` / `NO_SPEECH`.
- **Cách xử lý trung thực**:
  1. Thông báo rõ với Hội đồng việc chuyển sang phát luồng âm thanh đầu vào từ tệp WAV giọng người lớn bản quyền mở đã chuẩn bị sẵn (ví dụ qua cờ luồng thiết bị âm thanh của Chromium tương tự `e2e/run-e2e.ts` hoặc tải tệp WAV thật vào giao diện kiểm thử).
  2. Toàn bộ đường ống xử lý phía sau (**NestJS `:4000` → S3Proxy / BullMQ → dịch vụ ONNX `wav2vec2-vi-north-pron-v2` `:8001` → PostgreSQL 17 → Giao diện Web `:3100`**) vẫn tính toán trực tiếp 100% trước sự chứng kiến của Hội đồng.

### Phương án B2 — Sự cố phần cứng máy tính cá nhân tại bục bảo vệ

- **Tình huống kích hoạt**: Máy tính cá nhân hết pin/sự cố hệ điều hành đột xuất hoặc thời lượng trình bày được Hội đồng yêu cầu rút gọn.
- **Cách xử lý**:
  1. Mở ngay bản triển khai sản xuất trực tuyến HTTPS cô lập tài nguyên tại **`https://speakup.160-250-133-168.sslip.io`** trên bất kỳ máy tính nào có trình duyệt tại phòng bảo vệ.
  2. Đối chiếu trực tiếp các tệp bằng chứng kiểm định định lượng có dấu thời gian và mã băm trong kho mã nguồn: [eval-final.md](../ai/eval-final.md), [content-audit.json](../data/content-audit.json), [live-integration.json](../evidence/live-integration.json), [privacy-races.json](../evidence/privacy-races.json) và [v33-defense-preflight-report.json](../overnight/20261127/evidence/v33-defense-preflight-report.json).
