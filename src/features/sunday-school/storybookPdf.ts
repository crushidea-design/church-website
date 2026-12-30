import fontkit from '@pdf-lib/fontkit';
import {
  PageSizes, PDFDocument, type PDFFont, type PDFPage, type RGB, rgb,
  popGraphicsState, pushGraphicsState, setLineWidth, setStrokingColor,
  setTextRenderingMode, TextRenderingMode,
} from 'pdf-lib';
import fontUrl from '@expo-google-fonts/nanum-gothic/400Regular/NanumGothic_400Regular.ttf?url';

type Line = { text: string; heading?: string; cue?: string; reply?: string; answer?: string };
type Library = {
  books: { id: number; title: string; testament: string; book: string; pages: [string, string][] }[];
  reading: Record<number, Line[][]>;
};
type Run = { text: string; size: number; color: RGB; strong: boolean; width: number };
const [width, height] = PageSizes.A4;
const margin = 45, right = width - margin, available = right - margin;
const green = rgb(.05, .32, .26), ink = rgb(.09, .15, .17), ochre = rgb(.57, .27, .06);
const muted = rgb(.26, .36, .34), rule = rgb(.77, .85, .81);
const lineHeight = 23, header = 68, bottom = height - 56, sceneSpace = 36;

function typography(font: PDFFont) {
  function run(text: string, size: number, color = ink, strong = false): Run {
    return { text, size, color, strong, width: font.widthOfTextAtSize(text, size) };
  }
  function wrap(text: string, size: number, color = ink, strong = false): Run[] {
    const measure = (value: string) => run(value, size, color, strong);
    if (measure(text).width <= available) return [measure(text)];
    const rows: Run[] = [];
    let current = '';
    for (const word of text.split(/\s+/)) {
      const next = current ? current + ' ' + word : word;
      if (measure(next).width <= available) {
        current = next;
        continue;
      }
      if (current) rows.push(measure(current));
      current = '';
      for (const char of word) {
        if (measure(current + char).width > available) {
          rows.push(measure(current));
          current = '';
        }
        current += char;
      }
    }
    if (current) rows.push(measure(current));
    return rows;
  }
  // A direction, its spoken line and the children's reply form one pagination unit.
  function group(line: Line) {
    const rows: Run[][] = [];
    function append(parts: Run[], inline = false) {
      const prev = rows.at(-1);
      if (inline && prev && parts.length === 1 &&
          prev.reduce((x, part) => x + part.width + 10, parts[0].width) <= available) {
        prev.push(parts[0]);
      } else {
        rows.push(...parts.map(part => [part]));
      }
    }
    if (line.heading) append(wrap(line.heading, 14, green, true));
    if (line.cue) append(wrap('(' + line.cue + ')', 11.5, ochre, true));
    append(wrap(line.text, 14.2), !!line.cue);
    if (line.reply) append(wrap(line.reply, 12, green, true), true);
    if (line.answer) append(wrap('예시 답 · ' + line.answer, 12, green, true), true);
    return rows;
  }
  function draw(page: PDFPage, part: Run, x: number, top: number) {
    // Slight stroke on headings and prompts keeps a single embedded Korean font.
    if (part.strong) page.pushOperators(pushGraphicsState(), setStrokingColor(part.color),
      setLineWidth(part.size * .026), setTextRenderingMode(TextRenderingMode.FillAndOutline));
    page.drawText(part.text, { x, y: height - top, font, size: part.size, color: part.color });
    if (part.strong) page.pushOperators(popGraphicsState());
  }
  return { run, wrap, group, draw };
}

export async function createScriptPdf(library: Library, id: number, signal?: AbortSignal) {
  // Use only the episode and reading supplied by the server for this session.
  const story = library.books.find(item => item.id === id);
  const scenes = library.reading?.[id];
  if (!story?.pages.length || scenes?.length !== story.pages.length ||
      scenes.some(scene => !scene?.length || scene.some(line => !line.text))) {
    throw new Error('Incomplete story');
  }
  const response = await fetch(fontUrl, { signal });
  if (!response.ok) throw new Error('Font unavailable');
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // Nanum Gothic's space is an empty glyph at EOF. Fontkit 1.1.1 reads a
  // ten-byte glyph header even for empty glyphs. Supply a zero box in memory.
  const bytes = new Uint8Array(await response.arrayBuffer());
  const padded = new Uint8Array(bytes.length + 10);
  padded.set(bytes);
  const font = await pdf.embedFont(padded, { subset: true });
  const { run, wrap, group, draw } = typography(font);
  pdf.setTitle('씨앗반 구연동화 ' + id + '화 · ' + story.title);
  pdf.setAuthor('한우리 주일학교');
  pdf.setLanguage('ko-KR');
  const chapter = run(story.testament + ' · ' + story.book + '   /   ' + id + '화   /   낭독 대본', 10.5, muted);
  function divider(page: PDFPage, top: number, start = margin) {
    const y = height - top;
    page.drawLine({ start: { x: start, y }, end: { x: right, y }, thickness: .8, color: rule });
  }
  function sheet() {
    const page = pdf.addPage(PageSizes.A4);
    draw(page, run('한우리 주일학교   씨앗반 구연동화', 11, green, true), margin, 40);
    draw(page, chapter, right - chapter.width, 40);
    divider(page, 51);
    return page;
  }
  let page = sheet(), top = header;
  for (const row of wrap(story.title, 20, green, true)) {
    draw(page, row, margin, top + 13);
    top += 28;
  }
  top += 10;
  for (const [index, scene] of scenes.entries()) {
    signal?.throwIfAborted();
    const groups = scene.map(group);
    const number = String(index + 1).padStart(2, '0');
    const title = story.pages[index][1];
    function sceneHeader(continued: boolean) {
      const label = run(number + '   ' + title + (continued ? '  (계속)' : ''), 16, green, true);
      draw(page, label, margin, top + 12);
      if (margin + label.width + 14 < right) divider(page, top + 7, margin + label.width + 14);
      top += sceneSpace;
    }
    // Keep each scene on one sheet whenever possible. Repeat the scene on overflow.
    const full = sceneSpace + groups.reduce((n, rows) => n + rows.length * lineHeight, 0);
    if (top > header && top + full > bottom) {
      page = sheet();
      top = header;
    }
    sceneHeader(false);
    for (const rows of groups) {
      if (top + rows.length * lineHeight > bottom && top > header + sceneSpace) {
        page = sheet();
        top = header;
        sceneHeader(true);
      }
      for (const row of rows) {
        let x = margin;
        for (const part of row) {
          draw(page, part, x, top + 8);
          x += part.width + 10;
        }
        top += lineHeight;
      }
    }
    top += 12;
  }
  const pages = pdf.getPages();
  pages.forEach((sheet, index) => {
    divider(sheet, height - 54);
    draw(sheet, run(story.title, 10, muted), margin, height - 35);
    const count = run((index + 1) + '  /  ' + pages.length, 11, green, true);
    draw(sheet, count, right - count.width, height - 35);
  });
  return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' });
}
