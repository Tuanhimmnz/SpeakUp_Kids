# CHƯƠNG 5: KIỂM THỬ, THỰC NGHIỆM VÀ ĐÁNH GIÁ KẾT QUẢ

Chương này trình bày phương pháp kiểm thử đa tầng, cách phân tách bốn cấp độ bằng chứng thực nghiệm và toàn bộ kết quả đánh giá định lượng của hệ thống **SpeakUp Kids**. Nội dung trọng tâm bao gồm kết quả thực thi 10 cổng kiểm định tự động và kiểm thử trình duyệt đầu-cuối trên 13 tuyến trang, kết quả huấn luyện và đối sánh trực tiếp bộ chấm phát âm cấp âm vị miền Bắc `wav2vec2-vi-north-pron-v2` (`int8` ONNX) với đường cơ sở `PhoWhisper` trên các tập dữ liệu giữ lại đóng băng mù, thực nghiệm mở rộng trên miền biến đổi thanh đạo trẻ em, đo lường độ trễ suy luận – khả năng chịu tải thời gian thực và thảo luận trung thực về ranh giới khoa học của đề tài.

---

## 5.1. Phương Pháp Kiểm Thử Đa Tầng và Phân Tách Bốn Loại Bằng Chứng

### 5.1.1. Kiến trúc kiểm thử tự động sáu tầng và kết quả 10 cổng kiểm định

Để đảm bảo mọi thành phần từ quy tắc ngữ âm tiếng Việt, hợp đồng `OpenAPI 3.0.3` (`98` thao tác), cơ chế khóa tương tranh PostgreSQL đến giao diện đa khung nhìn và mô hình xử lý tiếng nói đều vận hành chính xác ([Chiến lược kiểm thử](../quality/test-strategy.md)), đồ án thiết lập kiến trúc kiểm thử tự động 6 tầng tương ứng với 10 cổng kiểm định bắt buộc:

```mermaid
flowchart TD
    L1["Tầng 1: Hợp đồng dữ liệu, ngữ âm NFC & kiểm toán học liệu (2.606/2.606 bài · 98 thao tác OpenAPI)"] --> L2
    L2["Tầng 2: Xác thực OTP/TOTP, phân quyền RBAC 7 vai trò & chống rò rỉ nhật ký"] --> L3
    L3["Tầng 3: Tương tranh PostgreSQL (27 mô hình), khóa FOR UPDATE + dataEpoch & lưu trữ 30 ngày"] --> L4
    L4["Tầng 4: Giao diện Web 13 tuyến, ứng dụng Mobile (TS 5.9 & 6.0) & chuẩn trợ năng WCAG AA"] --> L5
    L5["Tầng 5: Kiểm toán 6 văn bản pháp luật Việt Nam & chốt chặn bảo mật trước khi đẩy mã"] --> L6
    L6["Tầng 6: Suy luận thực tế ONNX / PhoWhisper (:8001) & Kiểm thử đầu-cuối Playwright Chromium"]
```

Bảng 5.1 ghi nhận kết quả thực thi thực tế của 10 cổng kiểm định tự động cùng bộ kiểm thử trình duyệt đầu-cuối trên kho mã nguồn:

| Cổng | Lệnh kiểm định thực tế | Phạm vi bất biến kỹ thuật được xác minh | Kết quả thực đo |
|---:|---|---|---|
| **1** | `npm run typecheck` | Kiểm tra kiểu tĩnh TypeScript nghiêm ngặt trên toàn bộ `packages/contracts`, `apps/api` (gồm `scripts/`) và `apps/web` | **`EXIT = 0`** (`0` lỗi kiểu) |
| **2** | `npm run typecheck:mobile` & kiểm tra TS `6.0.3` lồng | Đồng bộ kiểu dữ liệu hợp đồng trên ứng dụng di động `apps/mobile` ở cả hai trình biên dịch TypeScript `5.9.3` và `6.0.3`, kèm xuất gói Hermes iOS/Android | **`EXIT = 0`** (`0` lỗi kiểu) |
| **3** | `npm test` | Kiểm thử đơn vị và tích hợp toàn Monorepo: ngữ âm NFC, Leitner 5 hộp, xác thực OTP, RBAC, khóa tương tranh `dataEpoch`, hàng rào 30 ngày, bộ lọc WAV/SVG, phông tĩnh `.woff2` tiếng Việt, kích hoạt micro iOS đồng bộ và các thành phần Web | **`454` đạt / `0` lỗi** (`73` contracts + `185` API + `196` Web) |
| **4** | `npm run test:mobile` | Kiểm thử logic giao diện di động, phân loại lỗi HTTP qua proxy ngược, cổng phụ huynh `<ParentGatePrompt>`, bộ đệm danh mục không định danh và xóa tệp ghi âm tạm | **`147` đạt / `0` lỗi** |
| **5** | `python -m unittest discover -s services/speech` (và `-s scripts`) | Kiểm thử bộ phân tích G2P 48 âm vị, giải mã đa container (`WAV`, `fMP4`, `ADTS AAC`, `CAF`, `WebM`), tiền xử lý khử nhiễu/khử vang, quỹ đạo `F0` (`MAX_F0_HZ = 620 Hz`), chuẩn hóa bao hình formant 2 chiều, suy luận ONNX phi khóa, ngữ liệu chuẩn và trình xuất tài liệu | **`176/176` đạt** ở `services/speech`; **`50/51` đạt** ở `scripts` (`1` ca huấn luyện bỏ qua do không nạp `torch` lúc chạy) |
| **6** | `npm run check:vnlaw` | Kiểm toán tự động 11 chỉ tiêu kỹ thuật đối chiếu 6 văn bản pháp luật Việt Nam (`91/2025/QH15`, `356/2025/NĐ-CP`, `102/2016/QH13`, `24/2018/QH14`, `116/2025/QH15`, `134/2025/QH15`) | **`10 GREEN_PASS`, `1 GRAY_NA`, `0 RED_FIX_NOW`** |
| **7** | `npx tsx scripts/audit-content.ts --strict` | Kiểm tra cấu trúc nhị phân `16 kHz PCM WAV`, năng lượng `RMS`, mã băm `SHA-256`, tranh SVG không chữ và quy tắc âm tiết miền Bắc trên toàn bộ học liệu đã duyệt | **`2.606 / 2.606` hợp lệ** (`invalidCount = 0`, `2.605` bài xác thực âm thanh trực tiếp) |
| **8** | `npm run validate:docs` | Xác nhận toàn vẹn mã băm đề cương nguồn, đủ `15` yêu cầu, `46` hạng mục backlog, `5` biểu đồ tuần tự thiết kế, `98` thao tác `OpenAPI 3.0.3` và mọi liên kết tài liệu cục bộ | **`EXIT = 0`** (`98` thao tác OpenAPI, `> 960` liên kết nội bộ hợp lệ 100%) |
| **9** | `npx tsx scripts/defense-preflight.ts --offline` | Kiểm tra tổng hợp tài nguyên âm thanh `CC0`, tranh SVG/PNG, 14 mô hình ghim `SHA-256`, trọng số ONNX `wav2vec2-vi-north-pron-v2`, tệp hiệu chuẩn `calibration.json` và hồ sơ bảo vệ | **`14/14` đạt** ở chế độ tĩnh ngoại tuyến (`19/19` khi bật cụm dịch vụ trực tuyến) |
| **10** | `node scripts/prepush-check.mjs --all` | Quét toàn bộ hơn `2.075` tệp trong kho mã để chặn tuyệt đối khóa bí mật `.env`, tệp âm thanh cá nhân (`.wav`, `.webm`, `.m4a`) và tệp nhị phân quá giới hạn lọt lên Git | **`EXIT = 0`** (`0` phát hiện vi phạm) |
| **E2E** | `npm run test:e2e` (`e2e/run-e2e.ts`) | Kiểm thử trình duyệt Chromium và **Playwright WebKit Retina iPhone (`390×844 @ 3x`)** trên đủ **13/13 tuyến trang** cùng `Flow 1..7` (khóa `0` `fetch` trước `getUserMedia` cho mọi vai trò, kiểm phông tĩnh `.woff2` tiếng Việt, nút Micro gọn màn đầu tiên và `0px` tràn ngang zoom `200%`) | **`0` lỗi console/page, `0` lỗi `404/500`, `0px` tràn ngang**, `7/7` luồng kiểm thử đầu-cuối hoạt động trọn vẹn |

### 5.1.2. Phân tách nghiêm ngặt bốn cấp độ bằng chứng thực nghiệm (`E-1` → `E-4`)

Nhằm tránh sai lầm phương pháp luận khi gộp chung kết quả chạy bộ cung cấp giả lập hoặc kết quả trên giọng người lớn rồi suy diễn thành độ chính xác lâm sàng trên trẻ em, đồ án phân định rạch ròi bốn cấp độ bằng chứng ([Ma trận giới hạn](../defense/limitations-matrix.md)):

| Cấp độ | Tên loại bằng chứng | Phạm vi khẳng định khoa học hợp lệ | Trạng thái trong đồ án |
|---|---|---|---|
| **`E-1`** | Kiểm thử tất định với bộ cung cấp giả lập (`Fake-Provider Test`) | Chứng minh tính đúng đắn của máy trạng thái 10 bước, `Idempotency-Key`, hạn mức lỗi kỹ thuật 20 lượt, khóa tương tranh `dataEpoch` và công thức báo cáo 14 ngày độc lập với nhiễu phần cứng. | **Đã kiểm chứng (`VERIFIED`)** |
| **`E-2`** | Thực nghiệm mô hình thật trên ngữ liệu mở và bất giao người đọc (`Real-Model Disjoint Benchmark`) | Chứng minh đường ống giải mã WAV, tiền xử lý, `wav2vec2-vi-north-pron-v2` ONNX `int8` và `PhoWhisper` hoạt động thật; đo chính xác `PER`, `F1`, tỷ lệ khen nhầm và độ trễ `P50/P95` trên tập `test` đóng băng mù. | **Đã kiểm chứng (`VERIFIED`)** |
| **`E-3`** | Kiểm thử tích hợp đầu-cuối trên trình duyệt và gói ứng dụng di động (`Live Browser & Bundle E2E`) | Chứng minh luồng đăng nhập OTP, khôi phục phiên `F5`, thu âm và chấm phát âm thật trên `/hoc`, 5 trò chơi Canvas 2D, góc `/phu-huynh`, duyệt học liệu trên `/workspace/admin` và đóng gói Hermes iOS/Android. | **Đã kiểm chứng trên Web & gói di động** (`PARTIAL` đối với phần cứng điện thoại vật lý) |
| **`E-4`** | Kiểm định thực địa / lâm sàng trên ngữ liệu giọng nói trẻ em (`Child-Speech Field Evaluation` — `G5-01`, `G5-03`) | Đánh giá sai số nhận dạng trên thanh quản trẻ em 4–8 tuổi thực địa có đồng thuận pháp lý và nhãn thẩm định của chuyên gia âm ngữ. | **Chưa kiểm chứng (`NOT_VERIFIED` — chờ phê duyệt Hội đồng Đạo đức IRB)** |

---

## 5.2. Kết Quả Thực Nghiệm Mô Hình Chấm Phát Âm và Nhận Dạng Tiếng Nói

### 5.2.1. Dữ liệu huấn luyện bất giao, quá trình hội tụ và kết quả của `wav2vec2-vi-north-pron-v2`

Mô hình chấm phát âm chính thức **`wav2vec2-vi-north-pron-v2`** ([eval-final.md](../ai/eval-final.md), `models/registry.json`) được tinh chỉnh từ `nguyenvulebinh/wav2vec2-base-vietnamese-250h` trên GPU `NVIDIA GeForce RTX 3060 Laptop` (`fp16` hỗn hợp) qua 8 chu kỳ huấn luyện (3.595 bước tối ưu hóa) với quy tắc phân tập bất giao nghiêm ngặt cả về người đọc lẫn họ cặp từ tối thiểu (`zeroAudioHashLeakageVerified = true`, `zeroHumanSpeakerLeakageVerified = true`, `childConsentFieldDataUsed = false`):

- **Tập huấn luyện (`train`)**: `6.254` mẫu âm thanh (`2.979` câu giọng người thật từ kho mở `VIVOS`, `1.270` từ/cụm giọng người thật `Lingua Libre CC0` và `2.005` mẫu chính âm Bắc Bộ `16 kHz` từ `75` người đọc độc lập), kết hợp tăng cường dữ liệu trực tuyến gồm biến thiên tốc độ `0,90–1,10×`, dịch chuyển thanh đạo `Child-VTLN` $\alpha \in [0,835;\; 0,945]$ và nhiễu phòng `SNR 20–35 dB`.
- **Tập kiểm định và hiệu chuẩn (`val` / `val_eval`)**: `432` câu giọng người thật từ `19` người đọc độc lập cùng `94` ca phát âm đúng/sai cặp tối thiểu (`val_eval.jsonl`), chỉ dùng duy nhất để theo dõi hội tụ và chọn ngưỡng quyết định GOP/LLR trong `calibration.json` (`SHA-256 = 30e483c2...`).
- **Tập kiểm thử đóng băng mù (`test` / `test_eval`)**: `804` câu giọng người thật từ `20` người đọc chưa từng xuất hiện (`15.575` âm vị tham chiếu, `5.152` âm tiết) và `126` ca phát âm cặp tối thiểu đóng băng mù (`test_eval.jsonl` bao phủ cả giọng người lớn sạch `adult_clean` và biến đổi thanh đạo trẻ em `child_vtln`).

Bảng 5.2 ghi lại diễn biến hội tụ qua 8 chu kỳ huấn luyện trên tập kiểm định `val`:

| Chu kỳ (Epoch) | Số bước cập nhật | Hàm mất mát CTC (`train`) | Hàm mất mát Thanh điệu (`train`) | Tỷ lệ lỗi âm vị `val` (`PER`) | Độ chính xác 6 thanh `val` | Thời gian chu kỳ |
|---:|---:|---:|---:|---:|---:|---:|
| `1` | `421` | `5,5545` | `0,9759` | `9,46%` | `84,98%` | `99,6 s` |
| `2` | `841` | `1,3580` | `0,5618` | `7,57%` | `94,04%` | `100,3 s` |
| `3` | `1.261` | `1,1547` | `0,4725` | `7,01%` | `97,03%` | `101,3 s` |
| `4` | `1.682` | `1,0248` | `0,4187` | `6,80%` | `96,81%` | `101,1 s` |
| `5` | `2.102` | `0,9369` | `0,3811` | `6,62%` | `97,26%` | `101,4 s` |
| `6` | `2.599` | `1,2331` | `0,4223` | `6,62%` | `96,55%` | `120,0 s` |
| `7` | `3.097` | `1,1679` | `0,4058` | **`6,42%`** | `96,94%` | `121,9 s` |
| `8` | `3.595` | `1,1533` | `0,4008` | `6,54%` | `96,81%` | `120,1 s` |

Sau khi xuất đồ thị sang định dạng ONNX lượng tử hóa `int8` (`121,35 MiB`) và khóa cố định tệp hiệu chuẩn `calibration.json`, mô hình được đánh giá độc lập một lần trên tập `test` đóng băng mù và đối sánh trực diện với đường cơ sở giải mã tự do **`phowhisper-base-vi-5stage-v4`** (`CTranslate2 int8`) trên cùng `126` mẫu `test_eval.jsonl` (Bảng 5.3):

| Chỉ số đánh giá trên tập `test` đóng băng mù | Đường cơ sở `phowhisper-base-vi-5stage-v4` | Mô hình `wav2vec2-vi-north-pron-v2` (`int8` ONNX) | Mức cải thiện và ý nghĩa |
|---|---|---|---|
| **Tỷ lệ lỗi âm vị (`PER` trên `804` câu `test.jsonl`)** | Chép lời mức từ BPE (`CER = 10,49%–21,86%`) | **`9,95%`** (`1.549 / 15.575` phép chỉnh sửa) | Đo trực tiếp tầng âm học – âm vị không bị che lấp bởi mô hình từ vựng |
| **Độ chính xác 6 thanh điệu miền Bắc (`5.152` âm tiết)** | Phụ thuộc từ vựng giải mã (`Tone F1 = 67,86%` trên `test_eval`) | **`91,25%`** trên `test.jsonl`; **`Tone F1 = 81,63%`** trên `test_eval` | Tăng **`+13,77` điểm phần trăm** `F1` phát hiện lỗi thanh điệu |
| **Tổng thể `F1` phát hiện phát âm sai (`N = 126`)** | `70,81%` (`0,7081`) | **`89,86%`** (`0,8986`) | Tăng **`+19,05` điểm phần trăm**; kiểm định cặp McNemar thắng **`35 : 2`** |
| **Độ chính xác phân loại tổng thể (`Accuracy`, `N = 126`)** | `62,70%` | **`88,89%`** | Tăng **`+26,19` điểm phần trăm** |
| **Phát hiện lỗi cặp phụ âm đầu `l/n`, `tr/ch`, `s/x` (`F1`)** | `l/n`: `87,50%` · `tr/ch`: `66,67%` · `s/x`: `58,82%` | **`l/n`: `100,00%`** · **`tr/ch`: `100,00%`** · **`s/x`: `85,71%`** | Tách biệt hoàn toàn `l/n` (`+12,50 pp`), `tr/ch` (`+33,33 pp`) và nâng mạnh `s/x` (`+26,89 pp`) |
| **Phát hiện lỗi phụ âm cuối khép vần (`finalCodaF1`)** | `68,09%` | **`92,31%`** | Tăng **`+24,22` điểm phần trăm** nhờ tách 10 nhãn âm cuối và đặc trưng chuyển tiếp formant |
| **Phân tách theo miền âm học (`adult_clean` / `child_vtln` `F1`)** | `73,42%` / `68,29%` | **`90,67%`** / **`88,89%`** | Nâng miền biến đổi thanh quản ngắn thêm **`+20,60` điểm phần trăm** |
| **Tỷ lệ khen nhầm phát âm sai (`falsePraiseRate`, trần `<= 15%`)** | `9,52%` | **`1,59%`** (`1 / 63` ca) | Giảm gần **6 lần** tỷ lệ khen nhầm trên cùng tập kiểm thử mù |
| **Độ trễ suy luận trên CPU `int8` (4 luồng)** | `P50 = 406,76 ms` (`P95 = 469,78 ms`) | **`P50 = 29,87 ms`** (`/score`) · **`46,43 ms`** (`/quick`) | Nhanh hơn **`8,8–13,6` lần** trên CPU phổ thông, không cần GPU rời |

Song song với tập sạch, phép thử độ bền tín hiệu của chuỗi tiền xử lý có điều kiện `condition_browser_mic_16k` trên tập kiểm định `val_eval` (`N = 94`) xác nhận `0/94` sai lệch trên mẫu sạch (`0,000000` độ lệch điểm), đồng thời phục hồi điểm `F1` trong các điều kiện nhiễu thực tế: giọng nói nhỏ kèm xung nhấp nút tăng từ `0,7843` lên `0,8687`, nhiễu hài nguồn điện `50/150/250 Hz` tăng từ `0,7429` lên `0,8687`, nhiễu quạt `18 dB` tăng từ `0,7527` lên `0,8317` và môi trường vang phòng học `RT60 = 350 ms` tăng từ `0,7788` lên `0,8491` (`+7,03` điểm phần trăm).

### 5.2.2. Kết quả thực nghiệm nhánh nhận dạng tiếng nói `PhoWhisper` và đối chiếu đa nhóm âm vị

Đối với nhánh chép lời tự do dự phòng (`services/speech/engine.py`), Bảng 5.4 tổng hợp kết quả thực nghiệm đối sánh giữa các mô hình gốc chưa tinh chỉnh và các cấu hình đã tinh chỉnh bảo toàn dấu thời gian kèm nội suy trọng số `WiSE-FT` ([Báo cáo Benchmark ASR](../ai/benchmark-report.md), giữ nguyên 100% dấu thanh NFC và `promptUsed = false`):

| Cấu hình mô hình nhận dạng cục bộ (`CTranslate2 int8`) | Dung lượng tệp | Khớp chính xác tập `dev` sạch | Khớp chính xác Micro `Opus 32 kbps` | Tập giữ lại mù khác người nói & Bộ 378 mục 5 bậc | Bác bỏ nhiễu / Cặp âm tối thiểu | Độ trễ ấm `P50` |
|---|---|---|---|---|---|---|
| `whisper-base` (đa ngữ gốc) | `~74 MB` | `1/20` (`5,00%`) | — | `11/50` (`22,00%`, `CER = 0,5552`) | `8/8` chặn nhiễu | `517,3 ms` |
| `phowhisper-tiny` (VinAI gốc) | `~39 MB` | `15/20` (`75,00%`) | — | `24/50` (`48,00%`, `CER = 0,2883`) | `8/8` chặn nhiễu | `277,8 ms` |
| `phowhisper-tiny-vi-short` (tinh chỉnh từ ngắn) | `~39 MB` | `15/20` (`75,00%`) | — | `27/50` (`54,00%`, `CER = 0,2417`) | `8/8` chặn nhiễu (`0/23` nhận nhầm) | `258,3 ms` |
| `phowhisper-base` (VinAI gốc — tập mở rộng) | `~74 MB` | `42/116` (`36,21%`) | — | `17/77` (`22,08%`, `CER = 1,7290` do lặp đuôi) | `8/8` chặn nhiễu · `7/7` cặp âm | `508,0 ms` |
| `phowhisper-base-vi-short-v2` (1 lượt `Silero VAD`) | `76,4 MB` | `95/116` (`81,90%`) | `93/116` (`80,17%`, `CER = 0,1198`) | `37/77` (`48,05%`, `CER = 0,2326`) | `8/8` chặn nhiễu · `7/7` cặp âm | `469,9 ms` |
| **`phowhisper-base-vi-5stage-v4`** (`WiSE-FT` $\alpha^*=0,35$ — dự phòng `:8001`) | **`76,4 MB`** | **`90/116` (`77,59%`)** | **`90/116` (`77,59%`, `CER = 0,1246`)** | **`40/77` (`51,95%`, `CER = 0,2186`) · `211/378` (`55,82%`, `CER = 0,1056`)** | **`8/8` chặn nhiễu · `7/7` cặp âm** | **`432,1 ms`** |
| **`phowhisper-small-vi-5stage-v3`** (`WiSE-FT` $\alpha^*=0,50$) | **`248,2 MB`** | **`97/116` (`83,62%`)** | **`92/116` (`79,31%`, `CER = 0,0872`)** | **`46/77` (`59,74%`, `CER = 0,1732`) · `248/378` (`65,61%`, `CER = 0,1111`)** | **`8/8` chặn nhiễu · `6/7` cặp âm** | **`~1.250 ms`** |

Bên cạnh bảng trên, ba thực nghiệm kiểm chứng chuyên biệt trên nhánh `PhoWhisper` cũng cung cấp cơ sở định lượng rõ ràng cho các quyết định kiến trúc của đồ án:

1. **Thực nghiệm tách biến cổng `Silero VAD`**: Trên 7 loại tín hiệu phi tiếng nói (im lặng số, nhiễu trắng `-45 dBFS`, tiếng quạt `-30 dBFS`, tiếng gõ phím, sóng sin `440 Hz`, nhạc nền, nhiễu nguồn `50 Hz`) và 10 mẫu giọng nói thật, cổng `Silero VAD` từ chối `7/7` mẫu nhiễu trong `8,4–10,9 ms` và giữ trọn vẹn `10/10` mẫu tiếng nói hợp lệ.
2. **Thực nghiệm đối chiếu cặp tối thiểu `l / n` (`N = 56` ca)**: Giải mã tự do bỏ sót `14/32` ca nói lẫn `l/n` (chỉ bắt được `56,25%`), trong khi cơ chế căn chỉnh đối chiếu hai ứng viên mù kết hợp vùng hoãn `UNSURE` nâng tỷ lệ bắt lỗi lên `31/32` (`96,88%`) với `0/32` ca thưởng sao nhầm.
3. **Thực nghiệm tách biến chuẩn hóa thanh đạo và hợp nhất xác suất cấp âm tiết trên 10 nhóm âm vị (`N = 420` mẫu, gồm `210` mẫu người lớn sạch và `210` mẫu biến đổi thanh quản ngắn `Child-VTLN` $F_0 = 290,9\,\text{Hz}$ nén `Opus 32 kbps`, [v42-latency-and-recognition-benchmark.json](../overnight/20261208/v42-latency-and-recognition-benchmark.json))**: Nâng độ chính xác toàn tập của nhánh `PhoWhisper` từ `33,57%` (giải mã tự do) và `52,86%` (đối chiếu 2 ứng viên trung bình) lên **`58,57%`** (riêng miền `Child-VTLN` tăng từ `45,24%` lên **`55,24%`**, `+10,00` điểm phần trăm, kiểm định McNemar $p = 0,00549$), đồng thời lý giải vì sao hệ thống cần hợp nhất lên mô hình âm vị trực tiếp `wav2vec2-vi-north-pron-v2` (đạt `F1 = 89,86%` và `falsePraiseRate = 1,59%`) làm bộ chấm chính thức.

### 5.2.3. Thực nghiệm đánh giá độ bền mô phỏng biến đổi cao độ và formant trên tập xác thực `val_eval` (`N = 94`)

> [!IMPORTANT]
> **Tuyên bố minh bạch ranh giới dữ liệu**: Toàn bộ phép đo tại Mục `5.2.3` được thực hiện trên **DỮ LIỆU MÔ PHỎNG TRÊN TẬP XÁC THỰC NGƯỜI LỚN (`.local/data/manifests/val_eval.jsonl`, `N = 94`, `108` âm tiết, `childConsentFieldDataUsed = false`)**, tuyệt đối **không phải giọng trẻ em thu thập thực địa** và **`0` lần chạm tập kiểm thử đóng băng `test.jsonl` / `test_eval.jsonl`** (chi tiết báo cáo và mã nguồn tái lập tại [child-robustness-v31.md](../ai/experiments/child-robustness-v31.md) và `scripts/experiments/eval_child_robustness_val.py`).

Dựa trên cơ sở vật lý của đường thanh đạo trẻ nhỏ ngắn hơn người trưởng thành `20%–35%` và tần số dao động dây thanh $F_0$ cao hơn (Lee & Rose, *IEEE TSAP 1998*; Yeung, Fan & Alwan, *IEEE ICASSP 2021*; Johnson et al., *IEEE ICASSP 2022*), đồ án xây dựng bộ biến đổi tín hiệu số thuần `NumPy` tất định để kiểm tra đường suy giảm của `wav2vec2-vi-north-pron-v2` qua ba họ biến thể: **(1)** nâng cao độ thuần túy bảo toàn bao hình formant cepstral (`+2`, `+4`, `+6` nửa cung qua phase-vocoder khóa pha đỉnh phổ); **(2)** dịch bao hình formant cepstral tuyến tính hai đoạn bảo toàn $F_0$ (`×1,10`, `×1,20`); và **(3)** co giãn đồng thời trục tần số – tốc độ phổ (`×1,10`, `×1,20`).

Quá trình chẩn đoán trên `val_eval.jsonl` đã phát hiện và khắc phục an toàn hai điểm nghẽn tiền xử lý trong phiên bản `v3.1.0` mà không thay đổi tệp trọng số `*.onnx` hay `calibration.json`: **(i)** nâng trần theo dõi tần số cơ bản `MAX_F0_HZ` trong `services/speech/pron/f0_contour.py` từ `540,0 Hz` lên **`620,0 Hz`** để không cắt cụt phần vút cuối thanh `sắc [35]` / `ngã [32ʔ4]` ở thanh vực cao; và **(ii)** bổ sung nhánh chuẩn hóa bao hình formant cepstral hai chiều `normalize_child_acoustic_2d_16k` trong `services/speech/pron/scorer.py` khi trọng tâm phổ hữu thanh tiền nhấn vượt `2.415,0 Hz` kèm tỷ số năng lượng dải cao `>= 0,16`, giúp kích hoạt bù giãn formant ngay cả ở các âm tiết mang thanh trầm (`huyền`, `hỏi`, `nặng`) có `ref_f0_hz < 255 Hz` trong khi giữ **`0 / 94` lệch phán quyết** trên `val_eval.jsonl` gốc. Bảng 5.5 tổng hợp kết quả thực đo trên cả `94` ca `val_eval.jsonl` và tập con `adult_clean` thuần gốc (`N = 54`, không bị biến đổi chồng lên `child_vtln`):

| Biến thể mô phỏng (`val_eval.jsonl`, `N = 94`) | Trung vị `F0` | `F1` (`N = 94`) | `ΔF1` so với `v3.0` | `Accuracy` | `falsePraiseRate` | `Tone Acc` (`108` âm tiết) | `l/n F1` | `s/x F1` | `tr/ch F1` | `tone F1` (`hỏi/ngã`) | `âm cuối F1` | `adult_clean F1` (`N = 54`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`baseline_orig` (gốc)** | `201,9 Hz` | **`0,8687`** | `0,00 pp` (`0/94` lệch) | `86,17%` | `8,51%` | `90,74%` (`98/108`) | `0,9630` | `1,0000` | `1,0000` | `0,8276` (`0,8000`) | `0,6957` | `0,8772` |
| `pitch_+2st` (`+2` nửa cung) | `228,7 Hz` | **`0,8073`** | `-1,09 pp` | `77,66%` | `6,38%` | `83,33%` (`90/108`) | `0,9286` | `0,7500` | `0,9091` | `0,7273` (`0,7273`) | `0,7586` | `0,8387` (`0,00 pp`) |
| `pitch_+4st` (`+4` nửa cung) | `254,8 Hz` | **`0,7748`** | `0,00 pp` | `73,40%` | `8,51%` | `77,78%` (`84/108`) | `0,8667` | `1,0000` | `0,7273` | `0,7059` (`0,7273`) | `0,7143` | `0,8475` (`0,00 pp`) |
| `pitch_+6st` (`+6` nửa cung) | `287,9 Hz` | **`0,7706`** | `0,00 pp` | `73,40%` | `10,64%` | `80,56%` (`87/108`) | `0,8667` | `1,0000` | `0,7273` | `0,7742` (`0,8000`) | `0,6207` | `0,8136` (`0,00 pp`) |
| `formant_x1.10` (`+10%` formant) | `202,0 Hz` | **`0,8235`** | `0,00 pp` | `80,85%` | `10,64%` | `87,04%` (`94/108`) | `0,9630` | `0,8889` | `0,9091` | `0,7742` (`0,7273`) | `0,6667` | `0,8276` (`0,00 pp`) |
| `formant_x1.20` (`+20%` formant) | `202,0 Hz` | **`0,7885`** | **`+1,49 pp`** | `76,60%` | `12,77%` | `87,96%` (`95/108`) | `0,9630` | `0,8889` | **`0,7143`** (`+8,93 pp`) | `0,7742` (`0,7273`) | `0,6087` | `0,7586` (`0,00 pp`) |
| `freq_axis_x1.10` (`+10%` $F_0$ & phổ) | `223,6 Hz` | **`0,8283`** | `0,00 pp` | `81,91%` | `12,77%` | `86,11%` (`93/108`) | `0,9630` | `0,6667` | `0,9231` | `0,8000` (`0,8000`) | `0,6957` | `0,8621` (`0,00 pp`) |
| `freq_axis_x1.20` (`+20%` $F_0$ & phổ) | `245,7 Hz` | **`0,7961`** | **`+1,94 pp`** | `77,66%` | **`12,77%`** (`-2,12 pp`) | **`88,89%`** (`+2,78 pp`) | `0,9630` | `0,4000` | `0,6667` | **`0,8000` (`0,8000`)** | **`0,7586`** (`+4,43 pp`) | **`0,8621` (`+2,00 pp`)** |

Ba nhận xét học thuật quan trọng rút ra từ Bảng 5.5 (tái lập 100% qua lệnh `.\.venv\Scripts\python.exe -B scripts/experiments/eval_child_robustness_val.py --compare-v30`):
1. **Độ bền cao trên cặp trọng tâm `l / n` Bắc Bộ**: Trên cả 4 biến thể dịch formant và co giãn trục tần số, cặp `l/n` giữ vững **`F1 = 0,9630`** với **`falsePraiseRate = 0,00%`**; ngay cả khi nâng cao độ tới `+6` nửa cung (`med F0 = 287,9 Hz`), `l/n` vẫn đạt `F1 = 0,8667` và `0,00%` khen nhầm nhờ đặc trưng tương phản mũi – bên nằm ở vùng tần số thấp – trung (`250–1.800 Hz`).
2. **Hiệu quả của chuẩn hóa hai chiều trên biến thể sát thanh đạo trẻ nhỏ (`freq_axis_x1.20` và `formant_x1.20`)**: Trên tập con `adult_clean` (`N = 54`), cả 7/7 biến thể đều không suy giảm và `freq_axis_x1.20` tăng **`+2,00` điểm phần trăm** lên `0,8621`; trên toàn tập `N = 94`, `freq_axis_x1.20` tăng `+1,94` điểm phần trăm `F1`, nâng `Tone Acc` thêm `+2,78` điểm phần trăm lên `88,89%`, nâng `âm cuối F1` thêm `+4,43` điểm phần trăm lên `0,7586` và hạ `falsePraiseRate` từ `14,89%` xuống `12,77%`.
3. **Kiểm soát trần khen nhầm và vai trò vùng `UNCLEAR`**: Ở mọi mức biến đổi mô phỏng, tỷ lệ khen nhầm tổng thể luôn được khống chế trong khoảng **`6,38% – 12,77%` (`< 15%`)**. Riêng cặp âm xát tần số cao `s/x` khi bị đẩy phổ đồng thời `×1,20` sẽ chạm gần giới hạn tần số Nyquist `8.000 Hz` của luồng `16 kHz` (`F1` giảm còn `0,4000`), lúc này hệ thống chuyển các ca biên sang trạng thái an toàn `UNCLEAR` để phụ huynh nghe đối chiếu chậm `0,8×` thay vì phán xét sai.

### 5.2.4. Kiểm định trên bộ ngữ liệu giọng người lớn chuẩn phòng thu nguồn mở 10 nhóm âm Bắc Bộ (`N = 360`)

Để bổ sung nguồn đối chứng âm học độc lập phục vụ kiểm định đường ống `/quan-tri/thu-mau` mà không xâm phạm tập kiểm thử đóng băng `test.jsonl` / `test_eval.jsonl`, đồ án xây dựng kịch bản tái lập `scripts/data/build_standard_vietnamese_corpus.py` (hồ sơ pháp lý nguồn mở tại [standard-speech-corpora.md](../research/standard-speech-corpora.md), báo cáo thực đo tại [external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md)). Kịch bản tuyển chọn, chuẩn hóa về `16.000 Hz` Mono `16-bit PCM` WAV và lưu ngoại tuyến tại `.local/data/standard_corpora/` tổng cộng **`360` mẫu giọng đọc chuẩn (`3.752` âm tiết, `36` mẫu/nhóm × `10` nhóm đối lập âm vị Bắc Bộ)** từ ba nguồn mở hợp lệ (`46` mẫu từ đơn `Wikimedia Commons — Lingua Libre CC0-1.0`, `109` câu phương ngữ Bắc `LSVSC CC-BY-4.0` và `205` câu phòng thu Hà Nội `Infore1 25h CC-BY-4.0`, bất giao `100%` mã băm `SHA-256` với mọi tập dữ liệu hiện hữu, đóng nhãn rõ **NGỮ LIỆU GIỌNG NGƯỜI LỚN CHUẨN PHÒNG THU NGUỒN MỞ — `childConsentFieldDataUsed = false`**).

Kết quả kiểm định tự động trên toàn bộ `360 / 360` mẫu đạt: tỷ số tín hiệu trên nhiễu **`SNR` trung bình `36,86 dB`** (`P10 = 28,62 dB`, `P50 = 36,52 dB`, `P90 = 44,96 dB`), tỷ lệ cắt ngọn **`maxClippingRatio = 0,0000`**, khớp `100%` lược đồ hợp đồng Zod của phòng thu mẫu (`VoiceSampleExportManifestResponse` và `validateVoiceSampleWav16kMono`), và khi chấm qua `wav2vec2-vi-north-pron-v2` ONNX ghi nhận **`0 / 360` ca `UNCLEAR` (`0,00%`)**, độ khớp cấp âm tiết đạt **`88,78%` (`3.331 / 3.752` âm tiết; `initial.ok = 93,66%`, `rime.ok = 97,92%`, `tone.ok = 96,16%`)** — trong đó nhóm trọng tâm **`l/n` đạt `100,00%` (`412/412` âm tiết)**, `tr/ch` đạt `92,27%` (`358/388`) và `s/x` đạt `92,14%` (`340/369`).

---

## 5.3. Đánh Giá Độ Trễ Thời Gian Thực, Khả Năng Chịu Tải và Dịch Vụ Chỉ Mục

Bảng 5.6 tổng hợp các chỉ số độ trễ đầu-cuối, hiệu năng truy vấn và khả năng chịu tải thực đo của hệ thống:

| Hạng mục / Kịch bản đo kiểm | Giá trị trung vị (`P50`) / Trung bình | Giá trị `P95` / Ngưỡng trần | Đánh giá đáp ứng yêu cầu phi chức năng |
|---|---|---|---|
| **Chấm phát âm 3 thành phần `/pronunciation/score` (`wav2vec2-vi-north-pron-v2` CPU `int8`)** | **`29,87 ms`** (TB `30,73 ms`) | **`42,55 ms`** (`<< 300 ms`) | Phản hồi gần như tức thì sau khi trẻ dứt lời trên `/hoc`, `/voice-lab` và các trò chơi; giảm `78,9%` cấp phát bộ nhớ đỉnh NumPy nhờ vùng đệm `F0` theo luồng. |
| **Chấm bắt từ rơi `/pronunciation/quick` (trò chơi `/mua-chu`)** | **`46,43 ms`** (TB `46,87 ms`) | **`51,45 ms`** (`<< 300 ms`) | Tăng tốc `3,4–3,9` lần dưới tải đa ứng viên nhờ quy hoạch động tiến CTC theo lô `ctc_forward_log_likelihood_batch` và bộ đệm G2P `@lru_cache(2048)`. |
| **Giải mã trực tiếp `RIFF 16 kHz PCM WAV` trong RAM** | **`0,341 ms`** | **`0,417 ms`** | Nhanh hơn `34` lần so với giải mã qua `PyAV` (`11,60 ms`), không ghi tệp tạm ra đĩa. |
| **Truy vấn lộ trình `/daily-path` ấm & lọc kho bài tập `/v1/exercises`** | `~2,4 – 12,0 ms` | `< 30,0 ms` (`<< 500 ms`) | Nhờ bộ đệm danh mục bài học hợp lệ TTL 30 giây và bỏ khóa ghi `FOR UPDATE` trên các truy vấn đọc thuần túy. |
| **Xếp hạng gợi ý bài học cá nhân hóa `/recommendations` (`O(E + S)`)** | `~11,2 ms` | **`24,16 ms`** (`<< 500 ms`) | Tiền lập chỉ mục phiên học một lần giúp loại bỏ phân tích lược đồ Zod lặp dư thừa. |
| **Bộ phân loại chỉ mục học liệu cục bộ `vi_10k_brain_v1.npz` (`7,16 MiB`)** | **`0,64 ms / truy vấn`** | `< 1,5 ms` | Chỉ mục `10.493` mục học liệu, đạt `100,0%` độ chính xác trên tập kiểm thử truy vấn người lớn (`intent`, `tone`, `pair`, `stage`, `topic`, `unit`). |
| **Kiểm thử chịu tải 20 luồng HTTP đồng thời & xử lý liên tiếp 80 tệp âm thanh** | `~68,0 ms` (`100%` hoàn tất) | **`205,0 ms`** (`0` rò rỉ bộ nhớ) | Hàng đợi BullMQ điều tiết tải ổn định qua mã `429 QUEUE_BUSY` và dịch vụ giọng nói bảo vệ quá tải qua `503 SPEECH_UNAVAILABLE`. |
| **Ước lượng cao độ `MPM` (hạ mẫu `2:1`) & kết xuất Canvas 2D 5 trò chơi** | **`< 1,8 ms / khung hình`** | `< 4,5 ms` (`<< 16,67 ms`) | Duy trì ổn định 60 khung hình/giây, `0 Hz` cập nhật trạng thái React dư thừa khi bộ thu ở trạng thái nghỉ. |

---

## 5.4. Ranh Giới Trung Thực Học Thuật (`G5-01`, `G5-03` = `NOT_VERIFIED`)

Tuân thủ nghiêm ngặt chuẩn mực liêm chính khoa học, đồ án khẳng định rõ ràng phạm vi hiệu lực của các con số thực nghiệm nêu trên:

1. **Phân định minh bạch nguồn hiệu chuẩn (`childConsentFieldDataUsed = false`)**: Bộ chấm âm vị chính `wav2vec2-vi-north-pron-v2` được hiệu chuẩn ngưỡng quyết định (`calibrated = true` trong `models/registry.json`) hoàn toàn trên tập kiểm định bất giao người đọc và bất giao họ từ `val_eval` để khống chế tỷ lệ khen nhầm ở mức `1,59%` trên tập kiểm thử mù `test_eval`; trong khi nhánh chép lời tự do dự phòng `PhoWhisper` giữ `calibrated = false` và `recognitionConfidence = null`. Cả hai tầng mô hình đều **không sử dụng bất kỳ bản thu giọng nói trẻ em thực địa nào chưa qua thẩm định đạo đức** (`childConsentFieldDataUsed = false`).
2. **Công bố trạng thái `NOT_VERIFIED` cho kiểm định thực địa trẻ em (`G5-01` và `G5-03`)**: Các mẫu biến đổi thanh đạo `Child-VTLN` ($\alpha = 0,835\text{–}0,945$, nâng $F_0$ lên vùng `~291 Hz`) là phép mô phỏng tín hiệu âm học có kiểm soát trên nguồn âm người lớn hợp pháp nhằm kiểm tra độ bền của thuật toán trước hiện tượng dịch chuyển tần số cộng hưởng formant, hoàn toàn không được dùng để thay thế hay tuyên bố là kết quả kiểm định lâm sàng trên trẻ em thực tế. Vì việc thu thập ngữ liệu giọng trẻ em 4–8 tuổi đòi hỏi phê duyệt của Hội đồng Đạo đức Nghiên cứu (IRB) và sự giám sát của chuyên gia âm ngữ ngoài khuôn khổ thời gian đồ án đại học, hai hạng mục `G5-01` và `G5-03` được giữ nguyên ở trạng thái **`NOT_VERIFIED`**.
3. **Thiết kế sản phẩm an toàn tương ứng với ranh giới khoa học**: Chính vì tôn trọng giới hạn khách quan trên, nền tảng không hiển thị điểm phần trăm phát âm (`%`), ẩn kết quả chi tiết khi trẻ đang luyện tập, không hạ hộp ôn tập Leitner đối với các lượt thu ở vùng biên `UNCLEAR`, cung cấp khay nghe lại tốc độ chậm `0,8×` cho phụ huynh – chuyên viên đồng hành, đồng thời xây dựng sẵn phân hệ `/quan-tri/thu-mau` (`100` cặp tối thiểu, xuất `60/20/20`) cùng bộ công văn xin tiếp cận phi thương mại tập dữ liệu `VLSP 2023 VMD` và đề cương phối hợp trường mầm non ([data-request-letters.md](../research/data-request-letters.md)) để sẵn sàng triển khai thu mẫu ngay khi có phê duyệt đạo đức.

---

## 5.5. Tiểu Kết Chương 5

Kết quả của 10 cổng kiểm định tự động, bộ kiểm thử trình duyệt đầu-cuối trên toàn bộ 13 tuyến trang Web và chuỗi thực nghiệm định lượng tại Chương 5 đã chứng minh nền tảng **SpeakUp Kids** đạt độ tin cậy cao về kỹ thuật phần mềm, an toàn tương tranh dữ liệu, khả năng truy cập giao diện và tuân thủ pháp luật Việt Nam, đồng thời giải quyết hiệu quả bài toán phát hiện lỗi phát âm âm vị và thanh điệu miền Bắc với độ trễ dưới `50 ms` trên CPU phổ thông. [Chương 6](./CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md) sẽ tổng kết toàn bộ kết quả đạt được so với đề cương, phân tích các hạn chế khách quan và đề xuất hướng phát triển tiếp theo của đề tài.
