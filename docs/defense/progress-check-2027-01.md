# Hồ Sơ Kiểm Tra Tiến Độ Đồ Án Tốt Nghiệp Đợt `50–60%` (Kỳ `11–15/01/2027`)

- **Tên đề tài đăng ký**: Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ
- **Hệ thống phần mềm**: **SpeakUp Kids** (`v3.2.0`)
- **Sinh viên thực hiện**: Dương Trọng Tuấn — Mã sinh viên: `1771020715` — Lớp: `CNTT 17-08`
- **Đơn vị đào tạo**: Khoa Công nghệ thông tin — Trường Đại học Đại Nam
- **Giảng viên hướng dẫn**: ThS. Lê Tuấn Anh
- **Mốc lộ trình học vụ Khoa CNTT**:
  - Kiểm tra tiến độ đợt `50–60%`: **11/01/2027 – 15/01/2027**
  - Nộp quyển thuyết minh kiểm tra chất lượng: **22/02/2027**
  - Đợt bảo vệ Đồ án Tốt nghiệp dự kiến: **08/03/2027 – 06/06/2027**

> [!IMPORTANT]
> **Định vị học thuật, sư phạm và pháp lý xuyên suốt**:
> SpeakUp Kids là nền tảng giáo dục phi lâm sàng hỗ trợ trẻ 4–8 tuổi thực hành phát âm và chuẩn bị chính tả học đường tại gia đình dưới sự đồng hành của phụ huynh; hệ thống **không chẩn đoán y khoa**, **không gán nhãn rối loạn bệnh lý cho biến thể phương ngữ Bắc Bộ (`l/n`)**, **không hiển thị ký hiệu `%`** trên giao diện trẻ và phụ huynh, xử lý toàn bộ âm thanh trong mạng nội bộ (`127.0.0.1`) và công bố minh bạch trạng thái chưa thu thập dữ liệu giọng trẻ thực địa (`childConsentFieldDataUsed = false`, `G5-01 / G5-03 = NOT_VERIFIED`).

---

## 1. Bảng Tổng Hợp Trạng Thái Bốn Trụ Cột Phục Vụ Kiểm Tra Tiến Độ `11–15/01/2027`

Mặc dù kỳ kiểm tra tháng `01/2027` của Khoa CNTT yêu cầu khối lượng tối thiểu `50–60%`, sinh viên đã chủ động hoàn thành sớm toàn bộ kiến trúc phần mềm 4 tầng, mô hình chấm âm vị miền Bắc lượng tử hóa `int8` ONNX, kho giáo trình 5 bậc `2.606` bài và bản thảo 6 chương thuyết minh để dành trọn giai đoạn `16/01/2027 – 22/02/2027` cho việc rà soát học thuật, thực nghiệm độ bền và hiệu đính theo góp ý của Giảng viên hướng dẫn.

| Nhóm hạng mục | (1) Đã hoàn thành & Có kiểm chứng tự động | (2) Đang hoàn thiện trước hạn nộp `22/02/2027` | (3) Chưa kiểm chứng thực địa (`NOT_VERIFIED` / `PARTIAL`) | (4) Nội dung xin ý kiến Giảng viên hướng dẫn |
|---|---|---|---|---|
| **A. Tổng quan nghiên cứu & Cơ sở âm ngữ học Bắc Bộ (Chương 1 – Chương 2)** | Tổng hợp `13` công trình khoa học kiểm chứng được (`VLSP 2023 VMD`, `Huu et al. 2023`, `LingWav2Vec2 2024`, `Ben Phạm & McLeod 2016/2019`, `McLeod et al. 2023`, `VTLN / F0 / LPC-Augment`); định vị rõ cặp chỉ số `PCC-S` (chuẩn học đường) và `PCC-D` (phương ngữ cộng đồng); hoàn tất bảng đối sánh 7 tiêu chí với `Speech Blubs`, `Duolingo ABC`, `Khan Academy Kids`, `VietSLP`. | Hiệu đính văn phong học thuật Chương 1–2 và thống nhất cách trích dẫn danh mục tài liệu tham khảo chuẩn IEEE/APA theo góp ý của GVHD sau đợt kiểm tra tiến độ. | Chưa tiếp cận được bản gốc tập dữ liệu giọng trẻ 5–7 tuổi của kỳ thi `VLSP 2023 VMD` (cần thỏa thuận chia sẻ dữ liệu nghiên cứu phi thương mại từ đơn vị chủ quản). | Xin ý kiến thầy về mức độ chi tiết khi phân tích hiện tượng đồng nhất `l/n` đồng bằng Bắc Bộ dưới góc nhìn `PCC-S`/`PCC-D` và xác nhận dự thảo thư xin ngữ liệu gửi BTC VLSP / SoICT–HUST. |
| **B. Kiến trúc hệ thống, Cơ sở dữ liệu & Bảo vệ dữ liệu trẻ em (Chương 3)** | Vận hành ổn định Monorepo 4 tầng (`packages/contracts`, `apps/api` NestJS 11 + Prisma 6 + PostgreSQL 17 `27` bảng + Redis 7 + S3Proxy, `apps/web` Next.js 16 `13` tuyến trang, `apps/mobile` Expo SDK 57); `87` đường dẫn / `98` thao tác `OpenAPI 3.0.3`; khóa tương tranh `SELECT ... FOR UPDATE` + `dataEpoch`, cookie `HttpOnly` `speakup_rt` (`0` khóa Web Storage), sổ cái xóa JSONL sau khôi phục sao lưu; kiểm toán pháp lý `check:vnlaw` đạt `10/10 GREEN_PASS`. | Bổ sung sơ đồ minh họa và rà soát độ sắc nét các hình chụp giao diện nhúng trong bản in `.docx` trước khi đóng quyển nộp Khoa ngày `22/02/2027`. | Ứng dụng di động `apps/mobile` mới kiểm chứng ở mức gói xuất Hermes, kiểm thử đơn vị (`147` bài đạt) và trình duyệt di động `360×740` / `390×844`; chưa cài thử rộng rãi trên nhiều dòng điện thoại vật lý (`R-11 = PARTIAL`). | Xin ý kiến thầy về việc có cần mang thêm 1 thiết bị Android cài sẵn bản APK nội bộ trong buổi bảo vệ chính thức bên cạnh bản Web trực tiếp `:3100` hay không. |
| **C. Mô hình chấm âm vị miền Bắc & Thực nghiệm độ bền (Chương 2, Chương 5)** | Mô hình chính `wav2vec2-vi-north-pron-v2` (`int8` ONNX `121,35 MiB`, `48` âm vị Bắc Bộ + `NorthernToneHead` 6 thanh + `1D-Viterbi F0` + `GOP/LLR`) đạt `PER = 9,95%`, `Tone Acc = 91,25%` (`test.jsonl` `804` câu) và **`F1 = 89,86%`**, `falsePraiseRate = 1,59%`, `P50 = 29,87 ms` (`test_eval.jsonl` `126` ca đóng băng). Hoàn tất kịch bản thực nghiệm mô phỏng nâng cao độ (`+2/+4/+6` nửa cung) và dịch formant (`×1,10/×1,20`) trên `val_eval.jsonl` (`N = 94`, `0` chạm tập `test`). | Chuốt phần bình luận học thuật ở Mục `5.2.3` (Chương 5) giải thích cơ chế suy giảm khi tần số cơ bản và formant dịch chuyển lớn, làm nổi bật vai trò của vùng phán quyết an toàn `UNCLEAR`. | **`G5-01 = NOT_VERIFIED`**: Chưa thu âm và đánh giá thực địa trên trẻ 4–8 tuổi (`childConsentFieldDataUsed = false`). Mọi phép đo biến đổi cao độ/formant đều là **DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN**. **`G5-03 = NOT_VERIFIED`**: Chưa đo kiểm độc lập cùng chuyên viên âm ngữ bên ngoài. | Xin thầy góp ý cách trình bày bảng thực nghiệm mô phỏng độ bền giọng cao/formant cao trong Chương 5 sao cho vừa chặt chẽ về mặt xử lý tín hiệu vừa rõ ranh giới đạo đức trước Hội đồng. |
| **D. Giáo trình 5 Bậc, Giao diện trẻ – phụ huynh & Triển khai (Chương 4, Chương 5)** | Kho học liệu 5 Bậc đạt **`2.606 / 2.606` bài `APPROVED`** (`297 / 598 / 841 / 568 / 302`, `3.227` tệp WAV `16 kHz`, `504` tranh SVG cơ sở); lộ trình `/hoc` (gương khẩu hình RAM, 5 hộp Leitner, nghe chậm `0,8×`), `5` trò chơi giọng nói 60 FPS; Góc `/phu-huynh` (`0` `%`, thẻ *Gợi ý 5 phút tối nay*, phiếu in tuần A4 phi bệnh lý); `0px` tràn ngang ở `360×740` kể cả khi phóng chữ `200%`; triển khai trực tuyến HTTPS tại `https://speakup.160-250-133-168.sslip.io`. | Tổ chức diễn tập trình bày + demo bấm giờ đúng `12–15 phút` và hoàn thiện bộ câu hỏi phản biện chuyên sâu trước hạn `22/02/2027`. | Tải vận hành thực tế hiện ở quy mô máy chủ đơn VPS cô lập tài nguyên phục vụ kiểm thử và trình diễn học thuật, chưa thử tải hàng nghìn hộ gia đình đồng thời. | Xin thầy duyệt kịch bản demo trực tiếp `7 phút` tập trung vào luồng theo dõi lỗi nói ngọng miền Bắc (`l/n`, `s/x`, `tr/ch`, `hỏi/ngã`, âm cuối) cho buổi kiểm tra tiến độ `11–15/01/2027`. |

---

## 2. Đối Chiếu Định Lượng 10 Cổng Kiểm Định Tự Động Tại Thời Điểm Báo Cáo

Toàn bộ các khẳng định kỹ thuật trong hồ sơ tiến độ đều được khóa bằng 10 cổng kiểm định tự động chạy sạch (`EXIT = 0`):

1. **Kiểm tra kiểu tĩnh Monorepo (`npm run typecheck`)**: `0` lỗi trên `packages/contracts`, `apps/api`, `apps/web`.
2. **Kiểm tra kiểu tĩnh Di động (`npm run typecheck:mobile` & TS `6.0.3`)**: `0` lỗi.
3. **Kiểm thử đơn vị & tích hợp Monorepo (`npm test`)**: **`444` bài đạt / `0` lỗi** (`73` contracts + `182` API + `189` Web).
4. **Kiểm thử ứng dụng Di động (`npm run test:mobile`)**: **`147` bài đạt / `0` lỗi**.
5. **Kiểm thử dịch vụ giọng nói & kịch bản Python (`unittest`)**: **`176/176` bài đạt** ở `services/speech` và **`50/51` bài đạt** ở `scripts` (`1` bài bỏ qua có chủ đích do không nạp `torch` lúc chạy).
6. **Kiểm toán tuân thủ pháp luật Việt Nam (`npm run check:vnlaw`)**: **`10` `GREEN_PASS`, `1` `GRAY_NA`, `0` `RED_FIX_NOW`**.
7. **Kiểm toán học liệu 5 Bậc (`npx tsx scripts/audit-content.ts --strict`)**: **`2.606 / 2.606` bài `APPROVED` hợp lệ (`issues = 0`, `audioVerifiedCount = 2.605`)**.
8. **Kiểm tra toàn vẹn tài liệu & liên kết (`npm run validate:docs`)**: khớp mã băm `SHA-256` đề cương gốc, đủ `15` yêu cầu `R-01..R-15`, `46` hạng mục `G0..G9`, `98` thao tác OpenAPI và `100%` liên kết nội bộ hợp lệ.
9. **Kiểm tra sẵn sàng bảo vệ (`npx tsx scripts/defense-preflight.ts --offline --no-write`)**: **`14/14` hạng mục `PASSED`**.
10. **Chốt chặn rò rỉ bí mật & tệp âm thanh (`node scripts/prepush-check.mjs --all`)**: **`0` cảnh báo** trên hơn `2.040` tệp theo dõi.

---

## 3. Kịch Bản Trình Diễn Trực Tiếp `7 Phút` Cho Buổi Kiểm Tra Tiến Độ (`11–15/01/2027`)

- **Môi trường chính**: Cụm dịch vụ cục bộ trên máy tính cá nhân khởi động bằng `npx tsx scripts/local-stack.ts` tại **`http://localhost:3100`** (API `:4000`, dịch vụ ONNX `:8001`, hộp thư OTP `:8025`).
- **Môi trường dự phòng tức thời**: Bản triển khai HTTPS trực tuyến tại **`https://speakup.160-250-133-168.sslip.io`**.
- **Lưu ý đạo đức đầu buổi demo (`15 giây`)**: Công bố rõ việc dùng hồ sơ mẫu `Bé Minh An` và thu âm trực tiếp bằng giọng người lớn của sinh viên tại phòng kiểm tra để tuân thủ Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`.

| Thời lượng | Chặng trình diễn | Thao tác trên màn hình thật | Kết quả kỹ thuật chứng minh trước Hội đồng kiểm tra tiến độ |
|---|---|---|---|
| **`0:00 – 1:30`** | **1. Phòng thử giọng `/voice-lab` & Bắt lỗi nói ngọng miền Bắc** | Mở `/voice-lab`, chọn cặp đối lập `l / n` (*"nón lá"*) và âm cuối `-t / -c`; xem hướng dẫn mặt cắt dọc thanh đạo; thu trực tiếp 1 lượt đọc chuẩn *"nón lá"* và 1 lượt cố ý đọc lẫn *"lón lá"*. | Dịch vụ `:8001` chấm trong `~30 ms` bằng `wav2vec2-vi-north-pron-v2` (`int8` ONNX): lượt đúng sáng xanh đủ 3 phần (**Âm đầu · Vần/Âm cuối · Thanh điệu**); lượt lẫn chỉ đúng phần **Âm đầu** chuyển cam kèm nhãn chính tả thân thiện (không bị tự sửa hộ như mô hình chép lời mức từ). |
| **`1:30 – 3:00`** | **2. Đăng nhập, Khôi phục phiên `F5` (`0` Web Storage) & Lộ trình `/hoc`** | Đăng nhập tài khoản mẫu `phuhuynh@speakup.local`, nhấn `F5` kiểm tra DevTools (`0` khóa `localStorage`/`sessionStorage`); mở `/hoc` thực hiện 1 bài học có bật **Gương khẩu hình cục bộ (RAM)**, bấm **So sánh chậm `0,8×` (`Mẫu → Con`)** và quan sát thẻ từ nâng hộp ôn tập Leitner. | Chứng minh luồng luyện tập hằng ngày không có ký hiệu `%`, luồng camera gương chỉ nằm trong RAM trình duyệt và giải phóng ngay khi đóng, âm thanh thu ở chuẩn `16 kHz PCM FIR` bảo toàn phổ tần số cao. |
| **`3:00 – 4:15`** | **3. Trò chơi tương tác giọng nói `/mua-chu` (60 FPS)** | Mở `/mua-chu`, nghe mẫu khởi động `0,8×`, đọc nhanh từ rơi trên màn hình Canvas 2D để bắt thẻ từ qua `/pronunciation-quick`. | Chứng minh độ trễ suy luận nhanh (`P50 = 46,43 ms`) cho phép điều khiển trò chơi bằng phát âm thật mượt mà kèm giới hạn bảo vệ giọng nói trẻ (`<= 20` phút/ngày). |
| **`4:15 – 5:45`** | **4. Theo dõi tiến bộ cặp `l/n` phi bệnh lý trên `/phu-huynh` & Hàng rào `dataEpoch`** | Mở `/phu-huynh`: xem lưới 10 nhóm âm vị miền Bắc theo 4 bậc định tính (`0` `%`), thẻ *Theo dõi cặp L/N tuần này* viết theo hướng rèn chuẩn chính tả học đường (`PCC-S`/`PCC-D`), thẻ *Gợi ý 5 phút tối nay cùng con* và bản xem in **Phiếu theo dõi tuần A4** (ẩn danh `0` PII). Thử tắt đồng thuận thu âm trên hồ sơ thử để thấy mã chặn `409 CONSENT_REQUIRED`. | Trả lời trực tiếp trọng tâm của GVHD về **theo dõi tiến bộ nói ngọng cho trẻ miền Bắc** một cách khoa học, tôn trọng phương ngữ gia đình và tuân thủ chặt chẽ pháp luật bảo vệ dữ liệu trẻ em. |
| **`5:45 – 7:00`** | **5. Không gian Chuyên viên, Quản trị duyệt học liệu & Phòng thu mẫu `/quan-tri/thu-mau`** | Điểm nhanh `/workspace/specialist` (báo cáo 14 ngày có tử số/mẫu số, hiệu đính `ReviewRevision` bất biến) và `/quan-tri/thu-mau` (kiểm định `SNR`, độ cắt đỉnh, đóng gói dữ liệu bất giao người đọc `60/20/20`). | Khép kín vòng đời nền tảng đa vai trò và chứng minh sự chuẩn bị sẵn sàng về hạ tầng kỹ thuật cho giai đoạn thu mẫu nghiên cứu hợp pháp sau tốt nghiệp. |

---

## 4. Kế Hoạch Hoàn Thiện Từ Sau Kiểm Tra Tiến Độ (`16/01/2027`) Đến Hạn Nộp Quyển (`22/02/2027`)

| Giai đoạn | Mốc thời gian | Công việc trọng tâm (Không mở rộng thêm tính năng mới) | Đầu ra kiểm chứng |
|---|---|---|---|
| **Chặng A** | `16/01 – 29/01/2027` | Tiếp thu biên bản góp ý của Hội đồng kiểm tra tiến độ và ThS. Lê Tuấn Anh; chuẩn hóa sâu lập luận Chương 1, Chương 2 (tổng quan công trình liên quan) và Chương 5 (phân tích thực nghiệm độ bền mô phỏng `val_eval`). | Bản thảo thuyết minh 6 chương đã hiệu đính học thuật lần 1; `npm run validate:docs` xanh `100%`. |
| **Chặng B** | `30/01 – 12/02/2027` | Rà soát chéo toàn bộ bảng biểu, sơ đồ kiến trúc, hình chụp giao diện thực tế, phụ lục câu hỏi phản biện (`defense-qa.md`) và ma trận giới hạn (`limitations-matrix.md`). | `10/10` cổng kiểm định tự động và bộ kiểm thử E2E Playwright trên `13` tuyến trang đạt `0` lỗi. |
| **Chặng C** | `13/02 – 22/02/2027` | Kết xuất bản đóng quyển `.docx` chuẩn thể thức Khoa CNTT và bộ `15` trang trình chiếu bảo vệ `.pptx`, in ấn xin chữ ký duyệt của GVHD và nộp quyển kiểm tra chất lượng đúng hạn **`22/02/2027`**. | Quyển thuyết minh `.docx`, bộ slide `.pptx` khớp mã băm `SHA-256` và biên nhận nộp đồ án Khoa CNTT. |

---

## 5. Tài Liệu Đối Chiếu Trong Kho Mã Nguồn

- Bản tóm tắt họp Giảng viên hướng dẫn: [advisor-meeting-brief.md](advisor-meeting-brief.md)
- Đề cương trang chiếu kiểm tra tiến độ (`7` slide): [progress-slides-outline.md](progress-slides-outline.md)
- Kịch bản trình diễn chi tiết & phương án dự phòng: [demo-runbook.md](demo-runbook.md)
- Bộ câu hỏi và trả lời phản biện chuyên sâu: [defense-qa.md](defense-qa.md)
- Ma trận giới hạn và cấp độ bằng chứng `R-01..R-15`: [limitations-matrix.md](limitations-matrix.md)
- Tổng quan `13` công trình liên quan & đối sánh hệ thống: [related-work.md](../research/related-work.md)
- Hồ sơ xin cấp quyền ngữ liệu `VLSP 2023 VMD` & trường mầm non: [data-request-letters.md](../research/data-request-letters.md)
- Khảo sát 5 nguồn ngữ liệu giọng chuẩn tiếng Việt nguồn mở: [standard-speech-corpora.md](../research/standard-speech-corpora.md)
- Báo cáo thực nghiệm độ bền mô phỏng giọng trẻ trên `val_eval.jsonl`: [child-robustness-v31.md](../ai/experiments/child-robustness-v31.md)
- Báo cáo bộ `360` mẫu giọng chuẩn phòng thu 10 nhóm âm Bắc Bộ: [external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md)
- Báo cáo đánh giá mô hình đóng băng: [eval-final.md](../ai/eval-final.md)
