# Đề xuất giao diện cao cấp và quản lý tài khoản đầy đủ

Lập ngày 23/10/2026 bởi phiên review (Antigravity thứ hai). Đây là **đề xuất**, bổ sung cho [feature-expansion-proposal.md](feature-expansion-proposal.md). Chưa có gì được đưa vào backlog. Người dùng chốt gói nào thì integrator mới cập nhật [backlog.md](backlog.md), contracts và schema.

Mục tiêu người dùng đặt ra: giao diện động, chi tiết như các app thật trên thị trường, có quản lý tài khoản, "hội tụ đầy đủ".

## 0. Cảnh báo phạm vi (đọc trước)

> [!IMPORTANT]
> Ba điểm sau mâu thuẫn hoặc có rủi ro với tài liệu nguồn chuẩn. Cần người dùng chốt và ghi ADR trước khi làm.

1. **Gamification.** [Đề cương v2 §2](../proposal/SpeakUp_Kids_Proposal_v2.md) ghi rõ "không làm badges/streak". Nhiều app thị trường dùng streak, huy hiệu, bảng xếp hạng. Đề xuất này **không** đưa streak/huy hiệu/xếp hạng vào. Thay vào đó là hiệu ứng khích lệ **nỗ lực** khi trẻ hoàn thành phiên, không phụ thuộc kết quả khớp (xem §2). Muốn thêm streak thì phải sửa đề cương và ghi change log trong [gap-analysis.md](../proposal/gap-analysis.md).
2. **App tham chiếu.** Một số app luyện phát âm phổ biến hiển thị điểm hoặc phần trăm phát âm. SpeakUp Kids **cấm** điều này (AGENTS.md §1). Chỉ học cách làm giao diện và chuyển động, không học cách chấm điểm.
3. **Thời gian.** Toàn bộ đề xuất này ước khoảng 35–50 ngày công, vượt quỹ thời gian còn lại của [completion-plan.md](completion-plan.md) (10 tuần, phần lớn đã dành cho iOS, privacy, benchmark). Vì vậy §8 chia thành gói **Lõi** và gói **Mở rộng**.

## 1. Hiện trạng có bằng chứng

| Hạng mục | Hiện trạng | Bằng chứng |
|---|---|---|
| Web | 2 trang lớn, gom nhiều chức năng | `apps/web/app/page.tsx` (22 KB), `apps/web/app/workspace/page.tsx` (17 KB), một file `style.css` |
| Mobile | Một màn hình chính trong `App.tsx`, chưa có điều hướng nhiều màn | `apps/mobile/src/app/index.tsx` 37 byte; `apps/mobile/App.tsx` |
| Thư viện chuyển động | Đã có `react-native-reanimated` 4.5.1 | `apps/mobile/package.json` |
| Font | Nunito và Literata, license OFL đã kèm | `apps/web/app/fonts/` |
| Vai trò | Chỉ có `PARENT` và `SPECIALIST` trong code; **không có `ADMIN`** | `apps/api/src/platform.ts:76`; `schema.prisma` `role String @default("PARENT")` |
| Đăng ký | Chỉ tạo phụ huynh. Specialist "chỉ được cấu hình local bởi người quản trị", chưa có giao diện quản trị | `apps/api/src/http.ts:35–45`; `workspace/page.tsx:135` |
| Token | JWT HS256 hết hạn sau 1 giờ, không có refresh, không thu hồi được | `apps/api/src/security.ts:19–21` |
| Lưu đăng nhập | Web và mobile **cố ý** không lưu token; mở lại phải đăng nhập | `workspace/page.tsx:149`; `App.tsx:116` |
| Tài khoản | Không có đổi mật khẩu, quên mật khẩu, đăng xuất mọi thiết bị, khóa tài khoản, xóa tài khoản | Danh sách route trong `apps/api/src/http.ts` |
| Chống dò mật khẩu | Chưa thấy giới hạn số lần đăng nhập | Không có kết quả khi tìm `throttl`/`rateLimit` trong `apps/api` (cần xác minh thêm ở tầng proxy, nếu có) |

## 2. Nguyên tắc thiết kế

- **Hai chế độ tách biệt:**
  - *Chế độ trẻ*: sáng, ấm, hình lớn, ít chữ, giọng mẫu, nút to. Không có số, không có thời gian đếm ngược gây áp lực.
  - *Chế độ người lớn*: chi tiết, có dark mode, biểu đồ luôn ghi mẫu số, timezone và rule version.
- **Khích lệ nỗ lực, không khích lệ "đúng":** hiệu ứng ăn mừng chạy khi trẻ **hoàn thành phiên** hoặc **đã nói xong một lượt**, không chạy theo `TARGET_MATCHED`. Như vậy trẻ không học được rằng hệ thống đang chấm mình.
- **Lỗi kỹ thuật có giao diện riêng:** mascot "micro hơi nhỏ, mình thử lại nhé", không dùng màu đỏ hay âm báo sai.
- **Không dark pattern:** không đếm ngược giả, không "bạn sắp mất chuỗi ngày", không thông báo gây áp lực.
- **Riêng tư theo thiết kế:**
  - avatar trẻ chọn từ bộ hình có sẵn, **không** chụp hoặc tải ảnh trẻ;
  - thông báo trên màn hình khóa không ghi tên trẻ;
  - không dùng camera hay filter khuôn mặt.
- **Chuyển động có kiểm soát:** tôn trọng `prefers-reduced-motion` (web) và Reduce Motion (iOS/Android); animation dài tối đa khoảng 400 ms; không nhấp nháy quá 3 lần/giây.

## 3. Design system

| Thành phần | Nội dung |
|---|---|
| Token | Màu HSL theo vai trò (`--surface`, `--accent-child`, `--accent-adult`, `--danger-tech`), spacing 4/8, radius, elevation, z-index. Dùng chung tên token cho web (CSS variables) và mobile (`styles.ts`) |
| Theme | Child light; Adult light; Adult dark. Đạt tương phản WCAG AA |
| Typography | Nunito cho giao diện, Literata cho nội dung đọc dài. Thang cỡ chữ tôn trọng Dynamic Type/font scale |
| Component | Button (primary/secondary/ghost/danger), Card, Chip trạng thái, Toast, Modal/Sheet, Tabs, DataTable, EmptyState, Skeleton, Avatar preset, AudioPlayer có waveform, RecordButton |
| Mascot | Một nhân vật với 5 trạng thái: chào, đang nghe, đang suy nghĩ (queue/processing), vui (hoàn thành), cần người lớn. Asset tự tạo, ghi provenance và license trong manifest |
| Motion | Web: CSS transition + View Transitions API khi chuyển trang. Mobile: Reanimated 4 (shared value, layout animation). Bảng thời lượng/easing chuẩn |
| Âm thanh và rung | Tiếng "tách" nhẹ khi bắt đầu/kết thúc ghi âm; rung nhẹ khi nhấn nút ghi (mobile). Có công tắc tắt |

**RecordButton là một state machine thuần**, ánh xạ 1-1 với trạng thái hiện có: idle → requesting-permission → recording (vòng sóng theo mức âm) → uploading (vòng tiến độ) → queued/processing (mascot suy nghĩ) → feedback (theo `feedbackCode`) hoặc technical-error. Viết reducer thuần để unit test được, UI chỉ đọc state.

## 4. Tính năng theo khu vực

### 4.1 Trẻ (mobile và chế độ trẻ trên web)
- Màn luyện có thẻ hình lớn, nút ghi âm phát sáng có vòng sóng theo mức âm thật, nút "Nghe mẫu".
- **Lưu ý PICTURE_NAMING:** không hiện chữ đáp án dưới hình, nếu không bài tập thành đọc chữ. Chỉ LISTEN_REPEAT mới hiện hoặc đọc mẫu.
- Thanh tiến trình theo **bước trong phiên** (ví dụ 3/5 bài), không theo điểm.
- Màn kết thúc phiên: mascot vui và hiệu ứng nhẹ, câu trung tính "Hôm nay mình luyện xong rồi!".
- **Khóa chế độ trẻ + cổng phụ huynh:** muốn thoát ra cài đặt phải nhấn giữ 3 giây hoặc giải phép tính đơn giản, để trẻ không vô tình vào phần người lớn.
- Chọn hồ sơ bằng avatar preset khi một guardian có nhiều trẻ.

### 4.2 Người giám hộ
- **Onboarding 5 bước:** tạo tài khoản → tạo hồ sơ trẻ (biệt danh, nhóm tuổi, avatar) → màn consent giải thích rõ (dữ liệu nào, giữ bao lâu, thu hồi thế nào) → kiểm tra micro → bài đầu tiên.
- **Dashboard:** lịch hoạt động dạng heatmap (số phiên/ngày, không phải điểm), thẻ "phiên theo lịch tuần này", danh sách phiên gần đây với chip trạng thái, thẻ gợi ý kèm lý do lấy từ recommendation-v1.
- **Trung tâm consent:** xem version đã đồng ý, lịch sử cấp/thu hồi, nút thu hồi có giải thích hậu quả.
- **Lịch luyện và nhắc nhở:** đặt lịch (A1 trong đề xuất trước). Nhắc bằng **thông báo cục bộ** trên máy, không dùng push server.
- **Lịch sử:** timeline phiên; nghe lại audio của chính con mình qua API có kiểm quyền.
- **Mời chuyên viên bằng mã:** guardian tạo mã mời dùng một lần, có hạn; chuyên viên nhập mã để nhận assignment. Thay cho việc nhập UUID specialist như hiện tại (`PUT children/:id/assignments/:specialistId`).
- Xuất dữ liệu (C3) và xóa hồ sơ trẻ với màn xác nhận hai bước.

### 4.3 Chuyên viên
- Dashboard caseload: danh sách trẻ được gán `ACTIVE`, số lượt cần review.
- **Hàng đợi review:** trình phát audio có waveform, phím tắt (Space phát/dừng, 1/2/3 chọn quyết định, Enter lưu), lọc theo trẻ/bài/ngày.
- Command palette (Ctrl+K) để chuyển hồ sơ hoặc bài nhanh.
- Chỉnh kế hoạch luyện bằng kéo thả, ghim bài, bắt buộc nhập lý do (R-09).
- **Không** có trường "chẩn đoán", "mức độ rối loạn" hay ghi chú lâm sàng tự do.

### 4.4 Quản trị (vai trò mới `ADMIN`)
- **Quản lý tài khoản:**
  - danh sách người dùng, email che một phần, lọc theo vai trò/trạng thái;
  - khóa/mở khóa, thu hồi mọi phiên đăng nhập;
  - cấp mã đặt lại mật khẩu dùng một lần;
  - mời chuyên viên (tạo lời mời, chuyên viên tự đặt mật khẩu).
- Content studio (A2): duyệt bài, media, license.
- Xem audit log (A4), lọc theo actor/action/thời gian.
- Bảng vận hành kỹ thuật (C2).
- **Ràng buộc từ đề cương §3:** admin **không** xem hồ sơ trẻ, audio hay transcript chỉ vì là admin. Mọi màn admin chỉ có ID kỹ thuật và số đếm.

### 4.5 Tài khoản và bảo mật chung

| Tính năng | Ghi chú thiết kế | Cần quyết định |
|---|---|---|
| Hồ sơ người dùng | Tên hiển thị, ngôn ngữ, theme, giảm chuyển động | — |
| Đổi mật khẩu | Yêu cầu mật khẩu cũ; thu hồi các phiên khác | — |
| Quên mật khẩu | Không có dịch vụ email (không mua dịch vụ). Phương án: admin cấp mã một lần, lưu dạng hash, hết hạn 15 phút | Có/không dùng SMTP local chỉ cho dev |
| Refresh token xoay vòng | Access 15 phút + refresh 7 ngày lưu hash trong DB; phát hiện dùng lại refresh cũ → thu hồi cả chuỗi | Thời hạn cụ thể |
| Danh sách thiết bị | Mỗi refresh session có nhãn thiết bị và thời điểm dùng gần nhất; đăng xuất từng thiết bị hoặc tất cả | — |
| Khóa tài khoản | `status=LOCKED` có hiệu lực ngay ở request kế tiếp nhờ `tokenVersion` | — |
| Chống dò mật khẩu | Giới hạn theo email + IP bằng Redis có sẵn; khóa tạm có backoff; thông báo lỗi chung chung | Ngưỡng |
| 2FA TOTP | Bắt buộc cho ADMIN, tùy chọn cho SPECIALIST; mã khôi phục; secret mã hóa khi lưu | Có làm không |
| Ghi nhớ đăng nhập trên mobile | Lưu refresh token trong SecureStore/Keychain. **Mâu thuẫn** với lựa chọn hiện tại "không lưu token" | Cần ADR đánh đổi tiện dụng và rủi ro |
| Xóa tài khoản | Guardian xóa → chạy luồng xóa hồ sơ trẻ hiện có (tombstone, epoch) trước, rồi xóa user | Thời gian ân hạn |
| Đồng giám hộ | Đề cương §3: thay đổi mô hình quyền, không tự suy diễn | Nằm ngoài gói, chỉ làm khi có ADR |

### 4.6 Thông báo và trải nghiệm chung
- Trung tâm thông báo trong app: được gán chuyên viên, có review mới, lịch tuần.
- Thông báo cục bộ (mobile) cho lịch luyện, nội dung không chứa tên trẻ.
- Skeleton khi tải; optimistic UI cho thao tác an toàn (đổi theme, đánh dấu đã đọc), **không** optimistic cho consent/xóa/review.
- Banner mất mạng, tự thử lại với backoff, giữ nguyên idempotency key khi gửi lại.
- Bảng ánh xạ `errorCode` → câu thân thiện tiếng Việt, đặt tập trung một chỗ (mobile đã có `messages.ts`).
- Responsive: 390 px (điện thoại) và 1320 px (desktop), khớp viewport mà smoke test hiện dùng.

## 5. Thay đổi dữ liệu và contract (integrator sở hữu)

Mọi migration chỉ **thêm**, không đổi tên hay xóa cột, không `migrate reset`.

| Thay đổi | Mục đích |
|---|---|
| `User`: `status`, `displayName`, `tokenVersion`, `lastLoginAt`, `totpSecretEnc?`, `preferences Json` | Khóa tài khoản, thu hồi token, hồ sơ, 2FA |
| Vai trò `ADMIN` | Quản trị; cập nhật mọi chỗ đang kiểm `['PARENT','SPECIALIST']` |
| `RefreshSession` (userId, tokenHash, familyId, deviceLabel, lastUsedAt, revokedAt) | Refresh xoay vòng, danh sách thiết bị |
| `Invitation` (kind, codeHash, createdBy, childId?, expiresAt, usedAt) | Mời chuyên viên, mã gán hồ sơ |
| `PasswordResetCode` (userId, codeHash, expiresAt, usedAt) | Đặt lại mật khẩu không cần email |
| `AuditEvent`, `PracticeSchedule` | Đã nêu ở đề xuất trước (A4, A1) |
| `Notification` (userId, kind, refId, readAt) | Trung tâm thông báo; không chứa nội dung trẻ |

Contract cần thêm khoảng 20–25 operation OpenAPI. Lỗi mới: `ACCOUNT_LOCKED`, `INVITATION_EXPIRED`, `INVITATION_USED`, `REFRESH_REUSED`, `TOTP_REQUIRED`, `RATE_LIMITED`.

## 6. Dependency cần người dùng duyệt

Integrator khóa version. Với mobile phải dùng `npx expo install` để lấy bản tương thích SDK 57 (cần xác minh từng gói).

| Gói | Dùng cho | Ghi chú |
|---|---|---|
| `expo-haptics` | Rung nhẹ khi ghi âm | Nhỏ |
| `expo-secure-store` | Lưu refresh token (nếu ADR đồng ý) | Keychain/Keystore |
| `expo-notifications` | Nhắc lịch **cục bộ** | Không dùng Expo push service (dịch vụ ngoài) |
| `react-native-svg` | Mascot, biểu đồ, waveform | Cần xác minh đã có sẵn gián tiếp hay chưa |
| `lottie-react-native` **hoặc** Rive | Animation mascot | Chọn một; asset tự tạo |
| `otplib` | TOTP | Chỉ khi chọn làm 2FA |
| `@axe-core/playwright`, `pixelmatch` + `pngjs` | Kiểm thử trợ năng và so ảnh giao diện | Dev dependency |

Web không cần thư viện biểu đồ: heatmap và cột vẽ bằng SVG tự viết sẽ nhẹ và dễ kiểm soát nội dung hiển thị.

## 7. Kế hoạch kiểm thử

### 7.1 Tài khoản và bảo mật (HTTP + PostgreSQL/Redis thật, viết test RED trước)
- Đăng nhập sai N lần → `RATE_LIMITED`; hết thời gian khóa thì đăng nhập lại được; thông báo lỗi không tiết lộ email có tồn tại hay không.
- Refresh hợp lệ → cặp token mới; dùng lại refresh cũ → `REFRESH_REUSED` và cả family bị thu hồi.
- Khóa tài khoản khi người dùng đang có access token → request kế tiếp trả 401/423.
- Đổi mật khẩu → các thiết bị khác bị đăng xuất.
- Mã mời và mã đặt lại: dùng một lần, hết hạn, chỉ lưu hash, hai request đồng thời chỉ một cái thắng (khóa dòng).
- **Ma trận quyền** cho mọi route mới × 7 vai trò (thêm ADMIN): admin gọi route dữ liệu trẻ → 403/404.
- TOTP: lệch thời gian ±1 bước; mã khôi phục dùng một lần.
- Audit: mỗi thao tác tài khoản sinh đúng một `AuditEvent`, không chứa mật khẩu, mã hay token.
- Quét log: không có mật khẩu, mã reset, refresh token.

### 7.2 Giao diện
- **Unit:** reducer RecordButton đủ mọi chuyển trạng thái, kể cả technical-error → retry giữ idempotency key; bộ ánh xạ `errorCode` → câu hiển thị phủ đủ enum trong contracts.
- **So ảnh giao diện:** playwright-core chụp các màn chính ở 390 px và 1320 px, cả light/dark, so với ảnh chuẩn bằng pixelmatch với ngưỡng nhỏ. Ảnh chuẩn chỉ chứa dữ liệu tổng hợp.
- **Trợ năng:** axe-core không còn lỗi critical/serious; điều hướng hoàn toàn bằng bàn phím; focus ring hiển thị rõ.
- **Giảm chuyển động:** bật `prefers-reduced-motion` → không còn animation lặp.
- **Kiểm tra từ cấm:** quét chuỗi web/mobile/notification, không có `%` cạnh "phát âm", không có "chẩn đoán", "điều trị", "kém", "yếu".
- **Chế độ trẻ:** PICTURE_NAMING không render chữ đáp án; cổng phụ huynh chặn được thao tác chạm thường.
- **Native (thủ công, giọng người lớn):** animation mượt khi ghi âm trên máy thật; haptic; thông báo cục bộ hiển thị đúng giờ và không có tên trẻ; ứng dụng chạy nền thì ghi âm dừng (luật R-11 hiện có).
- Phân loại bằng chứng giữ đúng 4 loại. Ảnh chụp giao diện không phải bằng chứng usability với trẻ.

## 8. Gói triển khai và ước lượng

Ước lượng theo quy ước của backlog: effort giả định, không phải cam kết lịch.

| Gói | Nội dung | Ngày công |
|---|---|---|
| **U1 Lõi: Design system** | Token, theme, component cơ bản, mascot tĩnh, RecordButton state machine, tách `page.tsx`/`App.tsx` thành màn nhỏ, điều hướng expo-router | 6–8 |
| **U2 Lõi: Tài khoản thiết yếu** | Vai trò ADMIN, refresh xoay vòng, đăng xuất mọi thiết bị, đổi mật khẩu, khóa tài khoản, giới hạn đăng nhập, mời chuyên viên bằng mã, admin cấp mã reset, audit | 7–9 |
| **U3 Lõi: Màn hình chính** | Onboarding, dashboard guardian, chế độ trẻ + cổng phụ huynh, hàng đợi review cho chuyên viên, màn admin tài khoản | 8–10 |
| U4 Mở rộng: Chuyển động | Animation mascot (Lottie/Rive), View Transitions, haptic, âm thanh | 3–4 |
| U5 Mở rộng: Thông báo | Trung tâm thông báo, nhắc lịch cục bộ | 3–4 |
| U6 Mở rộng: Bảo mật nâng cao | 2FA TOTP, danh sách thiết bị chi tiết, xóa tài khoản có ân hạn | 4–5 |
| U7 Mở rộng: Chuyên viên nâng cao | Command palette, kéo thả plan, phím tắt | 2–3 |
| Kiểm thử giao diện | So ảnh, axe, từ cấm, reducer | 2–3 (chia vào từng gói) |

- **Gói Lõi (U1–U3): khoảng 21–27 ngày công.** Đề xuất chèn vào P2–P3, đổi lại phải thu hẹp B2/C2/C3 của đề xuất trước.
- **Gói Mở rộng (U4–U7): khoảng 12–16 ngày công.** Chỉ làm khi P4 benchmark đã có kết quả.
- Nếu muốn làm cả hai gói mà vẫn giữ iOS, privacy và benchmark, nên **kéo dài kế hoạch thêm 3–4 tuần**. Khi thiếu giờ, cắt Mở rộng trước, không cắt consent, integrity hay evidence.

Thứ tự bắt buộc: U1 trước U3 (màn hình dùng component chung); U2 trước màn admin; dependency phải được duyệt trước U4/U5/U6.

## 9. Mockup định hướng

Ảnh do AI tạo, **chỉ để định hướng bố cục và phong cách**. Chữ trong ảnh là chữ giữ chỗ, nhiều chỗ sai chính tả. Không sao chép nội dung chữ.

- [Màn luyện của trẻ](../design/mockups/child-practice.jpg). **Lỗi cần tránh khi làm thật:** ảnh hiện chữ "Con mèo" dưới hình. Bài PICTURE_NAMING không được hiện đáp án.
- [Dashboard người giám hộ (dark mode)](../design/mockups/guardian-dashboard.jpg). **Lỗi cần tránh:** thẻ gợi ý trong ảnh ghi "giúp cải thiện sự lưu loát", là câu khẳng định hiệu quả bị cấm. Lý do thật phải lấy từ recommendation-v1 (số quan sát, cửa sổ, rule version).
- [Quản trị tài khoản](../design/mockups/admin-accounts.jpg). Đúng hướng: email che một phần, có danh sách thiết bị và audit; không có dữ liệu trẻ.

## 10. Câu hỏi cần người dùng chốt

1. Làm gói Lõi, gói Lõi + Mở rộng, hay chọn từng mục U1…U7?
2. Có kéo dài kế hoạch thêm 3–4 tuần không, hay cắt bớt mục ở đề xuất trước?
3. Giữ nguyên "không badges/streak" theo đề cương, hay muốn sửa đề cương (phải có change log)?
4. Mobile có ghi nhớ đăng nhập (SecureStore) không? Cần ADR.
5. Có làm 2FA TOTP không? Bắt buộc cho ADMIN?
6. Quên mật khẩu: chỉ admin cấp mã, hay thêm SMTP local cho dev?
7. Duyệt danh sách dependency ở §6.

## 11. Prompt mẫu cho agent thực thi (dùng sau khi chốt)

````text
# NHIỆM VỤ: TRIỂN KHAI GÓI <U1|U2|U3…> THEO docs/plan/premium-ux-account-proposal.md

Điều kiện tiên quyết:
- Findings P0/P1 trong docs/reviews/2026-10-23-uncommitted-changes-review.md đã đóng.
- Người dùng đã chốt câu hỏi §10 liên quan gói này; integrator đã thêm task vào backlog
  và đã duyệt/khóa dependency cần thiết; ADR liên quan đã ghi.

Đọc trước: AGENTS.md, apps/mobile/AGENTS.md, apps/web/AGENTS.md, docs/handoff.md,
file đề xuất (§2 nguyên tắc, §3 design system, mục của gói), docs/contracts/integration.md,
apps/api/prisma/schema.prisma.

Quy trình:
1. U1 làm trước mọi màn hình. Tách file lớn thành màn/component nhỏ, KHÔNG đổi hành vi:
   chạy toàn bộ test hiện có trước và sau khi tách để chứng minh không hồi quy.
2. Với U2: viết test HTTP RED cho từng case ở §7.1 trước. Integrator thêm migration additive.
   Mọi ghi dữ liệu tài khoản/hồ sơ dưới khóa dòng. Mã/token chỉ lưu hash. Không log secret.
3. Với U3: dùng component của U1; mỗi màn có trạng thái loading/empty/error/offline.
   PICTURE_NAMING không hiện đáp án. Hiệu ứng ăn mừng gắn với hoàn thành phiên, không gắn TARGET_MATCHED.
4. Chạy: npm test, npm run typecheck, npm run typecheck:mobile, npm run test:mobile,
   các smoke web liên quan, npm run validate:docs, npm run check:prepush.
5. Chụp ảnh giao diện 390px và 1320px với dữ liệu tổng hợp, lưu vào docs/evidence (không ghi đè ảnh cũ).
6. Ghi evidence JSON (command, exitCode, loại bằng chứng, phạm vi chưa kiểm).
   Cập nhật backlog, traceability, handoff bằng tiếng Việt có dấu.

Cấm: % phát âm, điểm, sao, xếp hạng, streak/huy hiệu (trừ khi đề cương đã được sửa),
từ ngữ chẩn đoán/điều trị, ảnh/camera trẻ, tên trẻ trong thông báo màn hình khóa,
admin đọc dữ liệu trẻ, push service bên ngoài, cài tool cấp máy, ghi đè file agent khác vừa sửa.
Báo cáo theo FORMAT BÁO CÁO trong docs/agents/completion-prompts.md.
````
