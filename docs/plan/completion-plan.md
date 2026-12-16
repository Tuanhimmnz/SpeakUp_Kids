# Kế Hoạch Hoàn Thiện & Nộp Hồ Sơ Đồ Án Tốt Nghiệp — SpeakUp Kids (`v3.3.0` · ĐH Đại Nam CNTT K17)

Cập nhật ngày **16/12/2026** (`Asia/Ho_Chi_Minh`) tại mốc **`v3.3.0`** theo lộ trình **Đồ án Tốt nghiệp Sinh viên K17 — Khoa Công nghệ thông tin — Trường Đại học Đại Nam (`2026–2027`, GVHD: ThS. Lê Tuấn Anh)**: hoàn tất nộp Đề cương (`10–15/12/2026`), kiểm tra tiến độ (`11–15/01/2027`), chốt hồ sơ trước Tết (`trước 06/02/2027`), nộp Khoa kiểm soát chất lượng (`22/02/2027`) và bảo vệ Đồ án Tốt nghiệp (`08/03–06/06/2027`).

Nguồn chuẩn đối chiếu trạng thái kỹ thuật là [backlog.md](backlog.md), [traceability.md](../quality/traceability.md) và [limitations-matrix.md](../defense/limitations-matrix.md); đề cương đăng ký Khoa CNTT lưu tại `docs/proposal/De_cuong_Duong_Trong_Tuan_1771020715.docx`, kế hoạch tổng thể nộp bài tại [thesis-submission-master-plan.md](thesis-submission-master-plan.md), hướng dẫn cấu trúc thuyết minh tại [thesis-report-chapters-guide.md](../defense/thesis-report-chapters-guide.md) và hồ sơ kiểm tra tiến độ `11–15/01/2027` tại [progress-check-2027-01.md](../defense/progress-check-2027-01.md), tổng quan công trình liên quan tại [related-work.md](../research/related-work.md), khảo sát ngữ liệu chuẩn tại [standard-speech-corpora.md](../research/standard-speech-corpora.md), thực nghiệm độ bền mô phỏng tại [child-robustness-v31.md](../ai/experiments/child-robustness-v31.md), bộ `360` mẫu giọng chuẩn tại [external-standard-corpus-v32.md](../ai/experiments/external-standard-corpus-v32.md) và toàn văn 6 chương thuyết minh kèm báo cáo tiến độ tại [00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md) → [CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md](../thesis-report/CHUONG-6-KET-LUAN-KICH-BAN-BAO-VE-VA-QA.md).

---

## 1. Bức Tranh Hoàn Thiện Hệ Thống Tính Đến Mốc `v3.3.0`

- **Hạ tầng sản xuất khép kín, dựng máy một lệnh & bảo mật phiên đăng nhập**:
  - Hợp đồng giao diện lập trình **`OpenAPI 3.0.3`** gồm đúng **`87` đường dẫn / `98` thao tác** xuất trực tiếp từ lược đồ Zod (`0` tuyến giả lập), lược đồ PostgreSQL 17 gồm đúng **`27` mô hình dữ liệu Prisma** (`+ 1` kiểu liệt kê `JobStatus`), cùng ứng dụng Web Next.js `16.5.1` phục vụ **`13` tuyến trang thực tế** trên cổng mặc định **`:3100`**.
  - Trình điều phối một lệnh `npx tsx scripts/local-stack.ts` tự động khởi tạo `.env` với khóa mật mã ngẫu nhiên riêng biệt (`JWT_SECRET !== OTP_HMAC_SECRET`), đối chiếu mã băm `SHA-256` trọng số mô hình, bật hạ tầng lưu trữ cục bộ (PostgreSQL `:55432`, Redis `:56379`, S3Proxy `:4569`), đồng bộ học liệu âm thanh trước khi gieo dữ liệu, khởi tạo 3 tài khoản mẫu `@speakup.local` ghi thông tin cục bộ tại `.local/demo-accounts.md` và khởi chạy Mailpit (`:1025` / `:8025`), dịch vụ chấm âm vị (`:8001`), Backend API (`:4000`), Worker và Web (`:3100`).
  - Xác thực mật khẩu `scrypt` kết hợp Email OTP / TOTP 2 lớp, khóa tạm tài khoản `423` sau 5 lần nhập sai, khôi phục phiên qua `F5` bằng cookie `HttpOnly` `speakup_rt` (**`0` khóa lưu trên `localStorage` / `sessionStorage`**), hàng rào chặn đọc âm thanh quá hạn `30` ngày ngay lúc truy vấn và sổ cái xóa JSONL độc lập (`reconcileTombstoneLedgerEntries`) chống hồi sinh dữ liệu sau `pg_restore`.
- **Bộ chấm phát âm âm vị & 6 thanh điệu Bắc Bộ `wav2vec2-vi-north-pron-v2` (`int8` ONNX)**:
  - Vận hành thống nhất trên `/hoc`, `/voice-lab` và cả **5 trò chơi tương tác giọng nói** (`/mua-chu`, `/non-la-jump`, `G1`, `G2`, `G3`) không nạp `torch` lúc chạy ([registry.json](../../models/registry.json), [eval-final.md](../ai/eval-final.md)).
  - Tích hợp bộ tách âm vị G2P **`48` đơn vị CTC miền Bắc** có bộ đệm `@lru_cache(2048)`, nhãn chính tả học đường dùng chung (`formatVietnameseG2pUnitDisplay`), đầu phân loại **`NorthernToneHead` 6 thanh** hợp nhất quỹ đạo `1D-Viterbi F0`, chuẩn hóa thanh đạo `Child-VTLN`, tỷ số hợp lý đối thủ `Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1`, quy hoạch động tiến CTC theo lô (`3,4×–3,9×`) và tiền xử lý micro có cổng bảo vệ giữ `0/94` sai lệch trên mẫu sạch `val_eval`.
  - Kết quả tập kiểm thử đóng băng mù giữ bất biến: **`PER = 9,95%`**, **`Tone Acc = 91,25%`** trên `804` câu `test.jsonl`; **`overallMispronunciationF1 = 89,86%`** (`+19,05` điểm phần trăm vượt `PhoWhisper` `70,81%`), **`overallAccuracy = 88,89%`**, **`finalCodaF1 = 92,31%`**, **`falsePraiseRate = 1,59%` (`1/63`)**, kiểm định cặp **McNemar `35 : 2`** trên `126` ca `test_eval.jsonl`, độ trễ CPU **`P50 = 29,87 ms`** (`/score`) và **`46,43 ms`** (`/quick`). Duy trì **14 cấu hình `PhoWhisper` ghim `SHA-256`** làm nhánh dự phòng chép lời mở (`calibrated = false`).
- **Giáo trình Ngữ âm 5 Bậc (`2.606` bài `APPROVED`), hai bề mặt sư phạm & đồng bộ đa nền tảng**:
  - Đạt kiểm toán nghiêm ngặt **`2.606 / 2.606` bài `APPROVED` hợp lệ** (`297 / 598 / 841 / 568 / 302`, `2.605` bài xác thực âm thanh trực tiếp, [content-audit.json](../data/content-audit.json)) phủ **10 nhóm đối lập âm vị** với **`3.227` tệp WAV `16 kHz`**, **`504` tranh SVG cơ sở** (`588` tổng SVG), **`474` ảnh PNG** di động, `320` bài song giọng Bắc – Nam và `56` truyện phân nhánh.
  - Bề mặt trẻ (`/hoc`, `/mua-chu`, `/non-la-jump`) cam kết `0` ký hiệu `%`, ẩn kết quả chi tiết dưới khóa `ParentGateModal`, tích hợp gương khẩu hình cục bộ trên RAM, 10 mặt cắt thanh đạo, 5 hộp ôn tập Leitner (`1/2/4/7/14` ngày) và chế độ *Tăng cường Tiếng Việt vùng đa ngữ*.
  - Góc Phụ huynh `/phu-huynh` cung cấp biểu đồ nhịp đồng hành 7 ngày (`Asia/Ho_Chi_Minh`), thẻ *Gợi ý 5 phút tối nay cùng con* (`16 kHz` + `0,8×`), khay duyệt lượt `UNCLEAR` và phiếu in tuần khổ A4 không chứa thông tin định danh cá nhân; `/workspace/admin` và `/quan-tri/thu-mau` đáp ứng trọn quy trình kiểm duyệt học liệu 5 Bậc và thu mẫu nghiên cứu xuất gói `60/20/20`.
  - Ứng dụng di động `apps/mobile` đạt kiểu tĩnh TS `5.9.3` & `6.0.3`, **`147/147` bài kiểm thử đạt**, đóng gói sạch bundle Hermes cho `ios` & `android`, vùng chạm `>= 48dp` (nút thu `64dp`), trần thu `14s` và xóa tệp tạm trong `finally`.

---

## 2. Đối Chiếu Trạng Thái Backlog (`46` Hạng Mục `G0–G9`)

| Nhóm trạng thái | Các hạng mục trong [backlog.md](backlog.md) | Ý nghĩa khi nộp hồ sơ và bảo vệ |
|---|---|---|
| **Đã hoàn thành & kiểm chứng tự động (`37/46`)** | `G0-01..03, G0-05`, `G1-02..06`, `G2-01..03`, `G3-01`, `G4-01..04`, `G6-01..03`, `G7-01..07`, `G8-01, G8-03`, `G9-01..08` | Đầy đủ mã nguồn sản xuất, `98` thao tác `OpenAPI 3.0.3`, `27` mô hình Prisma, bộ chấm `wav2vec2-vi-north-pron-v2` ONNX `int8`, `454/454` test Monorepo (`73` contracts + `185` API + `196` Web), `147/147` test Mobile, `176/176` test giọng nói Python, `50/51` test kịch bản Python, E2E `85/85` mặt cắt (`28/28` phóng chữ `200%`, `19/19` `Tab`, `6/6` luồng, `0` lỗi), nghiệm thu clone sạch G4 (`2.606` bài & `3` tài khoản `@speakup.local`), `2/2` vòng bắt lỗi ca biên `P0=0, P1=0`, thuyết minh 6 chương, bộ 15 trang chiếu và triển khai HTTPS VPS. |
| **Đạt một phần / Giới hạn công bố trung thực (`9/46`)** | `G0-04` (mic phần cứng điện thoại vật lý), `G1-01` & `G5-02` (Docker WSL2 cục bộ `BLOCKED`, thay bằng Windows Portable thật + Docker Compose VPS `160.250.133.168`), `G3-02` & `G3-03` (thiết bị iPhone/Android vật lý trực tiếp), `G5-01` & `G5-03` (ngữ liệu giọng trẻ em thực địa có phê duyệt IRB giữ `NOT_VERIFIED`), `G8-02` (kho mở rộng `10.000` mục `VALIDATED` chờ người duyệt âm mẫu), `G8-04` (tầng gợi ý biên tập người lớn có phương án dự phòng tất định) | Tổng hợp minh bạch tại [limitations-matrix.md](../defense/limitations-matrix.md) nhằm giữ nghiêm kỷ luật đạo đức nghiên cứu và trung thực khoa học trước Hội đồng. |

---

## 3. Lộ Trình Nghiệm Thu Qua Bảy Chặng Kỹ Thuật (`P0 → P6`)

| Chặng | Trạng thái | Nhóm công việc | Đầu ra bàn giao | Cổng nghiệm thu |
|---|---|---|---|---|
| **P0** Hợp đồng, CSDL & Bảo mật | Hoàn tất `v3.0.0` | `G0-01..05`, [ADR-0007](../adr/0007-github-private-ios-ci.md), [ADR-0017](../adr/0017-v30-unified-cms-5stage-and-4d-voice-games.md) | Hợp đồng Zod / `OpenAPI 3.0.3` **`98` thao tác**, **`27` mô hình Prisma**, giữ phiên `F5` bằng cookie `HttpOnly`, dựng máy một lệnh `scripts/local-stack.ts` | `validate:docs` & `prepush-check` `0` phát hiện |
| **P1** Ứng dụng Di động | Hoàn tất `v3.0.0` | `G3-01..03`, [ADR-0008](../adr/0008-ios-lan-networking.md) | `apps/mobile` đồng bộ 10 nhóm âm, 5 Bậc, lộ trình hôm nay, 5 trò chơi giọng nói, trần thu `14s`, xuất bundle Hermes `ios` & `android` | `test:mobile` `147/147` đạt + TS `5.9/6.0` |
| **P2** Giáo trình 5 Bậc & `/hoc` | Hoàn tất `v3.0.0` | `G4-04, G8-01..03` | `2.606 / 2.606` bài `APPROVED`, `3.227` WAV `16 kHz`, `/hoc` (gương khẩu hình cục bộ, 10 mặt cắt thanh đạo, 5 hộp Leitner), 5 trò chơi giọng nói | `audit-content.ts --strict` `0` lỗi |
| **P3** Quyền riêng tư & Đồng hành | Hoàn tất `v3.0.0` | `G1-02..03, G2-02, G7-04..07` | `FOR UPDATE` + `dataEpoch`, chặn đọc quá 30 ngày, sổ cái xóa JSONL, `/phu-huynh` định tính `0` `%` + phiếu A4 không PII, `/quan-tri/thu-mau` xuất `60/20/20` | `check:vnlaw` `10` `GREEN_PASS` |
| **P4** Mô hình Âm vị ONNX | Hoàn tất `v3.0.0` (`G5-01/03` giữ `PARTIAL`) | `G5-01, G8-04` | `wav2vec2-vi-north-pron-v2` (`int8` ONNX, `F1 = 89,86%`, `PER = 9,95%`, `Tone Acc = 91,25%`, `falsePraiseRate = 1,59%`, `P50 = 29,87 / 46,43 ms`) + 14 mô hình `PhoWhisper` | `176/176` test giọng nói Python + `50/51` test kịch bản |
| **P5** Hồ sơ Đồ án & VPS HTTPS | Hoàn tất `v3.0.0` | `G6-01, G6-02` | Thuyết minh 6 chương, bộ 15 trang chiếu, E2E Playwright `13/13` tuyến × 3 khung hình, máy chủ HTTPS `https://speakup.160-250-133-168.sslip.io` | `defense-preflight --offline` `14/14` đạt |
| **P6** Tổng duyệt & Bảo vệ | Sẵn sàng | `G6-03` | Trình diễn trực tiếp 5 chặng (6 phút 45 giây) trên `:3100` với bộ tài khoản `@speakup.local` theo [demo-runbook.md](../defense/demo-runbook.md) | `defense-preflight` trực tuyến `19/19` đạt |

```mermaid
flowchart LR
  P0["P0 Hợp đồng 98 OpenAPI Ops & 27 Mô hình Prisma"] --> P1["P1 Mobile Expo RN (147 Kiểm thử & Hermes)"]
  P0 --> P2["P2 Giáo trình 2.606 Bài + /hoc Leitner & 5 Trò chơi"]
  P2 --> P3["P3 Khóa dataEpoch + /phu-huynh + /quan-tri/thu-mau"]
  P1 --> P3
  P3 --> P4["P4 wav2vec2-vi-north-pron-v2 ONNX + PhoWhisper"]
  P4 --> P5["P5 Thuyết minh 6 Chương + 15 Trang chiếu + VPS HTTPS"]
  P5 --> P6["P6 Diễn tập 5 Chặng & Bảo vệ Hội đồng"]
```

---

## 4. Quy Trình Biên Dịch iOS Từ Máy Trạm Windows (`\$0` Chi Phí)

```mermaid
flowchart LR
  A["Windows: check:prepush + đẩy mã lên SpeakUp_Kids"] --> B["GitHub Actions macOS runner"]
  B --> C["expo prebuild ios + pod install"]
  C --> D["xcodebuild iphoneos, CODE_SIGNING_ALLOWED=NO"]
  D --> E["Đóng gói Payload thành .ipa, tải tạo tác lên CI"]
  E --> F["Windows tải tạo tác .ipa về máy"]
  F --> G["Sideloadly + Tài khoản Apple cá nhân miễn phí"]
  G --> H["iPhone: Developer Mode, tin cậy chứng chỉ 7 ngày"]
  H --> I["Kiểm tra danh mục R-11 bằng giọng người lớn"]
```

Chi tiết cấu hình mạng nội bộ và cài đặt thiết bị xem tại [ADR-0007](../adr/0007-github-private-ios-ci.md), [ADR-0008](../adr/0008-ios-lan-networking.md) và [ios-runbook.md](../ios-runbook.md).

---

## 5. Quản Trị Rủi Ro Ngày Nộp Bài & Ngày Bảo Vệ

| Tình huống rủi ro | Phương án xử lý đã chuẩn bị sẵn trong hệ thống |
|---|---|
| Microphone hội trường nhiễu mạnh hoặc mất kết nối phần cứng | Chuyển sang phương án dự phòng **B1** trong [demo-runbook.md](../defense/demo-runbook.md): phát mẫu đối âm trên `/voice-lab` hoặc nạp tệp WAV chuẩn `16 kHz` bản quyền mở đi qua 100% đường ống ONNX thật. |
| Hội đồng chất vấn sâu về sự khác biệt giữa `wav2vec2-vi-north-pron-v2` và `PhoWhisper` | Trình bày cơ chế `Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1 + NorthernToneHead 6 thanh` (`F1 = 89,86%` vs `70,81%`, McNemar `35 : 2`, `falsePraiseRate = 1,59%`, `P50 = 29,87 ms`) theo Câu 17 trong [defense-qa.md](../defense/defense-qa.md). |
| Máy tính cá nhân gặp trục trặc phần cứng sát giờ lên bảo vệ | Chuyển mạch tức thời sang máy chủ sản xuất HTTPS cô lập tài nguyên tại **`https://speakup.160-250-133-168.sslip.io`** ([vps-runbook.md](../ops/vps-runbook.md)). |
| Rủi ro kèm nhầm tệp `.env` hoặc dữ liệu cục bộ vào gói mã nguồn nộp Khoa | Bắt buộc chạy `node scripts/prepush-check.mjs --all` (`0 finding(s)`) và đóng gói bằng `git archive` thay vì nén thủ công thư mục làm việc. |
