# Chính sách lưu trữ theo hạn định (Retention), Sao lưu (Backup) và Khôi phục chống hồi sinh (Post-Restore Purge)

Tài liệu này quy định kiến trúc kỹ thuật cho nhiệm vụ `G2-02` (Deletion, Retention & Cleanup Races) và `G5-02` (Recovery, Backup & Security) của hệ thống SpeakUp Kids, đối chiếu trực tiếp với yêu cầu `R-02` và `R-13` trong [Đề cương triển khai v2](../proposal/SpeakUp_Kids_Proposal_v2.md), [Thiết kế hệ thống](system-design.md), [Hợp đồng tích hợp](../contracts/integration.md) và [Bảng trạng thái Backlog](../plan/backlog.md).

---

## 1. Chính sách lưu trữ theo `AUDIO_RETENTION_DAYS`

Biến môi trường `AUDIO_RETENTION_DAYS` (mặc định **30 ngày**, cấu hình tối thiểu `>= 1` trong môi trường kiểm thử) xác định thời gian lưu giữ tối đa đối với bản ghi âm gốc, kết quả nhận dạng giọng nói và dữ liệu đánh giá chi tiết của một lượt luyện (`PracticeAttempt`) tính từ thời điểm tạo (`createdAt`).

### 1.1. Ma trận vòng đời dữ liệu theo sự kiện

| Thành phần dữ liệu | Khi đang trong hạn (`< AUDIO_RETENTION_DAYS`) và `consentActive = true` | Khi quá hạn lưu trữ (`>= AUDIO_RETENTION_DAYS`) | Khi thu hồi đồng ý (`PUT /v1/children/:id/consent` với `granted = false`) | Khi xóa hồ sơ (`DELETE /v1/children/:id`) |
|---|---|---|---|---|
| **Object âm thanh trên S3** (`childId/dataEpoch/attemptId/checksum/uploadToken`) | Lưu riêng tư trong bucket nội bộ; chỉ đọc qua proxy có xác thực. | Xếp lịch `CleanupTask` (tăng `generation`), gọi `DeleteObject` và xác minh `HEAD 404`. | Xếp lịch `CleanupTask` ngay lập tức dưới khóa dòng hồ sơ; xác minh `HEAD 404`. | Xếp lịch `CleanupTask` ngay lập tức cho mọi attempt của hồ sơ; xác minh `HEAD 404`. |
| **Đầu ra ASR thô (`PracticeAttempt.speech`)** | Giữ JSON gồm `transcript`, `quality`, `provenance`, `rawSignals`. | Đặt về `NULL` (`Prisma.DbNull`). | Đặt về `NULL` (`Prisma.DbNull`) ngay trong giao dịch thu hồi. | Đặt về `NULL` (`Prisma.DbNull`). |
| **Kết quả tự động (`PracticeAttempt.evaluation`)** | Giữ JSON `transcript-exact-v1` (có `transcript`, `normalizedTranscript`, `feedbackCode`, `eligible`). | Xóa trường văn bản `transcript` và `normalizedTranscript` (hoặc đặt `evaluation = DbNull` khi thu hồi/xóa); chỉ giữ trạng thái kỹ thuật đã ẩn danh nếu còn trong epoch. | Đặt về `NULL` (`Prisma.DbNull`). | Đặt về `NULL` (`Prisma.DbNull`). |
| **Metadata lưu trữ trên Attempt** (`objectKey`, `checksum`, `mimeType`, `byteSize`, `uploadToken`, `leaseToken`) | Giữ phục vụ kiểm tra idempotency, đối chiếu SHA-256 và dọn dẹp. | Sau khi `CleanupTask` đã được xác nhận `HEAD 404`, xóa trắng `objectKey = null`, `checksum = null`, `mimeType = null`, `byteSize = null`, `uploadToken = null`, `leaseToken = null`. | Cắt ngay `uploadToken = null`, `leaseToken = null`; xóa metadata file sau khi `CleanupTask` hoàn tất. | Cắt ngay token; xóa metadata file sau khi `CleanupTask` hoàn tất. |
| **Nhận xét chuyên viên (`ReviewRevision`)** | Giữ đầy đủ `decision`, `reason` (10–500 ký tự), `actorId`, `revision`. | Xóa chuỗi văn bản tự do `reason` (đặt về chuỗi rỗng/ẩn danh hoặc xóa bản ghi chi tiết quá hạn theo cửa sổ báo cáo). | Xóa toàn bộ `ReviewRevision` của hồ sơ (`deleteMany`). | Xóa toàn bộ `ReviewRevision` của hồ sơ (`deleteMany`). |
| **Kế hoạch luyện tập (`PracticePlanRevision`)** | Giữ lịch sử revision trong `dataEpoch` hiện hành. | Giữ bản kế hoạch hiện hành của `dataEpoch` đang hoạt động; dọn các revision thuộc epoch cũ. | Xóa toàn bộ `PracticePlanRevision` của hồ sơ (`deleteMany`). | Xóa toàn bộ `PracticePlanRevision` của hồ sơ (`deleteMany`). |
| **Hồ sơ trẻ (`ChildProfile`) & Sự kiện đồng ý (`ConsentEvent`)** | Giữ `nickname`, `ageBand`, `consentActive = true`, `dataEpoch`. | Không đổi nếu hồ sơ vẫn hoạt động. | Tăng `dataEpoch = dataEpoch + 1`, `consentActive = false`, tắt toàn bộ `SpecialistAssignment` (`active = false`). | Tăng `dataEpoch = dataEpoch + 1`, `consentActive = false`, `deletedAt = now()`, ghi đè `nickname = 'deleted'`, `ageBand = 'removed'`. |

### 1.2. Cơ chế Bộ lập lịch Retention Idempotent (Retention Scheduler)

Để ngăn nhiều tiến trình hoặc nhiều chu kỳ điều phối (`dispatch()`) chạy chồng lấn khi quét dữ liệu quá hạn, bộ lập lịch retention tuân thủ hai tầng khóa:

1. **Khóa tư vấn cấp giao dịch cho bộ lập lịch (`pg_try_advisory_xact_lock(4902)`)**:
   - Trong mỗi chu kỳ điều phối, tiến trình gọi `SELECT pg_try_advisory_xact_lock(4902)`.
   - Khóa `4902` tách biệt hoàn toàn với khóa `4901` (`pg_advisory_xact_lock(4901)`) đang dùng cho hàng đợi `QUEUE_BUSY` khi xác nhận upload.
   - Nếu một tiến trình khác đang giữ khóa `4902`, lời gọi trả về `false` và chu kỳ hiện tại bỏ qua bước quét retention mà không gây nghẽn (non-blocking).
2. **Khóa dòng hồ sơ trẻ (`SELECT id FROM "ChildProfile" WHERE id = $1::uuid FOR UPDATE`)**:
   - Với mỗi lô (bounded batch, tối đa 20 bản ghi mỗi nhịp) các `PracticeAttempt` có `createdAt < now() - AUDIO_RETENTION_DAYS * interval '1 day'`, bộ lập lịch gom nhóm theo `childId` và khóa dòng `ChildProfile FOR UPDATE` trước khi cập nhật.
   - Việc khóa dòng `ChildProfile` đảm bảo tính tuần tự tuyệt đối với các thao tác `consent()`, `upload()`, `claim()`, `finalize()`, `reviews()` và `practicePlan()`.
   - Nếu attempt còn `objectKey`, hệ thống gọi `scheduleCleanup(transaction, attempt.objectKey)` (tăng `generation` trong bảng `CleanupTask`), xóa `speech`, làm sạch metadata nhạy cảm và chuyển các attempt chưa kết thúc sang trạng thái kết thúc an toàn (`EXPIRED` hoặc `CANCELLED`).

```mermaid
sequenceDiagram
    participant D as Dispatcher (Timer)
    participant DB as PostgreSQL (Prisma)
    participant S3 as Private S3 Adapter

    D->>DB: BEGIN + SELECT pg_try_advisory_xact_lock(4902)
    alt Đã có tiến trình khác giữ khóa 4902
        DB-->>D: false (bỏ qua nhịp này)
    else Giữ khóa 4902 thành công
        D->>DB: Tìm batch <= 20 PracticeAttempt có createdAt <= cutoffUtc
        loop Theo từng childId trong batch
            D->>DB: SELECT id FROM "ChildProfile" WHERE id = childId FOR UPDATE
            D->>DB: Upsert CleanupTask (generation + 1) cho từng objectKey
            D->>DB: Xóa speech/transcript, xóa uploadToken/leaseToken
        end
        D->>DB: COMMIT
    end
    D->>DB: Quét CleanupTask (completedAt IS NULL hoặc cần recheck > 60s)
    loop Từng CleanupTask (batch <= 20)
        D->>S3: DeleteObject(Bucket, objectKey)
        D->>S3: HeadObject(Bucket, objectKey)
        S3-->>D: HTTP 404 NotFound
        D->>DB: UPDATE CleanupTask SET completedAt = now() WHERE id = ... AND generation = ...
    end
```

---

## 2. Chính sách Sao lưu (Backup Policy)

### 2.1. Phạm vi và công cụ sao lưu trên môi trường Local Portable
Trên môi trường Windows Portable phục vụ phát triển và kiểm thử đồ án (PostgreSQL 17.11 tại `127.0.0.1:55432`, S3Proxy tại `127.0.0.1:4569`):
- **Công cụ**: Sử dụng `.local/portable/pgsql/bin/pg_dump.exe` với định dạng tùy chỉnh nén (`-Fc`, `--no-owner`, `--no-acl`).
- **Đường dẫn lưu trữ**: Chỉ lưu tại thư mục cục bộ `.cache/backups/` (ví dụ: `.cache/backups/speakup-local-YYYYMMDD-HHmmss.dump`). Thư mục `.cache/` đã nằm trong `.gitignore` và bị chặn bởi `scripts/prepush-check.mjs`, đảm bảo file sao lưu không bao giờ bị đẩy lên GitHub.
- **Dữ liệu cho phép trong bản sao lưu local**: Chỉ chứa dữ liệu kiểm thử tổng hợp (`synthetic test profiles`) hoặc bản ghi âm giọng người lớn phục vụ smoke test. Tuyệt đối không chứa dữ liệu trẻ em thật.

### 2.2. Phân tách giới hạn giữa Local Demo và Production

> [!WARNING]
> **Giới hạn bảo mật bản sao lưu (`local-only unencrypted dump`)**:
> File `.dump` sinh ra bởi `pg_dump -Fc` trong `.cache/backups/` trên máy cá nhân là **bản sao lưu cục bộ chưa mã hóa ở tầng lưu trữ (unencrypted local dump)**, chỉ được bảo vệ bởi quyền truy cập tài khoản hệ điều hành Windows của người thực hiện đồ án.
>
> Trong môi trường **Production thực tế** (ngoài phạm vi triển khai của đồ án này), bản sao lưu bắt buộc phải:
> 1. Mã hóa đầu-cuối (client-side hoặc KMS envelope encryption như `AES-256-GCM` / AWS KMS) trước khi ghi xuống đĩa hoặc đẩy lên kho lưu trữ lạnh.
> 2. Có vòng đời tự động hết hạn (backup TTL ngắn hơn hoặc bằng `AUDIO_RETENTION_DAYS`) và tách quyền khóa giải mã khỏi quản trị viên cơ sở dữ liệu thông thường.

---

## 3. Quy trình Khôi phục và Chống hồi sinh dữ liệu (Post-Restore Reconciliation & Purge)

Một rủi ro cốt lõi của mọi hệ thống có yêu cầu xóa dữ liệu và thu hồi đồng ý (`R-02`) là **hồi sinh dữ liệu đã xóa sau khi khôi phục từ bản sao lưu cũ (Backup Resurrection)**:
- Giả sử bản sao lưu `B` được chụp tại thời điểm $T_1$ (khi hồ sơ trẻ `C` đang có `consentActive = true`, `dataEpoch = 1` và có các bản ghi âm/transcript).
- Tại thời điểm $T_2 > T_1$, phụ huynh thu hồi đồng ý (`dataEpoch = 2`) hoặc xóa hồ sơ (`deletedAt != null`).
- Tại thời điểm $T_3 > T_2$, hệ thống gặp sự cố và quản trị viên khôi phục (`pg_restore`) bản sao lưu `B` từ thời điểm $T_1$. Nếu mở cổng HTTP hoặc bật worker ngay lập tức, hồ sơ `C` sẽ bị "hồi sinh" trái phép về trạng thái $T_1$!

### 3.1. Sổ cái Tombstone bền vững (Durable Tombstone Ledger)
Để chặn đứng hiện tượng hồi sinh sau khôi phục, hệ thống duy trì nguồn đối chiếu trạng thái thu hồi/xóa độc lập với dữ liệu bài luyện thông thường (**Tombstone & Epoch Ledger**):
- Mỗi sự kiện thu hồi đồng ý (`granted = false`) hoặc xóa hồ sơ (`DELETE /v1/children/:id`) tạo ra dấu vết bền vững gồm: `childId`, `maxDataEpoch`, trạng thái `revokedOrDeleted`, danh sách `objectKey` trong `CleanupTask` (với `generation` tăng đơn điệu) và bản ghi `ConsentEvent`.
- Khi thực hiện diễn tập khôi phục (Restore Drill), sổ cái Tombstone mới nhất (hoặc tệp nhật ký tombstone xuất riêng trước khi bảo trì) được nạp vào bước đối chiếu bắt buộc trước khi mở lưu lượng truy cập.

### 3.2. Quy trình 5 bước Khôi phục cô lập (Isolated Restore & Purge Drill)

```mermaid
flowchart TD
    A["1. Cô lập dịch vụ: Dừng API HTTP & Queue Worker"] --> B["2. Khôi phục vào DB cô lập: pg_restore --clean --if-exists -d speakup_restore_drill"]
    B --> C["3. Chạy Post-Restore Reconciliation & Purge với Tombstone Ledger + Cutoff Retention"]
    C --> D["4. Xác minh tự động: Deleted/Revoked = 0 transcript/speech, S3 HEAD 404"]
    D --> E["5. Mở lại cổng API & Worker sau khi kiểm tra PASS"]
```

1. **Bước 1 — Cô lập lưu lượng (Traffic Isolation)**:
   - Không mở cổng HTTP (`4000`) và không chạy `worker.ts` trên cơ sở dữ liệu đang khôi phục.
2. **Bước 2 — Khôi phục vào cơ sở dữ liệu cô lập (`pg_restore`)**:
   - Tuyệt đối không chạy lệnh hủy diệt trên DB người dùng. Tạo hoặc sử dụng schema/database đích cô lập (ví dụ `speakup_restore_drill`) trên cùng cụm PostgreSQL portable (`127.0.0.1:55432`) và chạy `pg_restore --clean --if-exists --no-owner --no-acl -d <target_db> <dump_file>`.
3. **Bước 3 — Đối chiếu Sổ cái Tombstone & Quét Retention (Post-Restore Purge)**:
   - Áp dụng lại toàn bộ sự kiện trong **Tombstone Ledger** có `dataEpoch` cao hơn hoặc có cờ `deletedAt` phát sinh sau thời điểm chụp backup:
     - Nâng `ChildProfile.dataEpoch` lên mức tối thiểu bằng `maxDataEpoch` trong sổ cái; nếu hồ sơ đã bị xóa, đặt `consentActive = false`, `deletedAt = ledger.deletedAt`, `nickname = 'deleted'`, `ageBand = 'removed'`.
     - Với mọi hồ sơ có `consentActive = false`, `deletedAt IS NOT NULL` hoặc `PracticeAttempt.dataEpoch < ChildProfile.dataEpoch`: xóa sạch `speech = NULL`, `evaluation = NULL`, xóa `ReviewRevision` và `PracticePlanRevision`, tắt `SpecialistAssignment`, hủy các phiên `ACTIVE` và xếp lịch `CleanupTask` cho mọi `objectKey`.
   - Chạy ngay một lượt quét `AUDIO_RETENTION_DAYS` để làm sạch mọi attempt đã quá hạn trong thời gian hệ thống ngừng hoạt động.
4. **Bước 4 — Dọn kho lưu trữ S3 và Xác minh `HEAD 404`**:
   - Thực thi toàn bộ `CleanupTask` chưa hoàn tất (`DeleteObject` + `HeadObject` trả về `404`), sau đó xóa trắng các cột metadata (`objectKey`, `checksum`, `mimeType`, `byteSize`, `uploadToken`, `leaseToken`) trên bảng `PracticeAttempt`.
5. **Bước 5 — Kiểm tra bất biến (Post-Restore Invariant Check) trước khi mở cổng**:
   - Chạy truy vấn kiểm chứng: không còn bất kỳ dòng `PracticeAttempt` nào thuộc hồ sơ đã thu hồi/xóa hoặc quá hạn mà còn giữ `speech IS NOT NULL`, `evaluation IS NOT NULL` hay `objectKey IS NOT NULL`.
   - Chỉ khi kiểm tra trả về `0` vi phạm, tiến trình API và Worker mới được phép kết nối.

---

## 4. Giới hạn kỹ thuật trung thực (Honest Technical Limitations)

Để đảm bảo tính minh bạch học thuật khi bảo vệ đồ án (xem thêm [Ma trận giới hạn](../defense/limitations-matrix.md) và [Truy vết yêu cầu](../quality/traceability.md)):

1. **Xóa mức API/Logic so với Xóa vật lý cấp độ pháp y (API/Logical Absence vs. Forensic Disk Erasure)**:
   - Khi hệ thống thực thi `DeleteObjectCommand` và xác nhận `HeadObjectCommand` trả về mã lỗi HTTP `404` trên S3Proxy (hoặc S3 tương thích), cùng với lệnh `UPDATE` / `DELETE` trên PostgreSQL, điều đó **chứng minh dữ liệu không còn truy cập được qua tầng ứng dụng, API lưu trữ và truy vấn SQL**.
   - Cơ chế này **không phải là forensic disk erasure** (ghi đè nhiều lớp trên khối đĩa vật lý SSD/NVMe, xóa bộ nhớ đệm filesystem của Windows, hoặc hủy tức thời các trang dữ liệu cũ trong PostgreSQL WAL/dead tuples trước khi `VACUUM FULL`).
2. **Độ trễ dọn dẹp khi hạ tầng gặp sự cố (No Hard Real-Time Purge SLA under Outage)**:
   - Khi người giám hộ thu hồi đồng ý hoặc xóa hồ sơ, quyền truy cập qua API bị **chặn tức thì (synchronous logical fence)** nhờ khóa `ChildProfile FOR UPDATE` và tăng `dataEpoch`; phản hồi API trả về `cleanup: "PENDING_VERIFICATION"`.
   - Tuy nhiên, việc xóa object thực tế trên S3 và kiểm tra lại sau 60 giây (`recheck`) phụ thuộc vào vòng lặp `dispatch()`. Nếu S3Proxy hoặc dịch vụ lưu trữ đang ngừng hoạt động, tác vụ `CleanupTask` được giữ bền vững trong PostgreSQL để thử lại khi dịch vụ sống lại, không cam kết SLA xóa vật lý theo mili-giây trong lúc mất kết nối lưu trữ.
3. **Phạm vi kiểm chứng hiện tại**:
   - Các kịch bản race khi thu hồi consent, upload muộn, worker trả kết quả muộn và tái xuất hiện object muộn đã được kiểm chứng tự động trong [privacy-races.json](../evidence/privacy-races.json).
   - Kịch bản diễn tập `pg_dump` / `pg_restore` kèm Post-Restore Purge chỉ thực hiện trên dữ liệu kiểm thử tổng hợp tại môi trường Windows Portable cục bộ.
