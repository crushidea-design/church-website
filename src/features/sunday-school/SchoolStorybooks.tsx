import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { auth, usesFirebaseEmulators } from '../../lib/firebase';
import { requestStoryResource, storybookError, type RetryNotice } from './storybookRequests';

const localPreview = import.meta.env.DEV && usesFirebaseEmulators && import.meta.env.VITE_LOCAL_STORIES === 'true';
const previewApi = '/api/local-storybooks';
type SlideIndex = Record<string, string>;

async function request(name: string, signal: AbortSignal) {
  const token = await auth.currentUser?.getIdToken();
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (!token) throw storybookError({ status: 401 });
  const base = localPreview ? previewApi : '/api/storybooks';
  const path = localPreview && name !== 'library' ? '/images/' + name : '/' + name;
  const response = await fetch(base + path, {
    cache: 'no-store', signal, headers: { Authorization: 'Bearer ' + token },
  });
  if (!response.ok) {
    throw storybookError({ status: response.status });
  }
  return response;
}

type GetImage = (name: string, episode?: AbortSignal, onRetry?: RetryNotice) => Promise<Blob>;
type Player = Window & {
  openLibrary?: (library: unknown, getImage: GetImage, makeScript: (id: number) => Promise<Blob>) => void;
};

function imageLoader(slides: SlideIndex, viewer: AbortSignal): GetImage {
  return async (name, episode, onRetry) => {
    const id = /^motion-[a-f0-9]{24}$/.test(name) ? name : 'slide-' + slides[name];
    if (!/^(motion-[a-f0-9]{24}|slide-[a-f0-9]{32})$/.test(id)) throw storybookError({ status: 404 });
    return requestStoryResource(async signal => (await request(id, signal)).blob(),
      episode ? [viewer, episode] : [viewer], { picture: true, onRetry });
  };
}

export default function SchoolStorybooks(_props: { pastor: boolean }) {
  const { hash } = useLocation();
  const pending = useRef<AbortController | null>(null);
  const hasSession = useRef(false);
  const [waiting, setWaiting] = useState(false);
  const [failure, setFailure] = useState('');
  const episode = /^#ep-\d+$/.test(hash) ? hash : '';
  useEffect(() => {
    const previous = document.title;
    document.title = '유치부 구연동화 · 한우리교회';
    return () => {
      document.title = previous;
      pending.current?.abort();
      if (hasSession.current) {
        void fetch(previewApi + '/session', {
          method: 'DELETE', keepalive: true,
        }).catch(() => {});
      }
    };
  }, []);
  async function start(frame: HTMLIFrameElement) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const player = frame.contentWindow as Player | null;
      const open = player?.openLibrary;
      if (!open) throw new Error('Player unavailable');
      const library = await requestStoryResource(
        async signal => (await request('library', signal)).json(), [controller.signal],
      );
      if (controller.signal.aborted) return;
      hasSession.current = localPreview;
      if (!frame.isConnected) return;
      if (!library.books.length) { setWaiting(true); return; }
      if (player?.openLibrary === open) {
        open(library, imageLoader(library.slides, controller.signal), async id => {
          const { createScriptPdf } = await import('./storybookPdf');
          return createScriptPdf(library, id, controller.signal);
        });
      }
    } catch (error) {
      if (!controller.signal.aborted && frame.isConnected) setFailure(storybookError(error).message);
    }
  }
  if (failure || waiting) return (
    <main className="mx-auto max-w-md p-6 text-center">
      <p role="alert">{waiting ? '아직 열람할 수 있는 이야기가 없습니다. 첫 이야기는 12월 26일에 열립니다.' : failure}</p>
      <button type="button" className="m-4 min-h-12 font-bold" onClick={() => { setWaiting(false); setFailure(''); }}>다시 시도</button>
      <Link to="/next/school?class=seed" className="underline">씨앗반으로 돌아가기</Link>
    </main>
  );
  return (
    <iframe title="한우리교회 유치부 구연동화"
      className="fixed inset-0 z-50 h-dvh w-full border-0 bg-white"
      src={'/storybooks/index.html' + episode}
      onLoad={event => void start(event.currentTarget)}
      allow="fullscreen; screen-wake-lock; web-share; encrypted-media; picture-in-picture" allowFullScreen />
  );
}
