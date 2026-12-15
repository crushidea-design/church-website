import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bytes, connectFirestoreEmulator, doc, getDoc, getFirestore } from 'firebase/firestore/lite';
import { auth, usesFirebaseEmulators } from '../../lib/firebase';
import config from '../../../firebase-applet-config.json';

// Firestore Lite performs an authenticated server read without an IndexedDB copy.
const store = getFirestore(auth.app, usesFirebaseEmulators ? '(default)' : config.firestoreDatabaseId);
if (usesFirebaseEmulators) connectFirestoreEmulator(store, '127.0.0.1', 8180);

async function load(id: string) {
  const snapshot = await getDoc(doc(store, 'next_generation_storybooks', id));
  if (!snapshot.exists()) throw new Error('Missing storybook asset');
  return snapshot;
}
async function loadImage(name: string) {
  if (!/^(header|cover\d+|[a-f0-9]{16})$/.test(name)) throw new Error('Invalid image');
  const data = (await load('slide-' + name)).get('data');
  if (!(data instanceof Bytes)) throw new Error('Missing picture');
  return new Blob([new Uint8Array(data.toUint8Array())], { type: 'image/webp' });
}

type Player = Window & { openLibrary?: (library: unknown, getImage: typeof loadImage) => void };

async function libraryForViewer(pastor: boolean) {
  const books = [];
  const reading: Record<number, unknown> = {};
  // Every chapter is checked independently on the server, including deep links.
  for (let id = 1; id <= 10; id++) {
    try {
      const snapshot = await load('episode-' + id);
      const { book, reading: text } = JSON.parse(snapshot.get('data'));
      const date = snapshot.get('releaseAt').toDate();
      const label = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' }).format(date);
      books.push({ ...book, release: label });
      reading[id] = text;
    } catch (error) {
      if (!pastor && (error as { code?: string }).code === 'permission-denied') break;
      throw error;
    }
  }
  return { books, reading };
}

export default function SchoolStorybooks({ pastor }: { pastor: boolean }) {
  const { hash } = useLocation();
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const episode = /^#ep-\d+$/.test(hash) ? hash : '';
  useEffect(() => {
    const previous = document.title;
    document.title = '유치부 구연동화 · 한우리교회';
    return () => { document.title = previous; };
  }, []);
  async function start(frame: HTMLIFrameElement) {
    try {
      const player = frame.contentWindow as Player | null;
      const open = player?.openLibrary;
      if (!open) throw new Error('Player unavailable');
      const library = await libraryForViewer(pastor);
      if (!frame.isConnected) return;
      if (!library.books.length) { setWaiting(true); return; }
      if (frame.isConnected && player?.openLibrary === open) open(library, loadImage);
    } catch {
      if (frame.isConnected) setFailed(true);
    }
  }
  if (failed || waiting) return (
    <main className="mx-auto max-w-md p-6 text-center">
      <p role="alert">{waiting ? '아직 열람할 수 있는 이야기가 없습니다. 첫 이야기는 12월 27일에 열립니다.' : '구연동화를 열 수 없습니다. 로그인 상태와 열람 권한, 인터넷 연결을 확인해 주세요.'}</p>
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
