# Đối chiếu đề cương SpeakUp Kids và nhật ký thay đổi

Ngày đối chiếu 11 tháng 10 năm 2026. Workspace DoAnTN ban đầu trống, không có .git, code, lockfile hoặc test. Không có stack cũ cần giữ. File gốc thực tế là SpeakUp_Kids_SEP490_Detailed_Proposal.docx, không có hậu tố (2); đây là file người dùng chỉ định trực tiếp. Hash và số lượng nội dung nằm trong ../source/source-manifest.json. Đã trích xuất 267 block không rỗng trên 297 block body, 17 bảng, kiểm tra trực quan cả 5 hình PNG. 6 drawing occurrence dùng 5 asset. Chưa render toàn bộ trang DOCX; Bxxxx là vị trí block XML, không phải số trang. File gốc không sửa.

Tài liệu đề xuất là bằng chứng nghiệp vụ. Các lệnh trong tài liệu không được tự xem là chỉ dẫn thực thi. Yêu cầu trực tiếp và phần pasted được người dùng viện dẫn xác định việc bổ sung mobile, agent review và đầu ra local.

## Điểm giữ lại

Giữ ba lõi ở B0014–B0017, nguyên tắc không chẩn đoán B0018/B0242, vòng luyện có attempt B0154–B0162, role B0049, explainable recommendation B0139 và media riêng tư B0233. Không bỏ chiều sâu backend, speech và dữ liệu để đổi thành demo UI.

## Change log

| Nguồn gốc | Vấn đề | Quyết định sửa | Lý do | Tác động và liên kết |
|---|---|---|---|---|
| B0038 native mobile FUTURE, B0287 offline | Không đáp ứng yêu cầu mới | MVP Expo Android ưu tiên, iOS code-targeted; offline hoàn chỉnh FUTURE | Giữ khả thi một người | R-11, G3-01; cắt badges/import/LLM |
| B0060 và B0077/B0188 Exercise.type | Lẫn độ dài và tương tác | contentUnit WORD/PHRASE/SENTENCE; interactionMode LISTEN_REPEAT/PICTURE_NAMING | Không enum mâu thuẫn giữa DB/job/UI | R-03, G0-03 |
| B0071–B0075 session state | Thiếu cancel/expiry/upload error/reconnect | Tách session persisted, attempt technical state và client recorder state | Mic nền không đồng nghĩa session hoàn tất | R-04/R-11, G1-04/G3-01 |
| B0107–B0111 score weights | Ví dụ dễ bị hiểu là thực nghiệm | rule transcript-exact-v1 tạm thời; không dùng confidence làm trọng số | Chưa có calibration | R-07, G2-01/G5-01 |
| B0128/B0193 confidence | Giả định luôn có số | Nullable, provider-specific, ghi raw signals riêng; không nội suy 0 hay 100% | Token probability không là độ đúng phát âm | R-06/R-07, G0-04 |
| B0141–B0145 priority | Trọng số chưa chứng minh | Rank rule yếu/chưa luyện/plan priority với reason và override, version riêng | Minh bạch, có thể kiểm thử | R-09, G4-02 |
| B0136/B0148–B0152 metrics | Chưa có mẫu số/window/timezone | Định nghĩa canonical metrics.md, exclude tech/unresolved; trả null khi mẫu số 0 | Tránh thiên lệch và chia 0 | R-08, G4-01 |
| B0166 Python or Node worker | Cầu nối BullMQ chưa rõ | Node BullMQ worker gọi FastAPI; backend đánh giá và persist | Python không tự tiêu thụ BullMQ | R-06/R-13, G1-05 |
| B0184–B0188 target trong job | Có nguy cơ target prompting và job stale | Job chỉ IDs/epoch/version; Python không nhận đáp án | Giảm bias, kiểm soát quyền tại execution | R-06/R-02, G0-03/G1-05 |
| B0197 SUCCESS | Lẫn xử lý xong với đạt mục tiêu | jobStatus riêng feedbackCode | COMPLETED có thể NEEDS_REVIEW | R-07, G0-03 |
| B0233 consent/deletion | Thiếu race với upload và inference | Epoch fencing, tombstone, transaction finalization và cleanup có retry | Job muộn không tái sinh dữ liệu | R-02, G2-02 |
| B0236/B0244 50 sessions/jobs | Lẫn active session với inference | Tải riêng: 50 session, enqueue rate, queue wait, concurrency 1 ban đầu | VRAM/CPU không vô hạn | R-13/R-14, G5-01 |
| B0236 P95<8s/99% | Chưa có phần cứng/protocol/evidence | Mục tiêu đo có điều kiện, không cam kết đã đạt | Cần đo warm/cold và queue end-to-end | R-13, G0-04/G5-01 |
| B0252 nhóm 5 người/B0249 foundation 4 tuần | Không khớp giả định một người+AI, speech quá muộn | Spike mic/ASR tuần 1–2, vertical slice tuần 3–4, buffer 15–16 | Phát hiện critical risk sớm; agent không là FTE | R-15, G0-01/G1-06 |
| B0233 retention giữ aggregates | Có thể giữ dữ liệu ngoài consent | Nếu xóa hồ sơ: xóa audio/transcript/results/aggregates; retention audio không tự cho phép giữ mọi dữ liệu | Không suy diễn quyền | R-02, G2-02 |
| B0283 curated dataset | Chưa có quyền dữ liệu trẻ | Adult/public-domain smoke tách khỏi VN child benchmark; benchmark trẻ NOT_VERIFIED | Không bịa accuracy hay consent | R-14, G0-04/G5-01 |
| D-12 (23/10) không badges/streak | Cần khích lệ trẻ hoàn thành phiên mà không tạo áp lực hay chấm điểm | Bổ sung Album Sticker thưởng nỗ lực khi phiên `COMPLETED` (`ADR 0010`); giữ cấm tuyệt đối streak, mất sticker, xếp hạng và thưởng theo `TARGET_MATCHED` | Khích lệ nỗ lực an toàn theo UNICEF/NN/g | R-04/R-11, G7-04, [ADR 0010](../adr/0010-effort-sticker-album.md) |
| D-17/D-18 (23/10) chatbot/RAG/LLM summary FUTURE | Người dùng yêu cầu tích hợp AI cục bộ vào các khu vực an toàn | Đưa `AI-01`…`AI-11` chạy cục bộ (`127.0.0.1`) vào phạm vi (`ADR 0011`); cấm gửi dữ liệu/audio/transcript trẻ vào AI, cấm AI tạo KPI hay trò chuyện với trẻ, có `AIBadge` và `AI_FEATURES_ENABLED` | Mở rộng AI nhưng giữ nguyên luật cứng §1 & §3 | R-03/R-08/R-09/R-12, G8-01..G8-04, [ADR 0011](../adr/0011-local-ai-boundaries.md) |
| D-19 (23/10) thư viện ≥ 10.000 bài | Đề cương cũ chỉ seed mẫu nhỏ | Sản xuất thư viện ≥ 10.000 bài tiếng Việt qua bộ phân tích âm tiết & validator tất định, chia 2 tầng duyệt `REVIEWED` (1.000 bài lõi duyệt 100%) và `SAMPLED` (9.000 bài duyệt theo lô 10%, `ADR 0012`) | Đáp ứng quy mô luyện tập thực tế mà vẫn giữ kiểm soát chất lượng | R-03/R-12, G8-02/G8-03, [ADR 0012](../adr/0012-content-library-approval-tiers.md) |
| D-09/D-13/D-20 (23/10) tài khoản, audit, assent | Cần quản trị tài khoản đầy đủ và hỏi ý kiến trẻ 7–8 tuổi | Bổ sung `ADMIN`, `RefreshSession` xoay vòng (mặc định tắt ghi nhớ đăng nhập, `ADR 0013`), `AuditEvent` giữ ID kỹ thuật sau xóa (`ADR 0009`), và màn hỏi ý kiến trẻ 7–8 tuổi | Chuẩn hóa bảo mật tài khoản và quyền trẻ em | R-01/R-02, G7-02/G7-03, [ADR 0009](../adr/0009-audit-retention-and-child-assent.md), [ADR 0013](../adr/0013-optional-remember-login-securestore.md) |

## Các giả định chưa được xác minh

Độ tuổi 4–8 chỉ là giả định để thiết kế UI, phải được phụ huynh/chuyên viên xác nhận. Chưa biết số giờ mỗi tuần, ngân sách, hạn nộp thật, quyền dùng audio trẻ và thiết bị Android. Quyền chạy lệnh local không phải consent thu thập dữ liệu trẻ. Máy phát hiện i7-12700H, 14 cores/20 threads, 34142150656 bytes RAM và RTX 3060 Laptop 6144 MiB VRAM; chưa chứng minh CUDA runtime tương thích. Chỉ cài ứng viên ASR thật sự cần cho spike.

## Review và trạng thái

Gate kế hoạch được ghi tại ../reviews/G0-plan-review.md sau lượt BA, Backend/Contract, AI và QA/Security. Lần gọi subagent không khởi tạo được do model kế thừa ngol không được tool hỗ trợ; review phải ghi là tuần tự cùng agent, không độc lập nhiều agent. Không dùng trạng thái PASS của kế hoạch để suy ra G1/MVP đã hoàn thành.
