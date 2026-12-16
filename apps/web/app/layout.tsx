import type { Metadata } from 'next';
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

const bodyFont = localFont({
  src: './fonts/nunito.ttf',
  variable: '--font-body',
  weight: '200 1000',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'SpeakUp Kids · Cùng Bé Luyện Nói Tiếng Việt Mỗi Ngày',
  description:
    'Không gian giáo dục phi lâm sàng đồng hành cùng gia đình luyện nói tiếng Việt qua lộ trình 5 chặng và các trò chơi giọng nói sinh động.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  const fontVars = bodyFont.variable;
  return (
    <html lang="vi" className={fontVars}>
      <body className={fontVars}>
        {children}
      </body>
    </html>
  );
}
