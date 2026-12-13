# 0016. Ngôn ngữ thị giác v2 ("SpeakUp Pop" & Clean Bento): Pop Sticker cho bề mặt Khách/Trẻ và Clean Bento cho Không gian Người lớn

- **Trạng thái**: Đã chấp nhận (Accepted — phê duyệt ngày `2026-11-04` trong `20261104-ui-pop-v14`)
- **Ngày**: `2026-11-04`
- **Liên kết**: `AGENTS.md`, [ui-spec.md](../design/ui-spec.md), [0010-effort-sticker-album.md](0010-effort-sticker-album.md), [0014-vps-demo-deployment-and-smtp.md](0014-vps-demo-deployment-and-smtp.md), [0015-speech-games-reward-layer.md](0015-speech-games-reward-layer.md)

---

## 1. Bối cảnh

Sau các vòng hoàn thiện kỹ thuật và kiểm toán (`V9`–`V13`), ứng dụng Web (`apps/web`) đã đạt toàn bộ cổng chức năng, bảo mật và đạo đức trẻ em, nhưng ngôn ngữ thị giác vẫn giữ bảng màu trầm (`--paper: #f7f2e8`, `--accent: #157b68`), kiểu hộp lồng hộp 3–4 tầng, nút ghi âm dạng viên thuốc vàng nhạt và biểu tượng emoji từ phiên bản `V5`. Điều này gây ra 4 hạn chế lớn:

1. **Lệch đặc tả [ui-spec.md](../design/ui-spec.md) §1.3 và §4.2**: Bề mặt trẻ chưa dùng nền gradient đào → oải hương (`24 100% 94%` → `260 80% 95%`, `165deg`) và `RecordButton` chưa phải nút tròn `>= 112px` (`120px`) màu coral với icon micro `48px` và 3 vòng đồng tâm theo mức âm lượng (`RMS`).
2. **Mật độ nhận thức cao ở màn đầu `/` và Mobile `390x844`**: Trang chủ khách đặt toàn bộ biểu mẫu đăng nhập và thuật ngữ kỹ thuật (`CC0-1.0`, `RAM trình duyệt`, `RBAC`) ngay màn đầu; màn hình luyện nói của trẻ trên khung nhìn `390x844` dài khoảng `2.000px`.
3. **Thiếu cá tính thị giác hiện đại**: Chưa có hệ thống vi tương tác có lực (`spring`), sticker die-cut, chữ chuyển động (`kinetic typography`), hay phân tách rõ rệt giữa không gian trải nghiệm trẻ thơ và không gian làm việc chuyên môn của người lớn.
4. **Rủi ro khi áp dụng xu hướng mạng xã hội cho trẻ em**: Nhiều hiệu ứng thịnh hành trên các ứng dụng video ngắn (cuộn vô hạn, tự phát nối tiếp, chuỗi ngày liên tiếp, đếm ngược gây áp lực, bảng xếp hạng) vi phạm trực tiếp hướng dẫn của UNICEF, UK ICO AADC và `AGENTS.md` §1, §3.

---

## 2. Quyết định

### 2.1. Kiến trúc thị giác hai chế độ trên cùng một hệ thống token (`SpeakUp Pop` + `Clean Bento`)
- **Bề mặt Khách (`/`, `/about`, `/library`, `/defense-demo`) và Chế độ Trẻ (`/?view=child`, Góc trò chơi `G1/G2`) — Phong cách "SpeakUp Pop" (Pop Sticker / Soft Neo-Brutalism)**:
  - Sử dụng bảng màu kẹo bão hòa kết hợp mực tím than đậm (`--ink: hsl(250 32% 14%)`), viền mực rõ (`--pop-border: 2.5px solid var(--ink)` cho khách, `3px solid var(--ink)` cho trẻ), bóng cứng lệch (`--pop-shadow: 4px 4px 0 var(--ink)`, khi nhấn thu về `--pop-shadow-press: 1px 1px 0 var(--ink)` kèm dịch chuyển `translate(3px, 3px)`).
  - Nền bề mặt trẻ và hero khách tuân thủ [ui-spec.md](../design/ui-spec.md) §1.3: `--bg-child: linear-gradient(165deg, hsl(24 100% 94%) 0%, hsl(260 80% 95%) 100%)` kết hợp các vùng sáng aurora mềm trên phần tử `html` (`min-height: 100%`) để loại bỏ hiện tượng đứt nền ở các trang ngắn.
  - Tiêu đề trưng bày dùng font biến thiên nội bộ **Nunito** ở độ đậm `900–1000`, `letter-spacing: -0.02em`, `line-height: 1.12` (đảm bảo không cắt dấu tiếng Việt hai tầng như `ể, ữ, ợ, ẵ`), không tải thêm font từ mạng ngoài.
  - Biểu mẫu đăng nhập/đăng ký và hộp đăng nhập nhanh sandbox được chuyển vào ngăn kéo (**Sheet** kính mờ có khóa tiêu điểm `focus trap`, phím `Escape` và khôi phục tiêu điểm) để màn đầu `/` tập trung vào 1 thông điệp và 1 CTA chính (`<= 45` từ hiển thị).
    - *Cập nhật kế thừa (Layout V16, [ui-spec.md](../design/ui-spec.md) §11)*: Riêng màn đầu `/` đã chuẩn hóa lại thành đặt thẻ tab *Dùng thử demo / Đăng nhập / Tạo tài khoản* trực tiếp ngay cột phải Hero để rút ngắn thao tác truy cập trong màn hình đầu tiên; thành phần **Sheet** kính mờ tiếp tục được giữ nguyên và áp dụng cho chi tiết âm vị tại `/library` cùng các ngăn kéo phụ trợ khác.
- **Không gian làm việc Người lớn (`/workspace/guardian`, `/workspace/specialist`, `/workspace/admin`) — Phong cách "Clean Bento"**:
  - Giữ bố cục lưới Bento chuyên nghiệp, viền mảnh `1px`, bo góc `md (14px)`, thanh bên `248px` (thu về `72px` ở `md`, chuyển thành thanh điều hướng đáy ở `sm`), chế độ tối `adult-dark` với điểm nhấn teal/violet theo [ui-spec.md](../design/ui-spec.md) §1.3.
  - Toàn bộ mã enum kỹ thuật (`PICTURE_NAMING`, `LISTEN_REPEAT`, `CHOICE_SPEAK`, `VALIDATED`, `REVIEWED`, `SAMPLED`, `DRAFT`, `HUMAN_APPROVED`) bắt buộc ánh xạ sang nhãn tiếng Việt tự nhiên trên giao diện.

### 2.2. Những xu hướng được phép áp dụng và những mẫu thiết kế bị cấm tuyệt đối trên bề mặt trẻ
- **Được phép áp dụng**:
  - Nút ghi âm tròn `120px` màu coral (`--pop-coral`) với hiệu ứng thở `2s` ở trạng thái nghỉ, 3 vòng sóng đồng tâm phản hồi biên độ `RMS` trực tiếp qua DOM ref khi đang thu âm, và vòng sóng loa khi đang phát mẫu (`R-11`).
  - Nhãn dán (`Sticker`) viền trắng die-cut nghiêng nhẹ tất định theo mã định danh (`±6deg`), bay vào album bằng đường cong lò xo `--ease-spring` kèm pháo giấy mềm chạy **đúng 1 lần** (`1200ms`) khi hoàn thành phiên hoặc mở khóa nhãn dán.
  - Thẻ dọc `9:16` cuộn ngang có điểm neo (`Voice Deck`) **chỉ dành cho trang Khách (`/`) và Thư viện (`/library`)**, không dùng trên màn hình luyện nói của trẻ.
- **Bị cấm tuyệt đối trên bề mặt trẻ** (theo UNICEF, UK ICO AADC, ADR 0010, ADR 0015):
  - Cuộn vô hạn (`infinite scroll`), tự động phát nối tiếp không điểm dừng (`autoplay loop`), đếm chuỗi ngày liên tiếp (`streak`/ngọn lửa), đồng hồ đếm ngược gây áp lực thời gian, bảng xếp hạng/so sánh giữa các trẻ, màu đỏ/dấu `X` báo lỗi, hiệu ứng nhấp nháy `> 3 lần/giây`, chấm đỏ thông báo, điểm số hoặc phần trăm (`%`).

### 2.3. Không thêm thư viện ngoài và tách mô-đun CSS
- Giữ nguyên **0 dependency mới** trong `package.json` và `package-lock.json`: toàn bộ hệ thống icon (`>= 30` biểu tượng nét `stroke-width="2"` trong `apps/web/app/_ui/icons.tsx`) và thành phần tương tác (`apps/web/app/_ui/pop-primitives.tsx`) được xây dựng bằng React + CSS chuẩn + Web Animations API.
- Tách tệp `apps/web/app/style.css` thành 8 mô-đun theo miền (`apps/web/app/styles/{tokens,base,primitives,guest,child,games,adult,pages}.css`), duy trì kiểm tra tự động `0 !important`, `1 :root` và `100%` đồng bộ class JSX ↔ CSS trong `apps/web/test/ui-regression.test.ts`.

---

## 3. Hệ quả

- **Tích cực**: Giao diện đạt cá tính thị giác hiện đại, rõ nét ngay từ 3 giây đầu tiên, đồng bộ hoàn toàn với [ui-spec.md](../design/ui-spec.md) §1.3 và §4.2, có thể kiểm chứng khách quan qua 11 cổng định lượng DOM (`G-V1..G-V11`) mà không phát sinh rủi ro phụ thuộc phần mềm hay vi phạm đạo đức trẻ em.
- **Giới hạn**: Các hiệu ứng CSS hiện đại như `animation-timeline: view()` và `document.startViewTransition` được bọc trong điều kiện kiểm tra tính năng (`@supports` / feature detection) và tự động tắt hoàn toàn khi người dùng bật `prefers-reduced-motion: reduce`.

