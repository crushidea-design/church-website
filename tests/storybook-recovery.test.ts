import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestStoryResource, storybookError } from '../src/features/sunday-school/storybookRequests';

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('story picture requests', () => {
  it.each([[401, '로그인'], [403, '권한'], [404, '찾지'], [429, '요청이 너무 많아요']] as const)(
    'does not automatically repeat HTTP %i', async (status, text) => {
      const work = vi.fn().mockRejectedValue({ status });
      await expect(requestStoryResource(work, [], { picture: true })).rejects.toThrow(text);
      expect(work).toHaveBeenCalledOnce();
    },
  );

  it('distinguishes disconnection, network failure, timeout and server trouble without exposing paths', () => {
    const failure = new TypeError('private path');
    expect(storybookError(failure).message).toContain('연결할 수 없어요');
    expect(storybookError({ status: 504 }).message).toContain('응답 시간');
    expect(storybookError({ status: 503 }).message).toContain('서버에서');
    vi.stubGlobal('navigator', { onLine: false });
    expect(storybookError(failure).message).toContain('인터넷 연결이 끊겼어요');
    expect(storybookError(failure).message).not.toContain('private');
  });

  it('aborts a stalled transfer and retries just that transfer', async () => {
    const work = vi.fn().mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue('picture');
    const result = requestStoryResource(work, [], { picture: true });
    await vi.advanceTimersByTimeAsync(20000);
    expect(work.mock.calls[0][0].aborted).toBe(true);
    expect(work).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe('picture');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops backoff on leaving the episode, including on older browsers', async () => {
    const episode = new AbortController();
    const work = vi.fn().mockRejectedValue(new TypeError('network'));
    const request = requestStoryResource(work, [new AbortController().signal, episode.signal], { picture: true });
    const check = expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(500);
    episode.abort();
    await check;
    expect(vi.getTimerCount()).toBe(0);
    expect(work).toHaveBeenCalledOnce();
  });
});

// Run the actual public player's loader with deterministic image decode and request fixtures.
function episode(failures: number, status = 503) {
  const script = readFileSync('public/storybooks/books.js', 'utf8');
  const source = script.slice(script.indexOf('  function disposePicture('), script.indexOf('  function goHome()'));
  const elements = { start: { textContent: '' }, status: { textContent: '', dataset: {} }, progress: { value: 0 } };
  const names = ['a', 'b', 'c', 'd', 'e'];
  const book = { pages: names.map(name => [name, name]) };
  const calls = new Map<string, number>();
  function loadImage(name: string, signal: AbortSignal, onRetry: () => void) {
    return requestStoryResource(async () => {
      const count = (calls.get(name) ?? 0) + 1;
      calls.set(name, count);
      if (name === 'b' && count <= failures) throw { status };
      return new Blob([name]);
    }, [signal], { picture: true, onRetry });
  }
  const load = runInNewContext(source + '\nloadEpisode', {
    loadImage, AbortController, setTimeout, clearTimeout, book,
    byId: (id: keyof typeof elements) => elements[id] ?? {},
    pictures: [], ready: false, loading: null, retryIntent: null,
    Image: class { async decode() {} removeAttribute() {} },
    URL: { createObjectURL: () => 'blob:stub', revokeObjectURL: vi.fn() },
    document: { createElement: () => ({ append: vi.fn(), setAttribute: vi.fn(), classList: {add: vi.fn()} }) },
    motion: { stop: vi.fn() }, clearPicture: vi.fn(), start: elements.start,
    watch: {}, read: {}, resume: {}, continueReading: {},
  });
  return { run: () => load(book), calls, elements };
}

describe('episode recovery', () => {
  it('keeps the other four images and retries only the failed picture', async () => {
    const { run, calls, elements } = episode(1);
    const task = run();
    await vi.advanceTimersByTimeAsync(500);
    expect(elements.status.textContent).toContain('2번째 그림 재시도');
    expect(elements.progress.value).toBe(4);
    await vi.advanceTimersByTimeAsync(500);
    await task;
    expect(Object.fromEntries(calls)).toEqual({ a: 1, b: 2, c: 1, d: 1, e: 1 });
    expect(elements.progress.value).toBe(5);
  });

  it('bounds retries and preserves successful pictures for a manual retry', async () => {
    const { run, calls, elements } = episode(3);
    const task = run();
    await vi.runAllTimersAsync();
    await task;
    expect(calls.get('b')).toBe(3);
    expect(elements.start.textContent).toContain('남은 그림만');
    expect(elements.status.textContent).toContain('5장 중 4장 준비 완료');
    expect(elements.progress.value).toBe(4);
    await run();
    expect(Object.fromEntries(calls)).toEqual({ a: 1, b: 4, c: 1, d: 1, e: 1 });
    expect(elements.progress.value).toBe(5);
  });

  it('stops and discards partial pictures if access was revoked', async () => {
    const { run, calls, elements } = episode(1, 403);
    await run();
    expect(calls.get('b')).toBe(1);
    expect(elements.status.textContent).toContain('권한');
    expect(elements.progress.value).toBe(0);
  });
});
