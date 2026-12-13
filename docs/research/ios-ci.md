# Nghiên cứu tương thích iOS CI trên GitHub Actions macOS & Sideloadly (`G3-03`)

- **Ngày thực hiện**: `2026-10-23`
- **Phạm vi**: `G3-03` (P1 — Xây dựng đường ống CI tạo gói `.ipa` chưa ký trên GitHub Actions `macos-15` và cài lên iPhone thật từ máy Windows bằng Sideloadly).
- **Liên kết**: [0007-github-private-ios-ci.md](../adr/0007-github-private-ios-ci.md), [0008-ios-lan-networking.md](../adr/0008-ios-lan-networking.md), [ios-runbook.md](../ios-runbook.md).

---

## 1. Ma trận phiên bản phụ thuộc (`apps/mobile/package.json`)

| Gói (Package) | Phiên bản khóa trong repo | Yêu cầu iOS / Xcode | Ghi chú tương thích |
|---|---|---|---|
| `expo` | `57.0.0-canary-20260410-9609e7e` | iOS Deployment Target `>= 15.1`, Xcode `>= 16.0` | Hỗ trợ New Architecture mặc định; dùng `npx expo prebuild --platform ios --no-install` |
| `react-native` | `0.86.0` | Xcode `>= 16.1`, Swift 6 / Clang 16, CocoaPods `>= 1.15` | Runner `macos-15` trên GitHub Actions cung cấp sẵn Xcode `16.2+` và CocoaPods |
| `expo-audio` | `57.0.0-canary-20260410-9609e7e` | `AVAudioSession`, `AVAudioRecorder`, iOS `15.1+` | Lưu file ghi âm tại `<Caches>/ExpoAudio/recording-<UUID>.m4a` (khác với `<Caches>/Audio/recording-<UUID>.m4a` trên Android) |
| `expo-file-system` | `57.0.0-canary-20260410-9609e7e` | `FileManager.default.cachesDirectory` | `Paths.cache` trỏ tới thư mục `Library/Caches` trong sandbox ứng dụng |
| `react-native-reanimated` | `4.5.1` (override ở root) | Yêu cầu `react-native-worklets@0.10.1` | Đã khóa đồng bộ tại root `package.json` |

---

## 2. Cơ chế biên dịch `.ipa` chưa ký (Unsigned IPA) trên GitHub Actions `macos-15`

Vì máy phát triển chính chạy Windows (không có Xcode và `xcodebuild` cục bộ), theo [ADR 0007](../adr/0007-github-private-ios-ci.md), quá trình biên dịch native iOS được thực hiện trên runner `macos-15` của GitHub Actions:

1. **Sinh dự án Xcode (`expo prebuild`)**:
   - Chạy `npx expo prebuild --platform ios --no-install` tại thư mục `apps/mobile`.
   - Config plugin `apps/mobile/plugins/withLocalPrivacy.cjs` kiểm tra biến `EXPO_PUBLIC_API_BASE_URL` ngay lúc prebuild (từ chối nếu thiếu hoặc nếu chứa `localhost`/`127.0.0.1` cho bản build thiết bị thật).
2. **Cài đặt CocoaPods**:
   - Chạy `pod install --project-directory=ios` trong `apps/mobile`.
3. **Biên dịch Release cho kiến trúc `iphoneos` (`arm64`) không cần Apple Developer Paid Account trên CI**:
   - Sử dụng `xcodebuild`:
     ```bash
     xcodebuild \
       -workspace ios/SpeakUpKids.xcworkspace \
       -scheme SpeakUpKids \
       -configuration Release \
       -sdk iphoneos \
       -derivedDataPath ios/build \
       CODE_SIGNING_ALLOWED=NO \
       CODE_SIGNING_REQUIRED=NO \
       CODE_SIGN_IDENTITY="" \
       AD_HOC_CODE_SIGNING_ALLOWED=YES \
        clean build
     ```
4. **Đóng gói `.ipa` chuẩn cho Sideloadly**:
   - Tạo thư mục `Payload/`, sao chép `ios/build/Build/Products/Release-iphoneos/*.app` vào `Payload/`, nén bằng `zip -qry speakup-kids-unsigned.ipa Payload` và ghi mã băm vào `SHA256SUMS.txt`.
   - Công cụ Sideloadly trên Windows sẽ đọc file `speakup-kids-unsigned.ipa`, tự động cấp phát chứng chỉ phát triển miễn phí (Free Apple ID Personal Team, thời hạn 7 ngày), ký lại toàn bộ binary + frameworks trong `Payload/*.app` và cài đặt qua cáp USB lên iPhone thật.

---

## 3. Phát hiện kỹ thuật quan trọng về đường dẫn file ghi âm & Audio Session trên iOS

Qua đối chiếu mã nguồn native của `expo-audio`:
1. **Khác biệt thư mục con lưu file ghi âm giữa iOS và Android**:
   - Trên Android (`node_modules/expo-audio/android/.../AudioRecorder.kt`), file ghi âm được tạo trong `Paths.cache` dưới thư mục con `Audio/recording-<uuid>.m4a`.
   - Trên iOS (`node_modules/expo-audio/ios/AudioUtils.swift` dòng 164), hàm `createRecordingUrl` tạo thư mục con `ExpoAudio/recording-<uuid>.m4a` bên trong `cachesDirectory`.
   - Do đó, bộ kiểm tra đường dẫn an toàn (`apps/mobile/src/recording-uri.ts`) cần cho phép cả hai tiền tố hợp lệ trong sandbox cache (`Audio/recording-` và `ExpoAudio/recording-`), đồng thời chặn tuyệt đối mọi chuỗi chứa `..`, ký tự điều khiển, query/fragment hoặc nằm ngoài thư mục cache.
2. **Xử lý gián đoạn `AVAudioSession` trên iOS**:
   - Khi có cuộc gọi đến, Siri, hoặc báo thức, iOS phát thông báo `AVAudioSession.interruptionNotification`.
   - Khi ứng dụng chuyển sang trạng thái khác `active` (`AppState` chuyển sang `inactive` hoặc `background`), `PracticePanel` và `App.tsx` hủy ngay phiên ghi âm đang dở (`cancel()`), xóa file ghi âm tạm trong sandbox và không tự động ghi âm tiếp khi quay lại để bảo vệ quyền riêng tư của trẻ.
