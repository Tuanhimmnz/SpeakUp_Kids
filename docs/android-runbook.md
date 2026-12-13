# Chạy và build Android local

Ngày16/10/2026. APK ở artifacts/android/SpeakUp-Kids-0.4.0-local-demo.apk. Đây là bản demo đồ án ký Android Debug, không bản phát hành cửa hàng. Xem evidence/android-build.json và android-smoke.json để biết chính xác phần đã kiểm. Không dùng dữ liệu trẻ thật; không nhận dạng/chẩn đoán lâm sàng.

## Chạy

1. Từ root DoAnTN, chạy PostgreSQL/Redis/S3Proxy, API, speech và worker theo README. Giữ port4000/8001 và storage loopback, không đổi firewall. Web không cần chạy để dùng Android.
2. Android7/API24 trở lên, CPU arm64; APK cũng có x86_64 cho emulator. Bật USB debugging và chỉ xác nhận RSA fingerprint cho máy tính tin cậy. Cắm USB, chạy .local/android-sdk/platform-tools/adb.exe devices -l. Nếu nhiều thiết bị, chọn -s SERIAL cho mọi lệnh tiếp theo.
3. Cài bằng adb install -r artifacts/android/SpeakUp-Kids-0.4.0-local-demo.apk. Bật đường tới backend bằng adb reverse tcp:4000 tcp:4000. Không cần Metro, Expo Go hoặc Internet để mở bundle; backend/model phải đang chạy trên máy tính.
4. Mở SpeakUp Kids, đăng ký local hoặc đăng nhập, thêm hồ sơ tổng hợp, chọn hồ sơ và consent audio. Chọn bài mèo, cấp mic và nhấn ghi âm lại nếu permission dialog đã ngắt phiên. Stop sẽ gửi đúng file M4A tới cùng API; xem feedback và nhật ký.
5. Nhật ký Android0.4.0 đọc /report, có mẫu số và cửa sổ14 ngày theo consent epoch. Đây là app phụ huynh; chuyên viên dùng /workspace theo specialist-runbook.md. Nút “Tải gợi ý bài” lấy kế hoạch và lý do từ API; chỉnh/ghim trên web. Chỉ hiển thị bài mèo bundled phù hợp tuổi; mode/media khác chưa được hỗ trợ bởi UI native.
6. Kết thúc phiên giữ completed result; hủy phiên chặn pending/late jobs. Logout xóa bản ghi tạm/token trong app, KHÔNG thu hồi consent hay purge audio server. Muốn thu hồi dùng nút riêng. Lỗi mạng có nút thử lại cùng lần luyện, không tạo attempt mới để che lỗi.

## Build tái lập

- Root npm ci; không chạy setup:local ghi đè .env hiện có. Mobile dùng workspace lockfile chung.
- Cài SDK vào .local/android-sdk nếu chưa có: commandline tools official Windows15859902 đã xác minh SHA256 trong research/android-toolchain.md; sdkmanager cài platform-tools, platforms;android-36, build-tools;36.0.0. Gradle cài NDK27.1.12297006/CMake3.22.1 khi thiếu. SDK license cần chấp thuận hợp lệ.
- Mobile: npx expo prebuild --platform android --no-install. Native folders là generated, cấu hình ở app.json/plugins. Không dùng --clean trên source không biết ownership.
- Root: powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1. Mặc định dùng JDK22 đã có; truyền -JavaHome khi cần. Ổ S: phải trống; script map tạm vào workspace, sau đó tháo; không sửa PATH/registry.
- Script build assembleRelease cho arm64-v8a,x86_64 rồi copy APK vào artifacts/android. Release variant có bundle nhưng dùng debug key theo template: không thay signing production bằng tên file release.
- Nếu lỗi Windows MAX_PATH: dùng script staging ngắn, không chạy Gradle trực tiếp bằng đường dài. Không chuyển toàn source sang subst vì codegen có thể báo khác root.

## QA và giới hạn

- npm run test:mobile: 10 tests: fake adapter tại public Practice interface và request-scope response muộn, không chứng minh thiết bị.
- npm run test:sessions: HTTP/DB thật + worker provider giả; chạy khi worker thật dừng để không tranh claim. Fixture clock chỉ sửa các session tổng hợp do test tạo.
- node scripts/android-smoke.mjs: CHỈ emulator có tên SpeakUp_API36; cài APK, thao tác UI, mic permission thật, silence M4A/queue/decoder, Home/background và force-stop/restart. Dùng adb root trên AOSP emulator riêng để kiểm sandbox cleanup, không root điện thoại người dùng. Test chỉnh density320 trên emulator riêng.
- Mic im lặng emulator không chứng minh nhận dạng tiếng Việt, mic vật lý, cuộc gọi/Bluetooth, thời gian P95 hoặc child benchmark. iOS chưa build.
- Local HTTP qua USB chỉ demo; deployment thực cần HTTPS/auth/session hardening, retention/backup policy và đóng advisory toolchain (evidence/dependency-audit-oct14.json). Không public/pilot chỉ vì APK build PASS.

## Tắt

Tắt app/emulator bằng adb -s emulator-5554 emu kill nếu đó là emulator riêng của dự án. adb reverse --remove tcp:4000 chỉ thiết bị đã chọn. Dừng API/worker/speech/infra theo README, giữ dữ liệu/volume. Không taskkill toàn cây/PID cũ. File build và tài liệu vẫn ở DoAnTN.
