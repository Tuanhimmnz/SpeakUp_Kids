'use client';

export const PRACTICE_ERROR_MESSAGES: Record<string, string> = {
  NOT_FOUND:
    'Tài khoản này chưa có quyền tạo hồ sơ bé hoặc không tìm thấy dữ liệu. Nếu bạn là Quản trị viên, hãy mở Bảng quản trị (/workspace/admin).',
  FORBIDDEN:
    'Tài khoản hiện tại không có quyền thực hiện thao tác này. Quản trị viên sử dụng khu vực Quản trị nội dung & Tài khoản.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.',
  CONSENT_REQUIRED:
    'Cần người giám hộ đọc và xác nhận đồng ý bảo vệ dữ liệu trước khi bắt đầu ghi âm.',
  SESSION_CLOSED: 'Phiên luyện đã hết hạn. Nhấn ghi âm để mở phiên mới.',
  SESSION_BUSY: 'Đang có lượt ghi âm chờ xử lý. Vui lòng đợi vài giây rồi thử lại.',
  ATTEMPTS_EXHAUSTED:
    'Đã hoàn tất đủ số lượt của phiên này. Mình có thể bắt đầu phiên mới hoặc chọn bài khác nhé.',
  TECHNICAL_QUOTA:
    'Phiên này đã chạm giới hạn kỹ thuật tạm thời. Mình nghỉ một chút rồi mở phiên mới nhé.',
  QUEUE_BUSY: 'Hệ thống đang xử lý nhiều lượt cùng lúc. Mình chờ vài giây rồi thử lại nhé.',
  EXERCISE_UNAVAILABLE:
    'Bài luyện này hiện chưa sẵn sàng cho nhóm tuổi đã chọn. Hãy chọn bài khác trong danh sách.',
  UNSUPPORTED_MEDIA:
    'Định dạng âm thanh chưa tương thích trên trình duyệt này. Trục trặc kỹ thuật không tính là của bé.',
  PAYLOAD_TOO_LARGE:
    'Bản ghi âm vượt quá dung lượng cho phép (4 MB). Mình thử thu âm ngắn gọn hơn nhé.',
  UPLOAD_EXPIRED: 'Lượt chờ tải âm thanh đã hết thời gian. Nhấn ghi âm để mở lượt mới nhé.',
  UPLOAD_IN_PROGRESS: 'Bản ghi âm đang được tải lên. Vui lòng đợi giây lát.',
  STORAGE_UNAVAILABLE: 'Kho lưu trữ âm thanh tạm thời bận. Mình thử lại sau ít giây nhé.',
  IDEMPOTENCY_CONFLICT: 'Yêu cầu thu âm đang được xử lý. Vui lòng đợi giây lát.',
  LEASE_BUSY: 'Lượt luyện đang được xử lý trên hệ thống. Vui lòng đợi kết quả.',
  ASR_NO_TRANSCRIPT:
    'Máy chưa nghe rõ lời trong lượt vừa rồi — không phải do bé. Mình đặt thiết bị gần hơn rồi thử lại nhé.',
  MIC_DISCONNECTED:
    'Micro vừa ngắt kết nối hoặc gián đoạn giữa chừng. Bản ghi dở đã được hủy, mình kiểm tra micro rồi thử lại nhé.',
  MIC_PERMISSION_DENIED:
    'Trình duyệt chưa mở quyền micro. Người lớn mở cài đặt trình duyệt để bật micro giúp bé nhé.',
  INVALID_INPUT: 'Thông tin nhập vào chưa hợp lệ. Vui lòng kiểm tra lại.',
  RATE_LIMITED: 'Thao tác quá nhanh. Vui lòng chờ một chút rồi thử lại.',
  NETWORK_ERROR: 'Chưa kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.',
};

export const WORKSPACE_ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu chưa khớp.',
  NOT_FOUND: 'Không có dữ liệu hoặc quyền đã bị thu hồi. Hãy tải lại danh sách.',
  FORBIDDEN: 'Tài khoản hiện tại không có quyền truy cập mục này.',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  CONSENT_REQUIRED:
    'Hồ sơ chưa có đồng ý hiện hành. Quay về màn hình luyện tập để cấp quyền thu âm.',
  REVIEW_CONFLICT:
    'Đã có revision khác. Tải lại báo cáo và mở lượt này để xem trước khi quyết định lại.',
  REVIEW_NOT_ALLOWED:
    'Chỉ review lượt đã xử lý âm thanh hợp lệ, không review lỗi kỹ thuật.',
  PLAN_CONFLICT:
    'Kế hoạch luyện tập vừa có revision mới. Vui lòng tải lại trước khi lưu thay đổi.',
  INVALID_INPUT:
    'Thông tin nhập vào chưa hợp lệ. Kiểm tra định dạng email, mật khẩu (tối thiểu 12 ký tự), khoảng ngày (tối đa 31 ngày) hoặc lý do (10–500 ký tự).',
  VALIDATION_ERROR: 'Thông tin nhập vào chưa hợp lệ. Kiểm tra lại các trường bắt buộc.',
  REPORT_TOO_LARGE: 'Khoảng ngày có quá nhiều phiên; hãy chọn khoảng ngắn hơn.',
  RATE_LIMITED: 'Nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau ít phút.',
  AUDIO_UNAVAILABLE: 'Bản ghi âm đã bị thu hồi hoặc hết hạn lưu trữ.',
  PROMPT_IMAGE_REQUIRED: 'Bài gọi tên qua tranh cần đường dẫn ảnh hợp lệ trong kho media.',
  MODEL_AUDIO_REQUIRED: 'Bài nghe và nhắc lại cần đường dẫn âm thanh mẫu hợp lệ.',
  MEDIA_NOT_FOUND: 'Không tìm thấy tệp media trong kho nội bộ.',
  UNSUPPORTED_MEDIA_FORMAT: 'Định dạng tệp media không hợp lệ hoặc không khớp định dạng tệp thực tế.',
  UNSUPPORTED_MEDIA: 'Định dạng tệp media không được hỗ trợ.',
  INVALID_MEDIA_ASSET: 'Đường dẫn tệp media không hợp lệ hoặc không nằm trong kho nội bộ.',
  CONTENT_MEDIA_NOT_READY:
    'Bài luyện chưa đủ điều kiện media hoặc bản quyền đã kiểm chứng để phê duyệt hiển thị.',
  NO_PENDING_EMAIL_CHANGE:
    'Không có yêu cầu đổi email nào đang chờ xác nhận. Vui lòng gửi lại yêu cầu đổi email mới.',
  EMAIL_UNCHANGED: 'Địa chỉ email mới trùng với email hiện tại của tài khoản.',
  EMAIL_ALREADY_IN_USE: 'Địa chỉ email này đã được sử dụng bởi một tài khoản khác.',
  EMAIL_EXISTS: 'Địa chỉ email này đã được đăng ký. Hãy chuyển sang đăng nhập.',
  ACCOUNT_EXISTS: 'Địa chỉ email này đã có tài khoản. Hãy chuyển sang đăng nhập.',
  EMAIL_VERIFICATION_REQUIRED:
    'Địa chỉ email chưa xác thực. Vui lòng hoàn tất xác thực mã OTP qua email.',
  PASSWORD_UNCHANGED: 'Mật khẩu mới cần khác với mật khẩu hiện tại.',
  WEAK_PASSWORD: 'Mật khẩu cần tối thiểu 12 ký tự, bao gồm chữ cái và chữ số.',
  OTP_REQUIRED: 'Cần xác thực bằng mã OTP 6 chữ số gửi qua email.',
  OTP_INVALID: 'Mã OTP chưa khớp. Vui lòng kiểm tra lại hộp thư.',
  OTP_EXPIRED: 'Mã OTP đã hết hạn (5 phút). Vui lòng bấm "Gửi lại mã OTP".',
  OTP_ALREADY_USED: 'Mã OTP này đã được sử dụng. Vui lòng yêu cầu mã mới.',
  OTP_SUPERSEDED: 'Đã có mã OTP mới hơn được gửi. Hãy nhập mã trong email mới nhất.',
  OTP_LOCKED: 'Đã nhập chưa khớp quá 5 lần. Mã OTP này đã tạm khóa, hãy gửi lại mã mới.',
  OTP_MAX_ATTEMPTS: 'Đã nhập chưa khớp quá 5 lần. Mã OTP này đã tạm khóa, hãy gửi lại mã mới.',
  OTP_COOLDOWN: 'Vui lòng đợi đủ 60 giây trước khi yêu cầu gửi lại mã OTP.',
  OTP_RATE_LIMITED: 'Bạn yêu cầu mã OTP quá nhanh. Vui lòng đợi ít phút rồi thử lại.',
  OTP_HOURLY_LIMIT: 'Đã chạm giới hạn 5 mã OTP mỗi giờ cho địa chỉ email này. Vui lòng thử lại sau.',
  MFA_TOKEN_INVALID: 'Phiên xác thực hai lớp không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
  MFA_TOKEN_INVALID_OR_EXPIRED:
    'Phiên xác thực hai lớp đã hết hạn. Vui lòng đăng nhập lại từ đầu.',
  ADMIN_2FA_REQUIRED: 'Tài khoản Quản trị viên bắt buộc xác thực 2 lớp qua email.',
  ADMIN_MFA_REQUIRED: 'Tài khoản Quản trị viên không thể tắt xác thực 2 lớp qua email.',
  ACCOUNT_LOCKED: 'Tài khoản đang tạm khóa để bảo vệ an toàn. Vui lòng thử lại sau.',
  REFRESH_REUSED: 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.',
  TOTP_REQUIRED: 'Vui lòng nhập mã xác thực 2 lớp 6 chữ số.',
  TOTP_NOT_INITIALIZED: 'Chưa khởi tạo thiết lập mã xác thực 2 lớp cho tài khoản này.',
  INVALID_TOTP: 'Mã xác thực 2 lớp chưa khớp. Vui lòng kiểm tra lại.',
  INVITATION_EXPIRED: 'Mã lời mời đã hết hạn hiệu lực.',
  INVITATION_USED: 'Mã lời mời này đã được sử dụng trước đó.',
  RESET_CODE_EXPIRED: 'Mã khôi phục mật khẩu đã hết hạn. Vui lòng yêu cầu mã mới.',
  RESET_CODE_USED: 'Mã khôi phục mật khẩu này đã được sử dụng.',
  ASR_NO_TRANSCRIPT: 'Không ghi nhận được nội dung lời nói rõ ràng trong bản thu vừa rồi.',
  MIC_DISCONNECTED: 'Thiết bị thu âm bị ngắt kết nối giữa chừng. Vui lòng kiểm tra lại micro.',
  MIC_PERMISSION_DENIED: 'Trình duyệt chưa được cấp quyền truy cập micro.',
  STORAGE_UNAVAILABLE: 'Dịch vụ lưu trữ nội bộ đang tạm bận. Vui lòng thử lại sau.',
  NETWORK_ERROR: 'Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.',
};

export function friendlyPracticeError(raw: string): string {
  if (!raw) return '';
  if (PRACTICE_ERROR_MESSAGES[raw]) return PRACTICE_ERROR_MESSAGES[raw];
  if (WORKSPACE_ERROR_MESSAGES[raw]) return WORKSPACE_ERROR_MESSAGES[raw];
  if (/^[A-Z0-9_]+$/.test(raw)) {
    return 'Hệ thống đang bận hoặc chưa xác nhận được thao tác. Trục trặc kỹ thuật không tính là của bé.';
  }
  return raw;
}

export function friendlyWorkspaceError(cause: unknown): string {
  const code = cause instanceof Error ? cause.message : String(cause ?? '');
  return (
    WORKSPACE_ERROR_MESSAGES[code] ??
    PRACTICE_ERROR_MESSAGES[code] ??
    'Chưa xác nhận được từ máy chủ. Tải lại để biết trạng thái; không tự ghi đè hoặc gửi quyết định mới.'
  );
}

export const STAGE_STEP_LABELS: Record<string, string> = {
  IDLE: 'Đến lượt bé',
  PERMISSION_REQUEST: 'Đang mở micro…',
  RECORDING: 'Đang nghe bé nói…',
  UPLOADING: 'Đang gửi bản ghi…',
  WAITING: 'Chim Chích đang nghe…',
  FEEDBACK: 'Đã hoàn tất lượt nói',
  INTERRUPTED: 'Lượt nói tạm dừng, mình thử lại nhé',
  CLOSING: 'Đang lưu phiên luyện…',
  ERROR: 'Cần kiểm tra kỹ thuật',
};

export function friendlyStageLabel(stage: string, playingModelAudio = false): string {
  if (playingModelAudio) return 'Nghe mẫu phát âm';
  return STAGE_STEP_LABELS[stage] ?? 'Đến lượt bé';
}

export const ROLE_VIETNAMESE_LABELS: Record<string, string> = {
  PARENT: 'Phụ huynh · Gia đình',
  CO_GUARDIAN: 'Đồng giám hộ',
  SPECIALIST: 'Đồng hành chuyên môn',
  SUPERVISOR: 'Giám sát chuyên môn',
  CONTENT_EDITOR: 'Biên tập viên Nội dung 5 chặng',
  ADMIN: 'Quản trị hệ thống & Học liệu',
  AUDITOR: 'Kiểm tra vận hành',
};

export const decisionLabels: Record<string, string> = {
  TARGET_MATCHED: 'Khớp nội dung',
  NOT_MATCHED: 'Chưa khớp nội dung',
  NEEDS_REVIEW: 'Cần người lớn xem lại',
  INSUFFICIENT_DATA: 'Chưa đủ quan sát',
  CRITERIA_NOT_MET: 'Chưa đạt quy tắc thử nghiệm',
  PRACTICE_CRITERIA_MET: 'Đạt quy tắc thử nghiệm, chưa hiệu chuẩn',
  NOT_EVALUATED_WINDOW: 'Chỉ xét quy tắc trong cửa sổ 14 ngày',
};
