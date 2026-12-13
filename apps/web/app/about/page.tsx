'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
} from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { PopIcon } from '../_ui/icons';
import {
  InteractivePersonaShowcase,
  SonicWaveIllustration,
  VietnameseToneExplorer,
} from '../_ui/kinetic-primitives';
import { resolveMediaHref } from '../_ui/media-url';
import { HandHighlight, Sticker } from '../_ui/pop-primitives';
import { getAppSession, subscribeMemorySession } from '../_ui/session-store';

const DEFAULT_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

const STAGE_CARD_TONE_CLASSES: readonly string[] = [
  'tone-teal',
  'tone-amber',
  'tone-purple',
  'tone-teal',
  'tone-amber',
];

const HERO_STAT_PILLS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: '2.606 bài', label: 'Đã duyệt qua 10 nhóm đối âm & 320 bài Bắc – Nam' },
  { value: '5 chặng', label: 'Từ âm đơn đến kể chuyện trên 5 hòn đảo' },
  { value: '3 vai trò', label: 'Phụ huynh · Chuyên viên · Quản trị đồng hành' },
  { value: '5 trò chơi', label: 'Điều khiển trực tiếp bằng giọng nói' },
];

const ABOUT_TOC_ITEMS: ReadonlyArray<{
  id: string;
  num: string;
  label: string;
}> = [
  { id: 'tam-nhin', num: '01', label: 'Tầm nhìn & Định vị phi lâm sàng' },
  { id: 'thanh-dieu', num: '02', label: 'Bản đồ 6 thanh điệu tiếng Việt' },
  { id: 'hanh-trinh', num: '03', label: 'Lộ trình 5 chặng từ âm đơn đến kể chuyện' },
  { id: 'vai-tro', num: '04', label: 'Không gian 3 vai trò đồng hành' },
  { id: 'bao-mat', num: '05', label: 'Kiến trúc bảo vệ riêng tư & Thực nghiệm' },
  { id: 'phap-ly', num: '06', label: 'Thiết kế tham chiếu quy định bảo vệ dữ liệu & trẻ em' },
  { id: 'hoi-dap', num: '07', label: 'Câu hỏi thường gặp' },
];

const JOURNEY_STEPS: ReadonlyArray<{
  step: string;
  title: string;
  mode: string;
  description: string;
}> = [
  {
    step: 'Bước 01',
    title: 'Nghe giọng đọc mẫu rõ ràng & quan sát minh họa vị trí môi lưỡi',
    mode: 'Nghe mẫu nhắc lại · Đố tranh vui · Chọn từ nói',
    description:
      'Trẻ nghe giọng đọc người thật ấm áp ở tốc độ tự nhiên 1.0x hoặc chậm rõ 0.8x, kết hợp tranh minh họa trực quan không lộ đáp án trên thẻ đố tranh.',
  },
  {
    step: 'Bước 02',
    title: 'Cất lời tự nhiên qua Kho Bé 5 Thế Giới, 5 trò chơi giọng nói & Sổ nhãn dán 12 huy hiệu tương tác',
    mode: 'Luyện tập tương tác · Phản hồi tức thì',
    description:
      'Khi phụ huynh bật đồng ý thu âm, micro đón nhận giọng nói của trẻ trong Kho Bé 5 Thế Giới (Bản đồ 5 hòn đảo, Khởi động môi lưỡi, Đoàn tàu tách tiếng), 5 trò chơi tương tác và Sổ nhãn dán 12 huy hiệu tương tác ấm áp.',
  },
  {
    step: 'Bước 03',
    title: 'Khích lệ nỗ lực đồng nhất cho bé',
    mode: 'Bề mặt Góc của Bé · Không thang đo',
    description:
      'Mọi lượt nói hợp lệ đều nhận lời khen ấm áp và huy hiệu sao khích lệ như nhau; tín hiệu âm thanh chưa rõ luôn được tách riêng và không tính vào lượt luyện của bé.',
  },
  {
    step: 'Bước 04',
    title: 'Đối chiếu từng âm tiết & theo dõi tiến độ minh bạch cho bố mẹ',
    mode: 'Phụ huynh · Chuyên viên · Quản trị',
    description:
      'Người lớn mở xem đối chiếu từng âm tiết tại Phòng thử giọng & Lộ trình 10 nhóm đối âm, nghe lại bản thu qua cổng bảo mật và điều chỉnh kế hoạch luyện tập 5 chặng tại nhà.',
  },
];

const ARCHITECTURE_PILLARS: ReadonlyArray<{
  badge: string;
  title: string;
  description: string;
}> = [
  {
    badge: 'Bảo vệ đồng ý dữ liệu',
    title: 'Bố mẹ làm chủ quyền thu âm & thu hồi tức thì',
    description:
      'Người giám hộ chủ động bật hoặc rút lại quyền thu âm cho từng hồ sơ biệt danh của bé (tham chiếu Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, Nghị định 356/2025/NĐ-CP, Luật Trẻ em 102/2016/QH13, Luật An ninh mạng 24/2018/QH14 & 116/2025/QH15). Ngay khi rút lại đồng ý, mọi bản thu đang chờ xử lý đều dừng lại tức thì.',
  },
  {
    badge: 'Phân định trách nhiệm AI',
    title: 'Lắng nghe tiếng Việt & Gợi ý mẹo tập chỉ gửi từ vựng',
    description:
      'Bộ nhận diện lời nói tiếng Việt trên Phòng thử giọng & Lộ trình 10 nhóm đối âm và trợ lý gợi ý trò chơi cho phụ huynh luôn gắn nhãn "Do AI tạo · Có thể chưa chính xác" tham chiếu Luật 134/2025/QH15; phần gợi ý trò chơi chỉ gửi từ vựng văn bản công khai, tuyệt đối không gửi giọng nói hay thông tin của bé.',
  },
  {
    badge: 'Riêng tư trên thiết bị chung',
    title: 'Không lưu dấu vết đăng nhập trên trình duyệt chung',
    description:
      'Phiên đăng nhập chỉ giữ tạm thời khi đang mở ứng dụng, không lưu lâu dài trên máy dùng chung. Bản thu của bé chỉ phát lại cho đúng bố mẹ hoặc người đồng hành được gia đình cho phép.',
  },
  {
    badge: 'Minh bạch học liệu',
    title: '2.606 bài luyện nói đã duyệt & 3.223 tệp giọng đọc mẫu',
    description:
      '2.606 bài luyện nói đã duyệt đồng bộ trên Web và thiết bị di động (bao phủ 7 nhóm âm đầu/thanh, 3 nhóm phụ âm cuối, 350 cặp đối âm 2 chiều và 320 bài song giọng Bắc – Nam), sắp xếp từ âm đơn đến 56 truyện kể phân nhánh.',
  },
];

const VN_LAW_COMPLIANCE_ITEMS: ReadonlyArray<{
  code: string;
  title: string;
  scope: string;
  implementation: string;
}> = [
  {
    code: 'Luật BVDLCN 91/2025/QH15',
    title: 'Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15',
    scope: 'Quyền đồng ý tường minh, quyền rút lại đồng ý và quyền xóa dữ liệu cá nhân nhạy cảm.',
    implementation:
      'Tách riêng công tắc đồng ý thu âm giọng nói cho từng bé; khi bố mẹ rút lại đồng ý, mọi lượt thu đang chờ sẽ dừng xử lý ngay lập tức.',
  },
  {
    code: 'Nghị định 356/2025/NĐ-CP',
    title: 'Nghị định 356/2025/NĐ-CP hướng dẫn Luật BVDLCN',
    scope: 'Kiểm soát xử lý dữ liệu trẻ em, nhật ký vận hành minh bạch và giới hạn mục đích lưu trữ.',
    implementation:
      'Hồ sơ chỉ dùng biệt danh ở nhà và nhóm tuổi (4–6, 7–8); xóa tận gốc toàn bộ tệp âm thanh khi gia đình xóa hồ sơ hoặc quá 30 ngày.',
  },
  {
    code: 'Luật Trẻ em 102/2016/QH13',
    title: 'Luật Trẻ em 102/2016/QH13 (Điều 21 & Điều 54)',
    scope: 'Bảo vệ bí mật đời sống riêng tư và lợi ích tốt nhất của trẻ em trong môi trường giáo dục.',
    implementation:
      'Bề mặt Góc của Bé ẩn hoàn toàn chi tiết nhận xét người lớn trong lúc trẻ đang tập; chỉ mở sao khích lệ và bản thu nghe lại khi phụ huynh chủ động bấm xem.',
  },
  {
    code: 'Luật An ninh mạng 24/2018/QH14',
    title: 'Luật An ninh mạng 24/2018/QH14 (Điều 26 & Điều 29)',
    scope: 'Bảo vệ trẻ em trên không gian mạng và kiểm soát truy cập tài nguyên riêng tư.',
    implementation:
      'Mọi lượt nghe lại bản thu đều kiểm tra đúng quyền bố mẹ hoặc người đồng hành đang được gia đình ủy quyền và không lưu bản sao tạm trên trình duyệt.',
  },
  {
    code: 'Luật An ninh mạng 116/2025/QH15',
    title: 'Luật An ninh mạng 116/2025/QH15',
    scope: 'An toàn hạ tầng dịch vụ số, bảo vệ kho lưu trữ riêng tư và không lộ thông tin định danh.',
    implementation:
      'Kho lưu trữ bản thu và bộ nhận diện giọng nói vận hành khép kín nội bộ; không chia sẻ âm thanh cho bên quảng cáo và không ghi lộ email đầy đủ.',
  },
  {
    code: 'Luật CNCNS/TTNT 134/2025/QH15',
    title: 'Luật Công nghiệp công nghệ số / TTNT 134/2025/QH15',
    scope: 'Minh bạch hệ thống trí tuệ nhân tạo, công bố giới hạn hỗ trợ và gắn nhãn gợi ý tự động.',
    implementation:
      'Nêu rõ phạm vi hỗ trợ luyện tập tại nhà chưa thay thế chuyên gia và luôn gắn nhãn nhận biết rõ ràng trên mọi gợi ý tự động cho người lớn.',
  },
];

const ABOUT_FAQ_ITEMS: ReadonlyArray<{
  id: string;
  question: string;
  answer: string;
}> = [
  {
    id: 'purpose',
    question: 'SpeakUp Kids đóng vai trò gì trong hành trình tập nói tiếng Việt của bé?',
    answer:
      'SpeakUp Kids là công cụ giáo dục phi lâm sàng hỗ trợ bé luyện nói tiếng Việt mỗi ngày theo lộ trình 5 chặng từ âm đơn đến kể chuyện và 5 trò chơi điều khiển bằng giọng nói cùng gia đình. Ứng dụng tập trung tạo thói quen giao tiếp vui vẻ, không đặt nặng thang đo hay xếp hạng.',
  },
  {
    id: 'child-surface',
    question: 'Vì sao màn hình của bé luôn khen ngợi nỗ lực giống nhau cho mọi lượt nói hợp lệ?',
    answer:
      'Ở lứa tuổi mầm non và đầu tiểu học, cảm giác an toàn giúp trẻ mạnh dạn cất lời. Do đó bề mặt của bé luôn khích lệ sự tham gia bằng lời khen ấm áp, trong khi văn bản máy nhận dạng và thống kê lượt quan sát chỉ mở trong không gian riêng của người lớn.',
  },
  {
    id: 'consent-privacy',
    question: 'Gia đình kiểm soát dữ liệu giọng nói và quyền đồng hành như thế nào?',
    answer:
      'Hồ sơ của bé chỉ dùng biệt danh ở nhà, không yêu cầu tên khai sinh hay ảnh chụp cá nhân. Phụ huynh bật quyền thu âm qua hộp xác nhận chủ động; mã mời đồng hành một lần có thời hạn 24 giờ và gia đình có thể thu hồi quyền bất cứ lúc nào.',
  },
  {
    id: 'tech-audio',
    question: 'Nếu micro thu nhỏ hoặc môi trường xung quanh có tiếng ồn thì hệ thống xử lý ra sao?',
    answer:
      'Bộ kiểm tra tín hiệu âm thanh tách riêng trường hợp khoảng lặng, âm đầu vào nhỏ hoặc gián đoạn kết nối mạng để nhắc nhẹ nhàng cho gia đình điều chỉnh vị trí micro, hoàn toàn không tính vào lượt luyện của bé.',
  },
  {
    id: 'tones-topics',
    question: 'Kho học liệu tiếng Việt được tổ chức theo cấu trúc nào để dễ lựa chọn bài?',
    answer:
      '2.606 bài luyện nói đã duyệt được sắp xếp theo lộ trình 5 chặng từ âm đơn đến kể chuyện trên 5 hòn đảo và 30 chủ đề gần gũi, bao phủ các cặp đối âm L/N · TR/CH · S/X · R/D/GI · âm cuối -N/-NG · -T/-C · -M/-P, 320 bài song giọng Bắc – Nam, đồng dao và 56 truyện kể phân nhánh.',
  },
];

export function AboutProductShowcase({
  apiUrl = DEFAULT_API_URL,
}: {
  apiUrl?: string;
}) {
  const [userRole, setUserRole] = useState<string | undefined>(() => getAppSession().user?.role);
  const [userEmail, setUserEmail] = useState<string | undefined>(
    () => getAppSession().user?.maskedEmail,
  );
  const [activeChapterId, setActiveChapterId] = useState<string>('tam-nhin');

  useEffect(() => {
    return subscribeMemorySession(() => {
      const snap = getAppSession();
      setUserRole(snap.user?.role);
      setUserEmail(snap.user?.maskedEmail);
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.target.id) {
            setActiveChapterId(entry.target.id);
          }
        }
      },
      { rootMargin: '-18% 0px -65% 0px', threshold: 0.05 },
    );

    for (const item of ABOUT_TOC_ITEMS) {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  return (
    <main id="speakup-main-content" tabIndex={-1} className="about-page-root" data-testid="about.root">
      <AppHeader surface="about" userRole={userRole} userEmail={userEmail} />

      <section className="panel about-hero-card" data-testid="about.hero">
        <div className="about-hero-grid">
          <div className="about-hero-copy">
            <div className="about-hero-sticker-row">
              <Sticker seedKey="about-hero-pop" tone="sun" icon="sparkles">
                Hành trình 7 chương
              </Sticker>
              <p className="eyebrow">
                CÔNG CỤ GIÁO DỤC PHI LÂM SÀNG · LỘ TRÌNH 5 CHẶNG TỪ ÂM ĐƠN ĐẾN KỂ CHUYỆN
              </p>
            </div>
            <h1>
              Không Gian Luyện Nói Tiếng Việt{' '}
              <HandHighlight tone="sun">Ấm Áp, An Toàn</HandHighlight> &amp; Minh Bạch
            </h1>
            <p className="muted about-editorial-prose">
              Đồng hành cùng bé 4–8 tuổi qua 2.606 bài luyện nói đã duyệt, giọng đọc đa vùng miền ấm
              áp, 5 trò chơi điều khiển bằng giọng nói và không gian hai bề mặt an toàn cho cả gia
              đình.
            </p>

            <div
              className="about-editorial-stats"
              role="list"
              aria-label="Thông số nền tảng đã kiểm chứng"
              data-testid="about.hero.stats"
            >
              {HERO_STAT_PILLS.map(stat => (
                <div key={stat.label} className="about-editorial-stat" role="listitem">
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                </div>
              ))}
            </div>

            <div className="actions">
              <Link href="/" className="button-link" data-testid="about.goto-home">
                <PopIcon name="mic" size={18} />
                <span>Bắt đầu luyện nói cùng bé</span>
              </Link>
            </div>
          </div>

          <div className="about-hero-visual">
            <SonicWaveIllustration state="hello" />
            <p className="muted">
              Chim Chích đồng hành qua 6 trạng thái biểu cảm thân thiện, tôn trọng chế độ giảm chuyển
              động của thiết bị.
            </p>
          </div>
        </div>
      </section>

      <div className="about-layout-grid">
        <aside className="about-toc" aria-label="Mục lục 7 chương" data-testid="about.toc">
          <div className="about-toc-title">Mục lục 7 chương</div>
          <nav
            className="about-section-nav"
            aria-label="Mục lục trang giới thiệu sản phẩm"
            data-testid="about.section-nav"
          >
            {ABOUT_TOC_ITEMS.map(item => (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={activeChapterId === item.id ? 'location' : undefined}
                className={
                  activeChapterId === item.id
                    ? 'about-section-link active'
                    : 'about-section-link'
                }
                onClick={() => setActiveChapterId(item.id)}
              >
                <span className="about-chapter-num">{item.num}</span>
                <span>{item.label}</span>
              </a>
            ))}
          </nav>
        </aside>

        <div className="about-content-column">
          <section
            id="tam-nhin"
            className="about-chapter"
            aria-label="Tầm nhìn và định vị phi lâm sàng"
            data-testid="about.section.ethics"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">
                  CHƯƠNG 01 · TẦM NHÌN &amp; NGUYÊN TẮC ĐẠO ĐỨC PHI LÂM SÀNG
                </p>
                <h2>Thiết Kế Hai Bề Mặt: Dịu Dàng Với Trẻ — Tường Minh Với Người Lớn</h2>
                <p className="muted about-editorial-prose">
                  Mỗi quyết định giao diện đều đặt sự an tâm tâm lý của trẻ lên trước hết, vận hành
                  tinh gọn qua 3 vai trò chính (Phụ huynh · Chuyên viên · Quản trị) cùng bề mặt Góc
                  của Bé hoàn toàn tách biệt.
                </p>
              </div>
            </div>

            <div className="about-ethics-grid">
              <article className="about-surface-card" data-testid="about.surface.child">
                <span className="badge badge-done">Bề mặt 1 · Góc của Bé</span>
                <h3>Khích lệ nỗ lực tự nhiên, không áp lực thang đo</h3>
                <p className="muted">
                  Thiết kế cho nhóm tuổi 4–6 và 7–8 với vùng chạm lớn, giọng đọc mẫu rõ ràng và câu
                  hướng dẫn ngắn gọn dễ hiểu.
                </p>
                <ul className="persona-highlights-list">
                  <li>
                    Mọi kết quả thu âm hợp lệ đều hiển thị lời khen ấm áp và biểu cảm Chim Chích vui vẻ
                    đồng nhất.
                  </li>
                  <li>
                    Ẩn hoàn toàn chữ mục tiêu trên thẻ Gọi tên tranh để bé tự quan sát hình vẽ và gọi tên.
                  </li>
                  <li>
                    Không đồng hồ đếm ngược, không bảng xếp hạng so sánh, không chuỗi ngày gây lo lắng.
                  </li>
                  <li>
                    Ẩn mặc định phần chi tiết kết quả khi bé đang luyện; phụ huynh bấm 1 chạm mở ngay
                    sao khích lệ và nghe lại bản thu cùng bé.
                  </li>
                </ul>
              </article>

              <article className="about-surface-card" data-testid="about.surface.adult">
                <span className="badge badge-info">Bề mặt 2 · Không gian Người lớn</span>
                <h3>Quan sát theo số lượt thực tế &amp; minh bạch gợi ý tự động</h3>
                <p className="muted">
                  Dành riêng cho phụ huynh, đồng giám hộ và chuyên viên đồng hành trên giao diện sáng
                  hoặc tối dễ nhìn, rõ độ tương phản.
                </p>
                <ul className="persona-highlights-list">
                  <li>
                    Thống kê luôn đi kèm tổng số lượt quan sát hợp lệ, khung thời gian (7, 14, 31 ngày) và
                    múi giờ Việt Nam rõ ràng.
                  </li>
                  <li>
                    Nghe lại bản thu thực tế an toàn kèm lời nói hệ thống ghi nhận và lịch sử ghi chú của
                    gia đình.
                  </li>
                  <li>
                    Hiển thị rõ từng tiếng bé đọc khớp, âm đầu hoặc dấu thanh cần tập thêm để bố mẹ dễ
                    đồng hành.
                  </li>
                  <li>
                    Mọi nội dung gợi ý tự động đều gắn nhãn nhận biết rõ ràng để người lớn chủ động quyết
                    định.
                  </li>
                </ul>
              </article>
            </div>
          </section>

          <section
            id="thanh-dieu"
            className="about-chapter about-chapter-alt"
            aria-label="Bản đồ 6 thanh điệu tiếng Việt"
            data-testid="about.section.tones"
          >
            <VietnameseToneExplorer apiUrl={apiUrl} embedded />
          </section>

          <section
            id="hanh-trinh"
            className="about-chapter"
            aria-label="Hành trình 4 bước luyện nói và lộ trình 5 chặng từ âm đơn đến kể chuyện"
            data-testid="about.section.islands"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">
                  CHƯƠNG 03 · LỘ TRÌNH 5 CHẶNG TỪ ÂM ĐƠN ĐẾN KỂ CHUYỆN
                </p>
                <h2>Hành Trình 4 Bước Qua 5 Quần Đảo Ngôn Ngữ</h2>
                <p className="muted">
                  Mỗi phiên luyện tập kết hợp nhịp nhàng 4 bước sư phạm với 5 hòn đảo đại diện cho lộ
                  trình 5 chặng từ âm đơn đến kể chuyện.
                </p>
              </div>
              <div className="actions">
                <Link href="/library" className="button-link">
                  <PopIcon name="book" size={18} />
                  <span>Duyệt 2.606 bài luyện nói đã duyệt</span>
                  <PopIcon name="arrow-right" size={16} />
                </Link>
              </div>
            </div>

            <div className="about-journey-grid" role="list" aria-label="4 bước luyện nói tiếng Việt">
              {JOURNEY_STEPS.map(item => (
                <article key={item.step} className="about-journey-card" role="listitem">
                  <div className="about-journey-card-head">
                    <span className="badge badge-info">{item.step}</span>
                    <span className="muted">{item.mode}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p className="muted">{item.description}</p>
                </article>
              ))}
            </div>

            <div className="about-islands-grid" role="list" aria-label="Danh sách 5 hòn đảo theo 5 chặng">
              {CURRICULUM_STAGES.map((stageKey, idx) => {
                const stageMeta = CURRICULUM_STAGE_META[stageKey];
                const artHref = resolveMediaHref(apiUrl, stageMeta.islandAsset4d);
                const toneClass = STAGE_CARD_TONE_CLASSES[idx] ?? 'tone-neutral';
                return (
                  <article
                    key={stageKey}
                    role="listitem"
                    className={
                      toneClass === 'tone-teal'
                        ? 'about-island-card tone-teal'
                        : toneClass === 'tone-amber'
                          ? 'about-island-card tone-amber'
                          : toneClass === 'tone-purple'
                            ? 'about-island-card tone-purple'
                            : 'about-island-card tone-neutral'
                    }
                    data-testid={`about.island-card.${stageKey.toLowerCase()}`}
                  >
                    <div className="about-island-card-head">
                      {artHref && (
                        <img
                          src={artHref}
                          alt={`Đảo minh họa ${stageMeta.shortLabel}`}
                          width={64}
                          height={64}
                        />
                      )}
                      <span className="badge badge-done">
                        {stageMeta.shortLabel} ·{' '}
                        {stageMeta.recommendedGame === 'G1'
                          ? 'Bay cùng Nón Lá'
                          : stageMeta.recommendedGame === 'G2'
                            ? 'Pha Lê 6 Thanh'
                            : 'Truyện Kể'}
                      </span>
                    </div>

                    <h3>{stageMeta.title}</h3>
                    <p className="muted">{stageMeta.subtitle}</p>

                    <p className="about-island-card-topics">
                      {stageMeta.targetSyllableRange} · {stageMeta.scientificBasis}
                    </p>
                  </article>
                );
              })}
            </div>
          </section>

          <section
            id="vai-tro"
            className="about-chapter about-chapter-alt"
            aria-label="Không gian vai trò đồng hành"
            data-testid="about.section.roles"
          >
            <InteractivePersonaShowcase apiUrl={apiUrl} embedded />
          </section>

          <section
            id="bao-mat"
            className="about-chapter"
            aria-label="Kiến trúc kỹ thuật 4 tầng và bằng chứng thực nghiệm"
            data-testid="about.section.architecture"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">
                  CHƯƠNG 05 · BẢO VỆ QUYỀN RIÊNG TƯ &amp; GIỚI HẠN HỖ TRỢ TẠI NHÀ
                </p>
                <h2>An Toàn Dữ Liệu Trẻ Em &amp; Minh Bạch Phạm Vi Hỗ Trợ</h2>
                <p className="muted">
                  Toàn bộ bản thu âm, hồ sơ biệt danh và quyền đồng hành đều đặt dưới sự cho phép chủ
                  động của phụ huynh ngay từ thiết kế ban đầu.
                </p>
              </div>
              <div className="actions">
                <Link href="/voice-lab" className="secondary nav-switch-link">
                  <PopIcon name="mic" size={18} />
                  <span>Mở Phòng thử giọng &amp; Lộ trình 10 nhóm đối âm</span>
                </Link>
              </div>
            </div>

            <div className="about-ethics-grid">
              {ARCHITECTURE_PILLARS.map(pillar => (
                <article key={pillar.title} className="about-surface-card">
                  <span className="badge badge-info">{pillar.badge}</span>
                  <h3>{pillar.title}</h3>
                  <p className="muted">{pillar.description}</p>
                </article>
              ))}
            </div>

            <div className="about-evidence-fence" data-testid="about.evidence-fence">
              <span className="badge badge-review">Minh bạch phạm vi hỗ trợ gia đình</span>
              <h3>Giới Hạn Của Công Cụ Luyện Tập Phi Lâm Sàng Tại Nhà</h3>
              <ul className="persona-highlights-list">
                <li>
                  Bộ nhận diện giọng nói tiếng Việt được xây dựng trên nguồn học liệu giọng đọc người
                  lớn mở để hỗ trợ bé tập phản xạ phát âm và chơi trò chơi giọng nói tại nhà cùng bố mẹ.
                </li>
                <li>
                  Kết quả ghi nhận lời nói chỉ mang tính tham khảo đồng hành trong gia đình — chưa hiệu
                  chuẩn trên tập giọng nói trẻ em Việt Nam 4–8 tuổi và không thay thế đánh giá của chuyên
                  viên âm ngữ.
                </li>
                <li>
                  Tạp âm phòng khách, khoảng cách đặt micro hoặc phương ngữ vùng miền đều có thể ảnh
                  hưởng đến kết quả nghe tự động; bố mẹ luôn có thể bấm nghe lại bản thu gốc để khích lệ
                  con sát thực tế nhất.
                </li>
              </ul>
              <details className="about-evidence-footnote">
                <summary>
                  <strong>Ghi chú minh bạch nguồn học liệu &amp; phạm vi kiểm chứng</strong>
                </summary>
                <p
                  className="muted"
                  data-calibration-flag="calibrated=false"
                  data-governance-fence="G5-01 G5-03"
                  data-family-role="CO_GUARDIAN"
                >
                  Giọng đọc mẫu biên soạn từ học liệu mở CC0-1.0; trạng thái hiệu chuẩn giọng trẻ luôn
                  đặt ở chế độ chưa hiệu chuẩn lâm sàng; các mốc đo kiểm thực tế trên dữ liệu trẻ em có
                  đồng ý hợp lệ chưa kích hoạt; mô hình phân quyền gia đình hỗ trợ 7 + 1 vai trò (gồm
                  vai trò Đồng giám hộ).
                </p>
              </details>
            </div>
          </section>

          <section
            id="phap-ly"
            className="about-chapter about-chapter-alt"
            aria-label="Thiết kế tham chiếu quy định bảo vệ dữ liệu và trẻ em"
            data-testid="about.vn-law-section"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">
                  CHƯƠNG 06 · THIẾT KẾ THAM CHIẾU QUY ĐỊNH BẢO VỆ DỮ LIỆU &amp; TRẺ EM
                </p>
                <h2>Thiết Kế Tham Chiếu Quy Định Bảo Vệ Dữ Liệu &amp; Trẻ Em Việt Nam</h2>
                <p className="muted">
                  Kiến trúc dữ liệu, cơ chế đồng ý chủ động và minh bạch AI của SpeakUp Kids được thiết
                  kế tham chiếu 6 văn bản pháp luật Việt Nam về bảo vệ dữ liệu cá nhân, quyền trẻ em, an
                  ninh mạng và công nghiệp công nghệ số (đồ án nghiên cứu học thuật, chưa qua đánh giá
                  chứng nhận pháp lý độc lập).
                </p>
              </div>
            </div>

            <div className="about-law-grid" role="list" aria-label="Bảng tham chiếu 6 văn bản pháp luật Việt Nam">
              {VN_LAW_COMPLIANCE_ITEMS.map(law => (
                <article key={law.code} className="about-law-card" role="listitem">
                  <div className="about-law-card-head">
                    <span className="badge badge-done">{law.code}</span>
                  </div>
                  <h3>{law.title}</h3>
                  <p className="muted">
                    <strong>Phạm vi:</strong> {law.scope} <strong>Thực thi:</strong> {law.implementation}
                  </p>
                </article>
              ))}
            </div>
          </section>

          <section
            id="hoi-dap"
            className="about-chapter"
            aria-label="Câu hỏi thường gặp khi đồng hành cùng con"
            data-testid="about.section.faq"
          >
            <div className="tone-explorer-header">
              <div>
                <p className="about-chapter-kicker">
                  CHƯƠNG 07 · GIẢI ĐÁP NHANH CHO GIA ĐÌNH
                </p>
                <h2>Câu Hỏi Thường Gặp Khi Đồng Hành Cùng Con</h2>
                <p className="muted">
                  Giải đáp ngắn gọn về cách cùng con luyện nói mỗi ngày, bảo vệ quyền riêng tư giọng
                  nói và sử dụng kho bài học trong gia đình.
                </p>
              </div>
            </div>

            <div className="about-faq-list" data-testid="about.faq-list">
              {ABOUT_FAQ_ITEMS.map(faq => (
                <details
                  key={faq.id}
                  className="about-faq-item"
                  data-testid={`about.faq-item.${faq.id}`}
                >
                  <summary>
                    <strong>{faq.question}</strong>
                  </summary>
                  <p className="muted">{faq.answer}</p>
                </details>
              ))}
            </div>
          </section>

          <section
            className="about-cta-band"
            aria-label="Bắt đầu hành trình luyện nói cùng SpeakUp Kids"
            data-testid="about.cta-band"
          >
            <div className="about-cta-band-copy">
              <span className="badge badge-done">Sẵn sàng trải nghiệm</span>
              <h2>Đồng Hành Cùng Bé Luyện Nói Tiếng Việt Tự Nhiên Mỗi Ngày</h2>
              <p className="muted">
                Khám phá ngay Góc của Bé thân thiện hoặc mở kho 30 chủ đề giọng đọc người thật ấm áp,
                gần gũi hoàn toàn miễn phí.
              </p>
            </div>
            <div className="actions">
              <Link href="/" className="button-link">
                <PopIcon name="mic" size={18} />
                <span>Bắt đầu cùng bé</span>
              </Link>
            </div>
          </section>
        </div>
      </div>

      <AppFooter variant="home" />
    </main>
  );
}

export default function AboutPage() {
  return <AboutProductShowcase />;
}
