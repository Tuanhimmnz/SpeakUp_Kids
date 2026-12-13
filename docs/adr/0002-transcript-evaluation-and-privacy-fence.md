# ADR 0002 Evaluation thận trọng và consent epoch fencing

Status: accepted provisional rule, 2026-10-11.

## Context

Confidence provider chưa calibration trên giọng trẻ; speech inference có thể trả sau revoke/delete; worker delivery có thể lặp. Alternative weighted score từ bản gốc tạo nghĩa lâm sàng sai và missing-signal drift; alternative cancel job đơn thuần không ngăn result muộn.

## Decision

Backend transcript-exact-v1 giữ dấu/NFC, exact approved answer là TARGET_MATCHED nội dung; nonexact NEEDS_REVIEW cho đến calibration; no confidence weighting. Consent epoch+lease fencing với child lock cho mọi commit; unique logical attempt/evaluation. Query aggregates thay increment per delivery. No target prompt Python.

## Consequences

Nhiều abstain hơn; specialist review cần giữ original/provenance. Không công bố accuracy hay mastery calibrated trước benchmark. Tombstone block tức thì nhưng object purge có thể eventual; phải báo cleanup pending và thử lại. Rule mới có version và experimental gate, không âm thầm sửa lịch sử.

## Làm rõ sau kiểm chứng G1, 12/10/2026

UploadToken-specific object keys tách quyền sở hữu từng upload lease. Cleanup generation CAS chống acknowledgment cũ che lần rearm; completed cleanup tombstones được recheck có giới hạn để xử lý storage commit muộn sau API interruption. Alternative một object key chung/attempt và chỉ delete một lần có thể xóa recording thay thế hoặc bỏ sót object xuất hiện sau HEAD404. Trade-off: thêm cleanup metadata và IO recheck; không cam kết purge SLA khi backend không sẵn sàng. Evidence ở ../evidence/privacy-races.json dùng real storage và late-commit surrogate, chưa actual process-crash proof. HEAD404 chỉ xác nhận storage API absence.

Stale PROCESSING lease được dispatcher terminalize FAILED/STALE_LEASE; không tự resurrect attempt terminal. G1 exact rule vẫn calibrated=false, progress rate=null. Các thay đổi này không hoàn thành retention/metadata purge/backup erasure G2/G5 và không chứng minh child accuracy.
