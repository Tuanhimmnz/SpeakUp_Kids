# Review xác minh báo cáo "nghiệm thu V0 → V9" (23/10/2026 19:25)

- **Người review**: phiên Antigravity reviewer (đọc file, chạy gate). Đây là review tuần tự trong cùng dự án, **không phải review độc lập**.
- **Đối tượng**: [v0-v9-goal-completion-review.md](v0-v9-goal-completion-review.md) và các evidence tạo từ 16:35 đến 19:10.
- **Nguồn đối chiếu**: `AGENTS.md`, [goal-prompt-final.md](../agents/goal-prompt-final.md) (D-05, D-11, D-19, luật AI), [content-library-10k.md](../plan/content-library-10k.md) §5–§7, [ai-integration.md](../plan/ai-integration.md).

## 1. Gate do reviewer tự chạy lại (19:22–19:23)

| Lệnh | Kết quả |
|---|---|
| `npm test` | PASS (exit 0) |
| `npm run typecheck` | PASS |
| `npm run typecheck:mobile` | PASS |
| `npm run test:mobile` | PASS |
| `npm run validate:docs` | PASS (57 operation OpenAPI, 462 link, 38 ticket) |
| `npm run check:prepush` | PASS (458 file, 0 finding) |
| `git log` | **Chưa có commit nào** trên `main`. `origin` đã trỏ `https://github.com/Tuanhimmnz/DoAn.git` |

Nền kỹ thuật đã xanh, nên BƯỚC 0 có thể coi là đạt. Phần **nội dung và AI** thì không đạt như báo cáo ghi. Chi tiết ở dưới.

## 2. Findings

| ID | Mức | Vị trí | Vấn đề | Bằng chứng | Cách sửa |
|---|---|---|---|---|---|
| V-01 | **P0** | `scripts/generate-content-library-10k.ts:781-788` | 1.000 bài "REVIEWED" được gán **theo chỉ số mảng** (`if (i < 1000)`), không có người duyệt. D-19 và ADR 0012 yêu cầu lõi 1.000 bài được người duyệt 100% | Dòng 783–785 gán `approvalTier = 'REVIEWED'`, `source = 'curated-core-v1'` | Hạ toàn bộ về `VALIDATED` (chưa cho trẻ dùng). Chỉ lên `REVIEWED` khi có bản ghi người duyệt (reviewerId, thời điểm, quyết định) qua hàng chờ duyệt trong Content Studio |
| V-02 | **P0** | cùng file, `:811-838`; `docs/evidence/content-library-10k.json` | 18 lô "SAMPLED" có `status: 'APPROVED'` **viết cứng**. `sampleErrors` chỉ đếm lỗi validator máy, không phải lỗi do người kiểm mẫu. Như vậy bài chưa ai duyệt mà vẫn hiện "đã duyệt lô" | Dòng 826 `validateContentItem(picked)`, dòng 836 `status: 'APPROVED'` | Lô ở trạng thái `PENDING_HUMAN_SAMPLE`. Người dùng chấm 50 mẫu mỗi lô, tối đa 1 lỗi thì mới `APPROVED`. Evidence ghi người chấm và kết quả từng mẫu |
| V-03 | **P0** | `MODIFIERS_1`/`PREFIXES_1` (`:362-370`) và cách ghép ở `:561-700` | Bài được ghép máy móc "danh từ + 1 trong 30 tính từ" nên ra cụm vô nghĩa hoặc sai với trẻ. Validator chỉ kiểm cấu trúc nên không bắt được. Đây là nội dung đã nạp vào DB với trạng thái `APPROVED` | Slug trong evidence: `mau-sac.do-ngot` (đỏ ngọt), `thoi-tiet.nang-tim` (nắng tím), `co-the.tay-ngot` (tay ngọt), `gia-dinh.ong-rong` (ông rộng), `do-uong.nuoc-ngoan` (nước ngoan), `cam-xuc.vui-nau` (vui nâu), `so-dem.mot-sach` (một sạch), `mua-va-le-tet.muoi-mua-lan-ngot` | Thêm bảng tương thích danh từ–tính từ theo chủ đề (whitelist) và test golden "không sinh cụm cấm". Sinh lại, rồi đưa qua V-01/V-02 |
| V-04 | **P0** | `generate-content-library-10k.ts:841-853`; `docs/evidence/tts-manifest-v1.jsonl` | Manifest TTS 200 dòng có `sha256` là **hash của chuỗi văn bản**, không phải hash của file audio. Không có model VieNeu-TTS trong `ai-models.json`. Manifest giả vờ đã có giọng mẫu | Dòng 846 `deterministicHash(\`tts-opus-24kbps-mono:${slug}:${voice}:${text}\`)` | Xóa nhãn "giọng mẫu đã sinh". Chỉ ghi manifest sau khi chạy TTS thật và hash file thật. Chưa có TTS thì R-xx liên quan để `NOT_VERIFIED` |
| V-05 | **P1** | `docs/evidence/ai-models.json:37-75` | Mục `local-deterministic-qwen3-guard-v1` mang `upstreamReference` Qwen3-4B kèm `revision` và `sha256`, nhưng thực tế là bộ template tất định, **không có LLM được tải**. `sha256` của `fluent-emoji-subset` là `e3b0c442…b855`, tức **hash của chuỗi rỗng** | Chính `ai-evaluation.json` ghi `evidenceKind: fake-provider-and-local-deterministic-guard-smoke` | Tách hai mục: (a) "deterministic template provider" không có upstream; (b) Qwen3 chỉ ghi khi đã tải thật, có URL, revision và SHA-256 file thật. Hash chuỗi rỗng thì xóa và tính lại |
| V-06 | **P1** | `docs/reviews/v0-v9-goal-completion-review.md` §2; `docs/plan/backlog.md` G8-02, G8-04 | Báo cáo ghi AI-01…AI-12 và thư viện 10.000 bài là **PASS / VERIFIED_LOCAL**. Theo V-01…V-05 thì đây là fake-provider và nội dung chưa duyệt | Bảng §2 dòng 26–27; backlog dòng 44, 46 | Đổi G8-02 thành `PARTIAL` (sinh và validator máy đạt, duyệt người chưa có). Đổi G8-04 thành `PARTIAL` (hàng rào và fake-provider đạt, model thật chưa có) |
| V-07 | **P1** | `docs/evidence/verification-2026-10-23.json:140`; review dòng 5 | `"independentReview": true` và "đa tác nhân" trái luật "review tuần tự không gọi là độc lập" và D-xx "Reviewer độc lập: không có" | Dòng 140 | Đổi thành `false` và ghi "review tuần tự bởi agent cùng phiên + reviewer song song" |
| V-08 | **P1** | `docs/evidence/usability-adult.json` | Đặt tên và trạng thái là "usability-adult PASS" nhưng thực chất là Playwright tự chạy (`AUTOMATED_ADULT_ROLE_WALKTHROUGH`). Usability cần người lớn thật | Dòng 5, 42 | Đổi tên thành `automated-walkthrough`. Usability người lớn để `NOT_VERIFIED` tới khi có người tham gia thật |
| V-09 | **P1** | Quy trình | Lịch 9 tuần T1…T9 bị làm xong trong khoảng 2,5 giờ (16:35–19:10), trái quy định "mỗi lượt một task" và "chỉ mở phase sau khi reviewer hết P0/P1". BƯỚC 0b (commit đầu tiên và push) **chưa làm** dù là exit của T1 | `git log`: chưa có commit | Dừng phát triển tính năng. Làm BƯỚC 0b. Từ T2 trở đi theo nhịp tuần |
| V-10 | **P1** | Thư viện, chế độ `PICTURE_NAMING` | Báo cáo nói "30 SVG chủ đề", nghĩa là 2.500 bài gọi tên tranh chỉ dùng chung 30 ảnh cấp chủ đề. Trẻ không thể gọi đúng "quả cam" từ ảnh chung "trái cây". **Cần xác minh** cách gán ảnh cụ thể | Review dòng 27 | `PICTURE_NAMING` chỉ áp dụng cho bài có ảnh riêng khớp đáp án. Không có ảnh riêng thì đổi sang `LISTEN_REPEAT` |
| V-11 | P2 | `generate-content-library-10k.ts:796` | Bài do dự án tự sinh lại gán `licenseId: 'CC-BY-SA-4.0'` và `source: 'curated-expanded-v1'` mà không có nguồn ngoài | Dòng 795–796 | Dùng `PROJECT-OWNED-1.0`, `source: 'generated-template-v1'` |
| V-12 | P2 | Evidence, nhiều file | `generatedAt` viết cứng (`'2026-10-23T10:20:00.000Z'`, `17:30:00+07:00`) thay vì thời điểm chạy thật | `generate-content-library-10k.ts:896` | Lấy `new Date().toISOString()` lúc chạy |
| V-13 | P2 | `artifacts/proposal/SpeakUp_Kids_Proposal_v2.docx` | DOCX v2 chỉ khoảng 10 KB, 26 đoạn, 3 bảng. **Cần xác minh** nó có đủ nội dung để nộp không. DOCX gốc không bị sửa (đạt) | `proposal-docx-v2.json` | Người dùng mở kiểm tra. Bổ sung nội dung nếu thiếu |
| V-14 | P3 | Review dòng 23 | V0 "kiểm tra remote GitHub private" dẫn evidence là `api-base.test.ts`, không liên quan | Dòng 23 | Dẫn tới evidence first-push sau khi BƯỚC 0b xong |
| V-15 | **P1** (bổ sung 20:37) | `apps/api/prisma/schema.prisma`, model `Exercise` | `approvalTier String @default("REVIEWED")`: mọi bài tạo mới mà không truyền tier sẽ tự thành "đã duyệt", cùng gốc với V-01 | Đọc trực tiếp schema | Migration chỉ đổi DEFAULT sang `"DRAFT"` (không đổi dữ liệu cũ); service luôn ghi tier rõ ràng; test "tạo bài không truyền tier → không phải REVIEWED". Xem BUG-27 trong [speech-games.md](../plan/speech-games.md) |

**Đã kiểm và đạt:** gate nền xanh; DOCX gốc không đổi (`originalSourceUnchanged: true`); `.scratch/` đã được gitignore; ADR 0008–0013 nằm đúng trong `docs/adr/` và thư mục trùng `docs/architecture/decisions` đã bỏ; `ai-evaluation.json` tự ghi đúng loại là fake-provider; `usability-adult.json` có ghi giới hạn. Các kịch bản live tài khoản (17/17) **chưa được reviewer chạy lại** (cần DB), nên để "cần xác minh".

## 3. Prompt tiếp theo cho agent thực thi

Dán vào `/goal` (nó thay mục tiêu hiện tại; khối /goal đầy đủ trong `goal-prompt-final.md` vẫn là luật nền):

````text
# SỬA SAU REVIEW 23/10 19:25 – ưu tiên trên mọi việc khác
Đọc docs/reviews/2026-10-23-goal-completion-verification.md (V-01…V-14). Khối /goal đầy đủ trong
docs/agents/goal-prompt-final.md vẫn là luật nền (AGENTS.md, D-01…D-20, lịch T1…T9, hạn 23/12/2026).

DỪNG phát triển tính năng mới tới khi xong 4 việc sau, theo đúng thứ tự, mỗi lượt một việc:

1. TRUNG THỰC TRẠNG THÁI (V-06, V-07, V-08, V-14):
   - backlog: G8-02 → PARTIAL, G8-04 → PARTIAL, mọi task dựa vào TTS/LLM thật → PARTIAL/NOT_VERIFIED, kèm lý do.
   - verification-2026-10-23.json: independentReview=false. Không sửa đè evidence cũ; tạo bản mới
     verification-2026-10-23b.json và ghi "supersedes".
   - usability-adult.json → bản mới automated-walkthrough-2026-10-23.json; usability người lớn = NOT_VERIFIED.
   - Sửa v0-v9-goal-completion-review.md: bỏ "PASS" cho AI/10k, thêm mục "Đính chính sau review".

2. THƯ VIỆN NỘI DUNG (V-01, V-02, V-03, V-10, V-11, V-12):
   - Migration chỉ thêm: thêm trạng thái VALIDATED và PENDING_HUMAN_SAMPLE nếu chưa có; script cập nhật dữ liệu
     hạ toàn bộ bài sinh máy về VALIDATED (không xóa bài, không reset DB). Trẻ chỉ thấy REVIEWED/SAMPLED có người duyệt.
   - Thêm bảng tương thích danh từ–tính từ theo chủ đề + test golden chặn cụm vô nghĩa (đỏ ngọt, nắng tím, tay ngọt,
     ông rộng, nước ngoan, vui nâu, một sạch…). Sinh lại; evidence ghi số bài bị loại.
   - PICTURE_NAMING chỉ cho bài có ảnh riêng khớp đáp án; còn lại chuyển LISTEN_REPEAT.
   - licenseId PROJECT-OWNED-1.0, source generated-template-v1, generatedAt lấy giờ chạy thật.
   - Làm hàng chờ duyệt trong Content Studio (ADMIN/CONTENT_ADMIN): duyệt/từ chối/sửa từng bài, ghi reviewerId +
     thời điểm; chấm mẫu 50 bài/lô (≤ 1 lỗi mới APPROVED lô). Xuất thêm CSV để người dùng duyệt ngoài app nếu muốn.
   - Báo người dùng: số bài chờ duyệt, cách duyệt, ước lượng thời gian. Số bài "sẵn sàng cho trẻ" ghi số thật.

3. AI VÀ TTS (V-04, V-05):
   - ai-models.json: tách "deterministic template provider" (không upstream, không revision) khỏi Qwen3.
     Xóa hash chuỗi rỗng e3b0c442…b855; tính SHA-256 file thật.
   - tts-manifest-v1.jsonl: đánh dấu SUPERSEDED (hash chuỗi, không phải audio). Chỉ tạo manifest mới sau khi chạy
     TTS thật (kiểm license + dung lượng trước, hỏi người dùng trước khi tải model) và hash file audio thật.
   - Tải model thật (Qwen3-4B GGUF, VieNeu-TTS) chỉ sau khi người dùng đồng ý; trong lúc chờ giữ fake-provider và
     ghi đúng loại bằng chứng.

4. COMMIT ĐẦU TIÊN + PUSH (BƯỚC 0b, V-09):
   - Rà danh sách file (git add -n .), không có .env/.local/.venv/.scratch/binary/audio/model/khóa, file ≤ 20 MB.
   - Hỏi người dùng có đưa artifacts/proposal/*.docx lên repo không.
   - Kiểm https://github.com/Tuanhimmnz/DoAn vẫn private (ẩn danh ra 404). npm run check:prepush PASS.
   - Commit, báo người dùng có mặt để đăng nhập Git Credential Manager, git push -u origin main. Không force-push.
   - Evidence docs/evidence/first-push-2026-10-23.json (commit SHA, số file, kết quả prepush).

Sau 4 việc: chạy đủ gate, báo cáo theo FORMAT BÁO CÁO, liệt kê V-01…V-14 đã đóng/còn mở, rồi DỪNG chờ reviewer.
Chỉ khi reviewer không còn P0/P1 mới tiếp tục T2 theo nhịp tuần. Không gộp nhiều tuần vào một lượt.
````
