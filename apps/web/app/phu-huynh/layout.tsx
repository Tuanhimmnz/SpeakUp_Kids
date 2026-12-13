import type { Metadata } from 'next';
import React from 'react';
import './phu-huynh.css';

export const metadata: Metadata = {
  title: 'Bảng Tiến Độ Phụ Huynh · SpeakUp Kids',
  description:
    'Theo dõi mục tiêu hằng ngày, tiến độ nhóm âm 4 mức, tách riêng Thanh điệu & Âm cuối và nghe lại lượt chưa rõ cùng con.',
};

export default function PhuHuynhLayout({ children }: { children: React.ReactNode }) {
  return <div className="ph-route-root">{children}</div>;
}
