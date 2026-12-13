# Rà soát Giai đoạn P2 — Quản trị nội dung, Phát lại Audio có kiểm soát & Adherence (`G4-01`, `G4-03`, `G4-04`)

- **Ngày thực hiện**: `2026-10-23`
- **Phạm vi**: `G2-01` (mở rộng), `G4-01` (Adherence theo lịch & loại trừ phiên lỗi kỹ thuật), `G4-03` (Luồng phát lại audio có kiểm soát qua proxy cho Chuyên viên & Phụ huynh), `G4-04` (Quy trình biên tập và phê duyệt bài tập tiếng Việt).
- **Hình thức rà soát**: Tự rà soát tuần tự (Sequential Self-Review) kèm kiểm thử hợp đồng, unit test và live HTTP/Chromium smoke.

---

## 1. Checklist rà soát P2

| Hạng mục kiểm tra | Trạng thái | Bằng chứng |
|---|---|---|
| Chuẩn hóa tiếng Việt NFC, giữ nguyên dấu thanh và từ chối bài thiếu ký tự chữ tiếng Việt trong `AdminExerciseInput` | **PASS** | [index.ts](../../packages/contracts/src/index.ts), [contracts.test.ts](../../packages/contracts/test/contracts.test.ts) |
| Kiểm tra magic-bytes và tồn tại tệp media (`promptImage` cho `PICTURE_NAMING`, `modelAudio` cho `LISTEN_REPEAT`), chống path traversal | **PASS** | [content-media.ts](../../apps/api/src/content-media.ts), [content-admin.test.ts](../../apps/api/test/content-admin.test.ts) |
| Vai trò `ADMIN` qua CLI (`npm run admin:role -- --role ADMIN --confirm-local-role-change`), không có route tự nâng quyền công khai | **PASS** | [set-user-role.ts](../../scripts/set-user-role.ts), [platform.ts](../../apps/api/src/platform.ts) |
| Proxy phát lại âm thanh `GET /v1/attempts/:id/audio` dưới khóa dòng `ChildProfile FOR UPDATE`, kiểm tra `consentActive`, `dataEpoch`, `SpecialistAssignment ACTIVE`, ghi `AuditEvent` (`ATTEMPT_AUDIO_PLAYBACK`) và trả `Cache-Control: no-store, private, max-age=0` | **PASS** | [platform.ts](../../apps/api/src/platform.ts), [http.ts](../../apps/api/src/http.ts), [specialist-review.json](../evidence/specialist-review.json) |
| Giao diện Web `/workspace` thu hồi `Blob` URL (`URL.revokeObjectURL`) khi đổi lượt, ẩn tab hoặc đăng xuất; giao diện `/` khóa nút ghi âm khi đang phát âm thanh mẫu `LISTEN_REPEAT` | **PASS** | [page.tsx](../../apps/web/app/workspace/page.tsx), [page.tsx](../../apps/web/app/page.tsx), [workspace-web.json](../evidence/workspace-web.json) |
| Tính toán `adherence` khi kế hoạch có `targetSessionsPerWeek` và loại trừ phiên chỉ có lỗi kỹ thuật (`outageExcludedSessions`) khỏi mẫu số `sessionCompletion` | **PASS** | [progress.ts](../../apps/api/src/progress.ts), [progress.test.ts](../../apps/api/test/progress.test.ts) |

---

## 2. Kết luận

- Các mục `G4-01`, `G4-03` và `G4-04` đạt trạng thái **`VERIFIED_LOCAL`** trên môi trường Windows portable (PostgreSQL 17, Redis 7.4, S3Proxy, Chromium).
- **Giới hạn trung thực**: Số liệu `adherence` và `sessionCompletion` là phép tính kỹ thuật (`calibrated: false`), không phải chuẩn lâm sàng.
