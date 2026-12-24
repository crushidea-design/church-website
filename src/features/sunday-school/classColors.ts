import type { SchoolClassId } from './types';

export interface ClassColor {
  /** Selected chip / tab. */
  active: string;
  /** Unselected chip / tab. */
  idle: string;
  /** Small icon circle or accent text. */
  accent: string;
}

export const DEFAULT_CLASS_STYLE: ClassColor = {
  active: 'bg-emerald-700 text-white shadow-sm',
  idle: 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800',
  accent: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
};
const SHARED = DEFAULT_CLASS_STYLE;

export const CLASS_COLORS: Record<SchoolClassId, ClassColor> = {
  seed: SHARED,
  jaram: SHARED,
  seum: SHARED,
  didim: SHARED,
};

export function classColor(id: string): ClassColor | undefined {
  return (CLASS_COLORS as Record<string, ClassColor>)[id];
}
