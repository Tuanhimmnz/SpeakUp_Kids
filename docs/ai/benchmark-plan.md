# Protocol benchmark speech và giới hạn bằng chứng

## Quyết định cần hỗ trợ

Chọn cấu hình khả thi cho local, xác định abstain và latency, không chứng minh hiệu quả điều trị. G0 spike so sánh ít nhất hai cấu hình trên cùng dataset manifest. Ưu tiên faster-whisper tiny/base CPU int8 làm smoke khả thi; PhoWhisper tiny/base là ứng viên tiếng Việt cần thử riêng sau quyền data/model. RTX3060 6GiB không tự đủ CUDA/cuDNN; CPU route luôn có. Không cài tất cả candidates.

## Nguồn và license riêng biệt

Upstream cần kiểm lại tại ngày tải: github.com/VinAIResearch/PhoWhisper (model), github.com/SYSTRAN/faster-whisper (engine, code MIT), github.com/snakers4/silero-vad (VAD), github.com/librosa/librosa (audio analysis), github.com/rapidfuzz/RapidFuzz (matching), github.com/jitsi/jiwer (WER/CER), github.com/m-bain/whisperX (alignment). Không dùng WhisperX làm clinical scorer. VieNeu-TTS github.com/pnnbao97/VieNeu-TTS là OPTIONAL, phải xem code và weights license đúng revision. Chưa cài không được ghi installed. Model engine/dataset mỗi thứ một license entry; repo code license không bao phủ audio.

## Manifest và ground truth

Mỗi record: id, relativePath, sha256, speakerPseudonym, language/accent/ageGroup khi có quyền, transcript do người nghe xác nhận, target/acceptedAnswers đã duyệt, expected outcome, source URL hoặc owner permission, license, consent reference, split và provenance. Không đưa tên trẻ vào manifest công khai. Dữ liệu trẻ thật chưa được cấp quyền, không có child benchmark PASS. JFK fixture từ tests/jfk.flac repo openai/whisper là public speech smoke tiếng Anh, không evidence tiếng Việt/trẻ; xác minh nguồn/quyền theo recording public-domain government speech và ghi giới hạn. Windows SAPI en-US TTS nếu dùng chỉ test chức năng và ghi synthetic, không giả tiếng Việt tự nhiên.

Train/calibration/test split theo speaker, freeze test trước chọn threshold; nếu cùng speaker thì gắn failure flag và không report held-out accuracy. Không dùng transcript của ASR làm ground truth. Người nghe thứ hai giải quyết ambiguous labels; bản không thống nhất vào ambiguous subset, không ép label.

## Protocol chạy

1. Freeze file hash/ground truth/normalization version và cấu hình engine/model revision/compute_type/device/thread count.
2. Cùng file, cấu hình A và B, không target prompt, explicit language. Ghi cold load một lần và ít nhất ba warm run/file; nếu ít hơn ghi smoke-only.
3. Lưu raw transcript/signals, latency tách model load/decode/inference; không sửa transcript để tăng điểm. Sau quantize/convert PhoWhisper so cùng file và giữ revision đầu vào/đầu ra.
4. VN normalization NFC/lowercase/punctuation/space nhưng giữ dấu; WER tokenize whitespace, CER Unicode codepoints sau NFC gồm dấu và quy tắc space rõ. Report cả unnormalized và normalized, tránh chọn kết quả thuận lợi.
5. Match metrics dùng nhãn người nghe và target rules: false accept = auto TARGET_MATCHED khi gold not matched / gold not matched; false reject = auto NOT_MATCHED khi gold matched / gold matched. NEEDS_REVIEW là abstain, báo coverage và selective error, không ép thành correct.
6. Report n/speakers/demographics có quyền, counts/missing denominator, macro theo speaker và bootstrap CI khi sample đủ; smoke một file không có CI/accuracy claim.
7. Đo P50/P95 của end-to-end từ confirmed upload tới persisted terminal gồm queue wait; riêng inference trên warm model. 50 session phát sinh enqueue rate xác định, không 50 inference.

## Gate và điều kiện cắt scope

Thiếu dataset trẻ: experimental gate NOT_VERIFIED, vẫn live integration adult smoke. CPU quá chậm: giảm model/ngưỡng tải, không fake timing; GPU chưa runtime: bỏ nhánh GPU và giữ đo CPU. Acceptance model/rule chỉ chốt sau gold data được phép và false-accept risk được owner/reviewer chấp thuận. Report số thật khi có; bảng chưa đo ghi NOT_MEASURED, không số ví dụ.
