import { GuideHold, hymnLink, sundayFromName } from './family-worship-guide.js';
import { tabFromName, type Tab } from './sunday-school-materials.js';

const schoolLabels: Record<Tab, string> = {
  elementary_script: '강의원고',
  elementary_workbook: '공과',
  elementary_guide: '공과 가이드',
  family_column: '예배를 잇는 가정',
};

export function checkTarget(scheduleTime: string) {
  const local = new Date(scheduleTime).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
  const day = new Date(local + 'T00:00:00Z');
  const weekday = day.getUTCDay();
  if (weekday !== 1 && weekday !== 5) return null;
  day.setUTCDate(day.getUTCDate() + (weekday === 5 ? 9 : -1));
  return { kind: weekday === 5 ? 'school' as const : 'family' as const, week: day.toISOString().slice(0, 10) };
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
