# Review G2/G3 ngày14/10/2026

Review Standards/Spec tuần tự bởi cùng integrator, không độc lập. Spawn thử lại trả Unknown model ngol; không đổi model để giả nhiều reviewer. Root không Git; baseline là checkpoint12/10 và file/task scope G2-03/G3-01/G3-02, không bịa diff/commit.

## Standards

- Privacy regression: late upload sau revoke trả SESSION_CLOSED thay CONSENT_REQUIRED. Test privacy-races đã RED; ưu tiên consent/deleted/epoch trước session, giữ cleanup. Evidence đỏ riêng privacy-races-session-red.json; suite chạy lại PASS sau cô lập dispatcher.
- Cleanup race test ban đầu chạy hai API dispatcher cùng DB làm fault barrier không tới. Cô lập API4000 khi chạy QA4008, giữ assertion; không kéo timeout để che sự cố. Concurrent-dispatcher RED giữ riêng. Không coi test này chứng minh mọi lịch CPU.
- Native lỗi start sau prepare có thể giữ recorder. Thêm test RED, discard trong catch và stop nếu canRecord;7 tests public controller gồm permission/in-flight/response-loss/cleanup. Fake adapter không thay native evidence.
- React ref gán lúc render: mobile lint bắt lỗi; chuyển vào effect, chạy lint lại. Expo doctor bắt duplicate React/reanimated/worklets; pin đúng SDK, chạy21/21 và web regression.
- API guardian ownership trong transaction cùng child lock. Hủy/expiry không xóa completed; late worker không publish. GET session guardian-only. Consent history và audio purge vẫn không chứng minh disk/backup erasure.
- Còn mở: npm audit28 entries (18 high/10 moderate, gồm downstream meta-vulnerabilities). Chưa production security acceptance. Không ép downgrade SDK/ESM incompatibility để làm số0.

## Spec

- Session explicit completion/cancellation/read được triển khai; HTTP thật + DB thật + fake-provider tests giữ completed, fence late result, persist expiry, quota pending/eligible/20 technical. Không biến completion thành mastery. OpenAPI16 operations từ canonical schemas.
- Android native app auth/profile/consent/record/upload/result/history cùng API; không WebView/mock dashboard. CPU/model trên máy tính, APK không mang model và không standalone offline ASR.
- Build Windows thực gặp MAX_PATH và codegen khác root. Sau4 lần sửa có log RED, staging+cache ngắn mới build PASS; không chỉnh registry/di chuyển repo. APK ký Android Debug, không public release.
- Native permission dialog tạo AppState background. Fail-closed hủy request permission cũ; denial phải báo đúng và không reserve. Sau đã có quyền, kiểm getRecordingPermissionsAsync trước request để không tự kích hoạt background lại. Nghiệm thu native dựa android-smoke.json sau vòng sửa, không dựa build.
- Còn thiếu ngoài checkpoint: physical microphone/phone call/Bluetooth, iOS, real Vietnamese child benchmark/calibration/P95, specialist/review/admin/recommendation, retention/backup restoration và independent reviewer. Không full-MVP/pilot/production claim.
- Native upload thật bắt415 do Expo ghi đè MIME từ File.type; đổi adapter bounded Uint8Array và audio/mp4, không nới backend. Native5 scenarios PASS sau sửa. UIAutomator không idle vì timer live làm lỡ stop; QA dùng auto-stop14s, giữ assertion quality/status/backend và thời lượng thật14.144s.

## Cổng

G2-03/G3 là local checkpoint có evidence giới hạn. Xem project-status và backlog canonical, không suy toàn G3 hoặc R-11 đạt từ APK. Build hash/signature/permissions, emulator screenshots, command exit results phải đi cùng handoff. Giữ nguyên original DOCX và workspace BONG.
