import type { Metadata } from 'next';
import React from 'react';
import './thu-mau.css';

export const metadata: Metadata = {
  title: 'Phòng Thu Mẫu Giọng Bắc · SpeakUp Kids',
  description:
    'Phòng thu mẫu học thuật 100 cặp tối thiểu tiếng Việt miền Bắc chuẩn 16 kHz Mono PCM WAV và xuất bộ dữ liệu 60/20/20 tách theo người đọc.',
};

export default function ThuMauLayout({ children }: { children: React.ReactNode }) {
  return <div className="tm-route-root">{children}</div>;
}
