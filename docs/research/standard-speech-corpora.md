# Hồ Sơ Học Thuật, Pháp Lý và Kỹ Thuật Các Bộ Dữ Liệu Giọng Đọc Tiếng Việt Chuẩn Nguồn Mở (`M-04` — `v3.2.0`)

- **Mã hạng mục**: `M-04` (Khảo sát, xác minh đường dẫn tải trực tiếp `HTTP 200`, đối chiếu bản quyền và chuẩn hóa quy tắc tuyển chọn ngữ liệu giọng mẫu tiếng Việt phủ 10 nhóm đối lập âm vị Bắc Bộ)
- **Tuyên bố trung thực học thuật bắt buộc (`Luật C2`)**: Toàn bộ 5 bộ dữ liệu chuẩn dưới đây là **NGỮ LIỆU GIỌNG NGƯỜI LỚN CHUẨN PHÒNG THU NGUỒN MỞ (`childConsentFieldDataUsed = false`)**. Ngữ liệu này phục vụ đối chuẩn chất lượng tín hiệu âm thanh `16 kHz`, kiểm định độ ổn định của bộ chấm phát âm cấp âm vị `wav2vec2-vi-north-pron-v2` trên giọng đọc người thật chuẩn xác và cung cấp gói mẫu tham chiếu cho phân hệ `/quan-tri/thu-mau`; **tuyệt đối không gọi hay quy đổi thành dữ liệu giọng nói trẻ em thực địa** (hai cổng `G5-01` và `G5-03` tiếp tục giữ nguyên trạng thái `NOT_VERIFIED`; xem [eval-final.md](../ai/eval-final.md), [related-work.md](./related-work.md), [data-request-letters.md](./data-request-letters.md) và [limitations-matrix.md](../defense/limitations-matrix.md)).
- **Quy tắc biên lưu trữ (`Storage Fence`)**: Toàn bộ tệp âm thanh tải về chỉ lưu ngoại tuyến tại `.local/data/standard_corpora/` (đã khóa cứng trong `.gitignore` và kiểm tra tự động qua `scripts/prepush-check.mjs`), không bao giờ đưa tệp nhị phân âm thanh dung lượng lớn của tập ngoài vào lịch sử Git, và **tuyệt đối không đọc, chấm hay ghi đè** lên hai tập kiểm thử đóng băng `.local/data/manifests/test.jsonl` và `test_eval.jsonl`.

---

## 1. Tổng Quan và Đính Chính Xuất Xứ Lưu Trữ Quốc Tế

Qua kiểm chứng trực tiếp bằng truy vấn HTTP `HEAD`/`GET` và giải mã khung header `RIFF/WAVE` thực tế trong môi trường Python của dự án, nghiên cứu ghi nhận hai điểm kỹ thuật quan trọng làm cơ sở cho kịch bản tải tái lập `100%`:

1. **Đính chính định danh lưu trữ của bộ ngữ liệu `VIVOS`**: Trong một số tài liệu thứ cấp, `VIVOS` đôi khi bị nhầm với mã `SLR47` trên OpenSLR (thực tế `SLR47` trên OpenSLR lưu trữ bộ dữ liệu tiếng Trung *Primewords Chinese Corpus Set 1*). Kho lưu trữ học thuật chính thức của **`VIVOS`** (Luong & Vu, 2016 — Trường Đại học Khoa học Tự nhiên, ĐHQG-HCM) được xuất bản trên **Zenodo (`records/7068130`)** và bản sao đối xứng công khai trên **Hugging Face (`AILAB-VNUHCM/vivos`)**, cả hai đều phản hồi `HTTP 200` trực tiếp với kích thước gói nén `1.474.408.300` bytes (`1,47 GB`, lưu ý đường dẫn cũ `record/1927878` đã ngừng hoạt động `HTTP 404`).
2. **Tương thích hoàn toàn với thư viện chuẩn Python không cần cài thêm gói phụ thuộc**: Do môi trường `.venv` khóa cứng không cài đặt `pyarrow` hay `datasets`, việc tải trực tiếp các tệp `.parquet` nguyên khối sẽ không giải mã được nếu không thêm thư viện ngoài. Khảo sát đã xác minh hai giao thức tải chuẩn mực chỉ dùng thư viện có sẵn (`urllib.request`, `tarfile`, `gzip`, `wave`, `json`, kết hợp `av` và `numpy`):
   - **Giao thức A (Gói nén `.tar.gz` + bảng văn bản `.tsv`/`.txt.gz`)**: Áp dụng cho `Google FLEURS (vi_vn)` và `VIVOS`.
   - **Giao thức B (Truy vấn REST JSON có bộ lọc phương ngữ + tải trực tiếp từng tệp `.wav` gốc)**: Áp dụng cho `Wikimedia Commons — Lingua Libre Tiếng Việt`, `LSVSC (northern dialect)` và `Infore1 25 Hours`, cho phép tuyển chọn chính xác hàng trăm mẫu giọng miền Bắc phủ đủ 10 nhóm âm chỉ với vài chục megabyte băng thông.

---

## 2. Ma Trận 5 Bộ Dữ Liệu Giọng Đọc Tiếng Việt Chuẩn Đã Xác Minh `HTTP 200` (`0` Tường Đăng Nhập)

Bảng 2.1 tổng hợp thông số kỹ thuật, giấy phép bản quyền, đặc trưng phương ngữ và đường dẫn tải trực tiếp đã kiểm chứng hoạt động `HTTP 200` không yêu cầu khóa đăng nhập:

| STT | Bộ ngữ liệu & Công trình gốc | Giấy phép bản quyền | Quy mô & Định dạng âm thanh thực đo | Đặc trưng phương ngữ & Giá trị cho SpeakUp Kids | Đường dẫn HTTPS tải trực tiếp đã xác minh (`HTTP 200`) |
|---|---|---|---|---|---|
| **1** | **Wikimedia Commons — Lingua Libre Tiếng Việt** (`Category:Lingua_Libre_pronunciation-vie`) | **`CC0-1.0`** *(Public Domain Dedication)* | **`3.160` tệp `.wav`** từ đơn & cụm 2–3 âm tiết; `44,1 / 48 kHz` Mono `16-bit PCM` lossless (hạ mẫu FIR về `16 kHz`) | Người bản ngữ đọc từ vựng cô lập sát nhất với bài luyện Bậc 1–3 và `/quan-tri/thu-mau`; dự án mới tích hợp `159` tệp, còn ~`3.000` tệp phủ rộng 10 nhóm âm. | `https://commons.wikimedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:Lingua_Libre_pronunciation-vie&cmlimit=500&format=json` (kèm `prop=imageinfo&iiprop=url\|sha1\|size\|extmetadata` trả tệp tại `upload.wikimedia.org/wikipedia/commons/...`) |
| **2** | **LSVSC — Large-Scale Vietnamese Speech Corpus** (Tran, Kim, La & Pham, *Electronics* 2024, DOI: `10.3390/electronics13050977`) | **`CC-BY-4.0`** | ~`100` giờ câu đọc; riêng nhánh lọc miền Bắc trên `split=test` có **`4.989` tệp `.wav` chuẩn `16.000 Hz` Mono `16-bit PCM`** | Có nhãn siêu dữ liệu tường minh **`dialect = "northern dialect"`**, `gender`, `age` và `transcription` chuẩn Unicode `NFC` giữ đủ 6 thanh điệu Bắc Bộ. | REST lọc giọng Bắc (`HTTP 200`): `https://datasets-server.huggingface.co/filter?dataset=doof-ferb/LSVSC&config=default&split=test&where=%22dialect%22%3D%27northern%20dialect%27&offset=0&length=100` (trường `row.audio[0].src` trả trực tiếp tệp WAV `16 kHz`) |
| **3** | **Infore1 25 Hours** (`doof-ferb/infore1_25hours` — Kho giọng đọc phòng thu Hà Nội) | **`CC-BY-4.0`** | ~`25` giờ câu đọc sách/bách khoa; tệp gốc **RIFF/WAVE `44.100 Hz` Mono `16-bit PCM`** (hạ mẫu sạch về `16.000 Hz`) | Giọng phát thanh viên miền Bắc (Hà Nội) thu âm phòng kín chuyên nghiệp, tỷ số tín hiệu trên nhiễu (`SNR`) rất cao, rõ 6 thanh điệu và phụ âm cuối. | REST phân trang JSON + WAV (`HTTP 200`): `https://datasets-server.huggingface.co/rows?dataset=doof-ferb/infore1_25hours&config=default&split=train&offset=0&length=100` |
| **4** | **Google FLEURS — Tiếng Việt (`vi_vn`)** (Conneau và cộng sự, *IEEE SLT 2022*, DOI: `10.1109/SLT54892.2023.10023141`) | **`CC-BY-4.0`** | ~`12` giờ câu đọc đa người nói (`train` / `dev` `361` câu / `test`); **`16.000 Hz` WAV** tách biệt người đọc giữa các tập | Bộ đối chuẩn đa ngôn ngữ quốc tế có kiểm soát bất giao người đọc nghiêm ngặt, đóng gói sẵn `.tar.gz` + `.tsv` gọn nhẹ giải nén trực tiếp bằng `tarfile`. | Tập `dev` (`214,5 MB`): `https://huggingface.co/datasets/google/fleurs/resolve/main/data/vi_vn/audio/dev.tar.gz` + `https://huggingface.co/datasets/google/fleurs/resolve/main/data/vi_vn/dev.tsv` (`247 KB`); Tập `test` (`544,1 MB`): `.../test.tar.gz` + `.../test.tsv` |
| **5** | **VIVOS Vietnamese Speech Corpus** (Luong & Vu, *WLSI/OIAF4HLT 2016* — Trường ĐH KHTN, ĐHQG-HCM) | **`CC BY-NC-SA 4.0`** *(Phi thương mại & Chia sẻ tương tự)* | `15` giờ `40` phút (`12.420` câu: `11.660` train / `760` test; `65` người đọc; `4.617` âm tiết); **`16.000 Hz` Mono `16-bit PCM` WAV** | Kho chuẩn học thuật kinh điển của cộng đồng xử lý tiếng nói tiếng Việt, thu âm sạch trong phòng yên tĩnh; dùng làm mốc đối chiếu học thuật nội bộ. | Zenodo chính thức (`1,47 GB`): `https://zenodo.org/records/7068130/files/vivos.tar.gz`; Bản đối xứng: `https://huggingface.co/datasets/AILAB-VNUHCM/vivos/resolve/main/data/vivos.tar.gz` (+ `prompts-test.txt.gz` `19,7 KB`, `prompts-train.txt.gz` `344,9 KB`) |

---

## 3. Phân Loại Ranh Giới Pháp Lý và Lý Do Loại Trừ Các Nguồn Không Tương Thích

Tuân thủ nguyên tắc tách bạch bản quyền dữ liệu âm thanh tại [dataset-license.md](./dataset-license.md) và [vietnamese-speech-corpora-and-training.md](./vietnamese-speech-corpora-and-training.md), các nguồn ngữ liệu được chia thành ba nhóm quản trị rõ rệt:

### 3.1. Nhóm giấy phép mở cho phép tái sử dụng rộng rãi (`CC0-1.0` và `CC-BY-4.0`)
- Gồm **`Lingua Libre Tiếng Việt` (`CC0-1.0`)**, **`LSVSC` (`CC-BY-4.0`)**, **`Infore1 25 Hours` (`CC-BY-4.0`)** và **`Google FLEURS vi_vn` (`CC-BY-4.0`)**.
- **Phạm vi được phép**: Được phép tải tự động bằng kịch bản không cần xác thực cá nhân, chuẩn hóa về `16 kHz` Mono `16-bit PCM` WAV, trích chọn mẫu đối chuẩn 10 nhóm âm vị Bắc Bộ trong `.local/data/standard_corpora/` và nạp làm mẫu tham chiếu kiểm thử cho phòng thu mẫu `/quan-tri/thu-mau` (khi lưu đầy đủ trường ghi công tác giả `speakerAttribution` và `license` trong tệp manifest xuất xứ).

### 3.2. Nhóm giấy phép học thuật phi thương mại (`CC BY-NC-SA 4.0` — `VIVOS`)
- **Phạm vi được phép**: Được phép lưu trữ cục bộ ngoại tuyến trong `.local/` để chạy thực nghiệm đánh giá kỹ thuật và báo cáo đối sánh học thuật trong cuốn thuyết minh Đồ án Tốt nghiệp.
- **Giới hạn bắt buộc**: Do điều khoản **`NC` (Phi thương mại)** và **`SA` (Chia sẻ tương tự)**, tuyệt đối **không** đưa các tệp âm thanh `VIVOS` vào thư mục phân phối ứng dụng `apps/web/public/audio/` và không trộn vào gói học liệu thương mại hóa.

### 3.3. Danh sách các bộ dữ liệu đã rà soát nhưng chủ động loại trừ khỏi kịch bản tải tự động
1. **`linhtran92/viet_bud500` (`VIET_BUD500`)** và **`NhutP/VietSpeech`**: Trạng thái truy cập trên Hugging Face là `gated` (yêu cầu đăng nhập tài khoản cá nhân và ký xác nhận điều khoản thủ công, vi phạm tiêu chí kịch bản tải tái lập tự động không vướng tường đăng nhập; đồng thời `viet_bud500` mang giấy phép `CC BY-NC-SA 4.0`).
2. **`vlsp-2020-vinai/vivos`**: Trả mã lỗi `HTTP 401 Unauthorized` (kho riêng tư/đã khóa), được thay thế hoàn toàn bằng kho gốc công khai trên Zenodo `records/7068130` và `AILAB-VNUHCM/vivos`.
3. **`nguyendv02/ViMD_Dataset` (`ViMD` — 63 tỉnh thành)**: Dù mở tải `HTTP 200`, bộ dữ liệu gắn thẻ giấy phép **`CC BY-NC-ND 4.0`** — điều khoản **`ND` (*NoDerivatives*)** không cho phép cắt tách, biến đổi tần số lấy mẫu hay tạo tập phái sinh.
4. **Các bộ ngữ liệu cuộc thi `VLSP` (`VLSP 2018–2023 ASR` và `VLSP 2023 VMD`)**: Thuộc thỏa thuận cấp phép riêng (`VLSP EULA`), chỉ tiếp cận sau khi được Ban Tổ chức phê duyệt đơn học thuật chính thức tại [data-request-letters.md](./data-request-letters.md).

---

## 4. Quy Tắc Bất Giao Người Đọc & Ánh Xạ Vào 10 Nhóm Đối Lập Âm Vị Bắc Bộ

### 4.1. Hàng rào chống rò rỉ dữ liệu kiểm thử (`Zero Leakage Fence — Luật C2`)

Khi xây dựng gói mẫu chuẩn `.local/data/standard_corpora/standard_vi_10groups_manifest.jsonl` bằng kịch bản `scripts/data/build_standard_vietnamese_corpus.py`, hệ thống thực thi bốn chốt chặn bất biến:

1. **Cấm tuyệt đối chạm tập kiểm thử đóng băng**: Kịch bản khóa cứng danh sách đường dẫn cấm, từ chối mở hoặc đọc `.local/data/manifests/test.jsonl` và `test_eval.jsonl` dưới mọi hình thức; giữ nguyên bất biến các chỉ số đã công bố của mô hình `wav2vec2-vi-north-pron-v2` (`PER = 9,95%`, `Tone Acc = 91,25%`, `F1 = 89,86%`, `falsePraiseRate = 1,59%`).
2. **Loại trừ mã băm `SHA-256` và danh sách trắng người đọc**:
   - Với `VIVOS` (nếu đối chiếu cục bộ): chỉ được phép lấy mẫu từ danh sách trắng **`55` mã người đọc thuộc `train ∪ val`** đã xác minh từ tập huấn luyện/xác thực, loại bỏ hoàn toàn mọi mã người đọc ngoài danh sách trắng.
   - Với `Lingua Libre Tiếng Việt`: kiểm tra loại trừ mã băm `SHA-256` / `upstreamSha1` của các bản thu đang dùng trong tập kiểm định đóng băng [vietnamese-benchmark-v2-manifest.json](../evidence/vietnamese-benchmark-v2-manifest.json) cũng như loại trừ hai mã người đọc kiểm định độc lập `lingualibre:Q140810` và `lingualibre:Q803568` khi lập tập tham chiếu mới.
3. **Chuẩn hóa kỹ thuật âm thanh đồng nhất**: Mọi mẫu tuyển chọn được chuyển đổi xác định về đúng chuẩn phòng thu của hệ thống ([recording-protocol.md](../data/recording-protocol.md)): **`RIFF/WAVE` không nén, `16.000 Hz`, `1` kênh (`Mono`), `16-bit signed PCM`**, biên thời lượng hợp lệ, `clippingRatio == 0,00`, vượt qua cổng phát hiện tiếng nói `Silero VAD` và đo tỷ số tín hiệu trên nhiễu nền (`SNR`).
4. **Gắn nhãn xuất xứ trung thực**: Mọi bản ghi trong manifest đều đóng dấu tường minh `isChildSpeech = false`, `childConsentFieldDataUsed = false`, `speakerAgeGroup = "ADULT_OPEN_CORPUS"`, `sourceCorpus`, `sourceUrl`, `license` và `wavSha256`.

### 4.2. Bảng ánh xạ tuyển chọn mẫu chuẩn phủ đủ 10 nhóm đối lập âm vị Bắc Bộ

Sử dụng bộ phân tích âm tiết tất định `g2p_north.py` (đồng bộ với `analyzeVietnameseSyllable` và [word-pairs-v1.json](../data/word-pairs-v1.json)), gói mẫu giọng đọc chuẩn (`>= 300` mẫu `16 kHz` WAV) được phân tầng phủ đều cả **10 nhóm âm vị trọng tâm** của SpeakUp Kids:

| STT | Mã nhóm | Cặp / Nhóm đối lập âm vị Bắc Bộ | Nguồn ưu tiên trích chọn (`CC0-1.0` & `CC-BY-4.0`) | Điều kiện lọc âm vị trên văn bản chuẩn Unicode `NFC` | Ví dụ từ đơn / cụm từ chuẩn trong ngữ liệu mở |
|---|---|---|---|---|---|
| **1** | `l_n` | Phụ âm đầu bên `/l/` vs mũi `/n/` (`l / n`) | `Lingua Libre` (từ đơn) + `LSVSC Northern` / `Infore1` (cụm ngắn) | Chứa âm tiết mở đầu bằng `l-` hoặc `n-` đã kiểm tra rõ nét mũi/bên trên `wav2vec2-vi-north-pron-v2` | *lá, lúa, nón, nước, năm, làng, nắng* |
| **2** | `tr_ch` | Phụ âm đầu tắc-xát `/ʈʂ/` vs `/tɕ/` (`tr / ch`) | `Lingua Libre` + `Infore1` + `LSVSC Northern` | Chứa âm tiết mở đầu bằng `tr-` hoặc `ch-`, bảo toàn năng lượng dải tần cao `4,0–7,6 kHz` | *tre, trăng, trời, chim, chân, chanh* |
| **3** | `s_x` | Phụ âm đầu xát `/ʂ/` vs `/s/` (`s / x`) | `Lingua Libre` + `Infore1` + `LSVSC Northern` | Chứa âm tiết mở đầu bằng `s-` hoặc `x-`, không suy hao phổ xát tần số cao | *sao, sông, sách, xe, xanh, xuân* |
| **4** | `r_d_gi` | Phụ âm đầu `/r/` vs `/z/` (`r / d / gi`) | `Lingua Libre` + `LSVSC Northern` + `Infore1` | Chứa âm tiết mở đầu bằng `r-`, `d-` hoặc `gi-` theo chuẩn phát âm phổ thông/Bắc Bộ | *rừng, rau, rùa, dòng, dừa, gió, gia đình* |
| **5** | `ng_ngh` | Phụ âm mũi gốc lưỡi `/ŋ/` (`ng / ngh`) | `Lingua Libre` + `LSVSC Northern` + `Infore1` | Chứa âm tiết mở đầu bằng `ng-` (trước `a, ă, â, o, ô, ơ, u, ư`) và `ngh-` (trước `i, e, ê`) | *ngựa, ngôi, ngày, nghe, nghệ, nghỉ* |
| **6** | `c_k_q` | Phụ âm tắc gốc lưỡi `/k/` & tròn môi `/kw/` (`c / k / q`) | `Lingua Libre` + `LSVSC Northern` + `Infore1` | Phủ đủ ba bối cảnh chính tả `c-`, `k-` và tổ hợp có âm đệm tròn môi `qu-` | *cá, cầu, kéo, kính, quả, quê, quýt* |
| **7** | `hoi_nga` | Thanh điệu võng thấp vs nghẽn thanh hầu (`hỏi / ngã`) | `Infore1` (phòng thu Hà Nội) + `LSVSC Northern` + `Lingua Libre` | Bắt buộc nguồn **giọng miền Bắc chuẩn** để giữ trọn đối lập đường nét $F_0$ và nghẽn thanh hầu giữa thanh `hỏi` và thanh `ngã` | *vở – vỡ, cải – cãi, nghỉ – nghĩ, mở – mã* |
| **8** | `coda_n_ng` | Âm cuối mũi đầu lưỡi vs gốc lưỡi (`-n / -ng`) | `Lingua Libre` + `Infore1` + `LSVSC Northern` | Chứa vần khép kết thúc bằng `-n` đối chiếu với `-ng` (kể cả biến thể môi hóa sau `o, ô, u`) | *bàn – bàng, bạn – bảng, chân – vàng* |
| **9** | `coda_t_c` | Âm cuối tắc vô thanh đầu lưỡi vs gốc lưỡi (`-t / -c`) | `Lingua Libre` + `Infore1` + `LSVSC Northern` | Chứa vần khép tắc vô thanh `-t` và `-c` đi cùng thanh `sắc` hoặc thanh `nặng` | *mắt – bác, hạt – ngọc, hát – học, cát – các* |
| **10** | `coda_m_p` | Âm cuối hai môi mũi vs tắc vô thanh (`-m / -p`) | `Lingua Libre` + `Infore1` + `LSVSC Northern` | Chứa vần khép hai môi `-m` (6 thanh) và `-p` (thanh `sắc`/`nặng`), khép môi rõ cuối âm tiết | *cam – cặp, cơm – hộp, thảm – lớp, năm – nắp* |

---

## 5. Tài Liệu Tham Khảo Nguồn Ngữ Liệu

1. Conneau, A., Ma, M., Khanuja, S., Zhang, Y., Axelrod, V., Dalmia, S., Riesa, J., Rivera, C., & Bapna, A. (2023). FLEURS: Few-shot Learning Evaluation of Universal Representations of Speech. *2022 IEEE Spoken Language Technology Workshop (SLT)*, pp. 798–805, DOI: `10.1109/SLT54892.2023.10023141`.
2. Lingua Libre Community & Wikimedia Commons. *Category:Lingua_Libre_pronunciation-vie — Open CC0-1.0 Vietnamese Pronunciation Recordings*.
3. Luong, H.-T., & Vu, H.-Q. (2016). A non-expert Kaldi recipe for Vietnamese speech recognition system. *Proc. Third International Workshop on Worldwide Language Service Infrastructure and Second Workshop on Open Infrastructures and Analysis Frameworks for Human Language Technologies (WLSI/OIAF4HLT 2016)*, pp. 51–55 (Bộ dữ liệu *VIVOS*, Zenodo Record `7068130`).
4. Tran, L. T. T., Kim, H.-G., La, H. M., & Pham, S. V. (2024). Automatic Speech Recognition of Vietnamese for a New Large-Scale Corpus. *Electronics*, 13(5), 977, DOI: `10.3390/electronics13050977` (Bộ dữ liệu *LSVSC*).
