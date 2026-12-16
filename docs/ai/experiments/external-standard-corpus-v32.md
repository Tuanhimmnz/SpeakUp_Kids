# Báo cáo Tuyển chọn, Chuẩn hóa 16 kHz và Kiểm định ONNX Bộ Ngữ liệu Giọng Đọc Tiếng Việt Chuẩn Nguồn Mở 10 Nhóm Âm Bắc Bộ (`M-04` — `v3.2.0`)

> **TUYÊN BỐ MINH BẠCH DỮ LIỆU & ĐẠO ĐỨC NGHIÊN CỨU (`LUẬT C2`)**:
> - Toàn bộ **`360` bản thu âm thanh (`3.752` âm tiết, `1.093,22` giây = `18` phút `13,22` giây)** trong gói tham chiếu này là **NGỮ LIỆU GIỌNG NGƯỜI LỚN CHUẨN PHÒNG THU NGUỒN MỞ (`childConsentFieldDataUsed = false`)**, được tải trực tiếp từ các kho học thuật có giấy phép mở (`CC0-1.0` và `CC-BY-4.0`), **TUYỆT ĐỐI KHÔNG PHẢI DỮ LIỆU GIỌNG TRẺ EM THU THẬP THỰC ĐỊA**. Hai cổng kiểm định giọng trẻ thực địa `G5-01` và `G5-03` tiếp tục giữ nguyên trạng thái `NOT_VERIFIED` theo [eval-final.md](../eval-final.md) và [limitations-matrix.md](../../defense/limitations-matrix.md).
> - Quy trình tuân thủ nghiêm ngặt hàng rào chống rò rỉ dữ liệu kiểm thử: **`0` lần đọc, mở, chạm hay chấm trên tập kiểm thử đóng băng `.local/data/manifests/test.jsonl` và `test_eval.jsonl`** (có chốt chặn thời gian chạy `assert_sacred_holdout_untouched` ném ngoại lệ `PermissionError` tức thì). Các chỉ số kiểm thử độc lập đã công bố tại [eval-final.md](../eval-final.md) và [registry.json](../../../models/registry.json) (`PER = 9,95%`, `Tone Acc = 91,25%`, `F1 = 89,86%`, `falsePraiseRate = 1,59%`) được bảo toàn nguyên vẹn `100%`.
> - Toàn bộ tệp âm thanh `.wav` (`34.998.966` bytes ≈ `33,38 MiB`) và bộ nhớ đệm tải về được lưu cục bộ ngoại tuyến trong `.local/data/standard_corpora/` (đã khóa cứng trong `.gitignore` và kiểm soát qua `scripts/prepush-check.mjs`, `0` tệp nhị phân âm thanh nặng đưa vào lịch sử Git).

---

## 1. Mục tiêu Kỹ thuật & Liên kết Hồ sơ Pháp lý

Tiếp nối hồ sơ khảo sát xuất xứ và bản quyền tại [standard-speech-corpora.md](../../research/standard-speech-corpora.md) cùng thực nghiệm độ bền âm học [child-robustness-v31.md](./child-robustness-v31.md), hạng mục `M-04` trong phiên bản `v3.2.0` giải quyết ba yêu cầu cốt lõi:

1. **Tái lập `100%` bằng môi trường `.venv` sẵn có**: Xây dựng kịch bản [build_standard_vietnamese_corpus.py](../../../scripts/data/build_standard_vietnamese_corpus.py) tải trực tiếp qua HTTPS (`HTTP 200`, không cần `pyarrow`, `datasets` hay khóa đăng nhập cá nhân) từ ba nguồn mở có giấy phép sạch cho cả đối chuẩn học thuật lẫn nạp thử nghiệm vào phân hệ phòng thu mẫu `/quan-tri/thu-mau`:
   - **`Wikimedia Commons — Lingua Libre Tiếng Việt`** (`Category:Lingua_Libre_pronunciation-vie`, giấy phép **`CC0-1.0`**);
   - **`LSVSC — Large-Scale Vietnamese Speech Corpus`** (`doof-ferb/LSVSC`, lọc nghiêm ngặt `dialect = "northern dialect"`, giấy phép **`CC-BY-4.0`**);
   - **`Infore1 25 Hours`** (`doof-ferb/infore1_25hours`, giọng phát thanh viên phòng thu Hà Nội, giấy phép **`CC-BY-4.0`**).
2. **Phân tầng cân bằng đủ 10 nhóm đối lập âm vị – thanh điệu – âm cuối Bắc Bộ**: Mỗi nhóm đạt đúng **`36` bản thu độc lập (`36 × 10 = 360` mẫu, vượt ngưỡng `>= 300` mẫu)**, không trùng mã băm `SHA-256` giữa các nhóm và tách biệt `100%` mã băm `SHA-256` với toàn bộ tập huấn luyện, xác thực và đối chuẩn hiện có trong kho mã.
3. **Chuẩn hóa chuẩn phòng thu `16 kHz` & Kiểm định bằng mô hình `wav2vec2-vi-north-pron-v2` ONNX**: Chuyển đổi đồng nhất về `RIFF/WAVE 16.000 Hz Mono 16-bit PCM` ([recording-protocol.md](../../data/recording-protocol.md)), kiểm định nghiêm ngặt `clippingRatio == 0,0`, `SNR >= 18,0 dB`, chấm kiểm chứng từng âm tiết qua `PronunciationScorer` (`int8` ONNX) và xuất đồng thời tệp `.local/data/standard_corpora/standard_vi_10groups_manifest.jsonl` cùng gói nhập phòng thu `.local/data/standard_corpora/studio_export_manifest_v1.json` tương thích cấu trúc `VoiceSampleExportManifestResponse`.

---

## 2. Thiết kế Hàng rào Chống Rò rỉ Tập Kiểm thử & Quy trình Lọc 4 Bước

### 2.1. Chốt chặn bất giao người đọc và mã băm `SHA-256`

1. **Khóa cứng đường dẫn tập kiểm thử đóng băng (`assert_sacred_holdout_untouched`)**: Mọi thao tác đọc tệp trong [build_standard_vietnamese_corpus.py](../../../scripts/data/build_standard_vietnamese_corpus.py) đều đi qua hàm kiểm tra thành phần đường dẫn; bất kỳ tham chiếu nào chứa `test.jsonl` hoặc `test_eval.jsonl` đều bị chặn cứng bằng `PermissionError` (được kiểm thử tự động trong [test_standard_corpus.py](../../../scripts/data/test_standard_corpus.py)).
2. **Danh sách trắng người đọc `Lingua Libre` bất giao với `test.jsonl`**:
   - Theo bảng đối soát bất giao người đọc đã khóa trong `.local/data/manifests/summary.json` (`zeroHumanSpeakerLeakageVerified = true`, nghĩa là `(train ∪ val) ∩ test = ∅`), hai mã người đóng góp trên Wikimedia Commons đã nằm trong tập `train.jsonl` là `Penn Zero MSSJ` (`ll_cc0_penn_zero`) và `Zoopermarkt` (`ll_cc0_zoopermarkt`), do đó xác suất xuất hiện của họ trong `test.jsonl` bằng **`0%`**.
   - Kịch bản chỉ trích chọn các bản thu từ đơn **chưa từng xuất hiện** của danh sách trắng trên (loại bỏ toàn bộ `79` cặp `(người đọc, từ)` và toàn bộ `6.900+` mã băm `sha256` / `wavSha256` cùng `sourceUrl` đã có trong `train.jsonl`, `val.jsonl`, `val_eval.jsonl`, `vietnamese-benchmark-manifest.json` và `vietnamese-benchmark-v2-manifest.json`), đồng thời loại bỏ hoàn toàn các người đóng góp khác trên Commons để không chạm vào bất kỳ người đọc nào có thể thuộc tập kiểm thử độc lập.
3. **Hai nguồn độc lập mới `LSVSC Northern` và `Infore1 Hanoi Studio`**: Cả hai kho `CC-BY-4.0` này hoàn toàn độc lập với nguồn xây dựng `train/val/test` ban đầu và vẫn được đối chiếu chéo mã băm `SHA-256` trên cả luồng byte tải thô lẫn tệp `16 kHz` sau chuẩn hóa (`zeroSha256OverlapWithExistingManifestsVerified = true`).

### 2.2. Quy trình xử lý tín hiệu và tuyển chọn 4 bước

1. **Bước 1 — Khai phá siêu dữ liệu & lọc từ vựng học đường**:
   - Phân tích văn bản bằng bộ chuẩn hóa Unicode `NFC` và bộ phân rã âm tiết miền Bắc `g2p_phrase` (`services/speech/pron/g2p_north.py`).
   - Loại bỏ câu chứa chữ số, từ phiên âm nước ngoài gạch nối và danh mục từ nhạy cảm không phù hợp môi trường giáo dục trẻ nhỏ; giữ lại `660` ứng viên sạch phủ cân bằng các nhánh con trong cả 10 nhóm đối lập.
2. **Bước 2 — Tải HTTPS bền vững & Chuẩn hóa `16 kHz` Mono `PCM16`**:
   - Giải mã qua `decode_audio` (`services/speech/audio.py`), hạ mẫu dải thông sạch từ `44,1 / 48 kHz` về **`16.000 Hz` Mono `16-bit signed PCM`** với khung header `RIFF/WAVE` chuẩn `44` bytes (tương thích trực tiếp hàm `validateVoiceSampleWav16kMono` của `/quan-tri/thu-mau`).
   - Áp cổng kiểm định chất lượng âm học nghiêm ngặt: thời lượng `[0,45s .. 11,50s]`, `RMS >= 0,012`, **`clippingRatio == 0,000000`** (không có bất kỳ mẫu nào chạm ngưỡng xén biên `|x| >= 0,99`) và tỷ số tín hiệu trên nhiễu nền ước lượng theo phân vị năng lượng khung `20 ms` (`P90 / P10`) đạt **`SNR >= 18,0 dB`** (`630 / 660` mẫu vượt qua).
3. **Bước 3 — Kiểm định âm vị bằng mô hình `wav2vec2-vi-north-pron-v2` ONNX**:
   - Chấm toàn bộ `630` mẫu bằng `PronunciationScorer` (`wav2vec2_phoneme_tone.int8.onnx` + `tone_classifier.int8.onnx`, hồ sơ `NORTH_STANDARD`), ghi nhận phán quyết toàn câu, điểm âm học log-likelihood và tỷ lệ khớp đúng từng thành phần âm tiết (`initial.ok`, `rime.ok`, `tone.ok`, `syllable.verdict == "CORRECT"`).
4. **Bước 4 — Phân tầng xoay vòng đa nguồn `36 × 10 = 360` mẫu**:
   - Tuyển chọn xoay vòng qua `(nhóm âm vị, nguồn ngữ liệu, nhánh âm vị con)` ưu tiên điểm ONNX và `SNR` cao nhất, đảm bảo mỗi bản thu `wav16kSha256` chỉ xuất hiện duy nhất một lần trên toàn bộ `360` dòng manifest.

---

## 3. Kết quả Thống kê Thực đo trên Gói `360` Mẫu Chuẩn

> *Nhắc lại ranh giới dữ liệu*: Toàn bộ số liệu dưới đây đo trên **NGỮ LIỆU GIỌNG NGƯỜI LỚN CHUẨN PHÒNG THU NGUỒN MỞ (`childConsentFieldDataUsed = false`)**, lưu tại `.local/data/standard_corpora/`.

### 3.1. Bảng 3.1 — Thống kê tổng hợp theo nguồn ngữ liệu mở

| Nguồn ngữ liệu mở | Giấy phép | Số mẫu tuyển chọn | Số nhóm/mã người đọc | Tổng thời lượng (`giây`) | `SNR` trung bình (`dB`) | Tỷ lệ `clippingRatio` cực đại | Số câu khớp nghiêm ngặt toàn câu ONNX (`CORRECT`) | Số câu `UNCLEAR` |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **1. `Wikimedia Commons — Lingua Libre`** | `CC0-1.0` | `46` | `1` (`ll_cc0_penn_zero`) | `34,85` | `46,17` | `0,0000` | `25 / 46` | `0` |
| **2. `LSVSC` (`dialect = "northern dialect"`)** | `CC-BY-4.0` | `109` | `8` tổ hợp giới/tuổi miền Bắc | `310,01` | `33,28` | `0,0000` | `70 / 109` | `0` |
| **3. `Infore1 25 Hours` (Phòng thu Hà Nội)** | `CC-BY-4.0` | `205` | `1` (`infore1_hn_studio_s1`) | `748,36` | `36,68` | `0,0000` | `57 / 205` | `0` |
| **Tổng cộng / Toàn tập** | **`CC0` + `CC-BY-4.0`** | **`360`** | **`10`** | **`1.093,22`** | **`36,86`** *(P10 `28,62` · P50 `36,52` · P90 `44,96`)* | **`0,0000`** | **`152 / 360` (`42,22%`)** | **`0` (`0,00%`)** |

**Phân tích âm học cấp âm tiết trên `3.752` âm tiết của `360` mẫu**:
- **`0 / 360` mẫu rơi vào `UNCLEAR` (`0,00%`)**: `100%` bản thu sau chuẩn hóa `16 kHz` đều được bộ căn chỉnh cưỡng bức Viterbi CTC và mạng thanh điệu giải mã rõ nét; đồng thời **`360 / 360` mẫu** đều vượt qua trọn vẹn bộ kiểm tra hợp đồng `VoiceSampleExportManifestResponse`, `VoiceSampleCreateInput` (`analyzeVietnameseText`) và `validateVoiceSampleWav16kMono` của `/quan-tri/thu-mau`.
- **Độ khớp cấp đơn vị âm vị trên `3.752` âm tiết**:
  - Âm đầu (`initial.ok`): **`93,66%`**
  - Phần vần & âm cuối (`rime.ok`): **`97,92%`**
  - Thanh điệu 6 thanh Bắc Bộ (`tone.ok`): **`96,16%`**
  - Âm tiết đạt `CORRECT` toàn diện (`onnxSyllableCorrectRate`): **`88,78%` (`3.331 / 3.752` âm tiết)**.
- *Giải thích hiện tượng giao hội nghiêm ngặt trên câu dài*: Trong kho `Infore1` (trung bình `13–18` âm tiết/câu đọc liên tục), phán quyết cấp câu `overallVerdict == "CORRECT"` đòi hỏi **đồng thời tất cả 100% âm tiết** trong câu không có hiện tượng đồng hóa giọng nói tự nhiên Hà Nội (`tr → ch`, `s → x`, `r → z` theo Đoàn Thiện Thuật; trong khi bộ chấm bài học của SpeakUp Kids chấm phân biệt chính tả học đường nghiêm ngặt cho cặp tối thiểu). Riêng ở nhóm trọng tâm số 1 **`l/n`**, cả **`36 / 36` mẫu (`412 / 412` âm tiết = `100,00%`)** đều đạt `CORRECT` tuyệt đối!

### 3.2. Bảng 3.2 — Phân bố chi tiết trên toàn bộ 10 nhóm âm vị – thanh điệu – âm cuối Bắc Bộ

| STT | Nhóm đối lập Bắc Bộ | Mã `pairGroup` phòng thu | Số mẫu (`16 kHz` WAV) | Tổng số âm tiết | Phân bổ nguồn (`LL` / `LSVSC` / `Infore1`) | Phân bổ nhánh âm vị con | Thời lượng TB (`s`) | `SNR` TB / Trung vị (`dB`) | `Clipping` cực đại | Tỷ lệ âm tiết ONNX `CORRECT` |
|---:|---|---|---:|---:|---|---|---:|---:|---:|---:|
| **1** | Phụ âm đầu `l / n` | `l/n` | **`36`** | `412` | `1 / 15 / 20` | `l: 24, n: 12` | `3,232` | `34,92 / 36,14` | `0,0000` | **`100,00%` (`412/412`)** |
| **2** | Phụ âm đầu `s / x` | `s/x` | **`36`** | `369` | `5 / 15 / 16` | `s: 18, x: 18` | `2,931` | `34,69 / 35,06` | `0,0000` | **`92,14%` (`340/369`)** |
| **3** | Phụ âm đầu `tr / ch` | `tr/ch` | **`36`** | `388` | `4 / 15 / 17` | `tr: 18, ch: 18` | `2,926` | `33,75 / 33,92` | `0,0000` | **`92,27%` (`358/388`)** |
| **4** | Phụ âm đầu `r / d / gi` | `r/d/gi` | **`36`** | `392` | `4 / 9 / 23` | `r: 16, d: 10, gi: 10` | `3,165` | `36,91 / 38,14` | `0,0000` | **`88,78%` (`348/392`)** |
| **5** | Phụ âm đầu `ng / ngh` | `ng/ngh` | **`36`** | `391` | `5 / 8 / 23` | `ng: 24, ngh: 12` | `3,105` | `37,24 / 36,86` | `0,0000` | **`87,72%` (`343/391`)** |
| **6** | Phụ âm đầu `c / k / q` | `c/k/q` | **`36`** | `350` | `7 / 9 / 20` | `c: 15, k: 9, qu: 12` | `2,979` | `38,54 / 38,12` | `0,0000` | **`88,29%` (`309/350`)** |
| **7** | Thanh điệu `hỏi / ngã` | `hỏi/ngã` | **`36`** | `376` | `4 / 12 / 20` | `hỏi: 19, ngã: 17` | `3,091` | `37,69 / 37,08` | `0,0000` | **`84,31%` (`317/376`)** |
| **8** | Âm cuối `-n / -ng` | `n/ng` | **`36`** | `368` | `5 / 8 / 23` | `-n: 22, -ng: 14` | `3,138` | `37,78 / 36,91` | `0,0000` | **`83,70%` (`308/368`)** |
| **9** | Âm cuối `-t / -c` | `t/c` | **`36`** | `363` | `5 / 9 / 22` | `-t: 21, -c: 15` | `3,011` | `37,98 / 36,37` | `0,0000` | **`83,47%` (`303/363`)** |
| **10** | Âm cuối `-m / -p` | `m/p` | **`36`** | `343` | `6 / 9 / 21` | `-m: 20, -p: 16` | `2,789` | `39,13 / 38,07` | `0,0000` | **`85,42%` (`293/343`)** |
| **Tổng** | **10 nhóm Bắc Bộ** | **10 mã chuẩn** | **`360`** | **`3.752`** | **`46 / 109 / 205`** | **Đủ 23 nhánh con** | **`3,037`** | **`36,86 / 36,52`** | **`0,0000`** | **`88,78%` (`3.331/3.752`)** |

---

## 4. Cấu trúc Tệp Xuất & Lệnh Tái lập 100%

### 4.1. Sản phẩm đầu ra trong `.local/data/standard_corpora/` (ngoại tuyến, không đẩy lên Git)

1. `.local/data/standard_corpora/wav_16k/{lingualibre_cc0,lsvsc_northern,infore1_hanoistudio}/<uuid>.wav`: `360` tệp âm thanh chuẩn `RIFF/WAVE 16.000 Hz`, `1` kênh `Mono`, `16-bit PCM` (`44`-byte header chuẩn).
2. `.local/data/standard_corpora/standard_vi_10groups_manifest.jsonl`: `360` bản ghi JSONL lưu đầy đủ siêu dữ liệu âm vị (`pairGroup`, `phonologicalGroup`, `subFeature`, `ctcTokens`, `tones`), xuất xứ bản quyền (`sourceCorpus`, `license`, `sourceUrl`, `rawSha256`, `wav16kSha256`), chỉ số `qc` (`snrDb`, `rms`, `peakDbFs`, `clippingRatio`), kết quả kiểm định ONNX (`onnxVerification`) và cờ `childConsentFieldDataUsed: false`.
3. `.local/data/standard_corpora/studio_export_manifest_v1.json`: Gói manifest tuân thủ lược đồ nghiêm ngặt `VoiceSampleExportManifestResponse` (`schemaVersion: 1`, chia tách bất giao `60/20/20` theo `speakerId` ẩn danh hợp lệ `^[a-z0-9_-]{3,32}$`) sẵn sàng đối chiếu hoặc nạp thử nghiệm cho phân hệ `/quan-tri/thu-mau`.
4. `.local/data/standard_corpora/summary_stats.json`: Bảng số liệu thống kê tổng hợp tự động của toàn đợt chạy.

### 4.2. Lệnh tái lập và kiểm thử tự động trên Windows PowerShell 5.1

```powershell
# 1. Tải (hoặc dựng lại tất định từ bộ đệm cục bộ), chuẩn hóa 16 kHz và chấm kiểm định ONNX 360 mẫu
.\.venv\Scripts\python.exe -B scripts/data/build_standard_vietnamese_corpus.py --per-group 36

# 2. Chạy bộ kiểm thử đơn vị xác nhận khóa chống chạm test*.jsonl, phân loại 10 nhóm âm và toàn vẹn manifest
.\.venv\Scripts\python.exe -B -m unittest discover -s scripts -p "test_*.py"

# 3. Chạy bộ kiểm thử giải mã đa định dạng âm thanh iOS (fMP4, ADTS AAC, CAF, WAV 48/44,1 kHz) trên services/speech
.\.venv\Scripts\python.exe -B -m unittest discover -s services/speech -p "test_*.py"
```
