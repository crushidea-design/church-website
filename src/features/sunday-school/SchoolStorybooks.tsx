import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { auth, usesFirebaseEmulators } from '../../lib/firebase';

const localPreview = import.meta.env.DEV && usesFirebaseEmulators && import.meta.env.VITE_LOCAL_STORIES === 'true';
const previewApi = '/api/local-storybooks';
type SlideIndex = Record<string, string>;

async function request(name: string, signal: AbortSignal) {
  const token = await auth.currentUser?.getIdToken();
  if (!token || signal.aborted) throw new Error('Sign-in required');
  const base = localPreview ? previewApi : '/api/storybooks';
  const path = localPreview && name !== 'library' ? '/images/' + name : '/' + name;
  const response = await fetch(base + path, {
    cache: 'no-store', signal, headers: { Authorization: 'Bearer ' + token },
  });
  if (!response.ok) {
    throw Object.assign(new Error('Storybook unavailable'), { status: response.status });
  }
  return response;
}

async function loadImage(name: string, slides: SlideIndex, signal: AbortSignal, episode?: AbortSignal) {
  const id = /^motion-[a-f0-9]{24}$/.test(name) ? name : 'slide-' + slides[name];
  if (!/^(motion-[a-f0-9]{24}|slide-[a-f0-9]{32})$/.test(id)) throw new Error('Invalid picture');
  const combined = episode && AbortSignal.any ? AbortSignal.any([signal, episode]) : signal;
  return (await request(id, combined)).blob();
}

type Player = Window & { openLibrary?: (library: unknown, getImage: (name: string, episode?: AbortSignal) => Promise<Blob>) => void };

export default function SchoolStorybooks(_props: { pastor: boolean }) {
  const { hash } = useLocation();
  const pending = useRef<AbortController | null>(null);
  const hasSession = useRef(false);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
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
    try {
      const player = frame.contentWindow as Player | null;
      const open = player?.openLibrary;
      if (!open) throw new Error('Player unavailable');
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      const library = await (await request('library', controller.signal)).json();
      if (controller.signal.aborted) return;
      hasSession.current = localPreview;
      if (!frame.isConnected) return;
      if (!library.books.length) { setWaiting(true); return; }
      if (frame.isConnected && player?.openLibrary === open) open(library, (name, signal) => loadImage(name, library.slides, controller.signal, signal));
    } catch {
      if (frame.isConnected) setFailed(true);
    }
  }
  if (failed || waiting) return (
    <main className="mx-auto max-w-md p-6 text-center">
      <p role="alert">{waiting ? '아직 열람할 수 있는 이야기가 없습니다. 첫 이야기는 12월 26일에 열립니다.' : '구연동화를 열 수 없습니다. 로그인 상태와 열람 권한, 인터넷 연결을 확인해 주세요.'}</p>
      <button type="button" className="m-4 min-h-12 font-bold" onClick={() => { setWaiting(false); setFailed(false); }}>다시 시도</button>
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
