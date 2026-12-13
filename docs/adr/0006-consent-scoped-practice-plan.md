# Kế hoạch theo giai đoạn đồng ý và gợi ý từ kết quả có hiệu lực

Ngày 16/10/2026. Kế hoạch có revision nối tiếp, tác giả và lý do, nhưng các revision thuộc giai đoạn đồng ý hiện hành và được xóa khi thu hồi quyền. Không giữ nhật ký bất biến vĩnh viễn: lý do có thể chứa dữ liệu nhạy cảm, nên yêu cầu xóa dữ liệu ưu tiên hơn khả năng dựng lại lịch sử đã thu hồi.

Gợi ý dùng quy tắc công khai thay vì LLM: ghim, quan sát chưa khớp ở nhiều phiên, thứ tự kế hoạch, bài chưa có quan sát, rồi bài đã luyện. Chỉ dùng kết quả có hiệu lực của phiên bản bài hiện tại trong 14 ngày trượt; lỗi kỹ thuật, bản ghi không hợp lệ và NEEDS_REVIEW bị loại. Cold start theo kế hoạch nếu có, nếu không thì theo danh mục đã duyệt, không suy diễn thiếu hụt ngôn ngữ. Báo cáo /report vẫn dùng cửa sổ ngày local riêng, không đồng nhất mẫu số của hai endpoint.

Revision kế hoạch mang dataEpoch trong request và được kiểm dưới cùng khóa hồ sơ với revoke/unassign. Cùng actor/payload/revision được replay; thay đổi đồng thời trả PLAN_CONFLICT. Cấp lại đồng ý không khôi phục kế hoạch, assignment hoặc lịch sử cũ.
