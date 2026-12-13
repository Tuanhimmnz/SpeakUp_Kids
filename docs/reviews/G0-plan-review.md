# Review kế hoạch G0 và closing log

Ngày 2026-10-11. Đây là các lượt BA, Backend/Contract, AI và QA/Security TUẦN TỰ bởi cùng agent. Tool spawn_agent thất bại trước khi tạo agent: Unknown model ngol; không có independent subagent review. Chính sách công ty cho phép sequential fallback nhưng evidence độc lập là giới hạn, không được giấu.

Scope: source extraction và 5 hình, đề cương v2, contracts/integration, system-design/metrics, roadmap/backlog/phase plans, benchmark protocol. Không review code chưa có, không xác nhận accuracy/hardware throughput/native.

| Finding | Mức | Kiểm chứng và tác động | Fix | Điều kiện đóng và trạng thái |
|---|---|---|---|---|
| PLAN-01 | P1 | B0060/B0077/B0188 có type mâu thuẫn | Tách contentUnit/interactionMode | Contract/v2 đồng nhất; CLOSED qua đọc |
| PLAN-02 | P1 | confidence bắt buộc gây score không có nghĩa | Nullable/không trọng số rule tạm | Contract/benchmark/v2 ghi null/uncalibrated; CLOSED |
| PLAN-03 | P0 design risk | Cancel job không ngăn kết quả muộn sau revoke | Epoch+lease+child lock, tombstone, cleanup retry | Sequence/contract mô tả upload và finalize race; CLOSED kế hoạch, test G2 vẫn TODO |
| PLAN-04 | P1 | 50 sessions bị hiểu 50 inference và P95 chưa đo | Tải/thời gian riêng, concurrency1, mục tiêu có protocol | Benchmark/roadmap/v2 không claimed results; CLOSED |
| PLAN-05 | P1 | Đưa mobile MUST nhưng không cắt features/capacity | Android bounded, cut SHOULD, mic spike sớm | G3 dependencies/cut và 1-person assumption; CLOSED |
| PLAN-06 | P1 | Retry/first success không có mẫu số và tech inclusion | metrics.md denominator/null/exclusion/version | Contract tách job/feedback; metrics đủ; CLOSED |
| PLAN-07 | P1 | DB commit thành công Redis enqueue fail làm attempt kẹt | QUEUED dispatcher reconciliation + deterministic ID | Contract/state/ADR bổ sung; CLOSED kế hoạch |
| PLAN-08 | P2 | Không có source page numbers hay DOCX render | Bxxxx locators, image coverage, renderer limitation | Manifest/gap ghi rõ; ACCEPTED LIMITATION |

Hai trục theo Matt code-review: Standards = một nguồn chuẩn/ownership/provenance; Spec = MUST/AC/dependencies/threat và giảm scope. Không thấy P0/P1 KẾ HOẠCH còn mở trong phạm vi đã đọc. Plan gate PASS WITH LIMITATIONS: cho phép triển khai G1 với contracts này; không nghĩa G0 empirical/native spikes hoặc G1 live gate đạt. Độc lập review chưa đạt; cần reviewer người thật hoặc phiên agent khác khi runtime hỗ trợ trước pilot. Findings implementation sẽ ở review checkpoint riêng.

Checkpoint tiếp theo ngày12/10/2026 đã có real local pipeline và privacy/browser tests trong G1-implementation-review.md; G2 tasks vẫn PARTIAL, không giữ nhãn TODO lịch sử này làm trạng thái hiện tại. Backlog/project-status là chuẩn, G0 closing log vẫn phản ánh review kế hoạch tại ngày11/10.
