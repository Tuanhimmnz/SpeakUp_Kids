# 0008. Kết nối mạng LAN giữa iPhone thật và Backend chạy trên máy Windows

- **Trạng thái**: Đã chấp nhận (Accepted — cập nhật theo quyết định D-03 ngày 23/10/2026)
- **Ngày**: `2026-10-23`
- **Liên kết**: [0007-github-private-ios-ci.md](0007-github-private-ios-ci.md), [ios-runbook.md](../ios-runbook.md)

---

## 1. Bối cảnh

Khác với thiết bị Android có thể ánh xạ cổng `127.0.0.1:4000` qua cáp USB bằng lệnh `adb reverse tcp:4000 tcp:4000`, thiết bị iOS vật lý (iPhone chạy iOS 16.4+) không có tương đương `adb reverse` khi cài đặt qua Sideloadly trên Windows. Do đó, iPhone thật phải kết nối tới dịch vụ API (`apps/api`) chạy trên máy tính Windows thông qua mạng Wi-Fi nội bộ (LAN).

Trên iOS, cơ chế App Transport Security (ATS) mặc định yêu cầu HTTPS (`TLS 1.2+`) cho kết nối ngoài loopback.

---

## 2. Các phương án xem xét

### Phương án A (Chính): HTTPS trong LAN bằng CA cục bộ tạo bằng `openssl` của Git for Windows
- **Cách làm**:
  - Sử dụng `openssl` đi kèm sẵn trong Git for Windows để sinh Root CA cục bộ và chứng chỉ máy chủ cho IP LAN trong thư mục `.local/certs/` (nằm trong `.gitignore`).
  - **Tuyệt đối không** chạy `mkcert -install` và **không** thêm CA vào kho chứng chỉ hệ thống Windows (tuân thủ quy tắc an toàn Windows trong `AGENTS.md` §4).
  - Người dùng tự cài đặt và bật tin cậy Root CA trên iPhone thử nghiệm (*Cài đặt → Đã tải về hồ sơ → Cài đặt* và *Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng chỉ*).
- **Ưu điểm**: Mã hóa TLS toàn bộ lưu lượng giữa iPhone và máy chủ trên mạng Wi-Fi nội bộ; khớp với cấu hình mặc định trong `apps/mobile/src/api-base.ts`.

### Phương án B (Dự phòng demo): HTTP LAN có rào chắn với cờ `EXPO_PUBLIC_ALLOW_INSECURE_LAN=1`
- **Cách làm**:
  - Mặc định **tắt** (`EXPO_PUBLIC_ALLOW_INSECURE_LAN` không bật → `resolveApiBase` và `withLocalPrivacy.cjs` yêu cầu `https://` cho IP LAN).
  - Chỉ khi người dùng bật tường minh cờ `EXPO_PUBLIC_ALLOW_INSECURE_LAN=1` lúc build/chạy demo nội bộ thì mới cho phép `http://` tới địa chỉ IPv4 LAN riêng tư (`10.x.x.x`, `172.16–31.x.x`, `192.168.x.x`) hoặc `.local`, kèm `NSAllowsLocalNetworking: true` và giữ `NSAllowsArbitraryLoads: false`.
  - Chỉ dùng với giọng người lớn/tổng hợp trên mạng Wi-Fi/Hotspot riêng tư.

---

## 3. Quyết định (theo D-03)

1. **Phương án A (`HTTPS LAN` với CA cục bộ trong `.local/certs/` tạo bằng `openssl` của Git)** là cấu hình mặc định cho iPhone thật. Không chạy `mkcert -install` hay sửa kho chứng chỉ Windows.
2. **Phương án B (`HTTP LAN`)** chỉ là cờ dự phòng demo khi bật tường minh `EXPO_PUBLIC_ALLOW_INSECURE_LAN=1` (mặc định tắt), chỉ dùng audio người lớn/tổng hợp.
3. Trong cả hai phương án, `resolveApiBase` và `withLocalPrivacy.cjs` chặn tuyệt đối mọi tên miền/IP công cộng và cloud tunnel (`ngrok`, v.v.), và khi truyền `--device-lan` trên CI thì từ chối cả `127.0.0.1`/`localhost`.
