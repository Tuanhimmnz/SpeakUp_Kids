# Báo cáo Đánh giá Thực nghiệm Tổng kết (`eval-final`): Mô hình Âm vị & Thanh điệu Bắc Bộ `wav2vec2-vi-north-pron-v2` (ONNX `int8`) Đối sánh Trực tiếp `PhoWhisper`

## 1. Tóm tắt Phương pháp luận, Kiến trúc & Đột phá Kỹ thuật

Thế hệ 1 (`PhoWhisper` `CTranslate2 int8`) là mô hình chuyển giọng nói thành văn bản (*seq2seq autoregressive ASR*) có tích hợp mô hình ngôn ngữ nội tại ở bộ giải mã, dẫn đến hai hạn chế cố hữu khi chấm phát âm trẻ em:
1. **Thiên lệch tự sửa hộ (*LM Autocorrect Bias*)**: Khi người học đọc sai âm vị tạo thành âm tiết hiếm hoặc vô nghĩa (`"lón lá"`, `"đẹ"`, `"bắ"`, `"xôi"` thay `"sôi"`), bộ giải mã ngôn ngữ có xu hướng kéo văn bản về từ có nghĩa hoặc thất bại dưới biến đổi thanh quản ngắn của trẻ em (`Child-VTLN`).
2. **Độ trễ CPU cao (`430–930 ms`)**: Quá trình giải mã tự hồi quy qua nhiều lớp Transformer Decoder không đáp ứng tốt mini-game phản xạ nhanh như `WordRain` (`<= 1.5s`, yêu cầu `P50 < 300 ms`).

Mô hình **`wav2vec2-vi-north-pron-v2`** loại bỏ hoàn toàn mô hình ngôn ngữ mức từ và đánh giá trực tiếp ở tầng **âm học – âm vị – đường nét thanh điệu Bắc Bộ**:
- **Bộ phân tích G2P Bắc Bộ tự thân (`services/speech/pron/g2p_north.py`)**: Chuẩn hóa `NFC`, tách mọi âm tiết tiếng Việt thành `(initial, ortho_initial, medial, nucleus, coda, rime, tone, ctc_tokens)` trên bảng từ vựng cố định **`48` âm vị Bắc Bộ (`PHONEME_VOCAB`)** (tách riêng 10 âm cuối không bật hơi `-m, -n, -ng, -nh, -p, -t, -c, -ch, -w, -j` để không xung đột biên âm tiết khi căn chỉnh Viterbi), đạt `228/228` ca kiểm thử đơn vị và `0` lỗi phân tích trên `14.636` câu ngữ liệu thực.
- **Kiến trúc mạng hợp nhất (`services/speech/train/tone_head.py`)**: Khởi tạo từ `nguyenvulebinh/wav2vec2-base-vietnamese-250h` (`12` tầng Transformer, bước khung `20 ms`), gắn đồng thời **Đầu CTC 48 Âm vị** và **Đầu Thanh điệu Bắc Bộ 6 Lớp (`NorthernToneHead`)** kết hợp vector gộp hai nửa âm tiết `[mean_all, second_half - first_half]` (`512-D`, bắt hiện tượng nghẹn thanh hầu *creaky voice* của thanh `ngã`/`nặng`) với **5 đặc trưng đường nét F0 chuẩn hóa theo người nói** `[mean, slope, curvature, min_pos, glottal_drop]`.
- **Xuất ONNX & Lượng tử hóa Động `int8` (`121.3 MB`)**: Lượng tử hóa `MatMul/Gemm` sang `QUInt8` trong khi giữ `fp32` cho 7 tầng CNN trích xuất dạng sóng 1D, chạy thuần trên `.venv` qua `onnxruntime` + `numpy` (**`0` phụ thuộc `torch`**).
- **Phương pháp luận chấm điểm GOP & Tỷ số Hợp lý Đối thủ Kết hợp DSP v2.1 (`Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`)**: Căn chỉnh cưỡng bức Viterbi vector hóa trên NumPy (hấp thụ từ đệm tiền tố/hậu tố với cổng chống kích hoạt nhầm trên âm tiết nghẹn `ngã`, đồng thời bắc cầu qua điểm khép thanh hầu `1–3` khung `[ʔ]` để khôi phục trọn vẹn đuôi vút `[4]` của thanh `ngã [32ʔ4]`), chuẩn hóa thanh đạo trẻ em mù mục tiêu (`Target-Blind Child-VTLN`, `ref_f0_hz >= 255 Hz -> 232 Hz`) kết hợp hệ số tỷ lệ dải tần theo bách phân vị thứ `85` của F0 hữu thanh giúp bảo vệ giọng trẻ em ở thanh trầm (`hỏi/huyền/nặng`), theo dõi F0 liên tục bằng `1D-Viterbi + lọc trung vị 3 điểm`, kết hợp đặc trưng DSP vật lý (`SBER 4.3–7.8 kHz / 1.7–3.9 kHz` cho `s / x`, độ nghiêng phổ bật hơi cho `tr / ch`, đảo dấu locus âm cuối `-n/-t` vs `-ng/-c` trên nguyên âm tròn môi sau `/u, ô, o, uô/`, neo vùng ổn định nguyên âm `[0.25..0.55]` cùng `LPC-8 F3-F2 velar pinch` và tỷ số năng lượng điểm khép trên `/a, ă/`, cổng thanh `hỏi [313]` mượt hữu thanh & chống tăng nhầm `nặng` trên âm vang dài `huyền`, bổ sung đối thủ chuyển di ngôn ngữ mẹ đẻ `ETHNIC_MINORITY` `b->p`, `nh->n`, `sắc<->nặng` vần khép), hỗ trợ linh hoạt `max_duration_seconds ∈ [0.4, 15.0]` kèm `audioQuality` trên `/pronunciation/quick`, và tối ưu hóa phiên `ONNX Runtime` (`ORT_SEQUENTIAL`, tắt `allow_spinning`, gộp lô `tone_session`).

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
| **Tỷ lệ khen nhầm lỗi (`falsePraiseRate`)** | `<= 0.1500` (`15.0%`) | **`0.0159`** (`1.59%`, `1/63` ca) | `PASS` |
| **Độ trễ CPU `/pronunciation/quick` `P50` (`.venv`)** | `< 300.0 ms` (mục tiêu `< 150 ms`) | **`46.43 ms`** (`P95 = 51.45 ms`) | `PASS` |

### 3.2. Độ lỗi Âm vị (`PER`) & Độ chính xác 6 Thanh điệu trên Giọng Người thật Độc lập (`test.jsonl`)

- **Số câu giọng người thật kiểm thử**: `804` câu (`15575` âm vị tham chiếu trên `20` người đọc chưa từng gặp).
- **Tỷ lệ lỗi âm vị (`Phoneme Error Rate - PER`)**: **`9.95%`** (`0.0995`, `1549 / 15575` phép chỉnh sửa).
- **Độ chính xác phân loại 6 Thanh điệu Bắc Bộ**: **`91.25%`** (`5152` âm tiết).

### 3.3. Đối sánh Trực tiếp (`Head-to-Head`) với `PhoWhisper` trên Tập Phát âm Cặp Tối Thiểu (`test_eval.jsonl`, `N = 126`)

Đối chiếu trực tiếp trên cùng `126` mẫu kiểm thử mù giữa **`wav2vec2-vi-north-pron-v2` (ONNX `int8` GOP + Competitor LLR)** và **`phowhisper-base-vi-5stage-v4` (`CTranslate2 int8` Free-Decode Baseline)**:

| Chỉ số đánh giá trên `test_eval` | Baseline `phowhisper-base-vi-5stage-v4` | **`wav2vec2-vi-north-pron-v2` (ONNX `int8`)** | Mức cải thiện |
|---|---|---|---|
| **Tổng thể F1 phát hiện phát âm sai** | `0.7081` | **`0.8986`** | **`+19.05 pp`** |
| **Độ chính xác phân lớp tổng thể (`Accuracy`)** | `62.70%` | **`88.89%`** | **`+26.19 pp`** |
| **Tỷ lệ khen nhầm lỗi (`falsePraiseRate`)** | `9.52%` | **`1.59%`** | `-7.93 pp` |
| **Nhóm trọng tâm `l / n` (`l_n F1`)** | `0.8750` | **`1.0000`** | **`+12.50 pp`** |
| **Nhóm âm xát `s / x` (`s_x F1`)** | `0.5882` | **`0.8571`** | **`+26.89 pp`** |
| **Nhóm âm quặt lưỡi `tr / ch` (`tr_ch F1`)** | `0.6667` | **`1.0000`** | **`+33.33 pp`** |
| **Nhóm âm cuối & mất âm cuối (`final_coda F1`)** | `0.6809` | **`0.9231`** | **`+24.22 pp`** |
| **Nhóm thanh điệu `hỏi/ngã/nặng & sắc/huyền` (`tone F1`)** | `0.6786` | **`0.8163`** | **`+13.77 pp`** |
| **Miền người lớn sạch (`adult_clean F1`)** | `0.7342` | **`0.9067`** | **`+17.25 pp`** |
| **Miền thanh quản trẻ em (`child_vtln F1`)** | `0.6829` | **`0.8889`** | **`+20.60 pp`** |
| **Độ trễ CPU `P50 / P95` (`.venv`, 4 luồng)** | `406.76` / `469.78 ms` | **`46.43` / `51.45 ms`** (`/quick`) | **Nhanh gấp `8.8x`** |
| **Đối chiếu cặp McNemar (`n10` thắng / `n01` thua)** | — | **`n10 = 35` thắng vs `n01 = 2` thua** | Vượt trội rõ rệt |

### 3.4. Chi tiết Độ trễ Suy luận CPU trong `.venv` (`onnxruntime`, Không dùng PyTorch)

| Chế độ Endpoint | Số mẫu đo | `P50` (ms) | `P90` (ms) | `P95` (ms) | Trung bình (ms) |
|---|---:|---:|---:|---:|---:|
| **`POST /pronunciation/quick`** (`<= 1.5s`, 3 thẻ WordRain) | `14` | **`46.43 ms`** | `50.81 ms` | `51.45 ms` | `46.87 ms` |
| **`POST /pronunciation/score`** (Phân tích đầy đủ + gợi ý khẩu hình) | `126` | **`29.87 ms`** | `37.95 ms` | `42.55 ms` | `30.73 ms` |

## 4. Mã băm Kiểm toàn vẹn Mô hình (`SHA-256` Checksums)

- `wav2vec2_phoneme_tone.int8.onnx`: `3f24844230c5dbfcde76e4c291f783eadfa3696456f03c6c9ddfa5a359d079ab`
- `wav2vec2_phoneme_tone.onnx`: `c7794f4f2633e3c459bfa594c0ff02f2083e181cb1ec1a660e043b2168bbbed9`
- `tone_classifier.onnx`: `8190cd7ad825461103c8d33069179bae04f8f460a522cb826fc850f3b4dde42d`
- `calibration.json`: `30e483c236ffbb560a91f5c4904a43dadbcbc02eb3f6e506af046cbadb89ae1e`
- Danh bạ đăng ký mô hình: [registry.json](../../models/registry.json)

## 5. Giới hạn Phương pháp luận, Minh bạch Đạo đức & Hướng Phát triển Tương lai

- **Hiệu chuẩn ngưỡng bất giao (`calibrated = true` trên `val_eval`)**: Ngưỡng GOP và biên tỷ số hợp lý (`margin`) được hiệu chuẩn trên tập `val_eval.jsonl` hoàn toàn tách biệt người đọc và tách biệt họ cặp tối thiểu với cả `train` và `test`, đảm bảo tỷ lệ khen nhầm lỗi `falsePraiseRate <= 15%`.
- **Ranh giới dữ liệu trẻ em (`childConsentFieldDataUsed = false`)**: Kho huấn luyện và đánh giá hiện tại sử dụng ngữ liệu giọng người thật công khai (`AILAB-VNUHCM/vivos`, `Lingua Libre CC0`) kết hợp kho chuẩn chính âm Bắc Bộ 16 kHz và phép biến đổi chiều dài thanh quản `Child-VTLN` (`alpha = 0.85`), tuyệt đối chưa thu thập hay sử dụng giọng trẻ em chưa có đồng thuận.
- **Giới hạn học thuật & Hướng nghiên cứu tiếp theo**: Kiểm định lâm sàng quy mô lớn trên giọng nói trẻ em thực địa (lứa tuổi 4–8 và nhóm trẻ dân tộc thiểu số học tiếng Việt như ngôn ngữ thứ hai) vẫn là công việc nghiên cứu tương lai (*large-scale clinical child speech validation remains future work*). Hệ thống đã trang bị sẵn Phòng thu mẫu quản trị `/quan-tri/thu-mau` (`16 kHz` mono PCM WAV, kiểm tra phiếu đồng thuận, xuất phân tập `60/20/20` tách biệt người đọc) và quy trình [recording-protocol.md](../data/recording-protocol.md) để tái hiệu chuẩn `calibration.json` ngay khi có bộ dữ liệu thực địa được phê duyệt đạo đức.
