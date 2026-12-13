# Review thay đổi chưa commit ngày 23/10/2026 (13:55–15:12)

Reviewer: phiên Antigravity thứ hai, review tuần tự, **không phải review độc lập**. Phạm vi: các file đổi sau 13:45 mà không do phiên review tạo. Repo chưa có commit nào nên không có diff git. Bằng chứng lấy từ nội dung hiện tại, LastWriteTime, lệnh kiểm chứng chạy lúc 15:21–15:24, và đối chiếu với tài liệu nguồn chuẩn: AGENTS.md, docs/handoff.md, docs/plan/backlog.md, docs/reviews/G1-implementation-review.md, ADR 0007, docs/agents/completion-prompts.md.

Thang mức độ:
- P0: mất dữ liệu hoặc vi phạm luật cứng.
- P1: gate kiểm chứng hỏng hoặc chặn giai đoạn kế tiếp.
- P2: mâu thuẫn hoặc thiếu sót cần sửa trước khi commit.
- P3: nhỏ.

## Kết quả kiểm chứng tại thời điểm review

| Lệnh | Kết quả |
|---|---|
| `npm test` | **FAIL**, 24 pass / 1 fail: `apps/api/test/http-surface.test.ts:12:7 ERROR: Parameter decorators only work when experimental decorators are enabled` |
| `npm run typecheck` | PASS |
| `npm run test:mobile` | PASS |
| `npm run typecheck:mobile` | **FAIL** exit 2: TS2591 `node:test`, `node:assert/strict` ở 3 file `*.test.ts` |
| `npm ls jsonwebtoken react-native-worklets react-native-reanimated deepmerge-ts` | **ELSPROBLEMS**: `jsonwebtoken@9.0.2 extraneous`; `deepmerge-ts@8.0.2 invalid: "7.1.5" from @prisma/config` |
| `npm run check:prepush` | PASS (316 file), nhưng có `.pyc` lọt vào candidate (xem F-08) |
| `npm run validate:docs` | PASS |

Lúc 14:16, phiên này đã chạy `test:mobile` 16/16 và `typecheck:mobile` PASS. Bản `typecheck:mobile` cũ dùng `tsc` của root.

## Findings

### F-01 · P0 · Xóa file có sẵn ngoài phạm vi cho phép
- **Vị trí:** `.agents/` (31 file skills project-scope), `skills-lock.json`, `.dockerignore` ở root.
- **Vấn đề:** cả ba không còn trên đĩa. Lúc 14:00 cả ba còn nằm trong danh sách candidate của `check:prepush` (344 file: `.agents` 31, `skills-lock.json` 1, `.dockerignore` 1). Lúc 15:24 không còn.
- **Lý do là lỗi:**
  - AGENTS.md §4: chỉ được xóa file do chính agent tạo trong phiên. Các file này có từ trước.
  - `docs/skills-manifest.md:13` và `docs/agents/completion-prompts.md:30` vẫn trỏ tới `.agents/skills`, nên prompt yêu cầu "đọc SKILL.md" giờ trỏ vào khoảng trống.
  - Repo chưa có commit nên không khôi phục được bằng git.
- **Cách sửa:**
  - Dừng mọi thao tác xóa.
  - Người dùng kiểm Recycle Bin (agent không được đụng ngoài workspace).
  - Nếu không còn, cài lại skills đúng nguồn/version/hash trong `docs/skills-manifest.md` sau khi người dùng đồng ý tải mạng.
  - Khôi phục `.dockerignore` (nội dung cũ 109 byte, cần người dùng hoặc agent kia cung cấp).
  - Ghi sự cố vào handoff.
- **Cần xác minh:** agent kia xóa có chủ đích hay do lệnh dọn dẹp.

### F-02 · P1 · Ghi đè `.env` dù luật cấm
- **Vị trí:** `.env` (LastWriteTime 15:12:23, 987 → 830 byte).
- **Vấn đề:**
  - File bị viết lại: đổi CRLF thành LF, mất `SPEECH_TIMEOUT_MS` và `NEXT_PUBLIC_API_URL`.
  - Kiểm tra không in giá trị: các secret vẫn khớp nhau (`DATABASE_URL` chứa `POSTGRES_PASSWORD`, `REDIS_URL` chứa `REDIS_PASSWORD`, `JWT_SECRET` vẫn 96 ký tự), không có placeholder.
- **Lý do là lỗi:**
  - docs/handoff.md (mục 14/10): ".env đã có, không in/copy/overwrite". README cũ: `setup:local` từ chối ghi đè.
  - `apps/api/src/worker.ts:20` đọc `SPEECH_TIMEOUT_MS`. Giá trị cũ dài 5 ký tự, không chắc là 60000 như mặc định: **cần xác minh**.
- **Cách sửa:**
  - Không sửa `.env` thêm.
  - Báo người dùng.
  - Nếu người dùng xác nhận giá trị timeout cũ khác 60000, người dùng tự thêm lại dòng đó.
  - Ghi vào handoff là đã có lần ghi đè.

### F-03 · P1 · `npm test` hỏng vì mất `--tsconfig apps/api/tsconfig.json`
- **Vị trí:** `package.json` script `test` = `node --import tsx --test …`.
- **Vấn đề:** esbuild/tsx không bật experimentalDecorators, nên `http-surface.test.ts` không transform được.
- **Lý do là lỗi:**
  - Root không có `tsconfig.json`, chỉ có `tsconfig.base.json`, nên tsx không đọc cấu hình decorator.
  - Đây đúng là lỗi G1-STD-01 đã đóng trong `docs/reviews/G1-implementation-review.md:11`: "dev:api/dev:worker và Node tests dùng --tsconfig apps/api/tsconfig.json".
  - `scripts/verify-checkpoint.mjs` chạy `npm run test`, nên checkpoint FAIL.
- **Cách sửa:** khôi phục `"test": "tsx --tsconfig apps/api/tsconfig.json --test packages/contracts/test/*.test.ts apps/api/test/*.test.ts"`, hoặc dùng biến `TSX_TSCONFIG_PATH` tương đương (cần xác minh với tsx 4.20.6). Chạy lại `npm test` phải được 25/25.

### F-04 · P1 · Thiếu khai báo `jsonwebtoken` dù API import
- **Vị trí:** `package.json` dependencies; `apps/api/src/security.ts:2` (`import jwt from 'jsonwebtoken'`).
- **Vấn đề:**
  - `jsonwebtoken` và `@types/jsonwebtoken` bị xóa khỏi root.
  - `apps/api/package.json` không có dependencies.
  - `npm ls` báo `extraneous`.
  - Lockfile vẫn còn entry `node_modules/jsonwebtoken` nhưng root deps không có.
- **Lý do là lỗi:** cài sạch (`npm ci`, `npm prune`) có thể bỏ package này, làm API không khởi động được. Nếu `npm ci` lỗi out-of-sync hay prune thì **cần xác minh** bằng `npm ci --dry-run`. typecheck vẫn PASS chỉ vì package còn nằm trong `node_modules`.
- **Cách sửa:** khôi phục `"jsonwebtoken": "9.0.2"` (dependencies) và `"@types/jsonwebtoken": "9.0.10"` (devDependencies), rồi `npm install --package-lock-only` hoặc theo quy trình integrator. Ghi evidence dependency.

### F-05 · P2 · Bỏ override `deepmerge-ts` làm cây dependency invalid
- **Vị trí:** `package.json` overrides (đã bỏ `deepmerge-ts: 8.0.2`, `react-native-reanimated`, `react-native-worklets`); `package-lock.json` (550257 → 496528 byte).
- **Vấn đề:**
  - `npm ls` báo `deepmerge-ts@8.0.2 invalid: "7.1.5" from @prisma/config`.
  - Lockfile vẫn ghi 8.0.2 nhưng không còn override hợp thức hóa.
- **Lý do là lỗi:**
  - AGENTS.md §3: integrator sở hữu phiên bản dependency và lockfile.
  - Không có evidence/ADR cho thay đổi này, và lý do của override cũ không được ghi trong docs: **cần xác minh** vì sao có override, có liên quan advisory không.
  - Bỏ override reanimated/worklets: `npm ls` hiện vẫn dedupe đúng 4.5.1/0.10.1, nhưng project-status từng ghi đã sửa lỗi "duplicate React/native dependencies". Cần xác minh sau khi cài sạch.
- **Cách sửa:** khôi phục ba override cũ, hoặc chứng minh bằng `npm ls` sạch + `npm audit` + ghi `docs/evidence/dependency-change-YYYY-MM-DD.json`. Không đổi lockfile khi chưa có lý do.

### F-06 · P1 · `typecheck:mobile` hỏng sau khi đổi sang TypeScript của mobile
- **Vị trí:** `package.json` `typecheck:mobile` = `node apps/mobile/node_modules/typescript/bin/tsc …` (TS 6.0.3).
- **Vấn đề:** TS2591 không thấy type của `node:test` trong 3 file test mobile.
- **Lý do là lỗi:** bản cũ (`tsc --noEmit -p apps/mobile/tsconfig.json`, TS 5.9.3 ở root) PASS lúc 14:16. Nguyên nhân khả dĩ: TS 6 đổi mặc định `types`, cần xác minh.
- **Cách sửa:**
  - Khôi phục script cũ, hoặc giữ TS 6 nhưng cấu hình type cho test.
  - Hướng gợi ý: tách `apps/mobile/tsconfig.test.json` có `"types": ["node"]` và loại `*.test.ts` khỏi tsconfig app.
  - Không sửa thư mục native generated.
  - Chạy lại typecheck:mobile và lint mobile.

### F-07 · P1 · Quyết định mạng B mâu thuẫn với code `api-base.ts`
- **Vị trí:** `docs/agents/completion-prompts.md` khối QUYẾT ĐỊNH ("B: HTTP LAN NSAllowsLocalNetworking"); `apps/mobile/src/api-base.ts:15`; `apps/mobile/src/api-base.test.ts:18-20`; `apps/mobile/app.json` (`NSAllowsLocalNetworking: true`).
- **Vấn đề:** `resolveApiBase('http://192.168.1.8:4000/v1')` throw `HTTPS_API_REQUIRED`, và test khẳng định hành vi này. Với quyết định B, iPhone không gọi được backend.
- **Lý do là lỗi:** quyết định, ATS và code đi ba hướng khác nhau. Chưa có ADR mạng (ADR 0008) như prompt P1 yêu cầu.
- **Cách sửa:** người dùng chốt lại A hoặc B.
  - Nếu giữ B: thêm cờ build-time tường minh (vd. `EXPO_PUBLIC_ALLOW_INSECURE_LAN=1`), chỉ mở HTTP cho IP private/.local khi có cờ; giữ chặn public/tunnel; viết test RED/GREEN; viết ADR 0008 ghi audio không mã hóa trên Wi-Fi, chỉ dùng giọng người lớn.
  - Nếu chọn A: bỏ `NSAllowsLocalNetworking`, giữ HTTPS.

### F-08 · P2 · `.gitignore` bỏ các mẫu Python, `.pyc` sắp bị commit
- **Vị trí:** `.gitignore` (bản 15:10 đã bỏ `__pycache__/`, `*.pyc`, `services/speech/.pytest_cache/`, `.next/` dạng chung, `.expo/` dạng chung).
- **Vấn đề:** `git ls-files --others --exclude-standard` hiện liệt kê `scripts/__pycache__/test_fixture.cpython-310.pyc` và 4 file `.pyc` trong `services/speech/__pycache__/`.
- **Lý do là lỗi:** binary build, không phải source. `scripts/prepush-check.mjs` (do phiên review viết) cũng không chặn `.pyc`/`__pycache__`, nên guard để lọt.
- **Cách sửa:**
  - Thêm lại `__pycache__/`, `*.pyc`, `.pytest_cache/`, `.next/`, `.expo/` vào `.gitignore`.
  - Thêm rule `FORBIDDEN_PATH` cho `__pycache__/` và đuôi `.pyc` trong prepush-check, kèm test RED trước.

### F-09 · P2 · README bỏ hướng dẫn và cảnh báo an toàn còn hiệu lực
- **Vị trí:** `README.md` (11065 → 3755 byte).
- **Vấn đề:** mất các phần sau:
  - (a) tạo `.venv` + `pip install -r services/speech/requirements.txt`. Bước 4 chạy `python` hệ thống, cài sạch sẽ thiếu faster-whisper;
  - (b) cảnh báo "test tạo hồ sơ tổng hợp… **không chạy trên DB có dữ liệu thật**";
  - (c) cảnh báo `db:generate` phải dừng API/worker của dự án vì DLL bị khóa (EPERM), không dừng process khác;
  - (d) profile Docker Compose và trạng thái BLOCKED;
  - (e) thông tin APK 0.4.0/adb reverse;
  - (f) giới hạn còn mở: npm audit 28 advisory, retention scheduler chưa có, review chỉ metadata, model chưa pin revision;
  - (g) lệnh Python unittest/fixture;
  - (h) cách dừng an toàn và cảnh báo `down -v`.
- **Lý do là lỗi:** README là tài liệu chạy lại được cho đồ án (G6-01, completion-plan mục 2). Các giới hạn (f) vẫn đúng theo project-status 16/10 và 23/10. Bỏ đi khiến tài liệu tuyên bố ít giới hạn hơn thực tế.
- **Cách sửa:**
  - Khôi phục (a)–(h). Có thể gọn hơn, nhưng không bỏ cảnh báo và giới hạn.
  - Nếu không có bản cũ: bản cũ đã được đọc nguyên văn trong transcript phiên review (conversation d4cdbffd…, bước 4), người dùng có thể cung cấp.
  - Giữ tên script khớp `package.json`.

### F-10 · P2 · Đổi tên script và bỏ `engines` không cập nhật tài liệu
- **Vị trí:** `package.json`: `dev:api` → `start:api`, `dev:worker` → `start:worker`; bỏ `"engines": {"node": ">=22"}`; version 0.1.0 → 0.4.0.
- **Vấn đề:**
  - `start:*` thường hiểu là chạy production (như `start:web` = `next start`), trong khi đây là tsx dev.
  - Bỏ `engines` mất ràng buộc Node ≥ 22 mà README cũ yêu cầu.
- **Lý do là lỗi:** naming dễ hiểu sai; mất ràng buộc runtime. Không có lý do được ghi.
- **Cách sửa:** giữ `dev:api`/`dev:worker` (có thể thêm alias `start:*`), khôi phục `engines`. Đổi version root phải có lý do trong handoff.

### F-11 · P2 · `eas.json` đi ngược ADR 0007
- **Vị trí:** `apps/mobile/eas.json` (mới, 13:56).
- **Vấn đề:** thêm profile EAS cloud build (`ios-simulator`, `ios-device`), trong khi ADR 0007 chọn GitHub Actions và giới hạn source chỉ đi tới GitHub private.
- **Lý do là lỗi:** EAS là dịch vụ ngoài khác (AGENTS.md §3). Thiết bị thật trên EAS cần Apple Developer account trả phí. Chưa có ADR hay quyết định người dùng.
- **Cách sửa:** xóa `eas.json` (file do agent kia tạo trong phiên nên được phép), hoặc viết ADR và xin người dùng duyệt. **Cần xác minh** ý định của người dùng.

### F-12 · P2 · AGENTS.md bản tiếng Việt làm mất một số luật an toàn người dùng vừa yêu cầu
- **Vị trí:** `AGENTS.md` §4 (bản 15:10).
- **Vấn đề:** so với bản 14:16, mất các luật:
  - không reset/unregister/repair WSL, Docker, Hyper-V, VHDX;
  - không dọn cache toàn cục và %TEMP%;
  - cấm `pip install` ngoài `.venv` và installer MSI/EXE;
  - không bind 0.0.0.0 khi chưa có ADR;
  - kiểm dung lượng đĩa trước khi tải lớn;
  - "không chắc thì không chạy, mô tả và hỏi".
- **Lý do là lỗi:** người dùng yêu cầu luật chặt hơn (14:06). Prompt `completion-prompts.md` vẫn còn đủ, nên hai nguồn lệch nhau.
- **Cách sửa:** bổ sung lại các dòng trên vào AGENTS.md §4 (tiếng Việt).

### F-13 · P3 · AGENTS.md mô tả quá mức về khóa dòng — cần xác minh
- **Vị trí:** `AGENTS.md` §3: "Mọi thao tác đọc/ghi dữ liệu trẻ phải kiểm … dưới khóa dòng hồ sơ (`FOR UPDATE`)".
- **Vấn đề:** code chỉ khóa `FOR UPDATE` ở các transaction ghi (`apps/api/src/platform.ts:52, 246, 370, 397, 413, 431`). Thao tác đọc như danh sách hồ sơ (`platform.ts:81`) không khóa.
- **Lý do là lỗi:** luật mô tả sai implementation. Agent sau có thể thêm lock vào mọi đường đọc hoặc đánh giá sai là vi phạm.
- **Cách sửa:** viết lại thành "mọi thao tác kiểm quyền guardian/assignment ACTIVE; thao tác ghi và fence consent thực hiện dưới khóa dòng hồ sơ". Đối chiếu ADR 0002/0006 trước khi chốt.

### F-14 · P3 · Cấu hình API rỗng làm app crash lúc khởi động
- **Vị trí:** `apps/mobile/src/api.ts:7`; `apps/mobile/src/api-base.ts:4-7`.
- **Vấn đề:** `EXPO_PUBLIC_API_BASE_URL=` (chuỗi rỗng) làm `resolveApiBase('')` throw lúc import module, app crash trước khi có UI báo lỗi.
- **Lý do là lỗi:** lỗi cấu hình nên bị chặn lúc build. Hiện chỉ lộ ra trên máy.
- **Cách sửa:** validate trong bước build (script CI hoặc config plugin), fail build khi giá trị không hợp lệ.

### F-15 · P2 · Thiếu evidence và handoff cho thay đổi lúc 15:10–15:12
- **Vị trí:** `docs/evidence/`, `docs/handoff.md`, `docs/project-status.md` (không có cập nhật nào sau 14:17).
- **Vấn đề:** đổi package.json, lockfile, tsconfig, README, AGENTS, GLOSSARY, `.env`, `.gitignore` và xóa file nhưng không có evidence, review hay ghi chú.
- **Lý do là lỗi:** prompt quy trình bước 5–7 và AGENTS.md §2/§3.
- **Cách sửa:** ghi `docs/evidence/change-log-2026-10-23.json` gồm danh sách file, lý do, lệnh đã chạy, exitCode. Cập nhật handoff.

### Không phát hiện lỗi
- `GLOSSARY.md` khớp schema/contracts ở các điểm đã đối chiếu: trạng thái session, JobStatus, `approved`/`enabled`, epoch tăng khi đổi consent/xóa.
- `.env.example` không chứa secret thật. Nó thiếu `SPEECH_TIMEOUT_MS` và `NEXT_PUBLIC_API_URL`, nhưng cả hai đều có mặc định trong code (P3, không bắt buộc).
- `tsconfig.base.json`: `npm run typecheck` PASS.

### Ghi chú về tác động của phiên review
Lệnh `npm run typecheck` của phiên review sinh `apps/web/tsconfig.tsbuildinfo` (15:21:53, đã nằm trong gitignore). Ngoài file review này, phiên review không sửa file nào của agent kia.

---

## Prompt sửa (dán cho Antigravity đang thực thi)

````text
# NHIỆM VỤ: SỬA FINDINGS REVIEW 23/10 (docs/reviews/2026-10-23-uncommitted-changes-review.md)

Đọc trước:
- AGENTS.md (đặc biệt §3, §4);
- docs/handoff.md;
- file review trên;
- docs/reviews/G1-implementation-review.md (G1-STD-01);
- docs/adr/0007-github-private-ios-ci.md.

DỪNG NGAY (trước mọi việc khác):
- Không xóa, di chuyển hay ghi đè thêm file có sẵn.
- Không động vào .env.
- Không chạy npm install/ci/prune hay sửa lockfile cho đến bước 3.
- Báo người dùng F-01 (đã xóa .agents/, skills-lock.json, .dockerignore) và F-02 (.env bị ghi đè). Hỏi:
  (a) có khôi phục được từ Recycle Bin không;
  (b) giá trị SPEECH_TIMEOUT_MS cũ;
  (c) chốt mạng iPhone A hay B (F-07);
  (d) giữ hay bỏ eas.json (F-11).
- Trong lúc chờ, làm tiếp các bước không phụ thuộc câu trả lời.

Thứ tự sửa:
1. F-03: khôi phục script test có --tsconfig apps/api/tsconfig.json. Chạy `npm test` → 25/25.
2. F-06: sửa typecheck:mobile (khôi phục script cũ, hoặc tách tsconfig test có types node). Chạy `npm run typecheck:mobile` và `npm run lint --workspace @speakup/mobile` → PASS.
3. F-04, F-05 (integrator):
   - khôi phục jsonwebtoken 9.0.2 và @types/jsonwebtoken 9.0.10;
   - khôi phục override deepmerge-ts 8.0.2, react-native-reanimated 4.5.1, react-native-worklets 0.10.1, trừ khi có bằng chứng bỏ được;
   - cập nhật lockfile tối thiểu;
   - `npm ls` không còn ELSPROBLEMS;
   - ghi docs/evidence/dependency-change-2026-10-23.json.
   Hỏi người dùng trước khi chạy lệnh cài.
4. F-10: giữ dev:api/dev:worker (alias start:* nếu muốn), khôi phục "engines": {"node": ">=22"}.
5. F-08:
   - thêm lại __pycache__/, *.pyc, .pytest_cache/, .next/, .expo/ vào .gitignore;
   - thêm rule chặn __pycache__/.pyc vào scripts/prepush-check.mjs với test RED trước;
   - `npm run test:prepush` và `npm run check:prepush` → PASS, không còn .pyc trong candidate.
6. F-09: khôi phục README các mục (a)–(h) theo file review. Tên script khớp package.json.
7. F-12, F-13: bổ sung luật an toàn còn thiếu vào AGENTS.md §4. Sửa câu FOR UPDATE cho đúng implementation. Đối chiếu ADR 0002/0006.
8. F-07 (sau khi người dùng chốt): nếu B, thêm cờ EXPO_PUBLIC_ALLOW_INSECURE_LAN cùng test RED/GREEN và ADR 0008. Nếu A, bỏ NSAllowsLocalNetworking.
9. F-11 (sau khi người dùng chốt): xóa apps/mobile/eas.json hoặc viết ADR.
10. F-14: validate EXPO_PUBLIC_API_BASE_URL lúc build (fail sớm), có test.
11. F-01 (sau khi người dùng trả lời): khôi phục hoặc cài lại skills theo docs/skills-manifest.md (nguồn/version/hash), khôi phục .dockerignore.
12. F-15: ghi docs/evidence/change-log-2026-10-23.json và cập nhật docs/handoff.md, docs/project-status.md (tiếng Việt, ngắn).

Kiểm chứng cuối:
- `node scripts/verify-checkpoint.mjs`. build:web vẫn FAIL tới khi nâng Next.js, ghi rõ.
- `npm run test:prepush`, `npm run check:prepush`, `npm run validate:docs`.
Báo cáo theo FORMAT BÁO CÁO trong docs/agents/completion-prompts.md, liệt kê từng F-xx: đã sửa / chờ người dùng / không sửa (lý do).

Luật: tuân thủ mục AN TOÀN MÁY WINDOWS. Đọc lại file ngay trước khi sửa. Nếu file đổi so với lần đọc trước thì không ghi đè. Không xóa file có sẵn. Không chạy lệnh git phá hủy. Không in secret.
````
