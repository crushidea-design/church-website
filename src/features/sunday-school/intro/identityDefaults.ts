// The name stays the same across teaching periods, even for legacy settings.
export const SCHOOL_NAME = { ko: '한우리 주일학교', en: 'Hanwoori Sunday School' } as const;

export interface SchoolIdentity {
  motto: string;
  verseRef: string;
  description: string;
}

export const DEFAULT_SCHOOL_IDENTITY: SchoolIdentity = {
  motto: '그 안에서 행하되 그 안에 뿌리를 박으며',
  verseRef: '골로새서 2:6-7',
  description:
    '그리스도 예수를 주로 받은 아이들이 그 안에 뿌리를 박고 세움을 받아, 감사함이 넘치는 삶으로 자라가도록 돕는 교육 공동체입니다. 공예배를 중심에 두고, 교회 교육이 가정과 이어지도록 힘씁니다.',
};
