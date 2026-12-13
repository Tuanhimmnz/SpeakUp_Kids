# Quy trình Thu âm, Đồng thuận Đạo đức & Gán nhãn Ngữ liệu Phát âm Tiếng Việt Bắc Bộ (`v1.0`)

Tài liệu này quy định tiêu chuẩn kỹ thuật, đạo đức dữ liệu, quy ước đặt tên tệp, bảng nhãn lỗi âm vị và quy tắc phân chia tập dữ liệu bất giao người đọc (**Speaker-Disjoint `60% / 20% / 20%`**) phục vụ huấn luyện và kiểm định bộ chấm phát âm mức âm vị Bắc Bộ (`wav2vec2-vi-north-pron-v2`) gắn với danh mục 100 cặp tối thiểu tại [word-pairs-v1.json](word-pairs-v1.json).

---

## 1. Thiết lập Kỹ thuật Thu âm Chuẩn (`16 kHz Mono PCM WAV`)

1. **Định dạng âm thanh bắt buộc**:
   - Container & Codec: **`RIFF/WAVE` không nén (`Uncompressed PCM 16-bit signed little-endian`)**. Tuyệt đối không thu qua codec nén mất dữ liệu băng hẹp (`Opus 32 kbps`, `AMR`, `MP3 64 kbps`) để bảo toàn năng lượng dải tần cao `4.0–7.6 kHz` của các âm xát (`s/x`), âm tắc-xát (`tr/ch`) và trường chuyển tiếp formant âm cuối (`-n/-ng`, `-t/-c`, `-p`).
   - Tần số lấy mẫu (`Sample Rate`): **`16.000 Hz`** (`16 kHz`).
   - Số kênh (`Channels`): **`1` kênh (`Mono`)**.
2. **Môi trường & thiết bị thu**:
   - Không gian phòng kín yên tĩnh, tắt quạt gió thổi trực tiếp vào micro, tỷ số tín hiệu trên nhiễu nền **`SNR >= 25 dB`** (`RMS` khoảng lặng đầu/cuối `< -45 dBFS`).
   - Khoảng cách từ miệng người đọc tới micro: **`15–20 cm`**, đặt lệch góc **`30°`** so với trục luồng hơi thở để tránh xung hơi bật (`plosive pop`) ở các âm `ph`, `th`, `b`, `p`.
   - Mức biên độ đỉnh (`Peak Level`): nằm trong khoảng **`-12 dBFS` đến `-3 dBFS`**, tỷ lệ cắt đỉnh **`clippingRatio == 0.00`**.
   - Mỗi tệp thu một từ đơn hoặc cụm 2 âm tiết trong danh mục [word-pairs-v1.json](word-pairs-v1.json), chừa khoảng lặng tự nhiên **`150–250 ms`** trước và sau lời nói (tổng thời lượng tệp **`0.6s – 2.5s`**).

---

## 2. Biểu mẫu Đồng thuận Người đọc / Phụ huynh (`Speaker & Parental Consent`)

Mọi buổi thu giọng người thật (đặc biệt khi thu giọng trẻ em 4–8 tuổi hoặc học sinh dân tộc thiểu số học tiếng Việt như ngôn ngữ thứ hai) **bắt buộc** hoàn tất phiếu đồng thuận bằng văn bản trước khi bấm thu (tuân thủ Luật Trẻ em 2016 và Nghị định 13/2023/NĐ-CP về Bảo vệ dữ liệu cá nhân):

### Mẫu Phiếu Đồng thuận Thu âm Nghiên cứu Học thuật (Rút gọn)

```text
PHIẾU ĐỒNG THUẬN THAM GIA THU ÂM NGỮ LIỆU NGHIÊN CỨU PHÁT ÂM TIẾNG VIỆT

1. Mã định danh ẩn danh của người đọc (do nhóm nghiên cứu cấp, KHÔNG ghi họ tên vào tệp âm thanh):
   Mã người đọc: [ spk___ ]   Nhóm tuổi: [ ] Người lớn (>=18)   [ ] Trẻ em (4-8 tuổi)
   Phương ngữ / Hồ sơ: [ ] Bắc Bộ chuẩn (NORTH_STANDARD)   [ ] Dân tộc thiểu số / L2 (ETHNIC_MINORITY)

2. Mục đích sử dụng duy nhất:
   Bản thu âm 16 kHz WAV chỉ được lưu trữ cục bộ ngoại tuyến để huấn luyện và đánh giá mô hình
   chấm phát âm tiếng Việt ở mức âm vị (phụ âm đầu, vần/âm cuối, thanh điệu); tuyệt đối KHÔNG
   đưa lên kho mã nguồn công khai (Git), KHÔNG dùng để nhân bản giọng nói (voice cloning) và
   KHÔNG chia sẻ cho bên thứ ba thương mại.

3. Quyền của người tham gia & phụ huynh:
   - Trẻ có quyền dừng nghỉ bất cứ lúc nào nếu mệt hoặc không muốn tiếp tục (Child Assent).
   - Phụ huynh / người đọc có quyền yêu cầu xóa vĩnh viễn toàn bộ tệp âm thanh gắn với mã [ spk___ ]
     bất kỳ lúc nào mà không cần nêu lý do.

4. Xác nhận đồng thuận:
   [ ] Tôi đã đọc, hiểu rõ và đồng ý cho phép thu âm & xử lý ngữ liệu ẩn danh theo đúng mục đích trên.

   Ngày ____/____/2026     Chữ ký Người đọc / Phụ huynh giám hộ: ________________________
                           Chữ ký Nghiên cứu viên phụ trách:     ________________________
```

> **Quy tắc biên lưu trữ (`Storage Fence`)**: Toàn bộ tệp `.wav` thu được chỉ lưu trong thư mục cục bộ `.local/data/recordings/` (đã khóa cứng trong `.gitignore` và kiểm tra tự động bởi `scripts/prepush-check.mjs`). Tuyệt đối không đưa tệp âm thanh giọng trẻ em vào nhánh Git.

---

## 3. Quy ước Đặt tên Tệp Chuẩn (`nguoidoc_tu_kieu.wav`)

Mỗi tệp âm thanh bắt buộc đặt tên theo khuôn dạng 3 thành phần phân tách bằng dấu gạch dưới `_`, viết chữ thường ASCII không dấu:

```text
<nguoidoc>_<tu>_<kieu>.wav
```

Trong đó:
1. **`<nguoidoc>`**: Mã ẩn danh cố định của người đọc, gồm tiền tố nhóm + số thứ tự 3 chữ số:
   - `adult001` .. `adult099`: Người lớn phát âm chuẩn Bắc Bộ.
   - `child001` .. `child099`: Trẻ em 4–8 tuổi vùng Bắc Bộ (khi có đồng thuận phụ huynh).
   - `l2eth001` .. `l2eth099`: Người học vùng dân tộc thiểu số miền núi phía Bắc (`ETHNIC_MINORITY`).
2. **`<tu>`**: Từ/cụm mục tiêu viết liền bằng chữ cái không dấu + mã số cặp trong `word-pairs-v1.json` (ví dụ `wp001-non`, `wp031-soi`, `wp051-ban`, `wp068-cat`, `wp076-ma`).
3. **`<kieu>`**: Kiểu phát âm thực tế trong bản thu:
   - `dung`: Phát âm đúng chuẩn mục tiêu (`label = CORRECT`).
   - `ngong-l`, `ngong-n`, `ngong-x`, `ngong-s`, `ngong-ch`, `ngong-tr`: Phát âm thay thế phụ âm đầu sang vế đối.
   - `cuoi-ng`, `cuoi-n`, `cuoi-c`, `cuoi-t`, `cuoi-p`, `cuoi-m`: Phát âm nhầm âm cuối.
   - `mat-cuoi`: Lược bỏ hoàn toàn phụ âm cuối (`-p/-t/-c/-m/-n/-ng -> ∅`).
   - `thanh-hoi`, `thanh-nga`, `thanh-nang`, `thanh-sac`, `thanh-huyen`, `thanh-ngang`: Đọc lệch sang thanh điệu tương ứng.

**Ví dụ hợp lệ**:
- `adult001_wp001-non_dung.wav` (Người đọc `adult001` đọc chuẩn từ mục tiêu `"nón"`)
- `adult001_wp001-non_ngong-l.wav` (Người đọc `adult001` đọc `"lón"` cho mục tiêu `"nón"`)
- `l2eth004_wp068-cat_mat-cuoi.wav` (Người đọc `l2eth004` đọc `"cá"` mất âm cuối `-t` cho mục tiêu `"cát"`)
- `adult012_wp076-ma-hoi_thanh-nang.wav` (Người đọc `adult012` đọc `"mạ"` cho mục tiêu `"mả"`)

---

## 4. Hệ thống Nhãn Lỗi Chuẩn hóa (`Error Tags`)

Mỗi bản thu trong tệp manifest JSONL (`.local/data/manifests/*.jsonl`) được gán nhãn cấu trúc ở cả mức âm tiết và từng thành phần `(initial, rime, tone)`:

| Mã nhãn (`error_tag`) | Nhóm đối lập (`group`) | Thành phần sai (`focusUnit`) | Mô tả hiện tượng ngữ âm | Phán quyết chuẩn (`verdict`) |
|---|---|---|---|---|
| `CORRECT` | Tất cả | Không có | Phụ âm đầu, vần/âm cuối và thanh điệu đều đạt chuẩn Bắc Bộ | `CORRECT` |
| `ERR_INI_N_TO_L` | `l_n` | `initial` | Ngọng âm mũi đầu lưỡi `/n/` thành âm bên `/l/` (`nón -> lón`) | `CONFUSED` |
| `ERR_INI_L_TO_N` | `l_n` | `initial` | Ngọng âm bên `/l/` thành âm mũi `/n/` (`lá -> ná`, `lúa -> núa`) | `CONFUSED` |
| `ERR_INI_S_TO_X` | `s_x` | `initial` | Mất uốn lưỡi âm xát `/ʂ/` (`s`) thành `/s/` (`x`: `sôi -> xôi`) | `CONFUSED` |
| `ERR_INI_X_TO_S` | `s_x` | `initial` | Uốn lưỡi quá mức `/s/` (`x`) thành `/ʂ/` (`s`: `xa -> sa`) | `CONFUSED` |
| `ERR_INI_TR_TO_CH` | `tr_ch` | `initial` | Đồng hóa âm quặt lưỡi `/ʈʂ/` (`tr`) thành âm mặt lưỡi `/tɕ/` (`ch`: `tre -> che`) | `CONFUSED` |
| `ERR_INI_CH_TO_TR` | `tr_ch` | `initial` | Phát âm quá quặt lưỡi `/tɕ/` (`ch`) thành `/ʈʂ/` (`tr`: `chanh -> tranh`) | `CONFUSED` |
| `ERR_CODA_N_NG` | `final_coda` | `rime` | Nhầm lẫn âm mũi cuối đầu lưỡi `-n` và gốc lưỡi `-ng` (`bàn ↔ bàng`) | `CONFUSED` |
| `ERR_CODA_T_C` | `final_coda` | `rime` | Nhầm lẫn âm tắc vô thanh cuối `-t` và `-c` (`mát ↔ mác`, `hạt ↔ hạc`) | `CONFUSED` |
| `ERR_CODA_DEL` | `final_coda` | `rime` | Rơi/nuốt phụ âm cuối `-p/-t/-c/-m/-n/-ng` (`cát -> cá`, `đẹp -> đẹ`, `bắp -> bắ`) | `CONFUSED` |
| `ERR_TONE_4_5_6` | `tone` | `tone` | Nhầm lẫn cụm thanh gãy/trầm `hỏi (4) ↔ ngã (5) ↔ nặng (6)` (`mả/mã/mạ`) | `CONFUSED` |
| `ERR_TONE_3_2` | `tone` | `tone` | Nhầm lẫn hướng đường nét F0 `sắc (3) ↔ huyền (2)` (`má ↔ mà`) | `CONFUSED` |
| `ERR_TONE_FLAT_1` | `tone` | `tone` | Phẳng hóa thanh điệu về thanh `ngang (1)` (phổ biến ở người học `ETHNIC_MINORITY`) | `CONFUSED` |
| `UNCLEAR_NOISE` | Nhiễu / Khác | Toàn âm tiết | Nhiễu nền cao, nói quá nhỏ, cắt âm hoặc phát âm lửng ở biên | `UNCLEAR` |

---

## 5. Quy tắc Phân chia Tập dữ liệu Bất giao Người đọc (`Speaker-Disjoint 60% / 20% / 20%`)

Để ngăn chặn triệt để hiện tượng rò rỉ đặc trưng giọng người nói (*speaker identity leakage*) hoặc rò rỉ tệp âm thanh (*audio hash leakage*) làm phồng giả tạo độ chính xác trên tập kiểm thử:

1. **Đơn vị phân chia là `speaker_id` (và `pair_group` đối với kho âm thanh đối chiếu)**:
   - **`60%` người đọc -> Tập Huấn luyện (`train`)**: Chỉ dùng để cập nhật trọng số mạng `Wav2Vec2 CTC + Northern Tone Head` kèm tăng cường dữ liệu (`speed 0.9–1.1x`, `Child-VTLN pitch/formant warp`, `room noise SNR 20–35 dB`).
   - **`20%` người đọc -> Tập Hiệu chuẩn (`val`)**: Hoàn toàn tách biệt người đọc với `train` và `test`. Dùng để theo dõi `PER` dừng sớm (*early stopping*) và tìm ngưỡng hiệu chuẩn `(gop_threshold, margin_threshold)` sao cho tỷ lệ khen nhầm lỗi **`falsePraiseRate <= 15%`** đồng thời tối đa hóa điểm `F1` phát hiện lỗi.
   - **`20%` người đọc -> Tập Kiểm thử Độc lập (`test`)**: Đóng băng hoàn toàn trong suốt quá trình huấn luyện và chọn ngưỡng. **Không một tệp `.wav` hay một `speaker_id` nào của tập `test` được phép xuất hiện trong `train` hoặc `val`** (kiểm tra tự động bằng giao mã băm `SHA-256` và giao tập `speaker_id == ∅` trong `services/speech/data/prepare_corpus.py`).
2. **Cân bằng phân tầng (`Stratified Speaker Assignment`)**:
   - Khi băm tất định danh sách người đọc sang ba tập `60% / 20% / 20%`, đảm bảo cả hai tập `val` và `test` đều chứa đầy đủ 5 nhóm cặp tối thiểu (`l_n`, `s_x`, `tr_ch`, `final_coda`, `tone`), cả mẫu phát âm đúng (`CORRECT`) lẫn mẫu phát âm nhầm/mất âm cuối (`CONFUSED`), trên cả hai miền âm học người lớn sạch (`adult_clean`) và dịch chuyển thanh quản trẻ em (`child_vtln`).
