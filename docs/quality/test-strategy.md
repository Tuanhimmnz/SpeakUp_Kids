# Chiến lược kiểm thử và bằng chứng

Checkpoint14/10 thêm seam public Practice controller:7 fake-adapter tests;7 session HTTP/DB/fake-provider scenarios;6 native AOSP36 emulator scenarios riêng. Android mic silence AAC/M4A qua queue/quality thật, không voice benchmark. scripts/android-smoke.mjs kiểm Home/force-stop orphan; không gọi Node fake network tests là native network proof. scripts/privacy-races.ts từ nay yêu cầu dừng main API4000 để không dispatcher tranh barrier. Evidence verification-oct14.json và android-smoke.json.

Bổ sung G4: exported buildProgressReport seam với5 literal-fixture tests (không model accuracy); HTTP /me/assignment/reviews/report với8 scenarios DB/storage thật và fake speech. Chromium /workspace1320/390 kiểm cấp/gỡ quyền, null denominator, revision UI, concurrent conflict và no-persistence. IANA PostgreSQL test ngày DST23/25 giờ; report không dùng latest100 denominator. Code-review refactor gộp effectiveObservation cho review và report để tránh policy drift. Worker thật phải dừng khi suites fake claim, giữ API/infra/web. Privacy runner cần API4000 dừng, giữ worker/speech. Startup transient trước lần rerun có RED riêng, chưa biết root cause lần đó; không ghi thành product defect đã fix.

Public seams đã được chọn theo yêu cầu auto triển khai: HTTP auth/child/session/attempt/upload/result/progress; Node-Python schema; normalization/evaluateTranscript exported function; speech HTTP decoder/quality; native lifecycle qua thiết bị. Không hỏi lặp confirm; ghi đây là điều chỉnh skill TDD theo yêu cầu. Tests đi qua seam, literal expected từ AC; không assertion tautology hoặc snapshot model transcript làm gold.

Checkpoint 12/10/2026 thêm CLI fixture seam: verify-only không download/ghi mới, source hash mismatch không bị ghi đè, output không thoát workspace. Đây là preparation cho real-model smoke, không dataset validation. Node unit13, Python audio5 và fixture CLI3 có expected red/green và final verification riêng. Traceability hiện tại ở traceability.md; các mục dự kiến trong bảng không tự thành PASS.

| Layer | Tests | Phân loại evidence |
|---|---|---|
| Unit behavior | NFC/dấu/null confidence/exact/review/progress denom0 | Không chứng minh model accuracy |
| Contract | Generated schema/OpenAPI enums/nullables/error maps/queue versions | Consumer drift detection |
| HTTP integration | ParentA/B scope, consent, idempotency conflict, queue recovery, revoke running | PostgreSQL/Redis/storage thật nếu runtime có |
| Speech quality | Silence/corrupt/codec/too long/clipped quiet; service errors | Fake provider explicit cho forced failure; decoder thật |
| Live integration | Có file audio có quyền -> Redis -> local ASR -> DB -> client poll | Real provider provenance; không thay ASR mock |
| Web E2E | Core guardian/child flow, keyboard controls, error recovery | Browser tests không là native tests |
| Native | Mic deny, call/background, navigation, offline, retry, restart, play/record conflict | Android real/manual checklist; iPhone riêng |
| Privacy | IDOR, removed assignment, revoke/deletion stale result, storage purge | Gate trước child pilot |
| Performance/ops | 50 active sessions với enqueue rate; inference1; P50/P95; cold/warm; queue down; restore | Không dùng fake timings để đạt speech SLA |

Browser evidence dùng actual Chromium mic permission denial và virtual microphone đọc adult WAV → MediaRecorder WebM/Opus, không stub getUserMedia. API/ASR thật; response-loss fault là proxy/route-control test-only. Session expiry setup dùng owned synthetic DB row rồi assert SESSION_CLOSED qua public API. Pagehide inject chỉ chứng minh handler, không native interruption. Privacy cleanup reintroduced-object case là late-storage-commit surrogate; chưa kill process thật. Raw storage/DB QA chỉ arrangement/probes cho invariant, không test implementation internals để thay public behavior.

TDD mỗi seam một tracer bullet: lưu red command/evidence, implement, green. Kiểm tra narrow trước full suite, typecheck thường xuyên. Fake được đặt tên và chỉ test failure, không demo AI. Lệnh future/test pending không được ghi “đã chạy”. Evidence record có date, command, exitCode, runtime/model/version/dataset/hash và untested scope. Điều kiện gate: P0/P1 được reviewer role xác minh bằng đọc/test; tool subagent lỗi thì giới hạn độc lập phải công bố.

Manual native checklist: trước/giữa/sau mỗi lỗi lấy attempt ID/state, screen recording không chứa child thật; deny permission -> help chứ không score; background/call -> stop/dispose; reopen -> query cùng attempt; offline -> retry same checksum; changed recording -> new key; logout/revoke -> purge local sensitive files. Chưa device evidence thì R-11 không DONE.

G5 backup/restore: export DB + private objects snapshot chỉ với test data; restore vào isolated target và kiểm tra access/idempotency; không restore dữ liệu đã có tombstone hoặc consent revoke. Không chạy destructive migrate trên DB user. Restore/rollback chưa test ghi NOT_VERIFIED.
