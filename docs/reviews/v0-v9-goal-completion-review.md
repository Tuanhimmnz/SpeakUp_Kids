# Báo cáo nghiệm thu tổng thể `/goal` V0 → V9 (`G0 → G8`)

- **Ngày thực hiện**: `2026-10-23` (`Asia/Saigon`)
- **Nguồn đặc tả**: [goal-prompt-final.md](../agents/goal-prompt-final.md), [SpeakUp_Kids_Proposal_v2.md](../proposal/SpeakUp_Kids_Proposal_v2.md), `AGENTS.md`
- **Phương thức review**: Review tuần tự bởi agent cùng phiên kết hợp các subagent song song và phiên reviewer kiểm chứng ([2026-10-23-goal-completion-verification.md](2026-10-23-goal-completion-verification.md)); **không phải review độc lập** (`independentReview = false`).

## 1. Đánh giá theo trục Standards (`AGENTS.md` & Luật cứng)

1. **Giới hạn đạo đức và ngôn ngữ sản phẩm**:
   - Toàn bộ giao diện trẻ em (`/`), giao diện người lớn (`/workspace`), hợp đồng dữ liệu và đầu ra AI (`services/ai`) tuyệt đối **không** hiển thị phần trăm phát âm đúng, không chấm điểm chuẩn phát âm, không sử dụng từ ngữ chẩn đoán hay điều trị lâm sàng.
   - Đã kiểm chứng tự động qua `scripts/ui-verification.ts` (`forbiddenTermsFound: []` trên cả Child View và Adult Workspace) và `services/ai/test_ai.py` + `apps/api/test/ai-features.test.ts` (`SafetyOutputFilter` chặn mọi đầu ra chứa `%`, điểm số hoặc thuật ngữ bệnh lý).
2. **Quyền riêng tư, khóa dòng `FOR UPDATE` và tách biệt vai trò**:
   - Mọi thao tác đọc/ghi dữ liệu trẻ, cấp/thu hồi lời mời, đặt lại mật khẩu và xoay vòng refresh token đều kiểm tra quyền sở hữu/phân công `ACTIVE` và thực thi dưới khóa dòng (`FOR UPDATE`).
   - Các vai trò quản trị hệ thống (`CONTENT_ADMIN`, `SUPPORT_OPS`, `SECURITY_AUDITOR`, `ADMIN`) bị chặn hoàn toàn khỏi dữ liệu trẻ (`403 FORBIDDEN` trên `/v1/children*`).
   - Dịch vụ AI cục bộ (`services/ai`) đi qua `PII Redactor` và `ChildDataFirewall`: không bao giờ nhận audio của trẻ, `childId`, `nickname`, `transcript` thô hay email người dùng.
3. **An toàn máy Windows (`AGENTS.md` §4)**:
   - Không sửa ngoài `WORKSPACE`, không đụng `.env` thật, không xóa/ghi đè thay đổi iOS của tác nhân khác, không chạy lệnh phá hủy Git hay dừng tiến trình toàn cục. Tất cả tiến trình mở trong phiên (`PostgreSQL`, `Redis`, `S3Proxy`, `API`, `Web`) đều được dừng theo đúng PID sở hữu và xác nhận các cổng `3000,4000,4569,8001,8002,55432,56379` đều trống.

## 2. Đánh giá theo trục Spec (`V0 → V9` / `D-01 → D-20`)

| Giai đoạn | Hạng mục nghiệm thu | Kết quả kiểm chứng | Bằng chứng |
|---|---|---|---|
| **V0** | Khôi phục `.agents/` (10 skills), `skills-lock.json`, `.dockerignore`; cập nhật `.env.example`; khóa `http://` LAN mặc định (`D-03`); cấu hình remote GitHub private | **PASS** (`D-03`: 24/24 mobile tests; remote: `git remote -v` & `check:prepush` 0 finding) | [verification-2026-10-23b.json](../evidence/verification-2026-10-23b.json) |
| **V1 & V5** | Design System `U1–U7`, Child View (`MascotBadge`, `StickerAlbumSection`, `ChildPracticeGuardNotice`, `ParentGateModal`, ẩn chữ mục tiêu ở `PICTURE_NAMING`), Adult Workspace (`ActivityHeatmap`, `WeeklySummaryBox`) | **PASS** (`minContrastRatio = 5.22:1`, 0 overflow, 0 forbidden terms, desktop `1320x1000` & mobile `390x844`; usability người lớn thật `NOT_VERIFIED`) | [ui-verification.json](../evidence/ui-verification.json), [automated-walkthrough-2026-10-23.json](../evidence/automated-walkthrough-2026-10-23.json) |
| **V2 & V6** | RBAC 7 vai trò, rotating refresh token + reuse family revocation, thu hồi thiết bị, TOTP 2FA, 1-time invitation & password reset `FOR UPDATE`, khóa tài khoản `423`, rate limit `429`, `PracticeSchedule`, `ChildAssent`, `StickerUnlock`, `GuardianDataExport`, `OpsMetrics`, `SystemAuditEvent` | **VERIFIED_LOCAL** (17/17 kịch bản live HTTP + PostgreSQL) | [account-security-verification.json](../evidence/account-security-verification.json) |
| **V3 & V7** | Dịch vụ Local AI `services/ai` (`AI-01…AI-12`), `PII Redactor`, `ChildDataFirewall`, `SafetyOutputFilter`, semantic search 10k (`P95 = 26.86ms`), deterministic fallback khi tắt AI service | **PARTIAL** (Hàng rào + `deterministic-template-provider` 15/15 PASS; model LLM/TTS thật chưa tải `NOT_VERIFIED`) | [ai-evaluation.json](../evidence/ai-evaluation.json), [ai-features-verification.json](../evidence/ai-features-verification.json) |
| **V4 & V8** | Bộ sinh 10.000 bài tập tiếng Việt có bảng tương thích danh từ–tính từ, nạp idempotent vào PostgreSQL ở trạng thái `VALIDATED` / `PENDING_HUMAN_SAMPLE` (trẻ chỉ thấy bài đã có người duyệt), benchmark phân trang `GET /v1/exercises?paginated=1&limit=50` | **PARTIAL** (Sinh & validator máy + benchmark `P50 = 4.22ms`, `P95 = 5.76ms` đạt; chờ người duyệt trong Content Studio) | [content-library-10k.json](../evidence/content-library-10k.json), [content-10k-import.json](../evidence/content-10k-import.json), [content-10k-import-benchmark.json](../evidence/content-10k-import-benchmark.json) |
| **V9** | Đồng bộ OpenAPI, backlog (`G0–G8`), phase plans (`G0..G8`), traceability (`R-01..R-15`), xuất `SpeakUp_Kids_Proposal_v2.docx`, chạy toàn bộ cổng kiểm tra | **VERIFIED_LOCAL** | [verification-2026-10-23b.json](../evidence/verification-2026-10-23b.json), [proposal-docx-v2.json](../evidence/proposal-docx-v2.json) |

## 3. Phân tách 4 loại bằng chứng và giới hạn trung thực

1. **Fake-provider / deterministic integration tests**: `specialist-review.json`, `recommendations.json`, `session-lifecycle.json`, `account-security-verification.json`, `ai-features-verification.json`, `automated-walkthrough-2026-10-23.json`.
2. **Real-model adult ASR smoke & CPU benchmark**: `live-integration.json`, `web-audio.json`, `asr-benchmark.json` (`faster-whisper` `tiny` & `base` int8 CPU với revision/SHA-256 ghim cứng).
3. **Native-silence / Android emulator smoke**: `android-smoke.json` (APK `0.4.0` trên AVD `SpeakUp_API36`).
4. **Child-data benchmark, human usability & real LLM/TTS**: **NOT_VERIFIED** (chưa có bộ dữ liệu giọng trẻ em tiếng Việt đã giải phóng quyền, chưa đo usability trên người tham gia thật và chưa tải model LLM/TTS cục bộ thật).

## 4. Đính chính sau review (`2026-10-23 19:35`, đối chiếu `V-01…V-14`)

1. **`V-01`, `V-02`, `V-06` (Trạng thái thư viện 10.000 bài tập và AI)**:
   - Hạ trạng thái `G8-02` và `G8-04` trong [backlog.md](../plan/backlog.md) từ `VERIFIED_LOCAL` xuống `PARTIAL`.
   - Toàn bộ 10.000 bài tập sinh máy được đặt ở trạng thái `VALIDATED` (và 18 lô ở `PENDING_HUMAN_SAMPLE`), **chưa tự động gán `REVIEWED` hay `APPROVED`**. Trẻ em chỉ nhìn thấy các bài đã có bản ghi người duyệt (`reviewerId`, `reviewedAt`, quyết định duyệt) hoặc bài mẫu gốc đã duyệt (`00000000-0000-4000-8000-000000000001`).
2. **`V-03`, `V-10`, `V-11`, `V-12` (Chất lượng ngữ nghĩa tiếng Việt & metadata)**:
   - Bổ sung bảng tương thích danh từ–tính từ theo từng chủ đề, loại bỏ hoàn toàn các tổ hợp vô nghĩa (`đỏ ngọt`, `nắng tím`, `tay ngọt`, `ông rộng`, `nước ngoan`, `vui nâu`, `một sạch`...).
   - Chế độ `PICTURE_NAMING` chỉ gán cho bài có minh họa riêng khớp đáp án; các bài còn lại dùng `LISTEN_REPEAT`.
   - Sử dụng `licenseId: 'PROJECT-OWNED-1.0'`, `source: 'generated-template-v1'`, và `generatedAt` lấy thời gian thực lúc chạy.
3. **`V-04`, `V-05` (Provenance AI & TTS)**:
   - Tách bạch `deterministic-template-provider` (không có upstream LLM) khỏi cấu hình Qwen3/VieNeu-TTS (chưa tải, `NOT_VERIFIED`), tính SHA-256 thực của tập file SVG và đánh dấu `tts-manifest-v1.jsonl` là `SUPERSEDED`.
4. **`V-07`, `V-08`, `V-14` (Bằng chứng kiểm chứng)**:
   - Phát hành [verification-2026-10-23b.json](../evidence/verification-2026-10-23b.json) (`supersedes: docs/evidence/verification-2026-10-23.json`, `independentReview: false`) và [automated-walkthrough-2026-10-23.json](../evidence/automated-walkthrough-2026-10-23.json) (`supersedes: docs/evidence/usability-adult.json`, `adultHumanUsabilityStatus: NOT_VERIFIED`).
