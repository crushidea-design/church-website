import { FIRST_SCHOOL_WEEK, LEGACY_TABS } from './sunday-school-policy.js';
import { GuideHold, hymnLink, sundayFromName, type FamilyIssue } from './family-worship-guide.js';
import { tabFromName, type Tab, type SchoolIssue } from './sunday-school-materials.js';

const schoolLabels: Record<Tab, string> = {
  elementary_script: '강의원고',
  elementary_workbook: '공과',
  elementary_guide: '공과 가이드',
  family_column: '예배를 잇는 가정',
  workbook_jaram: '자람반 공과',
  workbook_seum: '세움반 공과',
  workbook_didim: '디딤반 공과',
  guide_jaram: '자람반 공과 가이드',
  guide_seum: '세움반 공과 가이드',
  guide_didim: '디딤반 공과 가이드',
};

function seoulDate(time: string) {
  return new Date(time).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
}

export function checkTarget(scheduleTime: string) {
  const local = seoulDate(scheduleTime);
  const day = new Date(local + 'T00:00:00Z');
  const weekday = day.getUTCDay();
  if (weekday !== 1 && weekday !== 5) return null;
  day.setUTCDate(day.getUTCDate() + (weekday === 5 ? 9 : -1));
  return { kind: weekday === 5 ? 'school' as const : 'family' as const, week: day.toISOString().slice(0, 10) };
}

const reasons: Record<string, string> = {
  APPROVAL_EVIDENCE_REQUIRED: '날짜 폴더 설명과 PDF를 확정한 뒤 검수자가 해당 PDF를 날짜 폴더로 다시 옮겨 주세요',
  INVALID_CLASS: '이번 주 자동 게시 자료 종류와 반 이름을 확인해 주세요',
  EXISTING_WEEK: '같은 주일 자료가 이미 있습니다',
  UNPUBLISHED_CONFLICT: '같은 주일에 비공개 또는 보관된 글이 있습니다',
  CHECK_FAILED: '학사 일정이나 해당 주일 진도표를 확인해 주세요',
  INVALID_WEEK_DESCRIPTION: '날짜 폴더 설명의 첫 줄에 [주제 번호] "제목", 다음 줄에 소개 글을 적어 주세요',
  UNKNOWN_TOPIC: '홈페이지 주제 이름과 공개 여부를 확인해 주세요',
  AMBIGUOUS_TOPIC: '홈페이지에 같은 이름의 주제가 여러 개 있습니다',
  DUPLICATE_DATE_FOLDER: '같은 날짜의 폴더가 여러 개 있습니다',
  MULTIPLE_FILES_FOR_TAB: '같은 종류의 PDF가 여러 개 있습니다',
  INVALID_PDF_METADATA: 'PDF 크기와 파일 정보를 확인해 주세요',
  INVALID_PDF: 'PDF 파일을 확인해 주세요',
  SOURCE_CHANGED: '게시 중 파일이나 폴더가 변경됐습니다',
  TOPIC_CHANGED: '게시 중 주제가 변경됐습니다',
  PDF_CHANGED: '게시 중 PDF가 변경됐습니다',
};

function holdMessage(week: string, code: string) {
  if (week >= FIRST_SCHOOL_WEEK) {
    if (code === 'UNKNOWN_TOPIC') return '해당 주일 진도표와 폴더 설명의 주제명을 확인해 주세요';
    if (code === 'INVALID_WEEK_DESCRIPTION') return '폴더 설명 첫 줄에 [개강] 또는 [하이델베르크 제1주일]처럼 주제와 제목을, 다음 줄에 소개 글을 적어 주세요';
  }
  return reasons[code] || '자동 게시 처리 중 오류가 발생했습니다';
}

export type Notice = { id: string; message: string };
export type MaterialTarget = NonNullable<ReturnType<typeof checkTarget>>;

export function materialChecks(time: string, snapshot?: { checkedAt: string; issues: SchoolIssue[] },
  family?: { checkedAt: string; issues: FamilyIssue[] }) {
  const regular = checkTarget(time);
  const checks: { target: MaterialTarget; regular: boolean; issues: SchoolIssue[]; final?: true }[] = [];
  if (regular) checks.push({ target: regular, regular: true, issues: [] });
  // The first look is nine days ahead. Look once more while there is still time to
  // fix this Sunday, because an unresolved hold is otherwise announced only once.
  if (regular?.kind === 'school') {
    const day = new Date(regular.week + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() - 7);
    const week = day.toISOString().slice(0, 10);
    if (week >= FIRST_SCHOOL_WEEK) checks.push({ target: { kind: 'school', week }, regular: true, issues: [], final: true });
  }
  // Monday verifies what actually reached families after the Sunday release.
  if (regular?.kind === 'family' && regular.week >= FIRST_SCHOOL_WEEK) {
    checks.push({ target: { kind: 'school', week: regular.week }, regular: true, issues: [] });
  }
  if (snapshot && seoulDate(snapshot.checkedAt) === seoulDate(time)) {
    for (const issue of snapshot.issues) {
      const check = checks.find(({ target }) => target.kind === 'school' && target.week === issue.week);
      if (check) check.issues.push(issue);
      else checks.push({ target: { kind: 'school', week: issue.week }, regular: false, issues: [issue] });
    }
  }
  if (family && seoulDate(family.checkedAt) === seoulDate(time)) {
    for (const { week, code } of family.issues) {
      // A malformed filename has no reliable Sunday. Never assign it to another week.
      const key = week ?? '';
      const check = checks.find(({ target }) => target.kind === 'family' && target.week === key);
      const issue = { week: key, code, tab: null };
      if (check) check.issues.push(issue);
      else checks.push({ target: { kind: 'family', week: key }, regular: false, issues: [issue] });
    }
  }
  return checks;
}

const familyReasons: Record<string, string> = {
  APPROVAL_EVIDENCE_REQUIRED: '검수자 계정으로 PDF를 검수완료 폴더에 직접 올리거나 옮겨 주세요',
  INVALID_HYMN_LINK: 'PDF 설명에 찬송 유튜브 링크 한 개를 넣어 주세요',
  MULTIPLE_PDFS_FOR_WEEK: '같은 주일의 PDF가 여러 개입니다',
  MISSING_WEEK: 'PDF 파일명에 주일 날짜를 적어 주세요',
  INVALID_SUNDAY: 'PDF 파일명 날짜가 주일인지 확인해 주세요',
  PDF_WEEK_MISMATCH: '파일명과 PDF에 적힌 주일이 다릅니다',
  UNRECOGNIZED_PDF_HEADING: 'PDF 첫 페이지의 설교 제목과 성경 본문을 확인해 주세요',
  OUTSIDE_APPROVED_FOLDER: '검수완료 폴더의 PDF 위치를 확인해 주세요',
  PDF_SIZE_CHANGED: '게시 중 PDF 크기가 변경됐습니다',
};

export function materialNotices(target: MaterialTarget, missing: string[], issues: SchoolIssue[], posted: Set<string>, expected: readonly Tab[] = LEGACY_TABS, verifyPublished = false) {
  const notices: Notice[] = [];
  if (target.kind === 'family') {
    if (posted.has('family_worship')) return [];
    const holds = issues.filter(i => i.week === target.week).map(({ code }) => ({
      id: ['family-hold', target.week || 'undated', code].join('-'),
      message: '가정예배지 게시 보류 · ' + (familyReasons[code] || reasons[code] || '자동 게시 처리 중 오류가 발생했습니다'),
    }));
    if (holds.length) return [...new Map(holds.map(n => [n.id, n])).values()];
  }
  if (missing.length) notices.push({ id: (verifyPublished ? 'published-' : '') + target.kind + '-' + target.week,
    message: (verifyPublished ? '실제 게시와 첨부를 확인해 주세요 · ' : '확인해 주세요 · ') + missing.join(', ') });
  if (target.kind === 'school' && missingSchoolMaterials(posted, [], expected, target.week).length) {
    for (const { week, code, tab } of issues) {
      // An older sync snapshot may still contain retired slots.
      if (week !== target.week || (tab && (posted.has(tab) || !Object.hasOwn(schoolLabels, tab)))) continue;
      notices.push({
        id: ['hold', week, tab || 'folder', code].join('-'),
        message: (tab ? schoolLabels[tab] + ' ' : '') + '게시 보류 · ' + holdMessage(week, code),
      });
    }
  }
  // Count a given week, slot and reason once, just as the delivery receipts do.
  return [...new Map(notices.map(notice => [notice.id, notice])).values()];
}

/** The last look before Sunday needs its own receipts, or the first look would silence it. */
export function finalNotices(notices: Notice[]): Notice[] {
  return notices.map(({ id, message }) => ({ id: 'final-' + id, message: '이번 주일 전 마지막 확인 · ' + message }));
}

export function inspectNoticeReceipts<T extends { exists: boolean; get(field: string): unknown }>(docs: T[]) {
  return {
    pending: docs.filter(doc => !doc.exists),
    // A retry cannot infer delivery from a claim left by an interrupted invocation.
    needsReview: docs.some(doc => doc.exists && doc.get('status') !== 'sent'),
  };
}

export function missingSchoolMaterials(published: Set<string>, pdfNames: string[], expected: readonly Tab[] = LEGACY_TABS, week = '') {
  const ready = new Set(published);
  for (const name of pdfNames) {
    const tab = tabFromName(name, week);
    if (tab) ready.add(tab);
  }
  return expected.filter(tab => !ready.has(tab)).map(tab => schoolLabels[tab]);
}

export function hasPublishedMaterial(week: string, post: {
  nextGenerationWeekKey?: string; isPublished?: boolean; isArchived?: boolean; youtubeUrl?: string;
}, family: boolean, pdfUrl?: string): boolean {
  if (post.isPublished !== true || post.isArchived === true || post.nextGenerationWeekKey !== week ||
    typeof pdfUrl !== 'string' || !/^https:\/\/[^/\s]+\//.test(pdfUrl)) return false;
  if (family) {
    try { hymnLink(post.youtubeUrl || ''); } catch { return false; }
  }
  return true;
}

export function missingFamilyMaterials(week: string, files: { name: string; description?: string }[]) {
  let hasPdf = false;
  for (const file of files) {
    try {
      if (sundayFromName(file.name) !== week) continue;
      hasPdf = true;
      hymnLink(file.description || '');
      return [];
    } catch (error) {
      if (!(error instanceof GuideHold)) throw error;
    }
  }
  return [hasPdf ? '가정예배교안 PDF 설명의 유튜브 링크' : '가정예배교안 PDF'];
}
