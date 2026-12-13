# CHƯƠNG 1: TỔNG QUAN ĐỀ TÀI NGHIÊN CỨU VÀ ĐỊNH VỊ SẢN PHẨM

Chương mở đầu trình bày bối cảnh thực tiễn của bài toán hỗ trợ trẻ em Việt Nam trong độ tuổi 4–8 rèn luyện lời nói và phát âm tiếng Việt tại gia đình, khảo sát các công trình ngữ âm học, mô hình nhận dạng tiếng nói tự động và các nền tảng công nghệ giáo dục (EdTech) hiện có để làm rõ khoảng trống nghiên cứu. Trên cơ sở đó, chương này xác lập mục tiêu, phạm vi kỹ thuật, ranh giới đạo đức phi lâm sàng và những đóng góp mới của hệ thống **SpeakUp Kids** kiến trúc đa dịch vụ tích hợp nhận dạng tiếng nói nội bộ và đối chiếu âm vị tiếng Việt ([ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md), [Nghiên cứu nâng cấp](../overnight/20261127/RESEARCH_V31.md)).

---

## 1.1. Đặt Vấn Đề và Bối Cảnh Thực Tiễn

Giai đoạn từ **4 đến 8 tuổi** (bao gồm lứa tuổi mẫu giáo nhỡ, mẫu giáo lớn `4–6` tuổi và giai đoạn đầu bậc tiểu học lớp 1 – lớp 2 `7–8` tuổi) là "cửa sổ vàng" trong quá trình hoàn thiện hệ thống vận động cấu âm (*articulatory motor control*) và nhận thức âm vị (*phonological awareness*) của trẻ em Việt Nam. Ở độ tuổi này, trẻ chuyển dịch mạnh mẽ từ vốn từ đơn lẻ trong sinh hoạt gia đình sang ngôn ngữ mạch lạc phục vụ giao tiếp học đường, tập đánh vần, tập đọc thành tiếng và kể chuyện theo ngữ cảnh.

Trong thực tiễn giáo dục mầm non và tiểu học tại Việt Nam, rất nhiều trẻ trong độ tuổi 4–8 gặp các hiện tượng **biến âm phát triển tự nhiên** hoặc nhầm lẫn các cặp âm vị có vị trí cấu âm gần nhau trong tiếng Việt — điển hình là nhầm lẫn phụ âm đầu `l/n` (*"nón lá"* đọc thành *"lón lá"* hoặc *"nón ná"*), `tr/ch` (*"con trâu"* ↔ *"con châu"*), `s/x` (*"chim sẻ"* ↔ *"chim xẻ"*), `r/d/gi` (*"con rùa"* ↔ *"con dùa"*), hoặc chưa phân biệt rõ đường lượn cao độ của cặp thanh điệu `hỏi/ngã` (*"quyển vở"* ↔ *"quyển vỡ"*). Để hình thành phản xạ phát âm tròn vành rõ chữ, các nguyên lý sư phạm ngôn ngữ đều chỉ ra rằng **sự lặp lại đều đặn hằng ngày trong các phiên ngắn 5–10 phút tại gia đình**, dưới sự khích lệ tích cực của cha mẹ, đóng vai trò quyết định hơn nhiều so với những buổi học dồn nén kéo dài nhưng thưa thớt.

Tuy nhiên, quá trình đồng hành luyện nói tại gia đình hiện đang vấp phải **4 rào cản thực tiễn lớn**:

1. **Thiếu lộ trình bậc thang sư phạm rõ ràng cho phụ huynh**: Đa số phụ huynh không được đào tạo chuyên môn về ngữ âm học nên thường cho trẻ đọc lặp đi lặp lại các từ khó một cách rời rạc mà thiếu bước khởi động khẩu hình (vị trí đặt đầu lưỡi, độ mở môi, hướng luồng hơi) và thiếu sự chuyển tiếp tuần tự từ âm vị → âm tiết/thanh điệu → từ ghép/từ láy → câu khung giao tiếp → hội thoại kể chuyện.
2. **Sự nhàm chán và áp lực tâm lý khi luyện nói truyền thống**: Trẻ 4–8 tuổi có thời gian duy trì chú ý ngắn và rất nhạy cảm với sự chê trách. Các bài tập đọc thẻ chữ tĩnh hoặc các ứng dụng chấm điểm kiểu *"Sai rồi / Đạt 42%"* dễ khiến trẻ nản lòng, sợ mở miệng nói hoặc sinh tâm lý chống đối.
3. **Thiếu công cụ tương tác giọng nói tiếng Việt thời gian thực chuyên biệt**: Nhiều ứng dụng trò chơi cho trẻ em chỉ dừng ở thao tác chạm màn hình cảm ứng (*tap-only*) hoặc chỉ đo cường độ âm thanh thô (hét to là thắng) mà không nhận diện thực sự âm tiết và thanh điệu tiếng Việt bé vừa phát âm.
4. **Rủi ro xâm phạm quyền riêng tư đối với dữ liệu giọng nói trẻ em**: Bản thu giọng nói của trẻ em là dữ liệu sinh trắc học và dữ liệu cá nhân nhạy cảm đặc biệt. Việc tự động gửi luồng âm thanh thô từ phòng khách gia đình lên các dịch vụ đám mây thương mại nước ngoài khi chưa có cơ chế đồng thuận hai tầng, chưa có hàng rào thu hồi tức thời và chưa giới hạn vòng đời lưu trữ tiềm ẩn nguy cơ vi phạm nghiêm trọng pháp luật bảo vệ dữ liệu cá nhân và trẻ em tại Việt Nam.

Từ những bức thiết đó, việc nghiên cứu và hiện thực hóa **SpeakUp Kids** — một hệ thống luyện phát âm và giao tiếp tiếng Việt tại gia đình kết hợp **Tháp Ngữ âm Khoa học 5 Bậc**, **Thế giới Trò chơi Điều khiển bằng Giọng nói trực quan Thời gian thực**, **Mô hình Nhận dạng Tiếng nói `PhoWhisper` Nội bộ Zero-PII** và **Hệ thống Quản trị Học liệu & Hồ sơ Tổng thể (Hệ thống Quản trị Học liệu & Hồ sơ)** — mang ý nghĩa khoa học, thực tiễn và nhân văn sâu sắc.

---

## 1.2. Tổng Quan Tình Hình Nghiên Cứu và Các Hệ Thống Liên Quan

### 1.2.1. Các nghiên cứu nền tảng về ngữ âm học và dạy phát âm tiếng Việt

Về mặt ngôn ngữ học lý thuyết, công trình kinh điển *Ngữ âm tiếng Việt* của **Đoàn Thiện Thuật** và các nghiên cứu về âm tiết học của **Cao Xuân Hạo** đã xác lập đặc trưng loại hình ngôn ngữ đơn lập, phân tiết tính của tiếng Việt: mỗi âm tiết (*tiếng*) đồng thời là một đơn vị phát âm tự nhiên và thường trùng với một hình vị, có cấu trúc chặt chẽ gồm **Âm đầu** (*Initial*), **Vần** (*Rhyme* = Âm đệm + Âm chính + Âm cuối) và **Thanh điệu** (*Tone* — 6 thanh phủ lên toàn bộ phần hữu thanh của âm tiết). Khác với tiếng Anh vốn nhấn mạnh cụm phụ âm cuối đa tầng (*consonant clusters* như `-sts`, `-sks`) và trọng âm từ (*lexical stress*), độ rõ nghĩa của tiếng Việt phụ thuộc sống còn vào sự đối lập vị trí cấu âm của phụ âm đầu, độ mở nguyên âm đôi/ba và đường lượn tần số cơ bản $F_0$ của 6 thanh điệu.

Trong lĩnh vực phương pháp giáo dục ngôn ngữ cho trẻ nhỏ, các công trình của **Nguyễn Thị Ly Kha** (*Ngữ âm học với việc dạy học tiếng Việt ở tiểu học* và các tài liệu rèn phát âm cho trẻ mầm non) đã phân tích hệ thống lỗi phát âm phổ biến theo lứa tuổi và phương ngữ, đồng thời nhấn mạnh phương pháp **Cặp đối lập tối thiểu (*Minimal Pairs*)** kết hợp trực quan hóa vị trí răng – môi – lưỡi và trò chơi đồng dao, từ láy giàu nhạc điệu để giúp trẻ tự điều chỉnh cấu âm một cách tự nhiên.

### 1.2.2. Phương pháp Tháp Cấu âm – Âm vị học (*Articulation & Phonological Hierarchy*)

Trong giáo dục âm ngữ quốc tế (theo khung lý thuyết cổ điển của **Charles Van Riper** và phương pháp can thiệp âm vị học hiện đại của **Caroline Bowen**), quá trình hình thành và tự động hóa một kỹ năng phát âm ở trẻ em không bao giờ nhảy vọt ngay vào câu dài, mà luôn tuân theo một **Tháp phân bậc khoa học 5–6 tầng** (*Articulation Hierarchy*):
1. **Tầng Cô lập & Đặt vị trí cấu âm (*Isolation & Placement*)**: Nhận biết vị trí lưỡi, môi và luồng hơi của âm vị mục tiêu.
2. **Tầng Âm tiết & Cặp đối lập tối thiểu (*Syllables & Minimal Contrast*)**: Ghép âm đầu với nguyên âm và thanh điệu, phân biệt hai từ chỉ khác nhau duy nhất một nét khu biệt âm vị (ví dụ *"lá"* ↔ *"ná"*).
3. **Tầng Từ vựng đa vị trí (*Words across Positions*)**: Luyện âm mục tiêu trong từ đơn, từ ghép chính phụ/đẳng lập và từ láy hai âm tiết.
4. **Tầng Cụm từ & Câu khung (*Carrier Phrases*)**: Đưa từ mục tiêu vào khung câu lặp có nhịp điệu ổn định (3–8 âm tiết) để rèn sự chuyển tiếp đồng cấu âm (*coarticulation*).
5. **Tầng Hội thoại & Kể chuyện ngữ cảnh (*Connected Speech & Narrative Carryover*)**: Sử dụng lời nói chủ động để trả lời câu hỏi tình huống và dẫn dắt câu chuyện.

Đồ án SpeakUp Kids kế thừa trực tiếp khung lý thuyết này và bản địa hóa thành **Lộ trình Khoa học 5 Bậc tiếng Việt (`STAGE_1_ARTICULATION` → `STAGE_5_DIALOGUE_STORY`)** gắn liền với đặc trưng âm tiết và thanh điệu tiếng Việt.

### 1.2.3. Nghiên cứu nhận dạng tiếng nói tự động tiếng Việt (`Whisper` & `PhoWhisper`)

Sự ra đời của kiến trúc Transformer Encoder–Decoder quy mô lớn **Whisper** (Radford và cộng sự, OpenAI, 2023) đã tạo bước ngoặt cho nhận dạng tiếng nói đa ngôn ngữ nhờ huấn luyện giám sát yếu trên 680.000 giờ âm thanh. Tuy nhiên, do tiếng Việt chỉ chiếm tỷ lệ nhỏ trong tập huấn luyện gốc của Whisper đa ngữ, các biến thể `whisper-tiny` và `whisper-base` gốc có tỷ lệ lỗi từ (`WER`) rất cao đối với tiếng Việt có dấu.

Năm 2024, nhóm nghiên cứu **VinAI Research** (Lê Thế Tài và cộng sự, công bố tại *ICASSP 2024*) đã giới thiệu họ mô hình **`PhoWhisper`**, được tinh chỉnh chuyên sâu trên 844 giờ ngữ liệu tiếng Việt đa phương ngữ, thiết lập chuẩn mực mới (State-of-the-Art) cho ASR tiếng Việt. Dù vậy, qua thực nghiệm trực tiếp trong đồ án ([Báo cáo Benchmark ASR](../ai/benchmark-report.md)), khi áp dụng `PhoWhisper` nguyên bản vào bài toán trẻ/phụ huynh đọc **từ đơn hoặc cụm từ ngắn (0,5 – 2,0 giây)** thu qua microphone trình duyệt nén `WebM/Opus`, có hai thách thức kỹ thuật nghiêm trọng xuất hiện:
- **Hiện tượng lặp đuôi ảo giác (*Short-Utterance Looping*)**: Do được huấn luyện chủ yếu trên câu đọc dài, khi gặp âm thanh từ đơn ngắn sau bước cắt khoảng lặng VAD, bộ giải mã của `PhoWhisper-base` gốc dễ đánh mất token thời gian kết thúc `<|t_end|>` và sinh lặp chuỗi vô nghĩa (`"ofin. ofin."`), đẩy `CER` vọt lên trên `1.70`.
- **Suy giảm miền âm học (*Codec & Room Domain Shift*)**: Bộ mã hóa `Opus` tốc độ bit thấp (`28–48 kbps`) của WebRTC/`MediaRecorder` kết hợp tạp âm phòng gia đình làm suy hao năng lượng tần số cao ($4\text{–}8\,\text{kHz}$) của các phụ âm xát tiếng Việt (`s/x`, `tr/ch`).

Việc giải quyết đồng thời hai bài toán này ngay trên phần cứng cục bộ với lượng tử hóa `CTranslate2 int8` là một trọng tâm nghiên cứu kỹ thuật của đồ án.

### 1.2.4. Khảo sát các ứng dụng hiện có và phân tích khoảng trống nghiên cứu

Bảng 1.1 đối sánh các hệ thống tiêu biểu hiện nay với kiến trúc **SpeakUp Kids**:

| Tiêu chí đối sánh | Elsa Speak / Duolingo | Speech Blubs / Otsimo | Ứng dụng Học vần Tiếng Việt phổ thông | **SpeakUp Kids (— Đồ án này)** |
|---|---|---|---|---|
| **Ngôn ngữ & Đối tượng trọng tâm** | Tiếng Anh / Đa ngữ (chủ yếu người lớn & thanh thiếu niên) | Tiếng Anh / Châu Âu (trẻ nhỏ) | Tiếng Việt (trẻ mầm non & tiểu học) | **Tiếng Việt chuyên sâu cho trẻ 4–8 tuổi & Gia đình** |
| **Xử lý 6 Thanh điệu & 10 Nhóm Đối lập Âm vị Tiếng Việt** | Không hỗ trợ hệ thanh điệu tiếng Việt | Không hỗ trợ tiếng Việt | Chỉ phát âm mẫu tĩnh, không có ASR đối sánh cặp âm | **Phân rã `Âm đầu + Vần/Âm cuối + 6 Thanh`, căn chỉnh Needleman–Wunsch, đối chiếu mù 2AFC 10 nhóm & vẽ đường lượn `F0` 60fps** |
| **Cấu trúc giáo trình Âm ngữ học** | Bài học giao tiếp ngoại ngữ | Thẻ từ đơn & video bắt chước miệng | Bảng chữ cái & ghép vần đọc viết | **Tháp Khoa học 5 Bậc (`Khẩu hình` → `Cặp thanh` → `Từ ghép/láy` → `Câu khung` → `Kể chuyện`)** |
| **Cơ chế Game điều khiển bằng giọng nói thật** | Luyện đọc câu truyền thống | Chủ yếu chạm màn hình / hiệu ứng camera | Trắc nghiệm chạm chọn đáp án | **3 Trò chơi Giọng nói Canvas 60fps mặc định `VOICE_AI_LIVE` nối thẳng `PhoWhisper` nội bộ** |
| **Định vị đạo đức & Phản hồi sư phạm** | Chấm điểm `%` độ giống giọng bản xứ (`0–100%`) | Khích lệ bằng huy hiệu | Chấm đúng/sai nhị phân | **Phi lâm sàng, `0` ký hiệu `%`, ẩn kết quả khi bé nói, nút Phụ huynh 1 chạm mở Sao khích lệ** |
| **Quyền riêng tư giọng nói & Tuân thủ Luật VN 2025–2026** | Xử lý trên đám mây thương mại | Xử lý đám mây / thu phí thuê bao | Thường gắn quảng cáo bên thứ ba | **ASR nội bộ 100% (`127.0.0.1`), đồng thuận 2 tầng trẻ `7–8` tuổi, `dataEpoch` + lưu 30 ngày, `0` ad pixel** |
| **Quản trị Học liệu & Hồ sơ Tổng thể** | Đóng kín phía nhà phát triển | Không có CMS mở cho đơn vị giáo dục | Tĩnh, cố định trong gói cài đặt | **Hệ thống Quản trị Học liệu & Hồ sơ có kiểm toán (`SystemAuditEvent` / `AuditEvent`)** |

**Kết luận khoảng trống nghiên cứu**: Hiện chưa có một nền tảng mở, tuân thủ đầy đủ khung pháp lý dữ liệu trẻ em Việt Nam 2025–2026 nào kết hợp đồng bộ **(1) Tháp ngữ âm tiếng Việt 5 Bậc có mô hình khẩu hình trực quan**, **(2) Mô hình `PhoWhisper` tinh chỉnh câu ngắn chống nhiễu micro chạy cục bộ**, **(3) Engine trò chơi trực quan phản hồi đồng thời cao độ $F_0$ thời gian thực lẫn căn chỉnh từng âm tiết**, và **(4) Hệ thống Quản trị Học liệu & Hồ sơ phục vụ quản trị toàn trình**.

---

## 1.3. Mục Tiêu Nghiên Cứu của Đồ Án

### 1.3.1. Mục tiêu tổng quát

Thiết kế, hiện thực hóa và kiểm chứng thực nghiệm hệ thống phần mềm đa nền tảng **SpeakUp Kids ** giúp trẻ em Việt Nam 4–8 tuổi hào hứng rèn luyện phát âm và giao tiếp tiếng Việt tại nhà cùng phụ huynh thông qua thế giới quần đảo trực quan, phòng khẩu hình trực quan và 3 trò chơi điều khiển bằng giọng nói thật, đồng thời cung cấp công cụ biên tập học liệu 5 Bậc và quản trị hồ sơ chi tiết an toàn, minh bạch, tuân thủ nghiêm ngặt pháp luật Việt Nam.

```mermaid
flowchart TD
    ROOT["Hệ sinh thái SpeakUp Kids (Phi lâm sàng · Zero-PII)"]
    ROOT --> C1["Trụ cột 1: Tháp Ngữ âm Tiếng Việt 5 Bậc (Khẩu hình -> Kể chuyện)"]
    ROOT --> C2["Trụ cột 2: PhoWhisper CTranslate2 int8 Nội bộ (:8001) & Needleman-Wunsch"]
    ROOT --> C3["Trụ cột 3: Thế giới 4D, Gương soi Cục bộ & 3 Game Giọng nói Canvas 60fps"]
    ROOT --> C4["Trụ cột 4: Tinh gọn 3 Vai trò & Master Admin CMS Tổng 360 Có Kiểm toán"]
    C1 --> LAW["Tuân thủ Luật VN 2025-2026 (91/2025/QH15 · 356/2025/NĐ-CP · 102/2016/QH13 · 134/2025/QH15)"]
    C2 --> LAW
    C3 --> LAW
    C4 --> LAW
```

### 1.3.2. Năm mục tiêu kỹ thuật cụ thể và đối chiếu 15 yêu cầu cốt lõi (`R-01` → `R-15`)

1. **Mục tiêu Ngữ âm & Giáo trình 5 Bậc**: Xây dựng bộ phân tích âm tiết tiếng Việt chuẩn Unicode `NFC`, thuật toán căn chỉnh câu đa âm tiết `analyzeVietnameseUtteranceAlignment` có khoan dung theo độ tuổi (`4–6` và `7–8`) và biên soạn kho học liệu chuẩn hóa trải đều từ Bậc 1 (Khẩu hình) đến Bậc 5 (Hội thoại & Truyện kể).
2. **Mục tiêu AI Nhận dạng Giọng nói Nội bộ**: Tích hợp và tinh chỉnh họ **14 mô hình `PhoWhisper` ghim cứng `SHA-256`** lượng tử hóa `CTranslate2 int8` (dẫn đầu bởi `phowhisper-base-vi-5stage-v4` chạy trực tiếp trên `:8001` và `phowhisper-small-vi-5stage-v3` qua nội suy `WiSE-FT`) kết hợp `Silero VAD` 1 lượt chạy hoàn toàn nội bộ (`127.0.0.1:8001`), không ghi đĩa tạm, không mớm prompt (`promptUsed = false`), cùng não bộ 10k 6 đầu `STE-FP16` và thác trợ lý sư phạm 3 tầng Zero-PII (`127.0.0.1:8002`) cho người lớn.
3. **Mục tiêu Trải nghiệm trực quan & Engine Game Giọng nói Thời gian thực**: Xây dựng giao diện trực quan thân thiện (tách biệt Góc của Bé `1.00` màn hình với ngăn chấm khích lệ 1 chạm của Phụ huynh), Phòng Hướng dẫn Khẩu hình kèm Gương soi cục bộ, và 3 Trò chơi Giọng nói Canvas 60fps (`G1` Phi Đội Nón Lá, `G2` Vườn Pha Lê 6 Thanh, `G3` Truyện Kể Tương Tác) vận hành mặc định ở chế độ `VOICE_AI_LIVE`.
4. **Mục tiêu Kiến trúc Tinh gọn 3 Vai trò & Hệ thống Quản trị Học liệu & Hồ sơ**: Thiết kế Backend NestJS + PostgreSQL + BullMQ với `90` OpenAPI operations ([Hợp đồng tích hợp](../contracts/integration.md)), phục vụ 3 vai trò thực tế (`PARENT`, `CONTENT_EDITOR`, `ADMIN`) trong đó `ADMIN` quản lý toàn diện tài khoản, hồ sơ chi tiết của tất cả các bé, nghe lại bản thu qua luồng bảo vệ, gán kế hoạch bài học và phê duyệt kho học liệu 5 Bậc.
5. **Mục tiêu An toàn Dữ liệu Trẻ em & Kiểm chứng Học thuật Trung thực**: Cưỡng chế đồng ý chủ động của phụ huynh, đồng thuận riêng của trẻ `7–8` tuổi, thu hồi tức thời bằng khóa dòng `SELECT ... FOR UPDATE` + `dataEpoch`, tự động dọn bản thu sau 30 ngày và thiết lập chuỗi cổng kiểm thử tự động toàn diện.

Bảng 1.2 tóm tắt ánh xạ **15 yêu cầu cốt lõi** từ [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md) và [Ma trận truy vết yêu cầu](../quality/traceability.md) sang kết quả hiện thực hóa:

| Mã YC | Nhóm yêu cầu cốt lõi | Giải pháp hiện thực hóa trong hệ thống | Trạng thái |
|---|---|---|---|
| **`R-01`** | Quản lý tài khoản, xác thực & phân quyền RBAC | JWT trong RAM + Refresh Token xoay vòng + Email OTP / TOTP 2FA; tinh gọn 3 vai trò thực tế (`PARENT`, `CONTENT_EDITOR`, `ADMIN` toàn diện) | Đã hoàn thành & kiểm chứng |
| **`R-02`** | Hồ sơ trẻ em, đồng ý giám hộ & đồng thuận trẻ `7–8` tuổi | Hộp kiểm Opt-in mặc định trống, luồng hỏi ý kiến trẻ `7–8` tuổi (`PUT /v1/children/:id/assent`), thu hồi tức thời tăng `dataEpoch` | Đã hoàn thành & kiểm chứng |
| **`R-03`** | Kho học liệu tiếng Việt có kiểm duyệt & bản quyền mở | Giáo trình Khoa học 5 Bậc, bộ kiểm tra 9 quy tắc âm vị NFC, `159` WAV `CC0-1.0`, kho mở rộng `10.000` mục, `504` SVG, `16` thiết kế trực quan | Đã hoàn thành & kiểm chứng |
| **`R-04`** | Phiên luyện nói đa chế độ (`LISTEN_REPEAT`, `PICTURE_NAMING`, `CHOICE_SPEAK`) | Sân khấu `1.00` màn hình, Phòng Hướng dẫn Khẩu hình + Gương soi cục bộ, thẻ Karaoke từng âm tiết, không trừ oan lượt khi lỗi mic | Đã hoàn thành & kiểm chứng |
| **`R-05`** | Đường ống xử lý âm thanh bất đồng bộ & chịu lỗi | PostgreSQL Outbox (`QUEUED`) + Redis BullMQ + S3Proxy + `Idempotency-Key` + `leaseToken` 90 giây | Đã hoàn thành & kiểm chứng |
| **`R-06`** | Nhận dạng giọng nói tiếng Việt nội bộ & đánh giá bảo thủ | `Silero VAD` 1-pass + `14` mô hình `PhoWhisper` WiSE-FT (`phowhisper-base-vi-5stage-v4` `int8`), `evaluateTranscript` giữ dấu NFC + `analyzeVietnameseUtteranceAlignment` | Đã hoàn thành & kiểm chứng |
| **`R-07`** | Phản hồi khích lệ an toàn cho trẻ & thẻ chấm 1 chạm cho Phụ huynh | Ẩn kết quả mặc định khi bé nói; nút Phụ huynh mở thang Sao khích lệ (`10/10 · 5 Sao`) + nghe lại bản thu tức thì (`0` ký hiệu `%`) | Đã hoàn thành & kiểm chứng |
| **`R-08`** | Trò chơi tương tác giọng nói tạo động lực tích cực | 3 Trò chơi Giọng nói Canvas 60fps (`G1`, `G2`, `G3`) chạy mặc định `VOICE_AI_LIVE` đo `RMS` + `F0` & chấm `PhoWhisper` trực tiếp | Đã hoàn thành & kiểm chứng |
| **`R-09`** | Báo cáo tiến bộ 14 ngày & gợi ý lộ trình cá nhân hóa | Tính toán theo múi giờ IANA `Asia/Ho_Chi_Minh`, nguyên lý `effectiveObservation` chống cộng trùng, gợi ý bài theo cặp âm yếu | Đã hoàn thành & kiểm chứng |
| **`R-10`** | Quản trị hồ sơ chi tiết, nghe lại bản thu & giao kế hoạch bài học | Master Admin CMS Tổng (`/v1/admin/children*`) xem chi tiết toàn diện, phát audio qua proxy không cache kèm ghi vết `AuditEvent` | Đã hoàn thành & kiểm chứng |
| **`R-11`** | Ứng dụng di động đa nền tảng an toàn quyền riêng tư | `apps/mobile` (Expo / React Native), plugin `withLocalPrivacy.cjs`, xóa tệp ghi âm tạm tức thì khi xuống nền/đăng xuất | Đã hoàn thành & kiểm chứng |
| **`R-12`** | Vòng đời lưu trữ 30 ngày, xuất dữ liệu & chống hồi sinh sau sao lưu | Tự động hết hạn âm thanh thô sau 30 ngày, `GET /v1/children/:id/export`, đối chiếu `Tombstone Ledger` sau `pg_restore` | Đã hoàn thành & kiểm chứng |
| **`R-13`** | Trợ lý AI sư phạm minh bạch & Zero-PII | Thác 3 tầng (`GeminiHybrid` → `Qwen ONNX` → `vi_10k_brain_v1`) chặn cứng trường trẻ em `422`, gắn nhãn `"Do AI tạo"` | Đã hoàn thành & kiểm chứng |
| **`R-14`** | Thực nghiệm đối sánh mô hình ASR tiếng Việt có ghim mã băm | Ghim `SHA-256` **14 mô hình** (gồm WiSE-FT `base-vi-5stage-v4` & `small-vi-5stage-v3`); đánh giá đầy đủ `WER`/`CER`, `FAR` phụ âm/thanh điệu & Bootstrap 95% CI; giữ `G5-01` giọng trẻ = `NOT_VERIFIED` | Đã kiểm chứng mức Adult/Smoke |
| **`R-15`** | Chuẩn mực giao diện Accessibility & tuân thủ pháp luật VN | Tương phản `>= 5.22:1` (WCAG AA), hỗ trợ `prefers-reduced-motion`, đạt `10 GREEN_PASS` trên `scripts/vn-law-audit.ts` | Đã hoàn thành & kiểm chứng |

---

## 1.4. Đối Tượng, Phạm Vi Nghiên Cứu, Khảo Sát Mô Phỏng Nghiệp Vụ (BA) và Ranh Giới Đạo Đức Phi Lâm Sàng

### 1.4.1. Đối tượng và phạm vi áp dụng

- **Đối tượng thụ hưởng chính**: Trẻ em Việt Nam từ **4 đến 8 tuổi** có nhu cầu rèn luyện thói quen phát âm rõ ràng, mở rộng vốn từ và phản xạ nói trọn câu tại nhà dưới sự đồng hành của cha mẹ/người giám hộ hợp pháp. Hệ thống phân chia hai dải tuổi chuyên biệt:
 - **Nhóm `4–6` tuổi (Mầm non)**: Ưu tiên câu ngắn (từ đơn 1–2 tiếng, cụm 2–3 tiếng), tranh minh họa trực quan lớn, có bậc nghe phân biệt bằng tai trước khi phát âm, ẩn chữ mục tiêu ở bài gọi tên tranh để tránh gánh nặng đọc viết sớm, và chỉ hiển thị 4 nút điều hướng chính bằng hình vẽ.
 - **Nhóm `7–8` tuổi (Đầu Tiểu học)**: Mở rộng câu giao tiếp và kể chuyện lên 4–10 âm tiết, bổ sung bước xin ý kiến đồng thuận trực tiếp của trẻ trước khi mở microphone theo đúng Luật Trẻ em `102/2016/QH13`.
- **Phạm vi triển khai kỹ thuật**: Hoạt động trọn vẹn trên trình duyệt Web hiện đại (Desktop, Tablet, Mobile Web qua WebAudio & HTML5 Canvas) và ứng dụng di động React Native (`apps/mobile`), kết nối tới cụm máy chủ cục bộ hoặc máy chủ riêng (`https://speakup.160-250-133-168.sslip.io`) không phụ thuộc dịch vụ ASR đám mây bên thứ ba.

### 1.4.2. Khảo sát mô phỏng nghiệp vụ người dùng (Simulated BA Stakeholder Walkthroughs)

Để khắc phục điểm mù thường gặp của các đồ án kỹ thuật khi người lập trình tự thiết kế giao diện chứa nhiều thuật ngữ nội bộ hoặc quy tắc chấm chưa sát sư phạm âm ngữ, đồ án đã thực hiện **03 phiên khảo sát mô phỏng nghiệp vụ theo chân dung người dùng** ([Biên bản khảo sát BA](../research/ba-interviews-20261205.md), cam kết trung thực là khảo sát mô phỏng trên giao diện thực tế, `childDataUsed = false`):

| Phiên khảo sát | Chân dung đại diện | Vấn đề trọng tâm phát hiện | Yêu cầu cải tiến đưa vào thiết kế |
|---|---|---|---|
| **`BA-S1`** | Phụ huynh có con 5 tuổi nói lẫn `L / N` (*"lón lá"*, *"nàm bài"*), dùng điện thoại 10 phút mỗi tối | Dễ nản nếu phải nhập biểu mẫu dài trước khi cho con thử; báo cáo quá nhiều thông số kỹ thuật gây khó hiểu | Cho phép thử ngay trên trình duyệt bằng 1 chạm; thẻ tóm tắt tuần trả lời trực diện tiến bộ `L` so với `N` và 3 bài gợi ý tối nay |
| **`BA-S2`** | Chuyên viên âm ngữ trị liệu (15 năm kinh nghiệm can thiệp rối loạn âm lời nói) | Quy tắc chấm câu dài cũ thưởng nhầm sao khi trẻ nói *"bé đội lón lá"*; thiếu bước nghe phân biệt trước khi nói; giải mã tự do dễ tự sửa lỗi `l <-> n` | Bổ sung bậc `L0` nghe phân biệt tai (`Nón` hay `Lá`?), khóa chặt âm tiết trọng tâm `L/N`, chấm đối chiếu mù cặp tối thiểu kèm vùng hoãn `UNSURE` |
| **`BA-S3`** | Trẻ 5 tuổi chưa biết đọc chữ và Giảng viên phản biện Hội đồng | Trẻ 5 tuổi bị quá tải bởi thanh 7 mục chữ và câu dài ở trò kể chuyện; Hội đồng cần bảng thực nghiệm nói sai có kiểm soát đa nhóm & mô phỏng thanh quản trẻ | Rút gọn thanh điều hướng của bé còn 4 nút biểu tượng lớn (`>= 56 px`); câu ngắn cho tuổi `4–6`, truyện phân nhánh cho tuổi `7–8`; xây dựng bộ benchmark `56` mẫu `L/N` + `420` mẫu `10` nhóm âm vị kèm biến đổi `Child-VTLN` |

### 1.4.3. Tuyên bố ranh giới đạo đức phi lâm sàng và trung thực học thuật

Đây là nguyên tắc thiết kế tối thượng xuyên suốt toàn bộ mã nguồn và tài liệu của đồ án ([Ma trận giới hạn](../defense/limitations-matrix.md)):

1. **Không phải thiết bị y tế hay công cụ chẩn đoán/trị liệu lâm sàng**: SpeakUp Kids là phần mềm giáo dục hỗ trợ thực hành ngôn ngữ tại gia đình. Hệ thống **tuyệt đối không** sàng lọc, chẩn đoán hay kết luận bất kỳ tình trạng bệnh lý hay rối loạn ngôn ngữ/âm ngữ trị liệu nào (như rối loạn âm lời nói bệnh lý, nói lắp lâm sàng hay chậm phát triển ngôn ngữ).
2. **Không gán nhãn phần trăm phát âm (`%`) và không phán xét tiêu cực**: Do xác suất log-probability của mô hình ASR người lớn chưa được hiệu chuẩn lâm sàng trên giọng trẻ em (`calibrated = false`, `recognitionConfidence = null`), giao diện cấm tuyệt đối việc hiển thị các con số kiểu *"82% chuẩn xác"* hay các từ mang tính phán xét (*"sai"*, *"kém"*, *"yếu"* — được kiểm tra tự động bằng hàm `scanChildSurfaceTextForForbiddenTerms`).
3. **Công bố trung thực trạng thái dữ liệu giọng trẻ em (`G5-01` / `G5-03` = `NOT_VERIFIED`)**: Toàn bộ quá trình tinh chỉnh và đo kiểm định lượng họ 14 mô hình ASR (bao gồm `phowhisper-base-vi-5stage-v4` đang vận hành trực tiếp trên cổng `:8001` và `phowhisper-small-vi-5stage-v3`) trong khuôn khổ đồ án được thực hiện trên ngữ liệu giọng người lớn tiếng Việt bản quyền mở `CC0-1.0` và các bản thu kiểm thử kỹ thuật phòng thu/micro (`childDataUsed = false`). Việc đánh giá kiểm định lâm sàng hoặc thực địa trên tập dữ liệu giọng nói trẻ em 4–8 tuổi (`G5-01`, `G5-03`) được giữ nguyên trạng thái **`NOT_VERIFIED`**, chỉ thực hiện trong giai đoạn hậu tốt nghiệp khi có đề cương được Hội đồng Đạo đức Nghiên cứu (IRB) phê duyệt và có văn bản đồng ý hợp pháp của phụ huynh.

---

## 1.5. Những Đóng Góp Mới của Đồ Án

So với các đề tài xây dựng ứng dụng học tiếng Việt thông thường, **SpeakUp Kids** mang lại **6 đóng góp kỹ thuật và sư phạm nổi bật**:

1. **Bản địa hóa Tháp Ngữ âm Khoa học 5 Bậc kết hợp Căn chỉnh Âm tiết Needleman–Wunsch, Thu âm `Lossless 16 kHz PCM FIR` & Chấm Đối Chiếu Mù `Fast-Partial 2AFC` trên `10` Nhóm Âm Vị (`ADR-0018`, `V39–V40`)**: Xây dựng mô hình phân rã âm tiết tiếng Việt (`Âm đầu`, `Vần/Âm cuối`, `6 Thanh điệu`), nâng cấp luồng thu WebAudio lọc chống răng cưa `17-tap Hann-Windowed Sinc FIR (fc = 7.600 Hz)` xuất trực tiếp `16 kHz PCM WAV` không nén (phục hồi `+5,671 dB` dải cao `4,0–7,6 kHz` so với `Opus 32kbps`), bổ sung căn chỉnh cưỡng bức xáo trộn ứng viên mù (`POST /v1/contrast-scores`, `promptUsed = false`, `Fast-Partial` gộp lô `batch=2`) kết hợp biên dung sai riêng cho từng nhóm âm (`PER_PHONEME_CONTRAST_MARGINS`) và chế độ phương ngữ gia đình (`DialectMode`) giúp loại bỏ `0/32` ca thưởng nhầm trên tập `56` mẫu `L/N` và tăng gấp `3,26` lần tỷ lệ bắt lỗi phát âm sai (`4,50` lần trên tập biến đổi `Child-VTLN`, $p = 8.27 \times 10^{-25}$) trên tập thực nghiệm `420` mẫu `10` nhóm, phủ trọn **`2.622` bài luyện đã duyệt** (**`2.606` bài công khai**, **`3.223` tệp WAV `16 kHz`**, `320` bài song giọng Bắc – Nam, `350` cặp đối âm hai chiều và `56` truyện kể phân nhánh).
2. **Tinh chỉnh Mô hình `PhoWhisper` Đa Bậc bằng Nội suy Không gian Trọng số `WiSE-FT` & Não bộ Cục bộ 6 Đầu `STE-FP16` (`vi_10k_brain_v1.npz`)**: Khắc phục lỗi lặp đuôi câu ngắn bằng `TimestampPreservingWhisperCollator`, áp dụng nội suy trọng số $W(\alpha) = (1-\alpha)W_0 + \alpha W_{\text{ft}}$ mở rộng lên **14 cấu hình mô hình ghim cứng `SHA-256`** (`phowhisper-base-vi-5stage-v4` tại $\alpha^*=0.35$ đạt `CER = 0.1056` toàn 5 Bậc, Bậc 5 `0.0371`, `P50 = 432 ms` & `phowhisper-small-vi-5stage-v3` tại $\alpha^*=0.50$ đạt đỉnh `83.62%` clean, `59.74%` holdout, `65.61%` 5 Bậc) chạy hoàn toàn nội bộ tại `:8001`, song hành cùng não bộ 6 đầu huấn luyện nhận biết lượng tử `STE-FP16` (`7.16 MiB`, cả 6 đầu truy vấn đạt `100.0%`, `0.64 ms/truy vấn`) tại `:8002`.
3. **Xử lý Tín hiệu `MPM/NSDF` Chuẩn hóa Bán âm, Vòng đệm Tiền ghi `350 ms` & Gương Thính giác 1 Chạm trên 3 Trò chơi Giọng nói (`60fps`)**: Cài đặt thuật toán **McLeod Pitch Method (`NSDF 85–520 Hz`)** chống nhảy quãng tám cho giọng trẻ nhỏ, chuẩn hóa cao độ bán âm thích nghi theo trung vị người nói ($\Delta_{\text{st}} = 12\log_2(F_0 / F_{0,\text{median}})$), ghi luồng PCM chuẩn xác trên Audio Thread (`ScriptProcessorNode` + `PcmPreRollRingBuffer` `350 ms` không mất phụ âm đầu), trích xuất khẩu hình `Viseme` 3 dải phổ và tích hợp nút **Gương giọng nói 1 chạm (`Mẫu → Bé`)** ngay trên sân khấu `G1/G2/G3`.
4. **Kiến trúc Quyền riêng tư Trẻ em Theo Chuẩn Pháp luật Việt Nam 2025–2026**: Hiện thực hóa đồng bộ cơ chế Opt-in chủ động, đồng thuận hai tầng cho trẻ `7–8` tuổi, thu hồi tức thời bằng khóa bi quan `SELECT ... FOR UPDATE` + `dataEpoch`, lưu trữ âm thanh thô Zero-Disk trên dịch vụ ASR, giới hạn 30 ngày và đối chiếu `Tombstone Ledger` chống hồi sinh bản sao lưu.
5. **Hệ thống Quản trị Học liệu & Hồ sơ Tối ưu Truy vấn Gộp `O(1)` & Bảo mật Fail-Closed**: Tinh gọn vận hành về 3 vai trò thực tế (`PARENT`, `CONTENT_EDITOR`, `ADMIN`), tối ưu truy vấn danh sách hồ sơ chi tiết của trẻ từ N+1 xuống **3 câu lệnh SQL gộp `O(1)` bảo toàn ranh giới `consentActive` và `dataEpoch`** kèm 6 chỉ mục tổ hợp PostgreSQL, khóa chặt Sandbox `ADMIN` chỉ cho phép loopback và bảo vệ toàn vẹn hồ sơ mẫu phục vụ bảo vệ đồ án.
6. **Đồng bộ Đa Nền tảng 100% giữa Web (`8` bề mặt, Light/`adult-dark`, `10/10` Cổng Bố cục Chrome) và Ứng dụng Di động (`apps/mobile`)**: Đưa đầy đủ chế độ `VOICE_AI_LIVE`, cả 3 Trò chơi Giọng nói (`G1/G2/G3` + chế độ `Nói & Nhảy Vượt Cọc 0.42x Bullet-Time`), bài khởi động `MouthGymWarmup` 30 giây 60fps, bộ gợi ý thích nghi `Adaptive Phoneme Mastery`, tùy chọn phương ngữ `DialectMode` (kèm phát âm mẫu song giọng Bắc – Nam) và cơ chế cô lập đua thu âm bất đồng bộ `voiceTurnSeqRef` (`R-11`) lên ứng dụng React Native / Expo (`53/53` bài kiểm thử tự động `PASS`).

---

## 1.6. Bố Cục Cuốn Thuyết Minh Đồ Án

Ngoài phần Mở đầu và [Báo cáo tiến độ thực hiện dự án](./00-TIEN-DO-THUC-HIEN-DU-AN.md), nội dung cuốn thuyết minh được tổ chức thành 6 chương liên hoàn:

- **[Chương 1 — Tổng quan Đề tài Nghiên cứu và Định vị Sản phẩm](./CHUONG-1-TONG-QUAN-DE-TAI.md)**: Trình bày tính cấp thiết, khảo sát nghiên cứu liên quan, mục tiêu, phạm vi phi lâm sàng và đóng góp mới của đồ án.
- **[Chương 2 — Cơ sở Lý thuyết về Ngữ âm học Tiếng Việt, Nhận dạng Tiếng nói PhoWhisper và Căn chỉnh Âm tiết](./CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md)**: Phân tích cấu trúc âm tiết, 6 thanh điệu, 7 cặp tối thiểu, thuật toán ước lượng cao độ $F_0$, kiến trúc Transformer `PhoWhisper` `int8` và quy hoạch động Needleman–Wunsch.
- **[Chương 3 — Phân tích, Thiết kế Hệ thống, Bảo mật Dữ liệu Trẻ em và Cơ chế Trò chơi Tương tác Giọng nói](./CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md)**: Đặc tả kiến trúc Monorepo, mô hình RBAC 3 vai trò, lược đồ cơ sở dữ liệu ERD, biểu đồ tuần tự/trạng thái của `VOICE_AI_LIVE` và thiết kế tuân thủ pháp luật Việt Nam 2025–2026.
- **[Chương 4 — Hiện thực hóa Sản phẩm Đa nền tảng, Giáo trình 5 Bậc và Hệ thống Quản trị Học liệu & Hồ sơ](./CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md)**: Trình bày chi tiết kỹ thuật hiện thực hóa Backend `90` OpenAPI operations, Giáo trình 5 Bậc, giao diện trực quan, Phòng Khẩu hình + Gương soi cục bộ, 3 Game Canvas 60fps và Hệ thống Quản trị Học liệu & Hồ sơ.
- **[Chương 5 — Thực nghiệm, Kiểm thử Đa tầng và Đánh giá Kết quả](./CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md)**: Tổng hợp phương pháp kiểm thử đa tầng, số liệu thực nghiệm độ trễ, độ chính xác nhận dạng âm tiết/thanh điệu, hiệu năng đồ họa 60fps và ranh giới trung thực học thuật.
- **[Chương 6 — Kết luận, Kịch bản Trình diễn Bảo vệ 7 Phút và Bộ Câu hỏi Phản biện](./CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)**: Đánh giá mức độ hoàn thành mục tiêu, hạn chế khách quan, hướng phát triển tiếp theo, kịch bản demo trực tiếp 7 phút và 14 câu hỏi – trả lời phản biện chuyên sâu.
