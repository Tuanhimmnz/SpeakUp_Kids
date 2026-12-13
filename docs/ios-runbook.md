# Sổ tay vận hành iOS: Build CI, Sideloadly và Kết nối Backend nội bộ (`G3-03`)

Tài liệu này hướng dẫn người lớn (phụ huynh/nhóm đồ án) lấy bản build `.ipa` không ký từ GitHub Actions (theo [0007-github-private-ios-ci.md](adr/0007-github-private-ios-ci.md) và [0008-ios-lan-networking.md](adr/0008-ios-lan-networking.md)), ký cá nhân bằng Apple ID miễn phí qua **Sideloadly** trên Windows, và kết nối iPhone thật với máy chủ SpeakUp Kids chạy trong mạng LAN nội bộ.

> [!IMPORTANT]
> Hệ thống chỉ phục vụ kiểm thử đồ án với **hồ sơ tổng hợp (synthetic)** và **giọng người lớn**. Tuyệt đối không thu thập hoặc tải lên giọng nói trẻ em thật, không đưa Apple ID hay chứng chỉ vào kho mã nguồn.

---

## 1. Kiểm tra trước trên máy Windows (trước khi chạy CI)
Để tránh tốn phút chạy macOS trên GitHub Actions (hệ số 10x), luôn chạy kiểm tra local tại thư mục gốc dự án trước khi đẩy code hoặc kích hoạt workflow:

```powershell
npm run typecheck:mobile
npm run test:mobile
npm run lint --workspace @speakup/mobile
npm run check:prepush
```

> [!WARNING]
> Thư mục `apps/mobile/ios` nếu sinh tạm khi thử `expo prebuild` trên máy local thì phải xóa trước khi commit; script `check:prepush` sẽ chặn nếu còn `apps/mobile/ios/` trong working tree.

---

## 2. Chạy workflow GitHub Actions và tải `.ipa` không ký
1. Xác định địa chỉ IPv4 LAN của máy tính Windows đang kết nối cùng mạng Wi-Fi/Hotspot với iPhone:
   ```powershell
   Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)' } | Select-Object InterfaceAlias, IPAddress
   ```
   Ví dụ: `192.168.1.10`.
2. Trên repo GitHub **private**, mở tab **Actions → iOS Unsigned IPA → Run workflow**.
3. Nhập `api_base` khớp với địa chỉ LAN của máy tính:
   - Phương án A (Chính — HTTPS nội bộ với CA cục bộ trong `.local/certs/` tạo bằng `openssl` của Git, không chạy `mkcert -install`): `https://192.168.1.10:4443/v1` (`allow_insecure_lan = 0`)
   - Phương án B (Dự phòng demo — HTTP LAN nội bộ theo [ADR 0008](adr/0008-ios-lan-networking.md)): `http://192.168.1.10:4000/v1` (`allow_insecure_lan = 1`)
4. Sau khi job hoàn tất (khoảng 6–10 phút), tải artifact `SpeakUp-Kids-ios-unsigned` về máy và giải nén lấy:
   - `SpeakUp-Kids-0.4.0-ios-unsigned.ipa`
   - `SpeakUp-Kids-0.4.0-ios-unsigned.ipa.sha256`
5. Kiểm tra mã băm SHA-256 trên Windows khớp với file `.sha256`:
   ```powershell
   Get-FileHash .\SpeakUp-Kids-0.4.0-ios-unsigned.ipa -Algorithm SHA256
   ```

---

## 3. Cài đặt iTunes/iCloud (bản Apple.com) và Sideloadly trên Windows
1. **Cài iTunes và iCloud bản Win32 (không dùng Microsoft Store)**:
   - Nếu máy đang cài iTunes/iCloud từ Microsoft Store, cần gỡ trước vì thiếu driver kết nối USB cho Sideloadly.
   - Tải và cài đặt bản Win32 (64-bit) trực tiếp từ trang hỗ trợ chính thức của Apple (`apple.com`).
2. **Cài đặt Sideloadly**:
   - Tải Sideloadly từ trang chủ chính thức `https://sideloadly.io/` và cài đặt ở chế độ người dùng thông thường.
3. **Kết nối iPhone qua cáp USB**:
   - Cắm cáp kết nối iPhone với máy tính Windows.
   - Mở khóa màn hình iPhone, bấm **Tin cậy (Trust This Computer)** và nhập mật mã thiết bị.
4. **Ký và cài đặt `.ipa`**:
   - Mở Sideloadly, kiểm tra thiết bị iPhone đã hiện trong ô **iDevice**.
   - Nhập địa chỉ **Apple ID miễn phí** của bạn vào ô **Apple account**.
   - Kéo thả file `SpeakUp-Kids-0.4.0-ios-unsigned.ipa` vào biểu tượng IPA.
   - Bấm **Start** và nhập mật khẩu Apple ID + mã xác thực 2 lớp (2FA) nếu đây là lần đầu ký trên máy tính này.
   - Đợi Sideloadly báo `Done.` và biểu tượng **SpeakUp Kids** xuất hiện trên màn hình chính iPhone.

---

## 4. Bật Developer Mode và Tin cậy chứng chỉ trên iPhone (iOS 16+)
1. **Tin cậy hồ sơ nhà phát triển (Trust Profile)**:
   - Trên iPhone, mở **Cài đặt (Settings) → Cài đặt chung (General) → Quản lý VPN & Thiết bị (VPN & Device Management)**.
   - Dưới mục **Ứng dụng nhà phát triển (Developer App)**, chọn tài khoản Apple ID của bạn.
   - Chạm **Tin cậy "<Apple ID>" (Trust)** → xác nhận **Tin cậy (Trust)**.
2. **Bật Chế độ nhà phát triển (Developer Mode — bắt buộc trên iOS 16+)**:
   - Mở **Cài đặt (Settings) → Quyền riêng tư & Bảo mật (Privacy & Security)**.
   - Cuộn xuống cuối trang, chọn **Chế độ nhà phát triển (Developer Mode)** và gạt công tắc sang **Bật (On)**.
   - Chọn **Khởi động lại (Restart)** để thiết bị khởi động lại.
   - Sau khi iPhone bật lên, chạm **Bật (Turn On)** trên hộp thoại hiện ra và nhập mật mã iPhone để hoàn tất.

---

## 5. Checklist kiểm thử thiết bị thật trên iPhone (`G3-03`)

Khi chạy kiểm thử trên iPhone thật, ghi nhận kết quả từng mục vào `docs/evidence/ios-device-YYYY-MM-DD.json`:

1. **Quyền Microphone**:
   - Mở bài luyện lần đầu → iOS hiển thị hộp thoại xin quyền tiếng Việt (`"SpeakUp cần mic khi bạn chủ động luyện nói."`).
   - Thử từ chối quyền → App hiển thị thông báo hướng dẫn mở Cài đặt và không tạo phiên lỗi hay tính trẻ làm sai.
2. **Ghi âm giọng người lớn thật (`PICTURE_NAMING` & `LISTEN_REPEAT`)**:
   - Cấp quyền mic, ghi âm câu mẫu bằng giọng người lớn → file `.m4a` trong `Library/Caches/ExpoAudio/` được tải lên API, nhận phản hồi từ `faster-whisper` và xóa ngay file `.m4a` tạm trên máy.
3. **Biên chất lượng (Im lặng / Quá ngắn)**:
   - Bấm ghi âm rồi giữ im lặng hoặc dừng ngay dưới 0.4 giây → nhận trạng thái `RECORD_AGAIN` (`NO_SPEECH` / `TOO_SHORT`), không cộng `eligibleObservations`.
4. **Gián đoạn Audio Session (Cuộc gọi / Siri / AirPods / Background)**:
   - Đang ghi âm thì mở Siri, nhận cuộc gọi hoặc vuốt ứng dụng xuống nền → phiên ghi âm tự động dừng an toàn (`AUDIO_INTERRUPTED`), hủy file ghi tạm và không tự động thu âm lại khi quay về ứng dụng.
5. **Mất Wi-Fi giữa lúc tải lên & Thu hồi Consent**:
   - Tắt Wi-Fi ngay khi bấm dừng ghi âm → ứng dụng báo lỗi mạng an toàn; bật lại Wi-Fi có thể thử lại với cùng khóa idempotency.
   - Thu hồi quyền (`Thu hồi quyền audio`) khi lượt luyện đang xử lý → chặn hiển thị kết quả muộn.

---

## 6. Giới hạn của Apple ID miễn phí và cách gia hạn trong vòng 7 ngày trước bảo vệ
- **Hết hạn sau 7 ngày**: Chứng chỉ do Apple ID miễn phí cấp chỉ có hiệu lực **7 ngày**. Trong vòng **2–3 ngày trước buổi bảo vệ đồ án**, cắm iPhone vào máy tính, mở Sideloadly và cài đè lại đúng file `.ipa` để làm mới hạn 7 ngày.
- **Giới hạn 3 ứng dụng**: Một Apple ID miễn phí chỉ kích hoạt tối đa 3 ứng dụng sideload cùng lúc trên 1 iPhone.
