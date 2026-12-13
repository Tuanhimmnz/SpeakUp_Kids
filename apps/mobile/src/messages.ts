const messages: Record<string, string> = {
  EXERCISE_UNAVAILABLE: 'Bài không còn khả dụng cho hồ sơ này. Tải lại gợi ý và chọn bài khác.',
  SPECIALIST_USE_WEB: 'Bản Android dành cho phụ huynh. Chuyên viên đăng nhập web tại /workspace để review và xem báo cáo.',
  AUDIO_INTERRUPTED: 'Thiết bị đã ngắt ghi âm. Bản ghi tạm được bỏ; hãy thử lại.',
  APP_BACKGROUNDED: 'Mic đã dừng khi app vào nền hoặc hộp thoại quyền mở. Nhấn ghi âm khi trở lại.',
  AUDIO_FOCUS_LOST: 'Mic đã dừng vì app mất focus. Đóng bảng thông báo hoặc hộp thoại và thử lại.',
  MIC_PERMISSION_DENIED: 'Mic chưa được cấp quyền. Người lớn có thể mở Cài đặt ứng dụng và thử lại.',
  NETWORK_UNAVAILABLE: 'Chưa kết nối được máy chủ local. Giữ nguyên lần luyện và thử lại; không bấm tạo lần mới.',
  RECORDING_DISCARDED: 'Đã dừng mic và bỏ bản ghi tạm khi ứng dụng bị gián đoạn. Hãy ghi lại khi sẵn sàng.',
  LOCAL_CLEANUP_FAILED: 'Chưa xác minh xóa bản ghi tạm. Dừng luyện và khởi động lại ứng dụng.',
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu chưa đúng.',
  ACCOUNT_EXISTS: 'Tài khoản đã có. Hãy đăng nhập.',
  INVALID_INPUT: 'Kiểm tra lại thông tin. Mật khẩu cần ít nhất 12 ký tự.',
  CONSENT_REQUIRED: 'Quyền audio đã thay đổi. Tải lại hồ sơ trước khi tiếp tục.',
  SESSION_CLOSED: 'Phiên đã kết thúc. Nhấn ghi âm lần nữa để mở phiên mới.',
  SESSION_BUSY: 'Còn lần luyện chưa xong. Kiểm tra lại kết quả hoặc chọn hủy phiên.',
  RESULT_PENDING: 'Chưa có kết quả. Kiểm tra lại cùng lần luyện.',
  ATTEMPTS_EXHAUSTED: 'Phiên đã đủ số lần luyện đang xử lý. Kiểm tra lại hoặc kết thúc phiên.',
  RESERVATION_CLOSED: 'Chỗ ghi âm đã hết hiệu lực. Có thể bắt đầu lần mới.',
  SPEECH_UNAVAILABLE: 'Dịch vụ nhận diện giọng nói đang khởi động. Mình đợi một nhịp rồi thử lại nhé.',
  RATE_LIMITED: 'Thao tác hơi nhanh. Vui lòng đợi vài giây rồi thử lại nhé.',
};
export const hasMobileMessage = (code: string) => Object.prototype.hasOwnProperty.call(messages, code);
export const message = (code: string) => messages[code] ?? 'Hệ thống chưa hoàn tất thao tác. Không tính là bé làm chưa đúng.';
