# Speech — Pha 0 + Pha 1 (27/10/2026): cổng tiếng nói độc lập, chất lượng gốc bất biến, lỗi kỹ thuật tách bạch

Mốc: `31a44b8908bc4f8c4f7c9e97e6534125bb3ff008` + working tree có thay đổi đồng thời của tác nhân khác (web UI, contracts). Tài liệu này **không** kết luận gì về độ chính xác giọng trẻ.

## 1. Pha 0 — baseline và quyết định

| Điểm cần chốt | Trạng thái khi đọc | Quyết định |
| --- | --- | --- |
| `evaluateTranscript` substring vs exact (ADR 0002, R-07) | Working tree (tác nhân khác, chưa commit) đã đưa về **exact approved answer**, có test “không phải con mèo”, “con meo”, NFD | Giữ nguyên, không sửa contracts (integrator sở hữu) |
| `speechDetected` suy từ transcript | `engine.py` HEAD: `speech_detected = bool(segments and transcript)` | **Sửa**: lấy từ Silero VAD độc lập |
| Transcript nâng `TOO_QUIET` → `OK` | HEAD: `if speech_detected: code = "OK"` | **Sửa**: mã chất lượng gốc không bao giờ bị transcript nâng lên |
| Gain ×12 rồi clip | HEAD: `np.clip(samples * gain, ±0.98)` | **Sửa**: gain giới hạn theo đỉnh, không tạo clipping |
| VAD-off fallback mặc định bật | HEAD: chạy khi transcript rỗng | **Sửa**: opt-in, tối đa 1 lượt, có deadline |
| Tải model ngầm | HEAD: `download_model(name)` khi cache thiếu | **Sửa**: mặc định not-ready; tải chỉ khi `SPEECH_ALLOW_MODEL_DOWNLOAD=1`, luôn pin revision + sha256 |
| `/ready` luôn trả ready | HEAD | **Sửa**: 503 + mã an toàn khi model chưa sẵn sàng |
| Lỗi runtime bị gán `MODEL_BUSY`, mọi `ValueError` bị gán `INVALID_AUDIO` | HEAD `app.py` | **Sửa**: lỗi typed; runtime → `500 MODEL_ERROR` (kỹ thuật, worker retry) |
| `REJECTED` lưu `errorCode='OK'` | `Platform.finalize` khi `OK` nhưng không có transcript | **Sửa**: `classifySpeechOutcome` → `NO_SPEECH` / `ASR_NO_TRANSCRIPT` / mã gốc |
| Transcript thô trên màn hình trẻ | Web `child-practice-view.tsx`, mobile `PracticePanel.tsx` | **Sửa**: gỡ khỏi màn hình trẻ; người lớn xem ở workspace review |
| Typed `ASR_UNCERTAIN` | Contract v1 chưa có | **Không tự thêm** — đề xuất ở §5 cho integrator |

## 2. Luồng trước / sau

```text
TRƯỚC:  decode → (OK | TOO_QUIET≥0.0004) → gain≤12× + clip → ASR(VAD) → [rỗng → ASR(no VAD)]
        → speechDetected = có chữ → có chữ thì code = OK
SAU:    decode → raw quality (bất biến) → chỉ khi OK: gain peak-limited → Silero VAD
        → không có vùng tiếng nói: NO_SPEECH, không gọi ASR
        → có tiếng nói: speechDetected = true → ASR(VAD) → [opt-in: 1 lượt no-VAD nếu còn budget]
        → lọc câu ảo đã biết → transcript | null (backend: ASR_NO_TRANSCRIPT, không tính trẻ sai)
```

## 3. File thay đổi

| File | Nội dung |
| --- | --- |
| [audio.py](../../services/speech/audio.py) | `InvalidAudioError` (vẫn là `ValueError`), ngưỡng đặt tên, `peak` gốc, giới hạn 15 s bao cả lượt flush resampler. Ngưỡng **không đổi** |
| [engine.py](../../services/speech/engine.py) | `SpeechPolicy` (allowlist env, fingerprint), `SpeechPipeline` (adapter ASR/VAD inject được, không nhận target/prompt), `SpeechEngine` (pin, không tải ngầm, `warmup()`) |
| [app.py](../../services/speech/app.py) | Nạp cấu hình 1 lần lúc startup, `/ready` thật, ánh xạ lỗi typed, không lộ thông điệp runtime |
| [lifecycle.ts](../../apps/api/src/lifecycle.ts), [platform.ts](../../apps/api/src/platform.ts) | `classifySpeechOutcome`; `finalize` giữ nguyên khóa `FOR UPDATE`/fence/lease |
| [child-practice-view.tsx](../../apps/web/app/_ui/child-practice-view.tsx), [PracticePanel.tsx](../../apps/mobile/src/PracticePanel.tsx) | Gỡ transcript khỏi màn hình trẻ; gợi ý trung tính cho `ASR_NO_TRANSCRIPT` |
| [docker-compose.prod.yml](../../infra/vps/docker-compose.prod.yml), [.env.example](../../.env.example) | Cờ `SPEECH_ALLOW_MODEL_DOWNLOAD=0`, `SPEECH_GAIN_MODE`, `SPEECH_VAD_OFF_FALLBACK=0` (không deploy) |
| [test_pipeline.py](../../services/speech/test_pipeline.py), [lifecycle.test.ts](../../apps/api/test/lifecycle.test.ts) | Test mới |
| [speech_negative_smoke.py](../../scripts/speech_negative_smoke.py) | Harness real-model smoke + ablation, từ chối ghi đè evidence |

## 4. Kiểm chứng (4 loại bằng chứng tách bạch)

| Loại | Lệnh | Kết quả |
| --- | --- | --- |
| Unit / fake-provider (Python) | `python -B -m unittest discover -s services/speech -p "test_*.py"` | 36/36 PASS (13 cũ + 23 mới) |
| Unit (benchmark helpers) | `python -B -m unittest discover -s scripts -p test_benchmark.py` | 4/4 PASS |
| Unit / contract (Node) | `npm test` | 86/86 PASS |
| Mobile | `npm run test:mobile`, `npm run typecheck:mobile` | 25/25 PASS, typecheck PASS |
| Typecheck | `npm run typecheck` (contracts, api, web) | PASS |
| **Real-model smoke** (tiny int8 CPU, ngôn ngữ `vi`) | `scripts/speech_negative_smoke.py` → [speech-gate-smoke-2026-10-27.json](../evidence/speech-gate-smoke-2026-10-27.json) | Xem bảng dưới |
| Real-model HTTP smoke | uvicorn `127.0.0.1:8001`, `SpeechResponse.parse` ở phía Node | `/ready` 200 + `warm: true`; JFK webm → `OK`; silence → `NO_SPEECH`; `package.json` → `422 INVALID_AUDIO`; parse PASS |
| Native-silence / emulator | — | **Không chạy** trong phiên này |
| Child-data benchmark | — | **NOT_VERIFIED** (không có dữ liệu/phê duyệt) |

Ablation trên **cùng** tập (7 tín hiệu tổng hợp không có tiếng nói + 6 mẫu người lớn JFK, public domain):

| Engine | Âm tính ra transcript “usable” (`OK` + speech + text) | Dương tính usable |
| --- | --- | --- |
| HEAD `31a44b8` | **5/7** (tiếng ồn trắng −45 dBFS, quạt, tone 440 Hz, hợp âm, hum 50 Hz → “Bây giờ, bây giờ…”) | 6/6 |
| Bản mới | **0/7** | 6/6 |

- Ca `jfk-too-quiet-rms0.002`: HEAD trả `OK` + transcript (đã nâng mã); bản mới giữ `TOO_QUIET` → ghi lại, không tính trẻ sai.
- Độ trễ Python bản mới với mẫu có tiếng nói ~0,5–0,76 s; mẫu bị VAD chặn ~20 ms (HEAD tốn 0,4–5,1 s cho tiếng ồn). Máy dev, 4 luồng CPU; **không phải** SLO E2E.
- `0/7` chỉ đúng cho tập này, **không** có nghĩa “0% false accept ngoài đời”. Đây là adult/tổng hợp, không đại diện giọng trẻ.
- Môi trường: không tạo được `.venv` (Python Store bị chặn quyền tạo tiến trình); đã chạy bằng runtime Python có sẵn trên máy với **đúng các phiên bản pin** trong `requirements.txt` (faster-whisper 1.2.1, ctranslate2 4.8.0, av 17.1.0, numpy 2.2.6, onnxruntime 1.23.2), cờ `-B`/`PYTHONDONTWRITEBYTECODE` để không ghi file ngoài workspace.

## 5. Hành vi thay đổi, bật/tắt và rollback

| Cờ (server-side, allowlist) | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `SPEECH_ALLOW_MODEL_DOWNLOAD` | `0` | `1` chỉ để bootstrap volume trống; vẫn pin revision + sha256 |
| `SPEECH_GAIN_MODE` | `peak-limited` | `off` để ablation |
| `SPEECH_VAD_OFF_FALLBACK` | `0` | `1` bật tối đa 1 lượt decode không VAD khi VAD có tiếng nói mà ASR rỗng |
| `SPEECH_FALLBACK_BUDGET_MS` | `8000` | Không chạy fallback khi đã vượt budget |
| `SPEECH_VAD_THRESHOLD`, `SPEECH_VAD_*_MS`, `SPEECH_BEAM_SIZE`, `SPEECH_GAIN_MAX` | 0,5 / 80 / 300 / 250 / 5 / 12 | Giá trị ngoài khoảng cho phép → service not-ready (`SPEECH_CONFIG_INVALID`) |

- Mọi cấu hình được ghi vào `provenance.preprocessingVersion` dạng `decode-mono16k-quality-v2;gain=…;vad-gate=silero-v1;fallback=…;cfg=<fingerprint>`.
- **Rollback**: khôi phục 3 file `services/speech/*.py` về `31a44b8` (không đụng DB, consent, epoch hay attempt cũ; không đánh giá lại lịch sử). Cổng VAD không có cờ tắt vì tắt nó đồng nghĩa quay lại suy “có tiếng nói” từ transcript — điều AGENTS/ADR cấm.
- **Rủi ro đã biết**: từ rất ngắn/nhỏ mà Silero bỏ sót sẽ ra `NO_SPEECH` (ghi lại) thay vì được “cứu” bằng decode không VAD. Chưa đo trên giọng trẻ; cần benchmark Pha 2 trước khi hạ ngưỡng hay bật fallback.
- VPS: volume `/models` hiện có snapshot đúng revision pin nên khởi động không cần tải. Volume trống cần đặt `SPEECH_ALLOW_MODEL_DOWNLOAD=1` một lần. **Chưa deploy.**

## 6. Việc cần integrator / phê duyệt (chưa làm)

1. **Typed uncertainty**: `SpeechResponse` v1 không có `ASR_UNCERTAIN`/`speechActivity` typed. Hiện `ASR_NO_TRANSCRIPT` chỉ là `errorCode` chuỗi tự do trên attempt `REJECTED` (đã tương thích schema). Đề xuất v2: `quality.speech: { detector, regions, paddedSpeechSeconds }` + `asrOutcome: 'TRANSCRIBED' | 'EMPTY' | 'FILTERED'`, cập nhật worker/report/UI và test tương thích.
2. API `/attempts/:id` vẫn trả `evaluation.transcript`/`speech.transcript` cho phiên của người giám hộ; UI trẻ đã không hiển thị nhưng dữ liệu vẫn tới thiết bị. Cân nhắc DTO riêng cho child view.
3. Mobile `PracticePanel` vẫn hiển thị `exercise.title` (có thể lộ đáp án `PICTURE_NAMING`) — thuộc phạm vi mobile, chưa sửa.
4. Telemetry I-06 (queue wait, P50/P95 theo giai đoạn) chưa làm; `rawSignals.timingMs` đã có số đo decode/VAD/ASR phía Python.
5. Pha 2 (PhoWhisper, corpus tiếng Việt có license, child benchmark) chưa đủ điều kiện; giữ baseline `tiny`.
6. I-01 mic preflight cục bộ chưa làm (web `page.tsx` đang có thay đổi đồng thời của tác nhân khác).

## 7. Tự review lần 2 (tuần tự, không phải review độc lập) và bản sửa

| # | Phát hiện | Sửa |
| --- | --- | --- |
| R-1 | `cfg` fingerprint tính một lần lúc khởi tạo; harness benchmark đổi `engine.language` sau đó nên `preprocessingVersion` bị lệch với `provenance.language` | Fingerprint/`preprocessingVersion` tính theo ngôn ngữ hiện tại; test `test_fingerprint_follows_runtime_language` |
| R-2 | `speechSeconds` thực ra gồm cả `speech_pad_ms` hai đầu | Đổi tên `paddedSpeechSeconds` (evidence cũ giữ nguyên tên `speechSeconds`, không ghi đè) |
| R-3 | `SPEECH_TIMEOUT_MS` sai/NaN hoặc lớn hơn lease 90 s → HTTP có thể chạy quá lease, kết quả luôn bị bỏ | `speechTimeoutMs` kẹp [1 s, 75 s], dùng chung `CLAIM_LEASE_MS` với `Platform.claim`; test |
| R-4 | Healthcheck container dùng `/health` nên service không nạp được model vẫn “healthy” | Healthcheck dùng `/ready` (chưa deploy) |
| R-5 | README còn ghi “chưa pin model revision” và không nói cách bootstrap cache trống | Cập nhật README |
| R-6 | Thiếu test cho thư mục model không có `model.bin` | Test `MODEL_WEIGHTS_MISSING` |

Sau sửa: Python 38/38, `npm test`, typecheck, mobile, validate:docs, check:prepush — xem handoff V7.

## 8. Cập nhật Pha 2 + Pha 3, Tách Biến Chính Sách (Policy Ablation) & Quy Chuẩn Pháp Lý Việt Nam (`mhfed/vn-law-check`) (05/11/2026 — V15)

Các hạng mục đề xuất ở §6 đã được triển khai, đo kiểm độc lập và khóa bằng ma trận kiểm thử bắt buộc 16 mục qua các đợt V9–V15:

| Hạng mục | Trạng thái tại V15 | Bằng chứng & Tệp nguồn |
| --- | --- | --- |
| **I-01 — Kiểm tra mic trước lượt nói (cục bộ bộ nhớ)** | Đã triển khai trên cả Web (`ChildPracticeView`) và Mobile (`PracticePanel` + `createMobileMicPreflightController`); hàm `assessMicPreflightLevel` (`packages/contracts/src/ui-guardrails.ts`) chỉ trả hướng dẫn kỹ thuật (`TOO_QUIET` / `READY` / `TOO_LOUD`), không tạo `PracticeAttempt`, không chấm điểm | `packages/contracts/test/evaluation.test.ts`, `apps/mobile/src/practice.test.ts` |
| **I-02 & Pha 2/3 — Tách biến chính sách (`gain_mode`, `vad_threshold`, `vad_off_fallback`) độc lập với model** | Đã chạy thực nghiệm tách biến 4 cấu hình trên `phowhisper-tiny-vi-short` (`c239db364cc96bba0edcc2875506c41baa067827`): `default_peak_vad050_nofallback` (`cfg=9f35565eff91`), `gain_off_vad050_nofallback` (`cfg=e65609cea752`), `peak_vad035_nofallback` (`cfg=eac76712c90d`), `peak_vad050_fallback_on` (`cfg=91c76ab5c741`). Cả 4 cấu hình đạt `0/7` false accept trên 7 tín hiệu nhiễu/im lặng/gõ phím/tone và `10/10` usable trên 10 mẫu giọng nói dương tính; giữ nguyên raw `rms`/`clippingRatio` bất biến | [speech-policy-ablation-and-vnlaw-2026-11-05.json](../evidence/speech-policy-ablation-and-vnlaw-2026-11-05.json), `services/speech/test_pipeline.py` (`55/55 PASS`) |
| **I-03 & I-05 — Ứng viên ASR tiếng Việt (`PhoWhisper`) & Đường ống tinh chỉnh ngoại tuyến** | Tích hợp `phowhisper-tiny`, `phowhisper-base` và tinh chỉnh GPU `phowhisper-tiny-vi-short` (`CTranslate2 int8`, `WER = 0.3524`, `Micro WER = 0.3125`, `holdout exactMatch = 54.00%`, `falseAcceptRate = 0.00%`, `P50 = 258.33 ms`) trên 93 ca kiểm thử `CC0-1.0` người lớn | [vietnamese-asr-benchmark-v2-2026-10-29.json](../evidence/vietnamese-asr-benchmark-v2-2026-10-29.json), [benchmark-report.md](../ai/benchmark-report.md) |
| **I-04 & Quyền riêng tư giao diện trẻ** | Tham số `?view=child` trên `/attempts/:id`, `/attempts/:id/audio`, `/children/:id/progress` xóa sạch `transcript`, `evaluation`, `recognitionConfidence`, `rawSignals` ngay trên đường truyền mạng; người lớn/chuyên viên xem đầy đủ trong `/workspace` | `apps/api/test/review-findings-regression.test.ts` |
| **I-06 — Chỉ số vận hành ẩn danh theo giai đoạn (`speechFunnel`)** | `GET /v1/admin/ops-metrics` trả `speechFunnel` (tổng lượt xử lý, phân bố mã chất lượng, tỷ lệ `NO_SPEECH` / `ASR_NO_TRANSCRIPT` / `EVALUATED`, chỉ số kỹ thuật không chứa PII hay transcript) | `apps/api/src/platform.ts`, `apps/web/app/_ui/admin-console.tsx` |
| **Quy chuẩn An ninh mạng & Bảo vệ Dữ liệu Cá nhân Việt Nam (`mhfed/vn-law-check`)** | Mã hóa trực tiếp bộ hằng số và hàm kiểm định `VN_DATA_PROTECTION_COMPLIANCE`, `evaluateVnLawConsentReadiness`, `auditTextForOutdatedVnLegalCitations` trong `packages/contracts/src/ui-guardrails.ts` và hiển thị minh bạch trên `OnboardingWizard` + `/about`: **Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`** (Điều 24 dữ liệu nhạy cảm & trẻ em), **Nghị định `356/2025/NĐ-CP`** (thay thế `Nghị định 13/2023/NĐ-CP`), **Luật Trẻ em `102/2016/QH13`** (Điều 21, Điều 54 — hỏi ý kiến trẻ từ đủ 7 tuổi `ageBand = '7-8'`), và **Luật An ninh mạng `24/2018/QH14`** | `packages/contracts/src/ui-guardrails.ts`, `apps/web/app/_ui/onboarding-wizard.tsx`, [0009-audit-retention-and-child-assent.md](../adr/0009-audit-retention-and-child-assent.md) |

