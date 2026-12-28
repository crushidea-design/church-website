import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';

// `settings` is publicly readable, so guests can read the flag too.
export const SUNDAY_SCHOOL_FLAG_DOC = { collection: 'settings', id: 'next_generation_flags' } as const;
export const SUNDAY_SCHOOL_FLAG_FIELD = 'sunday_school_2027';

declare global {
  interface Window { schoolFirstVisit?: Promise<boolean> }
}

export function watchSchoolFlag(update: (enabled: boolean) => void, initial?: Promise<boolean>) {
  // Only a fresh, positive public response may shorten the initial wait.
  // Never override the live listener, even if its first result was an error.
  let waiting = true;
  const stop = onSnapshot(
    doc(db, SUNDAY_SCHOOL_FLAG_DOC.collection, SUNDAY_SCHOOL_FLAG_DOC.id),
    (snap) => {
      waiting = false;
      update(snap.data()?.[SUNDAY_SCHOOL_FLAG_FIELD] === true);
    },
    (err) => {
      waiting = false;
      console.error('Failed to load sunday school flag', err);
      update(false);
    },
  );
  void initial?.then(enabled => {
    if (waiting && enabled === true && performance.now() < 5000) update(true);
  }, () => { /* The listener handles an unavailable first read. */ });
  return () => {
    waiting = false;
    stop();
  };
}

export function useSundaySchool2027Flag(useFirstVisit = false): { enabled: boolean; loading: boolean } {
  const [state, setState] = useState({ enabled: false, loading: true });

  useEffect(() => {
    const initial = useFirstVisit ? window.schoolFirstVisit : undefined;
    if (initial) delete window.schoolFirstVisit;
    return watchSchoolFlag(enabled => setState({ enabled, loading: false }), initial);
  }, [useFirstVisit]);

  return state;
}
