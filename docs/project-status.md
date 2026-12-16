# Trạng Thái Dự Án SpeakUp Kids (`v3.3.0`)

- **Đề tài Đồ án Tốt nghiệp**: *"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"*
- **Sinh viên thực hiện**: **Dương Trọng Tuấn** — MSV `1771020715` — Lớp `CNTT 17-08` — Khoa Công nghệ thông tin, Trường Đại học Đại Nam
- **Giảng viên hướng dẫn**: **ThS. Lê Tuấn Anh**
- **Phiên bản hiện hành**: **`v3.3.0`** (Cập nhật ngày `16/12/2026`, múi giờ `Asia/Ho_Chi_Minh`)
- **Kho mã nguồn chính thức**: `https://github.com/Tuanhimmnz/SpeakUp_Kids.git` (nhánh phát triển `speakup-main`)
- **Máy chủ sản xuất trực tuyến (HTTPS)**: https://speakup.160-250-133-168.sslip.io ([vps-runbook.md](ops/vps-runbook.md))

---

## 1. Tổng Quan Trạng Thái Kỹ Thuật Hiện Hành (`v3.3.0`)

Nền tảng **SpeakUp Kids `v3.3.0`** đã hoàn thiện toàn bộ 5 luồng nghiệp vụ cốt lõi (đăng ký/OTP/đăng nhập giữ phiên `F5` → khởi tạo hồ sơ trẻ & cấp đồng thuận → thực hành phát âm & chấm âm vị thời gian thực → phụ huynh và chuyên viên theo dõi tiến bộ → quản trị viên kiểm duyệt học liệu 5 Bậc & vận hành phòng thu mẫu), đồng bộ 100% giữa mã nguồn, bộ kiểm thử tự động và hồ sơ thuyết minh – bảo vệ Đồ án Tốt nghiệp.

| Hạng mục hệ thống | Trạng thái & Số liệu kiểm chứng thực tế | Nguồn đối chứng |
|---|---|---|
| **Ứng dụng Web Next.js `16.5.1`** | **`13/13` tuyến trang thực tế** trên cổng mặc định **`:3100`** (`/`, `/about`, `/hoc`, `/library`, `/mua-chu`, `/non-la-jump`, `/phu-huynh`, `/quan-tri/thu-mau`, `/voice-lab`, `/workspace`, `/workspace/admin`, `/workspace/guardian`, `/workspace/specialist`); `0` khóa `localStorage`/`sessionStorage`, khôi phục phiên `F5` qua cookie `HttpOnly` `speakup_rt`. | `apps/web/app/**/page.tsx`, `e2e/run-e2e.ts` |
| **Backend API NestJS (`:4000`) & Hợp đồng** | **`OpenAPI 3.0.3`** gồm **`87` đường dẫn / `98` thao tác** xuất từ Zod (`0` tuyến giả lập); **`7` mã vai trò RBAC hợp đồng** trên **`3` không gian người lớn**; `GET /daily-path` ấm `< 30 ms` không giữ khóa `FOR UPDATE`; phân tầng học liệu quản trị đủ 5 Bậc ưu tiên bài `DRAFT`. | [openapi.json](contracts/generated/openapi.json), `apps/api/src/platform.ts` |
| **Cơ sở dữ liệu & Lưu trữ riêng tư** | PostgreSQL 17 với đúng **`27` mô hình Prisma** (`+ 1` kiểu liệt kê `JobStatus`), Redis 7 / BullMQ, S3Proxy riêng tư; khóa `ChildProfile FOR UPDATE` trên mọi đường ghi/đồng thuận + hàng rào `dataEpoch`; chặn đọc quá `30` ngày; đối chiếu sổ cái xóa JSONL ngoài CSDL (`reconcileTombstoneLedgerEntries`). | `apps/api/prisma/schema.prisma`, [backup-retention.md](architecture/backup-retention.md) |
| **Mô hình chấm âm vị Bắc Bộ (`:8001`)** | **`wav2vec2-vi-north-pron-v2`** (`int8` ONNX phi khóa, `0` phụ thuộc `torch` lúc chạy, `48` âm vị CTC + `NorthernToneHead` 6 thanh + `1D-Viterbi F0` + `Child-VTLN` + `GOP/LLR v2.1`): tập mù `test.jsonl` (`804` câu) **`PER = 9,95%`**, **`Tone Acc = 91,25%`**; `test_eval.jsonl` (`126` ca) **`F1 = 89,86%`** (`+19,05` điểm phần trăm so với `PhoWhisper`), **`Accuracy = 88,89%`**, **`finalCodaF1 = 92,31%`**, **`falsePraiseRate = 1,59%`**, McNemar **`35 : 2`**, **`P50 = 29,87 / 46,43 ms`**. | [eval-final.md](ai/eval-final.md), [registry.json](../models/registry.json) |
| **Nhánh dự phòng `PhoWhisper` & Chỉ mục** | **`14` cấu hình `PhoWhisper` ghim `SHA-256`** (`phowhisper-base-vi-5stage-v4`, `phowhisper-small-vi-5stage-v3`, `promptUsed: false`, `calibrated: false`); bộ phân loại chỉ mục học liệu người lớn 6 đầu `vi_10k_brain_v1.npz` (`7,16 MiB`, `0,64 ms/truy vấn`, cách ly tuyệt đối dữ liệu trẻ em). | `services/speech/engine.py`, [benchmark-report.md](ai/benchmark-report.md) |
| **Giáo trình Ngữ âm 5 Bậc & Học liệu** | **`2.606 / 2.606` bài `APPROVED` hợp lệ** (`297 / 598 / 841 / 568 / 302`, `2.605` bài xác thực âm thanh trực tiếp) qua 10 nhóm âm vị; **`3.227` tệp WAV `16 kHz`** (`159` WAV `CC0-1.0`, `378` WAV giáo trình 5 Bậc); **`504` SVG cơ sở** (`588` tổng SVG); **`474` PNG** di động; kho mở rộng `10.000` mục `VALIDATED`. | [content-audit.json](data/content-audit.json), `scripts/audit-content.ts` |
| **Ứng dụng Di động (`apps/mobile`)** | Expo SDK 57 / React Native 0.86 dùng chung `@speakup/contracts`; sạch kiểu tĩnh TS `5.9.3` & `6.0.3`; **`147/147` bài kiểm thử đạt**; xuất thành công bundle Hermes cho `ios` & `android`; vùng chạm `>= 48dp` (nút thu `64dp`), trần thu `14s`, xóa tệp tạm trong `finally`. | `apps/mobile/`, [ADR-0007](adr/0007-github-private-ios-ci.md) |
| **Dựng máy một lệnh & Tài khoản mẫu** | `npx tsx scripts/local-stack.ts` tự động thiết lập môi trường, kiểm mã băm mô hình, bật hạ tầng, đồng bộ âm thanh, gieo dữ liệu và tạo 3 tài khoản mẫu `@speakup.local` (`phuhuynh@`, `chuyengia@`, `quantri@`) với mật khẩu ngẫu nhiên theo máy tại `.local/demo-accounts.md`. | [README.md](../README.md), `scripts/local-stack.ts` |

---

## 2. Kết Quả 10 Cổng Kiểm Định Chất Lượng Tự Động

Toàn bộ kho mã được kiểm soát chặt chẽ qua 10 cổng kiểm định tự động độc lập:

1. **Kiểm kiểu tĩnh Monorepo (`npm run typecheck`)**: **ĐẠT** (`0` lỗi trên `contracts`, `api`, `web`, `scripts`).
2. **Kiểm kiểu tĩnh Di động (`npm run typecheck:mobile`)**: **ĐẠT** (`0` lỗi trên cả TypeScript `5.9.3` và `6.0.3`).
3. **Kiểm thử đơn vị & tích hợp Monorepo (`npm test`)**: **`454/454` bài đạt** (`73` contracts + `185` API + `196` Web).
4. **Kiểm thử ứng dụng Di động (`npm run test:mobile`)**: **`147/147` bài đạt** (+ đóng gói sạch `npx expo export` cho `ios` & `android`).
5. **Kiểm thử dịch vụ Tiếng nói & Kịch bản Python**: **`176/176` bài giọng nói đạt** (`services/speech`) và **`50/51` bài kịch bản đạt** (`scripts/test_*.py`, `1` bài bỏ qua có chủ đích do runtime sản xuất chỉ nạp `onnxruntime`, không nạp `torch`).
6. **Kiểm toán tuân thủ pháp lý Việt Nam (`npm run check:vnlaw`)**: **`10` `GREEN_PASS`, `1` `GRAY_NA`, `0` `RED_FIX_NOW`** trên 6 văn bản pháp luật (`91/2025/QH15`, `356/2025/NĐ-CP`, `102/2016/QH13`, `24/2018/QH14`, `116/2025/QH15`, `134/2025/QH15`).
7. **Kiểm toán học liệu nghiêm ngặt (`npx tsx scripts/audit-content.ts --strict`)**: **`2.606 / 2.606` bài `APPROVED` hợp lệ** (`invalidCount = 0`).
8. **Kiểm định cấu trúc tài liệu & hợp đồng (`npm run validate:docs`)**: **ĐẠT** (bảo toàn mã băm đề cương nguồn, `15` yêu cầu, `46` hạng mục backlog, `10` giai đoạn, `>= 5` biểu đồ tuần tự, `98` thao tác OpenAPI và `100%` liên kết nội bộ hợp lệ).
9. **Kiểm tra sẵn sàng bảo vệ (`npx tsx scripts/defense-preflight.ts`)**: **`14/14` cổng ngoại tuyến đạt** (`--offline`) và **`19/19` cổng trực tuyến đạt** khi cụm dịch vụ đang chạy.
10. **Chốt chặn bảo mật gói mã nguồn (`node scripts/prepush-check.mjs --all`)**: **`0` phát hiện** (chặn tuyệt đối khóa bí mật, `.env`, tệp âm thanh và nhị phân cá nhân), đi kèm cổng kiểm thử trình duyệt đầu-cuối Playwright `e2e/run-e2e.ts` đạt **`85/85` mặt cắt** (`13/13` tuyến × 3 khung hình, **`28/28` phóng chữ `200%`**, **`19/19` điều hướng `Tab`**, **`6/6` luồng nghiệp vụ**, `0` lỗi), nghiệm thu dựng máy một lệnh từ bản sao chép sạch (`G4`: `2.606` bài `APPROVED` & `3` tài khoản `@speakup.local`) và **`2/2` vòng bắt lỗi ca biên liên tiếp sạch `P0=0, P1=0`**.

---

## 3. Các Hạng Mục Nghiên Cứu & Hoàn Thiện Trọng Tâm Trong `v3.0.0` – `v3.3.0`

- **Tự chủ phông chữ tĩnh `.woff2` tiếng Việt, Giao diện iPhone gọn màn đầu tiên & Kích hoạt Micro đồng bộ mọi vai trò (`v3.3.0`)**:
  - Nhúng trực tiếp `9` tệp phông chữ tĩnh `.woff2` (`Be Vietnam Pro` `400..800` & `Nunito` `600..900`) bao phủ `100%` dấu tiếng Việt 6 thanh điệu trên động cơ WebKit CoreText (xóa triệt để hiện tượng rơi phông trên iPhone Retina `3x`), kết hợp đại tu giao diện di động (`390×844`, `375×812`, `360×740`) với thanh đầu trang nền đặc `1` dòng, `0` gạch chân thẻ điều hướng, đưa Thẻ Từ Vựng + Nghe Mẫu + Nút Micro chính nằm trọn trong màn hình đầu tiên (`above-the-fold`) và đạt `0px` tràn ngang khi phóng chữ `200%` trên cả `/about` lẫn `/phu-huynh`.
  - Cưỡng chế gọi `navigator.mediaDevices.getUserMedia` đồng bộ ngay ở dòng đầu tiên của sự kiện chạm (`0` lệnh `fetch` mạng chạy trước `getUserMedia`) trên mọi tuyến luyện tập cho đủ 5 vai trò/ngữ cảnh (`Guest` 1 chạm trực tiếp, `ADMIN` / `SPECIALIST` / `PARENT` chưa tạo hồ sơ trẻ chấm thử trực tiếp qua ONNX `:8001` `~40 ms`, và hồ sơ trẻ có đồng thuận), kèm thanh hướng dẫn mở Safari khi phát hiện trình duyệt nhúng (`Zalo`, `Messenger`, `Facebook`) và cổng E2E `Flow 7` trên **Playwright WebKit Retina `390×844 @ 3x`**.

- **Tương thích thu âm toàn diện trên iPhone (iOS Safari / WKWebView) & Bộ `360` mẫu giọng chuẩn nguồn mở (`v3.2.0`)**:
  - Xây dựng mô-đun mở khóa âm thanh đồng bộ trong nhịp chạm (`ios-safe-audio.ts`, `ios-voice-capture.ts`) trên toàn bộ 11 bề mặt thu/phát âm thanh Web (`/`, `/hoc`, `/mua-chu`, `/non-la-jump`, `G1..G5`, `/voice-lab`, `/quan-tri/thu-mau`): tự động phục hồi trạng thái `'interrupted'` của WebKit, thu 3 tầng ưu tiên xuất `16 kHz PCM16 WAV` ngay trên trình duyệt (kể cả khi thiếu `MediaRecorder` trong WKWebView), đồng bộ cấp đồng thuận 1 chạm cho trẻ `7–8` tuổi, kết hợp nhận diện chữ ký byte tại `apps/api` và giải mã đa container (`fMP4 AAC`, `ADTS aac`, `CoreAudio caf`, `WAV 44,1/48 kHz`) tại `services/speech/audio.py`.
  - Khảo sát pháp lý 5 kho ngữ liệu mở ([standard-speech-corpora.md](research/standard-speech-corpora.md)) và xây dựng kịch bản tái lập `scripts/data/build_standard_vietnamese_corpus.py` tuyển chọn **`360` mẫu giọng người lớn chuẩn phòng thu `16 kHz`** (`3.752` âm tiết, `36` mẫu × `10` nhóm âm Bắc Bộ từ `Lingua Libre CC0-1.0`, `LSVSC Northern CC-BY-4.0`, `Infore1 25h CC-BY-4.0`; `SNR` trung bình `36,86 dB`, `0%` cắt ngọn, cặp `l/n` khớp `100,00%`, `childConsentFieldDataUsed = false`; chi tiết tại [external-standard-corpus-v32.md](ai/experiments/external-standard-corpus-v32.md)).

- **Nghiên cứu học thuật, độ bền mô phỏng giọng trẻ & hồ sơ kiểm tra tiến độ `v3.1.0` (không mở rộng tính năng)**:
  - Tổng hợp `13` công trình khoa học có DOI kiểm chứng được ([related-work.md](research/related-work.md)) bao phủ `VLSP 2023 VMD` (tập giọng trẻ 5–7 tuổi của `SoICT–HUST` & Hội Tâm lý – Giáo dục học Việt Nam), `LingWav2Vec2`, chuỗi nghiên cứu chuẩn âm vị trẻ Bắc Bộ `PCC-S`/`PCC-D` của Ben Phạm & Sharynne McLeod (2016, 2019) và bảng đối sánh trực diện 7 tiêu chí với `Speech Blubs`, `Duolingo ABC`, `Khan Academy Kids`, `VietSLP / VSA`, kèm bộ công văn xin cấp quyền ngữ liệu tại [data-request-letters.md](research/data-request-letters.md).
  - Thiết lập kịch bản đánh giá độ bền mô phỏng nâng cao độ (`+2/+4/+6` nửa cung) và dịch formant / phổ (`×1,10/×1,20`) trên tập xác thực `.local/data/manifests/val_eval.jsonl` (`N = 94`, `childConsentFieldDataUsed = false`, `0` chạm tập `test`, [child-robustness-v31.md](ai/experiments/child-robustness-v31.md)); nâng trần theo dõi `MAX_F0_HZ = 620 Hz` và chuẩn hóa bao hình formant cepstral 2 chiều giữ `0/94` lệch phán quyết trên mẫu gốc (`l/n F1 = 96,30%` với `0,00%` khen nhầm) đồng thời nâng `freq_axis_x1.20` thêm `+1,94` điểm phần trăm (`+2,00 pp` trên `adult_clean`).
  - Hoàn thiện hồ sơ kiểm tra tiến độ `50–60%` kỳ `11–15/01/2027` ([progress-check-2027-01.md](defense/progress-check-2027-01.md), [progress-slides-outline.md](defense/progress-slides-outline.md), [advisor-meeting-brief.md](defense/advisor-meeting-brief.md)), tinh chỉnh lời dẫn cặp `l/n` trên `/phu-huynh` theo hướng rèn chuẩn chính tả học đường phi bệnh lý (`PCC-S`/`PCC-D`), chuyển thanh bước `.turn-stepper` sang lưới `2×2` dưới `480px` và đạt `0px` tràn ngang trên `/about` ở `360×740` khi phóng chữ `200%`.

- **Xử lý dứt điểm hiệu năng và tương tranh Backend (`apps/api`, `services/speech`)**:
  - Loại bỏ việc giữ khóa `ChildProfile FOR UPDATE` trên truy vấn chỉ đọc `GET /v1/children/:id/daily-path` (vẫn bảo toàn tuyệt đối khóa `FOR UPDATE` ở mọi giao dịch ghi và thu hồi đồng thuận), đưa thời gian đáp ứng khi ấm xuống `< 30 ms` và triệt tiêu lỗi `500 P2028`.
  - Sửa truy vấn `GET /v1/admin/exercises` ưu tiên bài `DRAFT` và bài vừa chỉnh sửa đồng thời phân tầng đại diện đủ cả 5 `CURRICULUM_STAGES`.
  - Tối ưu hạn mức OTP theo IP/tài khoản sau mạng NAT, nâng thời hạn `accessToken` mặc định lên `2h` cho phiên bảo vệ, bổ sung khôi phục phiên `F5` qua cookie `HttpOnly` `speakup_rt` (trả `204 No Content` êm ái cho vai Khách chưa đăng nhập để giữ `0` lỗi console), nâng ngưỡng thời lượng mặc định `/pronunciation-quick` lên `3,0s` cho từ ghép 2 tiếng và Việt hóa trọn vẹn gợi ý chính tả học đường (`'oai'/` `'eo'/` `'oa'`).
- **Chuẩn hóa giao diện Web `13` tuyến & Mobile không tràn ngang, đúng rào đạo đức (`apps/web`, `apps/mobile`)**:
  - Khóa chặt chi tiết điểm và lời chép dưới cổng xác nhận người lớn (`supervisingAdultMode`); sửa triệt để tràn ngang ở khung di động `360×740` và `390×844` trên `/` và `/phu-huynh`; nâng độ tương phản thẻ đang chọn trên `/workspace` đạt chuẩn WCAG AA; thay nhãn lộ nguồn gốc nhạy cảm bằng *"Tăng cường Tiếng Việt vùng đa ngữ"*; bổ sung khung tải (skeleton), thông báo lỗi có nút thử lại và điều hướng rõ ràng khi tài khoản chưa có hồ sơ trẻ.
  - Khắc phục đóng băng đồng hồ đếm ngược OTP, thoát an toàn khi `mfaPendingToken` hết hạn, đặt `setBusy(false)` trong `finally` trên toàn bộ thao tác quản trị và chặn lỗi `403` console trên `/quan-tri/thu-mau` khi người dùng không phải quản trị viên truy cập.
- **Chuẩn hóa toàn bộ Hồ sơ Thuyết minh 6 Chương & Gói Bảo vệ (`docs/**`, `scripts/defense-preflight.ts`)**:
  - Thống nhất tên đề tài đăng ký chính thức tại Trường Đại học Đại Nam trên toàn bộ 7 tệp `docs/thesis-report/*.md` và `docs/defense/*.md`; bổ sung đầy đủ các tiểu mục theo mẫu đề cương Khoa CNTT (`1.3 Phương pháp thực hiện`, `2.4 Công nghệ xây dựng hệ thống`, `3.1 Phân tích yêu cầu`, `3.2.1 Biểu đồ Use Case`, `3.2.2 Biểu đồ Activity`, `3.3.3 Thiết kế giao diện`); loại bỏ 3 tên bảng không tồn tại trong mã nguồn và mô tả chính xác `27` mô hình Prisma cùng sổ cái xóa JSONL; cập nhật `PF-12` kiểm tra đủ `13` tuyến Web trên cổng `:3100`.

---

## 4. Tóm Tắt Các Cột Mốc Phát Triển Chính Của Dự Án

| Giai đoạn / Phiên bản | Nội dung kỹ thuật cốt lõi đã hoàn thành |
|---|---|
| **Khởi tạo & Nền tảng (`G0 → G4`)** | Thiết lập Monorepo TypeScript, hợp đồng Zod → OpenAPI, máy trạng thái `PracticeAttempt` 10 bước, khóa bi quan `SELECT ... FOR UPDATE` + `dataEpoch`, lưu trữ S3 riêng tư hạn định 30 ngày, báo cáo tiến bộ `Asia/Ho_Chi_Minh` và chuỗi hiệu đính `ReviewRevision`. |
| **Đa nền tảng & Triển khai VPS (`G5 → G9`)** | Xây dựng ứng dụng di động Expo React Native (`withLocalPrivacy.cjs`, đường ống biên dịch `.ipa` không ký trên GitHub Actions [ADR-0007](adr/0007-github-private-ios-ci.md)), diễn tập sao lưu – đối chiếu sổ cái xóa và vận hành cụm Docker Compose HTTPS trên VPS. |
| **Giáo trình 5 Bậc & Trò chơi Giọng nói (`v1.0 → v1.9`)** | Mở rộng và kiểm toán kho **`2.606` bài `APPROVED`** phủ 10 nhóm âm vị qua 5 Bậc (`3.227` WAV `16 kHz`, `504` SVG cơ sở), lộ trình hằng ngày `/hoc` với 5 hộp ôn tập Leitner, Góc Phụ huynh `/phu-huynh` (`0` `%`), Phòng thu mẫu `/quan-tri/thu-mau` và đường ống thu âm trình duyệt `16 kHz PCM FIR`. |
| **Mô hình Âm vị ONNX Bắc Bộ (`v2.0 → v2.9`)** | Huấn luyện, lượng tử hóa `int8` và hiệu chuẩn bất giao người đọc mô hình **`wav2vec2-vi-north-pron-v2`** (`F1 = 89,86%`, `falsePraiseRate = 1,59%`, `P50 = 29,87 / 46,43 ms`), vector hóa lô CTC `3,4×–3,9×`, tiền xử lý micro khử xung/lọc hài nguồn/khử vang lớp học có điều kiện và nhãn chính tả học đường dùng chung. |
| **Hoàn thiện Đồng bộ & Chốt Hồ sơ (`v3.0.0`)** | Cứng hóa toàn diện 5 luồng nghiệp vụ chính trên cả `13` tuyến Web (`:3100`) và Mobile (`147` kiểm thử), dựng máy một lệnh `scripts/local-stack.ts` kèm tài khoản mẫu `@speakup.local`, khôi phục phiên `F5` bằng cookie `HttpOnly` và chuẩn hóa toàn bộ hồ sơ thuyết minh 6 chương + gói bảo vệ 15 trang chiếu. |
| **Nghiên cứu, Độ bền Mô phỏng & Hồ sơ Tiến độ (`v3.1.0`)** | Bổ sung khảo sát `13` nguồn khoa học (`VLSP 2023 VMD`, `LingWav2Vec2`, `PCC-S`/`PCC-D`) + đối sánh 4 ứng dụng/công cụ, thực nghiệm độ bền mô phỏng cao độ/formant trên `val_eval.jsonl` (`N = 94`, `170` test giọng nói Python), tinh chỉnh lời dẫn `l/n` phi bệnh lý + sửa tràn chữ `200%` trên `360×740` (`434` test Monorepo) và đóng gói hồ sơ kiểm tra tiến độ `11–15/01/2027`. |
| **Thu âm Đa nền tảng iOS Safari & Ngữ liệu Chuẩn (`v3.2.0`)** | Hợp nhất kiến trúc thu âm 3 tầng tương thích iPhone Safari / WKWebView cùng bộ giải mã `fMP4/AAC/CAF/WAV` trên 11 bề mặt Web (`444` test Monorepo, `176` test giọng nói Python, `Flow 6` E2E iOS) và bổ sung bộ `360` mẫu giọng người lớn chuẩn phòng thu nguồn mở phủ đều 10 nhóm âm Bắc Bộ (`50/51` test kịch bản Python). |
| **Phông tĩnh Tiếng Việt, Giao diện iPhone & Mở Micro Tức thì (`v3.3.0`)** | Nhúng tự chủ `9` tệp phông tĩnh `.woff2` (`Be Vietnam Pro` + `Nunito`) chuẩn WebKit CoreText, bố cục iPhone gọn màn đầu tiên (`0px` tràn zoom `200%`), kích hoạt `getUserMedia` đồng bộ `0` `fetch` chặn trước cho mọi vai trò (`Guest`, `ADMIN`, `SPECIALIST`, `PARENT`) và khóa E2E `Flow 1..7` trên WebKit Retina `3x` (`454` test Monorepo). |

---

## 5. Ranh Giới Liêm Chính Học Thuật & Giới Hạn Công Bố Trung Thực

Chi tiết ma trận 4 cấp độ bằng chứng (`E-1` → `E-4`) và đối chiếu từng yêu cầu `R-01` → `R-15` được duy trì tại [traceability.md](quality/traceability.md) và [limitations-matrix.md](defense/limitations-matrix.md):

1. **Ngữ liệu giọng nói trẻ em thực địa (`G5-01`, `G5-03 = NOT_VERIFIED`)**: Tuân thủ Điều 24 Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`, đồ án không tự ý thu thập giọng trẻ em 4–8 tuổi khi chưa có phê duyệt của Hội đồng Đạo đức (`childConsentFieldDataUsed = false`).
2. **Môi trường Docker WSL2 cục bộ (`BLOCKED`)**: Thay thế hoàn chỉnh bằng hạ tầng Windows Portable thật 100% qua `scripts/local-stack.ts` và cụm Docker Compose HTTPS trên VPS Linux `160.250.133.168`.
3. **Thiết bị điện thoại vật lý thực địa (`PARTIAL`)**: Đã kiểm chứng kiểu tĩnh TS 5.9/6.0, `147/147` bài kiểm thử và đóng gói bundle Hermes cho `ios` & `android`; kiểm thử phần cứng trực tiếp phụ thuộc thiết bị vật lý cắm kèm.
4. **Giới hạn xóa vật lý ổ cứng SSD (`PARTIAL`)**: Xác minh `HEAD 404` và sổ cái xóa JSONL đảm bảo dữ liệu biến mất ở tầng giao diện lưu trữ và CSDL, không tuyên bố quá mức là xóa từ tính cấp phần cứng.
