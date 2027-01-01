import { afterEach, expect, it, vi } from 'vitest';
import { downloadWorshipPdf } from './worshipDownload';

const read = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ getDoc: read, doc: (_: unknown, ...path: string[]) => path.join('/') }));

const pdfUrl = 'https://firebasestorage.googleapis.com/v0/b/example/o/sheet.pdf';
const save = (signal = new AbortController().signal) => downloadWorshipPdf('sheet', '2026-12-27', signal);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  read.mockReset();
});

it('saves only the requested PDF with its actual Sunday date and releases the blob URL', async () => {
  vi.useFakeTimers();
  const link = { click: vi.fn(), remove: vi.fn(), href: '', download: '' };
  vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } });
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const fetchPdf = vi.fn().mockResolvedValue(new Response('%PDF-1.7'));
  vi.stubGlobal('fetch', fetchPdf);
  read.mockResolvedValue({ data: () => ({ postId: 'sheet', pdfBase64: 'material-attachments:' +
    JSON.stringify([{ name: 'cover.jpg', url: 'cover' }, { name: 'sheet.pdf', url: pdfUrl }]) }) });
  await save();
  expect(read).toHaveBeenCalledWith('next_generation_post_files/sheet');
  expect(fetchPdf.mock.calls[0][0].href).toBe(pdfUrl);
  expect(link.href).toMatch(/^blob:/);
  expect(link.download).toBe('가정예배지-2026-12-27.pdf');
  expect(link.click).toHaveBeenCalledTimes(1);
  expect(link.remove).toHaveBeenCalled();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledWith(link.href);
});

it.each([undefined, { postId: 'different', pdfUrl }, { pdfUrl: 'https://example.org/sheet.pdf' }])(
  'does not request missing, mismatched or unknown attachments', async files => {
    vi.stubGlobal('fetch', vi.fn());
    read.mockResolvedValue({ data: () => files });
    await expect(save()).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  },
);

it('stops before loading a file after leaving the card and rejects non-PDF responses', async () => {
  const controller = new AbortController();
  read.mockResolvedValue({ data: () => ({ pdfUrl }) });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>error</html>')));
  const pending = save(controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  await expect(save()).rejects.toThrow('Invalid PDF');
});
