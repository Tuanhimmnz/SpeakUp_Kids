# CHƯƠNG 2: CƠ SỞ LÝ THUYẾT VÀ CÁC CÔNG TRÌNH LIÊN QUAN

Chương này trình bày nền tảng lý thuyết ngữ âm học, toán học xử lý tín hiệu và học máy đứng sau lõi đánh giá phát âm tiếng Việt của hệ thống **SpeakUp Kids**. Nội dung chương đi từ đặc điểm cấu trúc âm tiết tiếng Việt, sáu thanh điệu và mười nhóm lỗi nói ngọng thường gặp ở trẻ miền Bắc, đến các phương pháp thu nhận âm thanh thời gian thực, kiến trúc nhận dạng tiếng nói `PhoWhisper`, mô hình phát hiện lỗi phát âm cấp âm vị `wav2vec2-vi-north-pron-v2` lượng tử hóa `int8` ONNX, thuật toán quy hoạch động gióng hàng âm tiết Needleman–Wunsch, khảo sát các công trình liên quan và hệ thống công nghệ được lựa chọn xây dựng sản phẩm.

---

## 2.1. Tổng Quan Về Lỗi Phát Âm Ở Trẻ và Ngữ Âm Tiếng Việt

### 2.1.1. Đặc điểm ngữ âm âm tiết tiếng Việt và đường lượn sáu thanh điệu

Theo ngữ âm học tiếng Việt hiện đại (Đoàn Thiện Thuật; Cao Xuân Hạo), tiếng Việt thuộc loại hình ngôn ngữ đơn lập, giàu thanh điệu và có tính phân tiết rõ rệt: mỗi âm tiết (*tiếng*) là một đơn vị phát âm tự nhiên, trùng với ranh giới hình vị và được tách biệt bằng khoảng trắng trên chữ Quốc ngữ. Ở dạng cấu trúc đầy đủ nhất, một âm tiết tiếng Việt gồm năm thành tố được tổ chức thành hai bậc cấu trúc kết hợp với thanh điệu bao trùm toàn bộ phần hữu thanh:

```mermaid
flowchart TD
    S["Âm tiết tiếng Việt (Syllable)"] --> T["Thanh điệu (6 thanh: ngang, huyền, sắc, hỏi, ngã, nặng) · Đường lượn F0"]
    S --> I["Âm đầu (Initial) · 27 tổ hợp chữ ghi phụ âm đầu (b, c/k/q, ch, tr, l, n, s, x, ng/ngh...)"]
    S --> R["Phần Vần (Rhyme)"]
    R --> M["Âm đệm (Medial Glide) · -o- / -u- làm tròn môi"]
    R --> N["Âm chính (Nucleus) · 12 nguyên âm đơn và các nguyên âm đôi/ba (iê/yê, uô, ươ...)"]
    R --> C["Âm cuối (Coda) · Vần mở, bán nguyên âm (-i/-y, -o/-u), âm mũi (-m, -n, -ng, -nh), âm tắc (-p, -t, -c, -ch)"]
```

Trong mô-đun phân tích ngữ âm tất định `packages/contracts/src/vietnamese.ts` (hàm `analyzeVietnameseSyllable`), từng âm tiết đầu vào được phân rã thành bộ ba `(initial, rhyme, tone)` và kiểm tra chặt chẽ theo ba ràng buộc âm vị – chính tả cốt lõi của tiếng Việt:

1. **Ràng buộc phân bố chính tả âm đầu trước nguyên âm hàng trước (`i, e, ê, y`)**: Âm tắc gốc lưỡi vô thanh `/k/` được ghi bằng chữ `k` (thay cho `c`), âm xát và âm mũi gốc lưỡi được ghi bằng `gh` và `ngh` (thay cho `g` và `ng`). Riêng tổ hợp `gi` khi đứng trước một nguyên âm khác được tách làm `initial = "gi"`, còn trong các tiếng như *"gì"*, *"gìn"* thì con chữ `i` đồng thời tham gia biểu thị âm đầu và đảm nhiệm nguyên âm chính của vần.
2. **Ràng buộc vần khép và sự phối hợp âm cuối mặt lưỡi**: Các nguyên âm ngắn hoặc nguyên âm đôi chuyển sắc `ă, â, iê, uô, ươ, oă, uă, uâ, uyê` bắt buộc phải có âm cuối đi kèm; các âm cuối mặt lưỡi `-ch, -nh` chỉ kết hợp với nhóm nguyên âm trước hoặc có âm đệm tương thích (`a, ê, i, y, oa, uê, uy`).
3. **Ràng buộc kết hợp thanh điệu trên vần khép tắc vô thanh**: Mọi âm tiết kết thúc bằng phụ âm tắc vô thanh không bật hơi `-p, -t, -c, -ch` chỉ có thể mang thanh `sắc` hoặc thanh `nặng` (ví dụ *"mát"*, *"mạt"*, *"hóc"*, *"học"*). Quy tắc này giúp công cụ kiểm duyệt học liệu ngăn chặn ngay từ khâu biên tập mọi âm tiết vi phạm quy luật ngữ âm tiếng Việt.

Tiếng Việt chuẩn miền Bắc có sáu thanh điệu (`ngang`, `huyền`, `sắc`, `hỏi`, `ngã`, `nặng`), khu biệt nhau bởi cả độ cao âm vực trung bình, hướng biến thiên của tần số cơ bản $F_0(t)$ theo thời gian chuẩn hóa $u \in [0, 1]$ lẫn chất giọng thanh hầu (*phonation type*). Trong trò chơi luyện thanh điệu `apps/web/app/components/speech-games/tone-crystal-canvas.tsx` (hàm `evaluateSingleToneHeight`), quỹ đạo độ cao chuẩn hóa $H_{\text{tone}}(u) \in [0, 1]$ được mô hình hóa giải tích làm đường dẫn trực quan cho trẻ quan sát khi phát âm:

| Thanh điệu | Ví dụ minh họa | Đặc trưng âm vực và hình thái ngữ âm | Hàm mô hình hóa đường dẫn chuẩn hóa $H_{\text{tone}}(u),\; u \in [0,1]$ | Chỉ dẫn trực quan dành cho trẻ và phụ huynh |
|---|---|---|---|---|
| **Thanh Ngang** | `ma` | Âm vực cao vừa, đường nét bằng phẳng, dây thanh rung đều | $H_{\text{ngang}}(u) = 0.66 + 0.02\sin(\pi u)$ | Giữ hơi đều, giọng bay ngang êm và sáng từ đầu tới cuối tiếng |
| **Thanh Huyền** | `mà` | Âm vực thấp, đi xuống thoai thoải, luồng hơi mềm | $H_{\text{huyền}}(u) = 0.62 - 0.34u$ | Hạ giọng trầm dần một cách nhẹ nhàng theo chiều đi xuống |
| **Thanh Sắc** | `má` | Âm vực cao, đi lên rõ rệt ở nửa sau của vần | $H_{\text{sắc}}(u) = 0.44 + 0.46u^{1.32}$ | Nâng giọng vút chéo lên cao và mở sáng ở cuối âm tiết |
| **Thanh Hỏi** | `mả` | Âm vực thấp, võng xuống cực tiểu rồi nâng nhẹ cuối vần | $H_{\text{hỏi}}(u) = \text{clip}\!\left(0.56 - 0.36\sin(\pi \min(1, 1.12u)) + \Delta_{\text{tail}}(u),\, 0.16,\, 0.88\right)$ | Hạ giọng võng trầm mềm mại ở giữa rồi nâng nhẹ ở đuôi |
| **Thanh Ngã** | `mã` | Âm vực cao, gãy khúc do nghẽn thanh hầu giữa vần rồi vút cao | Với $u < 0.42$: $0.54 - 0.13\sin(\frac{\pi u}{0.42})$; với $u \ge 0.42$: $0.46 + 0.46\left(\frac{u-0.42}{0.58}\right)^{0.92}$ | Có nhịp nghỉ nhẹ ở cổ họng giữa tiếng rồi bật vút lên cao |
| **Thanh Nặng** | `mạ` | Âm vực thấp, hạ nhanh, ngắn và khép thanh hầu dứt khoát | $H_{\text{nặng}}(u) = \max(0.14,\, 0.50 - 0.36\min(1, 1.45u))$ | Hạ giọng nhanh, gọn và dứt khoát xuống nốt trầm |

### 2.1.2. Các lỗi nói ngọng thường gặp ở trẻ miền Bắc và 10 nhóm đối lập âm vị

Theo nghiên cứu chuẩn phát triển âm lời nói trên `195` trẻ em từ `2;2` đến `5;11` tuổi tại miền Bắc Việt Nam của Ben Phạm và Sharynne McLeod (*Journal of Speech, Language, and Hearing Research*, 2019), độ chính xác phát âm trung bình tăng từ `46%` phụ âm (`92%` nguyên âm, `91%` thanh điệu) ở nhóm 2 tuổi lên `93%` phụ âm (`98%` nguyên âm, `96%` thanh điệu) ở nhóm 5 tuổi, trong đó các âm xát, âm mặt lưỡi cùng hai thanh điệu có cấu trúc phức tạp là thanh hỏi và thanh ngã thường hoàn thiện muộn hơn. Đặc biệt, nhóm tác giả (Phạm & McLeod, 2016, 2019; McLeod và cộng sự, 2023) thiết lập cặp thước đo kép **`PCC-S`** (đối chiếu chuẩn chính tả nhà trường) và **`PCC-D`** (chấp nhận biến thể phương ngữ địa phương) để lưu ý rằng hiện tượng lẫn `/l/` – `/n/` tại một số vùng đồng bằng sông Hồng có nguồn gốc phương ngữ cộng đồng. Bám sát cơ sở khoa học này, hệ thống hướng dẫn phụ huynh trên SpeakUp Kids tiếp cận cặp âm `l/n` và các nhóm âm Bắc Bộ dưới góc độ rèn chuẩn phát âm – phân biệt chính tả học đường trước và trong giai đoạn đầu tiểu học, không sử dụng ngôn từ chẩn đoán y khoa.

Ở lứa tuổi 4–8, hệ cơ vận động lưỡi – môi – vòm mềm của trẻ đang trong giai đoạn tinh chỉnh nên trẻ dễ đồng hóa hoặc thay thế các âm vị có vị trí cấu âm lân cận. Trong sư phạm âm ngữ học (Nguyễn Thị Ly Kha; Caroline Bowen), phương pháp **Cặp đối lập tối thiểu (*Minimal Pairs*)** đặt song song hai từ có nghĩa khác hẳn nhau nhưng chỉ khác biệt đúng một nét khu biệt âm vị (chẳng hạn *"nón lá"* đối lập *"lá non"*, *"cái bàn"* đối lập *"cái bàng"*). Khi trẻ nghe và nhìn thấy sự thay đổi vị trí đầu lưỡi hay độ khép môi làm thay đổi hoàn toàn sự vật được biểu đạt, trẻ hình thành khả năng tự nhận thức và điều chỉnh phát âm tự nhiên mà không cần dùng lời giải thích trừu tượng.

Bảng 2.1 tổng hợp phân tích cấu âm của **10 nhóm đối lập âm vị tiếng Việt** (gồm 7 nhóm âm đầu/thanh điệu và 3 nhóm âm cuối vần) được chuẩn hóa xuyên suốt trong `packages/contracts/src/vietnamese.ts` và `packages/contracts/src/phonological-hints.ts`:

| STT | Nhóm âm vị | Bản chất đối lập ngữ âm học | Vị trí cấu âm chuẩn (lưỡi, môi, vòm mềm) | Cặp từ đối lập tiêu biểu | Mẹo đồng hành trực quan tại nhà |
|---|---|---|---|---|---|
| **1** | **`l / n`** | Âm bên đầu lưỡi – lợi (`/l/`) và âm mũi đầu lưỡi – lợi (`/n/`) | **`L`**: đầu lưỡi chạm nhẹ lợi trên rồi bật xuống, hơi thoát qua hai rìa lưỡi ra miệng. **`N`**: mặt lưỡi áp kín lợi trên, vòm mềm hạ để hơi ngân qua mũi. | *nón lá – lá non*, *quả na – quả la*, *nồi cơm – lời ca* | Chạm nhẹ ngón tay lên cánh mũi: khi phát âm `N` thấy cánh mũi rung êm; khi phát âm `L` mũi không rung. |
| **2** | **`tr / ch`** | Âm tắc-xát quặt lưỡi (`/ʈʂ/`) và âm tắc-xát mặt lưỡi (`/tɕ/`) | **`TR`**: đầu lưỡi uốn cong lên vòm miệng trên, hai môi hơi chu tròn. **`CH`**: đầu lưỡi hạ sau răng cửa dưới, mặt lưỡi nâng lên, môi mở dẹt. | *con trâu – con châu*, *cây tre – che nắng*, *trăng tròn – chăn ấm* | Quan sát trước gương: môi chu tròn nhẹ khi nói *"trăng tròn"* (`TR`), môi mở tươi như mỉm cười khi nói *"chim chích"* (`CH`). |
| **3** | **`s / x`** | Âm xát quặt lưỡi (`/ʂ/`) và âm xát đầu lưỡi – răng (`/s/`) | **`S`**: đầu lưỡi nâng cong tạo khe xát trên, môi hơi tròn. **`X`**: đầu lưỡi đặt gần mặt sau răng cửa dưới, khóe miệng kéo nhẹ sang hai bên. | *chim sẻ – xe đạp*, *ngôi sao – xao xuyến*, *dòng sông – cây thông* | Đặt bàn tay trước miệng để trẻ cảm nhận luồng hơi ấm thổi qua khe răng khi kéo nhẹ âm xát đầu tiếng. |
| **4** | **`r / d / gi`** | Âm rung/tiếp cận đầu lưỡi (`/r/`) và âm xát mặt lưỡi – lợi (`/z/`) | **`R`**: đầu lưỡi nâng cao hướng lên lợi sau và rung nhẹ theo luồng hơi. **`D/GI`**: mặt lưỡi nâng gần lợi trên tạo âm xát hữu thanh êm. | *con rùa – quả dừa*, *rổ rau – dải lụa*, *rừng cây – dòng sông* | Cho trẻ nghe mẫu chậm ở mức `0,8×`, thả lỏng cằm và đọc tách từng tiếng trước khi ghép vào cụm từ. |
| **5** | **`ng / ngh`** | Âm mũi gốc lưỡi – vòm mềm (`/ŋ/`) và quy tắc chính tả theo nguyên âm | Gốc lưỡi nâng chạm vòm mềm phía trong, đầu lưỡi nằm thấp; hơi ngân qua mũi rồi mở sang nguyên âm (`ngh` đứng trước `i, e, ê`). | *con ngựa – củ nghệ*, *ngôi nhà – lắng nghe*, *con ngan – nghỉ ngơi* | Ngân êm tiếng *"ng..."* ở trong họng rồi mở rộng miệng rõ ràng theo nguyên âm đi liền sau. |
| **6** | **`c / k / q`** | Âm tắc gốc lưỡi vô thanh (`/k/`) và tổ hợp tròn môi (`/kw/`) | Gốc lưỡi chạm nhanh vòm mềm rồi bật gọn; riêng tổ hợp **`QU`** hai môi chúm tròn tạo âm đệm `/w/` trước khi mở sang nguyên âm chính. | *con cá – cái kéo – quả quýt*, *cây cầu – quê hương* | Với từ có chữ `QU` (*"quả quýt"*), nhắc trẻ chúm tròn hai môi như thổi bong bóng rồi mới bật mở miệng. |
| **7** | **`hỏi / ngã`** | Đường lượn $F_0$ võng thấp liên tục đối lập với thanh hầu hóa gãy cao | Khẩu hình vần giữ nguyên; **thanh hỏi** hạ trầm mượt rồi nâng nhẹ, **thanh ngã** có điểm nghỉ nhẹ ở cổ họng giữa vần rồi bật cao sáng. | *quyển vở – đổ vỡ*, *củ cải – cãi nhau*, *nghỉ ngơi – suy nghĩ* | Phụ huynh đưa bàn tay vẽ đường võng mềm cho dấu hỏi và đường bậc thang đi lên cho dấu ngã để trẻ bắt nhịp. |
| **8** | **`-n / -ng`** | Âm cuối mũi đầu lưỡi – lợi (`/-n/`) và âm cuối mũi gốc lưỡi (`/-ŋ/`) | **`-n`**: khép tiếng bằng cách nâng đầu lưỡi chạm lợi trên, môi mở tự nhiên. **`-ng`**: đầu lưỡi nằm thấp, gốc lưỡi nâng lên ngân mũi (tròn môi sau `o, ô, u`). | *cái bàn – cái bàng*, *cái bản – cái bảng*, *bàn chân – màu vàng* | Nhắc trẻ giữ đầu lưỡi chạm sau răng cửa trên ở cuối tiếng *"cái bàn"* (`-n`), hạ đầu lưỡi mở họng ở *"cái bảng"* (`-ng`). |
| **9** | **`-t / -c`** | Âm cuối tắc vô thanh đầu lưỡi (`/-t̚/`) và âm cuối tắc gốc lưỡi (`/-k̚/`) | **`-t`**: đầu lưỡi chạm nhanh lên lợi trên khóa luồng hơi không bật nổ. **`-c`**: gốc lưỡi nâng chạm vòm mềm khóa gọn hơi ở cuối vần. | *đôi mắt – bác sĩ*, *hạt gạo – viên ngọc*, *bài hát – mái tóc* | Khi khép âm `-t` (*"đôi mắt"*), nhìn gương thấy đầu lưỡi nhấc lên sau răng trên; với `-c` (*"mái tóc"*) đầu lưỡi nằm thấp. |
| **10** | **`-m / -p`** | Âm cuối mũi hai môi (`/-m/`) và âm cuối tắc hai môi vô thanh (`/-p̚/`) | **`-m`**: hai môi khép mềm, hơi vẫn ngân êm qua mũi (đi với cả 6 thanh). **`-p`**: hai môi khép gọn chặn dứt luồng hơi (chỉ đi với thanh sắc/nặng). | *nồi cơm – hộp quà*, *tấm thảm – lớp học*, *quả cam – cặp sách* | Cả hai đều khép kín hai môi ở cuối từ: âm `-m` chạm cánh mũi thấy rung nhẹ, âm `-p` khép môi gọn và mũi không rung. |

### 2.1.3. Chuẩn hóa Unicode `NFC` và quy chuẩn chính tả học đường thống nhất

Trong bảng mã Unicode, cùng một ký tự tiếng Việt có dấu phụ và dấu thanh (ví dụ `"ổ"`) có thể tồn tại dưới dạng dựng sẵn **NFC** (`\u1ED5`) hoặc dạng tổ hợp rời **NFD** (`o` + `\u0302` + `\u0309`). Bên cạnh đó, văn bản tiếng Việt thực tế còn xuất hiện biến thể vị trí đặt dấu thanh kiểu cũ – mới (`òa / oà`, `ủy / uỷ`, `khỏe / khoẻ`, `thúy / thuý`) hoặc ký tự ẩn độ rộng không (`\u200B`, `\u00AD`, `\uFEFF`). Để đảm bảo sự nhất quán toán học giữa bộ gõ trên trình duyệt, cơ sở dữ liệu và mô hình xử lý tiếng nói Python, toàn bộ hệ thống áp dụng chuỗi chuẩn hóa nguồn đơn:

1. Tước bỏ toàn bộ ký tự ẩn định dạng, ký tự điều hướng hai chiều và dấu gạch nối mềm thông qua hàm `stripInvisibleFormatChars` và `stripUnicodeFormatChars` (đồng thời ngăn chặn việc chèn ký tự ẩn để lách bộ lọc từ ngữ không phù hợp trên bề mặt trẻ em).
2. Chuẩn hóa chuỗi về dạng **`NFC`**, chuyển chữ thường theo định dạng tiếng Việt, đồng bộ vị trí đặt dấu thanh quy chuẩn nhưng bảo toàn sự đối lập từ vựng giữa `"gì"` và `"gi"`, cũng như giữ nguyên toàn bộ 6 thanh điệu và dấu phụ nguyên âm (`ă, â, ê, ô, ơ, ư`).
3. Cung cấp hàm ánh xạ hai chiều giữa mã âm vị kỹ thuật và chữ viết học đường thân thiện (`formatVietnameseG2pUnitDisplay` trong TypeScript và `format_vietnamese_g2p_unit_display` trong Python), chuyển các ký hiệu nội bộ như `"∅"`, `"d_"`, `"f"`, `"aj"`, `"ăw"` thành nhãn dễ hiểu như `"âm mở"`, `"đ"`, `"ph"`, `"ai"`, `"au"` trước khi hiển thị cho phụ huynh.

---

## 2.2. Công Nghệ Xử Lý Tín Hiệu, Nhận Dạng và Phát Hiện Lỗi Phát Âm Tiếng Việt

### 2.2.1. Thu nhận âm thanh PCM 16 kHz, ước lượng cao độ `MPM/NSDF` và tiền xử lý tín hiệu

Khi thu âm qua trình duyệt bằng giao diện `MediaRecorder` mặc định, luồng âm thanh thường bị nén bằng bộ mã hóa thoại `WebM/Opus` ở tốc độ bit `28–48 kbps`. Qua phép đo tách biến trên 630 lượt thu ([v40-pcm16k-vs-opus32k-ablation.json](../overnight/20261208/v40-pcm16k-vs-opus32k-ablation.json)), bộ nén này làm suy hao trung bình `-6,780 dB` năng lượng ở dải tần cao `4,0–7,6 kHz`, làm mờ đặc trưng ma sát của phụ âm xát (`s/x`, `tr/ch`) và xung đóng của phụ âm cuối (`-p/-t/-c`). Để khắc phục, bộ thu `VoiceTurnRecorder` (`apps/web/app/components/speech-games/voice-turn-recorder.ts`) xây dựng đường ống xử lý tín hiệu hai tầng:

- **Vòng đệm tròn tiền ghi `350 ms` và bộ lọc chống răng cưa `17-tap Hann-Windowed Sinc FIR`**: Tín hiệu từ luồng WebAudio được ghi liên tục vào vòng đệm tròn `PcmPreRollRingBuffer` dung lượng $\lceil 0.35 \cdot f_s \rceil$ mẫu ngay trong pha chờ giọng (sau khoảng khóa chống vọng loa `180 ms`). Khi năng lượng hiệu dụng $\text{RMS}$ vượt ngưỡng nền nhiễu `+12 dB` trong `150 ms`, toàn bộ `350 ms` âm thanh trước thời điểm kích hoạt được ghép nguyên vẹn vào đầu bản thu để không cắt mất phụ âm đầu vô thanh, sau đó hạ mẫu qua bộ lọc thông thấp `17-tap Sinc FIR` ($f_c = 7.600\,\text{Hz}$) xuất trực tiếp tệp `16 kHz 16-bit Mono PCM WAV` không nén (phục hồi `+5,671 dB` dải tần cao).

$$\text{RMS} = \sqrt{\frac{1}{N} \sum_{i=0}^{N-1} \left(x[i] - \mu\right)^2}, \qquad L_{\text{dB}} = 20 \log_{10}\!\left(\max(\text{RMS}, 10^{-5})\right)$$

- **Ước lượng cao độ thời gian thực bằng McLeod Pitch Method (`MPM / NSDF 85–520 Hz`)**: Giọng trẻ em 4–8 tuổi có tần số cơ bản $F_0$ cao (thường đạt `280–500 Hz` ở thanh sắc và thanh ngã) kèm họa âm bậc hai mạnh dễ gây nhảy quãng tám. Hệ thống áp dụng bước giảm mẫu chống răng cưa nhị thức đồng pha `[0,25; 0,5; 0,25]` tỷ lệ `2:1` khi tần số lấy mẫu $\ge 40\,\text{kHz}$ trên vùng đệm tiền cấp phát (giảm bốn lần số phép nhân-cộng trên luồng chính với sai lệch `< 0,15 Hz`), rồi tính hàm sai phân bình phương chuẩn hóa $\text{NSDF}$ $n'(\tau)$ trên miền độ trễ $\tau \in [\lfloor f_s / 520 \rfloor, \lceil f_s / 85 \rceil]$:

$$r'(\tau) = \sum_{i=0}^{W - 1 - \tau} \tilde{x}[i]\,\tilde{x}[i + \tau], \qquad m'(\tau) = \sum_{i=0}^{W - 1 - \tau} \left(\tilde{x}[i]^2 + \tilde{x}[i + \tau]^2\right), \qquad n'(\tau) = \frac{2\,r'(\tau)}{m'(\tau)} \in [-1, 1]$$

  Thuật toán chọn đỉnh cực đại cục bộ đầu tiên $\tau^*$ vượt ngưỡng $0.82 \cdot n_{\max}$ (khi độ rõ tuần hoàn $n_{\max} \ge 0.48$) kết hợp nội suy parabol, sau đó chuẩn hóa về đơn vị **Bán âm (*Semitones*)** xoay quanh trung vị người nói $F_{0,\text{median}}$ để cả phụ huynh làm mẫu lẫn trẻ nhỏ đều điều khiển mượt đường ray thanh điệu:

$$\Delta_{\text{st}}(t) = 12 \log_2\!\left(\frac{F_0(t)}{F_{0,\text{median}}}\right), \qquad H_{\text{user}}(t) = \text{clip}\!\left(0.54 + \frac{\Delta_{\text{st}}(t)}{16.0},\; 0.08,\; 0.94\right)$$

- **Giải mã đa định dạng iOS Safari / WebKit và chuỗi tiền xử lý micro có điều kiện (`apps/web/app/_ui/ios-safe-audio.ts`, `services/speech/audio.py`)**: Để tương thích đồng nhất với trình duyệt Safari trên iPhone và môi trường nhúng WKWebView, tầng thu âm phía trình duyệt mở khóa `AudioContext` ở tần số phần cứng tự nhiên (`44,1/48 kHz`) ngay đồng bộ trong sự kiện chạm của người dùng trước mọi lời gọi mạng, tự động phục hồi khỏi trạng thái `'interrupted'` đặc thù của iOS và vận hành kiến trúc thu 3 tầng ưu tiên xuất trực tiếp `16 kHz PCM16 WAV` (kể cả khi trình duyệt không cung cấp `MediaRecorder`), kết hợp giải mã `decodeAudioData` hoặc gửi gói `fMP4 AAC` (`audio/mp4`), `ADTS` (`audio/aac`), `CoreAudio` (`.caf`). Tại máy chủ Python, các tệp `RIFF/WAVE` không nén (`16/24-bit PCM`, `32-bit IEEE float` và `WAVE_FORMAT_EXTENSIBLE` `0xFFFE` ở `16/32/44,1/48 kHz`) được phân tích trực tiếp khung nhị phân và lọc thông thấp Blackman 31 hệ số trong bộ nhớ RAM (`0,341 ms` trung vị đối với PCM `16 kHz`), trong khi các gói nén `fMP4/AAC/CAF/WebM` được nhận diện chữ ký byte và tái lấy mẫu lười qua `PyAV` về `16 kHz` đơn kênh. Ngay sau bước giải mã, chuỗi `condition_browser_mic_16k` thực hiện lọc thông cao bậc hai `70 Hz`, khử xung nhấp nút ngắn `< 8 ms`, lọc lược triệt hài nguồn điện `50/60 Hz`, cổng phổ Wiener bảo thủ cho nền nhiễu quạt và khử đuôi vang phòng học bằng liftering cepstrum chỉ khi thời gian vang ước lượng `RT60_est >= 240 ms`, giữ sai lệch bằng `0` trên các mẫu ghi âm sạch.

### 2.2.2. Nhận dạng tiếng nói tiếng Việt với kiến trúc `PhoWhisper` (`CTranslate2 int8`)

Mô hình **PhoWhisper** (Lê Thế Tài và cộng sự, VinAI Research, 2024) kế thừa kiến trúc Transformer Encoder–Decoder của Whisper nhưng được huấn luyện chuyên sâu trên 844 giờ tiếng Việt đa vùng miền. Trong hệ thống SpeakUp Kids, họ mô hình này đảm nhiệm vai trò nhánh chép lời tự do dự phòng (`SPEECH_FALLBACK_WHISPER=1`) và phục vụ đối sánh khoa học với bộ chấm âm vị:

```mermaid
flowchart LR
    A["Luồng âm thanh Micro (16 kHz PCM WAV / WebM)"] --> B["Giải mã nhanh RIFF (0,34 ms) + Chuẩn hóa thanh đạo (245-540 Hz -> 232 Hz)"]
    B --> C["Cổng Silero VAD 1 lượt (ONNX) · Đệm trước 360 ms / sau 260 ms"]
    C --> D["Đặc trưng Log-Mel 80 kênh · Cửa sổ 400 hoặc 3.000 khung"]
    D --> E["Bộ mã hóa âm thanh Conv1D + Khối tự chú ý đa đầu"]
    E --> F["Bộ giải mã văn bản CTranslate2 int8 · promptUsed = false"]
    F --> G["Chuẩn hóa NFC và gióng hàng âm tiết Needleman-Wunsch"]
```

Để khắc phục hiện tượng bộ giải mã gốc bị lặp chuỗi ở cuối các từ đơn ngắn 1–2 âm tiết sau khi cắt khoảng lặng và hiện tượng suy giảm độ chính xác trên âm thanh nén trình duyệt, quy trình tinh chỉnh trong `scripts/speech_training/train_vietnamese_whisper.py` áp dụng ba kỹ thuật:

1. **Bảo toàn nhãn thời gian kết thúc (`TimestampPreservingWhisperCollator`)**: Giữ nguyên cặp token biên thời gian `<|0.00|> ... <|t_end|><|endoftext|>` với trần 448 token trong hàm mất mát Cross-Entropy, giúp bộ giải mã dừng đúng điểm kết thúc âm tiết của từ ngắn.
2. **Tăng cường âm học mô phỏng codec `libopus` và nội suy không gian trọng số `WiSE-FT`**: Huấn luyện trên ngữ liệu giọng người lớn bản quyền mở (`childDataUsed = false`, không rò rỉ văn bản trên 745 câu kiểm thử) qua bộ mã hóa `libopus 28/40 kbps` kèm nhiễu phòng `SNR 22–35 dB`, sau đó nội suy tuyến tính trọng số tinh chỉnh $W_{\text{ft}}$ với trọng số gốc $W_0$ theo $W(\alpha) = (1-\alpha)W_0 + \alpha W_{\text{ft}}$ (Wortsman và cộng sự, ICML 2022) tạo ra các cấu hình tiêu biểu **`phowhisper-base-vi-5stage-v4`** ($\alpha^* = 0.35$) và **`phowhisper-small-vi-5stage-v3`** ($\alpha^* = 0.50$).
3. **Lượng tử hóa đối xứng theo kênh `CTranslate2 int8` và khóa mồi văn bản (`promptUsed = false`)**: Toàn bộ 14 cấu hình mô hình trong `services/speech/engine.py` được lượng tử hóa sang số nguyên 8-bit (`76,4 MB` với bản `base`) và ghim cứng mã băm `SHA-256`; tham số `initial_prompt` luôn đặt `None` để mô hình không bao giờ đoán chữ dựa trên đáp án cho trước.

$$s_k = \frac{\max_j |W_{k,j}|}{127}, \qquad W^{(q)}_{k,j} = \text{clip}\!\left(\left\lfloor \frac{W_{k,j}}{s_k} \right\rceil, -127, 127\right)$$

### 2.2.3. Phát hiện lỗi phát âm cấp âm vị với `wav2vec2-vi-north-pron-v2` (`int8` ONNX)

Các mô hình chép lời tự hồi quy dùng từ vựng subword BPE luôn mang thiên kiến ngôn ngữ học ở tầng giải mã (có xu hướng kéo âm tiết nói ngọng như *"lón"* hoặc âm tiết rơi phụ âm cuối về từ phổ biến có nghĩa) và không tách trực tiếp điểm số cho ba thành tố của âm tiết tiếng Việt. Để giải quyết căn bản hạn chế này, đề tài thiết kế và huấn luyện mô hình đánh giá phát âm cấp âm vị **`wav2vec2-vi-north-pron-v2`** (`services/speech/pron/`, `models/registry.json`):

```mermaid
flowchart LR
    W["Tín hiệu PCM 16 kHz + Tiền xử lý & Chuẩn hóa thanh đạo"] --> B["Mạng đặc trưng Wav2Vec2 (int8 ONNX · 12 tầng Transformer)"]
    W --> F0["Quỹ đạo Viterbi F0 5 chiều (mean, slope, curvature, min_pos, glottal_drop)"]
    B --> CTC["Đầu CTC 48 âm vị Bắc Bộ · log P(p_t | x)"]
    B --> H["Biểu diễn ẩn ngữ cảnh 256 chiều"]
    CTC --> VA["Căn chỉnh cưỡng bức Viterbi ổn định nhóm rộng"]
    VA --> GOP["Điểm GOP + Tỷ số hợp lý đối thủ LLR + Đặc trưng phổ vật lý"]
    VA --> POOL["Gộp hai nửa âm tiết hữu thanh (512 chiều)"]
    POOL --> TH["Đầu phân loại NorthernToneHead (6 thanh điệu miền Bắc)"]
    F0 --> TH
    GOP --> OUT["Phán quyết 3 thành phần: Âm đầu · Vần/Âm cuối · Thanh điệu (CORRECT / CONFUSED / UNCLEAR)"]
    TH --> OUT
```

Kiến trúc mô hình gồm ba thành phần kỹ thuật gắn kết chặt chẽ:

1. **Bộ từ điển G2P 48 âm vị tiếng Việt miền Bắc (`g2p_north.py`)**: Ánh xạ tất định mỗi âm tiết tiếng Việt chuẩn `NFC` sang chuỗi đơn vị trong bảng 48 nhãn CTC (ký hiệu `0` là `<blank>`, 22 âm đầu `1..22`, 1 âm đệm tròn môi `/w/` `23`, 14 hạt nhân nguyên âm đơn và nguyên âm đôi/ba `24..37`, 10 âm cuối không bật hơi `38..47`), đồng thời sinh theo quy tắc ngữ âm tập đối thủ cạnh tranh $\mathcal{C}(u)$ cho từng vị trí (bao gồm thay thế phụ âm đầu, thay thế hoặc rơi mất hoàn toàn phụ âm cuối `-p/-t/-c/-m/-n/-ng` và nhầm lẫn giữa 6 thanh điệu).
2. **Mạng biểu diễn âm học hai nhánh (`wav2vec2_phoneme_tone.int8.onnx` và `tone_classifier.onnx`)**: Khởi tạo từ `nguyenvulebinh/wav2vec2-base-vietnamese-250h` (bước khung `20 ms`), nhánh thứ nhất dự đoán xác suất hậu nghiệm 48 nhãn âm vị CTC $\log P(p_t \mid \mathbf{x})$; nhánh thứ hai (`NorthernToneHead`) gộp vector biểu diễn của nửa đầu và nửa sau phần vần hữu thanh (`[mean_all, second_half - first_half]` kích thước 512 chiều để bắt hiện tượng nghẽn thanh hầu giữa vần của thanh ngã và cuối vần của thanh nặng) ghép với 5 đặc trưng hình học của quỹ đạo `1D-Viterbi F0` chuẩn hóa theo người nói (`mean`, `slope`, `curvature`, `min_pos`, `glottal_drop`).
3. **Căn chỉnh cưỡng bức ổn định nhóm rộng, điểm GOP và tỷ số hợp lý đối thủ LLR**: Để ngăn thuật toán Viterbi ép co một âm vị phát âm sai vào một khung nhiễu `20 ms`, bước căn chỉnh lấy cực đại có điều hòa trên từng nhóm cấu âm rộng (Âm đầu, Âm đệm, Âm chính, Âm cuối) để định vị chính xác đoạn khung $[t_a, t_b)$. Trên đoạn khung này, mô hình tính điểm Goodness of Pronunciation (GOP) và biên độ tỷ số hợp lý logarit giữa đơn vị mục tiêu $u$ với đối thủ cạnh tranh mạnh nhất $c \in \mathcal{C}(u)$ bằng quy hoạch động tiến CTC theo lô `ctc_forward_log_likelihood_batch`, kết hợp số hạng hiệu chỉnh phổ vật lý $\Delta_{\text{DSP}}(u)$ (tỷ số năng lượng dải cao `4,3–7,8 kHz / 1,7–3,9 kHz` cho `s/x`, độ nghiêng phổ bật hơi cho `tr/ch`, đặc trưng chuyển tiếp formant `LPC-8 F3-F2` cho các cặp âm cuối `-n/-ng` và `-t/-c`):

$$\text{GOP}(u) = \frac{1}{t_b - t_a} \sum_{t = t_a}^{t_b - 1} \log \frac{P(u \mid \mathbf{x}_t)}{\max_{v \in \mathcal{B}(u)} P(v \mid \mathbf{x}_t)}, \qquad \text{Margin}(u) = \mathcal{L}_{\text{CTC}}(u \mid \mathbf{x}_{t_a:t_b}) - \max_{c \in \mathcal{C}(u)} \mathcal{L}_{\text{CTC}}(c \mid \mathbf{x}_{t_a:t_b}) + \Delta_{\text{DSP}}(u)$$

  Bộ ngưỡng phân tách ba vùng kết quả `CORRECT` (tô màu xanh khích lệ), `CONFUSED` (tô màu cam ấm kèm âm thực tế nghe được và gợi ý khẩu hình) và `UNCLEAR` (vùng trung gian an toàn chuyển sang khay nghe lại của phụ huynh) được hiệu chuẩn duy nhất trên tập kiểm định bất giao `val_eval` và khóa cố định mã băm trong `calibration.json` (`30e483c2...`). Toàn bộ đồ thị mạng được lượng tử hóa động `MatMul/Gemm` sang `QUInt8` (`121,35 MiB`) chạy thuần trên `onnxruntime` CPU phi khóa mà không cần cài đặt `torch` lúc vận hành.

### 2.2.4. Thuật toán quy hoạch động Needleman–Wunsch gióng hàng âm tiết câu dài

Ở Bậc 4 (cụm từ và câu khung 3–8 âm tiết) và Bậc 5 (hội thoại và truyện kể 4–10 âm tiết), trẻ nhỏ thường thêm tiếng đệm tự nhiên ở đầu câu (như *"dạ..."*) hoặc đọc thiếu một tiếng trong chuỗi dài. Để đánh giá công bằng từng âm tiết trên dải thẻ chữ mà không phạt oan cả câu, hàm `analyzeVietnameseUtteranceAlignment` (`packages/contracts/src/vietnamese.ts`) xây dựng bảng quy hoạch động $DP$ kích thước $(n+1) \times (m+1)$ giữa câu mục tiêu $T = (t_1, \dots, t_n)$ và chuỗi nhận dạng $O = (o_1, \dots, o_m)$ với hàm chi phí thay thế âm vị học 5 mức:

$$c_{\text{sub}}(t_i, o_j) = \begin{cases}
0.00 & \text{nếu } t_i = o_j \quad (\texttt{EXACT}), \\[4pt]
0.25 & \text{nếu } \text{init}(t_i) = \text{init}(o_j) \land \text{rhyme}(t_i) = \text{rhyme}(o_j) \land \text{tone}(t_i) \neq \text{tone}(o_j) \quad (\texttt{TONE\_SHIFT}), \\[4pt]
0.35 & \text{nếu } \text{rhyme}(t_i) = \text{rhyme}(o_j) \land \{ \text{init}(t_i), \text{init}(o_j) \} \subseteq G_{\text{conf}} \quad (\texttt{INITIAL\_SHIFT} \text{ cùng nhóm}), \\[4pt]
0.50 & \text{nếu } \text{rhyme}(t_i) = \text{rhyme}(o_j) \land \text{init}(t_i) \neq \text{init}(o_j) \text{ ngoài } G_{\text{conf}} \quad (\texttt{INITIAL\_SHIFT}), \\[4pt]
0.55 & \text{nếu khớp chuỗi bỏ dấu hoặc trùng âm đầu hợp lệ} \quad (\texttt{RHYME\_NEAR}), \\[4pt]
1.00 & \text{trong các trường hợp còn lại} \quad (\texttt{MISSED}).
\end{cases}$$

Hệ thống áp phạt bất đối xứng: bỏ sót một âm tiết mục tiêu chịu chi phí `1,0`, trong khi nói dư một từ đệm chỉ chịu chi phí nhẹ `0,6`, đồng thời khóa chặt mọi âm tiết mang cặp âm trọng tâm của bài học để không bao giờ trao sao nhầm khi trẻ vẫn phát âm lẫn cặp âm đang rèn luyện:

$$DP[i][0] = 1.0 \cdot i, \qquad DP[0][j] = 0.6 \cdot j, \qquad DP[i][j] = \min\Big(DP[i-1][j-1] + c_{\text{sub}}(t_i, o_j),\; DP[i-1][j] + 1.0,\; DP[i][j-1] + 0.6\Big)$$

---

## 2.3. Các Ứng Dụng và Công Trình Nghiên Cứu Liên Quan

### 2.3.1. Các công trình nghiên cứu về phát hiện lỗi phát âm tiếng Việt và thích nghi giọng trẻ ít tài nguyên

Trên bình diện học thuật quốc tế và trong nước (tổng hợp chi tiết `13` nguồn kiểm chứng tại [related-work.md](../research/related-work.md)), nền tảng lý thuyết của đề tài kế thừa và phát triển từ bốn nhóm công trình nghiên cứu cốt lõi:

1. **Biểu diễn tự giám sát và phát hiện lỗi phát âm cho ngôn ngữ có thanh điệu tiếng Việt**: Mô hình tự giám sát **wav2vec 2.0** (Baevski, Zhou, Mohamed & Auli, *NeurIPS 2020*) chứng minh khả năng học biểu diễn âm học trực tiếp từ dạng sóng `16 kHz` ở bước khung `20 ms`, cho phép căn chỉnh âm vị CTC hiệu quả khi dữ liệu gán nhãn hạn chế. Đối với tiếng Việt, cuộc thi **VLSP 2023 Challenge on Vietnamese Mispronunciation Detection (VMD)** (do Trường Công nghệ Thông tin và Truyền thông – Đại học Bách khoa Hà Nội phối hợp cùng Hội Tâm lý – Giáo dục học Việt Nam tổ chức, xây dựng tập dữ liệu trẻ em 5–7 tuổi gán nhãn bởi 20 chuyên gia kết hợp tập âm tiết đơn người lớn 6 thanh điệu) và công trình của **Huu, Pham, Nguyen & Dao** (*Proc. Interspeech 2023*, *"Mispronunciation Detection and Diagnosis Model for Tonal Language, Applied to Vietnamese"*) đã khẳng định yêu cầu bắt buộc phải mô hình hóa đồng thời âm vị thành phần và 6 thanh điệu thay vì dùng bộ nhận dạng từ vựng thông thường như **PhoWhisper** (Lê Thế Tài và cộng sự, 2024) vốn dễ tự sửa lỗi nói ngọng theo ngữ cảnh từ. Đáng chú ý, mô hình đứng đầu cuộc thi VLSP 2023 VMD là **LingWav2Vec2** của **Nguyen & Tran** (*Proc. Interspeech 2024*, kết hợp bộ mã hóa âm học `wav2vec 2.0` với bộ mã hóa ngôn ngữ học âm vị chuẩn qua cơ chế chú ý chéo đa đầu) đạt `F1 = 50,28%` trên tập kiểm thử công khai và `59,68%` trên tập kiểm thử riêng tư. Kết quả này vừa chứng minh hiệu quả của hướng kết hợp đặc trưng âm học `wav2vec 2.0` với tri thức âm vị chuẩn, vừa cho thấy biên sai số tự nhiên trên giọng trẻ 5–7 tuổi còn lớn — qua đó lý giải vì sao `wav2vec2-vi-north-pron-v2` của đồ án kết hợp đối sánh đối thủ cặp tối thiểu (`GOP + Competitor LLR`, lượng tử hóa `int8` ONNX dưới `50 ms`) với vùng trung gian an toàn `UNCLEAR` để phụ huynh nghe lại thay vì phán xét cứng nhắc.
2. **Chuẩn phát triển âm lời nói trẻ miền Bắc và ranh giới phương ngữ `PCC-S` / `PCC-D`**: Chuỗi nghiên cứu của **Ben Phạm & Sharynne McLeod** (*International Journal of Speech-Language Pathology*, 2016; *Journal of Speech, Language, and Hearing Research*, 2019 trên `195` trẻ miền Bắc `2;2–5;11` tuổi) và **McLeod và cộng sự** (*JSLHR*, 2023) đã hệ thống hóa lộ trình lĩnh hội phụ âm, nguyên âm, thanh điệu của trẻ em miền Bắc Việt Nam, đồng thời đặt ra cặp chỉ số kép **`PCC-S`** (theo chuẩn học đường) và **`PCC-D`** (theo phương ngữ cộng đồng). Đây là căn cứ trực tiếp để đề tài phân định rõ mục tiêu rèn chuẩn phát âm – chính tả học đường cho hiện tượng đồng nhất `l/n` vùng đồng bằng Bắc Bộ mà không gán nhãn rối loạn bệnh lý.
3. **Thích nghi và mô phỏng miền âm học giọng trẻ ít tài nguyên**: Các nghiên cứu đánh giá mô hình nền tảng trên giọng trẻ em của **Getman và cộng sự** (*Proc. Interspeech 2022*) và **Fan, Shankar & Alwan** (*Proc. Interspeech 2024*) chỉ ra rằng đường thanh đạo ngắn và dây thanh nhỏ của trẻ làm tăng đồng thời tần số cơ bản $F_0$ lẫn các tần số formant $F_1..F_3$. Trong bối cảnh thiếu dữ liệu trẻ em gán nhãn, các kỹ thuật chuẩn hóa co giãn trục tần số thanh đạo **VTLN** (**Lee & Rose**, *IEEE Trans. Speech Audio Process.*, 1998), chuẩn hóa và biến đổi tăng cường cao độ $F_0$ (**Yeung, Fan & Alwan**, *Proc. IEEE ICASSP 2021*), dịch cực dự báo tuyến tính biến đổi phổ formant **LPC Augment** (**Johnson, Fan, Morris & Alwan**, *Proc. IEEE ICASSP 2022*) cùng che mặt nạ phổ – thời gian **SpecAugment** (**Park và cộng sự**, *Proc. Interspeech 2019*) cung cấp cơ sở vật lý vững chắc cho tầng chuẩn hóa thanh đạo trong `scorer.py` cũng như bộ thực nghiệm kiểm tra độ bền mô phỏng cao độ và formant tại Chương 5.
4. **Cấu trúc sư phạm bậc thang và ôn tập ngắt quãng**: Khung tháp can thiệp cấu âm – âm vị học kinh điển của **Charles Van Riper** và **Caroline Bowen** là cơ sở để đồ án tổ chức Giáo trình Ngữ âm 5 Bậc (`STAGE_1_ARTICULATION` đến `STAGE_5_DIALOGUE_STORY`) gắn với thuật toán ôn tập ngắt quãng 5 hộp của **Sebastian Leitner** (`1/2/4/7/14` ngày).

### 2.3.2. Đối sánh trực diện với các ứng dụng và công cụ hiện có

Bảng 2.2 đặt nền tảng **SpeakUp Kids** đối sánh trực diện với ba ứng dụng học tập trẻ em quốc tế tiêu biểu (**Speech Blubs**, **Duolingo ABC**, **Khan Academy Kids**) cùng hệ thống công cụ đánh giá âm ngữ tiếng Việt chuyên ngành (**VietSLP & VSA** do TS. Giang T. Pham — Đại học Bang San Diego và TS. Ben Phạm — Trường Đại học Sư phạm Hà Nội chủ trì):

| Tiêu chí so sánh | **Speech Blubs** | **Duolingo ABC** | **Khan Academy Kids** | **Bộ công cụ lâm sàng VietSLP & VSA** | **Nền tảng SpeakUp Kids (Đồ án này)** |
|---|---|---|---|---|---|
| **Ngôn ngữ và đối tượng trọng tâm** | Tiếng Anh và ngôn ngữ châu Âu cho trẻ nhỏ; chưa hỗ trợ tiếng Việt | Tiếng Anh tiền tiểu học (mầm non – lớp 2); không có tiếng Việt | Tiếng Anh mầm non (một phần tiếng Tây Ban Nha); chưa có tiếng Việt | Tiếng Việt cho trẻ em trong nước và hải ngoại phục vụ đánh giá chuyên môn | **Tiếng Việt chuyên sâu cho trẻ 4–8 tuổi (tách nhóm `4–6` và `7–8`, ưu tiên miền Bắc & vùng đa ngữ)** |
| **Đánh giá âm vị và 6 thanh điệu tiếng Việt** | Kích hoạt giọng nói & gương video; không phân tích âm vị – thanh điệu Việt | Chạm, tô chữ và ghép vần tiếng Anh; không chấm thanh điệu Việt | Tương tác chạm/nghe; không có bộ chấm phát âm giọng nói | Chuyên viên nghe trực tiếp, phiên âm IPA và chấm thủ công `PCC-S` / `PCC-D` | **Mô hình `wav2vec2-vi-north-pron-v2` (`int8` ONNX, `< 50 ms`) phản hồi riêng Âm đầu · Vần/Âm cuối · 6 Thanh điệu** |
| **Đặc thù lỗi ngọng miền Bắc & khung phương ngữ** | Không hỗ trợ | Không hỗ trợ | Không hỗ trợ | Bộ từ chuẩn hóa (VSA 77 từ) phân biệt biến thể phương ngữ với rối loạn âm lời nói | **10 nhóm đối lập âm vị Bắc Bộ, cặp tối thiểu nghiêm ngặt, hướng dẫn rèn chuẩn chính tả tôn trọng phương ngữ (`PCC-S`/`PCC-D`)** |
| **Lộ trình sư phạm và tương tác giọng nói** | Thẻ từ đơn và video bắt chước khẩu hình | Bài đọc chữ cái – ghép vần tiếng Anh ngắn | Bài học đa môn qua chạm màn hình | Phiếu tranh gọi tên, lặp lại câu/giả từ và bảng hỏi phụ huynh trong buổi khám | **Giáo trình 5 Bậc (`2.606` bài) + lộ trình `/hoc` 5 hộp Leitner + gương khẩu hình RAM + 5 trò chơi giọng nói 60 FPS** |
| **Cách phản hồi trẻ và vai trò người lớn** | Huy hiệu khích lệ cho trẻ | Huy hiệu tự động trên màn hình | Khích lệ qua nhân vật hoạt hình | Công cụ dành cho nhà chuyên môn và nhà nghiên cứu, không phải phần mềm tự luyện mỗi tối | **Định vị phi lâm sàng, `0` ký hiệu `%`, vùng `UNCLEAR` chuyển phụ huynh nghe chậm `0,8×`, phiếu tuần A4 & hiệu đính chuyên viên** |
| **Bảo vệ dữ liệu giọng nói trẻ em** | Hạ tầng đám mây thương mại thuê bao | Hạ tầng đám mây tài khoản hãng | Hạ tầng đám mây phi lợi nhuận | Hồ sơ nghiên cứu ngoại tuyến theo đăng ký phi thương mại | **Xử lý nội bộ (`127.0.0.1`), đồng thuận 2 tầng trẻ 7–8 tuổi, khóa `dataEpoch`, lưu tối đa 30 ngày theo Luật `91/2025/QH15`** |

Từ bảng đối sánh trên có thể thấy khoảng trống rõ rệt: các ứng dụng trẻ em quốc tế chưa hỗ trợ ngữ âm – thanh điệu tiếng Việt, trong khi bộ công cụ học thuật `VietSLP & VSA` phục vụ chuyên viên lượng giá lâm sàng thủ công chứ chưa phải phần mềm tự luyện tương tác hằng ngày tại nhà. **SpeakUp Kids** lấp đầy khoảng trống thực hành phi lâm sàng đó bằng cách kết hợp bộ chấm âm vị – 6 thanh Bắc Bộ chạy nội bộ độ trễ thấp, giáo trình 5 bậc gắn với ôn tập ngắt quãng Leitner, lời dẫn đồng hành tôn trọng phương ngữ gia đình và hàng rào tuân thủ pháp luật bảo vệ dữ liệu cá nhân trẻ em Việt Nam.

---

## 2.4. Công Nghệ Xây Dựng Hệ Thống

Để đảm bảo tính thống nhất kiểu dữ liệu, hiệu năng xử lý thời gian thực trên phần cứng phổ thông và khả năng vận hành độc lập không phụ thuộc dịch vụ đám mây bên ngoài, đề tài lựa chọn tập công nghệ sau (Bảng 2.3):

| Tầng kiến trúc | Công nghệ và phiên bản | Vai trò kỹ thuật trong hệ thống | Lý do lựa chọn cho bài toán đồ án |
|---|---|---|---|
| **Hợp đồng dữ liệu dùng chung** | TypeScript `5.9.3`, Zod `3.25`, OpenAPI `3.0.3` | Định nghĩa tập trung lược đồ dữ liệu, quy tắc ngữ âm NFC và xuất bản `openapi.json` (`98` thao tác) | Đảm bảo an toàn kiểu dữ liệu xuyên suốt giữa dịch vụ máy chủ, ứng dụng Web và ứng dụng di động từ một nguồn duy nhất |
| **Ứng dụng Web** | Next.js `16.5.1`, React `19.2.3`, WebAudio API, HTML5 Canvas 2D | Xây dựng 13 tuyến trang giao diện người dùng, thu âm `16 kHz PCM FIR`, gương khẩu hình RAM và 5 trò chơi 60 khung hình/giây | Hỗ trợ tách gói tải động an toàn, kết xuất mượt trên cả máy tính và trình duyệt di động, kiểm soát chặt tiêu đề bảo mật `CSP` và `Permissions-Policy` |
| **Ứng dụng Di động** | Expo SDK `57.0.28`, React Native `0.86.3`, TypeScript `6.0.3` | Cung cấp trải nghiệm luyện nói, lộ trình hằng ngày và góc đồng hành phụ huynh trên iOS và Android | Tái sử dụng trực tiếp gói hợp đồng `@speakup/contracts`, cấu hình tắt sao lưu đám mây qua `withLocalPrivacy.cjs` và dọn tệp thu tạm tức thời |
| **Dịch vụ Máy chủ & Hàng đợi** | Node.js `>= 22`, NestJS `11.2.12`, Prisma `6.19.3`, BullMQ `5.81.5` | Xử lý xác thực OTP/TOTP, phân quyền RBAC, khóa tương tranh, điều phối hàng đợi âm thanh và xuất báo cáo tiến bộ | Kiến trúc mô-đun rõ ràng, hỗ trợ giao dịch SQL tường minh `SELECT ... FOR UPDATE` và cơ chế hàng đợi bền vững có kiểm soát áp lực |
| **Lưu trữ Dữ liệu** | PostgreSQL `17`, Redis `7`, S3Proxy nội bộ | Lưu 27 bảng quan hệ, hàng đợi tác vụ xử lý giọng nói và kho đối tượng âm thanh riêng tư có hạn 30 ngày | PostgreSQL hỗ trợ khóa dòng bi quan, chỉ mục tổ hợp và tính múi giờ `AT TIME ZONE` chuẩn xác; S3Proxy cô lập tệp nhị phân khỏi CSDL |
| **Dịch vụ Xử lý Tiếng nói** | Python `3.12`, FastAPI, `onnxruntime` CPU `int8`, `faster-whisper` (`CTranslate2 int8`), `Silero VAD` | Vận hành bộ chấm âm vị `wav2vec2-vi-north-pron-v2`, nhánh chép lời `PhoWhisper` và kiểm định chất lượng tín hiệu tại `:8001` | Chạy hoàn toàn trên CPU với độ trễ trung vị `29,87–46,43 ms` mà không cần thư viện `torch` nặng nề hay card đồ họa rời lúc triển khai |
| **Kiểm thử & Triển khai** | Playwright Core `1.64`, Node Test Runner, Python `unittest`, Docker Compose, Caddy TLS | Thực thi 10 cổng kiểm định tự động, kiểm thử E2E đa khung nhìn và triển khai máy chủ HTTPS cô lập tài nguyên | Tự động hóa hoàn toàn việc kiểm chứng chất lượng, khả năng truy cập WCAG AA và cấp phát chứng chỉ TLS an toàn |

```mermaid
flowchart LR
    TS["TypeScript + Zod (@speakup/contracts)"] --> API["NestJS 11 + Prisma 6 (apps/api :4000)"]
    TS --> WEB["Next.js 16 + React 19 + WebAudio/Canvas (apps/web :3100)"]
    TS --> MOB["Expo 57 + React Native 0.86 (apps/mobile)"]
    API --> PG["PostgreSQL 17 + Redis 7 + S3Proxy"]
    API --> PY["FastAPI + ONNX Runtime int8 + CTranslate2 (services/speech :8001)"]
```

---

## 2.5. Tiểu Kết Chương 2

Chương 2 đã hệ thống hóa đầy đủ cơ sở lý thuyết liên ngành của đồ án: đặc trưng cấu trúc âm tiết tiếng Việt, mô hình quỹ đạo $F_0$ của 6 thanh điệu và bản chất cấu âm của 10 nhóm lỗi phát âm thường gặp ở trẻ miền Bắc; đường ống thu nhận âm thanh `16 kHz PCM FIR` và ước lượng cao độ `MPM/NSDF`; kiến trúc bộ chấm phát âm cấp âm vị `wav2vec2-vi-north-pron-v2` lượng tử hóa `int8` ONNX kết hợp nhánh chép lời dự phòng `PhoWhisper` và thuật toán gióng hàng âm tiết Needleman–Wunsch; đồng thời đối sánh các công trình liên quan và xác lập bộ công nghệ thực hiện. Những nền tảng này là đầu vào trực tiếp cho bước phân tích yêu cầu, mô hình hóa UML và thiết kế kiến trúc chi tiết của hệ thống tại [Chương 3](./CHUONG-3-PHAN-TICH-THIET-KE-HE-THONG-VA-GAME-4D.md).
