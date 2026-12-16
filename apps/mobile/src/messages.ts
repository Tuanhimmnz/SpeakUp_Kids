import { ErrorResponse } from '@speakup/contracts';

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
  EMAIL_ALREADY_IN_USE: 'Địa chỉ email này đã được đăng ký tài khoản. Vui lòng chuyển sang đăng nhập.',
  INVALID_INPUT: 'Kiểm tra lại thông tin. Mật khẩu cần ít nhất 12 ký tự.',
  OTP_COOLDOWN: 'Mã xác thực vừa được gửi. Vui lòng đợi khoảng một phút trước khi yêu cầu gửi lại.',
  OTP_EXPIRED: 'Mã xác thực đã hết hạn hiệu lực. Vui lòng bấm gửi lại mã mới để tiếp tục.',
  OTP_INVALID: 'Mã xác thực chưa khớp. Vui lòng kiểm tra lại sáu chữ số trong hộp thư và nhập lại.',
  ACCOUNT_LOCKED: 'Tài khoản đang tạm khóa ngắn hạn để bảo vệ an toàn. Vui lòng đợi vài phút rồi đăng nhập lại.',
  MFA_TOKEN_INVALID_OR_EXPIRED: 'Phiên xác thực hai bước đã hết hạn. Vui lòng quay lại bước đăng nhập để nhận mã mới.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hiệu lực. Người lớn vui lòng đăng nhập lại để tiếp tục.',
  UNAUTHORIZED: 'Phiên đăng nhập đã hết hiệu lực. Người lớn vui lòng đăng nhập lại để tiếp tục.',
  FORBIDDEN: 'Tài khoản hiện không có quyền thực hiện thao tác này.',
  PAYLOAD_TOO_LARGE: 'Tệp âm thanh vượt quá dung lượng cho phép. Vui lòng thu âm ngắn gọn hơn và gửi lại.',
  SERVER_UNAVAILABLE: 'Máy chủ đang tạm bận hoặc bảo trì ngắn. Vui lòng đợi vài giây rồi thử lại.',
  CONSENT_REQUIRED: 'Quyền audio đã thay đổi. Tải lại hồ sơ trước khi tiếp tục.',
  SESSION_CLOSED: 'Phiên đã kết thúc. Nhấn ghi âm lần nữa để mở phiên mới.',
  SESSION_BUSY: 'Còn lần luyện chưa xong. Kiểm tra lại kết quả hoặc chọn hủy phiên.',
  RESULT_PENDING: 'Chưa có kết quả. Kiểm tra lại cùng lần luyện.',
  ATTEMPTS_EXHAUSTED: 'Phiên đã đủ số lần luyện đang xử lý. Kiểm tra lại hoặc kết thúc phiên.',
  RESERVATION_CLOSED: 'Chỗ ghi âm đã hết hiệu lực. Có thể bắt đầu lần mới.',
  SPEECH_UNAVAILABLE: 'Dịch vụ nhận diện giọng nói đang khởi động. Mình đợi một nhịp rồi thử lại nhé.',
  RATE_LIMITED: 'Thao tác hơi nhanh. Vui lòng đợi vài giây rồi thử lại nhé.',
};

export const hasMobileMessage = (code: string) =>
  Object.prototype.hasOwnProperty.call(messages, code);

export const message = (code: string) =>
  messages[code] ?? 'Hệ thống chưa hoàn tất thao tác. Không tính là bé làm chưa đúng.';

export function classifyMobileHttpStatusErrorCode(status: number): string {
  if (status === 413) return 'PAYLOAD_TOO_LARGE';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status >= 500) return 'SERVER_UNAVAILABLE';
  return 'SERVER_UNAVAILABLE';
}

export function parseMobileGatewayResponsePayload(params: {
  readonly ok: boolean;
  readonly status: number;
  readonly rawBodyText: string;
}): unknown {
  const trimmed = (params.rawBodyText ?? '').trim();
  let parsedJson: unknown;
  let hasValidJson = false;
  if (trimmed.length > 0) {
    try {
      parsedJson = JSON.parse(trimmed);
      hasValidJson = true;
    } catch {
      hasValidJson = false;
    }
  }

  if (!params.ok) {
    if (hasValidJson) {
      const safe = ErrorResponse.safeParse(parsedJson);
      if (safe.success && /^[A-Z0-9_]+$/.test(safe.data.code)) {
        throw new Error(safe.data.code);
      }
      const rawCode =
        parsedJson && typeof parsedJson === 'object'
          ? (parsedJson as { code?: unknown }).code
          : undefined;
      if (typeof rawCode === 'string' && /^[A-Z0-9_]+$/.test(rawCode)) {
        throw new Error(rawCode);
      }
    }
    throw new Error(classifyMobileHttpStatusErrorCode(params.status));
  }

  if (!trimmed) {
    return null;
  }
  if (!hasValidJson) {
    throw new Error('SERVER_UNAVAILABLE');
  }
  return parsedJson;
}
