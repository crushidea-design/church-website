import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { crc32, deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { createDriveReader } from '../netlify/functions/_shared/mccheyne-drive.mts';
import { extractDocxSnapshot, MAX_DOCX_BYTES } from '../netlify/functions/_shared/mccheyne-docx.mts';
import { APPROVED_FOLDER, DOCX_MIME, parseGuide, type FileMeta } from '../netlify/functions/_shared/mccheyne-sync-core.mts';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const pkg = 'http://schemas.openxmlformats.org/package/2006/';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
const main = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const heading = '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">11월 29일 </w:t></w:r><w:r><w:t>역대상 26-27장 묵상</w:t></w:r></w:p>';
const body = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>첫 문단 &amp; 설명.</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r><w:r><w:tab/><w:t>다음</w:t></w:r></w:p><w:p><w:r><w:t>또 한 문단.</w:t></w:r></w:p>';
const footnotes = '<w:footnotes xmlns:w="' + word + '"><w:footnote w:id="1"><w:p><w:r><w:t>본문이 아닌 각주!</w:t></w:r></w:p></w:footnote></w:footnotes>';

function archive(entries: Array<[string, string]>) {
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [file, text] of entries) {
    const name = Buffer.from(file);
    const raw = Buffer.from(text);
    const compressed = deflateRawSync(raw);
    const crc = crc32(raw);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    local.push(header, name, compressed);
    directory.push(cd, name);
    offset += header.length + name.length + compressed.length;
  }
  const footer = Buffer.alloc(22);
  footer.writeUInt32LE(0x06054b50);
  footer.writeUInt16LE(entries.length, 8);
  footer.writeUInt16LE(entries.length, 10);
  footer.writeUInt32LE(directory.reduce((n, b) => n + b.length, 0), 12);
  footer.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...directory, footer]);
}
function docx(content = heading + body, extra: Array<[string, string]> = [], opts: { doctype?: boolean; external?: boolean } = {}) {
  return archive([
    ['[Content_Types].xml', '<Types xmlns="' + pkg + 'content-types"><Override PartName="/word/document.xml" ContentType="' + main + '"/></Types>'],
    ['_rels/.rels', '<Relationships xmlns="' + pkg + 'relationships"><Relationship Id="rId1" Type="' + rel + '" Target="word/document.xml"' + (opts.external ? ' TargetMode="External"' : '') + '/></Relationships>'],
    ['word/document.xml', (opts.doctype ? '<!DOCTYPE w:document SYSTEM "file:///untrusted">' : '') + '<w:document xmlns:w="' + word + '"><w:body>' + content + '<w:sectPr><w:pgSz w:w="1" w:h="1"/></w:sectPr></w:body></w:document>'],
    ['word/footnotes.xml', footnotes],
    ...extra,
  ]);
}
const md5 = (data: Buffer) => createHash('md5').update(data).digest('hex');
const meta = (bytes: Buffer): FileMeta => ({
  id: 'fixture_docx_01', name: 'guide_1129.docx', mimeType: DOCX_MIME, parents: [APPROVED_FOLDER],
  version: '2', modifiedTime: '2026-11-25T00:01:02.003Z', md5Checksum: md5(bytes), trashed: false,
});

describe('read-only DOCX guide extraction', () => {
  it('extracts ordered, decoded paragraphs and omits footnote markers and text', async () => {
    const bytes = docx();
    const extracted = await extractDocxSnapshot(meta(bytes), bytes);
    expect(extracted.text).toBe('11월 29일 역대상 26-27장 묵상\n\n첫 문단 & 설명.\t다음\n\n또 한 문단.');
    expect(extracted.text).not.toContain('각주');
    expect(parseGuide(extracted)).toMatchObject({ date: '2026-11-29', passage: '역대상 26-27장', title: '묵상' });
    expect((await extractDocxSnapshot({ ...meta(bytes), modifiedTime: '2026-11-25T00:01:02.004Z' }, bytes)).sourceHash).not.toBe(extracted.sourceHash);
    const differentBytes = docx(undefined, [['custom-properties.xml', '<extra/>']]);
    const next = await extractDocxSnapshot(meta(differentBytes), differentBytes);
    expect(next.text).toBe(extracted.text);
    expect(next.sourceHash).not.toBe(extracted.sourceHash);
  });

  it.each([
    ['table', '<w:tbl/>', 'UNSUPPORTED_STRUCTURE'],
    ['inline drawing', '<w:p><w:r><w:drawing/></w:r></w:p>', 'UNSUPPORTED_STRUCTURE'],
    ['tracked insert', '<w:p><w:ins><w:r><w:t>inserted</w:t></w:r></w:ins></w:p>', 'UNRESOLVED_SUGGESTIONS'],
    ['tracked formatting', '<w:p><w:pPr><w:pPrChange/></w:pPr></w:p>', 'UNRESOLVED_SUGGESTIONS'],
    ['fields', '<w:p><w:fldSimple w:instr="PAGE"/></w:p>', 'UNSUPPORTED_STRUCTURE'],
    ['numbering', '<w:p><w:pPr><w:numPr/></w:pPr></w:p>', 'UNSUPPORTED_STRUCTURE'],
    ['hidden text', '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>hidden</w:t></w:r></w:p>', 'UNSUPPORTED_STRUCTURE'],
    ['another namespace spoofing a text element', '<w:p><w:r><x:t xmlns:x="urn:other">bad</x:t></w:r></w:p>', 'UNSUPPORTED_STRUCTURE'],
  ])('rejects %s rather than publishing partial text', async (_kind, fragment, code) => {
    const bytes = docx(heading + body + fragment);
    await expect(extractDocxSnapshot(meta(bytes), bytes)).rejects.toMatchObject({ code });
  });

  it('rejects enabled Track Changes, DTDs, duplicate entries, external main-part references and malformed archives', async () => {
    const tracked = docx(undefined, [['word/settings.xml', '<w:settings xmlns:w="' + word + '"><w:trackRevisions/></w:settings>']]);
    await expect(extractDocxSnapshot(meta(tracked), tracked)).rejects.toMatchObject({ code: 'UNRESOLVED_SUGGESTIONS' });
    for (const [bytes, code] of [
      [docx(undefined, undefined, { doctype: true }), 'INVALID_DOCX'],
      [docx(undefined, undefined, { external: true }), 'UNSUPPORTED_STRUCTURE'],
      [docx(undefined, [['word/document.xml', '<fake/>']]), 'INVALID_DOCX'],
      [Buffer.from('not an archive'), 'INVALID_DOCX'],
    ] as const) {
      await expect(extractDocxSnapshot(meta(bytes), bytes)).rejects.toMatchObject({ code });
    }
  });

  it('bounds the expanded XML part even for compressed data with a tiny archive', async () => {
    const bytes = docx(heading + '<w:p><w:r><w:t>' + 'x'.repeat(2 * 1024 * 1024) + '</w:t></w:r></w:p>');
    expect(bytes.length).toBeLessThan(16_000);
    await expect(extractDocxSnapshot(meta(bytes), bytes)).rejects.toMatchObject({ code: 'INVALID_DOCX' });
  });
});

function fixture(bytes: Buffer, before = meta(bytes), after = before, media: unknown = Readable.from([bytes])) {
  let fileReads = 0;
  const request = vi.fn(async (url: string, body?: unknown, options?: { responseType: 'stream' }) => {
    if (body !== undefined) throw new Error('Unexpected Drive request body');
    const u = new URL(url);
    if (u.searchParams.get('alt') === 'media') {
      if (options?.responseType !== 'stream') throw new Error('Expected a streaming Drive download');
      return media;
    }
    if (url.includes(FILES + APPROVED_FOLDER)) return { mimeType: 'application/vnd.google-apps.folder', id: APPROVED_FOLDER, trashed: false };
    if (url.includes(FILES + before.id)) return fileReads++ === 0 ? before : after;
    throw new Error('Unexpected Drive request');
  });
  return { request, reader: createDriveReader(request) };
}
const FILES = 'https://www.googleapis.com/drive/v3/files/';

describe('Drive reads Word bytes and rechecks their source', () => {
  it('only streams alt=media and verifies source identity before and after the read', async () => {
    const bytes = docx();
    const x = fixture(bytes);
    const snapshot = await x.reader.snapshot(meta(bytes).id);
    expect(snapshot.text).toContain('역대상 26-27장');
    expect(x.request.mock.calls.filter(([u]) => u.includes('alt=media'))).toEqual([[FILES + meta(bytes).id + '?alt=media', undefined, { responseType: 'stream' }]]);
    expect(x.request.mock.calls.every(([url, reqBody]) => url.startsWith(FILES) && reqBody === undefined)).toBe(true);
    expect(x.request.mock.calls.filter(([u]) => u.includes(meta(bytes).id) && u.includes('md5Checksum'))).toHaveLength(2);
    expect(await x.reader.unchanged(snapshot.meta)).toBe(true);
  });

  it.each([
    ['version', { version: '3' }],
    ['modified time', { modifiedTime: '2026-11-25T00:01:02.004Z' }],
    ['md5', { md5Checksum: '0'.repeat(32) }],
    ['MIME', { mimeType: 'application/vnd.google-apps.document' }],
  ])('refuses source changes in %s between metadata checks', async (_kind, change) => {
    const bytes = docx(); const before = meta(bytes); const x = fixture(bytes, before, { ...before, ...change });
    await expect(x.reader.snapshot(before.id)).rejects.toMatchObject({ code: 'SOURCE_CHANGED' });
  });

  it('rejects a mismatched payload and caps the media stream', async () => {
    const bytes = docx(); const before = meta(bytes);
    const bad = fixture(bytes, before, before, Buffer.from('wrong bytes'));
    await expect(bad.reader.snapshot(before.id)).rejects.toMatchObject({ code: 'SOURCE_CHANGED' });
    const oversize = fixture(bytes, before, before, Readable.from([Buffer.alloc(MAX_DOCX_BYTES / 2), Buffer.alloc(MAX_DOCX_BYTES / 2 + 1)]));
    await expect(oversize.reader.snapshot(before.id)).rejects.toMatchObject({ code: 'INVALID_DOCX' });
    expect(oversize.request.mock.calls.filter(([u]) => u.includes(before.id) && u.includes('md5Checksum'))).toHaveLength(1);
  });
});
