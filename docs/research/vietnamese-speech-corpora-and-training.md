# Khảo sát kho ngữ liệu tiếng nói tiếng Việt, kiến trúc tinh chỉnh Whisper và ranh giới đạo đức SpeakUp Kids

Tài liệu này tổng hợp kết quả khảo sát kỹ thuật từ các kho mã nguồn nhận dạng tiếng nói tiếng Việt thực tế trên GitHub, bảng đối chiếu pháp lý các kho ngữ liệu tiếng Việt mở, phân tích thực nghiệm hiện tượng lệch nhận dạng từ đơn ngắn, và thiết kế kiến trúc bộ công cụ tinh chỉnh — xuất mô hình an toàn tại [`scripts/speech_training/train_vietnamese_whisper.py`](../../scripts/speech_training/train_vietnamese_whisper.py) cùng kho âm thanh mẫu người thật [`docs/evidence/curated-vietnamese-audio-manifest.json`](../evidence/curated-vietnamese-audio-manifest.json).

---

## 1. Phân loại bằng chứng và trạng thái dữ liệu hiện hành

Tuân thủ nghiêm ngặt quy tắc tách bạch 4 loại bằng chứng tại `AGENTS.md` (§3) và [`dataset-license.md`](dataset-license.md):

- **Kho âm thanh mẫu tiếng Việt đã tích hợp (`CURATED_CC0` — từ `95` tệp WAV ở mốc V10 `HEAD a133437` mở rộng lên `159` tệp WAV / `187` bài tập tuyển chọn)**: **`159` tệp `.wav`** giọng người thật tiếng Việt bản ngữ bản quyền **`CC0-1.0`** từ dự án **Lingua Libre** trên **Wikimedia Commons** (`Category:Lingua_Libre_pronunciation-vie`) đặt tại `apps/web/public/audio/curated-vi/` và khóa mã băm trong [`docs/evidence/curated-vietnamese-audio-manifest.json`](../evidence/curated-vietnamese-audio-manifest.json). Toàn bộ `159` tệp đã kiểm chứng tự động qua MediaWiki API đạt giấy phép **`LicenseShortName == "CC0"` (`CC0-1.0`)**, giữ nguyên định dạng gốc `RIFF/WAVE PCM 16-bit mono` (`154` tệp `48 kHz` và `5` tệp `44.1 kHz`, khớp `upstreamSha1` và `wavSha256`, lấy mẫu lại về `asrSampleRate = 16000 Hz` khi qua dịch vụ speech), vượt qua 100% cổng kiểm định chất lượng âm thanh [`services/speech/audio.py`](../../services/speech/audio.py) và cổng phát hiện giọng nói **Silero VAD** trong [`services/speech/engine.py`](../../services/speech/engine.py) (`quality.code == "OK"`, `speechDetected == true`, `clippingRatio == 0.0`).
- **Phủ đầy đủ 3 chế độ tương tác & tranh vector không chứa chữ (`504` SVG)**:
  1. **`187` bài tập tiếng Việt tuyển chọn (`CURATED_CC0_VIETNAMESE_SEEDS`)** đã duyệt (`APPROVED`, `approvalTier = "REVIEWED"`) trong [`apps/api/src/seed.ts`](../../apps/api/src/seed.ts), mở rộng từ mốc `101` bài ở V10: gồm `159` bài `LISTEN_REPEAT`, `15` bài `PICTURE_NAMING` và `13` bài `CHOICE_SPEAK` (phân bố `119` `WORD`, `52` `PHRASE`, `16` `SENTENCE` trên `29` chủ đề), phủ toàn bộ `159` tệp `.wav` `CC0-1.0` và nạp theo cơ chế `create-only` mặc định để bảo toàn chỉnh sửa của quản trị viên.
  2. **`504` tranh minh họa SVG thuần hình học chủ thể (`474` vật thể bài học + `30` chủ đề, mở rộng từ `449` SVG ở V10)** tại `apps/web/public/illustrations/` với **`0` thẻ `<text>`/`<tspan>`**, đảm bảo chế độ `PICTURE_NAMING` và `CHOICE_SPEAK` không bao giờ lộ đáp án chữ viết trong hình và bị chặn cứng tại cổng duyệt nội dung (`SVG_CONTAINS_TEXT_LABEL`).
- **Kho ngữ liệu tinh chỉnh & đối sánh bất giao người nói 100% (`342` bản thu `CC0-1.0`)**:
  - `train`: `242` bản thu từ/cụm ngắn tiếng Việt trên `34` người đọc Lingua Libre độc lập.
  - `dev`: `50` bản thu giọng người đọc độc lập `lingualibre:Q140810` (`Jessica Nguyen` — `vi-adult-cc0-spkA`, trích `20` ca `positive_target` đưa vào benchmark v2).
  - `holdout`: `50` bản thu giọng người đọc hoàn toàn chưa từng gặp `lingualibre:Q803568` (`Penn Zero MSSJ` — `vi-adult-cc0-spkB`), dùng cho tập kiểm định mở rộng **`93` ca kiểm thử / `78` tệp WAV duy nhất** [`docs/evidence/vietnamese-benchmark-v2-manifest.json`](../evidence/vietnamese-benchmark-v2-manifest.json) ([`vietnamese-asr-benchmark-v2-2026-10-29.json`](../evidence/vietnamese-asr-benchmark-v2-2026-10-29.json)).
- **Giới hạn trung thực bắt buộc công bố (`childBenchmarkStatus` & xác thực metadata Wikimedia `A4.1`)**:
  - Toàn bộ bản thu âm thanh mẫu và tập tinh chỉnh đều có `childData = false`. Đồ án **không có dữ liệu giọng trẻ em được cấp phép huấn luyện**; do đó cổng `child-data benchmark` giữ nguyên trạng thái `NOT_VERIFIED_NO_CHILD_CONSENT_DATASET`, đồng thời mỗi tập `dev` và `holdout` chỉ có `1` người nói độc lập nên không đại diện cho phương ngữ rộng toàn quốc.
  - Giấy phép `CC0-1.0` và tên tệp trên Wikimedia Commons không tự chứng minh tuổi người đóng góp hay kiểm thính thủ công; trong [`scripts/prepare_vietnamese_corpus.py`](../../scripts/prepare_vietnamese_corpus.py), mọi lần thu thập mới khi chưa truyền bảng xác thực tường minh (`--attestations <json>`) đều mặc định gắn nhãn `ageGroup = "UNKNOWN_UPSTREAM_AGE"`, `speakerAgeAttestation = "UNVERIFIED_WIKIMEDIA_CONTRIBUTOR"`, `humanVerifiedTranscript = null` và `transcriptVerificationStatus = "UPSTREAM_FILENAME_PROMPT_ONLY"`.

---

## 2. Phân tích kiến trúc từ các kho mã nguồn ASR tiếng Việt trên GitHub

### 2.1. `VinAIResearch/PhoWhisper` (844 giờ đa phương ngữ Bắc – Trung – Nam, `BSD-3-Clause`)
- **Kiến trúc mô hình**: Giữ nguyên cấu trúc Transformer Encoder-Decoder của `openai/whisper` (đầu vào phổ `log-Mel 80 kênh` cửa sổ `25ms` bước nhảy `10ms`, bộ mã hóa tích chập 2 lớp `Conv1D + GELU` kèm sinusoidal positional embedding, bộ giải mã tự hồi quy BPE đa ngôn ngữ), giúp tương thích trực tiếp với bộ chuyển đổi `ctranslate2.converters.TransformersConverter`.
- **Giá trị cốt lõi cho tiếng Việt**: `PhoWhisper` được tinh chỉnh trên **844 giờ** tiếng nói tiếng Việt có dấu bao phủ cả ba vùng phương ngữ Bắc – Trung – Nam. Trong thực nghiệm đối chứng của chúng tôi trên 16 tệp từ đơn ngắn `CC0-1.0` (`0.725s–1.565s`), mô hình đa ngôn ngữ gốc `openai/whisper-base` chưa tinh chỉnh tiếng Việt bộc lộ ba điểm yếu điển hình khi nhận dạng từ đơn cô lập:
  1. *Trượt ngữ âm xuyên ngôn ngữ (Cross-lingual phonetic drift)* dù đã ép `language="vi"`: nhận nhầm `"xe đạp"` thành `"Say that!"` và `"gia đình"` thành `"Yeah, then."`.
  2. *Ảo giác phụ đề trên âm tiết ngắn*: nhận nhầm từ đơn `"cá"` (`0.968s`) thành `"Cảm ơn"`.
  3. *Lệch thanh điệu và nguyên âm khi thiếu ngữ cảnh câu 30 giây*: nhận nhầm `"ngôi sao"` thành `"Nói sao?"`, `"con chó"` thành `"Còn chó?"`, `"mặt trời"` thành `"Mạch trời"`.
- **Bài học tích hợp**: Tinh chỉnh chuyên biệt tiếng Việt (hoặc nạp trọng số `PhoWhisper-tiny`/`PhoWhisper-base` đã chuyển sang `CTranslate2 int8` kèm ghim cứng mã băm `SHA-256`) giải quyết trực tiếp bài toán nhận dạng từ đơn và cụm từ ngắn 1–3 âm tiết mà không cần truyền `initial_prompt` chứa đáp án (vốn bị cấm bởi quy tắc chống thiên lệch xác nhận trong [`services/speech/engine.py`](../../services/speech/engine.py)).

### 2.2. `SYSTRAN/faster-whisper` (`CTranslate2 INT8` + `Silero VAD`, `MIT`)
- **Tối ưu suy luận CPU cục bộ**: Chuyển đồ thị PyTorch sang nhân C++ `CTranslate2` với lượng tử hóa trọng số `int8`, giảm ~3–4 lần dung lượng bộ nhớ và đạt độ trễ suy luận P95 `< 1.02s` trên CPU 4 luồng mà không đòi hỏi GPU CUDA trên VPS hoặc máy trạm phổ thông.
- **Tách biệt cổng VAD và bộ giải mã**: Trong [`services/speech/engine.py`](../../services/speech/engine.py), `Silero VAD v6 (ONNX)` chạy độc lập trước bộ giải mã để xác định `speechDetected`. Nhờ kiểm định thực tế trên Wikimedia Commons, chúng tôi phát hiện các bản thu từ đơn quá gấp (`< 0.75s` có khoảng lặng đầu/cuối hẹp như bản đọc `"cá"` của một cộng tác viên thứ hai) có thể bị Silero VAD đánh dấu `regions = 0` (`NO_SPEECH`); việc kiểm chứng trước toàn bộ tệp âm thanh mẫu qua chính `SpeechEngine` bảo đảm 100% tệp được chọn đều tương thích thực tế với pipeline sản xuất.
- **Lưu ý tương thích `transformers >= 5.x` khi xuất CTranslate2**: Khi gọi `WhisperProcessor.save_pretrained()` trên `transformers 5.12`, thư viện ghi `processor_config.json` thay vì `preprocessor_config.json`. Trong [`train_vietnamese_whisper.py`](../../scripts/speech_training/train_vietnamese_whisper.py) và [`export_ct2_pinned.py`](../../scripts/speech_training/export_ct2_pinned.py), chúng tôi gọi tường minh `processor.feature_extractor.save_pretrained()` và bổ sung cơ chế trích xuất dự phòng để `CTranslate2` và `faster-whisper` (`local_files_only=True`) luôn nạp ngoại tuyến thành công 100%.

### 2.3. `phineas-pta/fine-tune-whisper-vi` & `i4Ds/whisper-finetune` (`Seq2Seq`, `SpecAugment`, `LoRA/PEFT`)
- **Xử lý chuỗi token đầu vào bộ giải mã (`BOS` stripping)**: `WhisperTokenizer` với cấu hình `language="vi"`, `task="transcribe"` sinh chuỗi nhãn bắt đầu bằng `[50258, 50278, 50359, 50363, ...]` tương ứng `['<|startoftranscript|>', '<|vi|>', '<|transcribe|>', '<|notimestamps|>', ...]`. Do `WhisperForConditionalGeneration` tự động dịch phải (`shift_tokens_right`) và chèn `decoder_start_token_id` (`50258`) khi tính hàm mất mát Cross-Entropy, `WhisperSeq2SeqCollator` trong [`train_vietnamese_whisper.py`](../../scripts/speech_training/train_vietnamese_whisper.py) cắt bỏ token `50258` ở vị trí `0` của `labels` để tránh lỗi nhân đôi `<|startoftranscript|>`, đồng thời gán `-100` cho toàn bộ vị trí đệm (`padding`).
- **Chiến lược chống quá khớp trên tập dữ liệu vừa và nhỏ**:
  - Đóng băng tầng tích chập đầu vào (`conv1`, `conv2`) hoặc đóng băng toàn bộ bộ mã hóa âm học (`freeze_full_encoder`), chỉ cập nhật bộ giải mã ngôn ngữ và tầng chiếu từ vựng tiếng Việt.
  - Bật `SpecAugment` (`apply_spec_augment=True`) che ngẫu nhiên dải tần và thời gian trên phổ `log-Mel` kết hợp cắt chuẩn đạo hàm (`clip_grad_norm_ <= 1.0`).
  - Với cấu hình lớn (`small`/`medium`/`large`) trên GPU 6–8 GiB VRAM, có thể gắn adapter `LoRA/PEFT` vào các ma trận chiếu chú ý (`q_proj`, `v_proj`), sau đó hợp nhất trọng số (`merge_and_unload()`) trước khi chuyển sang `CTranslate2 int8` (do `CTranslate2` yêu cầu trọng số hợp nhất tĩnh).

### 2.4. `k2-fsa/sherpa-onnx` (`Zipformer Vietnamese Offline`, `Apache-2.0`)
- **Kiến trúc đối chiếu**: Sử dụng mô hình `Zipformer-Transducer` (`Pruned Stateless RNN-T`) chạy trên `ONNX Runtime`. Khác với kiến trúc `Seq2Seq` chú ý chéo toàn cục trên cửa sổ cố định 30 giây của Whisper, `Zipformer` xử lý theo luồng khung âm thanh thực tế nên **không sinh ảo giác văn bản cuối đoạn im lặng** và có chi phí tính toán tỷ lệ thuận với độ dài từ đơn (`~1s`).
- **Lý do giữ `faster-whisper` cho hiện tại và hướng mở rộng**: Kiến trúc cổng dịch vụ [`services/speech/engine.py`](../../services/speech/engine.py) của SpeakUp Kids được thiết kế theo hợp đồng `AsrAdapter` độc lập mô hình; hiện tại hệ thống ghim cứng `faster-whisper` (`CTranslate2 int8`) kèm bộ lọc ảo giác và cổng Silero VAD đã ổn định, trong khi `sherpa-onnx Zipformer` là ứng viên thay thế khả thi ở giai đoạn sau nếu cần suy luận trực tiếp trên thiết bị di động (`on-device offline ASR`).

---

## 3. Bảng đối chiếu pháp lý các kho ngữ liệu tiếng nói tiếng Việt

Theo nguyên tắc tại [`dataset-license.md`](dataset-license.md), giấy phép của dữ liệu âm thanh độc lập hoàn toàn với giấy phép mã nguồn. Bộ kiểm định [`manifest_validator.py`](../../scripts/speech_training/manifest_validator.py) thực thi danh sách cho phép (`ALLOWED_TRAINING_LICENSES`) dựa trên bảng phân tích sau:

| Kho ngữ liệu | Quy mô & Đặc điểm âm học | Giấy phép gốc | Trạng thái trong `manifest_validator.py` | Phân tích pháp lý & Kỹ thuật cho SpeakUp Kids |
|---|---|---|---|---|
| **Wikimedia Commons — `Category:Lingua_Libre_pronunciation-vie`** | Hàng nghìn mục từ đơn và cụm từ ngắn tiếng Việt, `.wav` PCM 16-bit 48 kHz mono, người bản ngữ đọc | **`CC0-1.0`** (Public Domain Dedication) | **CHO PHÉP (`CC0-1.0`)** | Không ràng buộc thương mại hay phái sinh. Rất sát bài toán từ đơn/cụm từ ngắn của bài luyện `LISTEN_REPEAT`. Cần lọc từng tệp qua MediaWiki `extmetadata` + `Silero VAD`. |
| **Mozilla Common Voice (`vi`)** | Hàng chục giờ câu đọc tiếng Việt đa phương ngữ Bắc – Trung – Nam do tình nguyện viên đóng góp | **`CC0-1.0`** | **CHO PHÉP (`CC0-1.0`)** | Sạch bản quyền tuyệt đối. Chất lượng mic cộng đồng không đồng đều nên bắt buộc lọc qua ngưỡng `RMS`, `clippingRatio` và bất giao `client_id` (`speakerId`) giữa `train`/`dev`/`holdout`. |
| **Google FLEURS (`vi_vn`)** | ~12 giờ câu đọc chuẩn hóa đa người nói thuộc bộ tiêu chuẩn đánh giá đa ngôn ngữ XTREME-S | **`CC-BY-4.0`** | **CHO PHÉP (`CC-BY-4.0`)** | Cho phép huấn luyện và đánh giá học thuật/thương mại khi lưu đầy đủ thông tin ghi công (`attribution`) trong hồ sơ xuất xứ mô hình (`training_provenance.json`). |
| **VIVOS** (AILAB — ĐH KHTN ĐHQG-HCM) | 15 giờ (12.420 câu đọc sạch, 65 người nói tiếng Việt trưởng thành, 16 kHz WAV) | **`CC-BY-NC-SA 4.0`** | **CHẶN MẶC ĐỊNH (`NC` / `ShareAlike`)** | **Lưu ý quan trọng**: Điều khoản **`NC` (Phi thương mại)** và **`SA` (Chia sẻ tương tự)** cấm sử dụng cho mục đích thương mại và có nguy cơ ràng buộc giấy phép lên trọng số tinh chỉnh. Chỉ được dùng trong nhánh nghiên cứu học thuật thuần túy tách biệt, không nạp vào pipeline sản phẩm mặc định. |
| **VLSP ASR Corpora** (`VLSP 2018–2023`) | Hàng trăm giờ tiếng nói hội thoại/truyền hình tiếng Việt | **Thỏa thuận riêng (`VLSP EULA`)** | **CHẶN (`RESTRICTED`)** | Yêu cầu ký thỏa thuận sử dụng dữ liệu trực tiếp với Ban tổ chức VLSP; nghiêm cấm tự ý tải lên kho mã hoặc phân phối trọng số phái sinh khi chưa được phép bằng văn bản. |

---

## 4. Ranh giới đạo đức bắt buộc của SpeakUp Kids (`AGENTS.md` §1 & §3)

### 4.1. Tại sao KHÔNG đưa các repo chấm điểm phát âm (`GOP`, `log-prob`, `forced alignment`) vào SpeakUp Kids?
Nhiều kho mã nguồn trên GitHub sử dụng **GOP (`Goodness of Pronunciation`)**, xác suất hậu nghiệm mức âm vị từ `wav2vec2-CTC`, hoặc căn chỉnh cưỡng bức (`WhisperX`, `Montreal Forced Aligner`) kết hợp `avg_logprob` của Whisper để quy đổi ra **điểm số phần trăm (`0–100%`)** hoặc gắn nhãn `"phát âm đúng / sai"`. SpeakUp Kids **chủ động từ chối triệt để hướng tiếp cận này** vì ba lý do khoa học và đạo đức cốt lõi:

1. **Lệch miền âm học giọng trẻ em tiếng Việt**: Trẻ em 4–8 tuổi có đường thanh đạo ngắn hơn người lớn, tần số cơ bản $F_0$ và các tần số formant ($F_1, F_2, F_3$) dịch chuyển đáng kể cùng nhịp nói đang hoàn thiện. Điểm `log-probability` hay `GOP` từ mô hình huấn luyện trên giọng người lớn **không phải là xác suất phát âm chuẩn đã hiệu chuẩn (`calibrated`)**, mà bị chi phối mạnh bởi khoảng cách micro, tiếng ồn phòng khách, và phương ngữ gia đình (Bắc, Trung, Nam).
2. **Nguy cơ kết luận sai ngay cả trên giọng chuẩn**: Như thực nghiệm ở Mục 2.1 đã chứng minh, ngay trên các bản thu `CC0` người bản ngữ trưởng thành đọc rõ ràng trên Wikimedia Commons, mô hình gốc vẫn có thể chép nhầm từ đơn ngắn. Nếu hiển thị `"Độ chính xác: 35%"` hoặc báo `"Con nói sai rồi"` trên `Child View`, lỗi kỹ thuật của mô hình sẽ biến thành sự phán xét tiêu cực lên đứa trẻ — vi phạm trực tiếp định vị giáo dục nhân văn của dự án.
3. **Ranh giới phi lâm sàng**: SpeakUp Kids là công cụ giáo dục hỗ trợ luyện nói tại nhà có phụ huynh và chuyên viên đồng hành, **không phải thiết bị y tế chẩn đoán hay điều trị rối loạn âm lời nói**.

### 4.2. Vai trò đúng đắn của việc tinh chỉnh mô hình Whisper tiếng Việt trong SpeakUp Kids
Thay vì chấm điểm phát âm, pipeline tinh chỉnh tại [`scripts/speech_training/train_vietnamese_whisper.py`](../../scripts/speech_training/train_vietnamese_whisper.py) phục vụ **đúng một mục tiêu kỹ thuật duy nhất**:

$$\text{Audio (16 kHz mono)} \xrightarrow{\text{Fine-tuned Vietnamese Whisper (CT2 int8)}} \text{Transcript tiếng Việt giữ nguyên 6 thanh điệu (NFC)}$$

- **Dịch vụ Speech (`services/speech/`)**: Chỉ trả về `transcript` trung thực, tín hiệu chất lượng âm thanh (`durationSeconds`, `rms`, `clippingRatio`, `speechDetected`) và `provenance` (`modelSha256`, `revision`), giữ `recognitionConfidence = null`.
- **Backend (`evaluateTranscript` — `transcript-exact-v1`)**: Sở hữu hoàn toàn bước đối sánh bảo thủ giữ nguyên dấu thanh tiếng Việt (`NFC`) với danh sách `acceptedAnswers` đã duyệt của bài tập:
  - Khớp chính xác -> `TARGET_MATCHED`.
  - Chất lượng thu âm chưa đạt (`NO_SPEECH`, `TOO_QUIET`, `CLIPPED`, `TOO_SHORT`) -> `RECORD_AGAIN` (hướng dẫn nhẹ nhàng `"Mình nói to hơn chút nhé"`, không trừ lượt hợp lệ của trẻ).
  - Không khớp chính xác -> **luôn hoãn quyết định sang `NEEDS_REVIEW`** (`Child View` hiển thị khích lệ `"Người lớn xem giúp nhé"`, tuyệt đối không tự động gắn nhãn `NOT_MATCHED`).
- **Người lớn & Chuyên viên đồng hành**: Nghe lại bản thu qua cổng bảo mật kiểm quyền `FOR UPDATE` và đưa ra `ReviewRevision` sư phạm phù hợp với phương ngữ và tiến trình riêng của trẻ. Nhờ tinh chỉnh Whisper tiếng Việt trên từ/cụm từ ngắn, hệ thống giảm thiểu các ca `NEEDS_REVIEW` giả do lỗi chép lời của ASR, giúp phụ huynh và chuyên viên tiết kiệm thời gian mà không bao giờ đánh đổi sự an toàn tâm lý của trẻ.

### 4.3. Các chốt chặn kỹ thuật trong `EthicalTrainingFirewall` (`manifest_validator.py`)
Mọi tập dữ liệu đưa vào [`train_vietnamese_whisper.py`](../../scripts/speech_training/train_vietnamese_whisper.py) bắt buộc đi qua [`manifest_validator.py`](../../scripts/speech_training/manifest_validator.py) trước khi khởi tạo PyTorch:
1. **Chặn dữ liệu trẻ em (`CHILD_SPEECH_BLOCKED`)**: Yêu cầu khai báo tường minh trường boolean `isChildSpeech`; từ chối ngay lập tức nếu `isChildSpeech = true` khi chưa có cấu hình phê duyệt hội đồng đạo đức (`irbApprovalRef`) và mã đồng ý huấn luyện độc lập (`guardianTrainingConsentRef`).
2. **Chặn định danh cá nhân (`FORBIDDEN_CHILD_PII_FIELD`)**: Quét đệ quy từ chối mọi bản ghi chứa `childId`, `childNickname`, `guardianEmail`, `studentName`, `dateOfBirth`.
3. **Chặn nhãn điểm số và nhãn lâm sàng (`FORBIDDEN_SCORING_OR_CLINICAL_FIELD`)**: Từ chối ngay nếu xuất hiện `pronunciationScore`, `gopScore`, `accuracyPercent`, `diagnosis`, `clinicalLabel`, ký hiệu `%` hoặc các cụm từ cấm (`điểm phát âm`, `chẩn đoán`, `điều trị`, `rối loạn`, `phát âm sai`).
4. **Chặn rò rỉ người nói (`SPEAKER_LEAKAGE_DETECTED`)**: Kiểm tra giao tập hợp từng đôi một giữa `train`, `dev` và `holdout` theo `speakerId`, đảm bảo đánh giá `CER`/`WER` phản ánh khả năng khái quát hóa sang giọng người đọc mới.
5. **Chuẩn hóa `NFC` giữ trọn 6 thanh điệu tiếng Việt**: Bảo toàn thanh `ngang`, `huyền`, `sắc`, `hỏi`, `ngã`, `nặng`; hàm tính `CER` và `WER` không bao giờ coi từ mất dấu (`"con meo"`) là tương đương với từ có dấu (`"con mèo"`).

---

## 5. Quy trình vận hành tái lập

### 5.1. Đồng bộ và kiểm chứng ngoại tuyến kho `159` tệp âm thanh mẫu `CC0-1.0` phục vụ `187` bài tập tuyển chọn
```bash
npm run audio:sync
npm run audio:verify
```
- `npm run audio:sync` (`tsx scripts/sync-curated-vietnamese-audio.ts`) tải có kiểm soát các tệp còn thiếu từ `upload.wikimedia.org/wikipedia/commons/` và xác thực toàn bộ siêu dữ liệu.
- `npm run audio:verify` (`tsx scripts/sync-curated-vietnamese-audio.ts --verify-only`) thực thi kiểm toán **100% ngoại tuyến (`fail-closed`, không phát sinh bất kỳ truy cập mạng nào)** qua [`scripts/sync-curated-vietnamese-audio.ts`](../../scripts/sync-curated-vietnamese-audio.ts): kiểm tra `childData === false`, `wavSha256`, `byteLength`, cấu trúc header `RIFF/WAVE PCM 16-bit mono`, tần số lấy mẫu, biên thời lượng `[0.5s, 6.0s]`, `RMS >= 0.005` và `clippingRatio <= 0.05` cho toàn bộ **`159` tệp `.wav`** trong `apps/web/public/audio/curated-vi/` (phục vụ `187` bài tập `CURATED_CC0_VIETNAMESE_SEEDS`; thư mục nhị phân được bảo vệ trong `.gitignore` để tuân thủ `FORBIDDEN_EXTENSION` của `scripts/prepush-check.mjs`).

### 5.2. Tinh chỉnh `vinai/PhoWhisper-tiny` -> Xuất `phowhisper-tiny-vi-short` (`CTranslate2 int8`) & Kiểm thử phân tầng

1. **Kiểm thử đơn vị cô lập (`hermetic unit test` — không cần mạng, không cần GPU, không cần `.cache/models`)**:
```bash
python -X utf8 -B scripts/speech_training/test_speech_training.py ManifestValidatorUnitTests WhisperCliAndProvenanceHermeticUnitTests -v
```
Kiểm chứng đầy đủ `EthicalTrainingFirewall`, tính bất giao người nói, lựa chọn `TimestampPreservingWhisperCollator` bảo toàn token dấu thời gian đóng `<|0.00|>` trước `<|endoftext|>`, cờ CLI `--preserve-closing-timestamps` / `--recipe`, rào biên thư mục `WORKSPACE` (`_validate_base_model_spec`, `_validate_checkpoint_output_dir`) và cấu trúc `training_provenance.json`.

2. **Lệnh CLI tinh chỉnh mô hình và xuất `CTranslate2 int8` đã ghim mã băm (`offline reproducible build`)**:
```bash
python -X utf8 -B scripts/speech_training/train_vietnamese_whisper.py --manifest .cache/speech-training/vi_short_manifest.jsonl --output-dir .cache/speech-training/phowhisper-tiny-vi-short-hf --base-model vinai/PhoWhisper-tiny --preserve-closing-timestamps --no-allow-model-download
python -X utf8 -B scripts/speech_training/export_ct2_pinned.py --checkpoint-dir .cache/speech-training/phowhisper-tiny-vi-short-hf --output-dir .cache/models/models--speakup--PhoWhisper-tiny-vi-short-ct2 --quantization int8
```
Hỗ trợ truyền thêm `--recipe <recipe.json>` (trong đó cờ CLI tường minh luôn ưu tiên ghi đè khóa trong file recipe và ghi vết `recipeSha256` + `cliInvocation` vào `training_provenance.json`).

3. **Kiểm thử khói tích hợp trọng số thật (`real-model smoke` — yêu cầu sẵn snapshot HuggingFace cục bộ trong `.cache/hf-models`)**:
```bash
python -X utf8 -B scripts/speech_training/test_speech_training.py EndToEndWhisperTrainingAndCt2ExportTests -v
```
Chạy chu trình tinh chỉnh 2 bước -> xuất `CTranslate2 int8` -> nạp ngoại tuyến qua `faster_whisper.WhisperModel(..., local_files_only=True)` và `SpeechEngine` sản xuất (tự động `skip` minh bạch nếu máy chưa có trọng số HuggingFace gốc trong `.cache/hf-models`).
