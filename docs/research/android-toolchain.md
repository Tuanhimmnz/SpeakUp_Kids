# Nguồn kỹ thuật Android

Quan sát14/10/2026 Asia/Saigon. Research/review tuần tự integrator: spawn trả Unknown model ngol; không independent, không override model.

- Expo Audio57: https://docs.expo.dev/versions/v57.0.0/sdk/audio/ . useAudioRecorder/requestRecordingPermissionsAsync/prepare/record/stop; cache mặc định. Plugin background playback mặc định true nên explicit false cả recording/playback. Đối chiếu typings/source installed.
- FileSystem: https://docs.expo.dev/versions/latest/sdk/filesystem/ . Versioned57 fetch lỗi; API đối chiếu installed57.0.7. File implements Blob, expo/fetch PUT raw. Cleanup sandbox kiểm prefix/name. AudioRecorder.kt tạo cache/Audio/recording-UUID.m4a.
- Local build: https://docs.expo.dev/guides/local-app-development/ ; Router https://docs.expo.dev/router/installation/ . Prebuild rồi Gradle, không EAS/publication.
- CLI tools: https://developer.android.com/studio . Windows15859902 publisher SHA25690ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a khớp tải local. SDK tải trong workspace; chỉ license cần platform/build/emulator trong setup, không chấp thuận7 license khác chưa cần.
- Path limit: https://cmake.org/cmake/help/latest/variable/CMAKE_OBJECT_PATH_MAX.html . Hash object path không đủ nếu staging/target dài; cần staging ngắn.
- Advisory: https://github.com/advisories/GHSA-vfj7-8cjw-p6xm và https://github.com/advisories/GHSA-86w9-cpqp-85rv . Registry khi kiểm trả braces3.0.3/node-forge1.4.0 vẫn affected. Toàn cây/severity ở evidence/dependency-audit-oct14.json.

Thông số thực: JDK22.0.2 sẵn trên máy, Gradle9.3.1, SDK/build-tools36.0.0, NDK27.1.12297006, Kotlin2.1.20, CMake3.22.1. AOSP36 x86_64 emulator, WHPX usable. Là quan sát local, không khẳng định latest tổng quát.

Kiểm thử native phát hiện Expo RequestUtils.ts ghi đè Content-Type bằng File.type. Android M4A MIME suy đoán không trùng audio API, dẫn tới415. Adapter đọc bounded bytes<=4MiB rồi gửi Uint8Array với audio/mp4 của recorder MPEG4/AAC; không đổi extension, không nới backend nhận MIME tùy tiện. FileSystem.bytes API đối chiếu typings. Evidence RED android-upload-mime-red.json.
