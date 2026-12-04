import type { NextGenerationTopicOption } from '../../src/lib/nextGenerationTopics.ts';
import { getDepartmentTopics } from '../../src/lib/nextGenerationTopics.ts';

export const SCHOOL_FOLDER = '1lWNNNRGlMTb_3u8QRpcpY0YZ74Ic73kv';
export const PDF = 'application/pdf';
export const FOLDER = 'application/vnd.google-apps.folder';
export type Tab = 'elementary_script' | 'elementary_workbook' | 'elementary_guide' | 'family_column';
export type DriveItem = {
  id: string;
  mimeType: string;
  name: string;
  parents?: string[];
  trashed: boolean;
  description?: string;
  md5Checksum?: string;
  size?: string;
  version?: string;
};
export type Topic = Pick<NextGenerationTopicOption, 'id' | 'name' | 'departmentSlug' | 'isVisible'>;
export class MaterialHold extends Error {}
export type Week = { title: string; content: string; topicId: string; date: string };
export type Candidate = { folder: DriveItem; file: DriveItem; week: Week; tab: Tab };

export function sunday(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const value = new Date(date + 'T12:00:00Z');
  return value.getUTCDay() === 0 && value.toISOString().slice(0, 10) === date;
}

export function tabFromName(name: string): Tab | undefined {
  const normalized = name
    .normalize('NFC')
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/^\[|^【/, '');
  const rules: [RegExp, Tab][] = [
    [/^공과\s*가이드(?=$|[\s_\-\]】(])/, 'elementary_guide'],
    [/^공과(?=$|[\s_\-\]】(])/, 'elementary_workbook'],
    [/^강의\s*원고(?=$|[\s_\-\]】(])/, 'elementary_script'],
    [/^(?:\d{4}년?[\s_-]+)?예배를\s*잇는\s*가정(?=$|[\s_\-\]】(\d])/, 'family_column'],
  ];
  return rules.find(([prefix]) => prefix.test(normalized))?.[1];
}

export function parseWeek(folder: DriveItem, topics: Topic[]): Week {
  const [first, ...rest] = (folder.description || '').trim().split(/\r?\n/);
  const title = first.trim();
  const content = rest.join('\n').trim();
  const match = /^\[([^\]]+)\]\s*\S/.exec(title);
  if (!sunday(folder.name) || !match || title.length > 200 || !content)
    throw new MaterialHold('INVALID_WEEK_DESCRIPTION');
  const label = match[1].trim().normalize('NFC');
  const topicName = label.replace(/\s+\d+$/, '');
  const visible = getDepartmentTopics(
    topics.map((topic) => ({ ...topic, keywords: [] })),
    'elementary',
  );
  const exact = visible.filter((t) => t.name.normalize('NFC').trim() === label);
  const matches = exact.length ? exact : visible.filter((t) => t.name.normalize('NFC').trim() === topicName);
  if (matches.length !== 1) throw new MaterialHold(matches.length ? 'AMBIGUOUS_TOPIC' : 'UNKNOWN_TOPIC');
  return { date: folder.name, title, content, topicId: matches[0].id };
}

export function directChild(item: DriveItem, parent: string, mime: string) {
  return (
    item.trashed === false &&
    item.mimeType === mime &&
    item.parents?.length === 1 &&
    item.parents[0] === parent &&
    /^[\w-]{10,200}$/.test(item.id)
  );
}

function groups<T>(items: T[], key: (item: T) => string | undefined) {
  const result = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    if (name === undefined) continue;
    const existing = result.get(name);
    if (existing) existing.push(item);
    else result.set(name, [item]);
  }
  return result;
}

export type Outcome = 'published' | 'skipped';
type Dependencies = {
  list(parent: string, mime: string): Promise<DriveItem[]>;
  topics(): Promise<Topic[]>;
  publish(candidate: Candidate): Promise<Outcome>;
  diagnostic(date: string, code: string, tab?: string): void;
};

export async function syncSchoolMaterials(io: Dependencies) {
  const folders = await io.list(SCHOOL_FOLDER, FOLDER);
  const totals = { folders: folders.length, published: 0, skipped: 0, held: 0, failed: 0 };
  const weeks = groups(
    folders.filter((f) => directChild(f, SCHOOL_FOLDER, FOLDER) && sunday(f.name)),
    (f) => f.name,
  );
  const topics = weeks.size ? await io.topics() : [];
  function report(error: unknown, date: string, tab?: string) {
    if (error instanceof MaterialHold) {
      totals.held++;
      io.diagnostic(date, error.message, tab);
    } else {
      totals.failed++;
      io.diagnostic(date, 'PROCESSING_FAILED', tab);
    }
  }
  for (const [date, sameDate] of [...weeks].sort(([a], [b]) => a.localeCompare(b))) {
    try {
      if (sameDate.length !== 1) throw new MaterialHold('DUPLICATE_DATE_FOLDER');
      const [folder] = sameDate;
      const week = parseWeek(folder, topics);
      const files = await io.list(folder.id, PDF);
      const slots = groups(
        files.filter((f) => directChild(f, folder.id, PDF)),
        (f) => tabFromName(f.name),
      );
      for (const [key, list] of slots) {
        const tab = key as Tab;
        try {
          if (list.length !== 1) throw new MaterialHold('MULTIPLE_FILES_FOR_TAB');
          const outcome = await io.publish({ folder, file: list[0], week, tab });
          totals[outcome]++;
        } catch (error) {
          report(error, date, tab);
        }
      }
    } catch (error) {
      report(error, date);
    }
  }
  return totals;
}
