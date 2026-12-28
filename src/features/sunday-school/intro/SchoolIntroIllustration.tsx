import React from 'react';

export default function SchoolIntroIllustration({ src }: { src?: string }) {
  return (
    <img
      src={src}
      fetchPriority="high"
      width={1536}
      height={1024}
      alt="아침 햇살이 비치는 언덕길을 따라 어린이와 청소년 네 명이 함께 교회로 걸어가는 모습"
      className="block h-auto w-full rounded-2xl md:max-h-[21rem] md:object-cover"
    />
  );
}
