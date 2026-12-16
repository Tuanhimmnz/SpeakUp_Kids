# Bộ Hồ Sơ & Thư Học Thuật Xin Cấp Quyền Ngữ Liệu Giọng Nói Trẻ Em Phục Vụ Nghiên Cứu (`VLSP 2023 VMD` & Thu Mẫu Thực Địa Có Đồng Thuận)

- **Mã hạng mục**: `K-01` (Hồ sơ chuẩn bị lộ trình đóng hai cổng `G5-01` và `G5-03` theo đúng chuẩn đạo đức nghiên cứu và pháp luật Việt Nam)
- **Trạng thái dữ liệu hiện hành trong kho mã nguồn**: **`childConsentFieldDataUsed = false`** (`G5-01 = NOT_VERIFIED`, `G5-03 = NOT_VERIFIED`; xem [eval-final.md](../ai/eval-final.md), [dataset-license.md](./dataset-license.md) và [limitations-matrix.md](../defense/limitations-matrix.md)). Hiện chưa có bất kỳ bản thu giọng trẻ em thực địa nào được nạp vào quá trình huấn luyện hay đánh giá của hệ thống; mọi phép đo độ bền giọng cao trong đồ án đều được thực hiện minh bạch bằng biến đổi tín hiệu mô phỏng trên tập xác thực người lớn.
- **Mục đích tài liệu**: Chuẩn hóa trọn bộ ba biểu mẫu pháp lý – học thuật sẵn sàng trình Giảng viên hướng dẫn và Khoa Công nghệ thông tin – Trường Đại học Đại Nam ký xác nhận để: **(1)** Xin cấp quyền tiếp cận nghiên cứu phi thương mại bộ dữ liệu **VLSP 2023 Vietnamese Mispronunciation Detection (VMD)** từ Ban Tổ chức VLSP / Trường Công nghệ Thông tin và Truyền thông – Đại học Bách khoa Hà Nội (`SoICT–HUST`); và **(2)** Xin phép phối hợp thu mẫu giọng đọc ẩn danh có đồng thuận hai tầng tại cơ sở giáo dục mầm non – tiểu học qua phân hệ nội bộ `/quan-tri/thu-mau` ([recording-protocol.md](../data/recording-protocol.md)).

---

## 1. Mẫu Thư Học Thuật Gửi Ban Tổ Chức `VLSP` & Trường CNTT&TT – ĐH Bách Khoa Hà Nội (`SoICT–HUST`)

```text
CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc
---------------------------------------

Hà Nội, ngày ... tháng ... năm 2027

ĐƠN ĐỀ NGHỊ CẤP QUYỀN TIẾP CẬN DỮ LIỆU NGHIÊN CỨU HỌC THUẬT PHI THƯƠNG MẠI
(V/v: Xin tiếp cận bộ dữ liệu VLSP 2023 Vietnamese Mispronunciation Detection
phục vụ kiểm định mô hình Đồ án Tốt nghiệp đại học ngành Công nghệ thông tin)

Kính gửi: - Ban Tổ chức Hội thảo Quốc tế về Xử lý Ngôn ngữ và Tiếng nói Tiếng Việt (VLSP)
          - Nhóm Nghiên cứu Xử lý Tiếng nói — Trường Công nghệ Thông tin và Truyền thông,
            Đại học Bách khoa Hà Nội (SoICT – HUST)

1. Thông tin người đề nghị và đơn vị đào tạo:
   - Họ và tên sinh viên: Dương Trọng Tuấn
   - Mã sinh viên: 1771020715          Lớp: CNTT 17-08
   - Khoa: Công nghệ thông tin — Trường Đại học Đại Nam
   - Giảng viên hướng dẫn khoa học: ThS. Lê Tuấn Anh
   - Tên đề tài Đồ án Tốt nghiệp: "Xây dựng nền tảng luyện nói tương tác và theo dõi
     tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ" (Hệ thống SpeakUp Kids)

2. Lý do và mục đích nghiên cứu khoa học:
   Trong khuôn khổ Đồ án Tốt nghiệp đại học, em nghiên cứu xây dựng bộ đánh giá phát âm
   tiếng Việt cấp âm vị và 6 thanh điệu miền Bắc (wav2vec2-vi-north-pron-v2, chạy nội bộ
   qua ONNX Runtime trên CPU) nhằm hỗ trợ trẻ 4–8 tuổi luyện phát âm chuẩn chính tả học
   đường tại gia đình dưới sự đồng hành phi lâm sàng của phụ huynh.

   Do tuân thủ nghiêm ngặt quy định đạo đức nghiên cứu và Luật Bảo vệ dữ liệu cá nhân số
   91/2025/QH15, hiện tại đề tài tuyệt đối chưa tự ý thu thập dữ liệu giọng trẻ em khi chưa
   có quy trình thẩm định đạo đức, mà mới đánh giá trên ngữ liệu người lớn bản quyền mở và
   các phép biến đổi phổ mô phỏng (cao độ F0, dịch formant thanh đạo).

   Qua khảo sát các công trình công bố tại VLSP 2023 và Interspeech 2023–2024 (Huu và cộng
   sự, 2023; Nguyen & Tran, 2024), em được biết bộ dữ liệu VLSP 2023 Challenge on Vietnamese
   Mispronunciation Detection (VMD) do Trường CNTT&TT – ĐH Bách khoa Hà Nội phối hợp cùng
   Hội Tâm lý – Giáo dục học Việt Nam xây dựng là bộ ngữ liệu chuẩn quý giá nhất hiện nay
   gồm bản thu phát âm trẻ em Việt Nam 5–7 tuổi được 20 chuyên gia gán nhãn mức âm vị cùng
   tập đối chứng âm tiết 6 thanh điệu. Vì vậy, em kính đề nghị Quý Ban Tổ chức và Quý Trường
   xem xét cho phép em được ký Thỏa thuận sử dụng dữ liệu phi thương mại (VLSP EULA) để
   kiểm định độc lập độ chính xác phát hiện lỗi âm vị của mô hình nghiên cứu.

3. Cam kết tuân thủ bản quyền, bảo mật và đạo đức dữ liệu:
   Nếu được chấp thuận cấp quyền tiếp cận, em và Giảng viên hướng dẫn xin cam kết:
   (a) Chỉ sử dụng bộ dữ liệu duy nhất cho mục đích nghiên cứu học thuật và báo cáo kết quả
       tổng hợp (PER, F1, Tone Accuracy) trong cuốn thuyết minh Đồ án Tốt nghiệp; tuyệt đối
       KHÔNG sử dụng cho bất kỳ mục đích thương mại nào.
   (b) Lưu trữ dữ liệu hoàn toàn ngoại tuyến trên máy trạm nghiên cứu có kiểm soát truy cập;
       tuyệt đối KHÔNG sao chép, chia sẻ lại cho bên thứ ba, KHÔNG đưa tệp âm thanh gốc,
       bản chép lời cá nhân hay trọng số mô hình huấn luyện từ dữ liệu hạn chế lên kho mã
       nguồn công khai (GitHub) hoặc máy chủ trực tuyến.
   (c) Tuyệt đối KHÔNG cố gắng định danh lại người nói, KHÔNG sử dụng dữ liệu vào mục đích
       tổng hợp hay nhân bản giọng nói trẻ em.
   (d) Trích dẫn và ghi công đầy đủ Ban Tổ chức VLSP 2023, Trường CNTT&TT – ĐH Bách khoa
       Hà Nội, Hội Tâm lý – Giáo dục học Việt Nam và các bài báo gốc theo đúng quy định của
       Thỏa thuận sử dụng dữ liệu.
   (e) Xóa sạch bản sao cục bộ và gửi xác nhận hủy dữ liệu ngay khi hết thời hạn cấp phép
       hoặc khi có yêu cầu từ Quý Ban Tổ chức.

Em xin trân trọng cảm ơn sự quan tâm, tạo điều kiện của Quý Ban Tổ chức và Quý Thầy/Cô!

   XÁC NHẬN CỦA GIẢNG VIÊN HƯỚNG DẪN                 SINH VIÊN ĐỀ NGHỊ
         (Ký và ghi rõ họ tên)                      (Ký và ghi rõ họ tên)



           ThS. Lê Tuấn Anh                            Dương Trọng Tuấn

                 XÁC NHẬN CỦA KHOA CÔNG NGHỆ THÔNG TIN
                         TRƯỜNG ĐẠI HỌC ĐẠI NAM
                        (Ký tên và đóng dấu xác nhận)
```

---

## 2. Mẫu Thư Ngỏ / Công Văn Xin Phối Hợp Thu Mẫu Giọng Đọc Ẩn Danh Tại Trường Mầm Non – Tiểu Học

```text
CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc
---------------------------------------

Hà Nội, ngày ... tháng ... năm 2027

THƯ ĐỀ NGHỊ PHỐI HỢP KHẢO SÁT VÀ THU MẪU GIỌNG ĐỌC TIẾNG VIỆT ẨN DANH
PHỤC VỤ NGHIÊN CỨU KHOA HỌC GIÁO DỤC PHI LÂM SÀNG

Kính gửi: - Ban Giám hiệu Trường [Mầm non / Tiểu học ...........................]
          - Quý Thầy/Cô giáo và Quý Phụ huynh học sinh

1. Đơn vị và nhóm thực hiện nghiên cứu:
   - Sinh viên thực hiện Đồ án Tốt nghiệp: Dương Trọng Tuấn (Mã SV: 1771020715, Lớp CNTT 17-08)
   - Giảng viên hướng dẫn: ThS. Lê Tuấn Anh
   - Đơn vị đào tạo: Khoa Công nghệ thông tin — Trường Đại học Đại Nam
   - Đề tài: "Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn
     trong phát triển ngôn ngữ" (SpeakUp Kids)

2. Mục tiêu và ý nghĩa giáo dục của đợt thu mẫu:
   Nhằm hiệu chuẩn độ chính xác của công cụ hỗ trợ trẻ 4–8 tuổi rèn phát âm chuẩn chính tả
   tiếng Việt (các cặp âm đầu l/n, s/x, tr/ch, thanh điệu hỏi/ngã và âm cuối vần -n/-ng,
   -t/-c, -m/-p), nhóm nghiên cứu kính đề nghị Ban Giám hiệu xem xét cho phép tổ chức buổi
   thu mẫu giọng đọc từ đơn ngắn hoàn toàn tự nguyện và ẩn danh dưới sự đồng ý bằng văn bản
   của từng Phụ huynh.

3. Quy trình thực hiện an toàn, thân thiện với trẻ nhỏ:
   - Thời lượng mỗi trẻ: chỉ từ 05 đến 07 phút dưới hình thức trò chơi gọi tên tranh minh họa
     gần gũi (quả na, chiếc lá, ngôi sao, quyển vở...), đọc 15–20 từ đơn/cặp từ ngắn chuẩn
     học đường qua phân hệ thu mẫu nội bộ (/quan-tri/thu-mau, định dạng 16 kHz PCM WAV).
   - Luôn có giáo viên của lớp hoặc cha/mẹ ngồi cạnh đồng hành; tuyệt đối không chấm điểm,
     không báo đúng/sai trên màn hình, không thực hiện bất kỳ đánh giá hay kết luận y khoa nào.
   - Trẻ có toàn quyền từ chối hoặc dừng nghỉ ngay lập tức bất cứ lúc nào nếu không hào hứng.

4. Cam kết tuân thủ pháp luật bảo vệ dữ liệu trẻ em Việt Nam:
   Quy trình thu thập và quản lý mẫu âm thanh tuân thủ nghiêm ngặt:
   - Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 (Điều 24 về bảo vệ dữ liệu cá nhân trẻ em
     và Điều 31 về bảo vệ dữ liệu sinh trắc học giọng nói) cùng Nghị định số 356/2025/NĐ-CP;
   - Luật Trẻ em số 102/2016/QH13 (Điều 21 về quyền bí mật đời sống riêng tư và Điều 54 về
     tham vấn, ghi nhận ý kiến đồng thuận của trẻ em từ đủ 07 tuổi trở lên).
   Cụ thể:
   (a) Chỉ thu âm sau khi Phụ huynh đã ký Phiếu đồng thuận chủ động (và trẻ từ đủ 07 tuổi
       trở lên đã xác nhận đồng ý tham gia).
   (b) Ẩn danh hóa hoàn toàn ngay từ thời điểm thu: mỗi bản thu chỉ gắn mã kỹ thuật ngẫu
       nhiên (child001..child099) phục vụ chia tách bất giao người đọc 60% / 20% / 20%;
       KHÔNG lưu họ tên, ngày sinh, lớp học, hình ảnh khuôn mặt hay địa chỉ gia đình trong
       tệp âm thanh và tệp siêu dữ liệu.
   (c) Toàn bộ tệp WAV chỉ xử lý cục bộ ngoại tuyến, KHÔNG tải lên dịch vụ đám mây bên thứ ba,
       KHÔNG đưa lên kho mã nguồn Git; Phụ huynh có quyền yêu cầu xóa vĩnh viễn toàn bộ bản
       thu theo mã phiếu bất kỳ lúc nào mà không cần nêu lý do.

Hồ sơ đính kèm thư gồm: (1) Danh mục từ đơn & cặp từ tối thiểu đã kiểm duyệt nội dung;
(2) Quy trình kỹ thuật thu âm 16 kHz; và (3) Mẫu Phiếu đồng thuận hai tầng gửi Phụ huynh.

Nhóm nghiên cứu rất mong nhận được sự xem xét, hỗ trợ của Ban Giám hiệu Nhà trường!

   GIẢNG VIÊN HƯỚNG DẪN             ĐẠI DIỆN NHÀ TRƯỜNG             SINH VIÊN THỰC HIỆN
  (Ký và ghi rõ họ tên)           (Ý kiến phê duyệt & dấu)         (Ký và ghi rõ họ tên)



     ThS. Lê Tuấn Anh                                                Dương Trọng Tuấn
```

---

## 3. Mẫu Phiếu Thông Tin & Đồng Thuận Hai Tầng Của Phụ Huynh và Trẻ Em (`Chuẩn Luật 91/2025/QH15`)

Biểu mẫu này bổ sung đầy đủ căn cứ pháp lý mới nhất (**Luật Bảo vệ dữ liệu cá nhân số `91/2025/QH15`**, **Nghị định số `356/2025/NĐ-CP`**, **Luật Trẻ em số `102/2016/QH13`**) và cơ chế đồng thuận hai tầng cho trẻ từ đủ 07 tuổi trở lên, đồng bộ trực tiếp với quy trình kỹ thuật tại [recording-protocol.md](../data/recording-protocol.md):

```text
PHIẾU THÔNG TIN VÀ XÁC NHẬN ĐỒNG THUẬN THU MẪU GIỌNG ĐỌC NGHIÊN CỨU HỌC THUẬT
(Áp dụng theo Điều 24, Điều 31 Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15;
Nghị định số 356/2025/NĐ-CP và Điều 21, Điều 54 Luật Trẻ em số 102/2016/QH13)

Mã số ẩn danh cấp cho phiếu này (phụ huynh giữ liên phần dưới để tra cứu/yêu cầu xóa):
Mã người đọc ẩn danh: [ child___ ]      Nhóm độ tuổi: [ ] 4–6 tuổi    [ ] 7–8 tuổi (từ đủ 07 tuổi)
Bối cảnh phương ngữ gia đình: [ ] Miền Bắc (NORTH_STANDARD)   [ ] Đa ngữ / Vùng miền khác

1. MỤC ĐÍCH VÀ PHẠM VI XỬ LÝ DỮ LIỆU DUY NHẤT:
   - Bản thu âm giọng đọc 15–20 từ đơn tiếng Việt (16 kHz Mono PCM WAV, tổng thời lượng
     khoảng 5 phút) chỉ dùng để đánh giá và hiệu chuẩn độ chính xác mức âm vị của mô hình
     nghiên cứu học thuật SpeakUp Kids (Khoa Công nghệ thông tin – Trường Đại học Đại Nam).
   - Đây là hoạt động nghiên cứu kỹ thuật phần mềm giáo dục, KHÔNG phải khám hay chẩn đoán
     y khoa, KHÔNG đánh giá năng lực học tập của trẻ tại trường.

2. BIỆN PHÁP BẢO VỆ DỮ LIỆU SINH TRẮC HỌC GIỌNG NÓI VÀ QUYỀN CỦA GIA ĐÌNH:
   - Không ghi họ tên thật, ngày sinh hay trường lớp của trẻ vào tệp âm thanh.
   - Xử lý hoàn toàn nội bộ ngoại tuyến; không truyền lên đám mây thương mại bên thứ ba;
     không dùng để tổng hợp/nhân bản giọng nói; không công bố tệp âm thanh ra công chúng.
   - Thời hạn lưu trữ phục vụ nghiên cứu tối đa không quá thời hạn đề tài được phê duyệt
     (hoặc xóa ngay lập tức trong vòng 24 giờ kể từ khi Phụ huynh thông báo mã [ child___ ]
     yêu cầu rút lại sự đồng ý, không kèm bất kỳ điều kiện nào).

3. TẦNG 1 — XÁC NHẬN ĐỒNG Ý CHỦ ĐỘNG CỦA CHA / MẸ / NGƯỜI GIÁM HỘ HỢP PHÁP
   (Mặc định để trống; chỉ thu âm khi Phụ huynh tự tay đánh dấu xác nhận đủ cả hai mục):
   [ ] Tôi đã đọc, hiểu rõ mục đích nghiên cứu phi lâm sàng, phương thức bảo mật nội bộ
       và quyền rút lại sự đồng ý bất cứ lúc nào đối với mã ẩn danh [ child___ ].
   [ ] Tôi tự nguyện đồng ý cho con/trẻ do tôi giám hộ tham gia buổi đọc từ đơn thu mẫu
       ẩn danh nêu trên.

   Ngày ..../..../2027    Chữ ký & Họ tên Người giám hộ (lưu riêng trên bản giấy niêm phong,
                          tuyệt đối không nhập vào cơ sở dữ liệu máy tính):
                          .................................................................

4. TẦNG 2 — GHI NHẬN SỰ ĐỒNG THUẬN CỦA TRẺ EM TỪ ĐỦ 07 TUỔI TRỞ LÊN (Nhóm 7–8 tuổi)
   (Người hướng dẫn đọc chậm, rõ lời giải thích sau cho trẻ nghe khi có mặt Phụ huynh:
   "Hôm nay con sẽ xem tranh và đọc to một số từ tiếng Việt quen thuộc vào micro trong
   khoảng 5 phút để giúp các anh chị dạy máy tính nghe tiếng Việt tốt hơn. Không có điểm
   số và không có đúng sai. Nếu lúc nào con mỏi hoặc không muốn đọc nữa, con chỉ cần nói
   dừng lại là mình nghỉ ngay. Con có vui vẻ tham gia không?")
   [ ] Trẻ hiểu và tự nguyện đồng ý tham gia        [ ] Trẻ chưa muốn tham gia (DỪNG NGAY)

   Xác nhận của Nghiên cứu viên / Giáo viên chứng kiến: ...................................
```

---

## 4. Quy Tắc Kiểm Soát Kỹ Thuật Trước Khi Mở Cổng Dữ Liệu Trẻ Em (`G5-01` & `G5-03`)

Để bảo đảm tính nhất quán giữa hồ sơ giấy tờ và hàng rào kỹ thuật trong kho mã nguồn, chỉ khi hoàn tất đủ 5 điều kiện kiểm toán sau thì dự án mới được phép chuyển trạng thái từ dữ liệu mô phỏng sang kiểm định giọng trẻ thật:

| Bước | Điều kiện bắt buộc | Cơ chế cưỡng chế tương ứng trong kho mã nguồn |
|---|---|---|
| **1** | Có văn bản chấp thuận cấp dữ liệu của Ban Tổ chức `VLSP` (`VLSP 2023 VMD`) hoặc văn bản phê duyệt thu mẫu của đơn vị giáo dục phối hợp (`irbApprovalRef`) | Bộ kiểm tra `manifest_validator.py` (`EthicalTrainingFirewall`) chặn cứng `CHILD_SPEECH_BLOCKED` nếu `isChildSpeech = true` mà thiếu `irbApprovalRef` hợp lệ. |
| **2** | Hoàn tất 100% phiếu đồng thuận chủ động của phụ huynh (`guardianTrainingConsentRef`) và xác nhận tầng 2 cho toàn bộ trẻ `7–8` tuổi | Cổng kiểm toán pháp lý `scripts/vn-law-audit.ts` (`VNL-PDP-01`, `VNL-PDP-02`, `VNL-PDP-03`) và quy trình thu mẫu `/quan-tri/thu-mau`. |
| **3** | Toàn bộ tệp âm thanh `.wav` và tệp manifest không chứa bất kỳ trường định danh cá nhân nào (`childId`, họ tên, email, ngày sinh) | Bộ quét `FORBIDDEN_CHILD_PII_FIELD` trong `manifest_validator.py` và quy ước mã ẩn danh `child001..child099` tại [recording-protocol.md](../data/recording-protocol.md). |
| **4** | Phân chia tập dữ liệu bất giao hoàn toàn về người đọc (`60% train / 20% val / 20% test`, giao tập `speaker_id == ∅` và giao mã băm `SHA-256 == ∅`) | Kiểm chứng tự động chống rò rỉ người nói (`SPEAKER_LEAKAGE_DETECTED`) trước mọi phép đo `PER`, `F1`, `Tone Acc` và `falsePraiseRate`. |
| **5** | Cô lập tuyệt đối tệp âm thanh nhị phân trong thư mục ngoại tuyến `.local/`, không bao giờ đưa lên Git hay gói mã nguồn nộp Khoa | Khóa cứng trong `.gitignore` và kiểm tra tự động qua cổng số 10 `node scripts/prepush-check.mjs --all` (`FORBIDDEN_PATH` & `FORBIDDEN_EXTENSION`). |
