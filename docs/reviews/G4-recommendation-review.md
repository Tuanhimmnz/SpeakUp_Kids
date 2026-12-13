# Review tuần tự: gợi ý, kế hoạch và request lifecycle

Ngày16/10/2026. Spawn Mobile Engineer thất bại với Unknown model ngol; không có thay đổi từ subagent, không kiểm chứng độc lập. Integrator tự kiểm theo vai trò Backend/Security, Frontend/Mobile và QA. Không gọi việc tự review là independent review.

## Findings và kết quả xử lý

| Mức | Finding | Xử lý và evidence |
|---|---|---|
| P1 | Android auth/create/select/consent/delete response có thể về sau background; logout chờ cleanup trước khi bỏ token/state | RequestScope generation + active gate, kiểm sau các await; clear state trước cleanup. 3 regression tests thêm vào10 mobile tests; native7 scenario kiểm không phá permission/background/force-stop |
| P1 | Web auth/create/consent không fence response sau logout/background, nhiều thao tác cùng lúc | Account generation + pending ref; browser hold HTTP login rồi visibility event giữ màn hình đăng nhập; panel pending response bị bỏ sau logout |
| P1 | Tạo session chưa kiểm eligibility theo tuổi/media; chỉ filter UI không đủ | Dùng cùng isExerciseAvailable trên createSession/plan/recommendation; HTTP bác sai tuổi/disabled/unapproved/thiếu media |
| P1 | Kế hoạch cũ có thể quay lại nếu chỉ dựa revision khi consent được cấp lại | Request dataEpoch bắt buộc và child lock; old epoch bị409; revoke xóa revision/lý do; concurrent write/revoke và unassignment test |
| P2 | Top12 recommendations không phải toàn catalog: editor có thể hiểu sai bài còn khả dụng là bị loại | availableExercises riêng tối đa200, test20 bài và12 cards; cap trả lỗi thay vì truncate âm thầm |
| P2 | Bài LISTEN_REPEAT/media khác chưa có UI native, không được cho chọn chỉ vì backend có | Native request PICTURE_NAMING và lọc media bundled; web practice chỉ chọn picture mode. Chưa nghiệm thu hai mode đầy đủ |
| P2 | Evidence runner/checksum cũ ghi đè checkpoint14/10 và chỉ giữ hash APK mới nhất | Runner ghi tên theo ngày local, artifact verifier lưu signature theo version và checksum mọi APK demo còn có |

## Standards

Shared contracts, Prisma/migration và scripts do integrator chỉnh tuần tự, không thay dependency versions/lockfile. Các routes kiểm ownership/active assignment, consent và deleted profile dưới transaction child lock. Không thêm ASR cloud/LLM prompt, không dùng confidence làm độ chuẩn phát âm. Tài liệu tiếng Việt; identifiers tiếng Anh; giữ dấu tiếng Việt. Original proposal hash được validate-docs kiểm, không sửa BONG.

## Spec và evidence

- R-09: cold start, rank, reason, override/pin, actor/revision/history và eligibility có code và HTTP/browser/native evidence. Quá ít quan sát không suy diễn điểm yếu; từ2 NOT_MATCHED ở2 phiên chỉ là gợi ý luyện lại, không lâm sàng. Latest effective review dùng chung progress helper.
- Node26/backend-contract +10/mobile; Python5 audio +3 fixture. HTTP9 recommendation,8 specialist,7 session; browser4 recommendation; native7 emulator. Evidence cuối có commands/timestamp/exitCode trong verification-2026-10-16.json và các JSON runtime riêng.
- Test session lần chạy gộp bị429 do cùng cửa sổ limit180/min; chạy độc lập PASS, không đổi rate-limit. Browser test lần đầu timeout do locator exact tên select; sửa locator accessible combobox và giữ assertion.
- Web desktop1320/mobile390 không overflow và không browser persistence. Native silence AAC/M4A qua queue/decoder thật không được gọi là accuracy trẻ hoặc spoken Vietnamese.
- Regression tiếp theo: test:live với adult fixture/model local thật, test:web:audio với mic ảo/response-loss/deny, test:web:layout và test:privacy với lease90 giây thật/S3 race đều PASS. Không dùng silence hoặc fake-provider thay bằng chứng model thật; không coi S3 HEAD404 là forensic erasure.

## Gate còn mở

Không có independent review, child calibration/benefit study, human usability, physical microphone/call/Bluetooth/iOS. Còn28 npm advisory entries (18high/10moderate; gồm meta-advisory), không tự suy exploitability và không production clearance. G4-03 protected audio, G4-04 CMS/media/license, G2-02 retention/backup, G5 load/recovery và G6 defense/DOCX vẫn còn. Giới hạn revision100/cap catalogue200 cần thiết kế tiếp nếu dùng ngoài demo. Các seam nêu trên đã kiểm local, không khẳng định không còn mọi bug toàn dự án.
