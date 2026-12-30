import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createScriptPdf } from '../src/features/sunday-school/storybookPdf';

const first = {
  id: 1, title: '첫 이야기', testament: '구약', book: '창세기',
  pages: [['a', '아침이 왔어요'], ['b', '함께 걸어요']] as [string, string][],
};
const lines = [
  [{ cue: '천천히', text: '누가 왔을까요?', reply: '아이들 · 친구요!' }],
  [{ heading: '생각해 봐요', text: '어디로 갈까요?', answer: '집으로 가요.' }],
];
const library = {
  books: [first, { ...first, id: 2, title: '다른 이야기' }],
  reading: { 1: lines, 2: [[{ text: '다른 회차의 본문' }], [{ text: '두 번째 장면' }]] },
};
afterEach(() => vi.unstubAllGlobals());

describe('printable storybook scripts', () => {
  it('rejects unavailable episodes and incomplete scripts before fetching any assets', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    await expect(createScriptPdf(library, 3)).rejects.toThrow();
    await expect(createScriptPdf({ ...library, reading: { 1: lines.slice(1) } }, 1)).rejects.toThrow();
    await expect(createScriptPdf({ ...library, reading: { 1: [[], []] } }, 1)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('embeds Korean text and reading prompts in order on A4, without fetching story data or pictures', async () => {
    const font = readFileSync('node_modules/@expo-google-fonts/nanum-gothic/400Regular/NanumGothic_400Regular.ttf');
    const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(new Uint8Array(font)));
    vi.stubGlobal('fetch', request);
    await expect(createScriptPdf(library, 1)).rejects.toThrow('Font unavailable');
    const file = await createScriptPdf(library, 1);
    expect(file.type).toBe('application/pdf');
    expect(request).toHaveBeenCalledTimes(2);
    for (const [url] of request.mock.calls) expect(url).toContain('NanumGothic_400Regular.ttf');
    const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
    try {
      const doc = await task.promise;
      expect(doc.numPages).toBe(1);
      const page = await doc.getPage(1);
      expect(page.view[2]).toBeCloseTo(595.28);
      expect(page.view[3]).toBeCloseTo(841.89);
      const { items } = await page.getTextContent();
      const text = items.map(i => 'str' in i ? i.str : '').join('').replace(/\s/g, '');
      expect(text).toContain('첫이야기01아침이왔어요(천천히)누가왔을까요?아이들·친구요!02함께걸어요생각해봐요어디로갈까요?예시답·집으로가요.');
      expect(text).not.toContain('다른');
    } finally {
      await task.destroy();
    }
  });
});
