# ADR 0005 Review bất biến và báo cáo theo phiên

Accepted cho demo local ngày 14/10/2026. Không thay thế gate chuyên môn hoặc privacy retention.

Giữ nguyên evaluation tự động; specialist ghi revision mới bằng PUT số thứ tự, chỉ chấp nhận số liền sau hoặc replay cùng actor và payload. Child row lock dùng chung cho assignment, review, report và consent tạo thứ tự rõ giữa thu hồi và ghi. Không dùng role trong token làm nguồn quyền; kiểm role database và assignment ACTIVE tại thời điểm request. Không thêm migration vì các bảng này đã tồn tại trong schema ban đầu.

Báo cáo mới tách route /report thay vì đổi response /progress đã dùng bởi APK 0.2.0. Báo cáo tính từ unique attempts và latest effective revision; không cộng counter khi job/review replay. Cohort là phiên bắt đầu trong khoảng ngày local [from,to), chỉ epoch consent hiện hành. PostgreSQL chuyển local midnight sang UTC bằng IANA timezone, thay vì giả định ngày luôn 24 giờ. Phiên không có observation hợp lệ không vào mẫu số kết quả trẻ.

Đổi lại, báo cáo là ảnh chụp kết quả có hiệu lực hiện tại, không phải sổ lịch sử as-of: review mới có thể đổi báo cáo một khoảng ngày cũ. Quy tắc practice 14 ngày là hypothesis chưa hiệu chuẩn, không gọi clinical mastery; adherence chưa có lịch nên null. Giới hạn 1000 phiên để tránh silently truncate; lịch sử hiển thị 100 lượt nhưng tổng hợp dùng toàn cohort.

Revision bất biến trong vòng consent hiện hành, không là lý do lưu nội dung nhạy cảm sau revoke. Revoke xóa review reasons cùng speech/evaluation và tắt assignments; đây không phải chứng minh erasure trên đĩa/backup. G4 review hiện chỉ metadata/transcript, chưa có protected audio playback và evidence chuyên viên nghe thật. Vì vậy G4-01/G4-03 vẫn PARTIAL toàn yêu cầu.
