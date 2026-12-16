import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './styles/tokens.css';
import './styles/base.css';
import './styles/primitives.css';
import './styles/guest.css';
import './styles/child.css';
import './components/speech-games/speech-games.css';
import './styles/games.css';
import './styles/adult.css';
import './styles/pages.css';

// Thay thế khai báo biến thiên cũ (weight: '200 1000') bằng bộ phông tĩnh .woff2 từng độ đậm
// để WebKit iOS hiển thị sắc nét trọn bộ dấu tiếng Việt ở mọi mức 400..900.
const bodyFont = localFont({
  src: [
    { path: '../public/fonts/be-vietnam-pro-vi-400.woff2', weight: '400', style: 'normal' },
    { path: '../public/fonts/be-vietnam-pro-vi-500.woff2', weight: '500', style: 'normal' },
    { path: '../public/fonts/be-vietnam-pro-vi-600.woff2', weight: '600', style: 'normal' },
    { path: '../public/fonts/be-vietnam-pro-vi-700.woff2', weight: '700', style: 'normal' },
    { path: '../public/fonts/be-vietnam-pro-vi-800.woff2', weight: '800', style: 'normal' },
  ],
  variable: '--font-body',
  display: 'swap',
});

const displayFont = localFont({
  src: [
    { path: '../public/fonts/nunito-vi-600.woff2', weight: '600', style: 'normal' },
    { path: '../public/fonts/nunito-vi-700.woff2', weight: '700', style: 'normal' },
    { path: '../public/fonts/nunito-vi-800.woff2', weight: '800', style: 'normal' },
    { path: '../public/fonts/nunito-vi-900.woff2', weight: '900', style: 'normal' },
  ],
  variable: '--font-display',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'SpeakUp Kids · Cùng Bé Luyện Nói Tiếng Việt Mỗi Ngày',
  description:
    'Không gian giáo dục phi lâm sàng đồng hành cùng gia đình luyện nói tiếng Việt qua lộ trình 5 chặng và các trò chơi giọng nói sinh động.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  const fontVars = `${bodyFont.variable} ${displayFont.variable}`;
  return (
    <html lang="vi" className={fontVars}>
      <body className={fontVars}>
        {children}
      </body>
    </html>
  );
}
