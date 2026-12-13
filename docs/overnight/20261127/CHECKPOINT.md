# Checkpoint Phiên Làm Việc Xuyên Đêm (`CHECKPOINT.md`)

- **Cập nhật lần cuối**: `2026-11-28T02:36:00+07:00` (`Asia/Ho_Chi_Minh`)
- **Deadline bất biến**: `2026-11-28T11:00:00+07:00`
- **Branch hiện tại**: `overnight/20261127-v30-overhaul` (`main` bảo toàn nguyên vẹn tại `e6c44ac`, baseline tại `c83b03e`, V30 tại `65fea61`)
- **Trạng thái phiên**: **`COMPLETED_AND_CERTIFIED_V31` (`16/16` task `V30-T00..V31-T15` đạt `DONE`, `16/16` `defense-preflight.ts` `PASS`, `10/10` Chrome Layout Gates `PASS`, `4/4` Independent Critics `PASS`)**
- **Cụm tiến trình nền đang chạy sống phục vụ kiểm tra ngay**:
  - `PostgreSQL :55432` + `Redis :16379` + `S3Proxy :4569` (`infra:portable`)
  - `Mailpit :1025 / :8025`
  - `Speech ASR :8001` (`phowhisper-base-vi-5stage-v3`, `warm: true`, 1-pass asymmetric Silero VAD)
  - `Hybrid 6-Head AI :8002` (`speakup-vi-10k-brain-v1` `00e24d3e...` + `gemini-3.5-flash-lite`)
  - `NestJS V31 API :4000` (`90` OpenAPI operations, SQL `O(1)` batching + 6 composite indexes)
  - `BullMQ Speech Worker` (`dev:worker`)
  - `Next.js V31 Production Web :3000` (`start:web`, `Light` & `adult-dark`, `camera=(self)`)
- **Bàn giao cuối phiên**: Xem chi tiết tại [HANDOFF_1100.md](HANDOFF_1100.md), [VERIFICATION_V31.md](VERIFICATION_V31.md), [v31-defense-preflight-report.json](evidence/v31-defense-preflight-report.json), [v31-full-sync-e2e-report.json](evidence/v31-full-sync-e2e-report.json), [v31-gpu-asr-and-brain-report.json](evidence/v31-gpu-asr-and-brain-report.json) và [Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx](../../thesis-report/Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx).
