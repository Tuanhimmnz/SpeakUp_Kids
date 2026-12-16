# Kế Hoạch Tổng Thể Nộp Hồ Sơ Đồ Án Tốt Nghiệp & Điều Phối Bảo Vệ Hội Đồng — SpeakUp Kids (`v3.0.0`)

- **Ngày cập nhật**: `16/12/2026` (`Asia/Ho_Chi_Minh`)
- **Phiên bản hệ thống**: **SpeakUp Kids `v3.0.0`** — đề tài đăng ký *"Xây dựng nền tảng luyện nói tương tác và theo dõi tiến bộ cho trẻ gặp khó khăn trong phát triển ngôn ngữ"* (Sinh viên: **Dương Trọng Tuấn** — MSV `1771020715` — Lớp `CNTT 17-08`, Giảng viên hướng dẫn: **ThS. Lê Tuấn Anh**, Khoa Công nghệ thông tin — Trường Đại học Đại Nam)
- **Mục tiêu cốt lõi**: Đảm bảo đồng bộ 100% giữa **(1) Hệ thống phần mềm đa nền tảng Web (`13` tuyến trên `:3100`) + Mobile (`142` kiểm thử) + API (`:4000`, `98` thao tác `OpenAPI 3.0.3`) + Dịch vụ chấm âm vị ONNX (`:8001`)**, **(2) Cuốn Thuyết minh Đồ án 6 Chương & Bộ `15` Trang trình chiếu `16:9`**, **(3) Chuỗi 10 cổng kiểm định tự động + kịch bản dựng máy một lệnh `scripts/local-stack.ts`**, và **(4) Công bố trung thực 4 cấp độ bằng chứng (`E-1..E-4`) trước Hội đồng**.

---

## 1. Kiến Trúc Tổng Thể & Bốn Trụ Cột Đóng Góp Kỹ Thuật Của Đồ Án

```mermaid
flowchart TB
  subgraph Client["1. Tầng Giao Diện Đa Nền Tảng (Next.js 16.5.1 :3100 & Expo React Native)"]
    ChildUI["Bề mặt Trẻ (/hoc, /mua-chu, /non-la-jump): Gương khẩu hình cục bộ, 10 mặt cắt thanh đạo, 5 hộp Leitner, 5 trò chơi giọng nói"]
    AdultUI["Không gian Người lớn (/phu-huynh, /workspace/guardian, /workspace/specialist, /workspace/admin, /quan-tri/thu-mau)"]
    PublicUI["Khám phá & Thử giọng (/, /about, /library, /voice-lab): Nghe đối âm 1,0x / 0,8x giữ nguyên cao độ"]
  end

  subgraph CoreAPI["2. Tầng Nghiệp Vụ & Bảo Mật Quyền Riêng Tư (NestJS :4000 — 87 Paths / 98 OpenAPI 3.0.3 Ops)"]
    AuthRBAC["7 Vai trò RBAC trên 3 không gian người lớn · Email OTP / TOTP 2 lớp · Giữ phiên F5 bằng cookie HttpOnly (0 Web Storage)"]
    EpochFence["SELECT ... FOR UPDATE trên đường ghi · Hàng rào dataEpoch · Chặn đọc quá 30 ngày · Đối chiếu sổ cái xóa JSONL"]
    EvalNFC["Chuẩn hóa Unicode NFC giữ 6 thanh điệu · Nhãn chính tả học đường · Gióng hàng câu dài Needleman–Wunsch"]
  end

  subgraph DataQueue["3. Tầng Lưu Trữ Bền Vững & Hàng Đợi (127.0.0.1 / Docker VPS)"]
    PG["PostgreSQL 17: 27 mô hình Prisma · 2.606 bài APPROVED qua 5 Bậc + 10.000 mục VALIDATED"]
    RedisQ["Redis 7 + BullMQ Worker (kiểm soát tải 429 QUEUE_BUSY, trần đọc luồng 512 KiB)"]
    S3Priv["S3Proxy Riêng tư (lưu trữ hạn định 30 ngày + CleanupTask xác minh HEAD 404)"]
  end

  subgraph SpeechSvc["4. Tầng Xử Lý Tín Hiệu Tiếng Nói Phi Trạng Thái (:8001 & Chỉ mục :8002)"]
    PronONNX["Bộ chấm âm vị chính wav2vec2-vi-north-pron-v2 (int8 ONNX · 48 âm vị CTC · NorthernToneHead 6 thanh · Child-VTLN)"]
    AsrFallback["Nhánh chép lời dự phòng 14 mô hình PhoWhisper ghim SHA-256 (promptUsed: false, calibrated: false)"]
    LocalIndex["Chỉ mục học liệu người lớn 6 đầu vi_10k_brain_v1.npz (7,16 MiB · 0,64 ms · cách ly tuyệt đối dữ liệu trẻ em)"]
  end

  Client --> CoreAPI
  CoreAPI --> DataQueue
  DataQueue --> SpeechSvc
  CoreAPI --> SpeechSvc
```

### Bốn đóng góp kỹ thuật trọng tâm trình bày khi nộp bài và bảo vệ:
1. **Mô hình chấm phát âm cấp âm vị & 6 thanh điệu Bắc Bộ `wav2vec2-vi-north-pron-v2` (`int8` ONNX)**:
   - Loại bỏ thiên kiến tự sửa lỗi nói ngọng của bộ giải mã ngôn ngữ subword BPE bằng đầu CTC `48` âm vị Bắc Bộ, đầu phân loại 6 thanh `NorthernToneHead` kết hợp quỹ đạo `1D-Viterbi F0`, chuẩn hóa thanh đạo `Child-VTLN` và tỷ số hợp lý đối thủ `Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1` ([eval-final.md](../ai/eval-final.md), [registry.json](../../models/registry.json)).
   - Trên tập kiểm thử đóng băng mù: đạt **`PER = 9,95%`**, **`Tone Acc = 91,25%`** trên `804` câu `test.jsonl`; đạt **`overallMispronunciationF1 = 89,86%`** (`+19,05` điểm phần trăm vượt `PhoWhisper` `70,81%`), **`overallAccuracy = 88,89%`**, **`finalCodaF1 = 92,31%`**, **`falsePraiseRate = 1,59% <= 15%`** (`1/63` ca) và thắng kiểm định cặp **McNemar `35 : 2`** trên `126` ca `test_eval.jsonl` ở độ trễ CPU `int8` **`P50 = 29,87 ms`** (`/score`) và **`46,43 ms`** (`/quick`), không nạp `torch` lúc chạy.
   - Song hành cùng **14 cấu hình `PhoWhisper` ghim `SHA-256`** (`phowhisper-base-vi-5stage-v4`, `phowhisper-small-vi-5stage-v3`) làm nhánh dự phòng cho câu kể chuyện mở (`calibrated = false`).
2. **Giáo trình Ngữ âm 5 Bậc (`2.606` bài `APPROVED`), Lộ trình `/hoc` Leitner 5 Hộp & 5 Trò chơi Giọng nói**:
   - Kiểm toán nghiêm ngặt **`2.606 / 2.606` bài `APPROVED` hợp lệ** (`297 / 598 / 841 / 568 / 302`, `2.605` bài xác thực âm thanh trực tiếp) phủ **10 nhóm đối lập âm vị** với **`3.227` tệp WAV `16 kHz`**, **`504` tranh SVG cơ sở** (`588` tổng SVG), **`474` ảnh PNG** di động, `320` bài song giọng Bắc – Nam và `56` truyện phân nhánh.
   - Tách bạch hai bề mặt sư phạm: bề mặt trẻ `0` ký hiệu `%`, ẩn chi tiết dưới khóa `ParentGateModal`, tích hợp gương khẩu hình trên RAM, 10 mặt cắt thanh đạo, 5 hộp ôn tập Leitner (`1/2/4/7/14` ngày), chế độ *Tăng cường Tiếng Việt vùng đa ngữ* và đường ống thu âm trình duyệt `16 kHz PCM FIR` (`+5,671 dB` dải cao) cho 5 trò chơi tương tác giọng nói kèm trần `<= 20` phút/ngày/nguồn.
3. **Kiến trúc bảo vệ dữ liệu trẻ em theo thiết kế tuân thủ 6 văn bản pháp luật Việt Nam**:
   - Khóa dòng `SELECT ... FOR UPDATE` trên mọi đường ghi/thay đổi đồng thuận kết hợp hàng rào `dataEpoch` hủy tức thời kết quả worker trả muộn; khôi phục phiên qua `F5` bằng cookie `HttpOnly` (`0` khóa `localStorage`/`sessionStorage`); lưu trữ âm thanh hạn định 30 ngày kèm hàng rào chặn đọc quá hạn ngay lúc truy vấn; đối chiếu sổ cái xóa JSONL (`reconcileTombstoneLedgerEntries`) sau `pg_restore`; đạt `10/10` tiêu chí áp dụng trên 6 văn bản pháp luật Việt Nam (`91/2025/QH15`..`134/2025/QH15`).
4. **Hệ thống kiểm chứng 10 cổng tự động, dựng máy một lệnh & triển khai sản xuất HTTPS**:
   - Dựng trọn cụm cục bộ bằng một lệnh `npx tsx scripts/local-stack.ts` (khởi tạo sẵn 3 tài khoản mẫu `@speakup.local`); vận hành trực tuyến HTTPS tại **https://speakup.160-250-133-168.sslip.io**; đạt **`407/407` bài kiểm thử Monorepo**, **`142/142` bài Mobile**, **`161/161` bài giọng nói Python**, **`46/47` bài kịch bản Python**, **`14/14` cổng `defense-preflight --offline` (`19/19` trực tuyến)** và E2E Playwright `13/13` tuyến × 3 khung hình.

---

## 2. Lịch Trình Đếm Ngược Theo Mốc Học Vụ Khoa CNTT — Trường Đại Học Đại Nam

| Mốc học vụ | Trọng tâm công việc | Đầu ra bàn giao | Lệnh kiểm chứng bắt buộc |
|---|---|---|---|
| **Kiểm tra tiến độ (`11–15/01/2027`)** | Báo cáo tiến độ hoàn thiện toàn bộ 5 luồng nghiệp vụ chính trên `:3100` và VPS HTTPS, trình bày số liệu kiểm thử thực tế và bản thảo 6 chương thuyết minh. | Báo cáo [00-TIEN-DO-THUC-HIEN-DU-AN.md](../thesis-report/00-TIEN-DO-THUC-HIEN-DU-AN.md), bản chạy trực tiếp trên `:3100` với bộ tài khoản `@speakup.local`. | `npx tsx scripts/local-stack.ts`<br>`npm test` & `npm run test:mobile` |
| **Chốt hồ sơ trước Tết (`trước 06/02/2027`) & Nộp Khoa kiểm soát chất lượng (`22/02/2027`)** | Rà soát lần cuối cuốn Thuyết minh 6 Chương `.docx`, bộ `15` Trang chiếu `.pptx`, gói mã nguồn sạch bí mật và kịch bản trình diễn [demo-runbook.md](../defense/demo-runbook.md). | 1. Quyển thuyết minh `Do_An_Tot_Nghiep_SpeakUp_Kids_V31_Full_6_Chuong.docx`.<br>2. Bộ 15 trang chiếu `Slide_Bao_Ve_Do_An_SpeakUp_Kids_V32_15_Slides.pptx`.<br>3. Gói mã nguồn sạch vượt qua `prepush-check.mjs`. | `npm run validate:docs`<br>`npx tsx scripts/defense-preflight.ts --offline --no-write`<br>`node scripts/prepush-check.mjs --all` |
| **Tổng duyệt `T-1 ngày` & Bảo vệ Hội đồng (`08/03–06/06/2027`)** | Diễn tập bấm giờ thuyết trình `12–14 phút` + trình diễn trực tiếp 5 chặng `6 phút 45 giây`; ôn kỹ 18 câu hỏi trong [defense-qa.md](../defense/defense-qa.md). | Cụm cục bộ `:3100` + `:4000` + `:8001` + `:8025` đã làm ấm mô hình, máy chủ dự phòng HTTPS VPS sẵn sàng chuyển mạch. | `npx tsx scripts/defense-preflight.ts --no-write` (`19/19 PASSED`) |

---

## 3. Quy Trình Đóng Gói Mã Nguồn Sạch Khi Nộp Khoa / Bộ Môn

Khi xuất gói mã nguồn đính kèm hồ sơ nộp Đồ án Tốt nghiệp, thực hiện đúng trình tự sau trên Windows PowerShell 5.1:

```powershell
# Bước 1: Chạy kiểm toán tài liệu, kiểm toán pháp lý, preflight ngoại tuyến và quét bảo mật toàn kho
Set-Location "<thu-muc-goc-du-an>"
npm run validate:docs
npm run check:vnlaw
npx tsx scripts/defense-preflight.ts --offline --no-write
node scripts/prepush-check.mjs --all

# Bước 2: Xuất gói mã nguồn sạch từ Git (tự động loại bỏ 100% .env, .local/, .cache/, .venv/, node_modules/, .next/)
git status --short
git archive --format=zip --output=../SpeakUp_Kids_v3.0.0_Source.zip HEAD
```

> [!CAUTION]
> **Không bao giờ nén trực tiếp toàn bộ thư mục làm việc bằng trình quản lý tệp của hệ điều hành** khi bên trong còn chứa `.env`, `.local/` (cơ sở dữ liệu cục bộ và mật khẩu tài khoản mẫu), `.venv/` hoặc `.cache/` (trọng số mô hình dung lượng lớn). Luôn dùng `git archive` sau khi `node scripts/prepush-check.mjs --all` báo `0 finding(s)`.

---

## 4. Định Hướng Phát Triển Tiếp Theo Sau Khi Bảo Vệ Đồ Án

1. **Thu thập ngữ liệu giọng nói trẻ em thực địa có phê duyệt Hội đồng Đạo đức (`IRB` — `G5-01`, `G5-03`)**:
   - Phối hợp cùng cơ sở giáo dục mầm non/tiểu học và chuyên gia âm ngữ dưới sự đồng thuận bằng văn bản của phụ huynh theo Điều 24 Luật Bảo vệ dữ liệu cá nhân `91/2025/QH15`, sử dụng trực tiếp phân hệ `/quan-tri/thu-mau` để thu mẫu chia tách bất giao người đọc `60/20/20` và tái hiệu chuẩn `calibration.json` theo từng nhóm tuổi (`4–6`, `7–8`).
2. **Mở rộng bộ chuyển đổi âm vị phương ngữ Trung – Nam**:
   - Bổ sung bảng đối chiếu G2P và trọng số thanh điệu chuyên biệt cho phương ngữ miền Trung và miền Nam bên cạnh chuẩn đối chiếu miền Bắc hiện hành, giúp phân biệt chính xác hơn giữa đặc trưng phương ngữ gia đình và lỗi cấu âm cần rèn luyện.
3. **Thử nghiệm đồng hành thực địa trên thiết bị di động vật lý**:
   - Triển khai bản cài đặt thử nghiệm nội bộ qua TestFlight (iOS) và APK ký nội bộ (Android) cho nhóm phụ huynh – chuyên viên đồng hành nhằm đánh giá tính khả dụng dài hạn và khả năng chống nhiễu trên đa dạng phần cứng microphone di động.
