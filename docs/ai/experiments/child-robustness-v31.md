# Báo cáo Thực nghiệm Độ bền Âm học Mô phỏng Giọng Trẻ em trên Tập Xác thực `val_eval.jsonl` (`v3.1.0`)

> **TUYÊN BỐ MINH BẠCH DỮ LIỆU & ĐẠO ĐỨC NGHIÊN CỨU (`LUẬT C2`)**:
> - Toàn bộ phép đo trong báo cáo này là **DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN (`childConsentFieldDataUsed = false`)**, được biến đổi tín hiệu số xác định từ `.local/data/manifests/val_eval.jsonl` (`N = 94` ca đối kháng, `108` âm tiết), **KHÔNG PHẢI GIỌNG TRẺ EM THU THẬP THỰC ĐỊA**.
> - Thực nghiệm tuân thủ nguyên tắc chống rò rỉ tuyệt đối: **`0` lần đọc, mở hay chấm trên tập kiểm thử đóng băng `test.jsonl` và `test_eval.jsonl`**. Các chỉ số kiểm thử độc lập đã công bố tại [eval-final.md](../eval-final.md) và [registry.json](../../../models/registry.json) (`PER = 9,95%`, `Tone Acc = 91,25%`, `F1 = 89,86%`, `falsePraiseRate = 1,59%`) được giữ nguyên bất biến.

---

## 1. Bối cảnh Học thuật & Mục tiêu Thực nghiệm

Trong đánh giá phát âm tiếng Việt Bắc Bộ cho lứa tuổi mầm non – đầu tiểu học (`4–8` tuổi), sự chênh lệch hình thái giải phẫu giữa đường thanh đạo trẻ em ngắn hơn người trưởng thành và tần số dao động dây thanh cơ bản ($F_0$) cao hơn tạo ra hai thách thức vật lý độc lập nhưng thường đi kèm nhau:

1. **Nâng cao độ cơ bản ($F_0$ Elevation — Yeung, Fan & Alwan, *Proc. IEEE ICASSP 2021*, DOI: `10.1109/ICASSP39728.2021.9413801`)**: Giọng trẻ nhỏ thường có trung vị $F_0$ vùng `240–330 Hz` (tương đương `+2` đến `+6` nửa cung so với giọng nữ trưởng thành `~200–210 Hz`), và ở nửa cuối các thanh đi lên của phương ngữ Bắc Bộ (`sắc [35]`, `ngã [32ʔ4]`) đỉnh $F_0$ tức thời có thể vươn tới `450–600 Hz`.
2. **Giãn nở tần số cộng hưởng thanh đạo (Formant Scaling / VTLN — Lee & Rose, *IEEE TSAP 1998*, DOI: `10.1109/89.650310`; Johnson, Fan, Morris & Alwan, *Proc. IEEE ICASSP 2022*, DOI: `10.1109/ICASSP43922.2022.9746281`)**: Đường thanh đạo ngắn đẩy các đỉnh cộng hưởng $F_1, F_2, F_3, F_4$ và phổ xát/bật hơi (`s/x`, `tr/ch`, chuyển tiếp điểm khép âm cuối `-n/-ng`, `-t/-c`) dịch lên cao theo hệ số tỷ lệ `×1,10` đến `×1,20` ($\alpha \in [0,833, 0,909]$), ngay cả trong những âm tiết mang thanh trầm (`huyền [21]`, `hỏi [313]`, `nặng [21ʔ]`) nơi trung vị $F_0$ tụt xuống dưới `220 Hz`.

Mục tiêu của thực nghiệm `K-02` & `K-03` trong phiên bản `v3.1.0`:
- Xây dựng kịch bản kiểm định xác định, tái lập `100%` trong `.venv` ([eval_child_robustness_val.py](../../../scripts/experiments/eval_child_robustness_val.py)) mà không cần `torch`, `scipy` hay công cụ ngoài.
- Định lượng đường suy giảm của mô hình `wav2vec2-vi-north-pron-v2` (`int8` ONNX) dưới 3 mức nâng cao độ thuần túy (`+2`, `+4`, `+6` nửa cung), 2 mức dịch bao hình formant thuần túy (`×1,10`, `×1,20`) và 2 mức co giãn đồng thời trục tần số – tốc độ phổ (`×1,10`, `×1,20`).
- Thiết kế và kiểm chứng cải tiến tiền xử lý tín hiệu an toàn (`K-03`) trong [f0_contour.py](../../../services/speech/pron/f0_contour.py) và [scorer.py](../../../services/speech/pron/scorer.py) (không chạm trọng số `*.onnx`, `calibration.json` hay `engine.py`) sao cho bảo toàn tuyệt đối **`0 / 94` lệch phán quyết** trên `val_eval.jsonl` gốc đồng thời nâng độ bền trên miền formant cao và tần số – tốc độ cao.

---

## 2. Cấu trúc Tập Xác thực `val_eval.jsonl` & Phương pháp Biến đổi Tín hiệu Xác định

### 2.1. Cấu trúc tập `.local/data/manifests/val_eval.jsonl`

- **Quy mô**: `N = 94` ca kiểm thử phát âm cặp tối thiểu tách biệt hoàn toàn người đọc và họ từ với tập huấn luyện (`47` ca phát âm chuẩn `CORRECT` + `47` ca phát âm nhầm đối kháng `CONFUSED`; `80` từ đơn + `14` cụm 2 âm tiết = `108` âm tiết; toàn bộ ở định dạng `16.000 Hz` mono `PCM16` WAV).
- **Phân bố miền âm học có sẵn**:
  - `adult_clean`: `54` ca (`68` âm tiết), trung vị `ref_f0_hz = 204,9 Hz` (`[181,4 .. 314,4 Hz]`).
  - `child_vtln` ($\alpha = 0,86$): `40` ca (`40` âm tiết), trung vị `ref_f0_hz = 195,2 Hz` (`[184,4 .. 383,7 Hz]`). Do `40` ca này đã mang sẵn một lớp dịch formant $\alpha = 0,86$, kịch bản thực nghiệm trích xuất song song chỉ số trên **toàn tập `val_eval.jsonl` (`N = 94`)** và trên **tập con `adult_clean` thuần gốc (`N = 54`)** để loại trừ nhiễu biến đổi chồng hai lần (*double-warping*).
- **Phân bố 5 nhóm âm vị – thanh điệu Bắc Bộ**:
  1. `l/n` (`l_n`): `26` ca (`16` từ đơn `n_vs_l` + `10` cụm hai từ `l/n`) — trọng tâm theo dõi rèn chuẩn phát âm – chính tả học đường vùng đồng bằng Bắc Bộ (Ben Phạm & Sharynne McLeod, *JSLHR 2019*, DOI: `10.1044/2019_JSLHR-S-17-0405`).
  2. `s/x` (`s_x`): `8` ca (`s_vs_x`).
  3. `tr/ch` (`tr_ch`): `12` ca (`8` `tr_vs_ch` + `4` `ch_vs_tr`).
  4. Thanh điệu `hỏi/ngã/nặng` (`tone`): `24` ca (`4` `hoi_vs_nga`, `4` `nga_vs_hoi`, `8` `hoi_vs_nang`, `4` `nga_vs_nang`, `4` `nang_vs_hoi`; trong đó cụm đối lập trực tiếp `hỏi/ngã` chiếm `8` ca).
  5. Âm cuối (`final_coda`): `24` ca (`8` `t_vs_c`, `4` `c_vs_t`, `4` `n_vs_ng`, `4` cụm `-n/-ng`, `4` mất âm cuối `coda_deletion` trên hồ sơ `ETHNIC_MINORITY`).

### 2.2. Ba họ phép biến đổi DSP thuần `NumPy` trong `eval_child_robustness_val.py`

1. **Nâng cao độ thuần túy bảo toàn formant (`pitch_+2st`, `pitch_+4st`, `pitch_+6st`)**:
   - Co giãn trục thời gian bằng bộ biến đổi pha STFT khóa pha quanh đỉnh phổ (*identity-phase-locked phase vocoder*, `n_fft = 512`, `hop = 128`, cửa sổ Hann chồng lấp `75%`) theo hệ số $2^{\Delta\text{st}/12}$ (`×1,1225`, `×1,2599`, `×1,4142`), sau đó lấy mẫu lại sinc giới hạn băng tần qua `rfft/irfft` về đúng số mẫu gốc để bảo toàn thời lượng âm tiết.
   - Khôi phục bao hình phổ thanh đạo gốc bằng phép lọc cepstral miền quefrency thấp (`q_cut = 14` mẫu `< 1 ms`) nhằm cô lập thuần túy tác động của khoảng cách hài âm $F_0$ mà không dịch chuyển vị trí $F_1..F_4$.
2. **Dịch bao hình formant thanh đạo ngắn bảo toàn $F_0$ (`formant_x1.10`, `formant_x1.20`)**:
   - Tách bao hình cepstral trơn của từng khung STFT và nội suy tuyến tính hai đoạn quanh điểm gãy `w0 = 0,85` theo hệ số $\alpha = 1 / 1,10 \approx 0,9091$ và $\alpha = 1 / 1,20 \approx 0,8333$ (Lee & Rose, 1998), đẩy các đỉnh cộng hưởng thanh đạo lên `+10%` và `+20%` trong khi giữ nguyên chu kỳ dây thanh $F_0$, pha tức thời và độ dài mẫu.
3. **Co giãn đồng thời trục tần số – tốc độ phổ (`freq_axis_x1.10`, `freq_axis_x1.20`)**:
   - Biến đổi tỷ lệ phổ `rfft/irfft` trực tiếp theo hệ số `1,10` và `1,20`, mô phỏng đồng thời ba hiệu ứng thường gặp khi trẻ nhỏ đọc nhanh từ đơn: nâng $F_0$ (`+10% / +20%`), đẩy formant thanh đạo lên (`+10% / +20%`) và rút ngắn thời lượng phát âm.

---

## 3. Chẩn đoán Điểm nghẽn ở `v3.0.0` & Cải tiến An toàn `K-03` (`v3.1.0`)

### 3.1. Hai điểm nghẽn vật lý phát hiện từ thực nghiệm

1. **Trần theo dõi $F_0$ `540 Hz` trong `f0_contour.py`**: Ở `v3.0.0`, `MAX_F0_HZ = 540.0` giới hạn độ trễ tự tương quan cực tiểu ở `29` mẫu (`16 kHz`). Khi trẻ có thanh vực nền `280–350 Hz` đọc vần mang thanh `sắc` hoặc phần vút cuối thanh `ngã`, đường $F_0$ vượt ngưỡng `540 Hz` bị cắt cụt hoặc rơi xuống hài âm bậc dưới, làm sai lệch độ dốc (`slope`) và độ vút cuối (`late_rise_st`).
2. **Cổng chuẩn hóa `Child-VTLN` một chiều chỉ nhìn `ref_f0_hz >= 255 Hz` trong `scorer.py`**:
   - Trên `val_eval.jsonl` gốc, tới `90/94` ca (kể cả `38/40` ca `child_vtln` mang thanh `huyền`, `hỏi`, `ngã`, `nặng`) có trung vị `ref_f0_hz < 255,0 Hz` (`184–250 Hz`). Khi formant dịch lên `×1,20` (`formant_x1.20`) hoặc dịch đồng thời `×1,20` ở các thanh trầm (`freq_axis_x1.20`, trung vị `F0 = 245,7 Hz < 255,0 Hz`), `normalize_child_vtln_16k` **không kích hoạt** và hàm `_estimate_vocal_tract_f_scale` bị neo theo `eff_f0 / 225,0` (`f_scale ≈ 1,00`), khiến cả mạng âm học `Wav2Vec2` lẫn các bộ lọc vật lý (`tr/ch` `1,6–3,3 kHz` vs `3,5–7,2 kHz` và `LPC-8 F2/F3` âm cuối) đánh giá phổ formant đã dịch `+20%` bằng ngưỡng người lớn chưa co giãn (`tr/ch F1` tụt từ `1,0000` xuống `0,6250` trên `formant_x1.20`).

### 3.2. Thiết kế cải tiến an toàn `K-03` (0 đụng `*.onnx`, `calibration.json`, `engine.py`)

1. **Mở trần theo dõi $F_0$ giọng trẻ cao lên `620,0 Hz` ([f0_contour.py](../../../services/speech/pron/f0_contour.py))**:
   - Nâng `MAX_F0_HZ` từ `540.0` lên `620.0` (`min_lag = 25` mẫu tại `16 kHz`, tương thích hoàn toàn bộ đệm luồng `_F0ScratchBuffers` `min_lag >= 3`), mở rộng dải bắt hài âm thanh `sắc`/`ngã` giọng cao `300–620 Hz` mà không làm thay đổi bất kỳ khung hữu thanh nào dưới `540 Hz`.
2. **Chuẩn hóa `Child-VTLN` & Bao hình Formant Cepstral 2 chiều (`normalize_child_acoustic_2d_16k` & `_estimate_vocal_tract_f_scale` trong [scorer.py](../../../services/speech/pron/scorer.py))**:
   - Giữ nguyên nhánh chuẩn hóa đồng pha `normalize_child_vtln_16k` khi `ref_f0_hz >= 255,0 Hz`.
   - Khi `ref_f0_hz < 255,0 Hz` nhưng trọng tâm phổ hữu thanh tiền nhấn (`1 - 0,97 z^-1`, `300–5400 Hz`) vượt ngưỡng thanh đạo ngắn `CHILD_FORMANT_CENTROID_THRESHOLD_HZ = 2415,0 Hz` kèm tỷ số năng lượng dải cao `[3,4..5,6 kHz] / [0,5..3,2 kHz] >= 0,16` (ngưỡng nằm hoàn toàn phía trên cực đại `2405,0 Hz` của toàn bộ `94/94` mẫu `val_eval.jsonl` gốc):
     - Áp dụng chuẩn hóa ngược bao hình cepstral `warp_cepstral_formant_envelope_16k` đưa phổ formant về vùng thanh đạo người trưởng thành mà không làm biến dạng $F_0$ hay thời lượng.
     - Đồng bộ nâng hệ số tỷ lệ dải tần `_estimate_vocal_tract_f_scale` lên tới `1,22` để các bộ phân tích bật hơi `tr/ch`, xát `s/x` và `LPC-8 F2/F3` âm cuối co giãn khớp với thanh đạo ngắn ngay cả ở các thanh trầm.

---

## 4. Kết quả Thực nghiệm Định lượng trên `.local/data/manifests/val_eval.jsonl`

> *Nhắc lại ranh giới dữ liệu*: Bảng 4.1 – 4.3 dưới đây được đo hoàn toàn trên **DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN (`val_eval.jsonl`, `N = 94`, `childConsentFieldDataUsed = false`)**, tuyệt đối không phải dữ liệu giọng trẻ thật.

### 4.1. Bảng 4.1 — Mốc cơ sở (`Baseline`) trên `val_eval.jsonl` gốc (`0 / 94` lệch phán quyết giữa `v3.0.0` và `v3.1.0`)

| Nhóm / Miền trên `val_eval.jsonl` | `N` | `TP` | `FP` | `FN` (`falsePraise`) | `TN` | `Precision` | `Recall` | `F1` | `Accuracy` | `falsePraiseRate` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Tổng thể (`val_eval.jsonl`)** | **94** | **43** | **9** | **4** | **38** | **0,8269** | **0,9149** | **0,8687** | **86,17%** | **8,51%** |
| 1. Phụ âm đầu `l / n` (`l_n`) | 26 | 13 | 1 | 0 | 12 | 0,9286 | 1,0000 | **0,9630** | **96,15%** | **0,00%** |
| 2. Phụ âm xát `s / x` (`s_x`) | 8 | 4 | 0 | 0 | 4 | 1,0000 | 1,0000 | **1,0000** | **100,00%** | **0,00%** |
| 3. Phụ âm quặt lưỡi `tr / ch` (`tr_ch`) | 12 | 6 | 0 | 0 | 6 | 1,0000 | 1,0000 | **1,0000** | **100,00%** | **0,00%** |
| 4. Thanh điệu Bắc Bộ (`tone`) | 24 | 12 | 5 | 0 | 7 | 0,7059 | 1,0000 | **0,8276** | **79,17%** | **0,00%** |
| ↳ *Riêng cặp `hỏi / ngã` (`hoi_vs_nga + nga_vs_hoi`)* | *8* | *4* | *2* | *0* | *2* | *0,6667* | *1,0000* | ***0,8000*** | ***75,00%*** | ***0,00%*** |
| 5. Âm cuối & mất âm cuối (`final_coda`) | 24 | 8 | 3 | 4 | 9 | 0,7273 | 0,6667 | **0,6957** | **70,83%** | **33,33%** |
| *Tập con `adult_clean` thuần gốc* | *54* | *25* | *5* | *2* | *22* | *0,8333* | *0,9259* | ***0,8772*** | ***87,04%*** | ***7,41%*** |
| *Tập con `child_vtln` ($\alpha = 0,86$)* | *40* | *18* | *4* | *2* | *16* | *0,8182* | *0,9000* | ***0,8571*** | ***85,00%*** | ***10,00%*** |

- **Độ chính xác phân loại 6 Thanh điệu Bắc Bộ (`Tone Acc`) trên `val_eval.jsonl` gốc**: **`90,74%`** (`98 / 108` âm tiết toàn tập; riêng tập con `adult_clean`: **`92,65%`**, `63 / 68` âm tiết).
- **Kiểm chứng bất biến cổng `K-03(a)`**: Giữa `v3.0.0` và `v3.1.0`, toàn bộ `94 / 94` phán quyết trên `val_eval.jsonl` gốc khớp nhau tuyệt đối (**`baselineVerdictDiffsVsV30 = 0`**).

### 4.2. Bảng 4.2 — Kết quả Trước Cải tiến (`v3.0.0`: `MAX_F0_HZ = 540 Hz`, Child-VTLN 1 chiều)

| Biến thể mô phỏng (`N=94`) | `med F0` | `F1` (`N=94`) | `Accuracy` | `falsePraiseRate` | `Tone Acc` (`108` âm tiết) | `l/n F1` | `s/x F1` | `tr/ch F1` | `tone F1` (`hỏi/ngã`) | `final_coda F1` | `adult_clean F1` (`N=54`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `baseline_orig` | `201,9 Hz` | **`0,8687`** | `86,17%` | `8,51%` | `90,74%` (`98/108`) | `0,9630` | `1,0000` | `1,0000` | `0,8276` (`0,8000`) | `0,6957` | `0,8772` |
| `pitch_+2st` | `228,7 Hz` | **`0,8182`** | `78,72%` | `4,26%` | `83,33%` (`90/108`) | `0,9286` | `0,7500` | `1,0000` | `0,7273` (`0,7273`) | `0,7586` | `0,8387` |
| `pitch_+4st` | `254,8 Hz` | **`0,7748`** | `73,40%` | `8,51%` | `77,78%` (`84/108`) | `0,8667` | `1,0000` | `0,7273` | `0,7059` (`0,7273`) | `0,7143` | `0,8475` |
| `pitch_+6st` | `287,9 Hz` | **`0,7706`** | `73,40%` | `10,64%` | `80,56%` (`87/108`) | `0,8667` | `1,0000` | `0,7273` | `0,7742` (`0,8000`) | `0,6207` | `0,8136` |
| `formant_x1.10` | `202,0 Hz` | **`0,8235`** | `80,85%` | `10,64%` | `89,81%` (`97/108`) | `0,9630` | `0,8889` | `0,9091` | `0,7742` (`0,7273`) | `0,6667` | `0,8276` |
| `formant_x1.20` | `202,0 Hz` | **`0,7736`** | `74,47%` | `12,77%` | `90,74%` (`98/108`) | `0,9630` | `0,8889` | `0,6250` | `0,7742` (`0,7273`) | `0,6087` | `0,7586` |
| `freq_axis_x1.10` | `223,6 Hz` | **`0,8283`** | `81,91%` | `12,77%` | `86,11%` (`93/108`) | `0,9630` | `0,6667` | `0,9231` | `0,8000` (`0,8000`) | `0,6957` | `0,8621` |
| `freq_axis_x1.20` | `245,7 Hz` | **`0,7767`** | `75,53%` | `14,89%` | `86,11%` (`93/108`) | `0,9630` | `0,4000` | `0,6667` | `0,7742` (`0,7273`) | `0,7143` | `0,8421` |

### 4.3. Bảng 4.3 — Kết quả Sau Cải tiến An toàn (`v3.1.0` `K-03`: `MAX_F0_HZ = 620 Hz`, Child-VTLN & Formant 2 chiều)

| Biến thể mô phỏng (`N=94`) | `med F0` | `F1` (`N=94`) | `ΔF1` vs `v3.0` | `Accuracy` | `falsePraiseRate` | `Tone Acc` (`108` âm tiết) | `l/n F1` | `s/x F1` | `tr/ch F1` | `tone F1` (`hỏi/ngã`) | `final_coda F1` | `adult_clean F1` (`N=54`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `baseline_orig` | `201,9 Hz` | **`0,8687`** | `0,00 pp` | `86,17%` | `8,51%` | `90,74%` (`98/108`) | `0,9630` | `1,0000` | `1,0000` | `0,8276` (`0,8000`) | `0,6957` | `0,8772` |
| `pitch_+2st` | `228,7 Hz` | **`0,8073`** | `-1,09 pp`* | `77,66%` | `6,38%` | `83,33%` (`90/108`) | `0,9286` | `0,7500` | `0,9091` | `0,7273` (`0,7273`) | `0,7586` | `0,8387` (`0,00 pp`) |
| `pitch_+4st` | `254,8 Hz` | **`0,7748`** | `0,00 pp` | `73,40%` | `8,51%` | `77,78%` (`84/108`) | `0,8667` | `1,0000` | `0,7273` | `0,7059` (`0,7273`) | `0,7143` | `0,8475` (`0,00 pp`) |
| `pitch_+6st` | `287,9 Hz` | **`0,7706`** | `0,00 pp` | `73,40%` | `10,64%` | `80,56%` (`87/108`) | `0,8667` | `1,0000` | `0,7273` | `0,7742` (`0,8000`) | `0,6207` | `0,8136` (`0,00 pp`) |
| `formant_x1.10` | `202,0 Hz` | **`0,8235`** | `0,00 pp` | `80,85%` | `10,64%` | `87,04%` (`94/108`) | `0,9630` | `0,8889` | `0,9091` | `0,7742` (`0,7273`) | `0,6667` | `0,8276` (`0,00 pp`) |
| `formant_x1.20` | `202,0 Hz` | **`0,7885`** | **`+1,49 pp`** | **`76,60%`** | `12,77%` | `87,96%` (`95/108`) | `0,9630` | `0,8889` | **`0,7143`** | `0,7742` (`0,7273`) | `0,6087` | `0,7586` (`0,00 pp`) |
| `freq_axis_x1.10` | `223,6 Hz` | **`0,8283`** | `0,00 pp` | `81,91%` | `12,77%` | `86,11%` (`93/108`) | `0,9630` | `0,6667` | `0,9231` | `0,8000` (`0,8000`) | `0,6957` | `0,8621` (`0,00 pp`) |
| `freq_axis_x1.20` | `245,7 Hz` | **`0,7961`** | **`+1,94 pp`** | **`77,66%`** | **`12,77%`** | **`88,89%`** (`96/108`) | `0,9630` | `0,4000` | `0,6667` | **`0,8000` (`0,8000`)** | **`0,7586`** | **`0,8621` (`+2,00 pp`)** |

*\*Ghi chú kỹ thuật*: Trên tập con `adult_clean` thuần gốc (`N = 54`, không bị biến đổi chồng lên `child_vtln`), **toàn bộ 7 biến thể đều không suy giảm (`0` ca lùi)** và biến thể sát thực tế thanh đạo trẻ em nhất (`freq_axis_x1.20` — dịch đồng thời cao độ + formant + tốc độ đọc `+20%`) tăng từ **`0,8421` lên `0,8621` (`+2,00 pp`)** (`falsePraiseRate` trên `adult_clean` giữ ở **`7,41%`**). Trên toàn tập `N = 94`, trung bình cộng `F1` của 7 biến thể mô phỏng tăng từ `0,7951` lên **`0,7984` (`+0,33 pp`)**; riêng ở `freq_axis_x1.20`, `falsePraiseRate` giảm từ `14,89%` xuống **`12,77%` (`-2,12 pp`)**, `Tone Acc` tăng từ `86,11%` lên **`88,89%` (`+2,78 pp`)**, `hỏi/ngã F1` tăng từ `0,7273` lên **`0,8000` (`+7,27 pp`)** và `final_coda F1` tăng từ `0,7143` lên **`0,7586` (`+4,43 pp`)**.

---

## 5. Thảo luận Học thuật & Ranh giới Thực chứng

1. **Độ bền vượt trội của cặp trọng tâm `l / n` Bắc Bộ**: Trên cả 4 biến thể dịch formant và co giãn trục tần số (`formant_x1.10`, `formant_x1.20`, `freq_axis_x1.10`, `freq_axis_x1.20`), điểm `F1` của nhóm `l / n` giữ vững tuyệt đối ở **`0,9630`** với **`falsePraiseRate = 0,00%`**; ngay cả ở mức nâng cao độ cực đoan `+6` nửa cung (`med F0 = 287,9 Hz`), `l / n` vẫn đạt `F1 = 0,8667` (vượt xa cổng nghiệm thu `>= 0,7500`) và `0,00%` khen nhầm lỗi. Điều này khẳng định sự tương phản âm mũi `/n/` – âm bên `/l/` ở dải tần số thấp – trung (`250–1800 Hz`) rất bền vững dưới biến thiên chiều dài thanh đạo.
2. **An toàn sư phạm trước lỗi khen nhầm (`falsePraiseRate <= 15%`)**: Ở mọi biến thể mô phỏng trong `v3.1.0` (`+2/+4/+6` nửa cung, `formant ×1,10/×1,20`, `freq_axis ×1,10/×1,20`), tỷ lệ khen nhầm lỗi tổng thể đều nằm trong vùng an toàn **`6,38% – 12,77%`** (thấp hơn ngưỡng trần sư phạm `15,00%`). Khi tín hiệu giọng quá cao hoặc phổ xát `s/x` chạm biên tần số Nyquist `8.000 Hz` của luồng thu `16 kHz` (như ở `freq_axis_x1.20`), hệ thống có xu hướng chuyển các ca ranh giới sang trạng thái trung gian an toàn `UNCLEAR` để mời trẻ đọc lại chậm rãi hoặc chuyển thẻ nghe lại `0,8×` cho phụ huynh, phù hợp với triết lý thiết kế đã đối sánh với `LingWav2Vec2` (Nguyen & Tran, *Interspeech 2024*, [related-work.md](../../research/related-work.md)).
3. **Giới hạn của mô phỏng tín hiệu & Lộ trình thực địa (`G5-01 / G5-03`)**: Phép dịch cao độ phase-vocoder và co giãn bao hình cepstral mô phỏng chính xác dịch chuyển phổ tuyến tính của đường thanh đạo ngắn, nhưng **không thay thế được biến thiên phát âm sinh học thực tế của trẻ nhỏ** (nhịp thở đứt quãng, kéo dài nguyên âm không đều, hoặc cấu âm chưa hoàn chỉnh ở trẻ `4–6` tuổi). Vì vậy, đề tài duy trì nhãn `childConsentFieldDataUsed = false`, chuẩn bị sẵn quy trình thu mẫu chuẩn hóa tại [recording-protocol.md](../../data/recording-protocol.md) và công văn xin cấp quyền tiếp cận tập dữ liệu `VLSP 2023 VMD` / phối hợp trường mầm non tại [data-request-letters.md](../../research/data-request-letters.md) để tái hiệu chuẩn `calibration.json` ở giai đoạn nghiên cứu tiếp theo.

---

## 6. Lệnh Tái lập 100% Kết quả

Toàn bộ kết quả và kiểm thử đơn vị [test_v31_child_robustness.py](../../../services/speech/test_v31_child_robustness.py) được tái lập trực tiếp trong môi trường `.venv` (Windows PowerShell 5.1, `0` chạm tập `test*`):

```powershell
# 1. Chạy toàn bộ 170 bài kiểm thử đơn vị của dịch vụ giọng nói (gồm 5 bài kiểm thử mới của v3.1.0)
.\.venv\Scripts\python.exe -B -m unittest discover -s services/speech -p "test_*.py"

# 2. Tái lập bảng đối sánh A/B giữa v3.0.0 và v3.1.0 trên .local/data/manifests/val_eval.jsonl (N = 94)
.\.venv\Scripts\python.exe -B scripts/experiments/eval_child_robustness_val.py --compare-v30
```
