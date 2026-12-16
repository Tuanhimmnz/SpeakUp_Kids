# CHƯƠNG 6: KẾT LUẬN VÀ HƯỚNG PHÁT TRIỂN

Chương cuối cùng tổng kết toàn diện những kết quả nghiên cứu lý thuyết, thiết kế kiến trúc và hiện thực hóa phần mềm mà Đồ án Tốt nghiệp **"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"** (**SpeakUp Kids**) đã đạt được so với mục tiêu trong đề cương gốc. Đồng thời, chương này phân tích thẳng thắn các hạn chế khách quan về dữ liệu và môi trường vật lý, đề xuất lộ trình nghiên cứu phát triển tiếp theo và trình bày tổng quan quy trình kiểm định sẵn sàng cho năm luồng nghiệp vụ cốt lõi của hệ thống.

---

## 6.1. Đánh Giá Tổng Hợp Kết Quả Đạt Được So Với Mục Tiêu Đề Cương

Đối chiếu với mục tiêu tổng quát, bốn mục tiêu cụ thể, phạm vi đề tài và ba tiêu chí đánh giá kết quả đã đăng ký trong Đề cương Đồ án Tốt nghiệp tại Khoa Công nghệ thông tin – Trường Đại học Đại Nam, đề tài đã hoàn thành toàn bộ các sản phẩm dự kiến với bằng chứng kiểm thử tự động rõ ràng:

1. **Về nghiên cứu ngữ âm tiếng Việt và mô hình phát hiện lỗi phát âm chạy nội bộ**:
   - Đề tài đã hệ thống hóa cấu trúc âm tiết tiếng Việt, đặc trưng đường lượn tần số cơ bản $F_0$ của 6 thanh điệu và quy luật cấu âm của 10 nhóm đối lập âm vị trẻ miền Bắc hay nhầm lẫn (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `ng/ngh`, `c/k/q`, `hỏi/ngã`, `-n/-ng`, `-t/-c`, `-m/-p`), từ đó xây dựng bộ phân tích âm tiết chuẩn Unicode `NFC` dùng chung và hàm chuẩn hóa nhãn chính tả học đường thống nhất giữa TypeScript và Python.
   - Khắc phục nhược điểm tự sửa lỗi nói ngọng của các mô hình chuyển giọng nói thành văn bản mức từ bằng cách huấn luyện, lượng tử hóa `int8` ONNX và hiệu chuẩn trên tập kiểm định bất giao cho mô hình **`wav2vec2-vi-north-pron-v2`** (48 âm vị CTC + đầu phân loại 6 thanh `NorthernToneHead` + quỹ đạo `1D-Viterbi F0` + điểm GOP/LLR kết hợp đặc trưng phổ vật lý), song hành cùng 14 cấu hình `PhoWhisper` ghim `SHA-256` dự phòng và thuật toán gióng hàng câu dài Needleman–Wunsch. Trên tập kiểm thử đóng băng mù, mô hình đạt `PER = 9,95%`, độ chính xác 6 thanh `91,25%`, điểm `F1` phát hiện lỗi phát âm `89,86%` (vượt đường cơ sở `PhoWhisper` `+19,05` điểm phần trăm, kiểm định McNemar `35 : 2`), tỷ lệ khen nhầm chỉ `1,59%` và độ trễ trung vị `29,87 ms` (`/score`) – `46,43 ms` (`/quick`) trên CPU phổ thông mà không cần thư viện `torch` lúc vận hành.
2. **Về xây dựng nền tảng luyện nói tương tác, giáo trình 5 bậc và trò chơi giọng nói**:
   - Biên soạn và kiểm toán tự động kho học liệu Giáo trình Ngữ âm 5 Bậc đạt **`2.606 / 2.606` bài `APPROVED` hợp lệ** (`297 / 598 / 841 / 568 / 302`), đi kèm `3.227` tệp âm thanh `16 kHz PCM WAV` (gồm `159` tệp giọng người thật `CC0-1.0`, `378` tệp nòng cốt 5 bậc và `320` bài song giọng Bắc – Nam), `504` tranh minh họa SVG cơ sở không chữ (trên tổng `588` tệp SVG) và `474` ảnh PNG cho thiết bị di động.
   - Xây dựng hoàn chỉnh 13 tuyến trang giao diện Web trên Next.js `16.5.1` (cổng chuẩn `:3100`) và ứng dụng di động Expo React Native dùng chung gói hợp đồng `@speakup/contracts`: tích hợp thu âm trình duyệt không nén `16 kHz PCM FIR` có tiền ghi `350 ms`, gương soi khẩu hình cục bộ trên RAM, mô hình mặt cắt dọc thanh đạo 10 nhóm âm, phản hồi tô màu 3 thành phần âm tiết, nghe đối chiếu chậm `0,8×` bảo toàn cao độ, ôn tập ngắt quãng 5 hộp Leitner trên `/hoc` và 5 trò chơi tương tác giọng nói trên Canvas 2D 60 khung hình/giây (`G1`, `G2`, `G3`, `/mua-chu`, `/non-la-jump`).
3. **Về theo dõi tiến bộ cho phụ huynh – chuyên viên, quản trị học liệu và an toàn dữ liệu trẻ em**:
   - Hiện thực hóa dịch vụ máy chủ NestJS + PostgreSQL (`27` mô hình Prisma) + Redis BullMQ bao phủ **`98` thao tác `OpenAPI 3.0.3` trên `87` đường dẫn** (`0` đường dẫn giả lập), hỗ trợ đầy đủ 7 mã vai trò RBAC trên 3 không gian người lớn (Phụ huynh, Chuyên viên, Quản trị).
   - Cung cấp Góc Phụ huynh `/phu-huynh` định tính (`0` ký hiệu `%`, ghim `1–3` nhóm âm trọng tâm, thẻ gợi ý 5 phút tối nay, khay nghe chậm `0,8×` lượt `UNCLEAR`, báo cáo 14 ngày minh bạch tử số/mẫu số theo múi giờ `Asia/Ho_Chi_Minh` và phiếu in tuần khổ A4 không chứa thông tin định danh), không gian chuyên viên `/workspace/specialist` và bàn quản trị `/workspace/admin` kèm phòng thu mẫu `/quan-tri/thu-mau` xuất dữ liệu bất giao người đọc `60/20/20`.
   - Cưỡng chế đồng thuận hai tầng (phụ huynh và trẻ 7–8 tuổi), thu hồi tức thời bằng khóa dòng bi quan `SELECT ... FOR UPDATE` + `dataEpoch`, hàng rào hết hạn âm thanh 30 ngày ngay lúc đọc, sổ cái xóa JSONL chống tái xuất hiện dữ liệu sau khôi phục sao lưu và đạt trọn vẹn `10/10` tiêu chí áp dụng `GREEN_PASS` trên công cụ kiểm toán 6 văn bản pháp luật Việt Nam.
4. **Về khả năng tái lập môi trường, kiểm thử đa tầng và triển khai thực tế**:
   - Hoàn thiện kịch bản dựng toàn bộ hệ thống cục bộ một lệnh (`scripts/local-stack.ts`) kèm dữ liệu tài khoản mẫu `@speakup.local`, vượt qua 10 cổng kiểm định tự động và kiểm thử trình duyệt đầu-cuối Playwright trên đủ 13 tuyến trang, đồng thời vận hành ổn định trên máy chủ trực tuyến HTTPS cô lập tài nguyên tại `https://speakup.160-250-133-168.sslip.io`.

Bảng 6.1 tổng hợp đối chiếu trực tiếp giữa các sản phẩm dự kiến trong Mục 7 – Mục 8 của đề cương gốc và kết quả bàn giao thực tế:

| Hạng mục trong Đề cương gốc | Sản phẩm bàn giao thực tế trong kho mã nguồn | Tiêu chí kiểm chứng đã đạt |
|---|---|---|
| **1. Báo cáo Đồ án Tốt nghiệp** | Bộ thuyết minh 6 chương + Phụ lục tiến độ tại `docs/thesis-report/` và gói tài liệu bảo vệ tại `docs/defense/` | Đồng bộ số liệu với mã nguồn qua `npm run validate:docs` và `scripts/defense-preflight.ts` |
| **2. Mã nguồn chương trình** | Kho Monorepo TypeScript & Python (`packages/contracts`, `apps/api`, `apps/web`, `apps/mobile`, `services/speech`, `services/ai`, `scripts`, `e2e`) | Sạch kiểm tra kiểu tĩnh TS 5.9 & 6.0; `0` khóa bí mật/tệp âm thanh rò rỉ trên `prepush-check.mjs` |
| **3. Ứng dụng Web luyện nói & theo dõi tiến bộ** | Ứng dụng Next.js `16.5.1` gồm 13 tuyến trang chạy cục bộ tại `:3100` và trực tuyến HTTPS tại `speakup.160-250-133-168.sslip.io` (kèm ứng dụng di động Expo RN mở rộng) | Đạt kiểm thử đầu-cuối Playwright trên 3 khung hình (`1440×900`, `390×844`, `360×740`), `0` lỗi console, `0px` tràn ngang |
| **4. Bộ bài luyện mẫu kèm âm thanh giọng Bắc** | Giáo trình Ngữ âm 5 Bậc gồm `2.606` bài `APPROVED` phủ 10 nhóm âm vị, `3.227` tệp WAV `16 kHz`, `504` tranh SVG cơ sở (tổng `588` SVG) | `npx tsx scripts/audit-content.ts --strict` đạt `2.606/2.606` hợp lệ (`invalidCount = 0`) |
| **5. Kết quả kiểm thử và đánh giá mô hình** | Báo cáo [eval-final.md](../ai/eval-final.md), [child-robustness-v31.md](../ai/experiments/child-robustness-v31.md), [external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md), [benchmark-report.md](../ai/benchmark-report.md) và bộ kiểm thử đơn vị/tích hợp toàn kho (`454` Monorepo + `147` Mobile + `176` Speech Python + `50/51` Script Python) | `wav2vec2-vi-north-pron-v2` đạt `F1 = 89,86%`, `falsePraiseRate = 1,59%`, `P50 = 29,87 ms`; công bố trung thực `G5-01/G5-03 = NOT_VERIFIED` |
| **6. Tài liệu hướng dẫn cài đặt và sử dụng** | `README.md` gốc, kịch bản một lệnh `scripts/local-stack.ts`, [vps-runbook.md](../ops/vps-runbook.md), [demo-runbook.md](../defense/demo-runbook.md) | Dựng hoàn chỉnh từ bản sao mã nguồn mới và đăng nhập thành công tài khoản mẫu `@speakup.local` |

---

## 6.2. Những Hạn Chế Khách Quan của Đề Tài

Bên cạnh các kết quả đã hoàn thành và kiểm chứng, đồ án nhìn nhận thẳng thắn bốn hạn chế khách quan hiện tại ([Ma trận giới hạn](../defense/limitations-matrix.md)):

1. **Chưa kiểm định thực địa quy mô lớn trên ngữ liệu giọng nói trẻ em thật (`G5-01` và `G5-03` ở trạng thái `NOT_VERIFIED`)**:
   - Do tuân thủ nghiêm ngặt đạo đức nghiên cứu khoa học và Điều 24 Luật Bảo vệ dữ liệu cá nhân số `91/2025/QH15`, sinh viên không tự ý thu thập bản thu giọng nói trẻ em 4–8 tuổi khi chưa có phê duyệt chính thức của Hội đồng Đạo đức Nghiên cứu (IRB). Toàn bộ trọng số và ngưỡng hiệu chuẩn hiện hành được xây dựng trên ngữ liệu giọng người lớn hợp pháp bất giao người đọc và phép biến đổi thanh đạo có kiểm soát (`childConsentFieldDataUsed = false`). Vì vậy, sai số thực tế trên đặc trưng phát âm tự nhiên đa dạng của trẻ nhỏ ở môi trường gia đình vẫn cần bước kiểm định thực địa tiếp theo.
2. **Giới hạn về phạm vi phương ngữ chấm âm vị và suy hao âm thanh micro phổ thông**:
   - Bộ từ điển G2P 48 âm vị và đầu phân loại 6 thanh điệu của `wav2vec2-vi-north-pron-v2` được thiết kế chuyên biệt theo chuẩn chính âm miền Bắc đúng phạm vi đề cương đã đăng ký. Mặc dù hệ thống đã có `320` bài song giọng Bắc – Nam và chế độ ghi chú phương ngữ gia đình (`SOUTH_HOME`, `CENTRAL_HOME`) để không gán nhãn đặc trưng vùng miền thành lỗi, nền tảng chưa có mô hình chấm âm vị riêng cho phương ngữ miền Trung và miền Nam. Ngoài ra, trên các thiết bị có microphone phần cứng cắt dải tần số cao trên `5 kHz`, độ phân giải giữa hai âm xát `s/x` vẫn thấp hơn so với các cặp `l/n` hay `tr/ch`, đòi hỏi vai trò nghe lại đối chiếu của phụ huynh ở các lượt `UNCLEAR`.
3. **Cơ chế đánh giá câu kể chuyện dài theo lượt hoàn chỉnh**:
   - Ở các bài tập từ đơn, cặp tối thiểu và trò chơi bắt từ rơi, độ trễ chấm ONNX dưới `50 ms` tạo cảm giác phản hồi tức thời. Tuy nhiên, ở các bài hội thoại và kể chuyện dài từ 6–10 âm tiết thuộc Bậc 5, hệ thống vẫn thực hiện căn chỉnh và tô màu sau khi trẻ kết thúc hơi nói (dựa trên ngưỡng ngắt lặng thích nghi `840 ms`), chưa giải mã cuốn chiếu từng âm tiết theo luồng liên tục ngay trong lúc trẻ đang đọc giữa câu.
4. **Giới hạn môi trường kiểm chứng thiết bị di động vật lý và xóa dữ liệu mức phần cứng**:
   - Trên máy trạm phát triển Windows không kết nối sẵn điện thoại iPhone vật lý hay thiết bị thu Bluetooth ngoài, phần kiểm chứng ứng dụng `apps/mobile` tập trung vào kiểm tra kiểu tĩnh, 147 bài kiểm thử đơn vị/hợp đồng và biên dịch gói mã Hermes `ios`/`android`; hành vi thu âm thực tế khi có cuộc gọi di động chen ngang trên phần cứng thật được giữ ở mức `PARTIAL`. Đồng thời, việc xóa tệp âm thanh sau 30 ngày qua giao diện S3 (`HEAD 404`) và sổ cái xóa JSONL đảm bảo không thể truy xuất ở tầng ứng dụng và cơ sở dữ liệu, nhưng không tương đương với kỹ thuật xóa hủy từ tính cấp khối vật lý trên ổ đĩa cứng thể rắn (SSD).

---

## 6.3. Hướng Phát Triển Tiếp Theo

Từ nền tảng kiến trúc mô-đun và hạ tầng thu mẫu đã xây dựng sẵn, đề tài đề xuất bốn hướng nghiên cứu phát triển cụ thể cho giai đoạn sau tốt nghiệp:

```mermaid
flowchart LR
    H1["Hướng 1: Thu mẫu giọng trẻ có phê duyệt IRB qua /quan-tri/thu-mau & hiệu chuẩn theo độ tuổi"] --> H2["Hướng 2: Mở rộng từ điển G2P và đầu phân loại thanh điệu cho phương ngữ Trung – Nam"]
    H2 --> H3["Hướng 3: Giải mã âm vị luồng liên tục (WebSocket / WebRTC) cho bài kể chuyện Bậc 5"]
    H3 --> H4["Hướng 4: Đánh giá thực địa dài hạn 8 tuần cùng gia đình và chuyên viên âm ngữ"]
```

1. **Triển khai thu thập ngữ liệu giọng trẻ em có phê duyệt đạo đức (IRB) và tinh chỉnh thích nghi theo lứa tuổi**: Gửi công văn học thuật xin tiếp cận phi thương mại tập dữ liệu giọng trẻ 5–7 tuổi của cuộc thi *VLSP 2023 Vietnamese Mispronunciation Detection* (Trường CNTT&TT – ĐH Bách khoa Hà Nội và Hội Tâm lý – Giáo dục học Việt Nam), đồng thời phối hợp với các trường mầm non – tiểu học lập hồ sơ thẩm định đạo đức và phiếu đồng thuận hai tầng theo đúng Luật `91/2025/QH15` ([Hồ sơ xin cấp quyền ngữ liệu](../research/data-request-letters.md)). Sử dụng trực tiếp phân hệ `/quan-tri/thu-mau` để thu thập bộ mẫu 100 cặp tối thiểu trên trẻ 4–6 tuổi và 7–8 tuổi, xuất tập dữ liệu bất giao người đọc `60/20/20` nhằm tái hiệu chuẩn `calibration.json` và tinh chỉnh nhẹ tham số mô hình, đóng trọn vẹn hai cổng `G5-01` và `G5-03`.
2. **Mở rộng bộ phân tích âm vị và thanh điệu đa phương ngữ Việt Nam**: Xây dựng thêm bảng ánh xạ G2P và đầu phân loại hệ 5 thanh điệu đặc trưng của phương ngữ Nam Bộ và các biến thể thanh điệu Trung Bộ, cho phép hệ thống tự động chọn không gian đối thủ cạnh tranh âm vị phù hợp với `dialectMode` của từng gia đình.
3. **Phát triển đường ống căn chỉnh âm vị theo luồng thời gian thực (Streaming Phoneme Alignment)**: Truyền các khung âm thanh `16 kHz PCM` kích thước `160–200 ms` qua kênh kết nối liên tục để dải thẻ chữ trong bài đọc câu dài Bậc 4–5 sáng màu cuốn chiếu theo từng tiếng ngay khi trẻ đang phát âm, đồng thời giảm thêm thời gian chờ sau hơi nói cuối cùng.
4. **Nghiên cứu đánh giá hiệu quả duy trì thói quen luyện nói dài hạn tại gia đình**: Tổ chức thử nghiệm thực địa trong chu kỳ 8 tuần trên nhóm gia đình tình nguyện có chuyên viên theo dõi qua `/workspace/specialist`, đo lường mức độ duy trì lịch tập 5 phút mỗi tối, trải nghiệm sử dụng phiếu tuần A4 và mức độ đồng thuận giữa phán quyết 3 phần của mô hình ONNX với nhận xét độc lập của người có chuyên môn âm ngữ.

---

## 6.4. Quy Trình Kiểm Định Sẵn Sàng và Đối Chứng Năm Luồng Nghiệp Vụ Cốt Lõi

Để phục vụ việc nghiệm thu độc lập, kiểm tra tiến độ giữa kỳ và trình diễn trực tiếp sản phẩm trước Hội đồng Chấm Đồ án Tốt nghiệp mà không sử dụng bất kỳ kết quả chấm giả lập nào, toàn bộ hệ thống được kiểm chứng khép kín qua quy trình hai bước (chi tiết từng thao tác bấm giờ, hồ sơ kiểm tra tiến độ `11–15/01/2027`, phương án dự phòng phần cứng microphone và bộ 21 câu hỏi trao đổi chuyên môn được biên soạn riêng trong gói tài liệu bảo vệ tại [docs/defense/README.md](../defense/README.md), [progress-check-2027-01.md](../defense/progress-check-2027-01.md), [demo-runbook.md](../defense/demo-runbook.md) và [defense-qa.md](../defense/defense-qa.md)):

1. **Bước tiền kiểm tự động trước buổi trình diễn**: Khởi động cụm dịch vụ cục bộ qua `npx tsx scripts/local-stack.ts` (hoặc đối chứng trên máy chủ dự phòng `https://speakup.160-250-133-168.sslip.io`) và thực thi kịch bản `npx tsx scripts/defense-preflight.ts` để xác nhận tự động trạng thái sẵn sàng của toàn bộ 13 tuyến trang Web trên cổng `:3100`, dịch vụ API `:4000`, bộ chấm âm vị ONNX `:8001` (`pronReady = true`), kho `2.606` bài học 5 bậc và chữ ký toàn vẹn của các tệp mô hình.
2. **Bước đối chứng trực tiếp 5 luồng nghiệp vụ cốt lõi từ đầu đến cuối**:
   - *Luồng 1 — Đăng ký, xác thực OTP và khôi phục phiên*: Đăng nhập tài khoản phụ huynh (`phuhuynh@speakup.local` hoặc tạo tài khoản mới xác thực mã OTP 6 chữ số qua hộp thư cục bộ `:8025`) và kiểm chứng tải lại trang `F5` giữ nguyên phiên làm việc an toàn mà không lưu khóa trong Web Storage.
   - *Luồng 2 — Quản lý hồ sơ trẻ và hàng rào đồng thuận hai tầng*: Tạo hồ sơ trẻ, kiểm chứng hệ thống từ chối thu âm khi chưa cấp đồng ý (`409 CONSENT_REQUIRED`), cấp đồng ý chủ động và thử nghiệm thu hồi đồng ý nâng kỷ nguyên dữ liệu `dataEpoch`.
   - *Luồng 3 — Luyện nói thu âm thật và chấm âm vị 3 thành phần*: Thực hành trực tiếp trên `/hoc` và trò chơi `/mua-chu` bằng giọng nói thu qua microphone thật (`16 kHz PCM WAV`), đối chứng kết quả phân tích Âm đầu – Vần/Âm cuối – Thanh điệu từ `wav2vec2-vi-north-pron-v2` trong dưới `50 ms`, nghe đối chiếu chậm `0,8×` và cập nhật hộp ôn tập Leitner.
   - *Luồng 4 — Phụ huynh và chuyên viên theo dõi tiến bộ*: Mở `/phu-huynh` kiểm tra tổng kết 7 ngày (`0` ký hiệu `%`), ghim nhóm âm trọng tâm, nghe lại lượt thu `UNCLEAR`, xuất phiếu theo dõi tuần khổ A4 không chứa thông tin định danh và đối chứng luồng nhận xét trên `/workspace/specialist`.
   - *Luồng 5 — Quản trị viên kiểm duyệt học liệu và phòng thu mẫu*: Đăng nhập tài khoản quản trị (`quantri@speakup.local` kèm xác thực hai lớp OTP), duyệt xuất bản bài luyện mới trên `/workspace/admin` hiển thị tức thời ra `/library`, và thu thử mẫu âm thanh `16 kHz` kèm kiểm tra chất lượng tự động trên `/quan-tri/thu-mau`.
