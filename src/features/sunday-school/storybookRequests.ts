// Only display messages we own. An upstream error may contain a private asset path.
export class StorybookError extends Error {
  readonly storybook = true;
  constructor(message: string, readonly status = 0, readonly temporary = false) {
    super(message);
  }
}

export function storybookError(error: unknown): StorybookError {
  if (error instanceof StorybookError) return error;
  const { status, code, name } = (error ?? {}) as { status?: number; code?: string; name?: string };
  if (status === 401 || ['auth/id-token-expired', 'auth/user-token-expired', 'auth/invalid-user-token'].includes(code ?? '')) {
    return new StorybookError('로그인이 필요해요. 다시 로그인해 주세요.', 401);
  }
  if (status === 403 || code === 'auth/user-disabled') {
    return new StorybookError('이 이야기를 볼 권한이 없어요. 담당 교역자에게 가입 승인을 확인해 주세요.', 403);
  }
  if (status === 404) return new StorybookError('자료를 찾지 못했어요. 담당 교역자에게 알려 주세요.', 404);
  if (status === 429) return new StorybookError('지금은 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', 429);
  if (status === 408 || status === 504 || name === 'TimeoutError') {
    return new StorybookError('응답 시간이 길어지고 있어요. 잠시 후 다시 시도해 주세요.', status, true);
  }
  if (status && status >= 500) {
    return new StorybookError('서버에서 자료를 보내지 못했어요. 잠시 후 다시 시도해 주세요.', status, true);
  }
  if (globalThis.navigator?.onLine === false) {
    return new StorybookError('인터넷 연결이 끊겼어요. 와이파이나 모바일 데이터를 확인해 주세요.', 0, true);
  }
  if (code === 'auth/network-request-failed' || name === 'TypeError' || name === 'NetworkError') {
    return new StorybookError('서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.', 0, true);
  }
  return new StorybookError('자료를 열 수 없어요. 다시 시도해도 열리지 않으면 담당 교역자에게 알려 주세요.', status);
}

export type RetryNotice = (message: string, attempt: number) => void;
const retryDelays = [1000, 3000];

// Also works in browsers without AbortSignal.any. Cover the token lookup and response body,
// and stop pending backoff immediately when the viewer closes or switches episodes.
async function attempt<T>(work: (signal: AbortSignal) => Promise<T>, parents: AbortSignal[], delay: number) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (parents.some(s => s.aborted)) throw new DOMException('Cancelled', 'AbortError');
  parents.forEach(s => s.addEventListener('abort', cancel));
  const signal = controller.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
  });
  try {
    if (delay) await Promise.race([cancelled, new Promise<void>(resolve => { timer = setTimeout(resolve, delay); })]);
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new DOMException('Timed out', 'TimeoutError'));
        cancel();
      }, 20000);
    });
    return await Promise.race([work(signal), timeout, cancelled]);
  } finally {
    clearTimeout(timer);
    parents.forEach(s => s.removeEventListener('abort', cancel));
  }
}

export async function requestStoryResource<T>(
  work: (signal: AbortSignal) => Promise<T>,
  signals: AbortSignal[],
  options: { picture?: boolean; onRetry?: RetryNotice } = {},
): Promise<T> {
  for (let index = 0; ; index++) {
    try {
      return await attempt(work, signals, retryDelays[index - 1] ?? 0);
    } catch (cause) {
      if (signals.some(s => s.aborted)) throw cause;
      const error = storybookError(cause);
      if (!options.picture || !error.temporary || index >= retryDelays.length) throw error;
      options.onRetry?.(error.message.split('.')[0] + '.', index + 1);
    }
  }
}
