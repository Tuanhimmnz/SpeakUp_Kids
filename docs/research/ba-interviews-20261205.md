# Biên bản Khảo sát Mô phỏng Người dùng (Simulated BA Stakeholder Walkthroughs — 2026-12-05)

> **Tuyên bố phương pháp luận trung thực:** Tài liệu này tổng hợp **03 phiên phỏng vấn và quan sát mô phỏng theo kịch bản Phân tích Nghiệp vụ (Simulated Persona Walkthroughs)** dựa trên ảnh chụp giao diện thực tế (Chrome 1440px & 390px) và mã nguồn hệ thống tại commit `11be266`. Đây **không phải** nghiên cứu lâm sàng hay khảo sát trên đối tượng người thật; không có trẻ em thật nào bị thu âm (`childDataUsed = false`, `calibrated = false`). Mục tiêu của phương pháp là phát hiện sớm các lỗi nghiệp vụ âm ngữ học, rào cản nhận thức của trẻ chưa biết đọc, mâu thuẫn số liệu và thuật ngữ kỹ thuật rò rỉ lên giao diện trước khi bảo vệ khóa luận.

---

## 1. Hồ sơ 04 Chân dung Đối tượng (Personas) trong 03 Phiên BA

| Mã phiên | Chân dung mô phỏng | Bối cảnh & Nhu cầu cốt lõi |
|---|---|---|
| **BA-S1** | **Chị Hương (32 tuổi, phụ huynh)** — nhân viên văn phòng tại Hà Nội, mẹ bé Bin 5 tuổi | Con nói lẫn L/N rõ rệt (*"lón lá"*, *"nàm bài"*, *"con nợn"*), sắp vào lớp 1. Mỗi tối chỉ có **10 phút** trên điện thoại; không rành công nghệ; sợ con nghiện màn hình; cần biết **con có đỡ nhầm L/N thật không** bằng 1 câu ngắn và nghe lại giọng con. |
| **BA-S2** | **Cô Lan (41 tuổi, chuyên viên âm ngữ trị liệu — SLP)** — 15 năm can thiệp trẻ rối loạn âm lời nói | Nghiêm khắc về thứ bậc can thiệp: **Nghe phân biệt (Auditory Discrimination) → Âm tiết → Từ đơn → Cặp tối thiểu (Minimal Pairs) → Cụm/Câu**; cảnh giác cao với việc mô hình ASR người lớn tự "sửa hộ" (*autocorrect*) lỗi trẻ và đặc biệt phản đối cơ chế thưởng sao cho lượt nói nhầm. |
| **BA-S3A** | **Bé Bin (5 tuổi, mẫu giáo lớn)** — quan sát hành vi tương tác có mẹ ngồi cạnh | **Chưa biết đọc chữ**; chỉ nhận diện hình vẽ cụ thể, nút thu âm tròn lớn và nhân vật Chim Chích; tập trung tối đa 5–7 phút; dễ nản nếu bị bắt lặp lại câu dài không có hình gợi ý. |
| **BA-S3B** | **TS. Minh (45 tuổi, ủy viên phản biện Hội đồng Kỹ thuật Phần mềm)** | Kiểm tra thực chứng trong 7 phút: tự cầm micro **cố ý đọc sai** (*"nón ná"*, *"lo"* thay *"no"*), đối chiếu chéo mọi con số trên các trang, soi lỗi rò rỉ mã nội bộ (`V33`, `:8001`, `127.0.0.1`, `O(1) SQL`) và tính chủ động của hộp kiểm đồng ý thu âm. |

---

## 2. Phát hiện Nghiêm trọng Nhất (P0) từ Góc nhìn Âm ngữ & Kỹ thuật

### 2.1 P0-1 — Hệ thống đang thưởng sao và pháo hoa cho chính lỗi phát âm L/N cần sửa
- **Hiện trạng trong mã nguồn (`11be266`):**
  - Trong `packages/contracts/src/vietnamese.ts` (`classifySyllablePair` & `analyzeVietnameseUtteranceAlignment`), khi mục tiêu là `"nón"` và bản chép lời là `"lón"`, âm tiết được gán `INITIAL_SHIFT` (`detectedConfusionPair = 'l/n'`).
  - `INITIAL_SHIFT` được cộng vào `closeSyllableCount` → đạt ngưỡng `CLOSE_HIT` (`>= 0.5`) → `apps/api/src/platform.ts` trả về `1 sao`, kích hoạt tia sáng và pháo hoa trên `sky-nonla-canvas.tsx`.
  - Nghiêm trọng hơn, ở câu `>= 3` tiếng cho nhóm `4-6` tuổi (ví dụ `"bé đội nón lá"` đọc thành `"bé đội lón lá"`), tỉ lệ khớp `3/4 = 0.75` vượt ngưỡng `bullseyeThreshold = 0.75` → hệ thống trao **`BULLSEYE` (3 sao tối đa)** dù trẻ vừa nói sai đúng tiếng trọng tâm `"nón"`.
  - Khi không phát hiện tiếng nói (`NO_SPEECH`), API vẫn trả `pointsOutOf10 = 5`.
- **Hệ quả âm ngữ học (5-Whys — Cô Lan):** Trẻ 4–6 tuổi học qua củng cố tức thì; thưởng pháo hoa ngay khi trẻ nói `"lón"` cho `"nón"` sẽ củng cố trực tiếp thói quen phát âm lệch.
- **Quyết định thiết kế khắc phục:** Đưa khái niệm **Tiếng trọng tâm (`focusSyllableIndices`)** vào bộ căn chỉnh âm tiết. Mọi lệch `INITIAL_SHIFT` trên tiếng trọng tâm `l/n` phải trả về `focusVerdict = 'FOIL_HEARD'`, **`0` sao, không tia laser, không pháo hoa**, kèm câu hướng dẫn nhẹ nhàng không phán xét; `BULLSEYE` đòi hỏi 100% tiếng trọng tâm đạt `EXACT`.

### 2.2 P0-2 — Mô hình ngôn ngữ của ASR giải mã tự do dễ "sửa hộ" lỗi nói ngọng
- **Hiện trạng:** Giải mã tự do (*free-decode*) bằng PhoWhisper ưu tiên từ có nghĩa trong tiếng Việt người lớn (`"lón lá"` dễ bị kéo về `"nón lá"`).
- **Quyết định thiết kế khắc phục (ADR-0018):** Bổ sung endpoint chấm đối chiếu mù `POST /v1/contrast-scores` trên `services/speech` sử dụng căn chỉnh cưỡng bức (`WhisperModel.align` → `text_token_probs`) trên danh sách ứng viên đã xáo trộn (Python hoàn toàn không biết ứng viên nào là mục tiêu — giữ nguyên bất biến `promptUsed = false`). Tầng NestJS kết hợp giải mã tự do và độ chênh log-xác suất $\Delta = \text{logProb}(\text{target}) - \text{logProb}(\text{foil})$ với vùng từ chối chấm **`UNSURE`** (chuyển sang `AdultConfirmDock` để bố mẹ xác nhận).

### 2.3 P0-3 — Giả "cặp tối thiểu" và lỗ hổng `acceptedAnswers`
- **Hiện trạng:** Các thẻ trong `non-la-voice-lab.tsx` và `docs/curriculum/v30-5stage-manifest.json` gọi `nón lá – lá non` (đảo âm tiết + khác thanh), `lắng nghe – nụ cười`, `lúa chín – nứa xanh`, `nắng ấm – lắng nghe` là "cặp tối thiểu". Đồng thời `acceptedAnswers` chấp nhận `"chiếc nón"` cho `"nón lá"` (cho phép trẻ bỏ qua âm `l-` của `"lá"`).
- **Quyết định thiết kế khắc phục:** Biên soạn bộ học liệu `docs/curriculum/ln-minimal-pairs-v1.json` gồm `>= 12` cặp tối thiểu L/N thật sự có nghĩa ở cả hai vế (cùng vần, cùng thanh điệu, kiểm chứng tự động bằng `analyzeVietnameseSyllable`: `na–la`, `no–lo`, `nên–lên`, `nửa–lửa`, `nàng–làng`, `nông–lông`, `nạc–lạc`, `năm–lăm`, `nặng–lặng`, `nồi–lồi`, `nấp–lấp`, `nói–lối`...), khóa chặt `acceptedAnswers = [targetText]`, kèm tranh riêng và tệp âm thanh 16 kHz.

---

## 3. Ma trận Truy vết Pain Points → Hạng mục Nâng cấp (Traceability Matrix)

| Mã | Mức độ | Vấn đề người dùng / Hội đồng gặp phải | Nguồn phát hiện | Giải pháp kỹ thuật & Giao diện | Tiêu chí nghiệm thu |
|---|---|---|---|---|---|
| **PP-01** | P0 | Nói nhầm `"lón"` cho `"nón"` vẫn được 1–3 sao và pháo hoa | BA-S2 (Cô Lan) | `focusSyllableIndices` + `focusVerdict = FOIL_HEARD` (`0` sao, không ăn mừng) | Unit test `>= 10` cặp × 2 chiều đạt 100% |
| **PP-02** | P0 | ASR tự sửa `"lón"` thành `"nón"` khi chỉ giải mã tự do | BA-S2, BA-S3B | `POST /v1/contrast-scores` xáo trộn mù + vùng `UNSURE` chuyển bố mẹ | Benchmark đa nguồn + nút kiểm chứng ca nói sai trên `/voice-lab` |
| **PP-03** | P0 | Cặp từ trên `/voice-lab` & manifest không phải cặp tối thiểu thật; ảnh miệng N/L gắn nhầm | BA-S1, BA-S2, BA-S3B | `ln-minimal-pairs-v1.json` kiểm tự động cùng vần + cùng thanh; tách đúng ảnh miệng `N` (mũi) và `L` (lợi) | Script kiểm tra 100% cặp hợp lệ |
| **PP-04** | P0 | Game G1 tên "Phi Đội Nón Lá" nhưng mặc định lọc `ALL`, thiếu vòng nghe phân biệt trước khi nói | BA-S2, BA-S3B | G1 mặc định lọc `l/n` (`8/8` lượt có `l/n`); thêm mức **L0 Đôi tai Nón Lá** (10 lượt nghe chạm tranh, tắt micro) + **Cổng đôi** tàu bay tới tranh nghe được | E2E kiểm chứng L0 không mở micro & L1–L3 chấm đúng hướng |
| **PP-05** | P1 | Tàu Nón Lá bay theo độ to/F0 khiến trẻ gào to; màn trẻ lộ `Cao độ F0: 241 Hz`, `F1/F2`, `x/10` | BA-S1, BA-S2, BA-S3A | Tàu bay êm theo kết quả `focusVerdict`; gỡ chỉ số kỹ thuật khỏi màn trẻ (đưa vào mục thu gọn cho người lớn); mỗi lúc chỉ hiện 1 thông báo | Chrome Layout Gates `10/10` + cổng quét từ kỹ thuật |
| **PP-06** | P1 | Lần đầu vào app không hỏi bé ngọng âm nào; Kế hoạch gợi ý từ không có L/N (*"ấm áp, áo dài"*) | BA-S1 | Bước chọn mục tiêu âm đầu (`L/N`, `TR/CH`, `S/X`, `R/D/GI`, `Hỏi/Ngã`) ghi vào `focusPhonemePairs`; ưu tiên `>= 80%` bài khớp cặp âm | `<= 4` chạm tới lần bấm micro đầu tiên |
| **PP-07** | P1 | Bé 5 tuổi bối rối trước 7 nút chữ dưới đáy; G3 bắt trẻ 4–6 tuổi nói câu dài khi chữ bị ẩn | BA-S1, BA-S3A | Rút gọn thanh điều hướng chính của bé thành 4 nút hình rõ ràng + nút **"Bài hôm nay (10 phút)"**; G3 nhóm `4-6` ưu tiên cụm ngắn `<= 3` tiếng, tự qua câu sau 2 lần thử | Kiểm thử giao diện 390px & 1440px |
| **PP-08** | P1 | Số liệu mâu thuẫn (`566` vs `582` vs `10.000` vs `10590`; `5 buổi` vs `0 trong 8 buổi`); 24 chuỗi lộ mã nội bộ | BA-S1, BA-S3B | Hợp nhất 1 nguồn số liệu duy nhất; sửa nguồn đếm buổi tuần của phụ huynh; viết lại 24 chuỗi "mùi AI" + kiểm tự động bằng unit test | `0` mâu thuẫn số liệu, `0` rò rỉ mã nội bộ trên màn khách/trẻ |
| **PP-09** | P1 | Ô đồng ý thu âm ở `/voice-lab` tích sẵn (`true`); chưa giải thích rõ Gemini chỉ nhận văn bản | BA-S1, BA-S3B | Đặt mặc định `adultVoiceConsent = false`; tóm tắt quyền riêng tư 3 gạch đầu dòng khớp đúng kiến trúc thực tế | Unit test kiểm tra trạng thái mặc định `false` |
| **PP-10** | P1 | Báo cáo phụ huynh chưa trả lời "tuần này âm L/N của con ra sao"; lộ tên hồ sơ test (`synthetic-backup-drill`) | BA-S1, BA-S2, BA-S3B | Thêm migration Prisma lưu bộ đếm phiên L/N (không lưu âm thanh) + thẻ đầu trang **"Tuần này của [Tên bé]"** + dọn tên seed tự nhiên | Migration chạy sạch local & VPS; test báo cáo phụ huynh |

---

## 4. Danh mục 24 Chuỗi Giao diện Rò rỉ Kỹ thuật / "Mùi AI" Cần Chuẩn hóa

1. `hub.tsx`: `"ĐẤU TRƯỜNG GIỌNG NÓI 4D · 5 BẬC HỌC TIẾNG VIỆT"` → `"Trò chơi luyện nói cùng Chim Chích"`
2. `GAME_MESSAGES.hubTitle`: `"Đấu trường Trò chơi Giọng nói 4D cùng ..."` → `"Góc trò chơi giọng nói của ..."`
3. `hub.tsx`: `"AI Giọng nói Thật (Mặc định)"` / `"Cảm biến hơi nói"` → `"Máy nghe bé nói"` / `"Tập bật hơi cùng bé"`
4. `hub.tsx`: `"TRÒ CHƠI 1 · BẮN SAO BĂNG 4D · BẬC 1–3"` → Nhãn gọn theo trò chơi (ví dụ `"Cặp âm L / N · Nghe & gọi tên"`)
5. `stage.tsx`: `"Cao độ F0: 241 Hz"` trên màn trẻ → Ẩn khỏi màn trẻ; chỉ để trong khung thu gọn `"Dành cho người lớn"`
6. `stage.tsx`: `"Vòng khẩu hình trực tiếp (F1 mở hàm · F2 độ mở môi)"` → Ẩn khỏi màn trẻ; đổi tên trung thực `"Độ mở miệng ước lượng"` trong khung người lớn
7. `stage.tsx`: `"Gửi giọng / Phóng tia sáng!"` → `"Nói xong rồi!"`
8. `stage.tsx`: `"Gương giọng nói (Mẫu → Bé)"` → `"Nghe mẫu rồi nghe bé"`
9. `stage.tsx`: `"Chim Chích AI đang nhận diện từng âm tiết của bé…"` → `"Chim Chích đang lắng nghe bé…"`
10. `stage.tsx`: `"Lượt giọng AI tỏa sáng"` → `"Lượt Chim Chích nghe rõ"`
11. `stage.tsx` / `G1`: Hai thông báo trạng thái ngược nhau hiện cùng lúc → Hợp nhất thành 1 thông báo duy nhất theo pha
12. `non-la-voice-lab.tsx`: `"127.0.0.1 · Không lưu đĩa · Zero-PII"` → `"Bản thu chỉ xử lý trong bộ nhớ để nhận dạng, không lưu tệp âm thanh"`
13. `non-la-voice-lab.tsx`: `"...PhoWhisper cục bộ (:8001) đang khởi động..."` → `"Dịch vụ nhận dạng giọng nói đang khởi động, vui lòng đợi vài giây"`
14. `non-la-voice-lab.tsx`: `"calibrated: false (tham khảo người lớn)"` → `"Kết quả nhận dạng tự động để người lớn tham khảo (chưa hiệu chuẩn lâm sàng)"`
15. `non-la-voice-lab.tsx`: `"GIÓNG HÀNG TỪNG ÂM TIẾT (NEEDLEMAN–WUNSCH · ...)"` → `"Đối chiếu từng tiếng"`
16. `non-la-voice-lab.tsx`: `"Trợ lý AI Đồng Hành (Gemini Hybrid + Kiểm duyệt Zero-PII)"` → `"Gợi ý trò chơi cho phụ huynh (chỉ gửi từ vựng, không gửi âm thanh)"`
17. `non-la-voice-lab.tsx`: Tiêu đề viết hoa kiểu tiếng Anh dài dòng → `"Phòng thử giọng cặp âm L / N"`
18. `non-la-voice-lab.tsx`: `"Bản thu 16kHz V30 Bậc 2: ..."` → Ghi rõ `"Giọng mẫu tổng hợp (HoaiMy)"` hoặc `"Giọng đọc mẫu người thật (CC0)"`
19. `non-la-voice-lab.tsx`: `"...luồng hơi hai bên má"` & `"...để Silero VAD bắt trọn cả cụm"` → `"...luồng hơi thoát qua hai bên lưỡi"` & `"Đọc liền mạch từng tiếng rõ ràng"`
20. `defense-demo/page.tsx`: Cụm tiêu đề nhồi nhét `V33`, `STE-FP16`, `O(1) SQL` → Tóm tắt rõ ràng 3 bước luồng dữ liệu thực tế; đưa thông số kỹ thuật vào hộp `"Chi tiết kỹ thuật cho Hội đồng"`
21. `defense-demo/page.tsx`: Mã vé nội bộ `G5-01 & G5-03 (R-14, NOT_VERIFIED)` ngoài mặt trang → Đưa vào bảng đối chiếu kỹ thuật thu gọn cho Hội đồng
22. `about/page.tsx`: Số liệu lệch (`582`, `10.000`, `7 + 1 RBAC`, `16 mô hình 4D`) → Đồng bộ từ 1 hằng số chuẩn với trang chủ, dùng ngôn ngữ tự nhiên
23. `admin-console.tsx`: `"Master Admin CMS Tổng 360°"`, `"Epoch dữ liệu: #1"` → `"Bảng điều trị hệ thống & Học liệu"`, `"Phiên hiệu đồng ý"`
24. Dữ liệu mẫu `seed.ts`: `"synthetic-backup-drill"`, `"Bé Sao Chrome"` → Biệt danh tiếng Việt tự nhiên (`"Bé Bin"`, `"Bé Na"`, `"Bé Mèo"`)

---

## 5. Xác nhận An toàn Âm thanh Dịch vụ Nhận dạng (`services/speech/app.py`)

Kiểm tra trực tiếp `services/speech/app.py` (dòng 18–43):
- `IN_MEMORY_SPOOL_BYTES = MAX_PAYLOAD_BYTES + MULTIPART_OVERHEAD_BYTES + 1024` được gán cho `StarletteUploadFile.spool_max_size`, `UploadFile.spool_max_size` và `MultiPartParser.spool_max_size`, đảm bảo toàn bộ tệp âm thanh tải lên qua multipart nằm trọn trong RAM và **không bao giờ ghi tạm xuống `/tmp` trên đĩa**.
- Luồng `POST /v1/children/:id/game-voice-turn` và `POST /v1/voice-lab/transcribe` chỉ truyền byte âm thanh trong RAM tới `services/speech` rồi hủy ngay sau khi trả kết quả văn bản/log-prob.

---

## 6. Kết quả Nghiệm thu Hậu kiểm 03 Phiên BA (Post-Update Acceptance Re-Review — `10/10 PASS`)

Sau khi triển khai toàn bộ bản cập nhật trên nhánh `bigupdate/20261205-ln-game`, ba chuyên gia mô phỏng độc lập (`BA-S1 Chị Hương`, `BA-S2 Cô Lan SLP`, `BA-S3A/B Bé Bin & TS. Minh`) đã kiểm tra đối chiếu lại trực tiếp trên 14 ảnh chụp màn hình Chrome thực tế (`1440×900` và `390×844`), mã nguồn và kết quả thực thi trên mô hình `phowhisper-base-vi-5stage-v4` đang chạy:

| Mã hạng mục | Kết quả vòng hậu kiểm 1 | Tinh chỉnh bổ sung vòng hậu kiểm 2 | Trạng thái cuối |
|---|---|---|---|
| **PP-01** (Không thưởng sao cho lỗi phát âm L/N) | `PASS` ngay từ vòng 1 (`FOIL_HEARD` → `0` sao, không tia sáng/pháo hoa; WAV đọc nhầm `"lo"` cho `"no"` nhận `0` sao + `N_TO_L`) | Giữ nguyên bất biến qua bộ kiểm thử đơn vị và E2E thực tế | **PASS** |
| **PP-02** (Chấm đối chiếu mù `/v1/contrast-scores` + `UNSURE`) | `PASS` ngay từ vòng 1 (xáo trộn ứng viên mù, `promptUsed = false`, 1 lần chạy encoder `align()`, `UNSURE` chuyển `AdultConfirmDock`) | Benchmark 56 ca đa nguồn: bắt `31/32` ca đọc lệch L/N, **`0/32` thưởng nhầm**, P50 = `934.7 ms` | **PASS** |
| **PP-03** (12 cặp tối thiểu L/N chuẩn âm vị học + tranh riêng) | Phát hiện `gameContent` chưa tự ánh xạ ảnh/âm của từ đối lập sang mây thứ hai và còn ưu tiên 2 bài kế hoạch cũ | Đã ánh xạ `partnerByTarget` trong `apps/api/src/platform.ts`, lọc thuần cặp tối thiểu cho `L0`/`L2` và sửa hướng dẫn âm `l-` (*"thoát hơi qua hai bên lưỡi"*) | **PASS** |
| **PP-04** (Game G1 mở vòng nghe phân biệt trước khi nói + Cổng đôi không chồng lấp) | Phát hiện G1 mở mặc định mức `L2` thay vì `L0` và hộp `Nghe lại mẫu` che khuất đám mây đối lập bên dưới | Đặt mặc định G1 ở `L0_DISCRIMINATION` (*Đôi tai Nón Lá*, tắt micro, có nút 1 chạm chuyển nói), đưa hộp nghe mẫu về góc dưới trái và vẽ tranh vật thể riêng trên cả 2 đám mây | **PASS** |
| **PP-05** (Tàu bay êm theo kết quả, gỡ chỉ số kỹ thuật khỏi màn trẻ) | `PASS` ngay từ vòng 1 (tàu lượn theo `focusVerdict`, chỉ số kỹ thuật nằm trong `<details>` đóng mặc định) | Giữ nguyên qua `10/10` Chrome Layout Gates | **PASS** |
| **PP-06** (Chọn cặp âm ưu tiên & thử nhanh cặp L/N ngay trên Trang chủ) | Gợi ý thêm thanh thử nhanh cặp L/N không cần tài khoản ngay tại Trang chủ `/` | Bổ sung chế độ mặc định **Cặp L / N** (`no ↔ lo`, `na ↔ la`) kèm nút 1 chạm **Nói thử L / N** ngay trên `#home-voice-strip` mà không tăng chiều cao cuộn (`<= 2.20` màn hình) | **PASS** |
| **PP-07** (Thanh điều hướng 4 nút hình >= 64px cho bé 5 tuổi + G3 câu ngắn) | `PASS` ngay từ vòng 1 (`Hôm nay · Trò chơi · Bản đồ · Nhãn dán` + `Góc bố mẹ` tách riêng; G3 nhóm 4–6 tuổi dùng cụm 2–3 tiếng) | Giữ nguyên trên cả desktop `1440px` và di động `390px` | **PASS** |
| **PP-08** (Đồng bộ số liệu 610 bài & gỡ sạch mã nội bộ khỏi giao diện) | Phát hiện còn sót nhãn `582`/`Hơn 590` ở vài trang phụ và chuỗi `SEP490`, `Game 4D`, `Admin CMS Tổng` ở thanh bên | Đồng bộ chuẩn **610 bài luyện nói đã duyệt** (`565 tệp giọng đọc mẫu`, `12 cặp tối thiểu L/N`) trên mọi bề mặt và dọn sạch các nhãn nội bộ còn sót | **PASS** |
| **PP-09** (Đồng ý thu âm chủ động `false` & tóm tắt quyền riêng tư rõ ràng) | `PASS` ngay từ vòng 1 (`adultVoiceConsent = false` mặc định; 3 gạch đầu dòng minh bạch Gemini chỉ nhận từ vựng văn bản) | Giữ nguyên và kiểm chứng tự động qua unit test | **PASS** |
| **PP-10** (Thẻ đầu trang *"Tuần này của [Tên bé]"* + khuyến nghị SLP 4 tuần) | `PASS` ngay từ vòng 1 (hiện thời lượng tuần, tỷ số âm `N`/`L` nghe rõ, xu hướng tuần, mẹo xúc giác và khuyến nghị gặp chuyên viên sau 4 tuần) | Làm rõ phạm vi giữa lượt *"Cần bố mẹ nghe thêm"* (từ trò chơi L/N) và *"Bản thu phòng luyện cần nghe lại"* | **PASS** |
