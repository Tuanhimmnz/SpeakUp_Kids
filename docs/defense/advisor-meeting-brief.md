# Bản Tóm Tắt Một Trang Báo Cáo Giảng Viên Hướng Dẫn (Họp Tối Thứ Sáu — `v3.3.0`)

- **Đề tài**: Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ (**SpeakUp Kids**)
- **Sinh viên**: Dương Trọng Tuấn — MSV `1771020715` — Lớp `CNTT 17-08` (Khoa CNTT, Trường Đại học Đại Nam)
- **Giảng viên hướng dẫn**: ThS. Lê Tuấn Anh
- **Mốc kế hoạch Khoa CNTT**: Kiểm tra tiến độ `50–60%` (**11–15/01/2027**) · Nộp quyển kiểm tra chất lượng (**22/02/2027**) · Bảo vệ tốt nghiệp (**08/03–06/06/2027**)

---

## 1. Giải Quyết Hai Định Hướng Trọng Tâm Của Thầy

1. **Theo dõi lỗi phát âm (nói ngọng) của trẻ em miền Bắc một cách chuẩn xác và nhân văn**:
   - **Tầng chấm âm học – âm vị**: Huấn luyện và lượng tử hóa mô hình **`wav2vec2-vi-north-pron-v2` (`int8` ONNX, chạy nội bộ `:8001`, độ trễ trung vị `29,87 ms`)** tách riêng 48 đơn vị âm vị miền Bắc, 10 âm cuối không bật hơi và 6 thanh điệu (`NorthernToneHead` + quỹ đạo `1D-Viterbi F0` + tỷ số hợp lý đối thủ `GOP/LLR`). Trên tập kiểm thử đóng băng mù (`126` ca `test_eval.jsonl`), mô hình đạt **`F1 = 89,86%`** (cặp `l/n` và `tr/ch` đạt `100,00%`, âm cuối `92,31%`), tỷ lệ khen nhầm chỉ **`1,59%`**, khắc phục triệt để hiện tượng mô hình chép lời mức từ tự sửa hộ lỗi *"lón lá" → "nón lá"*.
   - **Định vị sư phạm theo chuẩn âm ngữ học Bắc Bộ**: Dựa trên chuỗi nghiên cứu chuẩn lĩnh hội âm lời nói trẻ miền Bắc của **Ben Phạm & Sharynne McLeod (2016, 2019)** với cặp chỉ số **`PCC-S`** (đối chiếu chuẩn chính tả học đường) và **`PCC-D`** (chấp nhận biến thể phương ngữ cộng đồng), hệ thống tách bạch rõ **thói quen đồng nhất `l/n` vùng đồng bằng Bắc Bộ** khỏi rối loạn âm lời nói bệnh lý. Giao diện của trẻ ẩn hoàn toàn ký hiệu `%` và điểm số; Góc Phụ huynh (`/phu-huynh`) hướng dẫn rèn chuẩn phát âm – chính tả đầu tiểu học, cho phép nghe đối chiếu chậm `0,8×` và in phiếu theo dõi tuần A4 không gắn nhãn chẩn đoán y khoa.
2. **Khảo sát bài bản các công trình khoa học và ứng dụng đi trước (`13` nguồn kiểm chứng được)**:
   - Tổng hợp đầy đủ 4 nhóm nghiên cứu có DOI/nơi công bố thật: **(a)** kỳ thi **VLSP 2023 Vietnamese Mispronunciation Detection** (tập giọng trẻ 5–7 tuổi của SoICT – ĐH Bách khoa Hà Nội & Hội Tâm lý – Giáo dục học Việt Nam + tập người lớn 6 thanh), mô hình **Huu et al. (Interspeech 2023)** và mô hình hạng Nhất **LingWav2Vec2 (Nguyen & Tran, Interspeech 2024)**; **(b)** chuẩn phát triển âm vị trẻ Bắc Bộ của **Ben Phạm & Sharynne McLeod (IJSLP 2016, JSLHR 2019)** và **McLeod et al. (JSLHR 2023)**; **(c)** kỹ thuật chuẩn hóa đường thanh đạo và tăng cường dữ liệu giọng trẻ ít tài nguyên (**Lee & Rose 1998 VTLN**, **Yeung et al. ICASSP 2021**, **Johnson et al. ICASSP 2022 LPC Augment**, **Getman et al. Interspeech 2022**, **Fan et al. Interspeech 2024**); **(d)** đối sánh trực diện 7 tiêu chí với **Speech Blubs**, **Duolingo ABC**, **Khan Academy Kids** và bộ đánh giá lâm sàng **VietSLP / VSA**.

---

## 2. Sản Phẩm Đã Vận Hành Thật Để Trình Thầy Xem Ngay (5–7 Phút)

- **Địa chỉ chạy thật**: Máy cục bộ **`http://localhost:3100`** (dựng toàn bộ bằng một lệnh `npx tsx scripts/local-stack.ts`) và máy chủ trực tuyến HTTPS **`https://speakup.160-250-133-168.sslip.io`**.
- **Quy mô đã kiểm định xanh 10/10 cổng tự động**: `13` tuyến trang Web, `87` đường dẫn / `98` thao tác `OpenAPI 3.0.3`, `27` bảng PostgreSQL 17, Giáo trình 5 Bậc **`2.606` bài đã duyệt** (`3.227` tệp WAV `16 kHz`), `5` trò chơi điều khiển bằng giọng nói 60 khung hình/giây, ứng dụng di động Expo React Native (`147` bài kiểm thử đạt), nhúng tự chủ `9` phông tĩnh `.woff2` tiếng Việt (`Be Vietnam Pro` & `Nunito`), kích hoạt micro đồng bộ 1 chạm trên iPhone Safari / WKWebView cho mọi vai trò, bộ `360` mẫu giọng người lớn chuẩn phòng thu nguồn mở phủ đều 10 nhóm âm Bắc Bộ ([external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md)) và **`827` bài kiểm thử tự động đạt** toàn kho (`454` Monorepo + `147` Mobile + `176` Speech Python + `50` Script Python).
- **Luồng trình diễn tối thứ Sáu**: (1) `/voice-lab` thu trực tiếp cặp *"nón lá" / "lón lá"* xem mặt cắt thanh đạo & chấm 3 phần âm tiết trong `~30 ms` → (2) `/hoc` xem gương khẩu hình RAM cục bộ, nghe chậm `0,8×` và nâng hộp ôn tập Leitner → (3) `/phu-huynh` xem tiến bộ 10 nhóm âm Bắc Bộ (`0` `%`), thẻ *Gợi ý 5 phút tối nay cùng con*, phiếu in tuần A4 ẩn danh và hàng rào đồng thuận hai tầng `dataEpoch`.

---

## 3. Minh Bạch Ranh Giới Dữ Liệu Trẻ Em & Thực Nghiệm Độ Bền Mô Phỏng

- Do tuân thủ Điều 24 Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15` và chưa có phê duyệt thu mẫu thực địa tại trường mầm non, đồ án giữ nguyên tắc **`childConsentFieldDataUsed = false`** (không tự ý thu âm trẻ em khi chưa có thủ tục pháp lý đầy đủ; giữ `G5-01 / G5-03 = NOT_VERIFIED`).
- Để đánh giá khách quan khả năng chịu biến đổi giọng trẻ (đường thanh đạo ngắn hơn, tần số cơ bản $F_0$ và formant cao hơn người lớn), em đã thiết lập thực nghiệm biến đổi tín hiệu xác định **chỉ trên tập xác thực `val_eval.jsonl` (`N = 94`, tuyệt đối không chạm tập kiểm thử đóng băng `test`, [child-robustness-v31.md](../ai/experiments/child-robustness-v31.md))** ở các mức nâng cao độ `+2 / +4 / +6` nửa cung và dịch trục formant / phổ `×1,10 / ×1,20`: cải tiến chuẩn hóa formant 2 chiều & mở trần `MAX_F0_HZ = 620 Hz` giữ **`0/94` lệch phán quyết** trên mẫu gốc (`F1 = 86,87%`), giữ cặp **`l/n` đạt `F1 = 96,30%` với `0,00%` khen nhầm** trên toàn bộ biến thể formant/trục tần số, nâng biến thể sát thanh đạo trẻ `freq_axis_x1.20` thêm **`+1,94` điểm phần trăm** (`+2,00 pp` lên `86,21%` trên `adult_clean`) với tỷ lệ khen nhầm luôn **`<= 12,77% < 15%`**, và ghi rõ nhãn **DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN**. Đồng thời, em đã soạn sẵn dự thảo công văn xin cấp quyền nghiên cứu tập dữ liệu `VLSP 2023 VMD` gửi BTC VLSP / SoICT–HUST và thư ngỏ phối hợp trường mầm non.

---

## 4. Ba Nội Dung Xin Ý Kiến Chỉ Đạo Của Thầy

1. **Phạm vi báo cáo tại đợt kiểm tra tiến độ `11–15/01/2027`**: Với khối lượng mã nguồn và học liệu hiện đã hoàn tất vận hành đầu-cuối, em dự kiến trình bày gói gọn trong **7 trang chiếu + 7 phút demo trực tiếp** tập trung vào bài toán theo dõi lỗi phát âm miền Bắc (`l/n`, `s/x`, `tr/ch`, `hỏi/ngã`, âm cuối) và dành quỹ thời gian từ tháng 01 đến `22/02/2027` để chuốt sâu thuyết minh 6 chương. Cách phân bổ này đã phù hợp yêu cầu của Hội đồng kiểm tra tiến độ Khoa chưa ạ?
2. **Cách diễn đạt ranh giới phương ngữ `l/n` trong Chương 1, Chương 2 và Góc Phụ huynh**: Việc sử dụng khung `PCC-S` / `PCC-D` (Ben Phạm & McLeod, 2019) để gọi việc rèn cặp `l/n` là *"hỗ trợ chuẩn phát âm – chính tả học đường, tôn trọng phương ngữ gia đình, không gán nhãn bệnh lý"* đã sát với góp ý chuyên môn của thầy chưa ạ?
3. **Hướng xin xác nhận thư liên hệ dữ liệu `VLSP 2023 VMD`**: Thầy xem giúp dự thảo thư xin tiếp cận tập dữ liệu nghiên cứu gửi Ban tổ chức VLSP / SoICT–HUST ([data-request-letters.md](../research/data-request-letters.md)) và tổng quan công trình liên quan ([related-work.md](../research/related-work.md)) để nếu thuận lợi em xin chữ ký xác nhận hướng dẫn cho giai đoạn nghiên cứu tiếp nối.
