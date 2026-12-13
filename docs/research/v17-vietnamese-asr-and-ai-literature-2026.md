# Tổng Quan Tài Liệu Khoa Học & Hệ Sinh Thái Kỹ Thuật 2024–2026: ASR Tiếng Việt, Giọng Trẻ Em, Phản Hồi CAPT Phi Trừng Phạt và LLM Cục Bộ Cho SpeakUp Kids (V17)

- **Ngày lập**: `17/11/2026` (múi giờ `Asia/Saigon`)
- **Vai trò thực hiện**: R1 — Nghiên cứu Văn liệu ASR Tiếng Việt & AI
- **Phạm vi**: Tổng hợp tài liệu học thuật 2023–2026, hệ sinh thái mã nguồn mở, khung pháp lý (`91/2025/QH15`, `134/2025/QH15`, `Regulation (EU) 2024/1689`) và đối chiếu với kiến trúc hiện hành của **SpeakUp Kids**.
- **Ranh giới trung thực bắt buộc (`G5-01`)**:
  - Toàn bộ số liệu benchmark ASR nội bộ hiện có của SpeakUp Kids thuộc phạm vi **giọng người lớn tiếng Việt mở (`datasetStatus = "ADULT_VIETNAMESE_CC0_OPEN_CORPUS"`, `attestation_status = "PENDING_HUMAN_ATTESTATION"`)** và mẫu biên tổng hợp.
  - Đồ án **chưa có tập dữ liệu giọng trẻ em được đồng thuận hợp lệ (`childBenchmarkStatus = "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET"`)**; do đó cổng **`G5-01` giữ nguyên trạng thái `PARTIAL`**. Không suy diễn độ chính xác nhận dạng giọng trẻ em 4–8 tuổi từ benchmark người lớn hay từ báo cáo của tác giả mô hình.
  - Tài liệu tách bạch tường minh giữa **`[ĐÃ XÁC MINH]`** (số liệu/nghiên cứu đọc trực tiếp từ công trình công bố hoặc tệp bằng chứng trong repo) và **`[GIẢ THUYẾT KỸ THUẬT]`** (đề xuất kiến trúc/thử nghiệm cho V17 chưa đo kiểm trên phần cứng đích).

---

## 1. Tóm Tắt Điều Hành & Ma Trận Nguồn Kiểm Chứng

### 1.1. Tóm tắt điều hành

1. **Về mô hình ASR tiếng Việt & khoảng trống giọng trẻ em 6 tuổi**:
   - Trong giai đoạn 2024–2026, ASR tiếng Việt đạt bước tiến lớn nhờ tinh chỉnh đa phương ngữ (`VinAIResearch/PhoWhisper` 844 giờ `BSD-3-Clause`; `PhoASR` EACL 2026; `hynt/Zipformer-30M-RNNT-6000h` `CC BY-NC-ND 4.0`), các bộ ngữ liệu đa vùng miền (`ViMD` 63 tỉnh thành, `LSVSC`, `VIET_BUD500`, `VietSuperSpeech`) và mô hình hóa âm vị có cấu trúc (`arXiv:2605.24451`, `arXiv:2605.27874`).
   - Tuy nhiên, giọng trẻ em 6 tuổi tồn tại đồng thời **lệch sinh lý thanh học** (tần số cơ bản $F_0$ và các tần số formant $F_1, F_2, F_3$ cao hơn người lớn), **nói ngọng phát triển / nói ngắt quãng** và **trộn lẫn biến thể phương ngữ** (hợp nhất `ch/tr`, `s/x`, `r/d/gi`, `l/n` ở vùng Bắc Bộ; hợp nhất thanh *hỏi/ngã* ở Nam Bộ). Bằng chứng quốc tế (*Interspeech 2024*, *ICASSP 2024*) và Việt Nam (`VLSP 2023 VMD`, `LingWav2Vec2` *Interspeech 2024*) cho thấy ngay cả mô hình MDD chuyên biệt có giám sát tốt nhất cũng mới đạt `F1 = 59.68%` trên tập kiểm thử riêng (còn ~40% khoảng trống F1). Vì vậy, **không thể dùng ASR để tự động phán "đúng/sai" hay chấm `%` cho trẻ**.
   - Trên hệ thống hiện tại (`services/speech/engine.py`), `phowhisper-tiny-vi-short` dẫn đầu thực nghiệm v2 trên người lớn `CC0-1.0` (`54.00%` khớp giữ dấu trên `holdout`, Micro WER `0.3125`, P95 nội bộ `288.42 ms`, `0/15` chấp nhận nhầm). Phương án V17 bổ sung **`phowhisper-small`** (`mad1999/pho-whisper-small-ct2` / chuyển đổi CTranslate2 `int8` từ `vinai/PhoWhisper-small` `BSD-3-Clause`) là một **`[GIẢ THUYẾT KỸ THUẬT]`** đáng đo thực chứng, nhưng phải kiểm tra kỹ chi phí RAM/độ trễ CPU và nguy cơ ảo giác ở câu cực ngắn (từng xảy ra ở `phowhisper-base`).

2. **Về thiết kế trải nghiệm CAPT & bài học từ game "Nón Lá"**:
   - Phân tích mã công khai của bản demo *Nón Lá* (`hynt/Zipformer-30M-RNNT-6000h` qua `sherpa-onnx` WASM) cho thấy cơ chế `lnTokens` rút gọn transcript về chuỗi âm đầu để điều khiển nhảy/cúi trong trò chơi giải trí (`"lợn nái"` vẫn khớp `"lá non"` vì cùng chuỗi đầu `l, n`). Cách này không đánh giá được vần, thanh điệu hay độ chuẩn âm vị, và nếu dùng ASR trực tiếp để quyết định thắng/thua trên trẻ 4–6 tuổi sẽ tạo ra **false negative shaming** (phạt oan khi máy nghe nhầm hoặc trễ).
   - Kết hợp văn liệu CAPT nhi khoa (*Apraxia World*, *ACM IDC/CHI/TOAC*) và đặc tả `ADR 0015`, SpeakUp Kids giữ nguyên **hai đường tách biệt**:
     - **(a) Bề mặt trẻ em (`Child View`)**: Phản hồi khích lệ **phi trừng phạt**, không transcript, không `%`, không nhãn `"sai"`; trò chơi `G1/G2` dùng `ADULT_CONFIRM` hoặc `SOLO_EFFORT` (chỉ đo mức âm lượng/thời lượng), phòng luyện chuyển mọi ca không khớp chắc chắn sang `NEEDS_REVIEW`.
     - **(b) Bề mặt người lớn / chuyên viên (`Adult/Specialist View`)**: Cung cấp **Gợi ý âm vị đồng hành (*Phonological Companion Hint*)** dựa trên phân rã âm tiết tất định (`initial`, `rhyme`, `tone`) từ `packages/contracts/src/vietnamese.ts`, gắn nhãn tường minh `calibrated: false` và nhắc người lớn nghe lại bản thu đối chiếu phương ngữ.

3. **Về chiến lược LLM cục bộ (`Qwen2.5-0.5B-Instruct` ONNX INT8) & tuân thủ pháp lý 2025–2026**:
   - Hiện tại `apps/api/src/ai-gateway.ts` và `services/ai/app.py` vận hành `local-deterministic-qwen3-guard-v1` hoàn toàn tất định trên `127.0.0.1:8002`. Khi nâng cấp sang mô hình ngôn ngữ nhỏ lượng tử hóa `onnx-community/Qwen2.5-0.5B-Instruct` (`Apache-2.0`, `q8`/`int8` CPU), các đặc tính mô hình ~500M tham số (`arXiv:2412.15115`) đòi hỏi phải bọc toàn bộ suy luận trong **hàng rào đầu vào (`FORBIDDEN_AI_INPUT_FIELDS`), bộ kiểm tra đầu ra (`Zod/Pydantic`, `FORBIDDEN_AI_OUTPUT_PHRASES`, đối khớp số liệu `validateWeeklySummaryNumbers`), provenance hash (`AiEnvelope`) và fallback tất định** khi lỗi/ảo giác.
   - Kiến trúc này đáp ứng đồng bộ yêu cầu bảo vệ dữ liệu sinh trắc học và dữ liệu trẻ em theo **Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`** (Điều 24, Điều 31 — hiệu lực `01/01/2026`), quy tắc chống thao túng nhóm yếu thế và minh bạch gắn nhãn AI theo **Luật Trí tuệ nhân tạo `134/2025/QH15`** (Điều 7, 9, 10, 11 — hiệu lực `01/03/2026`), và tương thích với **EU AI Act (`Regulation (EU) 2024/1689`)** (Article 5, Article 50, Annex III).

---

### 1.2. Ma trận nguồn kiểm chứng

| Nhóm | Tài liệu / Kho mã / Văn bản quy phạm | Nguồn / URL / Định danh chính thức | Giấy phép | Phạm vi áp dụng cho SpeakUp Kids V17 |
|---|---|---|---|---|
| **ASR Tiếng Việt** | *PhoWhisper: Automatic Speech Recognition for Vietnamese* (Le, Nguyen & Nguyen, ICLR 2024 Tiny Papers) | [`arXiv:2406.02555`](https://arxiv.org/abs/2406.02555) · [`VinAIResearch/PhoWhisper`](https://github.com/VinAIResearch/PhoWhisper) · [`vinai/PhoWhisper-small`](https://huggingface.co/vinai/PhoWhisper-small) | **BSD-3-Clause** | Đối chiếu WER người lớn theo kích thước (`tiny`→`large`); `vinai/PhoWhisper-small` là nguồn gốc cho ứng viên V17 `phowhisper-small`. |
| **ASR Tiếng Việt (CT2)** | *PhoWhisper-small CTranslate2* (Bui Minh Nguyen `mad1999`) | `https://huggingface.co/mad1999/pho-whisper-small-ct2` (upstream `vinai/PhoWhisper-small`) | Kế thừa **BSD-3-Clause** (cần kiểm SHA-256 & cấu hình lượng tử hóa `int8` khi nạp) | Đóng gói `model.bin` CTranslate2 cho `faster-whisper`; có thể chuyển đổi trực tiếp từ `vinai/PhoWhisper-small` qua `engine.py`. |
| **ASR Tiếng Việt (2026)** | *PhoASR: Vietnamese Automatic Speech Recognition: A Revisit* (Vu, Nguyen & Nguyen, Findings of EACL 2026) | [`arXiv:2603.14779`](https://arxiv.org/abs/2603.14779) · [`qualcomm-ai-research/PhoASR`](https://github.com/qualcomm-ai-research/PhoASR) | Weights: **BSD 3-Clause Clear + Qualcomm Responsible AI License**; Paper: `CC BY-NC-ND 4.0` | Tham chiếu phương pháp làm sạch ngữ liệu 500h/3100h, tách O-WER vs N-WER; lưu ý ràng buộc Qualcomm Responsible AI License trước khi dùng thương mại. |
| **ASR Tiếng Việt (RNN-T)** | *Zipformer-30M-RNNT-6000h* (`hynt`) & *sherpa-onnx* (`k2-fsa`) | [`hynt/Zipformer-30M-RNNT-6000h`](https://huggingface.co/hynt/Zipformer-30M-RNNT-6000h) · [`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx) · [Pretrained Models](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/offline-transducer/zipformer-transducer-models.html) | Model: **CC BY-NC-ND 4.0**; Engine: **Apache-2.0** | Kiến trúc Transducer gọn nhẹ (~30M), không ảo giác câu dài; **bị chặn cho phân phối thương mại/fine-tune** vì `NC-ND`, chỉ làm nhánh nghiên cứu P2 tách biệt. |
| **ASR Tiếng Việt (SSL)** | *wav2vec2-base-vietnamese-250h* & *wav2vec2-large-vi-vlsp2020* (`nguyenvulebinh`) | Hugging Face: `nguyenvulebinh/wav2vec2-base-vietnamese-250h`, `nguyenvulebinh/wav2vec2-large-vi-vlsp2020` | **CC BY-NC 4.0** | Tham chiếu đối chứng SSL/CTC; **không dùng trong sản phẩm** vì giới hạn phi thương mại `NC`. |
| **Ngữ liệu & Phương ngữ (2024–2026)** | *ViMD* (Dinh et al., EMNLP 2024); *LSVSC* (*Electronics* 2024); *VIET_BUD500*; *VietSuperSpeech* (2026); *Phonetic Modeling* (Hoang et al., 2026); *Beyond Phones* (Nguyen et al., 2026) | [`aclanthology.org/2024.emnlp-main.426`](https://aclanthology.org/2024.emnlp-main.426) (`arXiv:2410.03458`) · `arXiv:2603.01894` · [`arXiv:2605.24451`](https://arxiv.org/abs/2605.24451) · `arXiv:2605.27874` | Học thuật / tùy từng bộ dữ liệu | Chứng minh biến thiên phát âm 63 tỉnh và tính hiệu quả của mô hình hóa bộ ba âm vị `(âm đầu, vần, thanh điệu)`. |
| **ASR Trẻ Em & MDD (Quốc tế & VN)** | *Benchmarking Children's ASR* (Fan, Lakshminarayanan & Alwan, Interspeech 2024); *S²-LoRA on Whisper* (Liu et al., ICASSP 2024); *VietMDD* (Huu et al., Interspeech 2023); *LingWav2Vec2* (Nguyen & Tran, Interspeech 2024); *DaNangVMD* (Nguyen et al., 2024) | [`arXiv:2406.10507`](https://arxiv.org/abs/2406.10507) · `arXiv:2309.11756` · `DOI:10.21437/Interspeech.2023-364` · [`Interspeech 2024`](https://www.isca-speech.org/archive/interspeech_2024/nguyen24b_interspeech.html) (`DOI:10.21437/Interspeech.2024-1569`, [`GitHub`](https://github.com/nvatuan3/LingWav2Vec2)) · `DOI:10.32913/mic-ict-research-vn.v2024.n1.1271` ([`UDN`](https://elib.vku.udn.vn/handle/123456789/3995)) | Học thuật / Open-access | Khẳng định khoảng trống sinh lý-âm học ở giọng trẻ 5–7 tuổi và giới hạn thực tế của MDD tự động (`F1 = 59.68%` ở hệ thống top-1 VLSP 2023). |
| **CAPT Trẻ Em Phi Trừng Phạt** | *Apraxia World* (Hair, Monroe, Ahmed, Ballard & Gutierrez-Osuna, IDC '18, CHI '20, ACM TOAC '21) | [`DOI:10.1145/3202185.3202733`](https://doi.org/10.1145/3202185.3202733) · [`DOI:10.1145/3334480.3382886`](https://doi.org/10.1145/3334480.3382886) · [`DOI:10.1145/3433607`](https://doi.org/10.1145/3433607) | Học thuật (ACM) | Cơ sở thiết kế game luyện nói ít áp lực, tránh phản hồi phạt sai do lỗi ASR, giữ chuyên viên/người lớn trong vòng phản hồi. |
| **LLM Cục Bộ Nhỏ** | *Qwen2.5 Technical Report* (Alibaba, 2024) & *onnx-community/Qwen2.5-0.5B-Instruct* | `arXiv:2412.15115` · [`onnx-community/Qwen2.5-0.5B-Instruct`](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) | **Apache-2.0** | Nền tảng triển khai LLM 0.5B ONNX INT8 CPU trên `services/ai`; chỉ rõ giới hạn suy luận/ảo giác đòi hỏi validator cứng. |
| **Pháp lý Việt Nam & EU** | Luật BVDLCN `91/2025/QH15`; Luật TTNT `134/2025/QH15`; EU AI Act `Regulation (EU) 2024/1689` | Văn bản pháp quy Quốc hội khóa XV (`91/2025/QH15` hiệu lực `01/01/2026`; `134/2025/QH15` hiệu lực `01/03/2026`) & Công báo EU (`2024/1689`) | Văn bản quy phạm pháp luật | Ràng buộc bảo vệ dữ liệu sinh trắc học/trẻ em (Điều 24, 31), cấm thao túng trẻ (Điều 7 / Art. 5), minh bạch & gắn nhãn AI (Điều 11 / Art. 50). |
| **Bằng chứng nội bộ SpeakUp Kids** | Phân tích Nón Lá & Gói Benchmark; Kiến trúc & Dữ liệu SpeakUp | `non-la-web-integration-plan.md` (artifacts/non-la-research-20261117/non-la-web-integration-plan.md), `p2-ln-benchmark-packet.md` (artifacts/non-la-research-20261117/p2-ln-benchmark-packet.md), [`benchmark-report.md`](../ai/benchmark-report.md), [`dataset-license.md`](dataset-license.md), [`vietnamese-speech-corpora-and-training.md`](vietnamese-speech-corpora-and-training.md), [`engine.py`](../../services/speech/engine.py), [`vietnamese.ts`](../../packages/contracts/src/vietnamese.ts), [`ai-gateway.ts`](../../apps/api/src/ai-gateway.ts), [`ADR 0011`](../adr/0011-local-ai-boundaries.md), [`ADR 0015`](../adr/0015-speech-games-reward-layer.md) | Tài sản dự án / `CC0-1.0` cho audio mẫu | Nguồn chuẩn cho kiến trúc hiện hành, ranh giới đạo đức và trạng thái `G5-01 = PARTIAL`. |

---

## 2. Hiện Trạng Công Nghệ ASR Tiếng Việt & Khoảng Trống Với Giọng Trẻ Em 6 Tuổi

### 2.1. Đối sánh PhoWhisper vs Zipformer/sherpa-onnx vs Wav2Vec2-vi (và cập nhật 2026)

Các mô hình nhận dạng tiếng nói tiếng Việt mã nguồn mở hiện đại chia thành ba nhánh kiến trúc chính cùng các hệ sinh thái dữ liệu mới 2026:

1. **Nhánh Encoder–Decoder Tự hồi quy (`PhoWhisper` & `PhoASR`)**:
   - **`VinAIResearch/PhoWhisper`** (`arXiv:2406.02555`, ICLR 2024 Tiny Papers, `BSD-3-Clause`) tinh chỉnh họ `openai/whisper` trên **844 giờ** tiếng Việt đa phương ngữ Bắc – Trung – Nam. Theo bảng kết quả công bố của tác giả trên dữ liệu người lớn (`[ĐÃ XÁC MINH]`):

| Mô hình | Tham số | CMV-Vi (WER %) | VIVOS (WER %) | VLSP 2020 T1 (WER %) | VLSP 2020 T2 (WER %) |
|---|---|---|---|---|---|
| `PhoWhisper-tiny` | 39M | 19.05 | 10.41 | 20.74 | 49.85 |
| `PhoWhisper-base` | 74M | 16.19 | 8.46 | 19.70 | 43.01 |
| **`PhoWhisper-small`** | **244M** | **11.08** | **6.33** | **15.93** | **32.96** |
| `PhoWhisper-medium` | 769M | 8.27 | 4.97 | 14.12 | 26.85 |
| `PhoWhisper-large` | 1.55B | 8.14 | 4.67 | 13.75 | 26.68 |

   - Trong hệ thống **SpeakUp Kids** ([`engine.py`](../../services/speech/engine.py)), kiến trúc `faster-whisper` (`CTranslate2 int8`, `MIT`) kết hợp cổng `Silero VAD` độc lập đang ghim cứng 5 cấu hình (`tiny`, `base`, `phowhisper-tiny`, `phowhisper-base`, `phowhisper-tiny-vi-short`). Thực nghiệm v2 của dự án (`93` ca / `78` tệp WAV `CC0-1.0`, `dev` `1` người đọc + `holdout` `1` người đọc, [`benchmark-report.md`](../ai/benchmark-report.md) §3A) cho thấy (`[ĐÃ XÁC MINH]`):
     - `phowhisper-tiny-vi-short` (tinh chỉnh trên `242` bản thu từ/cụm ngắn `CC0-1.0`, bảo toàn token `<|0.00|>`) đạt tỷ lệ khớp chính xác giữ dấu trên `holdout` là **`27/50` (`54.00%`)**, Macro WER **`0.3524`** / Micro WER **`0.3125`** (`30/96`), Macro CER **`0.1878`** / Micro CER **`0.1475`** (`50/339`), `0/15` chấp nhận nhầm ở nhóm giọng nói lệch mục tiêu (`0/9` cặp tối thiểu thanh điệu + `0/6` lệch từ vựng), `8/8` chặn đúng mẫu nhiễu tổng hợp và độ trễ nội bộ P50/P95 **`258.33 ms / 288.42 ms`**.
     - Ngược lại, `phowhisper-base` chưa tinh chỉnh lại sinh lặp cụm phụ đề cuối khoảng lặng ngắn trên từ đơn cô lập, đẩy Micro WER lên `1.5417` (`148/96`) và phát sinh `1/9` ca chấp nhận nhầm thanh điệu (`"vở"` → `"vợ."`).
   - **Ứng viên V17 `phowhisper-small`** (`mad1999/pho-whisper-small-ct2` hoặc chuyển đổi nội bộ qua `_convert_upstream_whisper_to_ct2` từ `vinai/PhoWhisper-small`, `BSD-3-Clause`): **`[GIẢ THUYẾT KỸ THUẬT]`** Kỳ vọng giảm lỗi thay thế nguyên âm/thanh điệu nhờ nhảy từ 39M lên 244M tham số (giảm ~4.08 điểm % WER trên VIVOS theo bài báo gốc), song kích thước gấp ~6.25× `tiny` đòi hỏi đo thực tế độ trễ P95 CPU `int8`, mức tiêu thụ RAM và nguy cơ ảo giác trên âm ngắn tương tự `phowhisper-base` trước khi kích hoạt.
   - **Cập nhật `PhoASR` (EACL 2026, `arXiv:2603.14779`)**: Nhóm tác giả Qualcomm AI Research công bố quy trình làm sạch ngữ liệu 500 giờ / 3.100 giờ kèm dấu câu và mốc thời gian từ (`O-WER` và `N-WER`), tiếp tục khẳng định chất lượng dữ liệu sạch quyết định mạnh hiệu năng họ Whisper-small tiếng Việt; tuy nhiên trọng số đi kèm `Qualcomm Responsible AI License` nên cần rà soát riêng nếu tích hợp.

2. **Nhánh Transducer (`Zipformer` / `sherpa-onnx`)**:
   - **`hynt/Zipformer-30M-RNNT-6000h`** (~30 triệu tham số, huấn luyện trên ~6.000 giờ dữ liệu tiếng Việt gồm VLSP 2020/2021/2023, FPT, VIET_BUD500, VietSpeech, FLEURS, VietMed, Sub-GigaSpeech2-Vi, ViVoice, Sub-PhoAudioBook) chạy trên **`k2-fsa/sherpa-onnx`** (`Apache-2.0`). Trên model card tác giả tự công bố (`[ĐÃ XÁC MINH]`): WER đạt ~12.29% (VLSP 2020-T1), ~10.40% / ~11.10% (VLSP 2023 Public/Private), ~7.97% / ~8.10% (VLSP 2025 Public/Private) và ~7.56% (GigaSpeech2-Test).
   - **Ưu thế kiến trúc**: Khác với cửa sổ tĩnh 30 giây của Whisper, Zipformer RNN-T xử lý tuần tự theo khung âm thanh thực, **không tự sinh ảo giác phụ đề trên khoảng im lặng ngắn**, gọn nhẹ (`~25.96 MB` gói nén manifest trong demo Nón Lá; biên dịch được sang Python, C++ và WASM). Dữ liệu hội thoại tự nhiên `VietSuperSpeech` (`arXiv:2603.01894`, 267.39 giờ, 03/2026) cũng sử dụng chính Zipformer-RNNT làm mô hình teacher.
   - **Rào cản pháp lý (`G-LICENSE`)**: Trọng số `hynt/Zipformer-30M-RNNT-6000h` mang giấy phép **`CC BY-NC-ND 4.0`** — **cấm sử dụng thương mại (`NC`) và cấm phân phối bản sửa đổi/tinh chỉnh (`ND`)**. Theo `p2-ln-benchmark-packet.md` (artifacts/non-la-research-20261117/p2-ln-benchmark-packet.md), mô hình này chỉ phù hợp thử nghiệm A/B nội bộ (Pha P2), chưa được gộp vào bản phân phối thương mại hoặc tinh chỉnh lại để phát hành.

3. **Nhánh Self-Supervised CTC (`Wav2Vec2-vi`)**:
   - Các mô hình như `nguyenvulebinh/wav2vec2-base-vietnamese-250h` và `wav2vec2-large-vi-vlsp2020` (tự giám sát 13.000 giờ YouTube + 250 giờ VLSP) đạt WER 8.66% / 6.90% trên VLSP T1 (giảm xuống ~6.53% / 5.32% khi ghép mô hình ngôn ngữ 5-gram) và ~9.90% / 8.61% trên VIVOS (đối chứng trong bài báo PhoWhisper).
   - Tuy phù hợp làm bộ trích đặc trưng âm học cho nghiên cứu MDD (`LingWav2Vec2`), các checkpoint công khai này mang giấy phép **`CC BY-NC 4.0`** (cấm thương mại) và phụ thuộc n-gram LM ngoài để sửa chính tả/thanh điệu trên từ đơn ngắn.

| Tiêu chí kỹ thuật & pháp lý | `PhoWhisper-tiny-vi-short` (Đang chạy) | `PhoWhisper-small` (Ứng viên V17) | `Zipformer-30M-RNNT-6000h` (Ứng viên spike P2) | `Wav2Vec2-base/large-vi` (Tham chiếu học thuật) |
|---|---|---|---|---|
| **Kiến trúc & Runtime** | Whisper Seq2Seq (`CTranslate2 int8`, `faster-whisper`) | Whisper Seq2Seq (`CTranslate2 int8`, `faster-whisper`) | Zipformer RNN-T (`ONNX int8`, `sherpa-onnx`) | Wav2Vec 2.0 CTC (+ N-gram LM) |
| **Quy mô tham số** | 39M | 244M | ~30M | ~95M (`base`) / ~317M (`large`) |
| **Giấy phép trọng số** | **BSD-3-Clause** (thương mại/phái sinh OK) | **BSD-3-Clause** (thương mại/phái sinh OK) | **CC BY-NC-ND 4.0** (cấm thương mại & phát hành bản sửa) | **CC BY-NC 4.0** (cấm thương mại) |
| **Đặc điểm trên từ đơn ngắn** | Đã tinh chỉnh cho từ/cụm ngắn (`Holdout 54%`, P95 `288.4 ms`) | Chưa đo nội bộ (`[GIẢ THUYẾT]` giảm lỗi từ/dấu; cần kiểm độ trễ & ảo giác) | Không ảo giác cửa sổ 30s; chưa đo trên tập `CC0-1.0` SpeakUp | Dễ lệch chính tả nếu thiếu LM ngoài |
| **Khả năng kiểm soát thiên lệch** | Cấm `initial_prompt`/`hotwords` (`engine.py:695`) | Cấm `initial_prompt`/`hotwords` (`engine.py:695`) | Không nạp bias ngữ cảnh từ bài tập | Không nạp prompt |

---

### 2.2. Vấn đề phương ngữ tiếng Việt & các cặp phụ âm `l/n`, `tr/ch`, `s/x`, `r/d/gi`, thanh điệu

Hệ thống chữ Quốc ngữ tiếng Việt lưu giữ nhiều khu biệt âm vị lịch sử mà lời nói tự nhiên theo vùng miền thường xuyên hợp nhất (*merger*):

| Cặp/Nhóm đối lập | Phương ngữ Bắc (Hà Nội & ĐBSH) | Phương ngữ Trung (Huế / Nghệ An / Quảng Nam) | Phương ngữ Nam (TP.HCM & ĐBSCL) | Tác động lên ASR & Đánh giá trẻ |
|---|---|---|---|---|
| **`tr / ch`** | Hợp nhất thành âm tắc vòm `[c]` / `[tɕ]` | Phần lớn phân biệt (nhất là `tr` quặt lưỡi) | Phân biệt rõ trong phát âm chuẩn (`tr` `[ʈ]` vs `ch` `[c]`) | Trẻ miền Bắc đọc `"trâu"` và `"châu"` đồng âm là **đặc trưng vùng miền bình thường**, không phải rối loạn phát âm. |
| **`s / x`** | Hợp nhất thành âm xát lợi `[s]` | Phân biệt rõ (`s` quặt lưỡi `[ʂ]` vs `x` `[s]`) | Bảo tồn phân biệt ở người nói chuẩn nhưng hay hợp nhất trong giao tiếp nhanh | ASR huấn luyện đa vùng có thể xuất `"sao"` hoặc `"xao"` tùy xác suất tiền nghiệm từ vựng chứ không phản ánh chính xác âm vị. |
| **`r / d / gi`** | Hợp nhất thành âm xát hữu thanh `[z]` | Giữ phân biệt `r` rung/vỗ và `d/gi` | `r` là âm rung/vỗ `[r]`, còn `d/gi` hợp nhất thành `[j]` hoặc `[ʐ]` | Lẫn `r/d/gi` là đặc trưng vùng Bắc/Nam; không thể dùng văn bản ASR để kết luận trẻ nói ngọng `r`. |
| **`l / n`** | Phân biệt tại Hà Nội chuẩn; xuất hiện biến thể lẫn `l/n` ở một số vùng nông thôn ĐBSH | Phân biệt | Phân biệt | Là cặp mục tiêu luyện âm phổ biến; tuy nhiên khi trẻ đọc từ đơn cô lập ngắn (`"lá"` vs `"ná"`), ASR rất dễ bị từ vựng phổ biến chi phối (`language model prior`). |
| **6 thanh điệu** | Bảo toàn đủ **6 thanh** (`ngang`, `huyền`, `sắc`, `hỏi`, `ngã`, `nặng`; `ngã` có tắc thanh hầu đặc trưng) | Biến thiên $F_0$ và chất giọng nghẽn/nặng sâu đặc thù (Huế/Nghệ An) | **Hợp nhất thanh `hỏi` và `ngã`** thành một đường nét thanh điệu (~5 thanh chức năng) | Trẻ miền Nam đọc `"ngã"` giống `"hỏi"` là biến thể phương ngữ tự nhiên; bộ đối sánh `transcript-exact-v1` bắt buộc chuyển `NEEDS_REVIEW` để người lớn phân biệt lỗi ASR vs phương ngữ. |

Các nghiên cứu 2024–2026 cung cấp bằng chứng định lượng rõ rệt cho bài toán này:
- **Bộ dữ liệu `ViMD`** (*Multi-Dialect Vietnamese: Task, Dataset, Baseline Models and Challenges*, Dinh et al., *EMNLP 2024*, `arXiv:2410.03458`) thu thập hơn **102 giờ** tiếng nói phủ đủ **63 tỉnh thành**, kèm **`LSVSC`** (*Electronics* 2024, ~100.5 giờ) và **`VIET_BUD500`** (~500 giờ đa vùng miền), chứng minh tỷ lệ lỗi từ (WER) của các mô hình ASR chuẩn suy giảm mạnh khi gặp phương ngữ địa phương ngoài phân bố chính.
- Hai công trình tháng 05/2026 là **`Phonetic Modeling of Dialectal Variation in Vietnamese Speech`** (Hoang et al., `arXiv:2605.24451`, đạt WER `13.35%`, PER `8.45%` trên ViMD nhờ ánh xạ IPA theo phương ngữ) và **`Beyond Phones: Structured Phonemic Modeling for Vietnamese ASR`** (Nguyen et al., `arXiv:2605.27874`, biểu diễn âm tiết theo bộ ba có cấu trúc **âm đầu – vần – thanh điệu** trên `LSVSC` và `UIT-ViMD`) cho thấy: **một âm tiết tiếng Việt nên được phân tích ở tầng cấu trúc `(initial, rhyme, tone)`** thay vì chỉ so chuỗi ký tự mặt chữ — hoàn toàn tương đồng về mặt ngôn ngữ học với thiết kế [`packages/contracts/src/vietnamese.ts`](../../packages/contracts/src/vietnamese.ts) của SpeakUp Kids.

---

### 2.3. Khoảng trống với giọng trẻ em 6 tuổi & bằng chứng giới hạn MDD tự động

Vì sao một mô hình ASR tiếng Việt đạt 6–10% WER trên người lớn vẫn thất bại nặng nề khi áp dụng cho trẻ em 6 tuổi?

1. **Khác biệt giải phẫu và âm học (*Acoustic-Space Mismatch*)**:
   - Trẻ 4–7 tuổi có ống thanh quản ngắn và dây thanh nhỏ hơn nhiều so với người lớn, đẩy **tần số cơ bản $F_0$ (cao độ)** và **tần số các formant ($F_1, F_2, F_3$)** lên cao đáng kể, đồng thời độ phân tán nguyên âm rộng hơn, tốc độ nói bất ổn, ngắt quãng giữa âm tiết và phát âm đang trong quá trình hoàn thiện.
   - Các bộ lọc phổ Mel và trọng số mã hóa của Whisper/PhoWhisper được học chủ yếu từ giọng trưởng thành. Trong nghiên cứu đối chuẩn có hệ thống của Fan, Lakshminarayanan & Alwan (*Interspeech 2024*, `arXiv:2406.10507`, tập dữ liệu `MyST` và `CSLU OGI Kids'`) và Liu et al. (*IEEE ICASSP 2024*, `arXiv:2309.11756`), mô hình nền tảng như Whisper, Wav2Vec2, HuBERT, WavLM đều suy giảm WER rõ rệt khi chạy zero-shot trên giọng trẻ em; đáng chú ý, với mô hình kích thước nhỏ (*small/tiny*), tinh chỉnh tham số hiệu quả (PEFT/LoRA) thường kém ổn định hơn tinh chỉnh toàn phần nếu thiếu cơ chế chuẩn hóa bất biến nhiễu loạn (*Perturbation Invariant Finetuning*).
2. **Bằng chứng trực tiếp trên trẻ em Việt Nam (`VLSP 2023 VMD`, `VietMDD`, `LingWav2Vec2`, `DaNangVMD`)**:
   - Bộ dữ liệu trẻ em tiếng Việt hiếm hoi có gán nhãn âm vị từ chuyên gia là **Dataset #2 của VLSP 2023 Vietnamese Mispronunciation Detection** (do **SoICT-HUST** phối hợp cùng **Hội Tâm lý – Giáo dục học Việt Nam** xây dựng trên trẻ **5–7 tuổi**, kết hợp cùng Dataset #1 âm tiết đơn người lớn của MachinaX và nền tảng `VietMDD` bởi Huu et al., *Interspeech 2023*, `DOI:10.21437/Interspeech.2023-364`). Tổng quy mô dữ liệu công khai của cuộc thi rất nhỏ: **~3.91 giờ tập huấn luyện, ~0.65 giờ tập kiểm thử công khai và ~0.93 giờ tập kiểm thử riêng tư** (được 20 chuyên gia gán nhãn lỗi âm vị).
   - Hệ thống xếp hạng **Top-1** tại thử thách này là **`LingWav2Vec2`** (Nguyen & Tran, *Interspeech 2024*, `DOI:10.21437/Interspeech.2024-1569`, bổ sung bộ mã hóa ngôn ngữ học 4.3M tham số qua cross-attention trên nền `wav2vec 2.0`), cùng các nghiên cứu nối tiếp như **`DaNangVMD`** (Nguyen et al., *Tạp chí KH&CN TT&TT*, 06/2024, `DOI:10.32913/mic-ict-research-vn.v2024.n1.1271`).
   - **Con số biết nói**: Dù sử dụng kiến trúc MDD chuyên biệt kết hợp đồng thời âm học + ngữ âm chuẩn + gán nhãn trực tiếp trên trẻ 5–7 tuổi, **`LingWav2Vec2` chỉ đạt `F1 = 59.68%` trên Private Test (và `50.28%` trên Public Test)**. Điều này chứng minh rằng ngay cả ở đỉnh cao nghiên cứu MDD tiếng Việt 2024, máy vẫn mắc sai số lớn (xấp xỉ ~40% ở cân bằng Precision/Recall). Do đó, một bộ ASR tổng quát như PhoWhisper hay Zipformer **tuyệt đối không đủ độ tin cậy để tự động phán xét phát âm của trẻ 6 tuổi**.

---

## 3. Nguyên Tắc Học Từ Game Nón Lá & MDD Quốc Tế: Tách Phản Hồi Khích Lệ Trẻ Em Và Gợi Ý Âm Vị Đồng Hành

### 3.1. Giải mã kỹ thuật game Nón Lá: Vì sao cơ chế `lnTokens` không thể làm máy chấm phát âm

Theo báo cáo khảo sát mã nguồn công khai ngày 17/11/2026 (`non-la-web-integration-plan.md` (artifacts/non-la-research-20261117/non-la-web-integration-plan.md) §1, §3), trò chơi web *Nón Lá* sử dụng HTML/CSS/JS ES modules + Canvas 2D + `sherpa-onnx` WASM trong Web Worker chạy mô hình `hynt/Zipformer-30M-RNNT-6000h` (`int8`), lấy mẫu PCM 16 kHz qua AudioWorklet, cắt đoạn bằng RMS `0.004` / khoảng lặng `0.35s` và lên lịch giải mã lại mỗi ~160 ms.

Cơ chế điều khiển nhảy/cúi của game hoạt động qua hàm `lnTokens` (`phrases.mjs`, `live-match.mjs`, `app.mjs:91–92`): chỉ giữ nguyên cụm phụ âm đầu `ngh`, `ng`, `nh`, còn lại rút gọn mỗi tiếng về **chữ cái đầu** sau chuẩn hóa rồi tìm đoạn khớp. Thiết kế này mang lại trải nghiệm giải trí thú vị, *nhưng* nếu sao chép vào bài luyện phát âm trẻ em sẽ tạo ra ba lỗ hổng nghiêm trọng (`[ĐÃ XÁC MINH]`):

| Mục tiêu bài học | Giả định trẻ nói / ASR ra | Chuỗi `lnTokens` | Hệ quả nếu dùng làm tiêu chí chấm |
|---|---|---|---|
| `lá non` | `lợn nái` | `["l", "n"]` == `["l", "n"]` | **Chấp nhận giả (`False Accept`)**: sai hoàn toàn từ, vần và thanh điệu vẫn bị báo khớp! |
| `nón lá` | `nước lạnh` | `["n", "l"]` == `["n", "l"]` | Không chứng minh được trẻ nói đúng từ mục tiêu `nón lá`. |
| `lá non` | `ná lon` | `["n", "l"]` != `["l", "n"]` | Trong game giải trí là đảo lệnh nhảy/cúi; trong phòng luyện nếu báo "sai" ngay tức thì khi máy trễ/nhầm sẽ phạt oan trẻ. |

Chính tác giả demo cũng xác nhận trong bài phỏng vấn ngày 12/11/2026 (*Dân Trí*, `[S19]`) rằng đây là sản phẩm thử nghiệm giải trí, cần nghiên cứu thêm nếu muốn ứng dụng vào phát hiện lỗi phát âm thực sự.

### 3.2. Bài học từ văn liệu CAPT & Trị liệu Ngôn ngữ Nhi khoa Quốc tế

Các nghiên cứu tương tác trẻ em – máy tính (HCI) và CAPT nhi khoa như chuỗi công trình ***Apraxia World*** (Hair, Monroe, Ahmed, Ballard & Gutierrez-Osuna — *ACM IDC 2018* `DOI:10.1145/3202185.3202733`; *ACM CHI 2020* `DOI:10.1145/3334480.3382886`; *ACM TOAC 2021* `DOI:10.1145/3433607`) cùng các tổng quan CAPT cho trẻ em chỉ ra bốn nguyên tắc vàng:

1. **Tác hại của *False Negatives / False Rejections* lên trẻ nhỏ**: Khác với người lớn có thể hiểu lỗi kỹ thuật của micro hay AI, trẻ 4–7 tuổi dễ nội tâm hóa việc bị máy báo "sai" (`red X`, `0%`, âm thanh phạt, nhân vật đâm chướng ngại vật) thành mặc cảm *"mình nói kém"*, dẫn đến lo âu giao tiếp và từ chối hợp tác luyện tập.
2. **Tránh chấm điểm `%` đơn thuần (*Knowledge of Results*) khi chưa hiệu chuẩn**: Điểm xác suất hậu nghiệm (`log-prob`, `GOP`) hoặc điểm `%` từ mô hình người lớn biến thiên mạnh theo khoảng cách micro, tiếng ồn phòng khách và phương ngữ, không phản ánh trung thực năng lực phát âm của trẻ.
3. **Phản hồi khích lệ phi trừng phạt (*Non-punitive Scaffolding*)**: Chuyển từ phán xét đúng/sai sang công nhận nỗ lực phát âm (*effort-based reward*), cho phép nghe lại giọng mẫu chậm rãi và thử lại trong môi trường an toàn tâm lý (tương tự cơ chế game không màn thua trong [`ADR 0015`](../adr/0015-speech-games-reward-layer.md)).
4. **Mô hình con người trong vòng lặp (*Human-in-the-Loop SLP/Caregiver*)**: Công nghệ AI đóng vai trò công cụ ghi nhận và sàng lọc hỗ trợ cho chuyên viên âm ngữ trị liệu (SLP) và phụ huynh — người thực sự nghe giọng trẻ và cân chỉnh bài tập.

### 3.3. Kiến trúc tách hai tầng cho SpeakUp Kids: Bề mặt Trẻ em vs *Gợi ý Âm vị Đồng hành*

Áp dụng trực tiếp các nguyên tắc trên vào mã nguồn SpeakUp Kids ([`packages/contracts/src/index.ts`](../../packages/contracts/src/index.ts), [`packages/contracts/src/vietnamese.ts`](../../packages/contracts/src/vietnamese.ts), [`ADR 0015`](../adr/0015-speech-games-reward-layer.md)):

1. **Tầng (a) — Bề mặt Trẻ em (`Child View`: Luyện tập & Trò chơi)**:
   - **Ở Góc Trò Chơi (`G1/G2` và ý tưởng cảnh bay mới như *"Chim Chích bay qua vườn"*)**: Học cảm giác trực quan *"giọng nói tạo phản hồi cho cảnh vật"* từ Nón Lá, nhưng **không có chướng ngại vật lao vào làm trẻ thua**, không đồng hồ đếm ngược gây áp lực, **không gọi ASR hay lưu âm thanh vào `GameSession`**. Giữ hai chế độ minh bạch: `ADULT_CONFIRM` mặc định (người lớn xác nhận trực tiếp) và `SOLO_EFFORT` (chỉ đo ngưỡng dBFS/thời lượng sau khi đã tắt mic trong lúc phát mẫu + khoảng lặng đuôi loa).
   - **Ở Phòng Luyện (`Practice`)**: Bộ đánh giá `evaluateTranscript` (`transcript-exact-v1`) giữ chuẩn bảo thủ theo `NFC` giữ trọn 6 thanh điệu. `Child View` tuyệt đối **không hiển thị transcript, không hiển thị `%`, không hiện `recognitionConfidence` (`null`), không dùng các từ trong `BLOCKLIST_TERMS`** (`sai`, `kém`, `yếu`, `điểm phát âm`, `% phát âm`, `chẩn đoán`...).
     - Khớp chính xác → `TARGET_MATCHED` (khen thưởng nhãn dán/sao nỗ lực).
     - Lỗi chất lượng thu âm (`NO_SPEECH`, `TOO_QUIET`, `CLIPPED`, `TOO_SHORT`) → `RECORD_AGAIN` (*"Mình nói to hơn chút nhé"*, không tính là thất bại).
     - Không khớp chính xác → **luôn hoãn về `NEEDS_REVIEW`** (*"Mình nhờ người lớn xem giúp nhé"*).

2. **Tầng (b) — Bề mặt Phụ huynh / Chuyên viên (`Adult/Specialist View`): *Gợi ý Âm vị Đồng hành* (*Phonological Companion Hint*)**:
   - Thay vì vứt bỏ thông tin hữu ích khi ASR trả `NEEDS_REVIEW`, hệ thống có thể đối chiếu tất định giữa `targetText` và `transcript` ngay trên hàm có sẵn `analyzeVietnameseSyllable` (`packages/contracts/src/vietnamese.ts:286–371`), phân tách từng âm tiết thành **`{ initial, rhyme, tone }`** (tương đồng về cấu trúc với mô hình bộ ba âm vị *initial–rhyme–tone* trong `arXiv:2605.27874`).
   - **Cách hiển thị an toàn (Chỉ ở không gian người lớn sau `ParentGate` / đăng nhập Chuyên viên)**:
     - Luôn đi kèm cảnh báo trung thực (`calibrated: false`): *"Quan sát tham khảo từ bản chép lời máy (chưa hiệu chuẩn cho giọng trẻ em). Vui lòng nghe lại băng ghi âm thực tế để xác nhận và lưu ý biến thể phương ngữ Bắc – Trung – Nam."*
     - Chỉ mô tả **khác biệt quan sát được trên văn bản ASR** một cách trung tính, tuyệt đối cấm gán nhãn chẩn đoán (ví dụ nếu mục tiêu là `"nón lá"` và transcript là `"lón lá"`, hiển thị: *"Âm tiết 1: máy ghi nhận âm đầu `'l'` thay vì `'n'`; thanh điệu và vần giữ nguyên. Mời người lớn nghe lại để xác nhận"* — không bao giờ kết luận *"Bé bị ngọng L/N"*).
     - Hỗ trợ lưu ý tự động khi rơi vào nhóm hợp nhất phương ngữ phổ biến (`tr/ch`, `s/x`, `r/d/gi`, thanh `hỏi/ngã`) để nhắc phụ huynh/chuyên viên không đánh giá nhầm giọng vùng miền.

---

## 4. Chiến Lược LLM Cục Bộ (`Qwen2.5-0.5B-Instruct` ONNX INT8 CPU + Validator Kiểu `ai-gateway.ts`) & Tuân Thủ `91/2025/QH15` + `134/2025/QH15`

### 4.1. Thực trạng mã nguồn & đặc tính khoa học của `Qwen2.5-0.5B-Instruct` ONNX INT8

1. **Thực trạng hiện tại trong kho mã (`[ĐÃ XÁC MINH]`)**:
   - Theo [`ADR 0011`](../adr/0011-local-ai-boundaries.md), [`apps/api/src/ai-gateway.ts`](../../apps/api/src/ai-gateway.ts) và [`services/ai/app.py`](../../services/ai/app.py), toàn bộ 5 nhóm tính năng AI hỗ trợ (`AI-01` tạo nháp từ vựng & biến thể vùng miền, `AI-06` tóm tắt tuần, `AI-07` trợ lý hướng dẫn ứng dụng, `AI-08` gợi ý bộ lọc thư viện, `AI-10` câu thoại linh vật tĩnh) hiện chạy qua một **bộ xử lý quy tắc/mẫu tất định cục bộ** (`MODEL_ID = "local-deterministic-qwen3-guard-v1"`, bind `127.0.0.1:8002`) — **chưa nạp trọng số ONNX LLM thực tế trong `services/ai/app.py`**.

2. **Cơ sở khoa học & giới hạn của `onnx-community/Qwen2.5-0.5B-Instruct` (`Apache-2.0`, `arXiv:2412.15115`)**:
   - **Ưu điểm cho triển khai biên/localhost CPU**: Với ~500 triệu tham số (~360M tham số phi nhúng), được huấn luyện hậu kỳ mạnh về tuân thủ cấu trúc bảng/JSON và đa ngôn ngữ dưới giấy phép thương mại thông thoáng **`Apache-2.0`**, biến thể lượng tử hóa `q8`/`int8` tại `onnx-community/Qwen2.5-0.5B-Instruct` chỉ chiếm khoảng **300–800 MB đĩa** (tùy gói `q4`/`int8`), **~1.0–1.6 GB RAM đỉnh** khi suy luận ONNX Runtime CPU và đạt tốc độ khoảng **15–35+ tokens/giây** trên CPU hiện đại có tập lệnh AVX2/NEON (`[ĐÃ XÁC MINH]` từ báo cáo kỹ thuật và tài liệu ONNX Runtime).
   - **Giới hạn cố hữu của mô hình < 1 tỷ tham số**:
     - *Ảo giác số liệu và sự kiện hiếm*: Dung lượng tham số nhỏ khiến mô hình dễ bịa chi tiết hoặc đổi con số khi tóm tắt báo cáo.
     - *Trôi lược đồ JSON (`Schema Drift`)*: Dù `Qwen2.5-0.5B-Instruct` tuân thủ JSON tốt hơn thế hệ cũ, việc sinh JSON tự do trên CPU không có constrained decoding vẫn có xác suất lỗi cú pháp/thiếu trường.
     - *Nhạy cảm với Prompt Injection & Từ ngữ không an toàn*: Không thể giao quyền kiểm soát ngôn từ y khoa hoặc giao tiếp trực tiếp với trẻ cho một LLM 0.5B tự sinh.

### 4.2. Kiến trúc phòng thủ nhiều lớp đồng bộ với `ai-gateway.ts`

Để tích hợp `onnx-community/Qwen2.5-0.5B-Instruct` INT8 CPU vào `services/ai/app.py` trong V17 mà không tạo bất kỳ lỗ hổng đạo đức hay pháp lý nào, mô hình LLM chỉ được phép hoạt động như **"bộ sinh ứng viên chưa tin cậy" (*untrusted candidate generator*)** đặt kẹp giữa **3 hàng rào tất định** giống hệt triết lý của `apps/api/src/ai-gateway.ts`:

```text
[Client / Guardian / Specialist / Admin]
   │  (KHÔNG BAO GIỜ từ bề mặt trẻ chat trực tiếp với LLM)
   ▼
1. Cổng đầu vào tất định (ai-gateway.ts + Pydantic strict):
   ├─ Chặn mọi endpoint không phải 127.0.0.1 / localhost (AI_CLOUD_ENDPOINT_FORBIDDEN)
   ├─ Chặn trường cấm (childId, nickname, transcript, audio, email, objectKey...) -> 422
   └─ Phát hiện từ khóa y khoa / prompt injection -> REFUSAL_GUARD (không gọi LLM)
   ▼
2. Bộ suy luận ONNX CPU cục bộ (onnx-community/Qwen2.5-0.5B-Instruct INT8, có timeout):
   └─ Chỉ nạp khi AI_FEATURES_ENABLED=true và SHA-256 trọng số khớp pin
   ▼
3. Bộ kiểm định đầu ra & Fallback tất định (ai-gateway.ts):
   ├─ Parse JSON + schema Zod/Pydantic nghiêm ngặt + chuẩn hóa NFC
   ├─ Quét FORBIDDEN_AI_OUTPUT_PHRASES + SCARY/BRAND/AGE/MEDICAL keywords + cấm URL ngoài
   ├─ Với AI-06 (Tóm tắt tuần): validateWeeklySummaryNumbers() đối khớp 100% từng con số
   └─ Nếu vi phạm, timeout, OOM hoặc lệch số -> FALLBACK_TEMPLATE (bản mẫu an toàn)
   ▼
4. Vỏ minh bạch & Provenance (AiEnvelope):
   └─ aiBadge: "Do AI tạo" | disclaimer: "Có thể chưa chính xác" | inputHash/outputHash/validatorResult
```

**Các quy tắc kỹ thuật bắt buộc cho V17 (`[GIẢ THUYẾT KỸ THUẬT]` cần kiểm thử)**:
1. **Cập nhật trung thực `modelId` & `modelRevision`**: Khi `services/ai` chuyển sang chạy ONNX thật, phải đổi `MODEL_ID` khỏi chuỗi cũ `"local-deterministic-qwen3-guard-v1"` sang định danh thật `onnx-community/Qwen2.5-0.5B-Instruct` kèm `revision` commit Hugging Face và mã băm `SHA-256` tệp `.onnx`, phân biệt rõ trong `AiProvenance` khi nào kết quả do LLM sinh (`PASS`) và khi nào đã rơi về mẫu tất định (`FALLBACK_TEMPLATE` / `AI_DISABLED_FALLBACK`).
2. **Giữ nguyên các tác vụ ngoài phạm vi LLM tự do**: `AI-10` (câu thoại linh vật cho trẻ) **tiếp tục khóa cứng danh sách câu mẫu tĩnh đã duyệt** (`MASCOT_LINES_BY_SCREEN`, tối đa 8 từ, có `"mình"`, kèm tệp âm thanh tĩnh), không cho LLM 0.5B tự bịa lời thoại thời gian thực cho trẻ; `AI-01` (nháp bài tập) luôn gắn `status: "DRAFT", autoApproved: false, requiresHumanReview: true`.
3. **Ngăn LLM can thiệp KPI & đánh giá trẻ**: Theo [`metrics.md`](../architecture/metrics.md) và `ADR 0011`, LLM không bao giờ được tính điểm `targetMatch`, `practiceCriteria` hay `Recommendation-v1`; trong `AI-06`, hàm `validateWeeklySummaryNumbers` đã có sẵn trong `ai-gateway.ts:781–798` là chốt chặn vàng chống ảo giác số liệu.

### 4.3. Đối chiếu tuân thủ pháp lý Việt Nam (`91/2025/QH15`, `134/2025/QH15`) & Tham chiếu Quốc tế (`EU AI Act`)

Bảng dưới đây đối chiếu trực tiếp từng nghĩa vụ luật định đã xác minh với cơ chế thực thi trong kiến trúc SpeakUp Kids:

| Văn bản & Điều khoản | Nghĩa vụ pháp lý cốt lõi | Cơ chế thực thi & Kiến trúc SpeakUp Kids |
|---|---|---|
| **Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`** (thông qua `26/06/2025`, hiệu lực `01/01/2026`) — **Điều 24** | Bảo vệ dữ liệu cá nhân trẻ em theo nguyên tắc vì lợi ích tốt nhất của trẻ; công bố/tiết lộ thông tin đời sống riêng tư của trẻ **từ đủ 07 tuổi trở lên** cần đồng ý của cả trẻ và người đại diện; ngừng xử lý ngay khi rút lại đồng ý. | - Hộp kiểm đồng ý chủ động không gán sẵn của người giám hộ + luồng **Assent** riêng cho trẻ `ageBand === '7-8'` (phù hợp Luật Trẻ em `102/2016/QH13` Điều 21, 54).<br>- Thu hồi đồng ý tăng `dataEpoch` dưới khóa dòng `FOR UPDATE`, chặn tức thì job đến muộn và dọn tệp âm thanh thô (tối đa 30 ngày). |
| **Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`** — **Điều 31** | Xác định **giọng nói** thuộc nhóm **dữ liệu sinh trắc học** (dữ liệu cá nhân nhạy cảm); bắt buộc bảo mật vật lý/lưu truyền, hạn chế truy cập và hệ thống giám sát chống xâm phạm. | - Xử lý ASR (`services/speech`) và LLM (`services/ai`) **100% cục bộ (`127.0.0.1` / mạng nội bộ)**, `0` truyền tải ra API đám mây bên thứ ba.<br>- RBAC 7 vai trò chặt chẽ; nhật ký `AudioAccessAudit` / `SystemAuditEvent` chỉ ghi ID kỹ thuật (`0` PII, `0` transcript); `FORBIDDEN_AI_INPUT_FIELDS` cấm tuyệt đối đưa `audio`/`transcript`/`childId` vào LLM. |
| **Luật Trí tuệ nhân tạo `134/2025/QH15`** (thông qua `10/12/2025`, hiệu lực `01/03/2026`) — **Điều 7** & **EU AI Act Art. 5(1)(b)** | Nghiêm cấm lợi dụng điểm yếu của nhóm dễ bị tổn thương (**bao gồm trẻ em**) để thao túng nhận thức, hành vi hoặc gây tổn hại. | - Cấm tuyệt đối LLM trò chuyện với trẻ; cấm game có mạng sống, đếm ngược gây áp lực, bảng xếp hạng hay chấm `%` phát âm.<br>- Mọi ca lệch chuẩn ở trẻ không bị phán xét sai mà chuyển người lớn xem xét (`NEEDS_REVIEW`). |
| **Luật Trí tuệ nhân tạo `134/2025/QH15`** — **Điều 9, Điều 10** & **EU AI Act Annex III** | Quản lý theo 3 mức rủi ro (cao, trung bình, thấp); AI tác động tới giáo dục, y tế, sinh trắc học thuộc nhóm **rủi ro cao** đòi hỏi phân loại, kiểm soát rủi ro và giám sát của con người. | - Chủ động **giảm cấp rủi ro vận hành**: AI không tự động ra quyết định lâm sàng hay học vụ; đánh giá giữ nguyên thuật toán tất định bảo thủ `transcript-exact-v1` + quyền quyết định cuối cùng thuộc về phụ huynh/chuyên viên (`ReviewRevision`).<br>- Từ chối tự động mọi truy vấn chẩn đoán/điều trị y khoa (`MEDICAL_REFUSAL_MESSAGE`). |
| **Luật Trí tuệ nhân tạo `134/2025/QH15`** — **Điều 11** & **EU AI Act Art. 50** | Nghĩa vụ **minh bạch**: thông báo cho người dùng khi tương tác với hệ thống AI và **gắn nhãn/đánh dấu rõ ràng** nội dung do AI tạo ra. | - Mọi đầu ra qua `ai-gateway.ts` và `services/ai` bắt buộc gắn **`aiBadge = "Do AI tạo"`**, **`disclaimer = "Có thể chưa chính xác"`**, bảng `AiGeneration` lưu đầy đủ `AiProvenance`, và trang `/about` công bố minh bạch ranh giới AI phi chẩn đoán. |

---

## 5. Khuyến Nghị Thử Nghiệm Thực Chứng Cho V17

Để tiến triển vững chắc trong V17 mà vẫn bảo toàn 100% ranh giới trung thực của cổng `G5-01`, đề xuất triển khai thực nghiệm theo **hai lộ trình tách biệt hoàn toàn**:

### 5.1. Lộ trình 1 (Thực hiện ngay trên hạ tầng hiện có): Benchmark thực chứng mô hình mới trên tập người lớn `CC0-1.0` & CPU cục bộ

1. **Benchmark `phowhisper-small` (`mad1999/pho-whisper-small-ct2` / bản chuyển đổi nội bộ từ `vinai/PhoWhisper-small`, `BSD-3-Clause`) trong `services/speech`**:
   - **Quy trình bắt buộc (theo [`benchmark-plan.md`](../ai/benchmark-plan.md))**: Chạy song song đối chứng với baseline `phowhisper-tiny-vi-short` trên **cùng tập v2 bất giao người nói `93` ca / `78` tệp WAV `CC0-1.0`** (`vietnamese-benchmark-v2-manifest.json`), cùng cấu hình `device="cpu"`, `compute_type="int8"`, `cpu_threads=4`, giữ `initial_prompt=None`, `hotwords=None`, `recognitionConfidence=None`.
   - **Chỉ số quyết định trước khi chấp nhận (Go/No-Go)**:
     1. Khớp chính xác giữ dấu trên `holdout` (`N=50`) và Micro WER/CER phải cải thiện thực chất so với `54.00%` / `0.3125` của `phowhisper-tiny-vi-short`.
     2. **Không tăng `falseAcceptRate`**: giữ `0/9` trên cặp tối thiểu thanh điệu (`mismatch_tone_minimal_pair`), `0/6` trên lệch từ vựng và `8/8` chặn đúng nhiễu tổng hợp (`negative_synthetic`).
     3. **Kiểm tra bẫy lặp ảo giác trên từ đơn ngắn**: đo riêng xem `phowhisper-small` nguyên bản có lặp cụm từ cuối khoảng lặng như `phowhisper-base` hay không; nếu có, chỉ chấp nhận sau khi tinh chỉnh nhẹ hoặc giữ `phowhisper-tiny-vi-short` làm mặc định.
     4. **Ngân sách tài nguyên CPU**: ghi đo tách bạch `coldLoadMs`, `warmupMs`, `speechSamplesOnly.total` P50/P95 và `peakRssMb`. Nếu `P95` vượt ngưỡng phản hồi chấp nhận được trên CPU triển khai, giữ `phowhisper-tiny-vi-short` làm mặc định và để `phowhisper-small` ở chế độ tùy chọn cấu hình.
   - *(Tùy chọn nghiên cứu P2)*: Nếu cần so sánh thêm **`hynt/Zipformer-30M-RNNT-6000h`** (`sherpa-onnx`), thực hiện đúng theo `p2-ln-benchmark-packet.md` (artifacts/non-la-research-20261117/p2-ln-benchmark-packet.md) trong `.venv` tách biệt, đo vòng 1 trên `93` ca `CC0-1.0` và vòng 2 pilot `L/N` người lớn (`>= 6` người đọc, 2 nhãn độc lập `promptedText` vs `perceivedLabel`), đồng thời **giữ rào `G-LICENSE` chặn đưa trọng số `CC BY-NC-ND 4.0` vào bản phát hành thương mại**.

2. **Benchmark `onnx-community/Qwen2.5-0.5B-Instruct` INT8 CPU trong `services/ai`**:
   - Chạy kiểm thử đối chứng trên 4 bộ test thực dụng (`AI-01` tạo nháp tiếng Việt có dấu chuẩn NFC, `AI-06` tóm tắt tuần không lệch số liệu, `AI-07` từ chối câu hỏi chẩn đoán & chống prompt injection, `AI-08` chuyển câu truy vấn chuyên viên sang bộ lọc JSON):
     - Đo tỷ lệ hợp lệ schema JSON lần đầu (`schemaPassRate`), tỷ lệ vượt qua `validateWeeklySummaryNumbers` (`100%` sau tầng validator/fallback), tỷ lệ kích hoạt `FALLBACK_TEMPLATE`, độ trễ P50/P95 CPU, tokens/s và `peakRssMb`.
     - Mọi test từ chối y khoa, prompt injection, từ cấm `FORBIDDEN_AI_OUTPUT_PHRASES` và rò rỉ `FORBIDDEN_AI_INPUT_FIELDS` bắt buộc đạt **`100%` (`0` lọt lưới)**.

### 5.2. Lộ trình 2 (Dài hạn — Chỉ mở sau phê duyệt đạo đức & đồng ý hợp lệ): Xây dựng tập kiểm chứng giọng trẻ em (`G5-01`)

Chừng nào chưa hoàn tất lộ trình này, toàn bộ tài liệu và giao diện tiếp tục ghi rõ **`childBenchmarkStatus = "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET"` (`G5-01 = PARTIAL`)**. Khi có điều kiện thu thập thực địa:

1. **Cổng pháp lý & Đạo đức (`91/2025/QH15` + `102/2016/QH13` + `EthicalTrainingFirewall`)**:
   - Có hồ sơ phê duyệt hội đồng đạo đức nghiên cứu (`irbApprovalRef`), văn bản đồng ý chủ động của người giám hộ (`guardianTrainingConsentRef`) cho mục đích kiểm chứng/tinh chỉnh tách biệt với quyền sử dụng app thông thường, và đồng thuận của trẻ từ đủ 7 tuổi (`assentGrantedAt`).
   - Hỗ trợ xóa/rút đồng ý tức thời theo `dataEpoch`; tuyệt đối không đưa định danh trẻ (`childId`, tên thật, ngày sinh) vào manifest hay tên tệp.
2. **Thiết kế mẫu phân tầng & Gán nhãn kép chống thiên lệch**:
   - Phân tầng tối thiểu theo **2 nhóm tuổi** (`4–6`, `7–8`), **3 vùng phương ngữ** (Bắc, Trung, Nam), và **các nhóm âm vị đích** (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, cặp thanh *hỏi/ngã* và 6 thanh điệu).
   - Mỗi bản thu có 2 nhãn tách bạch: `promptedText` (từ/cụm mục tiêu) và `perceivedLabel` do **tối thiểu 2 chuyên viên âm ngữ/người nghe độc lập** gán nhãn từ băng ghi âm (các ca bất đồng đưa vào tập `ambiguous/abstain`, **tuyệt đối không dùng transcript của ASR làm gold**).
   - Chia tách người nói 100% (`train`/`dev`/`holdout` bất giao `speakerId` qua `manifest_validator.py`), giữ nguyên `calibrated: false` cho đến khi có đầy đủ số liệu kiểm định trên tập `holdout` giọng trẻ chưa từng gặp.

### 5.3. Kết quả thực chứng V17 đã đo trên corpus `CC0-1.0` (93 ca) & Qwen2.5-0.5B INT8 CPU

Kết quả chạy `scripts/benchmark_eval.py` trên đủ 6 mô hình (`vietnamese-benchmark-v2-manifest.json`, `93` ca gồm `70` ca giọng nói và `23` ca âm tính/im lặng/lệch từ, `childBenchmarkStatus = "NOT_VERIFIED_NO_CHILD_CONSENT_DATASET"`) được lưu tại `asr-benchmark-6models.json` (artifacts/agent-company/20261118-v17-multiagent-ai-ux/asr-benchmark-6models.json):

| Mô hình | Giấy phép | Cold Load (ms) | Speech P50 / P95 (ms) | Exact Match (`N=70`) | Mean WER (norm) | Mean CER (norm) | FAR (`N=23`) | Abstain (`N=93`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `tiny` | `MIT` | `658.4` | `445.83 / 608.18` | `14/70 (20.00%)` | `0.8214` | `0.5218` | `0.00%` | `76.34%` |
| `base` | `MIT` | `590.6` | `649.23 / 1097.78` | `12/70 (17.14%)` | `0.8262` | `0.5569` | `4.35%` | `77.42%` |
| `phowhisper-tiny` | `BSD-3-Clause` | `203.4` | `336.30 / 381.66` | `39/70 (55.71%)` | `0.4238` | `0.2241` | `0.00%` | `49.46%` |
| `phowhisper-base` | `BSD-3-Clause` | `271.5` | `632.79 / 807.02` | `20/70 (28.57%)` | `1.8905` | `2.3804` | `4.35%` | `68.82%` |
| `phowhisper-tiny-vi-short` | `BSD-3-Clause` | `166.2` | `258.77 / 360.09` | `42/70 (60.00%)` | `0.3524` | `0.1878` | `0.00%` | `46.24%` |
| `phowhisper-small` (`mad1999/pho-whisper-small-ct2`) | `BSD-3-Clause` | `1189.5` | `1776.23 / 3370.75` | `31/70 (44.29%)` | `2.4690` | `1.6113` | `8.70%` | `55.91%` |

**Kết luận thực chứng**:
1. Giả thuyết ở Mục 2.1 và 5.1.3 được xác nhận bằng số đo: `phowhisper-small` chưa tinh chỉnh cho từ đơn ngắn gặp ảo giác lặp/kéo dài đuôi tương tự `phowhisper-base` (`meanWerNormalized = 2.4690`, `FAR = 8.70%`) và độ trễ P50 trên CPU đạt `1776.23 ms` (`P95 = 3370.75 ms`). Vì vậy, V17 giữ `phowhisper-tiny-vi-short` làm cấu hình khuyến nghị chính xác nhất (`60.00%`, `0.00% FAR`, `258.77 ms` P50) và bảo toàn `DEFAULT_SPEECH_MODEL = "tiny"` cho fallback mặc định, trong khi vẫn ghim sẵn `phowhisper-small` (`SHA-256` đã kiểm định) phục vụ thử nghiệm đối chứng.
2. Ở tầng LLM cục bộ (`services/ai/onnx_llm.py` + `app.py` + `apps/api/src/ai-gateway.ts`), `onnx-community/Qwen2.5-0.5B-Instruct` ONNX INT8 chạy hoàn toàn trên CPU qua `onnxruntime` + `tokenizers` + `numpy`. Do giới hạn tham số `0.5B`, đầu ra tự do dễ lệch số liệu ở tóm tắt tuần hoặc lạc đề/dở câu; cơ chế Sync Output Validator (đối khớp toàn bộ số nguyên/thập phân, kiểm tra dấu kết câu, chặn injection & token ChatML, kiểm tra bám miền) tự động chuyển về `FALLBACK_TEMPLATE` mỗi khi ứng viên vi phạm, giữ an toàn đầu ra theo thiết kế `ADR 0011`.
