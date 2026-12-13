# Báo Cáo Nghiên Cứu Kỹ Thuật SOTA & Mã Nguồn Mở V31 (`RESEARCH_V31.md`)

- **Phiên làm việc**: `overnight-20261127-v30` -> Nâng cấp Sâu Đa Vòng **V31 (`DEEP_UPGRADE` + `AUTO_IMPROVE`)**
- **Mục tiêu nghiên cứu**: Giải quyết triệt để các giới hạn học thuật & kỹ thuật còn lại sau mốc V30 bằng những thuật toán chuẩn mực đã được công bố trên cộng đồng khoa học và các kho mã nguồn mở uy tín.

---

## 1. Nhận Dạng Tiếng Nói Tiếng Việt Đa Bậc (`PhoWhisper` + `CTranslate2` + `Silero VAD`)

### 1.1. Cơ sở tham chiếu
- **VinAI Research — `PhoWhisper`** (*Le et al., 2024 — "PhoWhisper: Automatic Speech Recognition for Vietnamese"*): Mô hình Whisper được huấn luyện trên 844 giờ tiếng Việt đa phương ngữ, giữ ưu thế vượt trội so với Whisper đa ngữ gốc ở hệ thống 6 thanh điệu và phụ âm đầu tiếng Việt.
- **OpenAI Whisper & CTranslate2 (`SYSTRAN/faster-whisper`)**: Cơ chế lượng tử hóa `int8` hậu huấn luyện giúp giảm ~4 lần bộ nhớ và tăng tốc suy luận CPU/GPU mà không làm suy giảm độ chính xác âm vị.
- **Silero VAD (`snakers4/silero-vad`)**: Bộ phát hiện hoạt động tiếng nói mạng nơ-ron siêu nhẹ hoạt động trên khung `512` mẫu ở `16 kHz` (`32 ms`).

### 1.2. Phát hiện thực nghiệm trên kho mã & giải pháp V31
1. **Hiện tượng trôi ngôn ngữ (Language-Model Drift) khi mở khóa `proj_out.weight` trên tập nhỏ**:
   - Ở bản V28 (`phowhisper-base-vi-short-v2`, `394` mẫu huấn luyện từ đơn/từ ghép), việc tinh chỉnh toàn bộ bộ giải mã mà không đóng băng ma trận nhúng từ vựng khiến xác suất đồng xuất hiện âm tiết bị lệch trên các từ láy ít gặp (ví dụ: `"ngân nga"` bị kéo về `"ngần ngờ"`), đồng thời hoàn toàn thiếu câu dài `7–10` âm tiết cho Bậc 4 & Bậc 5.
   - **Giải pháp V31 (`phowhisper-base-vi-5stage-v3`)**: Đóng băng cứng `model.decoder.embed_tokens` và `proj_out.weight` để bảo toàn tri thức từ vựng tiếng Việt 844 giờ của VinAI; mở rộng tập huấn luyện bản quyền mở `CC0-1.0` (`Common Voice 17.0` + `Lingua Libre`) bao phủ đầy đủ `1–10` âm tiết với chốt chặn **`enforce_transcript_disjointness`** (`0%` trùng lặp văn bản chuẩn hóa giữa `train`, `dev` và `holdout`).
2. **Mất phụ âm tắc cuối không bật hơi (`-p, -t, -c`) ở rìa phải đoạn thu & cắt hai lần bởi VAD**:
   - Phụ âm cuối tiếng Việt (`-p` trong `"lễ phép"`, `-t` trong `"mát mẻ"`, `-c` trong `"bác sĩ"`) là âm tắc đóng miệng không bật hơi (unreleased stops); đặc trưng âm học nằm ở quá trình chuyển tiếp formant `80–150 ms` ngay trước điểm đóng thanh quản. Khi tệp âm thanh kết thúc sát rìa hoặc bị `Silero VAD` cắt hai lần (`engine.py` tiền xử lý + `faster-whisper` nội bộ), cửa sổ STFT cuối bị cụt làm `"lễ phép"` bị nhận nhầm thành `"lễ sếp"`.
   - **Giải pháp V31**: Tắt VAD lặp lần hai khi đã qua tiền xử lý Silero VAD; áp dụng đệm bất đối xứng **`360 ms` trước khởi âm / `260 ms` sau kết âm** cộng thêm **`200 ms` khoảng lặng ngữ cảnh cuối câu** cho các lượt thu ngắn dưới `6.0 giây`.

---

## 2. Xử Lý Tín Hiệu Số (DSP) WebAudio Thời Gian Thực Cho Giọng Trẻ Em

### 2.1. Thuật toán Cao độ McLeod (`MPM` — McLeod & Wyvill, ICMC 2005)
- **Vấn đề của tự tương quan ngây thơ (Naive Autocorrelation)**:
  - Trẻ em từ 4–9 tuổi có tần số cơ bản $F_0$ cao (`220–450 Hz`, thậm chí vọt lên `520 Hz` ở thanh *sắc* và thanh *ngã*), nằm rất gần formant thứ nhất $F_1$ của nguyên âm khép (`/i/, /u/ ≈ 300–420 Hz`). Hàm tự tương quan không chuẩn hóa dễ chọn nhầm cực đại tại $2 T_0$ (lỗi tụt quãng tám — *octave-halving error*).
- **Công thức Chuẩn hóa Hiệu Bình phương (`NSDF`) áp dụng trong V31**:
  $$d'(\tau) = \frac{2 \sum_{j=0}^{W - 1 - \tau} x_j \, x_{j+\tau}}{\sum_{j=0}^{W - 1 - \tau} \left(x_j^2 + x_{j+\tau}^2\right)}, \quad d'(\tau) \in [-1, 1]$$
  - Thuật toán tìm các khoảng dương sau điểm cắt không đầu tiên (positive zero-crossing), xác định cực đại toàn cục $n_{\max}$ và chọn **đỉnh cục bộ đầu tiên** vượt ngưỡng $k \cdot n_{\max}$ (với $k = 0.85$), sau đó nội suy parabol 3 điểm để đạt độ phân giải dưới 1 mẫu (sub-sample accuracy). Cơ chế chọn đỉnh đầu tiên triệt tiêu lỗi tụt quãng tám trên giọng trẻ em.

### 2.2. Chuẩn hóa Đường nét Thanh điệu theo Bán âm Thích nghi Người nói (Speaker-Adaptive Semitones)
- **Cơ sở ngôn ngữ học**: Thanh điệu tiếng Việt được tri nhận theo tỷ lệ tần số lô-ga-rít tương đối so với quãng giọng tự nhiên của từng người nói, không phải giá trị Hz tuyệt đối (nếu vẽ cố định `110–380 Hz`, giọng nam trầm của bố mẹ và giọng cao của bé sẽ lệch hẳn khỏi khung pha lê ở Game `G2`).
- **Công thức chuẩn hóa trong V31 (`ToneCrystalCanvas`)**:
  $$s(t) = 12 \log_2 \left( \frac{f_0(t)}{\tilde{f}_0} \right)$$
  trong đó $\tilde{f}_0$ là trung vị trượt (running median) của các khung hữu thanh hợp lệ của chính người đang nói, ánh xạ mượt vào dải $\pm 8$ bán âm.

### 2.3. Bộ đệm Vòng Tiền Khởi Âm `350 ms` (`PCM Pre-Roll Ring Buffer`) & Khẩu hình 3 Dải Tần
- **Khắc phục mất phụ âm đầu do chu kỳ cắt `MediaRecorder`**: Thay vì khởi động lại `MediaRecorder` ngắt quãng làm mất `120–250 ms` phụ âm đầu (`tr-, kh-, s-, ng-`) hoặc gửi kèm hàng giây im lặng gây báo giả `TOO_QUIET`, V31 duy trì bộ đệm vòng PCM `Float32` liên tục `350 ms` trên `AudioContext` và đóng gói trực tiếp luồng `WAV PCM 16 kHz mono` ngay khi phát hiện khởi âm đến khi kết thúc câu nói.
- **Khẩu hình động từ phổ năng lượng 3 dải (`Low 80–450 Hz`, `Mid/F1 450–1200 Hz`, `High/F2+Fricative 1800–5500 Hz`)**: Kết hợp tỷ số năng lượng dải cao (nhận diện âm xát/tắc xát môi-răng, quặt lưỡi) và độ mở hàm dải trung để điều khiển mượt 6 trạng thái khẩu hình 4D (`bilabial`, `open`, `round`, `spread`, `alveolar`, `neutral`) ở tốc độ `60 fps`.

---

## 3. Sư Phạm Trị Liệu Ngôn Ngữ Trẻ Em & Thiết Kế Trò Chơi Không Phán Xét

- **Gương Thính Giác 1 Chạm (`1-Tap Auditory Mirror` — tham khảo nguyên lý phản hồi tự nghe của *Speech Blubs* & *Otsimo*)**: Sau mỗi lượt nói, trẻ có thể bấm 1 nút duy nhất để nghe nối tiếp tự động `[Giọng Mẫu Chuẩn] -> (nghỉ 350 ms) -> [Giọng Của Bé vừa thu]`, giúp trẻ tự cảm nhận sự khác biệt về âm đầu hoặc thanh điệu thông qua bắt chước tự nhiên mà không cần chữ viết phức tạp.
- **Căn chỉnh Âm tiết Quy hoạch Động (`Needleman–Wunsch Syllable Alignment`)**: Đồng bộ trên cả Web và Mobile để bóc tách chính xác từng âm tiết trong cụm từ/câu dài (Bậc 3–5) thành các thẻ màu thân thiện cho phụ huynh và biên tập viên quan sát chi tiết lỗi thế âm đầu, vần hay thanh điệu.
