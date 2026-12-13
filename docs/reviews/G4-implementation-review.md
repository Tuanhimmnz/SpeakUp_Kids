# Review G4 và APK 0.3.0

Ngày14/10/2026. Baseline là checkpoint G2-G3/source manifests và spec G4-01/G4-03, không git commit vì root chưa có Git. Subagent sidecar bị lỗi Unknown model ngol; integrator review Standards rồi Spec tuần tự, **không độc lập**. Không commit/publish hoặc sửa BONG.

## Standards

- Finding P1: read scope hai bước không giữ row lock có thể chồng revoke/assignment. Đã chuyển getAttempt, report, review vào transaction cùng child row; assignment/consent cũng khóa row. HTTP tests removed-assignment và concurrent revision/unassignment đã chạy. Request serialize trước revoke có thể trả dữ liệu đã được cấp; không hứa thu hồi bytes người dùng đã nhận.
- Finding P1: role chỉ dựa JWT hoặc specialist tự claim gây escalation. Role đọc database và guardian-only assignment; registration strict không có role, specialist không tạo child; CLI local có cờ confirm và từ chối chuyển guardian có child. Tests public negative PASS. CLI provision fixture không phải public endpoint.
- Finding P1: reason/audit vẫn nhạy cảm sau consent revoke. Revoke xóa ReviewRevision reasons cùng speech/evaluation và tắt assignments. Regrant không tự hồi dữ liệu/quyền. Chưa chứng minh metadata/backup physical erasure; G2-02 vẫn PARTIAL.
- Finding P2: duplicate usable/effective rules giữa review và report dễ drift. Gộp effectiveObservation trong progress.ts, giữ buildProgressReport public seam; unit/HTTP regression sau refactor. Không làm schema/lockfile surgery.
- Finding P2: Intl nhận timezone offset dù contract cần named IANA; có test RED + patch validation, PostgreSQL DST23/25h test PASS. Cache-Control:no-store và portal generation fencing không cho response cũ cập nhật view sau logout/selection/background.
- Runtime/privacy lần đầu API QA chưa ready trước deadline, không đủ log để biết root cause; RED giữ privacy-g4-startup-red.json. Thêm startup log local và rerun cùng assertion đạt4 cases gồm91s lease. Không ghi thành root cause đã sửa hoặc bỏ assertion. Residual: cold-start variance chưa benchmark.

## Spec

- G4-01: /report effective numerator/denominator/null, local window, version separation, first eligible/retry, criteria14 ngày và history dùng latest review. Không truncate100 trước aggregate. Cohort session-created/current epoch và cap1000 được ghi contract/ADR. Unit literals và HTTP real PostgreSQL DST có bằng chứng; web và Android0.3.0 hiển thị report thật.
- G4-03: guardian assignment; database role SPECIALIST, revisions immutable theo số tiếp theo/replay cùng actor, no-lost-update409, preserved automatic result, permission revoke race và epoch fence. Portal UI ghi review, stale conflict xóa editor; negative guardian/self assignment/old epoch đạt.
- Missing P1 cho full G4 gate: protected audio listening chưa có. UI/README nói metadata-only; không có human specialist listening acceptance. Không tính fake decisions là gold label và không đánh giá giọng trẻ. G4-03 PARTIAL, không full-R10 PASS.
- Missing P1 cho full product: adherence/schedule và full completion exclusions, recommendation/plan/pin, content-admin/approved media; không fake routes/mock dashboards để nhận đạt. G4-01 PARTIAL; G4-02/G4-04 chưa hoàn tất.
- Android0.3.0:6 emulator scenes PASS; báo cáo sau native M4A silence trả null mẫu số; mic background/force-stop vẫn fail-closed. Native silence14.08s và actual ASR adult English regression là loại evidence khác; không physical/Vietnamese child/accuracy/clinical claim.
- Public security gate còn npm advisories và signing Android Debug/local HTTP, chưa pilot/production. Independent review NOT_VERIFIED.

## Evidence và cổng

specialist-review.json8 HTTP scenarios, workspace-web.json browser desktop/mobile/editor, progress.test.ts5 unit behaviors, android-smoke.json6 actual emulator scenes, session-lifecycle.json7 scenarios, privacy-races.json4 real-storage/ASR scenarios. verification-oct14.json ghi actual command/exit; android-signature-v030.json ghi signature/doctor. Screenshots reviewed không bị nhầm historical failure. G4 gate chưa complete vì missing listening/remaining scope, dù implemented local seams PASS.
