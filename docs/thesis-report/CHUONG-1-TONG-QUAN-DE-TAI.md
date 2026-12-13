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

Từ những bức thiết đó, việc nghiên cứu và hiện thực hóa **SpeakUp Kids (`v2.0.0`)** — một hệ thống luyện phát âm và giao tiếp tiếng Việt tại gia đình vận hành chuẩn sản xuất (`0` chế độ demo/sandbox), kết hợp **Lộ trình Học Hằng ngày `/hoc` (Gương Giọng Nói Tự Thân `0,8×`, 3 Nhiệm Vụ Nhỏ Hằng Ngày, Giỏ Thẻ Nhớ Lâu Leitner 5 Hộp & Ghi chú Hỗ trợ Tiếng Mẹ đẻ Vùng cao Zero-PII `ETHNIC_MINORITY`)**, **Tháp Ngữ âm Khoa học 5 Bậc (`2.606` bài hợp lệ `16 kHz`)**, **Bộ Chấm Phát âm Âm vị & 6 Thanh Miền Bắc `wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1`, `F1 = 89,86%`, `P50 = 29,87 ms`) đồng nhất trên cả 5 Trò chơi Giọng nói (`G1`, `G2`, `G3`, `/mua-chu` Adaptive WordRain 2.0, `/non-la-jump`), `/hoc` và `/voice-lab` kèm `PhoWhisper` dự phòng**, **Góc Phụ huynh Định tính `/phu-huynh` (`0` `%`, ghim `1–3` nhóm âm trọng tâm, nghe chậm `0,8×`)** và **Phòng Thu Mẫu Nghiên cứu `/quan-tri/thu-mau` (Auto-QC 16 kHz PCM + kiểm chứng ONNX 1 chạm + `X / 100 cặp từ đã thu`)** — mang ý nghĩa khoa học, thực tiễn và nhân văn sâu sắc.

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
| **Ngôn ngữ & Đối tượng trọng tâm** | Tiếng Anh / Đa ngữ (chủ yếu người lớn & thanh thiếu niên) | Tiếng Anh / Châu Âu (trẻ nhỏ) | Tiếng Việt (trẻ mầm non & tiểu học) | **Tiếng Việt chuyên sâu cho trẻ 4–8 tuổi (hỗ trợ cả `NORTH_STANDARD` & `ETHNIC_MINORITY`)** |
| **Xử lý 6 Thanh điệu & 10 Nhóm Đối lập Âm vị Tiếng Việt** | Không hỗ trợ hệ thanh điệu tiếng Việt | Không hỗ trợ tiếng Việt | Chỉ phát âm mẫu tĩnh, không có bộ chấm âm vị | **Mô hình `wav2vec2-vi-north-pron-v2` (`48` âm vị miền Bắc + `NorthernToneHead` 6 thanh + `Forced-Alignment GOP` & `LLR`), tô màu 3 phần `Âm đầu · Vần/Âm cuối · Thanh điệu`** |
| **Cấu trúc giáo trình & Ôn tập ghi nhớ** | Bài học giao tiếp ngoại ngữ + chuỗi ngày dễ gãy | Thẻ từ đơn & video bắt chước miệng | Bảng chữ cái & ghép vần đọc viết tĩnh | **Tháp 5 Bậc (`2.606` bài) + Lộ trình `/hoc` (3 Micro-Quests, Gương giọng con `0,8×`, Giỏ thẻ nhớ lâu Leitner 5 Hộp `1/2/4/7/14d`, Chuỗi ngày Nhân văn)** |
| **Cơ chế Game điều khiển bằng giọng nói thật** | Luyện đọc câu truyền thống | Chủ yếu chạm màn hình / hiệu ứng camera | Trắc nghiệm chạm chọn đáp án | **5 Trò chơi Giọng nói hợp nhất ONNX: `/mua-chu` (Adaptive `WordRain 2.0`, `P50 = 46,43 ms`), `/non-la-jump` & 3 Game 4D `G1/G2/G3`** |
| **Định vị đạo đức & Phản hồi sư phạm** | Chấm điểm `%` độ giống giọng bản xứ (`0–100%`) | Khích lệ bằng huy hiệu | Chấm đúng/sai nhị phân | **Phi lâm sàng, `0` ký hiệu `%` (4 bậc thành thạo tiếng Việt), `/phu-huynh` ghim `1–3` nhóm âm + nghe chậm `0,8×` lượt `UNCLEAR` + phiếu tuần A4** |
| **Quyền riêng tư giọng nói & Tuân thủ Luật VN 2025–2026** | Xử lý trên đám mây thương mại | Xử lý đám mây / thu phí thuê bao | Thường gắn quảng cáo bên thứ ba | **Xử lý nội bộ 100% (`127.0.0.1`), đồng thuận 2 tầng trẻ `7–8` tuổi, `dataEpoch` + lưu 30 ngày, `0` ad pixel** |
| **Quản trị Học liệu, Hồ sơ & Thu mẫu Nghiên cứu** | Đóng kín phía nhà phát triển | Không có CMS mở cho đơn vị giáo dục | Tĩnh, cố định trong gói cài đặt | **CMS 360° có kiểm toán + Phòng Thu Mẫu `/quan-tri/thu-mau` (Auto-QC 16 kHz PCM + ONNX 1 chạm + `X / 100 cặp từ đã thu`, xuất `60/20/20`)** |

**Kết luận khoảng trống nghiên cứu**: Hiện chưa có một nền tảng mở, tuân thủ đầy đủ khung pháp lý dữ liệu trẻ em Việt Nam 2025–2026 nào kết hợp đồng bộ **(1) Bộ chấm âm vị & 6 thanh điệu tiếng Việt miền Bắc `wav2vec2-vi-north-pron-v2` chạy `int8` ONNX nội bộ**, **(2) Lộ trình học hằng ngày `/hoc` tích hợp ôn tập Leitner 5 hộp và chế độ sư phạm riêng cho trẻ em dân tộc thiểu số (`ETHNIC_MINORITY`)**, **(3) Tổ hợp trò chơi giọng nói `60fps` (`/mua-chu` `WordRain` + `G1/G2/G3`)**, và **(4) Hệ thống Quản trị Học liệu, Góc Phụ huynh `/phu-huynh` (`0` `%`) cùng Phòng Thu Mẫu Nghiên cứu `/quan-tri/thu-mau`**.

---

## 1.3. Mục Tiêu Nghiên Cứu của Đồ Án

### 1.3.1. Mục tiêu tổng quát

Thiết kế, hiện thực hóa và kiểm chứng thực nghiệm hệ thống phần mềm đa nền tảng **SpeakUp Kids ** giúp trẻ em Việt Nam 4–8 tuổi hào hứng rèn luyện phát âm và giao tiếp tiếng Việt tại nhà cùng phụ huynh thông qua thế giới quần đảo trực quan, phòng khẩu hình trực quan và 3 trò chơi điều khiển bằng giọng nói thật, đồng thời cung cấp công cụ biên tập học liệu 5 Bậc và quản trị hồ sơ chi tiết an toàn, minh bạch, tuân thủ nghiêm ngặt pháp luật Việt Nam.

```mermaid
flowchart TD
    ROOT["Hệ sinh thái SpeakUp Kids v2.0.0 (Phi lâm sàng · Zero-PII · 0 Demo Mode)"]
    ROOT --> C1["Trụ cột 1: Tháp 5 Bậc (2.606 Bài) + Lộ trình /hoc (Gương 0.8x, 3 Quests, Leitner 5 Hộp & L1 Vùng cao)"]
    ROOT --> C2["Trụ cột 2: wav2vec2-vi-north-pron-v2 ONNX int8 DSP v2.1 (F1=0.8986, P50=29.87ms) & PhoWhisper Dự phòng"]
    ROOT --> C3["Trụ cột 3: 5 Game Giọng nói Hợp nhất ONNX (/mua-chu WordRain 2.0, /non-la-jump, G1..G3) & Gương Khẩu hình"]
    ROOT --> C4["Trụ cột 4: 98 OpenAPI Ops · 27 Models · /phu-huynh (Ghim âm, 0%) · CMS 360 & /quan-tri/thu-mau Auto-QC"]
    C1 --> LAW["Tuân thủ Luật VN 2025-2026 (91/2025/QH15 · 356/2025/NĐ-CP · 102/2016/QH13 · 134/2025/QH15)"]
    C2 --> LAW
    C3 --> LAW
    C4 --> LAW
```

### 1.3.2. Năm mục tiêu kỹ thuật cụ thể và đối chiếu 15 yêu cầu cốt lõi (`R-01` → `R-15`)

1. **Mục tiêu Ngữ âm, Lộ trình `/hoc` & Giáo trình 5 Bậc**: Xây dựng bộ phân tích âm tiết tiếng Việt chuẩn Unicode `NFC`, lộ trình học hằng ngày `/hoc` kết hợp gương phản chiếu thính giác giọng tự thân (`Nghe lại giọng con` & `So sánh chậm 0,8× (Mẫu → Con)`), 3 nhiệm vụ nhỏ mỗi ngày (Micro-Quests), *Giỏ thẻ nhớ lâu* **5 Hộp Leitner (`1/2/4/7/14` ngày, bộ trộn 8 lượt `70/20/10`)**, chế độ học sinh dân tộc thiểu số **`ETHNIC_MINORITY`** kèm ghi chú hỗ trợ tiếng mẹ đẻ vùng cao Zero-PII (*Chung vùng cao phía Bắc*, *Tày – Nùng*, *Thái – Mường*, *H'Mông – Dao* với mẹo *"Giữ khẩu hình"* khép âm cuối & cử chỉ tay 6 thanh điệu), thuật toán căn chỉnh câu `analyzeVietnameseUtteranceAlignment` và kho **`2.606 / 2.606` bài học 5 Bậc hợp lệ `16 kHz`**.
2. **Mục tiêu AI Chấm Phát âm Âm vị Nội bộ (`wav2vec2-vi-north-pron-v2` + `PhoWhisper`)**: Huấn luyện và lượng tử hóa mô hình chính **`wav2vec2-vi-north-pron-v2`** (`int8` ONNX · `DSP v2.1`, `48` âm vị miền Bắc + `NorthernToneHead` 6 thanh + `Forced-Alignment GOP` & `DSP-Fused Competitor LLR v2.1`, không cần PyTorch lúc chạy, `PER = 9,95%`, `Tone Acc = 91,25%`, `overallMispronunciationF1 = 89,86%`, `L/N & TR/CH F1 = 100,00%`, `final_coda F1 = 92,31%`, `falsePraiseRate = 1,59%`, `P50 = 29,87 ms` `/score` & `46,43 ms` `/quick`) hợp nhất trên toàn bộ 5 trò chơi giọng nói + `/hoc` + `/voice-lab`, song hành cùng họ **14 mô hình `PhoWhisper` ghim cứng `SHA-256`** (`phowhisper-base-vi-5stage-v4` dự phòng giải mã tự do) trên `:8001` và não bộ 10k 6 đầu `STE-FP16` + thác AI 3 tầng Zero-PII trên `:8002`.
3. **Mục tiêu Trải nghiệm trực quan & 5 Trò chơi Giọng nói `60fps` (`/mua-chu` Adaptive WordRain 2.0, `/non-la-jump` & `G1/G2/G3`)**: Xây dựng giao diện phản hồi 3 phần âm tiết tô màu trực quan (**Âm đầu · Vần & Âm cuối · Thanh điệu**), Phòng Hướng dẫn Khẩu hình kèm Gương soi cục bộ, trò chơi phản xạ giọng nói `60fps` **`/mua-chu` (Adaptive `WordRain 2.0` nạp thẻ đến hạn & nhóm âm ghim từ PostgreSQL, vòng ôn giỏ thẻ, tắt tiếng chuông & `prefers-reduced-motion`)**, `/non-la-jump` (*Nón Lá Vượt Đồng*) và 3 Trò chơi Giọng nói 4D (`G1`, `G2`, `G3`).
4. **Mục tiêu Kiến trúc Sản xuất Không Demo (`98` OpenAPI Ops, `27` Prisma Models), `/phu-huynh` & `/quan-tri/thu-mau`**: Thiết kế Backend NestJS + PostgreSQL (`27` models + migration `perf_composite_indexes`) + BullMQ với **`98` OpenAPI 3.0.3 operations** ([Hợp đồng tích hợp](../contracts/integration.md), `0` route demo), khởi tạo quản trị viên qua CLI tương tác `npm run admin:create`, xây dựng trang Phụ huynh định tính `/phu-huynh` (`0` `%`, ghim `1–3` nhóm âm trọng tâm đồng bộ thẳng sang `/hoc` & `/mua-chu`, phát chậm `0,8×` lượt thu `UNCLEAR`, 4 bậc thành thạo tiếng Việt, phiếu in tuần A4), CMS Tổng 360° `/workspace/admin` và Phòng Thu Mẫu Nghiên cứu `/quan-tri/thu-mau` (Auto-QC 16 kHz PCM `snrDb`/`clippingRatio`/`activeSpeechMs` + kiểm chứng âm vị ONNX 1 chạm + bộ đếm tiến độ `X / 100 cặp từ đã thu`, xuất bộ dữ liệu bất giao người nói `60/20/20`).
5. **Mục tiêu An toàn Dữ liệu Trẻ em & Kiểm chứng Học thuật Trung thực**: Cưỡng chế đồng ý chủ động của phụ huynh, đồng thuận riêng của trẻ `7–8` tuổi, thu hồi tức thời bằng khóa dòng `SELECT ... FOR UPDATE` + `dataEpoch`, tự động dọn bản thu sau 30 ngày và thiết lập chuỗi cổng kiểm thử tự động toàn diện.

Bảng 1.2 tóm tắt ánh xạ **15 yêu cầu cốt lõi** từ [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md) và [Ma trận truy vết yêu cầu](../quality/traceability.md) sang kết quả hiện thực hóa:

| Mã YC | Nhóm yêu cầu cốt lõi | Giải pháp hiện thực hóa trong hệ thống | Trạng thái |
|---|---|---|---|
| **`R-01`** | Quản lý tài khoản, xác thực & phân quyền RBAC | JWT trong RAM + Refresh Token xoay vòng + Email OTP / TOTP 2FA (`0` demo mode, CLI `npm run admin:create`); 3 vai trò thực tế (`PARENT`, `CONTENT_EDITOR`, `ADMIN`) | Đã hoàn thành & kiểm chứng |
| **`R-02`** | Hồ sơ trẻ em, đồng ý giám hộ & đồng thuận trẻ `7–8` tuổi | Hộp kiểm Opt-in mặc định trống, công tắc đồng ý trên `/phu-huynh`, hỏi ý kiến trẻ `7–8` tuổi (`PUT /v1/children/:id/assent`), thu hồi tức thời tăng `dataEpoch` | Đã hoàn thành & kiểm chứng |
| **`R-03`** | Kho học liệu tiếng Việt có kiểm duyệt & bản quyền mở | Giáo trình Khoa học 5 Bậc (`2.606 / 2.606` bài hợp lệ qua `audit-content.ts --strict`), `159` WAV `CC0-1.0`, kho mở rộng `10.000` mục, `504` SVG, `16` thiết kế trực quan | Đã hoàn thành & kiểm chứng |
| **`R-04`** | Lộ trình học `/hoc` & Phiên luyện nói đa chế độ | Lộ trình `/hoc` (vòng mục tiêu ngày, Leitner 5 hộp, trộn `70/20/10`, chế độ `ETHNIC_MINORITY` Bước 1 Nghe-Chọn `0,8×`), Phòng Khẩu hình + Gương soi cục bộ | Đã hoàn thành & kiểm chứng |
| **`R-05`** | Đường ống xử lý âm thanh bất đồng bộ & chịu lỗi | PostgreSQL Outbox (`QUEUED`) + Redis BullMQ + S3Proxy + `Idempotency-Key` + `leaseToken` 90 giây | Đã hoàn thành & kiểm chứng |
| **`R-06`** | Chấm âm vị tiếng Việt miền Bắc nội bộ & đánh giá bảo thủ | Mô hình chính `wav2vec2-vi-north-pron-v2` (`int8` ONNX, `48` âm vị + `6` thanh, `Forced-Alignment GOP` & `LLR`) + `PhoWhisper` dự phòng, căn chỉnh Needleman–Wunsch | Đã hoàn thành & kiểm chứng |
| **`R-07`** | Phản hồi 3 phần âm tiết cho trẻ & góc `/phu-huynh` định tính | Tô màu trực quan `Âm đầu · Vần & Âm cuối · Thanh điệu`, ẩn `%` phán xét (`0` ký hiệu `%`), phụ huynh nghe lại & xác nhận bất biến lượt thu `UNCLEAR` trên `/phu-huynh` | Đã hoàn thành & kiểm chứng |
| **`R-08`** | Trò chơi tương tác giọng nói tạo động lực tích cực | Trò chơi `60fps` `/mua-chu` (*Mưa chữ* `WordRain` qua `/pronunciation-quick`) cùng 3 Trò chơi 4D Canvas `60fps` (`G1`, `G2`, `G3`) mặc định `VOICE_AI_LIVE` | Đã hoàn thành & kiểm chứng |
| **`R-09`** | Báo cáo tiến bộ, Chuỗi ngày Nhân văn & Ôn tập Leitner | Chuỗi ngày Nhân văn có khiên bảo lưu tuần (`streakFreezes`), tách tiến độ Thanh điệu vs. Âm cuối, phiếu in tuần A4 trên `/phu-huynh`, báo cáo 14 ngày `Asia/Ho_Chi_Minh` | Đã hoàn thành & kiểm chứng |
| **`R-10`** | Quản trị hồ sơ 360°, nghe lại bản thu & Phòng Thu Mẫu | Master Admin CMS (`/v1/admin/children*`) + Phòng Thu Mẫu `/quan-tri/thu-mau` (`100` cặp tối thiểu `16 kHz WAV`, xuất `60/20/20`), ghi vết `AuditEvent` | Đã hoàn thành & kiểm chứng |
| **`R-11`** | Ứng dụng di động đa nền tảng an toàn quyền riêng tư | `apps/mobile` (Expo / React Native), plugin `withLocalPrivacy.cjs`, xóa tệp ghi âm tạm tức thì khi xuống nền/đăng xuất | Đã hoàn thành & kiểm chứng |
| **`R-12`** | Vòng đời lưu trữ 30 ngày, xuất dữ liệu & chống hồi sinh sau sao lưu | Tự động hết hạn âm thanh thô sau 30 ngày, `GET /v1/children/:id/export`, sao lưu `speakup_voicesamples` & đối chiếu `Tombstone Ledger` sau `pg_restore` | Đã hoàn thành & kiểm chứng |
| **`R-13`** | Trợ lý AI sư phạm minh bạch & Zero-PII | Thác 3 tầng (`GeminiHybrid` → `Qwen ONNX` → `vi_10k_brain_v1`) chặn cứng trường trẻ em `422`, gắn nhãn `"Do AI tạo"` | Đã hoàn thành & kiểm chứng |
| **`R-14`** | Thực nghiệm đối sánh bộ chấm âm vị ONNX & họ ASR tiếng Việt | `wav2vec2-vi-north-pron-v2` (`F1 = 89,86%`, `PER = 9,95%`, `Tone = 91,25%`, `L/N & TR/CH F1 = 100%`, `Âm cuối F1 = 92,31%`, `Khen nhầm = 1,59%`, McNemar `35:2`) vs `PhoWhisper`; giữ `G5-01`/`G5-03` trẻ thực địa = `NOT_VERIFIED` | Đã kiểm chứng mức Disjoint/Adult |
| **`R-15`** | Chuẩn mực giao diện Accessibility & tuân thủ pháp luật VN | Tương phản `>= 5.22:1` (WCAG AA), hỗ trợ `prefers-reduced-motion`, Next.js `16.5.1`, đạt `10 GREEN_PASS` trên `scripts/vn-law-audit.ts` | Đã hoàn thành & kiểm chứng |

---

## 1.4. Đối Tượng, Phạm Vi Nghiên Cứu, Khảo Sát Mô Phỏng Nghiệp Vụ (BA) và Ranh Giới Đạo Đức Phi Lâm Sàng

### 1.4.1. Đối tượng và phạm vi áp dụng

- **Đối tượng thụ hưởng chính**: Trẻ em Việt Nam từ **4 đến 8 tuổi** có nhu cầu rèn luyện thói quen phát âm rõ ràng, mở rộng vốn từ và phản xạ nói trọn câu tại nhà dưới sự đồng hành của cha mẹ/người giám hộ hợp pháp. Hệ thống phân chia hai dải tuổi chuyên biệt:
 - **Nhóm `4–6` tuổi (Mầm non)**: Ưu tiên câu ngắn (từ đơn 1–2 tiếng, cụm 2–3 tiếng), tranh minh họa trực quan lớn, có bậc nghe phân biệt bằng tai trước khi phát âm, ẩn chữ mục tiêu ở bài gọi tên tranh để tránh gánh nặng đọc viết sớm, và chỉ hiển thị 4 nút điều hướng chính bằng hình vẽ.
 - **Nhóm `7–8` tuổi (Đầu Tiểu học)**: Mở rộng câu giao tiếp và kể chuyện lên 4–10 âm tiết, bổ sung bước xin ý kiến đồng thuận trực tiếp của trẻ trước khi mở microphone theo đúng Luật Trẻ em `102/2016/QH13`.
 - **Hai chế độ hồ sơ người học chuyên biệt (`learnerProfile`)**: Bên cạnh lộ trình chuẩn **`NORTH_STANDARD`** (ưu tiên `l/n → s/x → tr/ch → âm cuối → thanh điệu`), hệ thống hỗ trợ chế độ **`ETHNIC_MINORITY`** dành cho trẻ em dân tộc thiểu số học tiếng Việt như ngôn ngữ thứ hai (ưu tiên **6 Thanh điệu & Phụ âm cuối `-p/-t/-c/-m/-n/-ng/-nh`**, mở đầu bằng Bước 1 Nghe-Chọn ở tốc độ chậm `0,8×` kèm hướng dẫn SVG đường lượn cao độ và khép khẩu hình cuối vần).
- **Phạm vi triển khai kỹ thuật**: Hoạt động trọn vẹn trên trình duyệt Web hiện đại (Desktop, Tablet, Mobile Web qua WebAudio & HTML5 Canvas với các bề mặt `/`, `/hoc`, `/mua-chu`, `/phu-huynh`, `/voice-lab`, `/library`, `/quan-tri/thu-mau`, `/workspace/*`) và ứng dụng di động React Native (`apps/mobile`), kết nối tới cụm máy chủ cục bộ hoặc máy chủ đám mây trực tuyến HTTPS (`https://speakup.160-250-133-168.sslip.io`) không phụ thuộc dịch vụ ASR đám mây bên thứ ba.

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
2. **Không gán nhãn phần trăm phát âm (`%`) và không phán xét tiêu cực**: Giao diện của trẻ và trang `/phu-huynh` cấm tuyệt đối việc hiển thị các con số kiểu *"82% chuẩn xác"* hay các từ mang tính phán xét (*"sai"*, *"kém"*, *"yếu"* — được kiểm tra tự động bằng hàm `scanChildSurfaceTextForForbiddenTerms`), thay bằng phản hồi định tính tô màu 3 phần âm tiết (**Âm đầu · Vần & Âm cuối · Thanh điệu**) và khay nghe lại cho phụ huynh.
3. **Công bố trung thực nguồn hiệu chuẩn và trạng thái dữ liệu giọng trẻ em (`childConsentFieldDataUsed = false`, `G5-01` / `G5-03` = `NOT_VERIFIED`)**: Bộ chấm âm vị chính **`wav2vec2-vi-north-pron-v2`** được huấn luyện và hiệu chuẩn ngưỡng quyết định (`calibrated = true` trên tập kiểm định bất giao người nói và bất giao họ từ `val_eval_speaker_and_family_disjoint` nhằm khống chế tỷ lệ khen nhầm `falsePraiseRate = 1,59% <= 15%`, chỉ `1/63` ca trên tập `test_eval` đóng băng mù), trong khi nhánh chép lời tự do `PhoWhisper` giữ `calibrated = false`, `recognitionConfidence = null`; cả hai đều **không sử dụng bất kỳ dữ liệu giọng trẻ em thực địa nào** (`childConsentFieldDataUsed = false`). Việc kiểm định lâm sàng hoặc thực địa quy mô lớn trên giọng nói trẻ em 4–8 tuổi (`G5-01`, `G5-03`) tiếp tục được giữ nguyên trạng thái **`NOT_VERIFIED`** cho giai đoạn nghiên cứu hậu tốt nghiệp khi có phê duyệt của Hội đồng Đạo đức (IRB) — công việc này đã được hệ thống chuẩn bị sẵn hạ tầng kỹ thuật tại Phòng Thu Mẫu **`/quan-tri/thu-mau`**.

---

## 1.5. Những Đóng Góp Mới của Đồ Án

So với các đề tài xây dựng ứng dụng học tiếng Việt thông thường, **SpeakUp Kids (`v2.0.0`)** mang lại **6 đóng góp kỹ thuật và sư phạm nổi bật**:

1. **Bộ Chấm Phát Âm Âm Vị & 6 Thanh Điệu Tiếng Việt Miền Bắc Hợp Nhất `wav2vec2-vi-north-pron-v2` (`int8` ONNX · `DSP v2.1`, Không Phụ Thuộc PyTorch Runtime)**: Thiết kế bộ từ điển G2P `48` âm vị tiếng Việt miền Bắc, huấn luyện mô hình Wav2Vec2 CTC kết hợp đầu phân loại 6 thanh `NorthernToneHead` và đặc trưng đường lượn `1D-Viterbi F0` 5 chiều + `Child-VTLN` theo bách phân vị thứ `85` của $F_0$ hữu thanh, chấm điểm bằng **Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1** kiểm định trực tiếp phụ âm cuối (`-p/-t/-c/-ch/-m/-n/-ng/-nh`, đảo dấu locus trên nguyên âm tròn môi sau & `LPC-8 F3-F2 velar pinch`) và bắc cầu thanh hầu `[ʔ]` cho thanh `ngã` (`PER = 9,95%`, `Northern Tone Acc = 91,25%`, `overallMispronunciationF1 = 89,86%` `+19,05 pp`, `Accuracy = 88,89%`, `L/N & TR/CH F1 = 100,00%`, `final_coda F1 = 92,31%`, `falsePraiseRate = 1,59%`, McNemar `35 : 2`, suy luận CPU `int8` `P50 = 29,87 ms` `/score` & `46,43 ms` `/quick`), hợp nhất trên toàn bộ **5 Trò chơi Giọng nói**, `/hoc` và `/voice-lab`.
2. **Lộ Trình Học Hằng Ngày `/hoc` (Gương Giọng Tự Thân `0,8×`, 3 Micro-Quests, Giỏ Thẻ Nhớ Lâu Leitner 5 Hộp), Ghi Chú Hỗ Trợ Tiếng Mẹ Đẻ Vùng Cao Zero-PII & Adaptive `WordRain 2.0` `/mua-chu`**: Hiện thực hóa gương phản chiếu thính giác (`Nghe lại giọng con` & `So sánh chậm 0,8× (Mẫu → Con)`), 3 nhiệm vụ nhỏ mỗi ngày, vòng mục tiêu ngày (`DailyProgress`), Chuỗi ngày Nhân văn có khiên bảo lưu tuần (`streakFreezes`), thuật toán Leitner 5 hộp (`1/2/4/7/14` ngày, `ReviewItem`) với bộ trộn 8 lượt `70/20/10`, phản hồi tô màu 3 phần âm tiết (**Âm đầu · Vần & Âm cuối · Thanh điệu**), ghi chú tiếng mẹ đẻ vùng cao Zero-PII (*Chung vùng cao phía Bắc*, *Tày – Nùng*, *Thái – Mường*, *H'Mông – Dao* kèm mẹo *"Giữ khẩu hình"* khép âm cuối & cử chỉ tay 6 thanh điệu), cùng sân chơi Adaptive `WordRain 2.0` `/mua-chu` (nạp động thẻ đến hạn & nhóm âm ghim, vòng ôn giỏ thẻ, tắt chuông, `prefers-reduced-motion`) bên cạnh `/non-la-jump` và 3 Game 4D (`G1/G2/G3`) trên kho **`2.606 / 2.606` bài 5 Bậc hợp lệ `16 kHz`**.
3. **Xử lý Tín hiệu Thu Âm `Lossless 16 kHz PCM 17-tap FIR`, `MPM/NSDF` Chuẩn hóa Bán âm & Vòng đệm Tiền ghi `350 ms`**: Thu âm trực tiếp `16 kHz PCM WAV` không nén trên trình duyệt (phục hồi `+5,671 dB` dải cao `4,0–7,6 kHz` so với `Opus 32 kbps`), giải mã `Zero-PyAV RIFF` trong `0,341 ms`, cài đặt thuật toán **McLeod Pitch Method (`NSDF 85–520 Hz`)** chống nhảy quãng tám, vòng đệm tròn tiền ghi `350 ms` không mất phụ âm đầu và Gương giọng nói 1 chạm (`Mẫu → Bé`).
4. **Kiến trúc Quyền riêng tư Trẻ em & Góc Phụ huynh Định tính `/phu-huynh` Theo Chuẩn Pháp luật Việt Nam 2025–2026**: Hiện thực hóa Opt-in chủ động, đồng thuận hai tầng cho trẻ `7–8` tuổi, thu hồi tức thời bằng khóa bi quan `SELECT ... FOR UPDATE` + `dataEpoch`, trang `/phu-huynh` định tính `0` `%` (4 bậc thành thạo tiếng Việt, ghim `1–3` nhóm âm trọng tâm đồng bộ trực tiếp sang `/hoc` và `/mua-chu`, phát chậm `0,8×` lượt thu `UNCLEAR` + xác nhận bất biến `idempotent` + phiếu in tuần A4), giới hạn lưu trữ 30 ngày và đối chiếu `Tombstone Ledger` chống hồi sinh bản sao lưu.
5. **Kiến trúc Sản xuất Không Demo (`98` OpenAPI Operations, `27` Prisma Models), CLI `npm run admin:create` & Phòng Thu Mẫu Auto-QC `/quan-tri/thu-mau`**: Xóa bỏ hoàn toàn các cửa hậu đăng nhập nhanh demo/sandbox, trang bị CLI quản trị tương tác `npm run admin:create`, tối ưu truy vấn quản trị gộp `O(1)` an toàn `dataEpoch` (+ migration `perf_composite_indexes`), và xây dựng Phòng Thu Mẫu `/quan-tri/thu-mau` (Auto-QC 16 kHz PCM tức thời `snrDb`, `clippingRatio`, `activeSpeechMs`, kiểm chứng âm vị ONNX 1 chạm, thanh tiến độ **`X / 100 cặp từ đã thu`** và xuất gói dữ liệu bất giao người nói `60/20/20`).
6. **Đồng bộ Đa Nền tảng Web (Next.js `16.5.1`) + Mobile (`apps/mobile`), Kiểm thử E2E Playwright & Triển khai HTTPS VPS Cô lập Tài nguyên**: Đạt `10/10` cổng Chrome Layout, `53/53` bài kiểm thử Mobile, bộ E2E tự động `e2e/run-e2e.ts`, kho GitHub sạch `https://github.com/Tuanhimmnz/SpeakUp_Kids.git` và vận hành trực tuyến qua HTTPS TLS-ALPN (`:443`) kèm giới hạn tài nguyên tại `https://speakup.160-250-133-168.sslip.io`.

---

## 1.6. Bố Cục Cuốn Thuyết Minh Đồ Án

Ngoài phần Mở đầu và [Báo cáo tiến độ thực hiện dự án](./00-TIEN-DO-THUC-HIEN-DU-AN.md), nội dung cuốn thuyết minh được tổ chức thành 6 chương liên hoàn:

- **[Chương 1 — Tổng quan Đề tài Nghiên cứu và Định vị Sản phẩm](./CHUONG-1-TONG-QUAN-DE-TAI.md)**: Trình bày tính cấp thiết, khảo sát nghiên cứu liên quan, mục tiêu, phạm vi phi lâm sàng và 6 đóng góp mới của hệ thống `v2.0.0`.
- **[Chương 2 — Cơ sở Lý thuyết về Ngữ âm học Tiếng Việt, Bộ Chấm Âm Vị `wav2vec2-vi-north-pron-v2` và `PhoWhisper`](./CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md)**: Phân tích cấu trúc âm tiết, 6 thanh điệu, 10 nhóm đối lập âm vị, xử lý tín hiệu $F_0$, kiến trúc **`wav2vec2-vi-north-pron-v2` (`48` âm vị G2P, CTC + `NorthernToneHead` 6 thanh, `Forced-Alignment GOP` & `Competitor LLR`, `int8` ONNX)** cùng `PhoWhisper` dự phòng và căn chỉnh Needleman–Wunsch.
- **[Chương 3 — Phân tích, Thiết kế Hệ thống, Bảo mật Dữ liệu Trẻ em và Cơ chế Lộ trình `/hoc` & Trò chơi Giọng nói](./CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md)**: Đặc tả kiến trúc Monorepo, RBAC 3 vai trò không demo, lược đồ cơ sở dữ liệu ERD **`27` models** (`DailyProgress`, `ReviewItem`, `VoiceSample`), thiết kế lộ trình `/hoc` (Leitner 5 hộp + `ETHNIC_MINORITY`), `/mua-chu` `60fps` và tuân thủ pháp luật Việt Nam 2025–2026.
- **[Chương 4 — Hiện thực hóa Sản phẩm Đa nền tảng, Giáo trình 5 Bậc và Hệ thống Quản trị Học liệu & Hồ sơ](./CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md)**: Trình bày chi tiết kỹ thuật hiện thực hóa Backend **`98` OpenAPI operations**, kiểm toán `2.606` bài `16 kHz`, các bề mặt `/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau`, 3 Game 4D, CMS 360° và triển khai HTTPS VPS.
- **[Chương 5 — Thực nghiệm, Kiểm thử Đa tầng và Đánh giá Kết quả](./CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md)**: Tổng hợp kiểm thử tự động 6 tầng (gồm Playwright `e2e/run-e2e.ts`), kết quả thực nghiệm và đối sánh trực tiếp **`wav2vec2-vi-north-pron-v2`** với đường cơ sở `PhoWhisper`, hiệu năng độ trễ CPU `int8` và ranh giới trung thực học thuật.
- **[Chương 6 — Kết luận, Kịch bản Trình diễn Bảo vệ 7 Phút và Bộ Câu hỏi Phản biện](./CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md)**: Đánh giá mức độ hoàn thành mục tiêu, hạn chế khách quan, hướng phát triển tiếp theo, kịch bản demo trực tiếp 7 phút bằng xác thực thật qua `/hoc`, `/mua-chu`, `/phu-huynh`, `/quan-tri/thu-mau` và bộ câu hỏi phản biện chuyên sâu.
