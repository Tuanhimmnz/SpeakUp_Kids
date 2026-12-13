# ADR 0004 Android native local và phiên luyện có kết thúc

Trạng thái: accepted cho demo local, 14/10/2026. Không duyệt pilot hoặc public release.

## Quyết định

Android dùng Expo57.0.28 / React Native0.86.3, không WebView. Gradle local build, bundle Hermes nằm trong APK; không cần Metro khi mở APK. Audio native AAC/M4A chỉ foreground, tối đa14s; Python giải mã/quality và backend sở hữu evaluation.

API chỉ loopback. Android truy cập127.0.0.1:4000 qua adb reverse, không mở firewall/LAN và không tunnel cloud. Network-security chỉ cho HTTP loopback; mặc định chặn cleartext nơi khác. Tắt backup app, background recording/playback, OTA và quyền external-storage. Token trong RAM; mở lại đăng nhập lại. Cache Audio/recording-* được dọn khi mở app, ngắt ghi âm, logout và sau terminal result. Force-stop không chạy JavaScript cleanup: dọn orphan ở lần mở tiếp theo, không hứa xóa ngay khi process bị kill.

Android Debug key từ template chỉ sideload nội bộ, không production signing. APK arm64-v8a+x86_64, minSdk24/targetSdk36. iOS chưa build. Build không chứng minh chất lượng ASR trẻ hoặc mic vật lý.

## Session lifecycle

Ba route mới: GET session, PUT completion và PUT cancellation. Completion khi còn pending trả SESSION_BUSY. Cancellation/expiry terminalize phần chưa xong, hủy upload token/lease, tạo cleanup; giữ completed results hợp lệ. Khóa cùng child row để serialize với consent. Consent thu hồi ưu tiên CONSENT_REQUIRED trước SESSION_CLOSED khi late upload trở lại.

GET/reserve/upload/claim/finalize reconcile expiry. Dispatcher quét expired trước queue, tối đa100/vòng; eventual persistence theo batch, không SLA. Finalize kiểm session trong transaction nên chặn late inference dù dispatcher chưa tới. Auto-complete khi không pending và đủ eligible quota hoặc20 attempts kỹ thuật. COMPLETED là kết thúc phiên, không mastery/thành công trẻ. Replay giữ attempt ID, không nhân đôi quota.

## Windows và trade-off

Repo dài gây Ninja MAX_PATH. Không đổi registry/di chuyển repo. Script tạo subst tạm, chỉ đường ngắn cho SDK/Gradle cache/CMake staging. Source giữ canonical path tránh codegen khác ổ. Plugin sinh CMAKE_OBJECT_PATH_MAX=240 và staging environment, không sửa tay generated-native. Script tháo subst/phục hồi environment khi xong.

Expo doctor phát hiện duplicate React/reanimated/worklets. Pin React19.2.3 cả Next/native (trong peer range Next16.4.0), reanimated4.5.1/worklets0.10.1; TS6 chỉ mobile, backend/web5.9.3. Web build/tests phải chạy lại.

Advisory npm còn mở ở dependency-audit-oct14.json; không downgrade SDK theo audit fix --force hoặc ép ESM vào CommonJS để tô xanh. Blocker public release, không bằng chứng runtime exploit. Chế độ local không xóa advisory.
