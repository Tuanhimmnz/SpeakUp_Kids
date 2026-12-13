# Báo cáo Đánh giá Thực nghiệm Thế hệ 2 (`eval-v2`): Mô hình Âm vị & Thanh điệu Bắc Bộ `wav2vec2-vi-north-pron-v2` (ONNX `int8`) Đối sánh Trực tiếp `PhoWhisper`

> [!IMPORTANT]
> **Hồ sơ lưu trữ mốc cơ sở ban đầu `v1.0.0` (Initial `v1.0.0` Baseline Checkpoint — Trước Hiệu Chuẩn Wave 1)**: Tài liệu này lưu giữ kết quả đánh giá mốc cơ sở `v1.0.0` ban đầu trước đợt nâng cấp và tái hiệu chuẩn **Wave 1** (hợp nhất đặc trưng DSP vật lý âm xát/âm cuối, theo dõi quỹ đạo `1D-Viterbi F0` liên tục, chuẩn hóa thanh đạo mù mục tiêu `Child-VTLN` và tối ưu hóa phiên `ONNX Runtime`).
> Để tra cứu **bộ số liệu sản xuất `v1.1.0` đang vận hành chính thức** cùng mã băm **`SHA-256` hiện hành** (khớp [registry.json](../../models/registry.json): **`overall F1 = 0.8759`**, `l_n F1 = 1.0000`, `s_x F1 = 0.8571`, `tr_ch F1 = 1.0000`, `final_coda F1 = 0.8421`, `tone F1 = 0.8163`, `child_vtln F1 = 0.8889`, `PER = 9.95%`, `Tone Acc = 91.21%`, `falsePraiseRate = 4.76%`, McNemar `33 : 3`, `tone_classifier.onnx` `8190cd7ad825461103c8d33069179bae04f8f460a522cb826fc850f3b4dde42d`, `calibration.json` `76fc43927a11d28cc3455ed19016c29c200ba6e48197ef9e8988df38fef7aced`, độ trễ CPU **`P50 = 29.11 / 44.23 ms`** cho `/score` và `/quick`), vui lòng xem trực tiếp tại **[eval-final.md](eval-final.md)**.

## 1. Tóm tắt Kiến trúc & Đột phá Kỹ thuật

Thế hệ 1 (`PhoWhisper` `CTranslate2 int8`) là mô hình chuyển giọng nói thành văn bản (*seq2seq autoregressive ASR*) có tích hợp mô hình ngôn ngữ nội tại ở bộ giải mã, dẫn đến hai hạn chế cố hữu khi chấm phát âm trẻ em:
1. **Thiên lệch tự sửa hộ (*LM Autocorrect Bias*)**: Khi người học đọc sai âm vị tạo thành âm tiết hiếm hoặc vô nghĩa (`"lón lá"`, `"đẹ"`, `"bắ"`, `"xôi"` thay `"sôi"`), bộ giải mã ngôn ngữ có xu hướng kéo văn bản về từ có nghĩa hoặc thất bại dưới biến đổi thanh quản ngắn của trẻ em (`Child-VTLN`).
2. **Độ trễ CPU cao (`430–930 ms`)**: Quá trình giải mã tự hồi quy qua nhiều lớp Transformer Decoder không đáp ứng tốt mini-game phản xạ nhanh như `WordRain` (`<= 1.5s`, yêu cầu `P50 < 300 ms`).

Mô hình **`wav2vec2-vi-north-pron-v2`** loại bỏ hoàn toàn mô hình ngôn ngữ mức từ và đánh giá trực tiếp ở tầng **âm học – âm vị – đường nét thanh điệu Bắc Bộ**:
- **Bộ phân tích G2P Bắc Bộ tự thân (`services/speech/pron/g2p_north.py`)**: Chuẩn hóa `NFC`, tách mọi âm tiết tiếng Việt thành `(initial, ortho_initial, medial, nucleus, coda, rime, tone, ctc_tokens)` trên bảng từ vựng cố định **`48` âm vị Bắc Bộ (`PHONEME_VOCAB`)** (tách riêng 10 âm cuối không bật hơi `-m, -n, -ng, -nh, -p, -t, -c, -ch, -w, -j` để không xung đột biên âm tiết khi căn chỉnh Viterbi), đạt `228/228` ca kiểm thử đơn vị và `0` lỗi phân tích trên `14.636` câu ngữ liệu thực.
- **Kiến trúc mạng hợp nhất (`services/speech/train/tone_head.py`)**: Khởi tạo từ `nguyenvulebinh/wav2vec2-base-vietnamese-250h` (`12` tầng Transformer, bước khung `20 ms`), gắn đồng thời **Đầu CTC 48 Âm vị** và **Đầu Thanh điệu Bắc Bộ 6 Lớp (`NorthernToneHead`)** kết hợp vector gộp hai nửa âm tiết `[mean_all, second_half - first_half]` (`512-D`, bắt hiện tượng nghẹn thanh hầu *creaky voice* của thanh `ngã`/`nặng`) với **5 đặc trưng đường nét F0 chuẩn hóa theo người nói** `[mean, slope, curvature, min_pos, glottal_drop]`.
- **Xuất ONNX & Lượng tử hóa Động `int8` (`121.3 MB`)**: Lượng tử hóa `MatMul/Gemm` sang `QUInt8` trong khi giữ `fp32` cho 7 tầng CNN trích xuất dạng sóng 1D, chạy thuần trên `.venv` qua `onnxruntime` + `numpy` (**`0` phụ thuộc `torch`**).

## 2. Dữ liệu Huấn luyện, Kiểm chứng Không Rò rỉ & Lịch sử Hội tụ GPU (`RTX 3060`)

- **Thiết bị huấn luyện**: `NVIDIA GeForce RTX 3060 Laptop GPU` (`fp16` mixed precision).
- **Tổng số bước cập nhật trọng số**: `3595` optimizer steps qua `8` epochs (tăng cường dữ liệu trực tuyến: biến thiên tốc độ `0.90–1.10x`, dịch chuyển thanh đạo trẻ em `Child-VTLN alpha ∈ [0.835, 0.945]`, nhiễu phòng màu `SNR 20–35 dB`).
- **Phân chia Bất giao Người đọc & Bất giao Họ Cặp Tối Thiểu (`Speaker-Disjoint & Family-Disjoint`)**:
  - `train`: **`6254`** mẫu (`2979` câu giọng người thật `AILAB-VNUHCM/vivos` + `1270` từ/cụm giọng người thật `Lingua Libre CC0` + `2005` mẫu chuẩn chính âm Bắc Bộ 16 kHz; `75` người đọc độc lập).
  - `val`: **`432`** câu giọng người thật (`19` người đọc độc lập) + **`94`** ca kiểm thử phát âm đúng/sai thực tế (`val_eval.jsonl`) dùng riêng cho hiệu chuẩn ngưỡng GOP/LLR.
  - `test` (đóng băng mù): **`804`** câu giọng người thật (`20` người đọc độc lập) + **`126`** ca kiểm thử phát âm đúng/sai cặp tối thiểu (`test_eval.jsonl` phủ cả `adult_clean` và `child_vtln`).
  - Kiểm chứng mã băm & người đọc: `zeroAudioHashLeakageVerified = True`, `zeroHumanSpeakerLeakageVerified = True`.

### Quá trình hội tụ qua từng Epoch trên GPU

| Epoch | Optimizer Steps | Train CTC Loss | Train Tone Loss | Held-out `val` PER | Held-out `val` Tone Acc | Thời gian (s) |
|---:|---:|---:|---:|---:|---:|---:|
| `1` | `421` | `5.5545` | `0.9759` | **`9.46%`** (`0.0946`) | **`84.98%`** | `99.6s` |
| `2` | `841` | `1.3580` | `0.5618` | **`7.57%`** (`0.0757`) | **`94.04%`** | `100.3s` |
| `3` | `1261` | `1.1547` | `0.4725` | **`7.01%`** (`0.0701`) | **`97.03%`** | `101.3s` |
| `4` | `1682` | `1.0248` | `0.4187` | **`6.80%`** (`0.0680`) | **`96.81%`** | `101.1s` |
| `5` | `2102` | `0.9369` | `0.3811` | **`6.62%`** (`0.0662`) | **`97.26%`** | `101.4s` |
| `6` | `2599` | `1.2331` | `0.4223` | **`6.62%`** (`0.0662`) | **`96.55%`** | `120.0s` |
| `7` | `3097` | `1.1679` | `0.4058` | **`6.42%`** (`0.0642`) | **`96.94%`** | `121.9s` |
| `8` | `3595` | `1.1533` | `0.4008` | **`6.54%`** (`0.0654`) | **`96.81%`** | `120.1s` |

## 3. Kết quả Đánh giá Độc lập trên Tập `test` Đóng băng

### 3.1. Cổng Nghiệm thu Bắt buộc (`Hard Acceptance Gates`)

| Tiêu chí nghiệm thu | Ngưỡng yêu cầu | Kết quả đạt được (`test`) | Trạng thái |
|---|---|---|---|
| **Điểm F1 phát hiện ngọng `l / n` (`l_n F1`)** | `>= 0.7500` | **`1.0000`** (`P=1.0000`, `R=1.0000`) | `PASS` |
| **Tỷ lệ khen nhầm lỗi (`falsePraiseRate`)** | `<= 0.1500` (`15.0%`) | **`0.0476`** (`4.76%`, `3/63` ca) | `PASS` |
| **Độ trễ CPU `/pronunciation/quick` `P50` (`.venv`)** | `< 300.0 ms` (mục tiêu `< 150 ms`) | **`35.86 ms`** (`P95 = 37.56 ms`) | `PASS` |

### 3.2. Độ lỗi Âm vị (`PER`) & Độ chính xác 6 Thanh điệu trên Giọng Người thật Độc lập (`test.jsonl`)

- **Số câu giọng người thật kiểm thử**: `804` câu (`15575` âm vị tham chiếu trên `20` người đọc chưa từng gặp).
- **Tỷ lệ lỗi âm vị (`Phoneme Error Rate - PER`)**: **`9.94%`** (`0.0994`, `1548 / 15575` phép chỉnh sửa).
- **Độ chính xác phân loại 6 Thanh điệu Bắc Bộ**: **`91.17%`** (`5152` âm tiết).

### 3.3. Đối sánh Trực tiếp (`Head-to-Head`) với `PhoWhisper` trên Tập Phát âm Cặp Tối Thiểu (`test_eval.jsonl`, `N = 126`)

Đối chiếu trực tiếp trên cùng `126` mẫu kiểm thử mù giữa **`wav2vec2-vi-north-pron-v2` (ONNX `int8` GOP + Competitor LLR)** và **`phowhisper-base-vi-5stage-v4` (`CTranslate2 int8` Free-Decode Baseline)**:

| Chỉ số đánh giá trên `test_eval` | Baseline `phowhisper-base-vi-5stage-v4` | **`wav2vec2-vi-north-pron-v2` (ONNX `int8`)** | Mức cải thiện |
|---|---|---|---|
| **Tổng thể F1 phát hiện phát âm sai** | `0.7081` | **`0.8163`** | **`+10.82 pp`** |
| **Độ chính xác phân lớp tổng thể (`Accuracy`)** | `62.70%` | **`78.57%`** | **`+15.87 pp`** |
| **Tỷ lệ khen nhầm lỗi (`falsePraiseRate`)** | `9.52%` | **`4.76%`** | `-4.76 pp` |
| **Nhóm trọng tâm `l / n` (`l_n F1`)** | `0.8750` | **`1.0000`** | **`+12.50 pp`** |
| **Nhóm âm xát `s / x` (`s_x F1`)** | `0.5882` | **`0.7143`** | **`+12.61 pp`** |
| **Nhóm âm quặt lưỡi `tr / ch` (`tr_ch F1`)** | `0.6667` | **`1.0000`** | **`+33.33 pp`** |
| **Nhóm âm cuối & mất âm cuối (`final_coda F1`)** | `0.6809` | **`0.7347`** | **`+5.38 pp`** |
| **Nhóm thanh điệu `hỏi/ngã/nặng & sắc/huyền` (`tone F1`)** | `0.6786` | **`0.7917`** | **`+11.31 pp`** |
| **Miền người lớn sạch (`adult_clean F1`)** | `0.7342` | **`0.8250`** | **`+9.08 pp`** |
| **Miền thanh quản trẻ em (`child_vtln F1`)** | `0.6829` | **`0.8060`** | **`+12.31 pp`** |
| **Độ trễ CPU `P50 / P95` (`.venv`, 4 luồng)** | `444.51` / `510.03 ms` | **`35.86` / `37.56 ms`** (`/quick`) | **Nhanh gấp `12.4x`** |
| **Đối chiếu cặp McNemar (`n10` thắng / `n01` thua)** | — | **`n10 = 28` thắng vs `n01 = 8` thua** | Vượt trội rõ rệt |

### 3.4. Chi tiết Độ trễ Suy luận CPU trong `.venv` (`onnxruntime`, Không dùng PyTorch)

| Chế độ Endpoint | Số mẫu đo | `P50` (ms) | `P90` (ms) | `P95` (ms) | Trung bình (ms) |
|---|---:|---:|---:|---:|---:|
| **`POST /pronunciation/quick`** (`<= 1.5s`, 3 thẻ WordRain) | `14` | **`35.86 ms`** | `36.63 ms` | `37.56 ms` | `35.04 ms` |
| **`POST /pronunciation/score`** (Phân tích đầy đủ + gợi ý khẩu hình) | `126` | **`21.69 ms`** | `27.55 ms` | `30.25 ms` | `22.67 ms` |

## 4. Mã băm Kiểm toàn vẹn Mô hình (`SHA-256` Checksums)

- `wav2vec2_phoneme_tone.int8.onnx`: `3f24844230c5dbfcde76e4c291f783eadfa3696456f03c6c9ddfa5a359d079ab`
- `wav2vec2_phoneme_tone.onnx`: `c7794f4f2633e3c459bfa594c0ff02f2083e181cb1ec1a660e043b2168bbbed9`
- `tone_classifier.onnx`: `66906840ce9bd18a05237a1aae8805fd22129386f5833ac08e0d4d5a5d54a4d0`
- Danh bạ đăng ký mô hình: [registry.json](../../models/registry.json)

## 5. Giới hạn Phương pháp luận & Minh bạch Đạo đức

- **Hiệu chuẩn ngưỡng (`calibrated = true` trên `val_eval`)**: Ngưỡng GOP và biên tỷ số hợp lý (`margin`) được hiệu chuẩn trên tập `val_eval.jsonl` hoàn toàn tách biệt người đọc và tách biệt họ cặp tối thiểu với cả `train` và `test`, đảm bảo tỷ lệ khen nhầm lỗi `falsePraiseRate <= 15%`.
- **Ranh giới dữ liệu trẻ em (`childConsentFieldDataUsed = false`)**: Kho huấn luyện sử dụng ngữ liệu giọng người thật công khai (`AILAB-VNUHCM/vivos`, `Lingua Libre CC0`) kết hợp kho chuẩn chính âm Bắc Bộ 16 kHz và phép biến đổi chiều dài thanh quản `Child-VTLN` (`alpha = 0.85`). Khi triển khai thu âm trẻ em thực địa theo [recording-protocol.md](../data/recording-protocol.md), cần tái hiệu chuẩn `calibration.json` trên mẫu đồng thuận của phụ huynh trước khi công bố hiệu lực lâm sàng.
