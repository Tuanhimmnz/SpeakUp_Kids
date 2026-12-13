# Thiết kế hệ thống và quyền dữ liệu

Nguồn ownership: modular monolith API; một Node queue worker; speech Python riêng. API và worker chạy hai process từ cùng package để giữ persistence/evaluation một nơi. Web/mobile chỉ là consumer. Không có worker recommendation riêng cho MVP; query rule từ lịch sử hợp lệ.

## Triển khai hiện tại và thiết kế đích

Ngày14/10/2026: sơ đồ mô tả **đích MVP**, không tự xác nhận mọi box/nhánh đã code. Task chuẩn ở ../plan/backlog.md; evidence/giới hạn ở ../project-status.md; Android/session mới ở ADR0004.

| Phần | G1 hiện có | Phần đích còn thiếu |
|---|---|---|
| Consumer | Next web MediaRecorder và Expo Android native AAC/M4A; same API, memory token/private cache/recovery | Physical mic/call/Bluetooth/native network/iOS chưa kiểm |
| Persistence | Prisma schema/migrations, snapshot/evaluation/speech JSON trong PracticeAttempt | Effective review history và audit workflow G4; không có bảng AutomaticEvaluation/AuditEvent riêng |
| Session | Một exercise/session; explicit complete/cancel/read, persisted expiry30min, quota close, upload/late-worker fence | Multi-exercise session tương lai; không mastery từ COMPLETED |
| Privacy | Revoke/delete logical fence, xóa speech/evaluation; object cleanup generation CAS + S3 HEAD404/recheck | Retention scheduler, purge metadata policy, backups/restore và forensic erasure chưa kiểm |
| Progress | Latest-100/current-epoch counts, rate null, no mastery | Metrics/timezone/denominator/reviews/recommendation G4 |
| Content/roles | Một bài seed hình tự tạo; đăng ký parent-only; assignment/review tables có sẵn | Audio mẫu, thư viện nội dung duyệt, specialist/admin routes chưa có |

## Sơ đồ kiến trúc

```mermaid
flowchart LR
 W[Next web] --> A[Nest API]
 M[Expo app] --> A
 A --> D[(PostgreSQL Prisma)]
 A --> S[(Private S3 adapter)]
 A --> Q[(Redis BullMQ)]
 Q --> N[Node worker]
 N --> D
 N --> S
 N --> P[FastAPI ASR local]
 P --> N
 N --> E[Backend evaluation module]
 E --> D
```

Canonical data implementation là ../../apps/api/prisma/schema.prisma và migrations. ERD dưới đây là conceptual đích; AutomaticEvaluation hiện nằm trong JSON PracticeAttempt, ReviewRevision/SpecialistAssignment mới có persistence chưa có workflow; AuditEvent chưa có trong schema. Sơ đồ không thay migration.

```mermaid
erDiagram
 User ||--o{ ChildProfile : owns
 ChildProfile ||--o{ ConsentEvent : records
 ChildProfile ||--o{ SpecialistAssignment : grants
 User ||--o{ SpecialistAssignment : receives
 ChildProfile ||--o{ PracticeSession : practices
 PracticeSession ||--o{ PracticeAttempt : contains
 Exercise ||--o{ PracticeAttempt : snapshots
 PracticeAttempt ||--o| AutomaticEvaluation : produces
 PracticeAttempt ||--o{ ReviewRevision : preserves
 User ||--o{ AuditEvent : acts
```

ChildProfile có dataEpoch, consentActive, deletedAt. Attempt giữ epoch, content snapshot, idempotencyKey, state, checksum, objectKey, leaseToken/expiry và result. Unique(childId,idempotencyKey), unique evaluation(attemptId). SpecialistAssignment kiểm ACTIVE ở mỗi request, không cache quyền vô hạn. ReviewRevision immutable, effective revision lấy bản hợp lệ mới nhất với optimistic concurrency. Admin quản lý Exercise, không có quyền child mặc định.

## State machine

Session đích: CREATED -> ACTIVE -> COMPLETED/CANCELLED/EXPIRED. Đóng session không xóa attempt đã có; cancel hủy pending job. G1 tạo ACTIVE trực tiếp, kiểm expiresAt khi tạo attempt và chuyển CANCELLED khi revoke; chưa có endpoint hoàn tất/hủy session hay dispatcher persist EXPIRED. Exercise exhaustion hiện đếm eligible+pending reservations, không đếm số lần worker deliver; lifecycle đầy đủ ở G2-03.

```mermaid
stateDiagram-v2
 [*] --> PENDING_UPLOAD
 PENDING_UPLOAD --> QUEUED: upload validated metadata/checksum
 PENDING_UPLOAD --> UPLOAD_FAILED: storage error
 UPLOAD_FAILED --> QUEUED: same logical upload retried
 QUEUED --> PROCESSING: claim lease + consent check
 PROCESSING --> COMPLETED: fenced result commit
 PROCESSING --> REJECTED: quality/no speech
 PROCESSING --> QUEUED: transient technical retry
 PROCESSING --> FAILED: retry budget exhausted
 PROCESSING --> TIMED_OUT: final timeout
 PENDING_UPLOAD --> EXPIRED: upload deadline
 QUEUED --> CANCELLED: cancel/revoke/delete
 PROCESSING --> CANCELLED: revoke/delete fence
 COMPLETED --> [*]
 REJECTED --> [*]
 FAILED --> [*]
 TIMED_OUT --> [*]
 CANCELLED --> [*]
 EXPIRED --> [*]
```

Web recording states: IDLE/PERMISSION_REQUEST/RECORDING/UPLOADING/WAITING/FEEDBACK/INTERRUPTED/ERROR. Không persist mic state như business state. Reconnect GET attempt, backoff 1–5s, tối đa 90s mỗi poll window, cho resume/manual retry cùng tab; không tạo attempt mới vì mất response. Token/audio/attempt recovery chỉ ở bộ nhớ, không localStorage; full tab restart recovery là việc G3/native chưa đạt. Visibility/pagehide/dispose stop tracks; test inject pagehide không là bằng chứng call/background trên thiết bị.

## Năm sequence bắt buộc

```mermaid
sequenceDiagram
 participant C as Client
 participant A as API
 participant D as DB
 participant Q as Queue
 participant N as Node worker
 participant P as Python
 C->>A: create session then attempt with idempotency key
 A->>D: transaction scope+consent+snapshot
 C->>A: PUT audio same attempt
 A->>D: commit checksum/objectKey + QUEUED
 A->>Q: deterministic job (outbox/reconcile recover failures)
 Q->>N: at-least-once delivery
 N->>D: claim epoch + lease
 N->>P: private bytes no target prompt
 P-->>N: transcript + quality + provenance
 N->>D: locked child + fenced finalize once
 C->>A: authenticated GET attempt
 A-->>C: COMPLETED and feedback TARGET_MATCHED/NEEDS_REVIEW
```

```mermaid
sequenceDiagram
 participant C as Client
 participant A as API/worker
 participant P as Python
 C->>A: actual quiet/bad audio
 A->>P: decode and quality gate
 P-->>A: TOO_QUIET/NO_SPEECH/INVALID_AUDIO
 A-->>C: REJECTED + RECORD_AGAIN, excluded metrics
 C->>A: new recording creates new attempt key
 Note over C,A: Transport retry uses old key; deliberate rerecord uses new key
```

```mermaid
sequenceDiagram
 participant N as Node worker
 participant P as Python
 participant D as DB
 participant C as Client
 N->>P: inference with deadline
 Note over N,P: Timeout aborts HTTP; inference may still run
 N->>D: HTTP error resets current lease, retry max 3 with backoff
 N->>D: final HTTP exhaustion TIMED_OUT/FAILED
 Note over N,D: Dispatcher expired processing lease -> FAILED/STALE_LEASE
 Note over N,D: Claim only replaces expired nonterminal lease before terminalization
 C->>D: via authorized API polling
 Note over N,D: Old lease token cannot commit after retry/cancel
```

```mermaid
sequenceDiagram
 participant C as App
 participant A as API
 C->>A: PUT upload key K
 A-->>C: response lost
 Note over C: Web retains attempt/key/audio in memory in same tab
 Note over C: Native secure restart persistence is target G3, not implemented
 C->>A: GET attempt on reconnect
 A-->>C: same state and ID
 C->>A: retransmit only if not confirmed, same bytes/key
 A-->>C: replay or 409 payload conflict
 Note over C,A: No new attempt or aggregate from transport replay
```

```mermaid
sequenceDiagram
 participant G as Guardian
 participant A as API
 participant D as DB
 participant S as Storage
 participant N as Worker
 G->>A: revoke consent/delete profile
 A->>D: lock child, increment epoch, tombstone/cancel
 A->>S: delete objects, record retryable cleanup
 N->>D: finalize old epoch/lease
 D-->>N: denied, discard transcript, no aggregate
 Note over A,S: Late upload fails metadata commit then orphan cleanup
 Note over N,D: No upsert/recreate profile from a queue result
```

## Concurrency và cleanup

Mọi consent change và claim/finalize khóa child row trong transaction. Lease token ngăn first delivery trả muộn ghi vào lease mới. DB là nguồn truth, Redis notification không quyết định completion. Sau upload: lưu metadata ở DB trước enqueue; dispatcher reconcile QUEUED job khi enqueue lỗi. Job giữ lại đủ TTL để chống duplicate nhưng DB uniqueness vẫn là lớp cuối. Query aggregates từ unique effective evaluation ở MVP, không cộng counter trên mỗi delivery. Snapshot target immutable theo attempt.

Audio lưu theo child ID/epoch/attempt/checksum/**uploadToken**. Mỗi lease sở hữu một object khác nhau; cleanup object của lease cũ không xóa bản thay thế. Confirm yêu cầu current epoch/token, PENDING_UPLOAD/UPLOAD_FAILED, uploadLeaseUntil90s và reservation deadline15min chưa hết; EXPIRED không quay lại QUEUED. Proxy kiểm consent trước và sau object put.

CleanupTask có unique objectKey và generation tăng khi rearm. Acknowledgment delete/HEAD404 phải CAS generation/completedAt để lần cleanup cũ không che lần rearm mới. Completed tombstone vẫn được recheck khi cũ hơn60s, batch20; không có cam kết purge SLA tối đa khi backlog/storage/Redis gặp lỗi. HEAD404 xác nhận vắng ở S3 API, không erasure từ đĩa/backup. Dispatcher hiện xử lý queue trước cleanup; lỗi Redis có thể trì hoãn cleanup và cần kiểm resilience G5.

Delete/revoke logical block ngay; G1 xóa speech/evaluation và nickname/ageBand khi delete, không khẳng định metadata/audit/backup đã purge hoàn toàn. Regrant tăng epoch và không khôi phục attempt cũ. Retention N ngày cần owner duyệt; biến AUDIO_RETENTION_DAYS chưa có scheduler. Chính sách xóa aggregates/metadata đầy đủ là G2-02/G5-02, không giữ vì giả định de-identify.

## Bổ sung G4 local

ADR0005 chốt immutable review, assignment child-lock và report query từ effective revision. API mới /me, assignments, reviews và /report; canonical schemas/OpenAPI22 operations. Web /workspace dành cho guardian/specialist; Android0.3.0 guardian dùng report14 ngày. Review chỉ transcript/mục tiêu, chưa protected audio playback. Revoke còn xóa ReviewRevision reasons và tắt assignment; không suy metadata/backup erasure. Không migration mới.

## Threat model tối thiểu

| Threat | Kiểm soát và test |
|---|---|
| IDOR child/attempt/audio | Auth + guardian ownership/assignment trên mọi path; negative parent B test |
| Gỡ specialist nhưng token còn valid | Query ACTIVE assignment từng request; revoke test |
| Upload format/size bomb | 4 MiB cap, decode limit15s, inspect codec, time limit; malformed fixture |
| Queue replay/stale result | Epoch + lease + DB uniqueness + fenced transaction; duplicate/revoke integration |
| Audio/transcript lộ log | Log correlation IDs/status/latency chỉ; không request body, token hoặc signed URL |
| Guess object key | Bucket private, không public static mount; auth proxy đọc |
| Retry storm | Backoff, max3 deliveries, global inference1, pending cap; queue down test |
| Test-provider vào demo | Explicit test-only config, provenance fixture/fake và real-model smoke riêng |

Chính sách xóa/retention là thiết kế kỹ thuật, không xác nhận tuân thủ pháp luật. Native device, production TLS/encryption và restore phải có bằng chứng riêng. Các nhánh chưa code được liệt kê ở status, không bị sơ đồ che giấu.
