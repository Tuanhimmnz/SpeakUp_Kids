# Hướng Dẫn Cấu Trúc 6 Chương Cuốn Thuyết Minh Đồ Án Tốt Nghiệp & Bảng Số Liệu Chuẩn Hóa — SpeakUp Kids (`v3.1.0`)

Tài liệu này dùng để đối chiếu nhanh bố cục học thuật và **bộ số liệu kỹ thuật chuẩn xác duy nhất** xuyên suốt 7 tệp bản thảo cuốn Thuyết minh Đồ án Tốt nghiệp tại [00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md) đến [CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md), bám sát đề cương đăng ký Khoa Công nghệ thông tin — Trường Đại học Đại Nam (`docs/proposal/De_cuong_Duong_Trong_Tuan_1771020715.docx`), [Đề cương triển khai phiên bản 2](../proposal/SpeakUp_Kids_Proposal_v2.md), [Danh bạ mô hình `registry.json`](../../models/registry.json), [Báo cáo đánh giá `eval-final`](../ai/eval-final.md) và [Ma trận giới hạn](limitations-matrix.md).

---

## 1. Khung Đề Cương Chi Tiết 6 Chương Cuốn Thuyết Minh Đồ Án

### Chương 1: Tổng quan về đề tài ([CHUONG-1-TONG-QUAN-DE-TAI.md](../thesis-report/CHUONG-1-TONG-QUAN-DE-TAI.md))
- **1.1. Đặt vấn đề và bối cảnh thực tiễn**: Nhu cầu rèn luyện phát âm tiếng Việt đều đặn tại gia đình cho trẻ 4–8 tuổi; hạn chế của các công cụ hiện có khi thiếu phân bậc ngữ âm, dùng bộ nhận dạng chữ người lớn gắn điểm `%` gây hiểu lầm lâm sàng và thiếu cơ chế bảo vệ dữ liệu giọng nói trẻ em.
- **1.2. Mục tiêu, phạm vi đề tài và định vị đạo đức phi lâm sàng**:
  - Ba nguyên tắc bất biến: **Không chẩn đoán y khoa**, **Không thay thế chuyên viên âm ngữ**, **Không hiển thị tỷ lệ phần trăm phát âm (`%`)**.
  - Bảng đối chiếu đầy đủ **15 yêu cầu hệ thống (`R-01` → `R-15`)** đồng bộ 1:1 với [SpeakUp_Kids_Proposal_v2.md](../proposal/SpeakUp_Kids_Proposal_v2.md) và [limitations-matrix.md](limitations-matrix.md).
- **1.3. Phương pháp thực hiện**: Phương pháp nghiên cứu tài liệu ngữ âm học tiếng Việt và pháp lý bảo vệ dữ liệu trẻ em; phương pháp thiết kế hướng hợp đồng (`Contract-First` với Zod → `OpenAPI 3.0.3`); phương pháp thực nghiệm mô hình âm học trên tập kiểm thử bất giao người đọc (`val_eval` / `test_eval`) và kiểm chứng 4 cấp độ bằng chứng (`E-1` → `E-4`).
- **1.4. Đóng góp chính và bố cục khóa luận**: Tổng hợp 4 nhóm đóng góp kỹ thuật cốt lõi và cấu trúc 6 chương thuyết minh.

### Chương 2: Cơ sở lý thuyết, ngữ âm Tiếng Việt và công nghệ xây dựng hệ thống ([CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md](../thesis-report/CHUONG-2-CO-SO-LY-THUYET-NGU-AM-VA-PHOWHISPER.md))
- **2.1. Ngữ âm học âm tiết Tiếng Việt và 10 nhóm đối lập âm vị trọng tâm**: Cấu trúc 5 thành tố âm tiết tiếng Việt, chuẩn hóa Unicode `NFC` giữ dấu thanh, bộ âm vị **`48` đơn vị CTC miền Bắc**, quy tắc chuyển đổi nhãn chính tả học đường (`formatVietnameseG2pUnitDisplay`) và tháp Giáo trình Ngữ âm 5 Bậc.
- **2.2. Mô hình chấm phát âm cấp âm vị `wav2vec2-vi-north-pron-v2` và nhánh chép lời dự phòng `PhoWhisper`**: Kiến trúc đầu CTC `48` âm vị + đầu `NorthernToneHead` 6 thanh + quỹ đạo `1D-Viterbi F0` + chuẩn hóa thanh đạo `Child-VTLN` + tỷ số hợp lý đối thủ `Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`; gióng hàng câu nhiều tiếng Needleman–Wunsch; đối sánh với giải mã Seq2Seq `PhoWhisper` (`phowhisper-base-vi-5stage-v4`, `phowhisper-small-vi-5stage-v3`).
- **2.3. Kiểm soát tương tranh bi quan và khung pháp lý bảo vệ dữ liệu trẻ em tại Việt Nam**: Khóa dòng `SELECT ... FOR UPDATE`, hàng rào kỷ nguyên `dataEpoch`, mẫu `Transactional Outbox` và đối chiếu **6 văn bản pháp luật Việt Nam** (`91/2025/QH15`, `356/2025/NĐ-CP`, `102/2016/QH13`, `24/2018/QH14`, `116/2025/QH15`, `134/2025/QH15`).
- **2.4. Công nghệ xây dựng hệ thống**: Phân tích lý do lựa chọn TypeScript / Zod, Next.js `16.5.1`, Expo React Native, NestJS + Prisma + PostgreSQL 17, Redis 7 / BullMQ, S3Proxy nội bộ, WebAudio `16 kHz PCM FIR` và Python FastAPI + `onnxruntime` CPU `int8`.

### Chương 3: Phân tích và thiết kế hệ thống ([CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md](../thesis-report/CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md))
- **3.1. Phân tích yêu cầu chức năng và phi chức năng**: Phân tích chi tiết **7 mã vai trò RBAC hợp đồng** (`PARENT`, `GUARDIAN`, `SPECIALIST`, `TEACHER`, `CONTENT_EDITOR`, `CONTENT_ADMIN`, `ADMIN`) trên **3 không gian làm việc người lớn** cùng bề mặt thực hành của trẻ; các yêu cầu hiệu năng, an toàn thông tin, trợ năng và quyền riêng tư.
- **3.2. Mô hình hóa nghiệp vụ hệ thống**:
  - **3.2.1. Biểu đồ ca sử dụng (Use Case Diagram)**: Tổng thể các tác nhân và nhóm ca sử dụng `UC-01` → `UC-10`.
  - **3.2.2. Biểu đồ hoạt động (Activity Diagrams)**: Lưu đồ xử lý lượt thu âm – chấm âm vị – cập nhật hộp Leitner và lưu đồ thu hồi đồng ý hủy kết quả muộn.
  - **3.2.3. Biểu đồ tuần tự (Sequence Diagrams)**: Các luồng tương tác thời gian thực giữa Trình duyệt/Mobile, API `:4000`, PostgreSQL, BullMQ Worker, S3Proxy và dịch vụ `:8001`, cùng quy trình đối chiếu sổ cái xóa JSONL (`reconcileTombstoneLedgerEntries`) sau `pg_restore`.
- **3.3. Thiết kế kiến trúc, cơ sở dữ liệu và giao diện**:
  - **3.3.1. Kiến trúc tổng thể 4 tầng và hợp đồng `OpenAPI 3.0.3`** (`87` đường dẫn / `98` thao tác).
  - **3.3.2. Thiết kế cơ sở dữ liệu quan hệ (`27` mô hình Prisma + `1` kiểu liệt kê `JobStatus`)** và máy trạng thái 10 bước của `PracticeAttempt` *(không sử dụng bất kỳ tên bảng giả nào ngoài `schema.prisma`)*.
  - **3.3.3. Thiết kế giao diện người dùng**: Bản đồ `13` tuyến trang Web trên cổng `:3100`, nguyên tắc chữ `>= 16px` (trẻ `>= 18px`), vùng chạm `>= 48px`, tương phản WCAG AA, một hành động chính mỗi màn hình và khóa `ParentGateModal`.

### Chương 4: Hiện thực hóa hệ thống đa nền tảng và học liệu ngữ âm ([CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md](../thesis-report/CHUONG-4-HIEN-THUC-HOA-SAN-PHAM-VA-ADMIN-CMS.md))
- **4.1. Xây dựng và kiểm toán Giáo trình Ngữ âm 5 Bậc (`2.606` bài `APPROVED`)**: Quy trình biên tập, chuẩn hóa âm vị Unicode `NFC`, kiểm định `3.227` tệp WAV `16 kHz`, `504` tranh SVG cơ sở (`588` tổng SVG) không chứa chữ và `474` ảnh PNG di động qua `scripts/audit-content.ts --strict`.
- **4.2. Hiện thực hóa dịch vụ chấm âm vị ONNX (`:8001`) và đường ống thu âm WebAudio `16 kHz PCM FIR`**: Suy luận `onnxruntime` CPU `int8` phi khóa, lô CTC `ctc_forward_log_likelihood_batch`, giải mã nhanh `Zero-PyAV`, chuỗi tiền xử lý micro có cổng bảo vệ, bộ lọc `17-tap Sinc FIR` và ước lượng cao độ `MPM/NSDF`.
- **4.3. Hiện thực hóa lộ trình `/hoc`, 5 trò chơi giọng nói, `/phu-huynh`, `/workspace/*` và `/quan-tri/thu-mau`**: Hiện thực hóa trọn vẹn 13 tuyến trang Next.js trên `:3100`, cơ chế khôi phục phiên `F5` qua cookie `HttpOnly` (`0` khóa Web Storage), bảng quản trị học liệu 5 Bậc và phòng thu mẫu nghiên cứu xuất gói `60/20/20`.
- **4.4. Hiện thực hóa ứng dụng di động `apps/mobile`, dựng máy một lệnh và triển khai HTTPS VPS**: Ứng dụng Expo React Native (`147` kiểm thử, xuất bundle Hermes `ios`/`android`), kịch bản dựng máy một lệnh `scripts/local-stack.ts` kèm tài khoản mẫu `@speakup.local` và cụm Docker Compose HTTPS trên VPS `160.250.133.168`.

### Chương 5: Thực nghiệm, kiểm thử và đánh giá kết quả ([CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md](../thesis-report/CHUONG-5-THUC-NGHIEM-KIEM-THU-VA-DANH-GIA.md))
- **5.1. Phương pháp kiểm chứng 10 cổng tự động và phân tách 4 cấp độ bằng chứng (`E-1` → `E-4`)**.
- **5.2. Kết quả thực nghiệm mô hình chấm âm vị `wav2vec2-vi-north-pron-v2` đối sánh `PhoWhisper`**: Toàn bộ số liệu tập mù `test.jsonl` (`804` câu) và `test_eval.jsonl` (`126` ca), phân tích độ trễ CPU `int8`, thực nghiệm chống nhiễu/khử vang và thực nghiệm độ bền mô phỏng biến đổi cao độ – formant trên `val_eval` (`0/94` sai lệch mẫu sạch, [child-robustness-v31.md](../ai/experiments/child-robustness-v31.md)) cùng kết quả 14 cấu hình `PhoWhisper`.
- **5.3. Kết quả kiểm thử đơn vị, tích hợp, đầu-cuối Playwright `13` tuyến, chịu tải và tuân thủ pháp lý**: Tổng hợp kết quả `434` bài kiểm thử Monorepo (`73` contracts + `178` API + `183` Web), `147` bài Mobile, `170` bài giọng nói Python, `46/47` bài kịch bản Python, E2E 3 khung hình, chịu tải 20 luồng đồng thời (`P95 = 205 ms`) và kiểm toán 6 văn bản pháp luật Việt Nam (`10/10` tiêu chí áp dụng đạt).

### Chương 6: Kết luận và hướng phát triển ([CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md))
- **6.1. Tổng kết các kết quả đạt được của đồ án**: Đối chiếu mức độ hoàn thành với mục tiêu đề tài và 15 yêu cầu `R-01` → `R-15`.
- **6.2. Hạn chế thực tế và ranh giới liêm chính học thuật**: Công bố trung thực `G5-01`, `G5-03 = NOT_VERIFIED` (`childConsentFieldDataUsed = false`), giới hạn môi trường Docker WSL2 cục bộ, kiểm thử điện thoại vật lý và giới hạn xóa mức giao diện lưu trữ.
- **6.3. Hướng phát triển tiếp theo**: Lộ trình xin phê duyệt Hội đồng Đạo đức (IRB) để thu mẫu và tái hiệu chuẩn mô hình trên giọng trẻ em thực địa, mở rộng phương ngữ Trung – Nam và thử nghiệm đồng hành dài hạn cùng chuyên viên âm ngữ.
- **6.4. Mức độ sẵn sàng vận hành và trình diễn thực tế**: Khái quát sự sẵn sàng của 5 luồng nghiệp vụ chính trên cụm cục bộ `:3100` và máy chủ HTTPS VPS (chi tiết thao tác và câu hỏi phản biện tách riêng tại thư mục `docs/defense/`).

---

## 2. Bảng Tra Cứu Nhanh Số Liệu Chuẩn Hóa Toàn Kho Mã (`v3.1.0`)

| Hạng mục kỹ thuật | Số liệu chuẩn xác duy nhất | Nguồn đối chứng trong kho mã |
|---|---|---|
| Tên đề tài đăng ký chính thức | **"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"** | `docs/proposal/De_cuong_Duong_Trong_Tuan_1771020715.docx` |
| Yêu cầu hệ thống & kế hoạch | **`15` yêu cầu (`R-01` → `R-15`)**, **`46` hạng mục qua `10` giai đoạn (`G0` → `G9`)** | [SpeakUp_Kids_Proposal_v2.md](../proposal/SpeakUp_Kids_Proposal_v2.md), [backlog.md](../plan/backlog.md) |
| Hợp đồng giao diện lập trình | **`OpenAPI 3.0.3`** gồm **`87` đường dẫn (`paths`) / `98` thao tác (`operations`)**, `0` tuyến giả lập | [openapi.json](../contracts/generated/openapi.json), `scripts/validate-docs.ts` |
| Lược đồ CSDL PostgreSQL | **`27` mô hình Prisma (`models`) + `1` kiểu liệt kê (`JobStatus`)**; sổ cái xóa lưu trên tệp JSONL ngoài CSDL (`reconcileTombstoneLedgerEntries`) | `apps/api/prisma/schema.prisma`, `apps/api/src/platform.ts` |
| Phân quyền RBAC | **`7` mã vai trò hợp đồng** (`PARENT`, `GUARDIAN`, `SPECIALIST`, `TEACHER`, `CONTENT_EDITOR`, `CONTENT_ADMIN`, `ADMIN`) trên **`3` không gian người lớn** | `apps/api/src/security.ts` |
| Giao diện Web Next.js `16.5.1` | **`13` tuyến trang thực tế** chạy trên cổng mặc định **`:3100`** (`0` khóa `localStorage`/`sessionStorage`, giữ phiên `F5` bằng cookie `HttpOnly`) | `apps/web/app/**/page.tsx`, `scripts/local-stack.ts` |
| Giáo trình Ngữ âm 5 Bậc | **`2.606` bài `APPROVED` hợp lệ** (`297 / 598 / 841 / 568 / 302`, `2.605` bài xác thực âm thanh trực tiếp), `320` bài Bắc – Nam, `56` truyện phân nhánh; kho mở rộng `10.000` mục `VALIDATED` | [content-audit.json](../data/content-audit.json), `scripts/audit-content.ts` |
| Tài nguyên âm thanh & hình ảnh | **`3.227` tệp WAV `16 kHz`** (`159` WAV `CC0-1.0`, `378` WAV giáo trình 5 Bậc), **`504` SVG cơ sở** (`474` mục + `30` chủ đề) trên **`588` tổng SVG**, **`474` PNG `240×240`**, `16` PNG minh họa chủ đề | `apps/web/public/`, `scripts/defense-preflight.ts` |
| Mô hình chấm âm vị chính | **`wav2vec2-vi-north-pron-v2`** (`int8` ONNX, `48` âm vị CTC + `NorthernToneHead` 6 thanh): `test.jsonl` (`804` câu) **`PER = 9,95%`**, **`Tone Acc = 91,25%`**; `test_eval.jsonl` (`126` ca) **`F1 = 89,86%`** (`+19,05` điểm phần trăm so với `PhoWhisper` `70,81%`), **`Accuracy = 88,89%`**, **`finalCodaF1 = 92,31%`**, **`falsePraiseRate = 1,59%` (`1/63`)**, McNemar **`35 : 2`**, độ trễ CPU **`P50 = 29,87 ms`** (`/score`) & **`46,43 ms`** (`/quick`) | [eval-final.md](../ai/eval-final.md), [registry.json](../../models/registry.json) |
| Nhánh chép lời dự phòng | **`14` cấu hình `PhoWhisper` ghim `SHA-256`** (`phowhisper-base-vi-5stage-v4` `77,59%` clean/Opus; `phowhisper-small-vi-5stage-v3` `83,62%` clean / `65,61%` 5 Bậc; `calibrated = false`) | `services/speech/engine.py`, [benchmark-report.md](../ai/benchmark-report.md) |
| Bộ kiểm thử tự động | **`434` bài Monorepo** (`73` contracts + `178` API + `183` Web), **`147` bài Mobile**, **`170` bài giọng nói Python**, **`46/47` bài kịch bản Python** (`1` bài bỏ qua có chủ đích do không nạp `torch`), **`14/14` preflight ngoại tuyến (`19/19` trực tuyến)** | `npm test`, `npm run test:mobile`, `services/speech/test_*.py`, `scripts/test_*.py` |
| Pháp lý & ranh giới dữ liệu trẻ | **`6` văn bản pháp luật Việt Nam (`10` `GREEN_PASS`, `0` `RED_FIX_NOW`)**; `childConsentFieldDataUsed = false`; **`G5-01`, `G5-03 = NOT_VERIFIED`** | `scripts/vn-law-audit.ts`, [limitations-matrix.md](limitations-matrix.md) |
