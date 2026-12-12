import { GuideHold, hymnLink, sundayFromName } from './family-worship-guide.js';
import { tabFromName, type Tab, type SchoolIssue } from './sunday-school-materials.js';

const schoolLabels: Record<Tab, string> = {
  elementary_script: '강의원고',
  elementary_workbook: '공과',
  elementary_guide: '공과 가이드',
  family_column: '예배를 잇는 가정',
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

export type Notice = { id: string; message: string };
export type MaterialTarget = NonNullable<ReturnType<typeof checkTarget>>;

export function materialChecks(time: string, snapshot?: { checkedAt: string; issues: SchoolIssue[] }) {
  const regular = checkTarget(time);
  const checks: { target: MaterialTarget; regular: boolean; issues: SchoolIssue[] }[] = [];
  if (regular) checks.push({ target: regular, regular: true, issues: [] });
  if (snapshot && seoulDate(snapshot.checkedAt) === seoulDate(time)) {
    for (const issue of snapshot.issues) {
      const check = checks.find(({ target }) => target.kind === 'school' && target.week === issue.week);
      if (check) check.issues.push(issue);
      else checks.push({ target: { kind: 'school', week: issue.week }, regular: false, issues: [issue] });
    }
  }
  return checks;
}

export function materialNotices(target: MaterialTarget, missing: string[], issues: SchoolIssue[], posted: Set<string>) {
  const notices: Notice[] = [];
  if (missing.length) notices.push({ id: target.kind + '-' + target.week, message: '확인해 주세요 · ' + missing.join(', ') });
  if (target.kind === 'school' && missingSchoolMaterials(posted, []).length) {
    for (const { week, code, tab } of issues) {
      if (week !== target.week || (tab && posted.has(tab))) continue;
      notices.push({
        id: ['hold', week, tab || 'folder', code].join('-'),
        message: (tab ? schoolLabels[tab] + ' ' : '') + '게시 보류 · ' + (reasons[code] || '자동 게시 처리 중 오류가 발생했습니다'),
      });
    }
  }
  return notices;
}

export function missingSchoolMaterials(published: Set<string>, pdfNames: string[]) {
  const ready = new Set(published);
  for (const name of pdfNames) {
    const tab = tabFromName(name);
    if (tab) ready.add(tab);
  }
  return Object.entries(schoolLabels).filter(([tab]) => !ready.has(tab)).map(([, label]) => label);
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
