import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bytes, connectFirestoreEmulator, doc, getDoc, getFirestore } from 'firebase/firestore/lite';
import { auth, usesFirebaseEmulators } from '../../lib/firebase';
import config from '../../../firebase-applet-config.json';

// Firestore Lite performs an authenticated server read without an IndexedDB copy.
const store = getFirestore(auth.app, usesFirebaseEmulators ? '(default)' : config.firestoreDatabaseId);
if (usesFirebaseEmulators) connectFirestoreEmulator(store, '127.0.0.1', 8180);

class MissingAsset extends Error {}
async function load(id: string) {
  const snapshot = await getDoc(doc(store, 'next_generation_storybooks', id));
  if (!snapshot.exists()) throw new MissingAsset('Missing storybook asset');
  return snapshot;
}
const localPreview = import.meta.env.DEV && usesFirebaseEmulators && import.meta.env.VITE_LOCAL_STORIES === 'true';
const previewApi = '/api/local-storybooks';
const videoSession = '/api/storybook-video/session';
type SlideIndex = Record<string, string>;

async function availableVideos(signal: AbortSignal): Promise<number[]> {
  const request = new AbortController();
  const cancel = () => request.abort();
  const timeout = window.setTimeout(cancel, 8000);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token || signal.aborted) return [];
    const response = await fetch(videoSession, {
      method: 'POST', signal: request.signal, cache: 'no-store', headers: { Authorization: 'Bearer ' + token },
    });
    if (!response.ok) return [];
    const { videos } = await response.json();
    return Array.isArray(videos) ? videos.filter(id => id === 1 || id === 2) : [];
  } catch { return []; } // Offline video must never block manual reading.
  finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}


async function loadImage(name: string, slides: SlideIndex) {
  const motion = /^motion-[a-f0-9]{24}$/.test(name);
  if (!motion && !/^(header|cover\d+|[a-f0-9]{16})$/.test(name)) throw new Error('Invalid image');
  const version = slides[name];
  const id = motion ? name : 'slide-' + (/^[a-f0-9]{32}$/.test(version) ? version : name);
  if (localPreview) {
    const result = await fetch(previewApi + '/images/' + id, { cache: 'no-store' });
    if (!result.ok) throw new MissingAsset();
    return result.blob();
  }
  const data = (await load(id)).get('data');
  if (!(data instanceof Bytes)) throw new Error('Missing picture');
  return new Blob([new Uint8Array(data.toUint8Array())], { type: motion ? 'application/octet-stream' : 'image/webp' });
}

type Player = Window & { openLibrary?: (library: unknown, getImage: (name: string) => Promise<Blob>) => void };

async function libraryForViewer(pastor: boolean, signal: AbortSignal) {
  if (localPreview) {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new MissingAsset();
    const response = await fetch(previewApi + '/library', {
      cache: 'no-store', headers: { Authorization: 'Bearer ' + token },
    });
    if (!response.ok) throw new MissingAsset();
    return response.json();
  }
  const slides: SlideIndex = {};
  const books = [];
  const reading: Record<number, unknown> = {};
  // Every chapter is checked independently on the server, including deep links.
  for (let id = 1; id <= 22; id++) {
    try {
      const snapshot = await load('episode-' + id);
      const { book, reading: text } = JSON.parse(snapshot.get('data'));
      const date = snapshot.get('releaseAt').toDate();
      const label = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' }).format(date);
      let camera;
      try {
        const entries = JSON.parse(snapshot.get('camera') || 'null');
        if (Array.isArray(entries) && entries.length === book.pages.length) camera = entries;
      } catch { /* A damaged motion index must not prevent reading the book. */ }
      const index = snapshot.get('slides');
      if (index) {
        try { Object.assign(slides, JSON.parse(index)); }
        catch { /* Old slide names are still usable without an edition index. */ }
      }
      const registered = (id === 1 || id === 2) && snapshot.get('videoReady') === true;
      books.push({ ...book, camera, release: label, video: registered });
      reading[id] = text;
    } catch (error) {
      if (id > 10 && error instanceof MissingAsset) break;
      if (!pastor && (error as { code?: string }).code === 'permission-denied') break;
      throw error;
    }
  }
  if (books.some(book => book.video)) {
    const enabled = await availableVideos(signal);
    for (const book of books) book.video = book.video && enabled.includes(book.id);
  }
  return { books, reading, slides };
}

export default function SchoolStorybooks({ pastor }: { pastor: boolean }) {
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
        void fetch(localPreview ? previewApi + '/session' : videoSession, {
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
      const library = await libraryForViewer(pastor, controller.signal);
      if (controller.signal.aborted) return;
      hasSession.current = localPreview || library.books.some((book: { video?: boolean }) => book.video);
      if (!frame.isConnected) return;
      if (!library.books.length) { setWaiting(true); return; }
      if (frame.isConnected && player?.openLibrary === open) open(library, name => loadImage(name, library.slides));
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
      allow="fullscreen; screen-wake-lock; web-share" allowFullScreen />
  );
}
