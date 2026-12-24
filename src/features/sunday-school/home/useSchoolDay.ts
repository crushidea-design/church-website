import { useEffect, useState } from 'react';
import { addDaysToKey } from '../journey/journey';

const koreanDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function schoolDay(now = new Date()) {
  const today = koreanDay.format(now);
  return { today, sunday: addDaysToKey(today, -new Date(today + 'T12:00:00Z').getUTCDay()) };
}

// A phone may resume a tab kept open since the previous Sunday.
export function useSchoolDay() {
  const [day, setDay] = useState(() => schoolDay());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const next = schoolDay();
      setDay(prev => prev.today === next.today ? prev : next);
      clearTimeout(timer);
      const midnight = Date.parse(addDaysToKey(next.today, 1) + 'T00:00:00+09:00');
      timer = setTimeout(refresh, Math.max(100, midnight - Date.now() + 50));
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  return day;
}
