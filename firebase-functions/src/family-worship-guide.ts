import { normalizeHymnUrl } from './hymn-url.js';
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';

export const REVIEW_FOLDER = '1PjlikLn1b_D0ChYhCDOmcavUGrqIr2f4';
export const PDF_LIMIT = 20 * 1024 * 1024;
export const FAMILY_CHECK = '_family_worship_checks/latest';
export type FamilyIssue = { week: string | null; code: string };

export class GuideHold extends Error {}

export function sundayFromName(name: string) {
  const match = name
    .normalize('NFC')
    .match(/(?:^|[^\d])(20\d{2})(?:년\s*|[-.])(\d{1,2})(?:월\s*|[-.])(\d{1,2})(?:일|(?=[^\d]|$))/);
  if (!match) throw new GuideHold('MISSING_WEEK');
  const [, year, month, day] = match;
  const key = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
  const sunday = new Date(key + 'T12:00:00Z');
  if (sunday.getUTCDay() !== 0 || sunday.toISOString().slice(0, 10) !== key) throw new GuideHold('INVALID_SUNDAY');
  return key;
}

export function currentGuideForWeek<T extends { id: string; name: string }>(files: T[], week: string, id: string): T {
  const matches = files.filter(file => {
    try {
      return sundayFromName(file.name) === week;
    } catch (error) {
      if (!(error instanceof GuideHold)) throw error;
      return false; // Invalid names are reported separately by the initial scan.
    }
  });
  if (matches.length > 1) throw new GuideHold('MULTIPLE_PDFS_FOR_WEEK');
  if (matches[0]?.id !== id) throw new GuideHold('SOURCE_CHANGED');
  return matches[0];
}

export function hymnLink(description: string) {
  let text = description;
  const anchors: string[] = [];
  if (/<[a-z]/i.test(description)) {
    text = '';
    function visit(node: DefaultTreeAdapterMap['childNode']) {
      if ('value' in node) { text += node.value; return; }
      if (!('tagName' in node)) return;
      if (!['a', 'br', 'p', 'span', 'div', 'b', 'strong', 'font'].includes(node.tagName))
        throw new GuideHold('INVALID_HYMN_LINK');
      if (node.tagName === 'a') anchors.push(node.attrs.find(a => a.name === 'href')?.value || '');
      if (['br', 'div', 'p'].includes(node.tagName)) text += '\n';
      node.childNodes.forEach(visit);
    }
    parseFragment(description).childNodes.forEach(visit);
  }
  text = text.replace(/[\u200B\uFEFF]/g, '').trim();
  if ((text.match(/https?:\/\//gi) || []).length !== 1 || anchors.length > 1)
    throw new GuideHold('INVALID_HYMN_LINK');
  const link = normalizeHymnUrl(text);
  if (anchors.length && normalizeHymnUrl(anchors[0]) !== link) throw new GuideHold('INVALID_HYMN_LINK');
  if (!link) throw new GuideHold('INVALID_HYMN_LINK');
  return link;
}

type Fragment = { str: string; transform: number[]; width: number };

function lines(items: Fragment[]) {
  const rows: { y: number; fragments: Fragment[] }[] = [];
  for (const item of items.filter((x) => x.str.trim()).sort((a, b) => b.transform[5] - a.transform[5])) {
    const y = item.transform[5];
    let row = rows.at(-1);
    if (!row || Math.abs(row.y - y) > 2) {
      row = { y, fragments: [] };
      rows.push(row);
    }
    row.fragments.push(item);
  }
  return rows.map((row) => {
    let text = '',
      right = 0;
    for (const word of row.fragments.sort((a, b) => a.transform[4] - b.transform[4])) {
      if (text && word.transform[4] - right > 1.4) text += ' ';
      text += word.str;
      right = word.transform[4] + word.width;
    }
    return text.normalize('NFC').trim();
  });
}

export async function readGuide(bytes: Uint8Array, week: string) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: Uint8Array.from(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
    stopAtErrors: true,
  });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const { items } = await page.getTextContent();
    const words = items.filter((x): x is Extract<typeof x, Fragment> => 'str' in x);
    return parseGuideHeading(words, page.view, week);
  } finally {
    await task.destroy();
  }
}

export function parseGuideHeading(words: Fragment[], view: number[], week: string) {
  const width = view[2] - view[0];
  const height = view[3] - view[1];
  const top = words.filter((x) => x.transform[5] > view[1] + height * 0.55);
  const header = lines(top).join(' ').replace(/\s/g, '');
  const [, month, day] = week.split('-').map(Number);
  const monthHeader = /(20\d\d)년(\d{1,2})월(첫째|둘째|셋째|넷째|다섯째)주/.exec(header);
  if (
    monthHeader &&
    (+monthHeader[1] !== +week.slice(0, 4) ||
      +monthHeader[2] !== month ||
      ['첫째', '둘째', '셋째', '넷째', '다섯째'][Math.floor((day - 1) / 7)] !== monthHeader[3])
  )
    throw new GuideHold('PDF_WEEK_MISMATCH');
  const printedDate = /(20\d\d)년(\d{1,2})월(\d{1,2})일/.exec(header);
  if (printedDate && (+printedDate[1] !== +week.slice(0, 4) || +printedDate[2] !== month || +printedDate[3] !== day))
    throw new GuideHold('PDF_WEEK_MISMATCH');
  // The printed sheet places the sermon title and scripture in the left column.
  const column = lines(top.filter((x) => width <= height || x.transform[4] < view[0] + width / 2));
  const label = column.findIndex((line) => /^(?:한우리(?:교회)?\s*)?가정\s*예배지$/.test(line));
  const passage = /^([가-힣]{1,10})\s*(\d+\s*:\s*\d+(?:\s*[-–~]\s*(?:\d+\s*:\s*)?\d+)?)$/;
  const index = column.findIndex((line, i) => i > label && passage.test(line));
  if (label < 0 || index <= label + 1 || index > label + 4) throw new GuideHold('UNRECOGNIZED_PDF_HEADING');
  const title = column
    .slice(label + 1, index)
    .join(' ')
    .replace(/^["“](.*)["”]$/, '$1')
    .trim();
  if (!title || title.length > 120) throw new GuideHold('UNRECOGNIZED_PDF_HEADING');
  const [, book, verses] = passage.exec(column[index])!;
  return {
    title: month + '월 ' + day + '일 주간 가정예배교안',
    content: '"' + title + '" ' + book + ' ' + verses.replace(/\s/g, ''),
  };
}
