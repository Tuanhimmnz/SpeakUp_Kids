# Đề xuất tính năng bổ sung và cách kiểm thử

Lập ngày 23/10/2026 bởi phiên review (Antigravity thứ hai). Đây là **đề xuất**, chưa phải quyết định: chưa task nào được thêm vào [backlog.md](backlog.md). Người dùng chốt xong thì integrator mới cập nhật backlog, contracts và schema.

Nguồn đã đối chiếu:
- [SpeakUp_Kids_Proposal_v2.md](../proposal/SpeakUp_Kids_Proposal_v2.md) §2 (MUST/SHOULD/FUTURE) và §4 (R-01…R-15);
- [metrics.md](../architecture/metrics.md);
- [test-strategy.md](../quality/test-strategy.md) và [traceability.md](../quality/traceability.md);
- [completion-plan.md](completion-plan.md);
- [schema.prisma](../../apps/api/prisma/schema.prisma) (đọc lúc 15:49).

## 0. Nguyên tắc lọc

Một tính năng chỉ được đề xuất khi thỏa **cả bốn** điều kiện:
1. Lấp một khoảng trống AC đang PARTIAL/TODO, hoặc nằm trong mục SHOULD của đề cương.
2. Không chẩn đoán, không chấm phát âm, không hiển thị phần trăm phát âm, không gọi LLM để tạo KPI.
3. Không đưa audio hoặc định danh trẻ ra ngoài máy.
4. Có cách kiểm thử ghi được đúng loại bằng chứng: fake-provider test, real-model smoke, native-silence/emulator, child-data benchmark.

Đề cương §2 **đã loại** các mục sau, nên tài liệu này không đề xuất lại: badges/streak, import nội dung hàng loạt, chatbot/RAG/LLM summary, chấm âm vị/acoustic, bảng xếp hạng, video, nhiều ngôn ngữ, offline ASR, publish lên store.

## 1. Khoảng trống hiện tại có bằng chứng

| Khoảng trống | Bằng chứng | Requirement |
|---|---|---|
| Không có model lịch luyện, nên chưa tính được metric Adherence | `schema.prisma` không có model schedule; metrics.md dòng Adherence; traceability R-08 "adherence chưa có" | R-08 |
| `Exercise` chỉ có `approved`/`enabled`, chưa có license, người duyệt, thời điểm duyệt, lịch sử version | `schema.prisma` L72–87; backlog G4-04 TODO | R-03, R-12 |
| Không có bảng audit cho thao tác quản trị/consent/xóa (chỉ `ConsentEvent` và `ReviewRevision`) | `schema.prisma` L51–60, L149–159 | R-01, R-02, R-12 |
| Specialist chỉ xem metadata, chưa nghe được audio có bảo vệ | backlog G4-03; traceability R-10 | R-10 |
| Retention, purge metadata và backup chưa có | backlog G2-02 PARTIAL, G5-02 TODO | R-02, R-13 |
| Completion rate chưa loại phiên lỗi hệ thống theo rule có nhãn | metrics.md L3, L15 | R-08 |
| Chưa có benchmark WER/CER tiếng Việt | traceability R-14 | R-14 |

## 2. Danh sách tính năng đề xuất

Mức ưu tiên: **A** = đóng khoảng trống MUST, nên làm trước bảo vệ; **B** = SHOULD trong đề cương; **C** = hỗ trợ demo/vận hành, làm khi còn thời gian.

### A1. Lịch luyện và Adherence
- **Giá trị:** người lớn đặt lịch (ví dụ thứ 2/4/6, 10 phút). Report có Adherence đúng định nghĩa: phiên hoàn thành theo lịch / số phiên theo lịch đã đến hạn.
- **Phạm vi:**
  - model `PracticeSchedule`: childId, dataEpoch, revision, rule hằng tuần, IANA timezone, actorId;
  - liên kết phiên với lịch khi phiên bắt đầu trong khung giờ đã đặt;
  - phiên ad hoc không cộng vào tử số.
- **Edge case bắt buộc:** chưa có lịch → `null`; đổi lịch giữa kỳ; ngày chuyển DST (IANA, không cộng +7 giờ); revoke/xóa → epoch mới, lịch cũ không còn hiệu lực; specialist hết assignment không sửa được lịch.
- **Test:**
  - unit: hàm tính tử số/mẫu số với fixture cố định (literal expected);
  - HTTP + PostgreSQL thật: parent A/B scope, `FOR UPDATE` khi sửa, conflict revision;
  - web: hiển thị "chưa có lịch" thay vì 0%.
- **Phụ thuộc:** integrator sửa schema và contracts. Migration chỉ thêm bảng, không reset.
- **Ước lượng:** 2–3 ngày công. Chèn vào P2 cùng G4-01.

### A2. Quản trị nội dung có license và lịch sử version (G4-04)
- **Giá trị:** đáp ứng R-12. Bài chỉ tạo phiên khi đã duyệt và media có license hợp lệ.
- **Phạm vi:**
  - thêm vào `Exercise`/media: `licenseId`, `source`, `approvedBy`, `approvedAt`;
  - bảng `ExerciseVersion` bất biến, để bản sửa không làm đổi snapshot của phiên cũ;
  - form admin tối thiểu, không CMS.
- **Edge case:** đáp án giữ dấu (không chấp nhận "meo" cho "mèo"); NFC; trùng accepted answer; media thiếu license → không duyệt được; admin không xem được audio trẻ.
- **Test:**
  - unit: validate đáp án (NFC, dấu, rỗng, trùng);
  - HTTP: role ADMIN/PARENT/SPECIALIST; phiên đang chạy giữ snapshot cũ sau khi sửa bài;
  - web E2E (playwright-core đã có): luồng duyệt và từ chối.
- **Ước lượng:** 3–4 ngày công. Đã nằm trong P2.

### A3. Nghe lại audio có bảo vệ cho specialist (G4-03)
- **Giá trị:** review thật thay vì chỉ xem metadata.
- **Phạm vi:** proxy stream qua API có xác thực, kiểm assignment `ACTIVE` và consent epoch ngay lúc phát. Không dùng URL public. Signed URL nếu có thì sống ngắn và vẫn kiểm quyền.
- **Edge case:** revoke assignment khi đang phát (request kế tiếp phải 403/404); consent revoke; hồ sơ đã xóa; Range request; không ghi transcript/audio vào log; header `Cache-Control: no-store`.
- **Test:**
  - HTTP: ma trận quyền (guardian, specialist active/inactive, admin, người lạ);
  - privacy race: revoke giữa hai lần gọi Range;
  - quét log: chạy kịch bản rồi grep log không có `objectKey` đầy đủ, transcript hay token.
- **Ước lượng:** 2–3 ngày công. Đã nằm trong P2.

### A4. Audit log thao tác nhạy cảm
- **Giá trị:** chứng minh được ai cấp/thu hồi consent, ai xóa, ai duyệt bài, ai override recommendation. Đề cương §3 và R-09 yêu cầu "override lưu actor/reason".
- **Phạm vi:** bảng append-only `AuditEvent` (actorId, action, targetType, targetId, at, reason). **Không** chứa transcript, audio hay nickname trẻ.
- **Edge case:** ghi audit cùng transaction với thao tác (rollback thì audit cũng rollback); xóa hồ sơ thì audit chỉ giữ ID kỹ thuật (cần xác minh chính sách retention audit với ADR hiện có).
- **Test:** HTTP kiểm mỗi action sinh đúng một event; kiểm event không chứa trường nhạy cảm.
- **Ước lượng:** 1–2 ngày công. Chèn vào P3.

### A5. Retention scheduler và purge có xác minh (G2-02)
- **Phạm vi:** job định kỳ xóa audio quá hạn, purge metadata, xác minh object không còn (HEAD 404). Ghi kết quả vào `CleanupTask`.
- **Edge case:** job muộn sau khi xóa; S3 tạm lỗi → retry có giới hạn; chạy hai worker cùng lúc → không xóa trùng hay sót.
- **Test:** fake clock cho logic hạn; MinIO/S3 local thật cho purge; tiêm lỗi storage (ghi rõ là fake-provider).
- **Đã nằm trong P3.**

### A6. Rule loại trừ cho Completion rate
- **Phạm vi:** đánh dấu phiên bị ảnh hưởng bởi sự cố hệ thống (worker down, speech timeout hàng loạt) bằng rule có nhãn. Report hiển thị cả số phiên bị loại.
- **Test:** fixture phiên lỗi kỹ thuật không làm giảm completion của trẻ. Đây là luật cứng "lỗi kỹ thuật không tính là trẻ sai".
- **Ước lượng:** 1 ngày công.

### B1. Tóm tắt tuần không dùng LLM (SHOULD)
- **Giá trị:** người giám hộ nhận bản tóm tắt dễ đọc, xem trên web hoặc in ra.
- **Phạm vi:** template câu cố định sinh từ số liệu `/report` ("Tuần này có 4 phiên, 12 lượt hợp lệ…"). Ghi rõ rule version, timezone, số quan sát.
- **Cấm:** câu kiểu "trẻ tiến bộ ngôn ngữ", "phát âm đúng 80%", hoặc so sánh với trẻ khác.
- **Test:** snapshot template với fixture literal; test "từ cấm" quét output không có `%` đi kèm chữ "phát âm", không có "chẩn đoán", "điều trị", "yếu"; trường hợp thiếu dữ liệu → "chưa đủ dữ liệu".
- **Ước lượng:** 1–2 ngày công.

### B2. Interaction mode CHOICE_SPEAK (SHOULD)
- **Giá trị:** trẻ thấy 2–3 hình, nói tên hình được chỉ định. Tăng đa dạng bài mà không đổi pipeline speech.
- **Phạm vi:** chỉ thêm enum và UI. Backend vẫn so khớp transcript với accepted answers. Python vẫn không nhận target.
- **Rủi ro:** đề cương §2 nói "không làm nhiều interaction mode" khi thiếu giờ. Chỉ làm khi A1–A6 xong.
- **Test:** contract enum; snapshot phiên; web/native hiển thị đúng.

### B3. Trợ năng nâng cao (SHOULD, gắn G5-03)
- **Phạm vi:** điều khiển bằng bàn phím đầy đủ, vùng chạm ≥ 44pt, tương phản WCAG AA, tôn trọng `prefers-reduced-motion`, nhãn screen reader tiếng Việt.
- **Test:** quét axe-core qua playwright-core (cần integrator thêm dependency `@axe-core/playwright`, cần xác minh version tương thích); checklist thủ công VoiceOver/TalkBack với người lớn.

### C1. Kiểm tra micro trước phiên
- **Giá trị:** tách lỗi thiết bị khỏi lượt luyện, giảm số attempt bị reject vì quá nhỏ hoặc rè. Hỗ trợ luật "lỗi kỹ thuật không tính là trẻ sai".
- **Phạm vi:** đồng hồ mức âm chạy **hoàn toàn trên client**, người lớn thực hiện. Không upload, không lưu, không tạo attempt.
- **Test:** web dùng virtual mic với file người lớn (như web-audio-smoke); native kiểm thủ công; test đảm bảo không có request mạng nào phát sinh trong lúc kiểm tra.

### C2. Bảng vận hành kỹ thuật cho admin
- **Phạm vi:** độ dài queue, technical failure rate, latency P50/P95 theo model. **Không** hiển thị dữ liệu trẻ, chỉ đếm và ID kỹ thuật.
- **Test:** HTTP role ADMIN; kiểm response không có childId, nickname hay transcript.

### C3. Guardian xuất dữ liệu của con
- **Giá trị:** quyền truy cập dữ liệu của người giám hộ; minh bạch.
- **Phạm vi:** file JSON gồm phiên, lượt, kết quả hiệu lực, lịch sử review. Audio là tùy chọn, tải qua API có xác thực. Không gửi email, không lưu bản export trên server sau khi tải.
- **Edge case:** consent đã revoke → chỉ xuất dữ liệu còn giữ hợp lệ; hồ sơ đã xóa → 404; giới hạn kích thước.
- **Test:** HTTP parent A/B; kiểm export không chứa dữ liệu của trẻ khác.

### C4. Chế độ demo có nhãn
- **Phạm vi:** seed dữ liệu tổng hợp có cờ `demo=true`, banner "Dữ liệu minh họa, không phải trẻ thật" trên mọi màn hình. Phục vụ kịch bản bảo vệ 5–7 phút ở đề cương §12.
- **Test:** banner xuất hiện khi cờ bật; report demo không trộn với hồ sơ thật.

## 3. Bổ sung chiến lược kiểm thử

| Kỹ thuật | Áp dụng | Loại bằng chứng | Ghi chú |
|---|---|---|---|
| Property-based test | `normalize`/`evaluateTranscript`: NFC idempotent, không bỏ dấu, không phân biệt hoa thường/khoảng trắng | Unit, không chứng minh model accuracy | Cần `fast-check` (integrator duyệt); hoặc tự sinh case bằng vòng lặp có seed cố định |
| Ma trận phân quyền tự động | Mọi route có `childId` × 6 vai trò (guardian chủ, guardian khác, specialist active/inactive, admin, ẩn danh) | HTTP + PostgreSQL thật | Sinh từ OpenAPI 25 operation; phát hiện route mới quên kiểm quyền |
| Test "từ cấm" trên UI copy | Quét chuỗi web/mobile: không `%` cạnh "phát âm", không "chẩn đoán/điều trị/yếu kém" | Static | Chạy trong `npm test`, bảo vệ luật đạo đức §1 |
| Quét log nhạy cảm | Sau mỗi smoke, grep log API/worker/speech tìm transcript mẫu, token, objectKey đầy đủ | Live integration | Không in nội dung khớp ra, chỉ in số lượng và file |
| Chaos có kiểm soát | Kill worker giữa job; dừng Redis/MinIO 30 giây; speech timeout | Live integration, có fake-provider khi cần ép lỗi | Chỉ kill process do script tự khởi động (AGENTS.md §4) |
| Tải | 50 phiên active, enqueue rate cố định, concurrency inference = 1; đo enqueue/queue wait/inference/persist | Real-model smoke | Viết bằng Node script trong repo; dùng k6 thì phải hỏi người dùng vì là binary mới |
| Benchmark ASR | WER/CER trên tập người lớn tiếng Việt có license, ≥ 2 cấu hình | Real-model smoke, **không** phải child-data benchmark | License dataset cần xác minh trước khi tải; chưa có thì ghi NOT_VERIFIED |
| Backup/restore drill | Dump DB + object vào target cô lập; kiểm hồ sơ đã tombstone không hồi sinh | Live integration | Không chạy trên DB có dữ liệu thật; không `migrate reset` |
| Native E2E | Android: tự động hóa bằng `adb` + `uiautomator` có sẵn trong SDK; iOS: checklist thủ công | native-silence/emulator hoặc thiết bị thật | Maestro là tool mới, phải hỏi người dùng trước khi cài |
| Trợ năng | axe-core + checklist thủ công | Web E2E / thủ công người lớn | Không gọi là usability với trẻ |

## 4. Đề xuất xếp vào lộ trình

| Giai đoạn trong completion-plan | Thêm từ đề xuất | Lý do |
|---|---|---|
| P2 (tuần 3–5) | A1, A2, A3 | Cùng nhóm backend/web, cùng migration |
| P3 (tuần 5–6) | A4, A5, A6, quét log, chaos | Nhóm tin cậy và privacy |
| P4 (tuần 6–8) | Benchmark ASR, tải, B3 | Nhóm thực nghiệm |
| P5 (tuần 8–10) | B1, C1, C4 | Phục vụ demo; rủi ro thấp |
| Chỉ khi dư thời gian | B2, C2, C3 | Không chặn MUST |

P6 (buffer) giữ nguyên quy tắc **không thêm tính năng**.

> [!WARNING]
> Tổng ước lượng phần A khoảng 10–15 ngày công, phần B+C khoảng 6–10 ngày công. Đây là effort giả định như quy ước của backlog, không phải cam kết lịch. Nếu thiếu giờ thì cắt B/C trước, không cắt consent, integrity hay evidence (đề cương §2).

## 5. Câu hỏi cần người dùng chốt

1. Chọn những mục nào (A1…C4) để integrator đưa vào backlog?
2. Có đồng ý thêm dependency kiểm thử `fast-check` và `@axe-core/playwright` không? Integrator sẽ khóa version và lockfile.
3. Dataset người lớn tiếng Việt cho benchmark: dùng bộ công khai (license cần xác minh) hay tự thu giọng người lớn tình nguyện có consent?
4. Audit log có giữ lại sau khi xóa hồ sơ không (chỉ ID kỹ thuật)? Câu này cần ghi thành ADR.

## 6. Prompt mẫu cho agent thực thi (dùng sau khi chốt)

````text
# NHIỆM VỤ: TRIỂN KHAI <MÃ TÍNH NĂNG> THEO docs/plan/feature-expansion-proposal.md

Điều kiện tiên quyết:
- Findings P0/P1 trong docs/reviews/2026-10-23-uncommitted-changes-review.md đã đóng
  (npm test 25/25, typecheck:mobile PASS, npm ls sạch).
- Người dùng đã chốt mục này ở §5. Integrator đã thêm task vào docs/plan/backlog.md.

Đọc trước: AGENTS.md, docs/handoff.md, mục tính năng trong file đề xuất, docs/architecture/metrics.md,
docs/contracts/integration.md, apps/api/prisma/schema.prisma.

Quy trình:
1. Viết test RED qua public seam (HTTP/exported function), expected là literal lấy từ AC. Lưu lệnh và output RED.
2. Integrator sửa schema/contracts nếu cần. Migration chỉ thêm (additive). Không migrate reset.
3. Implement tối thiểu đến GREEN. Mọi đọc/ghi dữ liệu trẻ kiểm ownership/assignment ACTIVE dưới FOR UPDATE.
4. Chạy edge case liệt kê trong file đề xuất cho mục này.
5. Chạy: npm test, npm run typecheck, npm run typecheck:mobile, npm run test:mobile,
   npm run validate:docs, npm run check:prepush.
6. Ghi evidence docs/evidence/<mã>-YYYY-MM-DD.json: command, exitCode, loại bằng chứng
   (fake-provider / real-model smoke / native-silence-emulator / child-data benchmark), phạm vi chưa kiểm.
7. Cập nhật backlog, traceability, handoff bằng tiếng Việt có dấu.

Cấm: hiển thị % phát âm, từ ngữ chẩn đoán, gọi LLM cho KPI, đưa audio/định danh trẻ vào log hay dịch vụ ngoài,
cài tool cấp máy, kill process không do mình khởi động, ghi đè file đã đổi bởi agent khác.
Báo cáo theo FORMAT BÁO CÁO trong docs/agents/completion-prompts.md.
````
