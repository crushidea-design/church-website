import walkToChurch from './walk-to-church.webp';

export default function SchoolIntroIllustration() {
  return (
    <img
      src={walkToChurch}
      fetchPriority="high"
      width={1536}
      height={1024}
      alt="아침 햇살이 비치는 언덕길을 따라 어린이와 청소년 네 명이 함께 교회로 걸어가는 모습"
      className="block h-auto w-full rounded-2xl md:max-h-[21rem] md:object-cover"
    />
  );
}
