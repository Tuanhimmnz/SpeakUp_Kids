# Rà soát Giai đoạn P3 — Vòng đời Lưu trữ, Sao lưu/Khôi phục & Chịu lỗi (`G2-02`, `G5-02`)

- **Ngày thực hiện**: `2026-10-23`
- **Phạm vi**: `G2-02` (Chính sách lưu trữ `AUDIO_RETENTION_DAYS`, bộ lập lịch xóa dữ liệu hết hạn, kiểm thử sao lưu/khôi phục chống hồi sinh hồ sơ đã xóa) và `G5-02` (Cô lập lỗi `dispatch()`, tiêm lỗi S3/ASR timeout, kiểm thử tải và backpressure `429 QUEUE_BUSY`, quét rò rỉ dữ liệu nhạy cảm trong log).
- **Hình thức rà soát**: Tự rà soát tuần tự (Sequential Self-Review) kèm kiểm thử thực thi thật trên PostgreSQL 17 và S3Proxy.

---

## 1. Checklist rà soát P3

| Hạng mục kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|
| Tài liệu chính sách lưu trữ, sao lưu và quy trình đối chiếu Tombstone sau `pg_restore` | **PASS** | [backup-retention.md](../architecture/backup-retention.md) |
| Hàm `runRetention(now, retentionDays)` dùng khóa tư vấn `pg_try_advisory_xact_lock(4902)` và khóa dòng `ChildProfile FOR UPDATE`, xóa object S3 (`HEAD 404`), scrub `speech`/`evaluation`/`objectKey` và xóa `ReviewRevision` của lượt quá hạn nhưng giữ nguyên lượt còn hạn | **PASS** | [platform.ts](../../apps/api/src/platform.ts), [retention.test.ts](../../apps/api/test/retention.test.ts), [recovery-security.json](../evidence/recovery-security.json) |
| Phát hiện và sửa lỗi đơn vị thời gian trong `runRetention` (`retentionDays * 86_400_000` ms) nhờ bài kiểm thử đối chứng lượt 5 ngày tuổi | **PASS** | [platform.ts](../../apps/api/src/platform.ts), [recovery-faults.ts](../../scripts/recovery-faults.ts) |
| Diễn tập `pg_dump` -> xóa hồ sơ -> `pg_restore` vào DB cô lập -> đối chiếu Tombstone chặn hồi sinh hồ sơ đã xóa | **PASS** | [backup-restore-drill.ts](../../scripts/backup-restore-drill.ts), [backup-restore.json](../evidence/backup-restore.json) |
| Cô lập lỗi từng pha trong `dispatch()` và kiểm thử tải + backpressure `429 QUEUE_BUSY` (0 lỗi `500`) | **PASS** | [load-test.ts](../../scripts/load-test.ts), [load-test.json](../evidence/load-test.json) |
| Bộ quét `scanLogTextForSensitiveData` xác nhận `0` rò rỉ biệt danh trẻ, transcript, JWT hoặc header WAV trong log runtime | **PASS** | [log-scanner.ts](../../apps/api/src/log-scanner.ts), [recovery-security.json](../evidence/recovery-security.json) |

---

## 2. Kết luận

- `G2-02` đạt trạng thái **`VERIFIED_LOCAL`**.
- `G5-02` đạt trạng thái **`PARTIAL`** (toàn bộ kiểm thử chịu lỗi, retention, backup/restore drill, load test và log privacy trên Windows portable đã `PASS`; phần chạy `docker compose up` vẫn ở trạng thái **`BLOCKED`** do thiếu tính năng VirtualDisk/VHDX cho WSL2 trên bản Windows hiện tại).
