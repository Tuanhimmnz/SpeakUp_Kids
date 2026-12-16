# CHƯƠNG 2: CƠ SỞ LÝ THUYẾT VỀ NGỮ ÂM HỌC TIẾNG VIỆT, BỘ CHẤM ÂM VỊ WAV2VEC2-VI-NORTH-PRON-V2, PHOWHISPER VÀ CĂN CHỈNH ÂM TIẾT

Chương này trình bày nền tảng lý thuyết khoa học và các mô hình toán học đứng sau lõi xử lý tiếng nói của hệ thống **SpeakUp Kids (`v2.9.0`)**: từ cấu trúc hình vị – âm tiết, bộ quy tắc chuẩn hóa chính tả tiếng Việt dùng chung, hội tụ nguồn đơn bộ định dạng nhãn âm vị chính tả học đường (`formatVietnameseG2pUnitDisplay` song hành 1-đối-1 cùng `format_vietnamese_g2p_unit_display` & bộ đệm `@lru_cache(2048)` CTC G2P), hợp đồng nhịp điệu có định kiểu `PronunciationProsodySummarySchema`, bộ khớp thuần 10 nhóm âm vị `matchesCanonicalPhonemeGroup10`, bộ lọc tước ký tự ẩn định dạng/điều hướng `stripInvisibleFormatChars`, gợi ý đồng hành âm vị đủ 10 nhóm + âm cuối + phương ngữ/tiếng mẹ đẻ cùng huấn luyện nhịp đồng đọc câu/truyện Bậc `4–5` và đặc trưng tần số cơ bản $F_0$ của 6 thanh điệu tiếng Việt, phân tích cấu âm 10 nhóm đối lập âm vị (7 nhóm âm đầu/thanh và 3 nhóm âm cuối vần) trẻ 4–8 tuổi thường nhầm lẫn, xử lý tín hiệu âm thanh thời gian thực trên trình duyệt (`MPM/NSDF` không cấp phát nhanh gấp `4,0×` nhờ hạ mẫu nhị thức `2:1`), kiến trúc mô hình chấm phát âm cấp âm vị & 6 thanh điệu miền Bắc **`wav2vec2-vi-north-pron-v2` (`int8` ONNX phi khóa song song `1,59×` — Bộ đệm `@lru_cache(2048)` CTC G2P + Vòng đệm tròn đo lường `PronunciationTelemetryRing` `maxlen = 128` trên `/ready` + Giải mã Nhanh WAV Đa Định Dạng `24-bit` / `float32` / `32–48 kHz` FIR Blackman `5,1×` + Forced-Alignment GOP + DSP-Fused Competitor LLR v2.1 + Vector Hóa Lô CTC v2.2 + Chống Nhiễu, Khử Vang Lớp Học, Đo Nhịp Điệu & Hình Dạng Đường Nét `F0` 6 Thanh `v2.3.0–v2.9.0`)** hợp nhất trên cả 5 trò chơi giọng nói + `/hoc` + `/voice-lab`, cho tới nhánh giải mã tự do dự phòng `PhoWhisper` (`CTranslate2 int8`) và thuật toán quy hoạch động Needleman–Wunsch căn chỉnh từng âm tiết trong câu giao tiếp.

---

## 2.1. Cấu Trúc Âm Tiết Tiếng Việt và Đường Lượn Cao Độ 6 Thanh Điệu

### 2.1.1. Mô hình cấu trúc phân bậc của âm tiết tiếng Việt

Theo ngữ âm học tiếng Việt hiện đại (Đoàn Thiện Thuật; Cao Xuân Hạo), tiếng Việt là ngôn ngữ đơn lập có tính phân tiết rõ rệt: ranh giới âm tiết trùng với ranh giới hình vị và được tách biệt bằng khoảng trắng trên chữ Quốc ngữ. Mỗi âm tiết tiếng Việt ở dạng đầy đủ gồm **5 thành tố** được tổ chức thành **2 bậc cấu trúc** kết hợp với **Thanh điệu** bao trùm toàn âm tiết:

```mermaid
flowchart TD
    S["Âm tiết Tiếng Việt (Syllable)"] --> T["Thanh điệu (6 thanh: ngang, huyền, sắc, hỏi, ngã, nặng) · Đường lượn F0"]
    S --> I["Âm đầu (Initial) · 27 tổ hợp chữ ghi âm đầu (b, c/k/q, ch, tr, l, n, s, x, ng/ngh...)"]
    S --> R["Vần (Rhyme)"]
    R --> M["Âm đệm (Medial Glide) · -o- / -u- làm tròn môi"]
    R --> N["Âm chính (Nucleus) · 12 nguyên âm đơn & các nguyên âm đôi/ba (iê/yê, uô, ươ...)"]
    R --> C["Âm cuối (Coda) · Vần mở, bán nguyên âm (-i/-y, -o/-u), mũi (-m, -n, -ng, -nh), tắc (-p, -t, -c, -ch)"]
```

Trong mô-đun phân tích ngữ âm tất định `packages/contracts/src/vietnamese.ts` (hàm `analyzeVietnameseSyllable`), hệ thống chuẩn hóa từng âm tiết về dạng `(initial, rhyme, tone)` và cưỡng chế đầy đủ các ràng buộc âm vị – chính tả tiếng Việt:
1. **Ràng buộc phân bố chính tả âm đầu trước nguyên âm hàng trước (`i, e, ê, y`)**: Âm tắc gốc lưỡi ghi bằng `k` (thay vì `c`), âm xát/mũi gốc lưỡi ghi bằng `gh` và `ngh` (thay vì `g` và `ng`); riêng âm đầu `gi` khi đi trước nguyên âm khác thì tách `initial = "gi"`, còn trong *"gì"*, *"gìn"* thì con chữ `i` vừa tham gia biểu thị âm đầu vừa đảm nhiệm nguyên âm chính của vần.
2. **Ràng buộc vần không mở và âm cuối mặt lưỡi**: Các nguyên âm ngắn/đôi `ă, â, iê, uô, ươ, oă, uă, uâ, uyê` bắt buộc phải có âm cuối đi kèm (`NON_OPEN_VOWEL_CLUSTERS`); các âm cuối mặt lưỡi `-ch, -nh` chỉ kết hợp với nhóm nguyên âm `a, ê, i, y, oa, uê, uy`.
3. **Ràng buộc phối hợp Thanh điệu – Âm cuối tắc vô thanh**: Mọi âm tiết kết thúc bằng phụ âm tắc vô thanh `-p, -t, -c, -ch` (vần khép tắc) **chỉ có thể mang thanh `sắc` hoặc thanh `nặng`** (ví dụ: *"mát"*, *"mạt"*, *"học"*, *"hóc"*). Quy tắc này giúp bộ kiểm duyệt học liệu chặn đứng 100% các âm tiết sai quy luật ngữ âm ngay từ khâu nhập liệu.

### 2.1.2. Đặc trưng âm học của 6 thanh điệu tiếng Việt và mô hình hóa đường lượn $F_0$

Tiếng Việt chuẩn có **6 thanh điệu** (`ngang`, `huyền`, `sắc`, `hỏi`, `ngã`, `nặng`), được phân biệt không chỉ bởi độ cao trung bình (*pitch register*) mà còn bởi hướng biến thiên của tần số cơ bản $F_0(t)$ theo thời gian chuẩn hóa $u \in [0, 1]$ và phương thức rung dây thanh (*phonation type*). Trong thành phần đồ họa `apps/web/app/components/speech-games/tone-crystal-canvas.tsx` (hàm `evaluateSingleToneHeight`), đường lượn độ cao chuẩn hóa $H_{\text{tone}}(u) \in [0, 1]$ (tương ứng dải cao độ tự nhiên từ trầm $\approx 110\,\text{Hz}$ đến cao $\approx 340\,\text{Hz}$) được mô hình hóa giải tích để vẽ đường ray pha lê cho trẻ nhìn theo khi phát âm:

| Thanh điệu | Ký hiệu dấu | Âm vực & Hình thái ngữ âm học | Hàm mô hình hóa đường lượn chuẩn hóa $H_{\text{tone}}(u), \; u \in [0,1]$ | Đặc trưng nhận biết cấu âm cho trẻ |
|---|---|---|---|---|
| **Thanh Ngang** | Không dấu (`ma`) | Cao – Bằng phẳng, dây thanh rung đều | $H_{\text{ngang}}(u) = 0.66 + 0.02\sin(\pi u)$ | Giọng bay ngang, cao vừa, êm và giữ đều hơi |
| **Thanh Huyền** | Dấu huyền (`mà`) | Thấp – Đi xuống thoai thoải, hơi thở mềm | $H_{\text{huyền}}(u) = 0.62 - 0.34u$ | Giọng hạ trầm dần nhẹ nhàng từ đầu đến cuối vần |
| **Thanh Sắc** | Dấu sắc (`má`) | Cao – Đi lên dốc về nửa cuối âm tiết | $H_{\text{sắc}}(u) = 0.44 + 0.46u^{1.32}$ | Giọng vút chéo lên cao, sáng rõ ở cuối tiếng |
| **Thanh Hỏi** | Dấu hỏi (`mả`) | Thấp – Võng xuống thấp rồi lượn nhẹ lên | $H_{\text{hỏi}}(u) = \text{clip}\!\left(0.56 - 0.36\sin(\pi \min(1, 1.12u)) + \Delta_{\text{tail}}(u),\, 0.16,\, 0.88\right)$ | Giọng võng trầm mềm mại rồi nâng nhẹ ở đuôi |
| **Thanh Ngã** | Dấu ngã (`mã`) | Cao – Gãy khúc do khép thanh hầu giữa vần rồi vút cao | Khúc đầu $u < 0.42$: võng nhẹ $0.54 - 0.13\sin(\frac{\pi u}{0.42})$; khúc sau $u \ge 0.42$: bật cao $0.46 + 0.46\left(\frac{u-0.42}{0.58}\right)^{0.92}$ | Có nhịp ngắt nhẹ giữa tiếng rồi vút cao sáng |
| **Thanh Nặng** | Dấu nặng (`mạ`) | Thấp – Hạ nhanh, ngắn và dứt khoát (khép thanh hầu cuối) | $H_{\text{nặng}}(u) = \max(0.14,\, 0.50 - 0.36\min(1, 1.45u))$ | Giọng hạ nhanh, gọn và dứt điểm về nốt trầm |

### 2.1.3. Chuẩn hóa Unicode `NFC` và phòng chống nhiễu ký tự đồng tự

Trong bảng mã Unicode, cùng một chữ tiếng Việt như `"á"` hoặc `"ổ"` có thể được biểu diễn dưới hai dạng nhị phân khác nhau: dạng dựng sẵn **NFC** (*Canonical Composition*, 1 điểm mã duy nhất `\u1ED5`) hoặc dạng tổ hợp rời **NFD** (*Canonical Decomposition*, chữ gốc `o` ghép với dấu mũ `\u0302` và dấu hỏi `\u0309`). Nếu so sánh chuỗi trực tiếp mà không chuẩn hóa, kết quả nhận dạng từ Python và chuỗi mục tiêu từ bàn phím bộ gõ tiếng Việt sẽ bị lệch giả tạo.

Do đó, toàn bộ đường ống từ `packages/contracts/src/vietnamese.ts` (`normalizeVietnameseText`), `packages/contracts/src/index.ts` (`evaluateTranscript`) đến `scripts/benchmark_eval.py` đều áp dụng quy trình chuẩn hóa bất biến:
1. Tước bỏ toàn bộ ký tự định dạng ẩn `\p{Cf}`, `Variation_Selector` và dấu gạch nối mềm `\u00AD` (`stripUnicodeFormatChars`).
2. Chuẩn hóa về **`NFC`**, chuyển chữ thường theo locale `'vi-VN'` và gộp khoảng trắng thừa, nhưng **bảo toàn 100% dấu phụ nguyên âm (`ă, â, ê, ô, ơ, ư`) và 5 dấu thanh điệu** — tuyệt đối không bỏ dấu tiếng Việt khi chấm khớp mục tiêu.

---

## 2.2. Phân Tích 10 Nhóm Đối Lập Âm Vị Tiếng Việt (7 Nhóm Âm Đầu/Thanh & 3 Nhóm Âm Cuối Vần)

Phương pháp **Cặp đối lập tối thiểu (*Minimal Pairs*)** đặt cạnh nhau hai từ có nghĩa hoàn toàn khác nhau nhưng chỉ khác nhau đúng **một nét khu biệt cấu âm** (ví dụ *"nón lá"* ↔ *"lá non"*, *"con trâu"* ↔ *"con châu"*, *"cái bàn"* ↔ *"cái bàng"*). Khi trẻ nhận ra sự thay đổi vị trí đầu lưỡi, gốc lưỡi hay độ khép môi làm thay đổi hẳn vật thể trong thế giới trực quan, hệ thần kinh vận động ngôn ngữ của trẻ hình thành cơ chế tự giám sát âm vị rất hiệu quả.

Bảng 2.1 tổng hợp phân tích ngữ âm – cấu âm của **10 nhóm đối lập âm vị tiếng Việt (7 nhóm âm đầu/thanh và 3 nhóm âm cuối vần)** được mã hóa trực tiếp trong `DEFAULT_ARTICULATORY_CUES_BY_PAIR`, `CONFUSION_INITIAL_GROUPS`, `CODA_SWAP_RULES` (`packages/contracts/src/vietnamese.ts`) và `PER_PHONEME_CONTRAST_MARGINS` (`apps/api/src/ln-contrast-fusion.ts`):

| STT | Mã cặp (`pairKey`) | Bản chất đối lập ngữ âm học | Vị trí lưỡi, môi & luồng hơi chuẩn | Cặp từ đối lập tiêu biểu | Mẹo hướng dẫn trực quan cho Phụ huynh & Bé |
|---|---|---|---|---|---|
| **1** | **`l/n`** | Âm bên đầu lưỡi – lợi (`/l/`) vs. Âm mũi đầu lưỡi – lợi (`/n/`) | **`L`**: đầu lưỡi cong nhẹ chạm nướu trên rồi bật xuống, hơi thoát hai bên rìa lưỡi ra miệng. **`N`**: mặt lưỡi áp kín nướu trên, vòm mềm hạ để hơi ngân qua mũi. | *nón lá ↔ lá non*, *quả na ↔ quả la*, *nồi cơm ↔ lời ca* | Đặt nhẹ ngón tay lên cánh mũi: phát âm **`N`** cánh mũi rung nhẹ; phát âm **`L`** cánh mũi hoàn toàn không rung. |
| **2** | **`tr/ch`** | Âm tắc-xát quặt lưỡi (`/ʈʂ/`) vs. Âm tắc-xát mặt lưỡi (`/tɕ/`) | **`TR`**: đầu lưỡi uốn cong lên vòm cứng, môi hơi chu tròn. **`CH`**: đầu lưỡi hạ sau răng cửa dưới, mặt lưỡi nâng chạm vòm, môi dẹt mỉm cười. | *con trâu ↔ con châu*, *trăng tròn ↔ chăn ấm*, *cây tre ↔ che nắng* | Soi gương cục bộ: môi tròn chu nhẹ cho *"trăng tròn"* (`TR`) đối lập với môi mở dẹt tươi cười cho *"chim chích"* (`CH`). |
| **3** | **`s/x`** | Âm xát quặt lưỡi (`/ʂ/`) vs. Âm xát đầu lưỡi – răng (`/s/`) | **`S`**: đầu lưỡi cong lên gần vòm trên tạo khe xát, môi hơi tròn. **`X`**: đầu lưỡi đặt nhẹ sát mặt sau răng cửa dưới, khóe miệng kéo nhẹ sang hai bên. | *chim sẻ ↔ xe đạp*, *ngôi sao ↔ xao xuyến*, *dòng sông ↔ cây thông/xông* | Đặt lòng bàn tay trước miệng để cảm nhận làn gió ấm thổi qua khe răng khi kéo dài âm xát `S` và `X`. |
| **4** | **`r/d/gi`** | Âm rung/tiếp cận đầu lưỡi (`/r/`) vs. Âm xát mặt lưỡi – lợi (`/z/`) | **`R`**: đầu lưỡi nâng cao hướng vòm trên và rung mềm bằng luồng hơi bụng. **`D/GI`**: mặt lưỡi nâng gần lợi trên tạo tiếng xát hữu thanh êm. | *con rùa ↔ quả dừa*, *rổ rau ↔ dải lụa*, *rừng cây ↔ dòng sông* | Đọc chậm từng tiếng ở tốc độ mẫu `0.8x`, thả lỏng cằm và cổ họng trước khi ghép vào cụm từ. |
| **5** | **`ng/ngh`** | Âm mũi gốc lưỡi – vòm mềm (`/ŋ/`) và quy tắc phân bố chính tả | Cuối lưỡi nâng chạm vòm mềm phía trong, đầu lưỡi nằm thấp tự nhiên; ngân nhẹ qua mũi rồi mở rộng sang nguyên âm (`ngh` đi trước `i, e, ê`). | *con ngựa ↔ củ nghệ*, *ngôi nhà ↔ lắng nghe*, *con ngan ↔ nghỉ ngơi* | Ngân nhẹ tiếng *"ng..."* ở gốc lưỡi rồi mở rộng khoang miệng sáng rõ theo nguyên âm đi sau. |
| **6** | **`c/k/q`** | Âm tắc gốc lưỡi vô thanh (`/k/`) và tổ hợp môi hóa (`/kw/`) | Gốc lưỡi chạm nhanh vào vòm mềm rồi bật gọn; riêng **`QU`** hai môi chúm tròn tạo âm đệm `/w/` trước khi mở sang nguyên âm chính. | *con cá ↔ cái kéo ↔ quả quýt*, *quê hương ↔ cây cầu* | Với từ chứa **`QU`** (*"quả quýt"*), nhắc bé chúm tròn hai môi như thổi bong bóng trước khi bật tiếng. |
| **7** | **`hỏi/ngã`** | Đối lập đường lượn $F_0$ trơn võng thấp vs. thanh hầu hóa gãy cao | Giữ nguyên khẩu hình vần; **Thanh Hỏi** hạ trầm nhẹ rồi nâng êm; **Thanh Ngã** có nhịp khép dây thanh nhẹ ở giữa rồi vút cao cuối vần. | *quyển vở ↔ đổ vỡ*, *củ cải ↔ cãi nhau*, *nghỉ ngơi ↔ suy nghĩ* | Phụ huynh dùng bàn tay vẽ đường võng mềm cho dấu Hỏi và đường bậc thang vút lên cho dấu Ngã. |
| **8** | **`-n / -ng`** | Âm cuối mũi đầu lưỡi – lợi (`/-n/`) vs. Âm cuối mũi gốc lưỡi – vòm mềm (`/-ŋ/`) | **`-n`**: khép vần bằng cách nâng đầu lưỡi chạm kín lợi trên, môi mở tự nhiên. **`-ng`**: đầu lưỡi hạ thấp, gốc lưỡi nâng chạm vòm mềm ngân mũi (sau `o, ô, u` hai môi khép tròn tạo `/-ŋ͡m/`). | *cái bàn ↔ cái bàng*, *cái bản ↔ cái bảng*, *màu vàng ↔ màu vàn*, *bàn chân ↔ bàn châng* | Nhắc bé giữ đầu lưỡi chạm nhẹ lợi sau răng cửa trên khi khép **`-n`** (*"cái bàn"*), đối lập với hạ đầu lưỡi mở họng sau cho **`-ng`** (*"cái bảng"*). |
| **9** | **`-t / -c`** | Âm cuối tắc vô thanh đầu lưỡi – lợi (`/-t̚/`) vs. Âm cuối tắc vô thanh gốc lưỡi (`/-k̚/`) | **`-t`**: đầu lưỡi bật chạm nhanh lên lợi trên rồi khóa luồng hơi không bật nổ (chỉ đi với thanh Sắc/Nặng). **`-c`**: gốc lưỡi nâng chạm kín vòm mềm khóa gọn luồng hơi cuối vần. | *đôi mắt ↔ đôi mắc*, *hạt gạo ↔ hạc gạo*, *bát sĩ ↔ bác sĩ*, *mái tóc ↔ mái tót* | Soi gương cuối vần: âm cuối **`-t`** (*"đôi mắt"*, *"bài hát"*) thấy đầu lưỡi nâng lên sau răng trên; âm cuối **`-c`** (*"bác sĩ"*, *"viên ngọc"*) đầu lưỡi nằm thấp. |
| **10** | **`-m / -p`** | Âm cuối mũi hai môi hữu thanh (`/-m/`) vs. Âm cuối tắc hai môi vô thanh (`/-p̚/`) | **`-m`**: hai môi khép mềm mại, vòm mềm hạ để tiếng ngân ấm kéo qua mũi (đi với cả 6 thanh). **`-p`**: hai môi khép dứt khoát chặn đứng luồng hơi (chỉ đi với thanh Sắc/Nặng). | *nồi cơm ↔ nồi cợp*, *tấm thảm ↔ tấp thảm*, *cặp sách ↔ cặm sách*, *ngọn tháp ↔ ngọn thám* | Cả hai đều khép hai môi cuối tiếng: chạm nhẹ cánh mũi thấy rung êm khi ngân **`-m`** (*"nồi cơm"*), còn **`-p`** (*"lớp học"*, *"hộp quà"*) khép môi gọn không rung mũi. |

---

## 2.3. Xử Lý Tín Hiệu Tiếng Nói Thời Gian Thực (Vòng Đệm Tiền Ghi Luồng Audio, `MPM/NSDF` $F_0$, Chuẩn Hóa Bán Âm & Khẩu Hình Phổ 3 Dải)

Để trò chơi giọng nói trực quan phản hồi mượt mà ở tốc độ 60 khung hình/giây ngay khi trẻ cất tiếng mà không làm trễ luồng giao diện và không bao giờ làm méo hay mất phụ âm đầu, hệ thống (**V31–V42**) thiết kế kiến trúc xử lý tín hiệu số (**DSP**) hai tầng kết hợp giữa Trình duyệt (`VoiceTurnRecorder` trong `apps/web/app/components/speech-games/voice-turn-recorder.ts`) và Máy chủ Python (`services/speech/audio.py`).

### 2.3.1. Thu nhận PCM trên Luồng Audio (`ScriptProcessorNode`), Vòng đệm Tiền ghi `350 ms` và Ngắt câu Thích nghi

Một phát hiện kỹ thuật quan trọng trong quá trình kiểm định chuyên sâu là: nếu thu thập mẫu PCM trực tiếp bằng cách gọi `AnalyserNode.getFloatTimeDomainData` bên trong vòng lặp đồ họa `requestAnimationFrame` (`~16.67 ms`), nhịp lấy mẫu giao diện sẽ lệch pha với lượng tử đệm phần cứng của WebAudio / WASAPI (`~21.33 ms` cho 1024 mẫu hoặc `42.67 ms` cho 2048 mẫu ở $48\,\text{kHz}$), gây hiện tượng **nhân bản mẫu cũ (*comb-filtering*)** khi `rAF` chạy nhanh hoặc **rơi mất mẫu** khi khung hình trễ.

Để khắc phục triệt để, `VoiceTurnRecorder` tách bạch hoàn toàn **Luồng đo lường đồ họa (`AnalyserNode`)** và **Luồng ghi âm thanh chuẩn xác từng mẫu (`ScriptProcessorNode(2048, 1, 1)` nối tới nút câm `GainNode(0)`)**:
- **Vòng đệm tròn tiền ghi `350 ms` (`PcmPreRollRingBuffer`, `PRE_ROLL_MS = 350`)**: Luồng âm thanh liên tục ghi mẫu `Float32` vào vòng đệm tròn dung lượng $\lceil 0.35 \cdot f_s \rceil$ mẫu ngay trong giai đoạn lắng nghe chờ giọng (`LISTENING_READY`, sau khi qua khoảng chắn chống vọng siêu ngắn `ANTI_ECHO_MUTE_MS = 180 ms`). Ngay khoảnh khắc năng lượng vượt ngưỡng kích hoạt giọng nói `max(-45 dB, noiseFloorDb + 12 dB)` duy trì `150 ms`, toàn bộ `350 ms` âm thanh trước ngưỡng kích hoạt được trích xuất nguyên vẹn ghép vào đầu bản thu PCM `16 kHz` WAV — bảo toàn tuyệt đối các phụ âm xát/tắc vô thanh năng lượng thấp ở đầu từ tiếng Việt như `s`, `x`, `tr`, `ch`, `kh`, `th`.
- **Đo năng lượng hiệu dụng $\text{RMS}$ và ngắt câu theo đơn vị ngữ pháp**: Trên cửa sổ $N = 2048$ mẫu đã khử thành phần một chiều $\mu = \frac{1}{N}\sum_{i=0}^{N-1} x[i]$, năng lượng hiệu dụng được tính theo:

$$\text{RMS} = \sqrt{\frac{1}{N} \sum_{i=0}^{N-1} \left(x[i] - \mu\right)^2}, \qquad L_{\text{dB}} = 20 \log_{10}\!\left(\max(\text{RMS}, 10^{-5})\right)$$

 Bộ thu tự động đóng gói âm thanh bằng **ngưỡng lặng co giãn theo số âm tiết mục tiêu (`V42` Syllable-Scaled Local VAD Auto-Stop)**: **`350 ms`** đối với từ đơn 1 tiếng, **`560 ms`** đối với từ ghép/cụm ngắn 2–3 tiếng và **`840 ms`** đối với câu dài $\ge 4$ tiếng, vừa phản hồi tức thời cho từ đơn vừa ngăn chặn dứt điểm hiện tượng cắt cụt giữa chừng khi trẻ nghỉ lấy hơi giữa cụm dài. Song song đó, đường ống `attachWebAudioLosslessWavTap` áp dụng bộ lọc thông thấp chống răng cưa **`17-tap Hann-Windowed Sinc FIR` ($f_c = 7.600\,\text{Hz}$)** xuất trực tiếp định dạng `Lossless 16 kHz 16-bit Mono PCM WAV` (phục hồi `+5.671 dB` năng lượng dải cao $4{,}0\text{–}7{,}6\,\text{kHz}$ so với `MediaRecorder Opus 32 kbps`).

### 2.3.2. Thuật toán McLeod Pitch Method (`MPM / NSDF 85–520 Hz`) và Chuẩn hóa Bán âm Thích nghi Người nói

Trẻ em 4–8 tuổi có dây thanh ngắn và mỏng hơn người trưởng thành, khiến tần số cơ bản $F_0$ ở các vần mang thanh **Sắc** hoặc thanh **Ngã** thường vọt lên vùng $380\text{–}500\,\text{Hz}$, đồng thời giàu họa âm bậc hai dễ gây lỗi **nhảy quãng tám (*octave error*)** cho hàm tự tương quan thông thường. Trong hệ thống ([Nghiên cứu](../overnight/20261127/RESEARCH_V31.md)), hàm `estimatePitchHzFromTimeDomain` được nâng cấp lên thuật toán **McLeod Pitch Method (MPM — Philip McLeod & Geoff Wyvill, 2005)** sử dụng **Hàm Sai phân Bình phương Chuẩn hóa (*Normalized Square Difference Function — NSDF*)** trên dải tần mở rộng $[F_{\min}, F_{\max}] = [85\,\text{Hz}, 520\,\text{Hz}]$.

Với tín hiệu đã trừ trung bình $\tilde{x}[i] = x[i] - \mu$ trên cửa sổ phân tích kích thước $W$ và miền độ trễ $\tau \in [\lfloor f_s / 520 \rfloor, \lceil f_s / 85 \rceil]$, hàm tự tương quan $r'(\tau)$, năng lượng cửa sổ dịch chuyển $m'(\tau)$ và hàm $\text{NSDF}$ $n'(\tau)$ được xác định bởi:

$$r'(\tau) = \sum_{i=0}^{W - 1 - \tau} \tilde{x}[i]\,\tilde{x}[i + \tau], \qquad m'(\tau) = \sum_{i=0}^{W - 1 - \tau} \left(\tilde{x}[i]^2 + \tilde{x}[i + \tau]^2\right), \qquad n'(\tau) = \frac{2\,r'(\tau)}{m'(\tau)} \in [-1, 1]$$

Nhờ thừa số chuẩn hóa năng lượng cục bộ $m'(\tau)$ giảm đồng bộ theo độ dài chồng lấp $W - \tau$, $n'(\tau)$ không bị suy giảm biên độ ở các độ trễ lớn (giọng trầm). Thuật toán tách các khoảng dương (*positive lobes*) sau điểm cắt không âm đầu tiên, tìm cực đại toàn cục $n_{\max} = \max_{\tau} n'(\tau)$ (yêu cầu độ rõ tuần hoàn `clarity` $n_{\max} \ge 0.48$), sau đó áp dụng quy tắc **Chọn Đỉnh Khóa Đầu Tiên của McLeod**: chọn ngay cực đại cục bộ đầu tiên $\tau^*$ thỏa mãn $n'(\tau^*) \ge k \cdot n_{\max}$ với hệ số ngưỡng $k = 0.82$, triệt tiêu hoàn toàn hiện tượng bắt nhầm chu kỳ gấp đôi $2\tau^*$ hay họa âm bậc cao. Cuối cùng, độ trễ được tinh chỉnh dưới mức 1 mẫu bằng nội suy parabol trên $n'(\tau^* - 1), n'(\tau^*), n'(\tau^* + 1)$:

$$\delta = \text{clip}\!\left(\frac{n'(\tau^* + 1) - n'(\tau^* - 1)}{2\left(2n'(\tau^*) - n'(\tau^* - 1) - n'(\tau^* + 1)\right)},\; -0.5,\; 0.5\right), \qquad F_0 = \frac{f_s}{\tau^* + \delta}$$

**Chuẩn hóa bán âm thích nghi người nói (*Speaker-Adaptive Semitone Normalization*)**: Để một phụ huynh nam ($F_0 \approx 125\,\text{Hz}$) làm mẫu và một bé 5 tuổi ($F_0 \approx 295\,\text{Hz}$) cùng điều khiển mượt mà đường lượn 6 thanh điệu trên sân khấu `G2` (`tone-crystal-canvas.tsx`), hệ thống không ánh xạ tuyến tính theo Hz cố định mà ước lượng trung vị cuộn $F_{0,\text{median}}$ của các khung hữu thanh trong lượt nói và quy đổi sang độ lệch **Bán âm (*Semitones*)** trên thang logarit cảm thụ thính giác:

$$\Delta_{\text{st}}(t) = 12 \log_2\!\left(\frac{F_0(t)}{F_{0,\text{median}}}\right), \qquad H_{\text{user}}(t) = \text{clip}\!\left(0.54 + \frac{\Delta_{\text{st}}(t)}{16.0},\; 0.08,\; 0.94\right)$$

### 2.3.3. Ước lượng Khẩu hình Trực tiếp từ Tỷ lệ Phổ 3 Dải (`VisemeShape`) và Gương Tự giám sát Thính giác

Bên cạnh cao độ $F_0$, `VoiceTurnRecorder` đọc phổ tần số thực từ `AnalyserNode.getByteFrequencyData` và phân tích tỷ lệ năng lượng trên **3 dải tần formant đặc trưng** (`estimateVisemeFromSpectrum`):
1. **Dải trầm $E_{\text{low}}$ ($250\text{–}900\,\text{Hz}$ — vùng Formant $F_1$ phản ánh độ mở hàm)**: Năng lượng trội khi phát âm nguyên âm tròn/khép môi `u, ô, o` (`ROUND_U_O`) hoặc nguyên âm mở rộng `a, ă` khi đi kèm tổng năng lượng lớn (`OPEN_A`).
2. **Dải trung $E_{\text{mid}}$ ($900\text{–}2800\,\text{Hz}$ — vùng Formant $F_2$ phản ánh vị trí lưỡi trước/sau)**: Khi tỷ số $E_{\text{mid}} / E_{\text{low}}$ cao, lưỡi nâng về phía trước và khóe môi mở dẹt tạo khẩu hình nguyên âm hàng trước `i, ê, e` (`WIDE_I_E`).
3. **Dải xát cao $E_{\text{high}}$ ($3200\text{–}7500\,\text{Hz}$ — vùng nhiễu xát rối)**: Khi năng lượng tập trung mạnh ở dải tần cao trong khi độ tuần hoàn `pitchClarity` thấp, hệ thống nhận diện ngay khẩu hình âm xát `s/x`, `tr/ch` (`FRICATIVE_S_X`) để hiển thị vòng phản hồi khẩu hình trực tiếp (`voice-ai-viseme-ring`) cho bé.

Đồng thời, dựa trên lý thuyết **Tự giám sát Thính giác (*Auditory Self-Monitoring*)** trong âm ngữ học, sân khấu Trò chơi Giọng nói tích hợp nút **Gương Giọng Nói 1 Chạm (`Mẫu → Bé`)**: phát nối tiếp giọng đọc mẫu chuẩn rồi phát ngay bản thu vừa nói của bé (tự động kích hoạt khóa chống vọng `releasePlaybackMute(260)` để loa phát lại không bao giờ lọt ngược vào bộ thu của lượt kế tiếp).

Trên máy chủ `services/speech`, kiến trúc tiền xử lý âm thanh **V42** (`services/speech/audio.py`) bổ sung hai cơ chế tăng tốc và thích nghi thanh đạo hoàn toàn mù mục tiêu (`target-blind`):
1. **Giải mã trực tiếp `Zero-PyAV RIFF PCM 16 kHz` (`0.341 ms`, nhanh gấp `34.01×`)**: Khi nhận luồng `RIFF WAVE PCM 16-bit Mono 16.000 Hz` từ bộ lọc `17-tap Sinc FIR` của trình duyệt, máy chủ phân tích trực tiếp khung nhị phân `fmt `/`data` và chuyển sang mảng `float32` chuẩn hóa trong bộ nhớ RAM với độ trễ trung vị chỉ **`P50 = 0.341 ms` (`P95 = 0.417 ms`, không tải `< 0.15 ms`)**, nhanh gấp **`34.01×`** so với đường giải mã tổng quát qua demuxer `PyAV` (`P50 = 11.597 ms`, vốn chỉ còn giữ làm nhánh dự phòng `_decode_audio_pyav_fallback` cho tệp nén `WebM/Opus` hoặc `MP4/AAC`). Tín hiệu `16 kHz` sau đó chỉ đi qua **đúng một lượt cổng mạng nơ-ron `Silero VAD` (ONNX)** và truyền `vad_filter=False` xuống `faster-whisper` (`engine.py`).
2. **Chuẩn hóa Thanh đạo Thích nghi Cao độ Có Chốt chặn Quãng tám (`Target-Blind Octave-Guarded Pitch-Adaptive Child-VTLN Normalization`, `245–540 Hz → 232 Hz`)**: Do thanh quản trẻ 4–8 tuổi ngắn hơn người trưởng thành, cả tần số cơ bản $F_0$ lẫn các tần số cộng hưởng formant $F_1, F_2, F_3$ đều bị đẩy lên cao, gây lệch phân bố phổ Log-Mel của các mô hình `PhoWhisper` vốn huấn luyện trên giọng người lớn (`childDataUsed = false`). Trước khi trích xuất đặc trưng Mel, bộ tiền xử lý ước lượng trung vị $F_0$ trên các khung hữu thanh kèm kiểm tra tỷ lệ năng lượng họa âm chống nhảy quãng tám. Chỉ khi $F_0 \in [245\,\text{Hz}, 540\,\text{Hz}]$, hệ thống mới thực hiện phép nội suy sinc dải hạn đồng pha (*phase-coherent bandlimited sinc joint $F_0$ + formant scaling*) co giãn đồng thời cao độ và bao hình phổ formant về tần số neo trung tính $F_{\text{anchor}} = 232\,\text{Hz}$ theo hệ số tỷ lệ $\beta = \text{clip}(232 / F_0,\; \beta_{\min},\; 1.0)$ (ghi nhận minh bạch cờ `rawSignals.childPitchNormalized` và `estimatedVoicedF0Hz`), trong khi giữ bất biến 100% tín hiệu giọng người lớn thông thường ($F_0 < 245\,\text{Hz}$).

---

## 2.4. Kiến Trúc Transformer `PhoWhisper` và Lượng Tử Hóa `CTranslate2 int8`

### 2.4.1. Đường ống kiến trúc Encoder–Decoder của `PhoWhisper`

`PhoWhisper` kế thừa kiến trúc Sequence-to-Sequence Transformer của Whisper nhưng được tối ưu hóa biểu diễn âm học và từ vựng BPE (*Byte-Pair Encoding*) cho tiếng Việt có dấu:

```mermaid
flowchart LR
    A["Luồng Audio Micro (16kHz PCM WAV / WebM)"] --> B["Zero-PyAV RIFF Fast-Path (0.34ms) + Child-VTLN Sinc (245-540Hz -> 232Hz)"]
    B --> C["Cổng Silero VAD 1-Pass (ONNX) · Pre-pad 360ms / Post-pad 260ms"]
    C --> D["Log-Mel 80 kênh · Cửa sổ động 400 frames (fast_partial) / 3000 frames (full)"]
    D --> E["Audio Encoder · 2x Conv1D (GELU) + Sinusoidal PE + Self-Attention"]
    E --> F["Text Decoder & Align (CTranslate2 int8) · promptUsed = false + wordLogProbs"]
    F --> G["Chuẩn hóa NFC, Needleman-Wunsch & Hợp nhất 2AFC Trọng tâm Âm tiết"]
```

1. **Biểu diễn đặc trưng Log-Mel Spectrogram**: Tín hiệu $16\,\text{kHz}$ được biến đổi Fourier thời gian ngắn (STFT) với cửa sổ $400$ mẫu ($25\,\text{ms}$) và bước nhảy $160$ mẫu ($10\,\text{ms}$), chiếu qua băng lọc Mel $80$ kênh rồi lấy logarit năng lượng và chuẩn hóa về miền $[-1, 1]$.
2. **Audio Encoder**: Hai lớp tích chập một chiều `Conv1d` với hàm kích hoạt `GELU` (lớp thứ hai có `stride = 2`) nén chiều thời gian xuống $50\,\text{frames/giây}$, cộng thêm mã hóa vị trí hình sin (*sinusoidal positional embeddings*) trước khi đi qua chuỗi khối Multi-Head Self-Attention (6 tầng với kích thước ẩn $d_{\text{model}} = 512$ ở bản `base`; 12 tầng với $d_{\text{model}} = 768$ ở bản `small`).
3. **Text Decoder**: Nhận chuỗi token ngữ cảnh khởi đầu `<|startoftranscript|><|vi|><|transcribe|>` và sinh tự hồi quy từng subword tiếng Việt thông qua cơ chế Masked Self-Attention và Cross-Attention nối sang biểu diễn âm học của Encoder. Trong SpeakUp Kids, tham số `initial_prompt` bị khóa cứng ở `None` (`promptUsed = false`) nhằm đảm bảo mô hình chép lời khách quan dựa thuần túy vào tín hiệu âm thanh thực tế, không bị thiên kiến mớm trước đáp án.

### 2.4.2. Tinh chỉnh bảo toàn dấu thời gian câu ngắn và lượng tử hóa `CTranslate2 int8`

Như đã phân tích ở Chương 1, để khắc phục hiện tượng lặp đuôi vô tận trên từ đơn ngắn và sự suy hao phụ âm xát qua nén `WebM/Opus`, quy trình huấn luyện trong `scripts/speech_training/train_vietnamese_whisper.py` thực hiện hai cải tiến cốt lõi:
- **`TimestampPreservingWhisperCollator`**: Bắt buộc giữ nguyên cặp token định vị biên thời gian `<|0.00|> ... <|t_end|><|endoftext|>` với trần cứng `448` tokens trong suốt quá trình tính hàm mất mát Cross-Entropy, dạy cho bộ giải mã biết dừng chính xác ngay sau khi kết thúc âm tiết cuối cùng của từ ngắn.
- **Huấn luyện âm học thích nghi codec `libopus` & Nội suy không gian trọng số `WiSE-FT` xuyên 2 họ mô hình**: Dữ liệu giọng người lớn tiếng Việt bản quyền mở `CC0-1.0` (`childDataUsed = false`, `transcriptLeakageCount = 0` trên `745` câu đánh giá cấm) được đưa qua bộ mã hóa – giải mã `PyAV libopus` ở tốc độ bit `28 kbps` và `40 kbps`, kết hợp biến thiên tốc độ `0.93x–1.07x` và cộng nhiễu phòng `SNR 22–35 dB` trong khi đóng băng `embed_tokens` và `proj_out` (`lmHeadMaxAbsDiff = 0.0`). Sau đó, trọng số tinh chỉnh $W_{\text{ft}}$ được nội suy tuyến tính với mô hình gốc $W_0$ theo công thức $W(\alpha) = (1-\alpha)W_0 + \alpha W_{\text{ft}}$ (`WiSE-FT`, Wortsman et al., ICML 2022) kết hợp đường ống **Single-Pass Asymmetric Silero VAD (`360 ms` pre-pad / `260 ms` post-pad)**.

Sau khi nội suy, trọng số `float32` được chuyển đổi sang định dạng thực thi hiệu năng cao **`CTranslate2`** với lượng tử hóa tuyến tính **`int8`** trên từng kênh đầu ra (*per-channel symmetric quantization*):

$$s_k = \frac{\max_j |W_{k,j}|}{127}, \qquad W^{(q)}_{k,j} = \text{clip}\!\left(\left\lfloor \frac{W_{k,j}}{s_k} \right\rceil, -127, 127\right)$$

Nhờ lượng tử hóa `int8` kết hợp tập lệnh SIMD trên CPU/GPU cho toàn bộ **14 mô hình ghim `SHA-256`**, mô hình tương tác trực tiếp **`phowhisper-base-vi-5stage-v4`** ($\alpha^*=0.35$) chỉ chiếm **`76.4 MB`** bộ nhớ và nạp lạnh dưới `0.3 giây`. Đặc biệt trong phiên bản **V42** (`services/speech/engine.py`), hai tối ưu hóa suy luận mức bộ mã hóa – giải mã được bổ sung:
- **Cửa sổ Mel động `400` khung hình (`4.0 giây`) cho luồng thăm dò trò chơi thời gian thực (`fast_partial=1`)**: Thay vì luôn đệm ma trận đặc trưng Log-Mel lên cứng `3.000` khung hình (`30 giây`), các yêu cầu thăm dò giữa hơi nói của trò chơi (`POST /v1/contrast-scores?fast_partial=1`) cắt gọn cửa sổ Self-Attention của Audio Encoder xuống **`400` khung hình**, kéo độ trễ suy luận trên CPU xuống chỉ còn **`P50 = 104.88 ms` (`108.42 ms` HTTP P50, `P95 = 124.87 ms`) — nhanh gấp `~7.5×–8.2×`** so với cửa sổ `3.000` khung hình (`432.8–782.3 ms`) với `0` ca thưởng nhầm vế sai, trong khi lượt chốt cuối câu vẫn giữ trọn cửa sổ `3.000` khung hình chuẩn (`P50 = 487.33 ms` trên dịch vụ đơn không tải).
- **Giải mã tinh gọn cho đoạn âm ngắn `<= 5 giây` (`/v1/transcriptions`)**: Kích hoạt `without_timestamps=True` kết hợp `beam_size = 2` thích nghi giúp loại bỏ chu kỳ sinh token định thời dư thừa, đưa độ trễ chép lời đoạn ngắn không tải xuống **`P50 = 400.13 ms`** ngay trên máy cá nhân mà không gửi bất kỳ byte âm thanh nào ra khỏi `127.0.0.1:8001`.

---

## 2.5. Thuật Toán Quy Hoạch Động Needleman–Wunsch Căn Chỉnh Từng Âm Tiết Tiếng Việt

Khi học liệu mở rộng lên Bậc 4 (Cụm từ & Câu khung 3–8 âm tiết) và Bậc 5 (Hội thoại & Truyện kể 4–10 âm tiết), cách so khớp chuỗi toàn cục (`exact match`) không còn đủ tinh tế: trẻ nhỏ rất hay nói thêm từ đệm đầu câu (*"dạ con thấy..."*), nói thiếu một tiếng trong câu dài hoặc chỉ lệch nhẹ một dấu thanh. Để chấm khích lệ công bằng từng tiếng trên thanh Karaoke và phát hiện đúng cặp âm vị trẻ cần hỗ trợ, hệ thống xây dựng thuật toán **`analyzeVietnameseUtteranceAlignment`** (`packages/contracts/src/vietnamese.ts`).

### 2.5.1. Ma trận chi phí thay thế âm vị học tiếng Việt

Giả sử câu mục tiêu sau chuẩn hóa `NFC` gồm $n$ âm tiết $T = (t_1, t_2, \dots, t_n)$ và chuỗi transcript nhận dạng từ `PhoWhisper` gồm $m$ âm tiết $O = (o_1, o_2, \dots, o_m)$. Mỗi âm tiết $x$ được phân rã thành bộ ba $(\text{init}(x), \text{rhyme}(x), \text{tone}(x))$. Hàm `classifySyllablePair(t_i, o_j)` định nghĩa chi phí thay thế âm vị học $c_{\text{sub}}(t_i, o_j) \in [0, 1]$ theo 5 mức độ gần gũi ngữ âm:

$$c_{\text{sub}}(t_i, o_j) = \begin{cases}
0.00 & \text{nếu } t_i = o_j \quad (\texttt{EXACT} \text{ — khớp trọn vẹn cả chữ lẫn dấu thanh}), \\[4pt]
0.25 & \text{nếu } \text{init}(t_i) = \text{init}(o_j) \land \text{rhyme}(t_i) = \text{rhyme}(o_j) \land \text{tone}(t_i) \neq \text{tone}(o_j) \quad (\texttt{TONE\_SHIFT}), \\[4pt]
0.35 & \text{nếu } \text{rhyme}(t_i) = \text{rhyme}(o_j) \land \{ \text{init}(t_i), \text{init}(o_j) \} \subseteq G_{\text{conf}} \quad (\texttt{INITIAL\_SHIFT} \text{ cùng nhóm nhầm}), \\[4pt]
0.50 & \text{nếu } \text{rhyme}(t_i) = \text{rhyme}(o_j) \land \text{init}(t_i) \neq \text{init}(o_j) \text{ ngoài } G_{\text{conf}} \quad (\texttt{INITIAL\_SHIFT}), \\[4pt]
0.55 & \text{nếu khớp chuỗi không dấu hoặc trùng âm đầu hợp lệ} \quad (\texttt{RHYME\_NEAR}), \\[4pt]
1.00 & \text{trong các trường hợp khác} \quad (\texttt{MISSED}).
\end{cases}$$

trong đó $G_{\text{conf}}$ là tập 7 nhóm phụ âm đầu dễ nhầm lẫn ở trẻ em (`l/n`, `tr/ch`, `s/x`, `r/d/gi`, `kh/th/h`, `ng/ngh/nh`, `c/k/qu/t`).

### 2.5.2. Công thức truy hồi quy hoạch động bất đối xứng và hệ số khoan dung độ tuổi

Bảng quy hoạch động $DP$ kích thước $(n+1) \times (m+1)$ được khởi tạo bất đối xứng để phản ánh đúng đặc điểm lời nói trẻ em: việc bỏ sót một âm tiết mục tiêu (`UP`) chịu phạt nặng $\gamma_{\text{miss}} = 1.0$, trong khi việc trẻ nói dư một tiếng đệm tự nhiên (`LEFT`) chỉ chịu phạt nhẹ $\gamma_{\text{extra}} = 0.6$:

$$DP[i][0] = 1.0 \cdot i \quad (1 \le i \le n), \qquad DP[0][j] = 0.6 \cdot j \quad (1 \le j \le m)$$

$$DP[i][j] = \min \begin{cases}
DP[i-1][j-1] + c_{\text{sub}}(t_i, o_j) & (\texttt{DIAG} \text{ — ghép cặp âm tiết } t_i \leftrightarrow o_j), \\[4pt]
DP[i-1][j] + 1.0 & (\texttt{UP} \text{ — âm tiết mục tiêu } t_i \text{ bị bỏ sót}), \\[4pt]
DP[i][j-1] + 0.6 & (\texttt{LEFT} \text{ — bỏ qua tiếng đệm thừa } o_j).
\end{cases}$$

```mermaid
flowchart LR
    T["Câu mục tiêu T (n âm tiết) · VD: nón lá che nắng"] --> S1["Phân rã Âm vị NFC (initial, rhyme, tone)"]
    O["Transcript ASR O (m âm tiết) · VD: dạ lón lá che nắng"] --> S1
    S1 --> DP["Quy hoạch động Needleman-Wunsch · DP (n+1)x(m+1), phạt dư 0.6 / thiếu 1.0"]
    DP --> BT["Truy vết ngược · Gắn nhãn EXACT / TONE_SHIFT / INITIAL_SHIFT"]
    BT --> AGE["Áp ngưỡng khoan dung Độ tuổi (4-6 tuổi vs 7-8 tuổi)"]
    AGE --> OUT["Kết quả: BULLSEYE / CLOSE_HIT / EFFORT_RETRY + Mẹo Khẩu hình 4D (l/n)"]
```

Sau bước truy vết ngược từ $(n, m)$ về $(0, 0)$ với độ phức tạp $O(n \cdot m)$ (với $n, m \le 15$, thời gian tính toán $< 0.1\,\text{ms}$), thuật toán thu được số âm tiết khớp tuyệt đối $N_{\text{exact}}$ (`status === 'EXACT'`) và số âm tiết đạt hoặc gần đạt $N_{\text{close}}$ (`EXACT | TONE_SHIFT | INITIAL_SHIFT | RHYME_NEAR`). Để tôn trọng sự phát triển sinh lý cấu âm theo lứa tuổi, ngưỡng phân loại kết quả tổng thể `overallOutcome` được thiết lập linh hoạt theo `ageBand`:

- **Mức `BULLSEYE` (Trúng đích xuất sắc)**: Đạt khi khớp hoàn toàn một đáp án trong `acceptedAnswers`, hoặc tỷ lệ $N_{\text{exact}} / n \ge 0.75$ đối với trẻ nhỏ **`4–6` tuổi** đọc câu từ 3 tiếng trở lên ($n \ge 3$), hoặc $N_{\text{exact}} / n \ge 0.80$ đối với câu dài $n \ge 5$ ở nhóm **`7–8` tuổi** (và $1.00$ với từ ngắn 1–2 tiếng).
- **Mức `CLOSE_HIT` (Gần trúng đích — Khích lệ kèm mẹo khẩu hình)**: Đạt khi chưa tới ngưỡng `BULLSEYE` nhưng tỷ lệ $N_{\text{close}} / n \ge 0.50$ đối với trẻ **`4–6` tuổi** (hoặc $\ge 0.60$ đối với trẻ **`7–8` tuổi**).
- **Mức `EFFORT_RETRY` (Ghi nhận nỗ lực — Mời nghe lại mẫu)**: Các trường hợp còn lại, hệ thống không bao giờ báo lỗi tiêu cực mà trích xuất ngay `detectedConfusionPair` đầu tiên (ví dụ `'l/n'`) để hiển thị hình khẩu hình trực quan `mouthAsset4d` và mẹo hướng dẫn lưỡi – luồng hơi tương ứng.

### 2.5.3. Hợp nhất Đối âm Trọng tâm Âm tiết Cấp từ `wordLogProbs` và Chốt chặn Khen nhầm Tiên nghiệm BPE (`V42`)

Khi chấm đối chiếu hai ứng viên mù (`2AFC`: mục tiêu $C_{\text{target}}$ và vế đối âm sai $C_{\text{foil}}$, xáo trộn thứ tự bằng bộ sinh số ngẫu nhiên mật mã `CSPRNG`) trên các từ ghép hoặc cụm từ nhiều tiếng (ví dụ *"bàn chân"* ↔ *"bàn châng"* hay *"nón lá"* ↔ *"lón lá"*), nếu chỉ lấy trung bình log-probability trên toàn bộ chuỗi BPE token của cả câu ($\Delta_{\text{mean}} = \bar{\ell}_{\text{target}} - \bar{\ell}_{\text{foil}}$), các âm tiết giống hệt nhau giữa hai vế (như chữ *"bàn"* hoặc chữ *"lá"*) sẽ làm **pha loãng biên độ phân biệt âm học** tại đúng âm tiết mang nét khu biệt.

Để khắc phục hiện tượng pha loãng này, phiên bản **V42** (`services/speech/engine.py` và `apps/api/src/ln-contrast-fusion.ts`) trích xuất mảng xác suất logarit cấp từng từ/âm tiết **`wordLogProbs`** từ kết quả căn chỉnh cưỡng bức `CTranslate2 align()`, xác định vị trí các âm tiết khác nhau $I_{\text{diff}} = \{ i \mid w^{(\text{target})}_i \neq w^{(\text{foil})}_i \}$ và tính biên độ hợp nhất trọng tâm $\Delta_{\text{eff}}$:

$$\Delta_{\text{focus}} = \frac{1}{|I_{\text{diff}}|} \sum_{i \in I_{\text{diff}}} \left(\ell^{(\text{target})}_i - \ell^{(\text{foil})}_i\right), \qquad \Delta_{\text{eff}} = 0.75\,\Delta_{\text{focus}} + 0.25\,\Delta_{\text{mean}}$$

Song song với $\Delta_{\text{eff}}$, tầng hợp nhất áp dụng **3 chốt chặn an toàn âm vị học** nhằm bảo vệ tính chính xác sư phạm:
1. **Cứu âm đầu bị rơi khỏi bộ phân loại giải mã tự do (`Classifier-Drop Rescue`)**: Khi bộ giải mã tự do chép lệch nhẹ phụ âm cuối của tiếng đi kèm (ví dụ *"nón lá"* bị chép thành *"nóng lá"* làm lệch vần), nếu $\Delta_{\text{eff}}$ vượt ngưỡng tin cậy cao và xác suất token cực tiểu `minTokenProb` của ứng viên mục tiêu vượt trội rõ rệt so với vế đối, hệ thống khôi phục phán quyết đúng thay vì bỏ sót.
2. **Quy tắc ưu tiên bắt vế nhầm trên mức `CLOSE_HIT` (`Foil-Precedence`)**: Khi căn chỉnh Needleman–Wunsch xếp câu nói vào mức gần đúng `CLOSE_HIT` nhưng biên đối chiếu âm học lại nghiêng về vế phát âm sai ($\Delta_{\text{eff}} \le -\tau_{\text{foil}}$), hệ thống ưu tiên gắn nhãn `FOIL_HEARD` (`0` sao) để không bao giờ khen thưởng nhầm lỗi ngọng âm trọng tâm.
3. **Chốt chặn khen nhầm do tiên nghiệm từ vựng BPE trên cặp âm tinh tế (`Subtle-Pair BPE Lexical-Prior False-Praise Guard`)**: Trong bộ từ vựng subword BPE của `PhoWhisper`, từ có nghĩa phổ biến (như *"nồi cơm"*, *"đôi mắt"*) thường có xác suất tiên nghiệm ngôn ngữ cao hơn hẳn từ giả âm tiết hiếm (như *"nồi cợp"*, *"đôi mắc"*). Đối với các cặp đối lập tinh tế dễ chịu thiên kiến BPE (`s/x`, `tr/ch`, `-n/-ng`, `-t/-c`, `hỏi/ngã`), hệ thống yêu cầu đồng thời biên độ $\Delta_{\text{eff}}$ vượt ngưỡng bù tiên nghiệm của từng nhóm âm (`PER_PHONEME_CONTRAST_MARGINS`) và sự đồng thuận không mâu thuẫn từ chuỗi giải mã tự do trước khi trả `TARGET_HEARD`; các ca lưng chừng được đẩy an toàn vào vùng hoãn `UNSURE` để mời Phụ huynh nghe đối chiếu.

---

## 2.6. Kiến Trúc Bộ Chấm Phát Âm Cấp Âm Vị & 6 Thanh Điệu Tiếng Việt Miền Bắc `wav2vec2-vi-north-pron-v2` (`int8` ONNX)

Mặc dù cơ chế đối chiếu 2 ứng viên trên `PhoWhisper` cải thiện đáng kể khả năng bắt lỗi so với giải mã tự do, kiến trúc Sequence-to-Sequence dùng từ vựng subword BPE vẫn mang thiên kiến ngôn ngữ học ở tầng Decoder và chưa tách trực tiếp điểm số cấu âm thành 3 thành tố độc lập của âm tiết tiếng Việt (**Âm đầu · Vần & Âm cuối · Thanh điệu**). Để giải quyết tận gốc bài toán chấm phát âm chuyên biệt cho trẻ em Việt Nam và học sinh dân tộc thiểu số mà không cần thư viện `PyTorch` nặng nề lúc vận hành, phiên bản **`v2.9.0`** xây dựng và hợp nhất mô hình chính thức **`wav2vec2-vi-north-pron-v2` (Bộ đệm `@lru_cache(2048)` CTC G2P + Phản chiếu Chính tả Học đường Python + Vòng đệm đo lường `PronunciationTelemetryRing` `maxlen = 128` trên `/ready` + Giải mã WAV Đa Định Dạng `24-bit` / `float32` / `32–48 kHz` FIR Blackman `5,1×` + `DSP v2.1` + Vector Hóa Lô CTC `v2.2` + Chống Nhiễu, Khử Vang Lớp Học, Đo Nhịp Điệu & Hình Dạng Đường Nét `F0` 6 Thanh `v2.3.0–v2.9.0` + Suy luận ONNX Phi Khóa `1,59×`)** (`services/speech/pron/`, `models/registry.json`) cho toàn bộ `/hoc`, `/voice-lab` và 5 trò chơi giọng nói (`G1`, `G2`, `G3`, `/mua-chu`, `/non-la-jump`).

### 2.6.1. Từ điển G2P `48` Âm vị Tiếng Việt Miền Bắc, Chuẩn hóa Chính tả Học đường và Hồ sơ Người học (`NORTH_STANDARD` / `ETHNIC_MINORITY`)

Trước khi phân rã âm tiết, tầng chuẩn hóa chính tả tiếng Việt dùng chung xuyên suốt `@speakup/contracts` (`packages/contracts/src/vietnamese.ts`), `services/speech/pron/g2p_north.py`, Backend API và Web quy chuẩn thống nhất các biến thể đặt dấu thanh kiểu cũ/mới và lỗi gõ trượt phổ biến (`òa/oà`, `ủy/uỷ`, `óe/oé`, `khỏe/khoẻ`, `thúy/thuý`, `quý/qúy`, `gía/giá`, `xoài/xòai`, `khuỷu/khủyu`), đồng thời **bảo toàn sự đối lập từ vựng – thanh điệu giữa `"gì"` và `"gi"`** và cung cấp hàm ánh xạ ngược `formatVietnameseG2pUnitDisplay` chuyển mã G2P kỹ thuật sang nhãn chính tả học đường thân thiện (`"∅" → "âm mở"`, `"d_" → "đ"`, `"f" → "ph"`, quy tắc ngữ cảnh `c/k/qu`, `d/gi`, `ng/ngh`, `g/gh` và 19 vần bán nguyên âm cuối `aj → ai`, `ăw → au`). Mô-đun chuyển đổi chữ viết sang âm vị `services/speech/pron/g2p_north.py` (kèm bộ đệm `@lru_cache(maxsize=2048)`) sau đó ánh xạ tất định từng âm tiết tiếng Việt chuẩn `NFC` sang chuỗi âm vị thuộc bảng từ vựng **`48` đơn vị CTC** (`vocab.json`, ký hiệu `0` là `<blank>`):
- **22 âm vị Âm đầu (`idx 1..22`)**: Bao gồm tắc thanh hầu mặc định `/ʔ/` cùng các phụ âm đầu khu biệt sư phạm (`/ɓ/`, `/k/`, `/kw/`, `/tɕ/`, `/ʈʂ/`, `/z/`, `/ɗ/`, `/ɣ/`, `/h/`, `/x/`, `/l/`, `/m/`, `/n/`, `/ɲ/`, `/ŋ/`, `/p/`, `/f/`, `/s/`, `/ʂ/`, `/t/`, `/tʰ/`, `/v/`), vừa phản ánh chuẩn âm vị tiếng Việt miền Bắc vừa giữ đối lập mục tiêu cho các bài luyện chính âm học đường (`l/n`, `s/x`, `tr/ch`).
- **1 âm đệm tròn môi (`idx 23`)**: `/w/` (`-o-` / `-u-`).
- **14 hạt nhân Nguyên âm đơn & Nguyên âm đôi/ba (`idx 24..37`)**: Phân biệt đầy đủ độ dài ngắn (`/a/` vs `/ă/`, `/ə/` vs `/əː/`) và các nguyên âm đôi chuyển sắc (`/iə/`, `/uə/`, `/ɯə/`).
- **10 vị trí Âm cuối (`idx 38..47`)**: Bao gồm 8 phụ âm cuối khép vần đóng vai trò khu biệt nghĩa sống còn trong tiếng Việt (`-p`, `-t`, `-c`, `-ch`, `-m`, `-n`, `-ng`, `-nh`) và 2 bán nguyên âm cuối (`-i/-y`, `-u/-o`).

Trên nền G2P này, hàm `get_confusion_competitors` tự động sinh tập **đối thủ cạnh tranh âm vị (*Phonological Confusion Competitors*)** sát thực tế cho từng thành tố: đối lập phụ âm đầu (`l ↔ n`, `s ↔ x`, `tr ↔ ch`, `r/d/gi`, kèm các cặp chuyển di ngôn ngữ mẹ đẻ vùng cao `ETHNIC_MINORITY` như `b → p`, `nh → n`), đối lập thay thế hoặc **rơi mất hoàn toàn phụ âm cuối** (ví dụ `-t ↔ -c ↔ Ø`, `-n ↔ -ng ↔ Ø`, `-m ↔ -p ↔ Ø` — lỗi rất phổ biến ở học sinh dân tộc thiểu số `ETHNIC_MINORITY` có tiếng mẹ đẻ thiên về âm tiết mở), và đối lập giữa 6 thanh điệu miền Bắc (`ngang`, `huyền`, `sắc`, `hỏi`, `ngã`, `nặng`, bao gồm cả cặp `hỏi ↔ ngã`, `ngã ↔ nặng` và đối lập `sắc ↔ nặng` trên vần khép tắc `-p/-t/-c/-ch`).

### 2.6.2. Mạng Biểu diễn Âm học Wav2Vec2 CTC Kết hợp Đầu Phân loại 6 Thanh `NorthernToneHead` và Đường lượn `Viterbi F0`

Kiến trúc mô hình `wav2vec2-vi-north-pron-v2` kế thừa bộ trích xuất đặc trưng tự giám sát tiếng Việt `nguyenvulebinh/wav2vec2-base-vietnamese-250h` và mở rộng thành hai nhánh dự đoán đồng thời ở cấp khung thời gian ($50\,\text{frames/giây}$):

```mermaid
flowchart LR
    W["PCM 16kHz + Cắt lặng + Child-VTLN"] --> B["Wav2Vec2 Acoustic Backbone (int8 ONNX)"]
    W --> F0["Quỹ đạo Viterbi F0 5-D (mean, slope, curvature, min_pos, glottal_drop)"]
    B --> CTC["Đầu CTC 48 Âm vị · log P(p_t | x)"]
    B --> H["Biểu diễn Ngữ cảnh Thanh 256-D"]
    CTC --> VA["Căn chỉnh Cưỡng bức Viterbi Ổn định Nhóm rộng"]
    VA --> GOP["GOP + Competitor LLR + DSP Âm xát/Âm cuối"]
    VA --> POOL["Gộp Khung Hữu thanh Từng Âm tiết"]
    POOL --> TH["NorthernToneHead (tone_classifier.onnx · 6 Thanh Miền Bắc)"]
    F0 --> TH
    GOP --> OUT["Phán quyết 3 Phần: Âm đầu · Vần & Âm cuối · Thanh điệu (CORRECT / CONFUSED / UNCLEAR)"]
    TH --> OUT
```

1. **Nhánh Âm vị CTC (`wav2vec2_phoneme_tone.int8.onnx`)**: Xuất ma trận xác suất logarit hậu nghiệm $\log P(p_t \mid \mathbf{x}) \in \mathbb{R}^{T \times 48}$ cho 48 nhãn âm vị/blank và chuỗi biểu diễn ẩn ngữ cảnh 256 chiều $\mathbf{h}_t \in \mathbb{R}^{256}$.
2. **Nhánh Thanh điệu Kết hợp Phổ – Cao độ (`NorthernToneHead` — `tone_classifier.onnx`)**: Sau khi bộ căn chỉnh xác định đoạn khung $[t_{\text{start}}, t_{\text{end}})$ của từng âm tiết, hệ thống trích xuất đồng thời vector gộp trung bình phần vần hữu thanh $\bar{\mathbf{h}}_{\text{rime}} \in \mathbb{R}^{256}$ và vector **5 đặc trưng hình học quỹ đạo cao độ `Viterbi F0` chuẩn hóa theo người nói** (`f0_contour.py`): độ cao trung bình tương đối `mean`, độ dốc tuyến tính `slope`, độ cong bậc hai `curvature`, vị trí điểm võng cực tiểu `min_pos` (khu biệt thanh `hỏi`) và độ sụt năng lượng/cao độ khép thanh hầu giữa hoặc cuối vần `glottal_drop` (khu biệt thanh `ngã` và thanh `nặng`), từ đó phân loại chính xác xác suất hậu nghiệm 6 thanh điệu miền Bắc $P(y_{\text{tone}} \mid \bar{\mathbf{h}}_{\text{rime}}, \mathbf{f}_{F_0})$.

### 2.6.3. Căn chỉnh Cưỡng bức Ổn định Nhóm rộng, Điểm GOP, Tỷ số Hợp lý Đối thủ (LLR) và Lượng tử hóa `int8` ONNX

Một nhược điểm kinh điển của căn chỉnh cưỡng bức Viterbi CTC thông thường trong chấm phát âm là hiện tượng **ép co âm vị phát âm sai (*Mispronounced-Phoneme Squashing*)**: khi trẻ nói `"lón"` nhưng chuỗi ép căn chỉnh là `/n ɔ n/`, thuật toán Viterbi có xu hướng dồn nhãn `/n/` vào đúng 1 khung biên nhiễu `20 ms` để tránh phạt, làm mờ lỗi ngọng. Trong `services/speech/pron/scorer.py`, đồ án khắc phục bằng **Căn chỉnh Viterbi Ổn định Nhóm rộng (*Broad-Class Stabilized Forced Alignment*)**: tại mỗi bước căn chỉnh, năng lượng phát xạ của một âm vị được lấy cực đại có điều hòa trên toàn nhóm vị trí cấu âm rộng tương ứng (nhóm Âm đầu `1..22`, Âm đệm `23`, Âm chính `24..37`, Âm cuối `38..47`), giữ cho biên thời gian $[t_a, t_b)$ của âm đầu và phần vần luôn bám đúng thực tế âm học ngay cả khi trẻ phát âm nhầm âm vị.

Trên đoạn khung $[t_a, t_b)$ đã định vị của từng đơn vị mục tiêu $u$ (Âm đầu hoặc Vần/Âm cuối) và tập đối thủ cạnh tranh $\mathcal{C}(u)$, hệ thống tính đồng thời điểm **Goodness of Pronunciation (GOP)** và **Biên độ Tỷ số Hợp lý Đối thủ Kết hợp DSP v2.1 (*DSP-Fused Competitor Log-Likelihood Ratio v2.1 — LLR*)** bằng quy hoạch động CTC Forward chính xác $\mathcal{L}_{\text{CTC}}$ (hấp thụ từ đệm tiền tố/hậu tố với cổng chống kích hoạt nhầm trên âm tiết nghẹn `ngã`, đồng thời bắc cầu qua điểm khép thanh hầu `1–3` khung `[ʔ]` để khôi phục trọn vẹn đuôi vút `[4]` của thanh `ngã [32ʔ4]`), chuẩn hóa `Child-VTLN` kết hợp hệ số tỷ lệ dải tần theo bách phân vị thứ `85` của $F_0$ hữu thanh giúp bảo vệ giọng trẻ em ở thanh trầm (`hỏi/huyền/nặng`), và hiệu chỉnh tín hiệu số DSP vật lý (`SBER 4.3–7.8 kHz / 1.7–3.9 kHz` cho `s/x`, độ nghiêng phổ bật hơi cho `tr/ch`, đảo dấu locus âm cuối `-n/-t` vs `-ng/-c` trên nguyên âm tròn môi sau `/u, ô, o, uô/`, neo vùng ổn định nguyên âm `[0.25..0.55]` cùng `LPC-8 F3-F2 velar pinch` và tỷ số năng lượng điểm khép trên `/a, ă/` cho `-p/-t/-c/-m/-n/-ng`, cổng thanh `hỏi [313]` mượt hữu thanh & chống tăng nhầm `nặng` trên âm vang dài `huyền`):

$$\text{GOP}(u) = \frac{1}{t_b - t_a} \sum_{t = t_a}^{t_b - 1} \log \frac{P(u \mid \mathbf{x}_t)}{\max_{v \in \mathcal{B}(u)} P(v \mid \mathbf{x}_t)}, \qquad \text{Margin}(u) = \mathcal{L}_{\text{CTC}}(u \mid \mathbf{x}_{t_a:t_b}) - \max_{c \in \mathcal{C}(u)} \mathcal{L}_{\text{CTC}}(c \mid \mathbf{x}_{t_a:t_b}) + \Delta_{\text{DSP}}(u)$$

- Khi $\text{Margin}(u) \ge \tau_{\text{min}}$ và $\text{GOP}(u) \ge \gamma_{\text{min}}$: thành tố đạt chuẩn (`ok = true`, tô màu **Xanh ngọc khích lệ**).
- Khi $\text{Margin}(u) \le \tau_{\text{confused}}$ (đối thủ cạnh tranh $c^*$ thắng rõ rệt): thành tố được đánh dấu `CONFUSED` (tô màu **Vàng cam ấm** kèm ghi nhận chính xác âm nghe được `heard = c*` và mẹo sửa khẩu hình trực tiếp).
- Trong vùng trung gian $(\tau_{\text{confused}}, \tau_{\text{min}})$: thành tố rơi vào trạng thái an toàn `UNCLEAR` để mời nghe lại hoặc chuyển sang khay xác nhận bất biến của phụ huynh trên `/phu-huynh`.

Toàn bộ mạng nơ-ron được xuất sang đồ thị tĩnh ONNX và lượng tử hóa động **`int8`** (`wav2vec2_phoneme_tone.int8.onnx` giảm kích thước từ `365,4 MiB` xuống **`121,3 MiB`**), chạy trực tiếp bằng `onnxruntime` CPU phi khóa (`PronunciationScorer` loại bỏ khóa tuần tự toàn cục `self.lock`, tăng thông lượng 2 luồng đồng thời **`1,59×`** với `94/94` khớp tuyệt đối, kết hợp giải mã nhanh WAV đa định dạng `24-bit PCM` / `32-bit IEEE float` / `32–48 kHz` FIR Blackman `31-tap` không qua PyAV tăng tốc `5,1×`, hồ vùng đệm nháp FFT / tự tương quan / Viterbi theo luồng `_F0ScratchBuffers` trong `f0_contour.py` giảm **`78,9%` cấp phát đỉnh NumPy mỗi lượt** [`425.340 B → 89.833 B`] với `0,000000000000 Hz` sai lệch `F0` và mô-đun đo nhịp điệu câu nói thuần NumPy `compute_utterance_prosody` `< 0,15 ms` kèm nhãn hình dạng đường nét `F0` 6 thanh theo âm tiết không đổi phán quyết `syllableContourShapes` trong `prosody.py`, `ORT_SEQUENTIAL`, tắt `allow_spinning`, gộp lô `tone_session`, chốt chặn quá tải đồng thời `503 SPEECH_UNAVAILABLE` [`MODEL_BUSY`], quy hoạch động tiến CTC vector hóa theo lô **`ctc_forward_log_likelihood_batch`** cùng cắt tỉa ứng viên Tầng 1 bảo toàn cặp tối thiểu `Levenshtein <= 2` trên `/pronunciation/quick` giúp **tăng tốc `3,4×–3,9×`** dưới tải đa ứng viên với `0,0000` sai lệch điểm số, kết hợp chuỗi chống nhiễu & khử vang lớp học **`condition_browser_mic_16k` (`v2.3.0–v2.9.0`)** [khử xung `< 8 ms` + lọc lược hài nguồn xung SMPS `50/60 Hz` `1..5×` + cổng phổ Wiener nhiễu quạt `< 4,2 kHz` + liftering khử đuôi vang lớp học có điều kiện `RT60_est >= 240 ms` + lọc thông cao bậc 2 `70 Hz` + AGC hướng lên gối mềm + Limiter `1 dB` + `trim_silence_16k` sau `decode_audio`, giữ nguyên telemetry thô ADR 0002 & `0/94` sai khác `0,000000` trên mẫu sạch `val` & `val_eval`, phục hồi `F1` giọng nhỏ + xung lên `0,8687`, nhiễu nguồn SMPS lên `0,8687`, nhiễu quạt `18 dB` lên `0,8317` và vang lớp học `RT60 = 350 ms` từ `0,7788 → 0,8491`], bộ đệm `@lru_cache(2048)` CTC G2P + hàm phản chiếu chính tả học đường Python `format_vietnamese_g2p_unit_display`, vòng đệm tròn đo lường sức khỏe luồng an toàn `PronunciationTelemetryRing` (`maxlen = 128` trên `GET /ready`) và **`161/161` bài kiểm thử đơn vị Python giọng nói + `47/47` bài kiểm thử kịch bản Python**, hỗ trợ linh hoạt `max_duration_seconds ∈ [0.4, 15.0]` kèm `audioQuality`, `SPEECH_PRON_THREADS=2` trên VPS / `4` trên máy trạm) mà **không cần cài đặt `torch` hay `torchaudio` lúc vận hành**, đồng thời hiệu chuẩn bộ ngưỡng $(\tau_{\text{min}}, \tau_{\text{confused}}, \gamma_{\text{min}})$ trên tập kiểm định bất giao người nói & họ từ `val_eval` và khóa cứng qua cổng phát hành mù đơn lần chống rò rỉ tập `test` (`calibration.json` `SHA-256 = 30e483c2...` & `tone_classifier.onnx` `SHA-256 = 8190cd7a...`), đảm bảo tỷ lệ khen nhầm `falsePraiseRate <= 15%` (thực tế chỉ còn **`1,59%`**, `1/63` ca trên tập `test_eval` đóng băng mù, đạt **`overallMispronunciationF1 = 0,8986`** và **`final_coda F1 = 0,9231`**).

---

## 2.7. Tiểu Kết Chương 2

Chương 2 đã xây dựng trọn vẹn nền tảng lý thuyết liên ngành cho hệ thống **SpeakUp Kids (`v2.9.0`)**: kết hợp ngữ âm học cấu trúc âm tiết, chuẩn hóa chính tả học đường tiếng Việt nguồn đơn (phản chiếu 1-đối-1 phía Python kèm `@lru_cache(2048)` CTC G2P & hợp đồng nhịp điệu có định kiểu `PronunciationProsodySummarySchema`), bộ khớp thuần 10 nhóm âm vị, bộ lọc tước ký tự ẩn định dạng/điều hướng `stripInvisibleFormatChars`, gợi ý đồng hành 10 nhóm + âm cuối + phương ngữ cùng huấn luyện nhịp đồng đọc câu/truyện Bậc `4–5` và 6 thanh điệu tiếng Việt, phân tích cấu âm 10 nhóm đối lập âm vị, xử lý tín hiệu $F_0$ `MPM/NSDF` không cấp phát nhanh gấp `4,0×` thời gian thực `60fps`, kiến trúc bộ chấm âm vị & 6 thanh miền Bắc chính thức **`wav2vec2-vi-north-pron-v2` (`48` âm vị G2P, Telemetry vòng tròn `/ready`, Giải mã WAV đa định dạng `5,1×`, CTC + `NorthernToneHead` + `1D-Viterbi F0` đệm nháp theo luồng, `Forced-Alignment GOP` & `DSP-Fused Competitor LLR v2.1` + Vector Hóa Lô CTC `v2.2` + Khử vang Lớp học, Nhịp điệu Câu nói & Hình dạng Đường nét `F0` 6 Thanh `v2.9.0`, `int8` ONNX phi khóa)** song hành cùng nhánh dự phòng `PhoWhisper int8` (`Zero-PyAV 0,341 ms`, `Child-VTLN`, quy hoạch động Needleman–Wunsch). Đây là cơ sở trực tiếp để thiết kế kiến trúc hệ thống `27` models, lộ trình `/hoc`, 5 trò chơi giọng nói hợp nhất ONNX và hàng rào bảo mật dữ liệu trẻ em tại [Chương 3](./CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md).
