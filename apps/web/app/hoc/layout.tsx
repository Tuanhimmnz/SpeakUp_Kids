import React from 'react';
import './hoc.css';

export default function HocLayout({
  children,
}: {
  readonly children: React.ReactNode;
}) {
  return <>{children}</>;
}
