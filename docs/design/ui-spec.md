# Đặc tả giao diện chi tiết SpeakUp Kids (UI spec v1)

Lập ngày 23/10/2026 bởi phiên review. Đây là nguồn chuẩn về giao diện cho agent thực thi. File này **không** thay thế contracts hay metrics: nếu mâu thuẫn thì [integration.md](../contracts/integration.md) và [metrics.md](../architecture/metrics.md) thắng, và agent phải báo lại.

Đọc kèm:
- [premium-ux-account-proposal.md](../plan/premium-ux-account-proposal.md) (phạm vi);
- [ai-integration.md](../plan/ai-integration.md) (huy hiệu AI, giới hạn dữ liệu);
- [content-library-10k.md](../plan/content-library-10k.md) (thư viện bài);
- [handoff-v2.md](../agents/handoff-v2.md) (quyết định và thứ tự làm).

## 0. Nguồn chuyên gia đã tham khảo và cách áp dụng

| Nguồn | Điểm áp dụng vào spec |
|---|---|
| Nielsen Norman Group, "UX Design for Children (Ages 3–12)" | Chia theo nhóm tuổi (4–5 chưa biết đọc, 6–8 mới đọc); chỉ dẫn cụ thể, không ẩn dụ trừu tượng; vùng chạm lớn; tránh kéo thả chính xác với trẻ dưới 6 tuổi; phản hồi tức thì đa giác quan; trẻ 7–8 tuổi bỏ app nếu thấy "quá trẻ con" |
| UNICEF, Policy Guidance on AI for Children | Minh bạch khi có AI; không tạo vòng lặp gây nghiện; riêng tư theo thiết kế; không dùng AI companion cho trẻ |
| UK ICO, Age Appropriate Design Code (15 chuẩn) | Mặc định riêng tư cao nhất; cấm nudge làm giảm riêng tư; tắt profiling mặc định; có tín hiệu rõ khi người lớn đang theo dõi |
| Apple App Store, Kids Category | Cổng phụ huynh trước link ngoài, cài đặt và phần người lớn; không analytics hay quảng cáo bên thứ ba (dù không publish, vẫn dùng làm chuẩn thiết kế) |
| Material Design 3, motion tokens | Easing và thời lượng chuẩn (§1.6) |
| WCAG 2.2 AA | Tương phản 4.5:1 cho chữ thường, 3:1 cho chữ lớn và thành phần UI; focus hiển thị rõ; kích thước mục tiêu |
| Luật Bảo vệ dữ liệu cá nhân 2025 (Luật 91/2025/QH15, hiệu lực 01/01/2026), Điều 24; Nghị định 356/2025/NĐ-CP; Luật Trẻ em 102/2016/QH13 (Điều 21, 54) | Người giám hộ thực hiện quyền thay trẻ (ô xác nhận đồng ý chủ động không tích sẵn, thu hồi tức thì theo `dataEpoch`, quyền xuất/xóa dữ liệu); với trẻ từ đủ 7 tuổi có thêm màn hỏi ý kiến trẻ (assent) bằng ngôn ngữ đơn giản. **Cần xác minh với văn bản gốc**, không coi spec này là tư vấn pháp lý |

## 1. Nền tảng thiết kế (design tokens)

Tên token dùng chung cho web (CSS variables trong `apps/web/app/style.css` hoặc file token riêng) và mobile (`apps/mobile/src/theme/tokens.ts`). Giá trị HSL dưới đây là **giá trị khởi điểm**. Phải chạy kiểm tra tương phản tự động (§9) và chỉnh nếu không đạt AA.

### 1.1 Màu thương hiệu
| Token | HSL | Dùng cho |
|---|---|---|
| `brand-sky` | 205 85% 55% | Mascot, link chế độ trẻ |
| `brand-coral` | 12 90% 66% | Nút ghi âm, điểm nhấn chính của trẻ |
| `brand-mint` | 160 55% 52% | Hoàn thành phiên, sticker |
| `brand-sun` | 44 95% 60% | Khen nỗ lực, sticker |
| `brand-lavender` | 260 70% 75% | Nền phụ, trang trí |
| `brand-teal` | 178 60% 36% | Accent người lớn (light) |
| `brand-teal-dark` | 174 60% 52% | Accent người lớn (dark) |
| `brand-violet` | 258 85% 72% | Accent chuyên viên (dark) |

### 1.2 Màu ngữ nghĩa
| Token | Light | Dark | Quy tắc |
|---|---|---|---|
| `state-done` | 150 55% 36% | 150 50% 55% | "Đã hoàn thành phiên/lượt". **Không** dùng để báo "nói đúng" |
| `state-review` | 258 60% 52% | 258 85% 72% | "Cần người lớn xem" |
| `state-tech` | 35 90% 42% | 35 90% 60% | Lỗi kỹ thuật (micro, mạng, máy chủ). Không bao giờ dùng đỏ cho lỗi kỹ thuật |
| `state-danger` | 0 72% 48% | 0 80% 65% | Chỉ cho thao tác phá hủy của người lớn (xóa, thu hồi) |
| `state-info` | 210 80% 45% | 210 90% 68% | Thông tin chung |
| `ai-badge` | 280 60% 50% | 280 80% 75% | Huy hiệu "Do AI tạo" |

**Cấm trong chế độ trẻ:** dùng màu đỏ, dấu X, âm "sai", rung mạnh để báo kết quả.

### 1.3 Theme
| Token | Child | Adult light | Adult dark |
|---|---|---|---|
| `bg` | gradient 24 100% 94% → 260 80% 95% (165°) | 220 20% 98% | 225 30% 8% |
| `surface` | 0 0% 100% | 0 0% 100% | 225 25% 12% |
| `surface-raised` | 30 100% 99% | 220 20% 99% | 225 22% 16% |
| `border` | 24 40% 88% | 220 15% 88% | 225 15% 22% |
| `text` | 230 25% 20% | 222 30% 12% | 220 20% 94% |
| `text-muted` | 230 12% 42% | 220 10% 40% | 220 10% 65% |
| `focus-ring` | 205 85% 45% | 178 60% 36% | 174 60% 52% |

Adult dark theo `prefers-color-scheme`, có công tắc trong Tài khoản. Chế độ trẻ luôn sáng.

### 1.4 Chữ
Font hiện có: Nunito (giao diện), Literata (nội dung đọc dài), đều OFL ([Nunito-OFL.txt](../../apps/web/app/fonts/Nunito-OFL.txt)). Mono dùng font hệ thống.

| Token | Child (size/line, weight) | Adult |
|---|---|---|
| `display` | 40/48, 800 | 32/40, 700 |
| `title` | 28/36, 800 | 24/32, 700 |
| `heading` | 24/32, 700 | 20/28, 700 |
| `body` | 20/28, 600 | 15/24, 400 |
| `label` | 18/24, 700 | 13/20, 600 |
| `caption` | 16/22, 600 | 12/16, 500 |

Tôn trọng Dynamic Type/font scale đến 200% ở màn người lớn và 150% ở màn trẻ (giới hạn để không vỡ bố cục, kiểm bằng snapshot).

### 1.5 Khoảng cách, bo góc, đổ bóng, vùng chạm
- Spacing (bước 4): `0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80`.
- Radius: `xs 6`, `sm 10`, `md 14`, `lg 20`, `xl 28`, `pill 999`. Thẻ trẻ dùng `xl`, thẻ người lớn dùng `md`.
- Elevation light: `e1 0 1px 2px hsl(220 30% 20% / .06)`, `e2 0 4px 12px hsl(220 30% 20% / .08)`, `e3 0 12px 32px hsl(220 30% 20% / .12)`. Dark: thay bóng bằng viền `border` và nền `surface-raised`.
- Vùng chạm: **trẻ** nút chính ≥ 96 pt, nút phụ ≥ 64 pt, cách nhau ≥ 16 pt; **người lớn** ≥ 44 pt (iOS) / 48 dp (Android); web ≥ 24×24 CSS px theo WCAG 2.2.

### 1.6 Chuyển động
| Token | Giá trị | Dùng |
|---|---|---|
| `dur-instant` | 100 ms | Đổi màu khi nhấn |
| `dur-fast` | 150 ms | Hover, toggle |
| `dur-base` | 250 ms | Mở sheet, đổi tab |
| `dur-enter` | 400 ms | Phần tử vào màn |
| `dur-exit` | 200 ms | Phần tử rời màn |
| `dur-celebrate` | 1200 ms, chạy 1 lần | Hoàn thành phiên |
| `ease-standard` | cubic-bezier(0.2, 0, 0, 1) | Mặc định |
| `ease-enter` | cubic-bezier(0.05, 0.7, 0.1, 1) | Emphasized decelerate (Material 3) |
| `ease-exit` | cubic-bezier(0.3, 0, 0.8, 0.15) | Emphasized accelerate |
| `spring-soft` (Reanimated) | damping 18, stiffness 180, mass 1 | Nút, thẻ |
| `spring-bouncy` | damping 10, stiffness 220, mass 0.8 | Sticker bay vào album |

Giảm chuyển động (web `prefers-reduced-motion: reduce`, mobile `AccessibilityInfo.isReduceMotionEnabled`): thay toàn bộ bằng fade opacity 150 ms; tắt vòng lặp, confetti và parallax. Không có gì nhấp nháy quá 3 lần/giây.

### 1.7 Breakpoint và lưới
- `xs 0–389`, `sm 390–767`, `md 768–1023`, `lg 1024–1319`, `xl ≥ 1320`.
- Web người lớn: sidebar 248 px (thu về 72 px ở `md`, thành bottom nav ở `sm`); nội dung tối đa 1200 px; lưới 12 cột, gutter 24.
- Mobile: lề ngang 20 pt, tôn trọng safe area.

### 1.8 Icon, minh họa, âm thanh
- Icon: bộ Lucide (license ISC, **cần integrator duyệt** gói `lucide-react` và `lucide-react-native`). Stroke 2, cỡ 20/24/32.
- Minh họa bài tập: emoji/illustration từ bộ có license đã kiểm (xem [content-library-10k.md](../plan/content-library-10k.md) §5).
- Mascot "Chích" (chim xanh): asset tự tạo, ghi provenance và license trong `docs/design/asset-manifest.json`.
- Âm thanh UI: `tap.ogg`, `rec-start.ogg`, `rec-stop.ogg`, `celebrate.ogg`, mỗi file < 300 ms (riêng celebrate < 1.5 s), âm lượng −18 LUFS. File audio **không** commit vào git (prepush chặn). Sinh bằng script hoặc lưu ở storage local, commit manifest hash.

### 1.9 Ngôn ngữ thị giác v2 ("SpeakUp Pop" & Clean Bento — ADR 0016)
Cập nhật ngày `04/11/2026` theo [ADR 0016](../adr/0016-visual-language-speakup-pop.md) nhằm cụ thể hóa hệ thống token thị giác và vi tương tác cho Web (`apps/web`):
- **Hai chế độ thị giác trên một hệ token**:
  - **Bề mặt Khách (`/`, `/about`, `/library`, `/defense-demo`) & Chế độ Trẻ (`/?view=child`, `G1/G2`) — "SpeakUp Pop"**: phong cách *Pop Sticker / Soft Neo-Brutalism* với viền mực đậm (`--pop-border: 2.5px solid var(--ink)` cho khách, `3px solid var(--ink)` cho trẻ), bóng cứng lệch (`--pop-shadow: 4px 4px 0 var(--ink)`, khi nhấn thu về `--pop-shadow-press: 1px 1px 0 var(--ink)` và dịch `translate(3px, 3px)`), sticker die-cut viền trắng nghiêng nhẹ (`±6°`), và nền aurora đào → oải hương đúng §1.3 (`--bg-child: linear-gradient(165deg, hsl(24 100% 94%), hsl(260 80% 95%))`) đặt trên phần tử `html` (`min-height: 100%`).
  - **Không gian làm việc Người lớn (`/workspace/*`) — "Clean Bento"**: lưới ô gọn, viền `1px`, bo góc `md (14px)`, độ nổi `e1/e2`, chế độ tối `adult-dark` với điểm nhấn teal/violet theo §1.3. Toàn bộ mã enum kỹ thuật (`PICTURE_NAMING`, `LISTEN_REPEAT`, `CHOICE_SPEAK`, `VALIDATED`, `REVIEWED`, `SAMPLED`, `DRAFT`, `HUMAN_APPROVED`) phải hiển thị bằng nhãn tiếng Việt tự nhiên.
- **Bảng token bổ sung v2 (đạt chuẩn tương phản WCAG 2.2 AA)**:
  - `--ink`: `hsl(250 32% 14%)` (màu chữ chính, viền pop và bóng cứng).
  - `--pop-coral`: `hsl(12 92% 62%)` (nút ghi âm tròn `120px`, điểm nhấn trẻ; chữ trên nền này dùng `--ink`).
  - `--pop-sun`: `hsl(46 100% 62%)` (khen nỗ lực, vệt highlight vẽ tay).
  - `--pop-mint`: `hsl(162 68% 50%)` (hoàn thành phiên, huy hiệu).
  - `--pop-sky`: `hsl(204 92% 60%)` (mascot Chích, liên kết trẻ).
  - `--pop-grape`: `hsl(264 84% 68%)` (điểm nhấn phụ, nhãn dán).
  - `--pop-bubblegum`: `hsl(330 90% 76%)` (trang trí, không dùng làm nền cho chữ nhỏ).
  - `--ease-spring`: `linear(0, 0.36 9%, 0.99 22%, 1.1 30%, 1.02 42%, 0.99 55%, 1)` (đường cong lò xo CSS thuần, 0 thư viện ngoài).
- **Quy tắc mật độ & điều hướng**:
  - Tối đa **2 tầng hộp lồng nhau** có viền hoặc bóng đổ (`G-V1`).
  - Màn đầu trang chủ khách (`/`) ở `1440x900` hiển thị `<= 45` từ và đúng 1 nút CTA chính (`G-V2`); biểu mẫu đăng nhập/đăng ký và hộp đăng nhập nhanh sandbox đặt trong ngăn kéo (**Sheet**).
  - Ở khung nhìn `390x844`, Chế độ Trẻ dùng thanh tab dưới cố định (`5` biểu tượng `32px`, vùng chạm `>= 64px`), chiều cao toàn trang luyện nói `<= 1.3 × 844px` (`G-V5`).
  - Bộ biểu tượng giao diện dùng SVG inline nét `stroke-width="2"` trong `apps/web/app/_ui/icons.tsx` (`>= 30` icon, ghi nhận trong `docs/design/asset-manifest.json`), không dùng ký tự emoji trong nút, thanh điều hướng, tab hoặc tiêu đề (`G-V6`).

## 2. Quy tắc nội dung chữ (UX writing)

- Câu cho trẻ: ≤ 8 chữ, động từ trước, xưng "mình", luôn có giọng đọc kèm (trẻ 4–5 tuổi chưa đọc được).
- Câu chuẩn theo trạng thái:
  - bắt đầu: "Mình cùng nói nhé!";
  - đang nghe: "Chích đang nghe…";
  - đang xử lý: "Chích đang nghĩ một chút…";
  - đã nghe được (mọi kết quả hợp lệ): "Mình đã nghe được rồi!";
  - cần người lớn: "Người lớn xem giúp nhé";
  - micro nhỏ hoặc ồn: "Mình nói to hơn chút nhé";
  - mất mạng: "Mạng đang chậm, mình thử lại nhé".
- **Từ cấm** trên mọi màn hình, thông báo và nội dung AI: "sai", "kém", "yếu", "chẩn đoán", "điều trị", "rối loạn", "bệnh", "điểm phát âm", "% phát âm", "chính xác x%", "giỏi hơn bạn", "thua". Kiểm bằng test tự động (§9).
- Người lớn: luôn ghi mẫu số ("4/5 phiên theo lịch"), cửa sổ thời gian, timezone; null hiển thị "Chưa đủ dữ liệu", không bao giờ hiển thị 0%.
- Nội dung AI luôn có huy hiệu "Do AI tạo" và câu "Có thể chưa chính xác".

## 3. Quy ước testID và cấu trúc code

- testID: `<khu-vực>.<màn>.<thành-phần>[.<hành-động>]`, ví dụ `child.practice.record-button`, `admin.accounts.row.lock`.
- Web: mỗi màn là một route Next.js; component dùng chung ở `apps/web/app/_ui/`.
- Mobile: expo-router với nhóm `(child)`, `(guardian)`, `(auth)`; component ở `apps/mobile/src/ui/`; token ở `apps/mobile/src/theme/`.
- Không đổi hành vi khi tách file: chạy toàn bộ test trước và sau.

## 4. Component (anatomy, biến thể, trạng thái)

Mọi component tương tác có đủ trạng thái: default, hover (web), pressed, focus-visible, disabled, loading. Có `accessibilityLabel` tiếng Việt.

### 4.1 Button
- Biến thể: `primary`, `secondary`, `ghost`, `danger`, `child-primary`, `child-secondary`.
- Cỡ: `sm` 36, `md` 44, `lg` 52, `child` 96 (hình tròn hoặc pill).
- Nhấn: scale 0.97, `spring-soft`; loading: spinner thay icon, giữ nguyên độ rộng.
- `danger` luôn có hộp xác nhận hai bước.

### 4.2 RecordButton (quan trọng nhất)
Reducer thuần `recordMachine(state, event)` ở `packages/` hoặc `apps/mobile/src/practice/`, unit test đủ mọi cạnh. UI chỉ đọc state.

| State | Hình ảnh | Chuyển động | Âm/rung | Lối ra |
|---|---|---|---|---|
| `idle` | Tròn 120 pt, gradient coral, icon micro 48 pt trắng | "Thở" scale 1→1.04, chu kỳ 2 s (tắt khi giảm chuyển động) | — | nhấn → `requesting` |
| `requesting` | Như idle, spinner nhỏ | — | — | cho phép → `recording`; từ chối → `permission-denied` |
| `permission-denied` | Xám, icon micro gạch | — | — | Hiện thẻ hướng dẫn **cho người lớn** (sau cổng phụ huynh) |
| `recording` | Coral đậm, 3 vòng đồng tâm | Bán kính vòng = 1 + mức RMS × 0.35, cập nhật 30 fps trên UI thread; vòng cung mỏng lấp dần theo giới hạn 15 s (**không** hiện số giây) | `rec-start` + rung nhẹ | nhấn lại hoặc hết 15 s → `uploading`; app vào nền → `cancelled` |
| `too-short` | Như idle, mascot nghiêng đầu | Lắc nhẹ 2 lần | — | Câu "Mình nói dài hơn chút nhé" → `idle` |
| `uploading` | Vòng tiến độ xác định | — | `rec-stop` | xong → `queued`; lỗi mạng → `tech-error` (giữ nguyên idempotency key) |
| `queued` / `processing` | Mascot "suy nghĩ" thay chỗ nút, 3 chấm | Chấm nảy lệch pha 150 ms | — | kết quả → `feedback`; quá thời gian → `tech-error` |
| `feedback` | Thẻ phản hồi theo `feedbackCode` (§5.3) | `dur-enter` | — | tiếp tục → bài kế |
| `tech-error` | Viền amber, icon wifi/micro | — | — | "Thử lại" gửi lại **cùng** attempt; không trừ lượt của trẻ |

### 4.3 Mascot "Chích"
- 6 trạng thái: `hello`, `listening`, `thinking`, `happy`, `ask-adult`, `sleepy` (khi hết giờ luyện theo lịch).
- File animation `mascot-<state>.lottie` (hoặc `.riv` nếu chọn Rive), tối đa 150 KB/file. Có ảnh tĩnh PNG/SVG dự phòng khi giảm chuyển động.
- Mascot không bao giờ nói câu đánh giá kết quả.

### 4.4 PictureCard
- 280×280 pt (mobile), bo `xl`, nền `surface`, `e2`. Minh họa chiếm 70%.
- **PICTURE_NAMING:** không có chữ đáp án. **LISTEN_REPEAT:** có chữ mục tiêu cỡ `title` dưới hình và nút loa.
- Vuốt ngang để sang bài **chỉ** ở màn người lớn xem trước, không dùng ở màn trẻ.

### 4.5 ListenButton
Pill 64 pt, icon loa và chữ "Nghe mẫu". Khi phát, icon có sóng động. **Khóa** RecordButton trong lúc phát (R-11: không phát chồng ghi âm).

### 4.6 StepDots
5–10 chấm 14 pt, chấm hiện tại phóng to 1.3 và đổi màu `brand-coral`. Chỉ thể hiện **vị trí trong phiên**, không màu theo kết quả.

### 4.7 StickerAlbum
- Lưới 3 cột, mỗi trang 6 ô. Ô chưa có hiện bóng mờ hình sticker.
- Sticker mới bay từ giữa màn vào ô trống với `spring-bouncy` và tiếng `celebrate`.
- Không có đếm ngày liên tiếp, không mất sticker, không so sánh với trẻ khác (quyết định D-12).

### 4.8 ParentGate
- Modal toàn màn: "Người lớn: giữ nút 3 giây" **và** phép tính ngẫu nhiên hai chữ số (ví dụ 14 + 27), hiển thị bằng chữ, không đọc to.
- Sai 3 lần → khóa 30 giây. Dùng trước: cài đặt, thoát chế độ trẻ, link ngoài, thông tin người lớn.

### 4.9 AvatarPicker
24 avatar dựng sẵn (con vật, nhân vật), lưới 4 cột. **Không** có nút chụp hoặc tải ảnh.

### 4.10 StatusChip (người lớn)
| Nguồn | Nhãn | Màu |
|---|---|---|
| Session `COMPLETED` | Hoàn thành | `state-done` |
| Session `ACTIVE` | Đang luyện | `state-info` |
| Session `CANCELLED` / `EXPIRED` | Đã hủy / Hết hạn | neutral |
| Attempt cần review | Cần người lớn xem | `state-review` |
| `FAILED` / `TIMED_OUT` / `UPLOAD_FAILED` / `REJECTED` | Lỗi kỹ thuật | `state-tech` |
| Effective `TARGET_MATCHED` | Khớp mục tiêu (quan sát) | neutral có icon |
| Effective `NOT_MATCHED` | Chưa khớp (quan sát) | neutral có icon |

Lưu ý: hai nhãn cuối dùng **màu trung tính**, không xanh/đỏ, kèm tooltip "Quan sát nội dung transcript, không phải điểm phát âm".

### 4.11 Biểu đồ (SVG tự viết, không thêm thư viện)
- **Heatmap hoạt động:** 7 hàng × N tuần, ô 14 px, 5 mức theo **số phiên** trong ngày; tooltip "Thứ 3, 21/10: 2 phiên".
- **Cột:** số phiên/ngày; nhãn mẫu số trên cột ("3/4 theo lịch").
- **Vòng Adherence:** chỉ hiện khi có lịch; null → "Chưa có lịch".
- Mọi biểu đồ có bảng dữ liệu thay thế cho screen reader và nút "Xem dạng bảng".

### 4.12 AudioPlayer có waveform
Waveform tính sẵn ở server (peaks 200 điểm, không gửi audio thô cho phân tích ngoài). Có tốc độ 0.5/1/1.5×, phím Space, thanh tua. Tải qua proxy có kiểm quyền; `Cache-Control: no-store`.

### 4.13 Thành phần khác
- **DataTable:** sắp xếp, lọc, phân trang cursor, chọn nhiều, dòng 48 px, header dính, ô trống "—".
- **Toast:** góc dưới phải (web) hoặc trên (mobile), tự ẩn sau 4 s, có nút hoàn tác khi thao tác an toàn.
- **Sheet/Drawer:** phải 480 px (web), từ dưới (mobile), đóng bằng Esc hoặc vuốt.
- **EmptyState:** minh họa, một câu, một hành động chính.
- **Skeleton:** shimmer 1.2 s (tắt khi giảm chuyển động).
- **OfflineBanner:** trên cùng, `state-tech`, "Mất kết nối, đang thử lại…".
- **AIBadge:** chip `ai-badge` "Do AI tạo" và tooltip nguồn model.
- **CommandPalette:** Ctrl/Cmd+K, tìm hồ sơ được gán, bài, thao tác.
- **Stepper:** chấm và "Bước 3/5".

## 5. Màn hình trẻ (mobile; web có chế độ trẻ tương đương)

Mỗi màn có các trạng thái: loading (skeleton), offline, lỗi kỹ thuật, hết phiên. Không có trạng thái "sai".

### 5.1 C1 Chọn hồ sơ (`/(child)/profiles`)
- Bố cục: tiêu đề "Ai luyện hôm nay?", lưới avatar 2 cột ô 140 pt có biệt danh dưới. Góc trên phải có icon khóa (vào cổng phụ huynh).
- Chỉ hiện hồ sơ có consent đang hiệu lực. Hồ sơ chưa consent hiện mờ, chạm vào → cổng phụ huynh → trung tâm consent.

### 5.2 C2 Trang nhà của trẻ (`/(child)/home`)
- Header: mascot `hello` và lời chào có giọng đọc.
- Thân: "con đường" dạng lượn sóng gồm các chặng (mỗi chặng là một bài trong kế hoạch hoặc gợi ý), chặng hiện tại phóng to, có nút "Bắt đầu" 96 pt.
- Chặng **không** khóa theo kết quả; chỉ thể hiện thứ tự.
- Chân: nút album sticker.

### 5.3 C3/C4/C5 Màn luyện (`/(child)/practice/[sessionId]`)
- Từ trên xuống: StepDots → mascot và bong bóng lời → PictureCard → RecordButton → hàng nút phụ (Nghe mẫu, Dừng).
- **C3 LISTEN_REPEAT:** tự phát mẫu một lần khi vào; có chữ mục tiêu.
- **C4 PICTURE_NAMING:** không chữ, không tự phát đáp án; mascot hỏi "Đây là gì nhỉ?".
- **C5 CHOICE_SPEAK:** 2–3 thẻ hình 160 pt, một thẻ được viền sáng nhấp nháy chậm (1 lần/2 s); mascot "Con nói tên hình đang sáng nhé".
- Phản hồi theo `feedbackCode` (map tập trung trong `messages.ts`):
  - kết quả hợp lệ bất kỳ (TARGET_MATCHED hoặc NOT_MATCHED): "Mình đã nghe được rồi!" + mascot `happy`, **giống hệt nhau**;
  - cần review: "Người lớn xem giúp nhé" + mascot `ask-adult`;
  - âm quá nhỏ, quá ngắn, rè: câu hướng dẫn tương ứng, không trừ lượt.
- App vào nền khi đang ghi: dừng và hủy bản ghi, quay lại thì về `idle` (R-11).

### 5.4 C6 Hoàn thành phiên (`/(child)/practice/[sessionId]/done`)
- Mascot `happy` với confetti hình tròn mềm (1 lần, `dur-celebrate`), tiêu đề "Hôm nay mình luyện xong rồi!", sticker mới bay vào album.
- Hai nút: "Xem album", "Về nhà".
- Sticker được trao khi phiên `COMPLETED`, **không** phụ thuộc số lượt khớp.

### 5.5 C7 Album sticker (`/(child)/album`)
Lưới trang có lật trang (vuốt). Chạm sticker → phóng to và đọc tên.

### 5.6 C8 Cổng phụ huynh
Như §4.8.

### 5.7 C9 Hỏi ý kiến trẻ (assent, nhóm 7–8 tuổi)
Một lần cho mỗi hồ sơ, sau khi guardian đã consent: mascot hỏi "Con có muốn luyện nói cùng Chích không?" với hai nút hình "Có" và "Để sau". "Để sau" quay về màn người lớn, không ghi âm. **Cần xác minh** yêu cầu pháp lý (§0).

### 5.8 C10 Góc trò chơi luyện nói (`G1 — Bắn Sao Băng`, `G2 — Mưa Chữ`, ADR 0015)
- **Game Hub**: hiển thị 2 thẻ lớn (`>= 96 pt`) cho **G1 Bắn Sao Băng** (từ đơn & cụm từ ngắn `<= 4` âm tiết) và **G2 Mưa Chữ** (từ đơn rơi rất chậm kèm hình minh họa), bộ chọn chế độ chơi (sau `ParentGate` khi đổi chế độ):
  - **"Chơi cùng bé" (`ADULT_CONFIRM`, mặc định)**: góc dưới phải có cụm 3 nút cho người lớn giữ `0.6 giây` (`"Đạt"`, `"Gần đạt"`, `"Nói lại nhé"`) kèm nút `"Hoàn tác"` trong `3 giây`. Hoạt động không cần quyền microphone.
  - **"Bé tự chơi" (`SOLO_EFFORT`)**: đo mức âm lượng thực tế (`dBFS`) sau khi phát xong giọng mẫu + `300 ms`; có vòng sóng năng lượng giọng nói theo thời gian thực. Tự ẩn nếu thiết bị không hỗ trợ metering.
- **Vòng đời lượt (`L1–L10`)**: phát giọng mẫu trước mỗi lượt (`LISTEN_PROMPT`), tối đa 3 lần thử cho mỗi mục tiêu (hết 3 lần vẫn thưởng sao khích lệ và sang mục tiêu kế tiếp), tối đa `8` mục tiêu hoặc `6 phút` mỗi phiên (chờ xong mục tiêu đang dở mới kết thúc phiên).
- **Giới hạn đạo đức**: không ghi âm ra file, không gọi dịch vụ ASR trong game, không thanh máu/mạng sống, không `"Game Over"`, không bảng xếp hạng, không hiển thị `%`.

## 6. Màn hình người giám hộ (web và mobile)

### 6.1 G1 Chào mừng và đăng nhập (`/(auth)/welcome`, `/login`, `/register`)
- Hero: mascot và một câu giá trị "Luyện nói tiếng Việt tại nhà, có người lớn đồng hành". Có dòng "Công cụ giáo dục, không chẩn đoán hay điều trị".
- Form: email, mật khẩu (≥ 12 ký tự, đồng hồ độ mạnh), hiện/ẩn mật khẩu. Checkbox "Ghi nhớ đăng nhập trên máy này" **mặc định tắt** (D-13).
- Lỗi đăng nhập chung chung: "Email hoặc mật khẩu chưa đúng". Khi bị giới hạn: "Thử lại sau X phút".
- Có link "Quên mật khẩu" → hướng dẫn liên hệ quản trị để nhận mã (D-15).

### 6.2 G2 Onboarding 5 bước (`/onboarding/[step]`)
1. Tạo hồ sơ trẻ: biệt danh (không cần tên thật, có gợi ý), nhóm tuổi (4–6, 7–8), avatar.
2. Giới thiệu cách luyện: 3 thẻ trượt có minh họa.
3. Consent: 3 thẻ mở rộng (Dữ liệu nào được ghi; Lưu ở đâu, bao lâu; Thu hồi bất cứ lúc nào), checkbox **không** tích sẵn, nút "Đồng ý và tiếp tục" bị khóa đến khi tích. Có "Để sau" (vẫn dùng được phần không ghi âm).
4. Kiểm tra micro (C1 của đề xuất trước): đồng hồ mức âm chạy trên máy, không upload.
5. Bài đầu tiên: chuyển sang chế độ trẻ.
- Thanh tiến trình trên cùng; quay lại không mất dữ liệu đã nhập.

### 6.3 G3 Dashboard (`/dashboard`)
- Header: bộ chọn hồ sơ trẻ (avatar + biệt danh), chuông thông báo, menu tài khoản.
- Hàng 1: thẻ "Phiên theo lịch tuần này" (vòng Adherence hoặc "Chưa có lịch" + nút tạo lịch); thẻ "Lượt hợp lệ tuần này" có mẫu số; thẻ gợi ý từ recommendation-v1 (lý do ghi số quan sát, cửa sổ, rule version).
- Hàng 2: heatmap 12 tuần; cột phiên/ngày 14 ngày.
- Hàng 3: phiên gần đây (StatusChip); "Cần bạn xem" (lượt cần review nếu guardian được phép xem).
- Thẻ "Tóm tắt tuần" (AI-06) có AIBadge và nút "Xem bản không dùng AI".
- Trống: minh họa và nút "Bắt đầu phiên đầu tiên".

### 6.4 G4 Hồ sơ trẻ (`/children/[id]`)
Tab: Tổng quan · Kế hoạch · Lịch · Lịch sử · Chuyên viên · Consent · Cài đặt hồ sơ. Vùng nguy hiểm cuối tab Cài đặt: "Xóa hồ sơ" (xác nhận gõ biệt danh).

### 6.5 G5 Lịch luyện (`/children/[id]/schedule`)
Chọn ngày trong tuần (chip), giờ, thời lượng gợi ý (5/10/15 phút), timezone (mặc định Asia/Ho_Chi_Minh). Xem trước 2 tuần tới. Bật/tắt nhắc nhở cục bộ, nội dung nhắc không có tên trẻ ("Đến giờ luyện nói rồi!").

### 6.6 G6 Báo cáo (`/children/[id]/report`)
Bộ chọn cửa sổ (7/14/31 ngày, tối đa 31 theo metrics.md). Thẻ metric với tử số/mẫu số, rule version, timezone. Bảng theo bài. Banner cố định: "Số liệu là quan sát luyện tập, không phải đánh giá phát âm hay phát triển ngôn ngữ". Xuất JSON (C3).

### 6.7 G7 Lịch sử và nghe lại (`/children/[id]/history`)
Timeline theo ngày. Mỗi lượt: bài, giờ, StatusChip, AudioPlayer (nghe lại audio của chính con qua proxy), transcript gốc (chỉ người lớn thấy), lịch sử review.

### 6.8 G8 Trung tâm consent (`/children/[id]/consent`)
Version đã đồng ý, thời điểm, lịch sử cấp/thu hồi. Nút "Thu hồi" (danger) giải thích: dừng ghi âm mới, kết quả đang xử lý bị bỏ, dữ liệu xử lý theo chính sách retention.

### 6.9 G9 Chuyên viên (`/children/[id]/specialists`)
Danh sách chuyên viên đang gán. "Mời chuyên viên" tạo mã 8 ký tự, dùng một lần, hết hạn sau 72 giờ, có nút sao chép. Gỡ quyền có hiệu lực ngay.

### 6.10 G10 Tài khoản và bảo mật (`/account`)
Tab: Hồ sơ (tên hiển thị) · Bảo mật (đổi mật khẩu, 2FA nếu là chuyên viên, danh sách thiết bị với "Đăng xuất", "Đăng xuất mọi thiết bị") · Giao diện (theme, giảm chuyển động, cỡ chữ) · Thông báo · Dữ liệu (xuất, xóa tài khoản).

### 6.11 G11 Thông báo (`/notifications`)
Danh sách nhóm theo ngày, đánh dấu đã đọc, lọc theo loại. Nội dung không chứa transcript.

### 6.12 G12 Trợ lý hướng dẫn (AI-07) (`/help`)
Khung chat bên phải. Tiêu đề "Trợ lý hướng dẫn dùng app (AI)". Mỗi câu trả lời có AIBadge và trích nguồn tài liệu. Câu hỏi y khoa/chẩn đoán → trả lời mẫu cố định khuyên hỏi chuyên viên. Không gửi dữ liệu trẻ.

### 6.13 G13 Báo cáo tóm tắt Góc trò chơi luyện nói (trong `/workspace` và tab Báo cáo)
- Hiển thị số liệu đếm tổng hợp trong cửa sổ ngày đã chọn (`1–31` ngày): tổng số phiên chơi (`totalSessions`), tổng thời lượng (`totalDurationSec`), tổng từ/cụm từ đã gặp (`totalTargetsSeen`) và đã hoàn thành (`totalTargetsCompleted`), tổng sao thưởng (`totalStarsEarned`), bảng phân tách theo trò chơi (`G1`, `G2`) và theo chế độ (`ADULT_CONFIRM`, `SOLO_EFFORT`: `adultExactCount`, `adultCloseCount`, `adultRetryCount`, `soloVoiceTriggers`).
- Công tắc cài đặt cho phiên kế tiếp: bật/tắt nút **"Gần đạt"** ở Chế độ *"Chơi cùng bé"*.
- Kèm thông báo cố định: *"Số liệu trò chơi phản ánh hoạt động tham gia và xác nhận trực tiếp của người lớn (hoặc phát hiện giọng nói ở chế độ tự chơi), không phải điểm đánh giá phát âm."* Tuyệt đối không hiển thị ký hiệu `%`.

## 7. Màn hình chuyên viên (web, ưu tiên dark)

### 7.1 S1 Caseload (`/specialist`)
Bảng trẻ được gán `ACTIVE`: avatar, biệt danh, nhóm tuổi, số lượt cần review, phiên gần nhất. Lọc, tìm, CommandPalette.

### 7.2 S2 Hàng đợi review (`/specialist/reviews`)
- Ba cột: danh sách hàng đợi 360 px · panel chính · lịch sử revision 300 px.
- Panel chính: AudioPlayer waveform, từ mục tiêu, transcript gốc ("Bản ghi máy nhận dạng"), dòng provenance lấy **thật** từ dữ liệu speech (engine, model, rule version), nút quyết định dạng segmented, ô lý do bắt buộc.
- Phím tắt: Space phát/dừng, J/K lượt trước/sau, 1/2/3 quyết định, Ctrl+Enter lưu. Bảng phím tắt hiện khi nhấn `?`.
- Xung đột revision → banner "Đã có cập nhật mới", tải lại không mất lý do đang gõ.

### 7.3 S3 Kế hoạch luyện (`/specialist/children/[id]/plan`)
Bên trái: thư viện có tìm kiếm và bộ lọc (chủ đề, loại, nhóm tuổi, số âm tiết, thanh điệu, âm đầu). Bên phải: kế hoạch hiện tại, sắp xếp bằng nút lên/xuống (và kéo thả cho chuột), ghim, lý do bắt buộc. Panel "Gợi ý bài (AI)" (AI-08) có AIBadge, mỗi gợi ý là một bộ lọc thư viện có giải thích, chuyên viên tự chọn.

### 7.4 S4 Báo cáo trẻ
Như G6, chỉ đọc theo quyền được gán.

## 8. Màn hình quản trị (web, light)

### 8.1 A1 Tài khoản (`/admin/accounts`)
DataTable: email che một phần, vai trò, trạng thái, đăng nhập gần nhất, 2FA, thao tác (khóa/mở, thu hồi phiên, cấp mã đặt lại). Drawer chi tiết: thiết bị, audit theo tài khoản. **Không** hiển thị dữ liệu trẻ hay số hồ sơ trẻ của guardian.

### 8.2 A2 Lời mời chuyên viên (`/admin/invitations`)
Tạo lời mời (email, hết hạn), trạng thái (chờ, đã dùng, hết hạn, thu hồi).

### 8.3 A3 Content studio (`/admin/content`)
- Tab: Thư viện (đếm tổng) · Bản nháp AI · Chờ duyệt · Đã duyệt · Gói nội dung.
- Lọc bên trái: chủ đề, loại, nhóm tuổi, số âm tiết, thanh điệu, âm đầu, tầng duyệt, trạng thái giọng mẫu, license.
- Lưới: hình minh họa, từ mục tiêu, đáp án chấp nhận, chủ đề, nút nghe giọng mẫu, license (mã license thật, ví dụ `MIT`, `Apache-2.0`), trạng thái.
- Drawer chỉnh sửa: trường bài; panel "AI gợi ý" có AIBadge; checklist validator (giữ dấu, NFC, âm tiết hợp lệ, không trùng, license hợp lệ, độ dài audio 0.4–15 s); nút Duyệt / Từ chối (bắt buộc lý do).
- Duyệt theo lô: chọn lô → hệ thống bốc mẫu ngẫu nhiên theo ADR 0012 → reviewer duyệt mẫu → kết quả lô.

### 8.4 A4 Tác vụ AI (`/admin/ai-jobs`)
Danh sách tác vụ sinh nội dung/TTS/QA: trạng thái, model, version template, số mục, tỷ lệ qua validator, thời gian. Nút tạm dừng, chạy lại. Công tắc tổng `AI_FEATURES_ENABLED`.

### 8.5 A5 Nhật ký kiểm toán (`/admin/audit`)
Lọc theo actor, action, khoảng thời gian; chỉ ID kỹ thuật; xuất CSV.

### 8.6 A6 Vận hành (`/admin/ops`)
Độ dài queue, technical failure rate, latency P50/P95 theo model ASR, trạng thái dịch vụ (API, worker, speech, AI, Redis, storage). Không dữ liệu trẻ.

## 9. Kiểm thử giao diện (bắt buộc)

| Kiểm thử | Công cụ | Tiêu chí đạt |
|---|---|---|
| Reducer RecordButton | node:test | Phủ mọi state/event ở §4.2, kể cả retry giữ idempotency key |
| Map `feedbackCode`/`errorCode` → câu | node:test | Phủ đủ enum trong contracts; TARGET_MATCHED và NOT_MATCHED cho **cùng** câu và mascot ở chế độ trẻ |
| Từ cấm | Script quét chuỗi web/mobile/notification/AI template | 0 vi phạm |
| Tương phản | Script tính tỷ lệ từ token | Mọi cặp chữ/nền ≥ 4.5:1 (chữ lớn ≥ 3:1) |
| axe-core | `@axe-core/playwright` | 0 lỗi critical/serious trên mọi màn web |
| So ảnh | playwright-core + pixelmatch | 390 px và 1320 px, light/dark, dữ liệu tổng hợp; chênh ≤ 0.1% điểm ảnh |
| Giảm chuyển động | Playwright `reducedMotion: 'reduce'` | Không còn animation lặp |
| Bàn phím | Playwright | Đi hết luồng chính chỉ bằng bàn phím; focus luôn thấy |
| Chế độ trẻ | Test render | PICTURE_NAMING không có chữ đáp án; ParentGate chặn chạm thường |
| Native thủ công | Checklist có video, giọng người lớn | Animation mượt khi ghi âm; haptic; nhắc nhở không tên trẻ; vào nền thì dừng ghi |

Ảnh chụp giao diện là bằng chứng giao diện, **không** phải bằng chứng usability với trẻ.

## 10. Mockup định hướng

Ảnh do AI tạo, chỉ để định hướng bố cục và phong cách. Chữ trong ảnh là chữ giữ chỗ, có lỗi chính tả. Đọc các lỗi ghi chú dưới đây trước khi làm theo.

| Ảnh | Đúng hướng | Lỗi trong ảnh, không làm theo |
|---|---|---|
| [child-practice](mockups/child-practice.jpg) | Mascot, StepDots, thẻ hình, nút ghi âm có vòng sóng | Hiện chữ "Con mèo" ở bài đọc tên hình |
| [session-complete](mockups/session-complete.jpg) | Ăn mừng hoàn thành phiên, sticker bay vào album | — |
| [onboarding-consent](mockups/onboarding-consent.jpg) | 3 thẻ mở rộng, checkbox không tích sẵn, nút bị khóa | "Bước 3 of 5" lẫn tiếng Anh; phải là "Bước 3/5" |
| [guardian-dashboard](mockups/guardian-dashboard.jpg) | Sidebar, heatmap, cột có mẫu số, chip trạng thái | Thẻ gợi ý ghi "giúp cải thiện sự lưu loát" là câu khẳng định hiệu quả bị cấm; nhiều chữ sai |
| [specialist-review](mockups/specialist-review.jpg) | Ba cột, waveform, phím tắt, lý do bắt buộc | Tên model "VN_Child_Speech_v4" là bịa; provenance phải lấy từ dữ liệu thật; chữ trộn Anh-Việt |
| [admin-accounts](mockups/admin-accounts.jpg) | Email che, thiết bị, audit, không dữ liệu trẻ | Thanh địa chỉ trình duyệt là giả |
| [content-studio](mockups/content-studio.jpg) | Tab, bộ lọc, drawer, AIBadge, checklist validator | License hiển thị "Free/Premium" là sai, phải là mã license; AI gợi ý "bông hoa" là đáp án cho "con mèo" (đúng là ví dụ cho thấy vì sao phải có người duyệt) |

## 11. Ngân sách độ dài trang & Kiến trúc Khung ứng dụng (Layout V16 — `G-L1`…`G-L10`)

- **Nguyên tắc cốt lõi**: Chỉ duy nhất `/about` được thiết kế là trang giới thiệu dài kể chuyện (`6.0–9.0` màn ở `1440×900`, `<= 10.0` ở `1024×768`, `<= 18.0` ở `390×844`) kèm mục lục dính `position: sticky` (`>= 6` liên kết `#anchor`) và chương `#phap-ly` đối chiếu 6 đạo luật Việt Nam (`91/2025/QH15`, `356/2025/NĐ-CP`, `102/2016/QH13`, `24/2018/QH14`, `116/2025/QH15`, `134/2025/QH15`). Mọi trang còn lại tuân thủ ngân sách độ dài nghiêm ngặt đo trên Google Chrome thật (`reducedMotion: 'reduce'`):
  - `/` (Trang chủ khách): `<= 2.2` màn (`1440×900`), `<= 2.6` (`1024×768`), `<= 4.5` (`390×844`), thẻ truy cập tab *Dùng thử demo / Đăng nhập / Tạo tài khoản* nằm ngay cột phải của Hero.
  - `/library` (Kho giọng mẫu): bố cục 2 cột `[Sidebar bộ lọc dính 256px | Lưới 12 thẻ/trang]` có phân trang (`PAGE_SIZE = 12`), chip chủ đề `white-space: nowrap` (`height <= 48px`), tổng trang `<= 2.5` màn (`1440`), `<= 2.8` (`1024`), `<= 5.0` (`390`).
  - `/defense-demo`: thanh telemetry 1 dòng + chuyển đổi tab *Kịch bản 8 bước* / *Pipeline Kỹ thuật*, tổng trang `<= 1.6` màn (`1440`), `<= 1.8` (`1024`), `<= 3.5` (`390`).
  - **Mega Footer 4 cột**: hiển thị trên toàn bộ bề mặt khách (`/`, `/about`, `/library`, `/defense-demo`) với 4 cột (*Sản phẩm*, *Dành cho*, *Minh bạch AI & Dữ liệu*, *Pháp lý Việt Nam* đủ 6 mã luật).
  - **Bề mặt trẻ em ("1 việc = 1 màn")**: màn luyện nói (`overview`/`focus`) đạt `<= 1.05` màn trên desktop (`1440` & `1024`) và `<= 1.25` trên mobile (`390`), cả thẻ tranh bài học và nút thu âm `.record-orb` đều nằm trọn trong khung nhìn đầu tiên (`scrollY = 0`); thanh điều hướng `.child-experience-dock` nằm trên luồng trang ở desktop (`>= 1024px`) và cố định dưới đáy ở mobile (`< 1024px`) với `overlapArea = 0`.
  - **Không gian người lớn (`/workspace/*`)**: tắt hoàn toàn chế độ `showAll` mặc định; phân khu mặc định `overview` hiển thị **Summary Dashboard 1 màn** (`<= 1.35` màn ở `1440`, `<= 1.55` ở `1024`, `<= 2.55` ở `390`, kèm nút phụ *"Xem dạng in / tổng hợp đầy đủ"* khi người dùng chủ động bật); từng phân khu chuyên biệt (`report`, `plan`, `assigned`, `review`, `queue`) đạt `<= 2.05` màn (`1440`), `<= 2.35` (`1024`), `<= 3.55` (`390`).

## 12. Cập nhật V17–V19: Giao diện 4 Bề mặt AI Cục bộ, Nhãn Luật `134/2025/QH15` & Điều hướng Mobile 10k
- **Hiển thị minh bạch AI (`ui-spec.md` §2 & Luật `134/2025/QH15`)**: Mọi kết quả sinh bởi AI cục bộ (`WeeklySummaryBox` tại Guardian Report, `admin.catalog.ai-draft-results` trong `admin.catalog.create-details`, `workspace.cmdk.ai-answer` trong bảng lệnh `Ctrl+K`, và `library.smart-filter.notice` khi xác thực trên `/library`) bắt buộc hiển thị rõ nhãn **`"Do AI tạo"`** kèm cảnh báo **`"Có thể chưa chính xác"`**, không truyền PII trẻ em (`childId`, `nickname`, `email`, `transcript`, `audio`, `assentGrantedAt`), dùng ngôn ngữ phi lâm sàng sạch từ cấm (`0` chữ `%`).
- **Tương phản Dark Mode & Khả năng cuộn trên Điện thoại**: Huy hiệu `.status` sử dụng cặp màu nền/chữ tương phản cao riêng dưới `[data-theme="adult-dark"]` (`>= 4.5:1` AA); hộp thoại `Ctrl+K` (`.cmdk-backdrop` / `.cmdk-dialog`) hỗ trợ cuộn dọc an toàn ở độ phân giải nhỏ (`375×667`, `360×800`).
- **Điều khiển Học liệu Mobile (`apps/mobile/App.tsx`)**: Sắp xếp sư phạm (`Từ đơn` → `Cụm từ` → `Câu ngắn`), chip lọc đơn vị (`unit-chip-ALL|WORD|PHRASE|SENTENCE`), thanh bước/xáo bài (`mobile-deck-prev`, `mobile-deck-shuffle`, `mobile-deck-order`, `mobile-deck-next`), chỉ báo vị trí (`Bài X/Y`), giới hạn 6 thẻ chọn nhanh và đặt lại sạch khi đổi hồ sơ hoặc chọn từ gợi ý.
