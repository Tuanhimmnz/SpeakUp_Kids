export const STAGE_CARD_TONE_CLASSES: readonly string[] = [
  'tone-teal',
  'tone-amber',
  'tone-purple',
  'tone-teal',
  'tone-amber',
];

export const HERO_STAT_PILLS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: '2.606 bài', label: '10 nhóm đối âm & 320 bài Bắc – Nam' },
  { value: '5 chặng', label: 'Từ âm đơn đến kể chuyện trên 5 đảo' },
  { value: '3 vai trò', label: 'Phụ huynh · Chuyên viên · Quản trị' },
  { value: '5 trò chơi', label: 'Tương tác vui bằng giọng nói' },
];

export const ABOUT_SECTION_JUMPS: ReadonlyArray<{
  id: string;
  num: string;
  label: string;
}> = [
  { id: 'tam-nhin', num: '01', label: 'Hai bề mặt cho bé & gia đình' },
  { id: 'thanh-dieu', num: '02', label: '6 thanh điệu tiếng Việt' },
  { id: 'hanh-trinh', num: '03', label: 'Lộ trình 5 chặng luyện nói' },
  { id: 'vai-tro', num: '04', label: 'Vai trò đồng hành' },
  { id: 'bao-mat', num: '05', label: 'Quyền riêng tư & phạm vi hỗ trợ' },
  { id: 'phap-ly', num: '06', label: 'Cam kết bảo vệ dữ liệu trẻ em' },
  { id: 'hoi-dap', num: '07', label: 'Câu hỏi thường gặp' },
];

export const JOURNEY_STEPS: ReadonlyArray<{
  num: string;
  step: string;
  title: string;
  mode: string;
  description: string;
}> = [
  {
    num: '01',
    step: 'Bước 1',
    title: 'Nghe mẫu rõ ràng 1.0x hoặc 0.8x',
    mode: 'Nghe mẫu · Đố tranh',
    description: 'Bé nghe giọng đọc người thật ấm áp kết hợp tranh minh họa ẩn chữ gợi ý.',
  },
  {
    num: '02',
    step: 'Bước 2',
    title: 'Cất lời qua 5 hòn đảo & 5 trò chơi',
    mode: 'Tương tác giọng nói',
    description: 'Khi bố mẹ bật thu âm, bé luyện nói vui vẻ và sưu tầm 12 nhãn dán khích lệ.',
  },
  {
    num: '03',
    step: 'Bước 3',
    title: 'Luôn khen ngợi nỗ lực của bé',
    mode: 'Không thang đo',
    description: 'Mọi lượt nói hợp lệ đều nhận lời khen ấm áp; âm chưa rõ không tính vào lượt tập.',
  },
  {
    num: '04',
    step: 'Bước 4',
    title: 'Bố mẹ xem tiến độ & gợi ý 5 phút tối nay',
    mode: 'Không gian người lớn',
    description: 'Đối chiếu từng tiếng tại Phòng thử giọng & Lộ trình 10 nhóm đối âm cùng con.',
  },
];

export const ARCHITECTURE_PILLARS: ReadonlyArray<{
  badge: string;
  title: string;
  description: string;
}> = [
  {
    badge: 'Quyền của bố mẹ',
    title: 'Bật hoặc tắt thu âm bất cứ lúc nào',
    description: 'Hồ sơ chỉ dùng biệt danh ở nhà; khi tắt đồng ý, mọi lượt thu chờ xử lý dừng ngay.',
  },
  {
    badge: 'Minh bạch gợi ý',
    title: 'Tách biệt gợi ý tự động & dữ liệu riêng tư',
    description: 'Mọi gợi ý tự động đều gắn nhãn rõ ràng và tuyệt đối không gửi thông tin cá nhân của bé.',
  },
  {
    badge: 'An toàn thiết bị',
    title: 'Không lưu dấu vết đăng nhập trên máy chung',
    description: 'Chỉ bố mẹ hoặc người đồng hành được gia đình mời mới mở nghe lại bản thu của con.',
  },
  {
    badge: 'Kho học liệu sạch',
    title: '2.606 bài luyện nói & 320 bài Bắc – Nam',
    description: 'Bao phủ 10 nhóm đối âm tiếng Việt, đồng dao và 56 truyện kể tương tác gần gũi.',
  },
];

export const VN_LAW_COMPLIANCE_ITEMS: ReadonlyArray<{
  code: string;
  title: string;
  summary: string;
}> = [
  {
    code: 'Luật BVDLCN 91/2025/QH15',
    title: 'Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15',
    summary: 'Đồng ý thu âm tường minh theo từng bé, rút lại đồng ý và xóa dữ liệu bất cứ lúc nào.',
  },
  {
    code: 'Nghị định 356/2025/NĐ-CP',
    title: 'Nghị định 356/2025/NĐ-CP',
    summary: 'Chỉ lưu biệt danh và nhóm tuổi; tự động dọn sạch tệp âm thanh khi xóa hồ sơ hoặc quá 30 ngày.',
  },
  {
    code: 'Luật Trẻ em 102/2016/QH13',
    title: 'Luật Trẻ em 102/2016/QH13',
    summary: 'Tách biệt hoàn toàn Góc của Bé khỏi nhận xét chi tiết của người lớn.',
  },
  {
    code: 'Luật An ninh mạng 24/2018/QH14',
    title: 'Luật An ninh mạng 24/2018/QH14',
    summary: 'Kiểm tra đúng quyền gia đình trước mọi lượt nghe lại bản thu của trẻ.',
  },
  {
    code: 'Luật An ninh mạng 116/2025/QH15',
    title: 'Luật An ninh mạng 116/2025/QH15',
    summary: 'Lưu trữ bản thu khép kín, không chia sẻ cho bên quảng cáo và ẩn định danh email.',
  },
  {
    code: 'Luật CNCNS/TTNT 134/2025/QH15',
    title: 'Luật Công nghiệp công nghệ số / TTNT 134/2025/QH15',
    summary: 'Công bố rõ giới hạn hỗ trợ tại nhà và gắn nhãn minh bạch cho mọi gợi ý tự động.',
  },
];

export const ABOUT_FAQ_ITEMS: ReadonlyArray<{
  id: string;
  question: string;
  answer: string;
}> = [
  {
    id: 'purpose',
    question: 'SpeakUp Kids giúp bé luyện nói tiếng Việt như thế nào?',
    answer:
      'SpeakUp Kids là công cụ giáo dục phi lâm sàng giúp bé 4–8 tuổi tập phát âm mỗi ngày qua lộ trình 5 chặng và 5 trò chơi giọng nói vui vẻ cùng gia đình.',
  },
  {
    id: 'child-surface',
    question: 'Vì sao màn hình của bé luôn khen ngợi mọi lượt nói hợp lệ?',
    answer:
      'Cảm giác an toàn giúp trẻ mạnh dạn cất lời; nhận xét từng âm tiết và lịch sử quan sát được giữ riêng trong khu vực của bố mẹ.',
  },
  {
    id: 'consent-privacy',
    question: 'Gia đình kiểm soát dữ liệu giọng nói ra sao?',
    answer:
      'Hồ sơ chỉ dùng biệt danh ở nhà; bố mẹ chủ động bật/tắt thu âm, xóa dữ liệu tận gốc và cấp mã mời đồng hành có hiệu lực 24 giờ.',
  },
  {
    id: 'tones-topics',
    question: 'Kho bài học gồm những nội dung nào?',
    answer:
      '2.606 bài đã duyệt theo 5 chặng và 30 chủ đề đời sống, gồm 10 nhóm đối âm (L/N, TR/CH, S/X, R/D/GI, âm cuối), 320 bài Bắc – Nam và 56 truyện kể.',
  },
];
