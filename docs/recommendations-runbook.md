# Kế hoạch và gợi ý bài luyện

Cập nhật 16/10/2026. Đây là gợi ý giáo dục thử nghiệm, không chẩn đoán, không đánh giá độ chuẩn phát âm và chưa được hiệu chuẩn trên giọng trẻ.

## Sử dụng

1. Bật hạ tầng/API/web theo README; chạy npm run db:generate và npm run db:deploy sau cập nhật source. Migration thêm ageBands và bảng revision kế hoạch, không reset dữ liệu hiện có.
2. Người giám hộ mở hồ sơ đã consent trên web luyện tập hoặc /workspace. Chuyên viên chỉ thấy hồ sơ có assignment đang hoạt động.
3. Mục “Gợi ý bài luyện” hiển thị tối đa 12 bài cùng lý do và số quan sát. “Chọn bài” ở trang luyện tập chuyển bài, không tự mở mic.
4. Mở “Chỉnh kế hoạch và ghim bài”: chọn 1–12 bài theo thứ tự mong muốn; bỏ chọn rồi chọn lại để đổi thứ tự. Có thể ghim một bài hoặc chọn “Không ghim”. Nhập lý do 10–500 ký tự, tránh tên trẻ và thông tin nhạy cảm.
5. Lưu tạo revision mới, không ghi đè lịch sử. Khi có conflict, tải lại và đọc thay đổi trước khi lưu. Nếu mất phản hồi, thử lại cùng nội dung/revision hoặc tải lại để kiểm tra; không tự tăng revision để vượt xung đột.
6. Android 0.4.0 có nút “Tải gợi ý bài” và chọn bài. Chỉnh kế hoạch/ghim thực hiện trên web. Không lưu token hoặc audio trẻ vào thiết bị ngoài cache ghi âm tạm được quản lý.

## Quy tắc practice-recommendation-v1

- Chỉ bài enabled + approved, phù hợp ageBand và có media đúng mode. Ghim không bỏ qua điều kiện. POST /sessions cũng kiểm cùng điều kiện, không chỉ ẩn bài trên giao diện.
- Cửa sổ là 14 × 24 giờ trượt theo createdAt của attempt, consent epoch hiện hành, chỉ phiên bản bài hiện tại. Không dùng transcript hoặc identifiers làm prompt cho dịch vụ ngoài.
- Quan sát hợp lệ lấy từ cùng effectiveObservation của báo cáo: COMPLETED, speech quality OK, có tiếng nói; quyết định cuối TARGET_MATCHED hoặc NOT_MATCHED. Latest review thay một quan sát, không tạo thêm một lượt.
- Xếp hạng: ghim; từ 2 quan sát NOT_MATCHED ở ít nhất 2 phiên; thứ tự kế hoạch; chưa có quan sát; các bài còn lại. Tie-break theo thứ tự kế hoạch, lần hợp lệ gần nhất (cũ trước), rồi mã bài để ổn định.
- Không dùng lỗi mạng, im lặng, âm thanh bị loại hay NEEDS_REVIEW làm bằng chứng điểm yếu. Không có quan sát thì nói rõ cold start. Confidence nhận dạng không phải độ chính xác phát âm.
- Danh sách chỉnh kế hoạch lấy availableExercises riêng (tối đa 200), không nhầm bài ngoài top 12 thành bài đã mất quyền. Vượt 200 bài hoặc 1.000 phiên trong cửa sổ trả lỗi rõ, không cắt ngầm dữ liệu.
- Thu hồi consent xóa revisions/lý do và bỏ assignment; request mang epoch cũ không được hồi sinh kế hoạch sau regrant. Giới hạn 100 revision mỗi epoch, chưa có cơ chế archive/rotation.

## Kiểm thử và giới hạn

- npm test: quy tắc thuần và validation, dữ liệu tổng hợp.
- npm run test:recommendations: HTTP, PostgreSQL, storage thật; provider giả được ghi nhãn, không là bằng chứng AI accuracy. Dừng worker thật khi chạy để tránh tranh claim.
- npm run test:web:recommendations: trình duyệt thật desktop/mobile viewport, pin, conflict, tải lại, không lưu token; visibility event tổng hợp, không thay kiểm thiết bị thật.
- node scripts/android-smoke.mjs: emulator riêng, thu âm native silence + queue/decoder thật, gợi ý pin sau lỗi âm thanh. Không chứng minh spoken Vietnamese/call/Bluetooth.
- Chạy các smoke suite HTTP tuần tự và cách nhau theo rate-limit nếu cần; không tăng hoặc tắt rate-limit để làm test PASS. Chỉ dùng hồ sơ tổng hợp.
- Chưa có lịch tính adherence, CMS phê duyệt nội dung đầy đủ, audio mẫu cho LISTEN_REPEAT hoặc hiệu quả học tập được đánh giá độc lập. Chỉ có bài seed mèo cho demo; dữ liệu test không phải thư viện bài dùng thật.
- UI Android chỉ chọn PICTURE_NAMING với media mèo bundled; không tải ảnh/audio mẫu ngoài từ gợi ý. Web luyện tập cũng chỉ cho chọn picture mode; portal vẫn quản lý danh mục hợp lệ theo contract. Không coi hỗ trợ enum là đã hoàn thành cả hai mode trên thiết bị.
