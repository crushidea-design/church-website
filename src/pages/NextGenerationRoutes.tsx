import { lazy, Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { preload } from 'react-dom';
import SchoolIntroHero from '../features/sunday-school/intro/SchoolIntroHero';
import walkToChurch from '../features/sunday-school/intro/walk-to-church.webp';
import bibleLandscape from '../features/sunday-school/home/assets/bible-landscape.webp';
import { Navigate, useLocation } from 'react-router-dom';
import { NextGenerationAuthProvider, useNextGenerationAuth } from '../lib/nextGenerationAuth';
import { NextGenerationCmsProvider } from '../lib/nextGenerationCms';
import { SCHOOL_NAME } from '../features/sunday-school/identity';
import { useSundaySchool2027Flag } from '../features/sunday-school/flags';
import { clearPublicMaterials, loadPublicMaterials } from '../features/sunday-school/home/publicMaterials';
import { schoolDay } from '../features/sunday-school/home/useSchoolDay';
import { MaterialInbox } from '../features/next-generation/MaterialInbox';
import NextPagePlaceholder from '../features/next-generation/NextPagePlaceholder';
import NextGenerationSchool from './NextGenerationSchool';
import { initializeNextGenerationBadgeSync, setNextGenerationBadgeCount } from '../services/appBadgeService';
import {
  NEXT_GENERATION_NOTIFICATION_TOPIC,
  onMessageListener,
  requestNotificationPermission,
} from '../services/notificationService';

const NextGeneration = lazy(() => import('./NextGeneration'));

function useNextGenerationHead() {
  useEffect(() => {
    // A direct visit to next.html already has these tags. Preserve the DOM
    // and leave the icon and manifest requests alone in that case.
    if (document.title === SCHOOL_NAME.ko && document.head.querySelector('link[rel="manifest"][href="/next.webmanifest"]')) return;
    const previousTitle = document.title;
    const previousLinks = Array.from(
      document.head.querySelectorAll<HTMLLinkElement>('link[rel*="icon"], link[rel="manifest"]')
    ).map((link) => link.cloneNode(true) as HTMLLinkElement);
    const previousAppleTitle = document.head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]')?.content;
    const previousThemeColor = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content;
    const hadAppleTitle = document.head.querySelector('meta[name="apple-mobile-web-app-title"]') !== null;
    const hadThemeColor = document.head.querySelector('meta[name="theme-color"]') !== null;

    document.head
      .querySelectorAll<HTMLLinkElement>('link[rel*="icon"], link[rel="manifest"]')
      .forEach((link) => link.remove());

    const addHeadLink = (attributes: Record<string, string>) => {
      const link = document.createElement('link');
      Object.entries(attributes).forEach(([key, value]) => link.setAttribute(key, value));
      link.dataset.nextGenerationHead = 'true';
      document.head.appendChild(link);
    };

    const ensureMeta = (name: string) => {
      let meta = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = name;
        meta.dataset.nextGenerationHead = 'true';
        document.head.appendChild(meta);
      }
      return meta;
    };

    document.title = SCHOOL_NAME.ko;
    ensureMeta('apple-mobile-web-app-title').content = SCHOOL_NAME.ko;
    ensureMeta('theme-color').content = '#2f5e54';

    addHeadLink({ rel: 'icon', type: 'image/svg+xml', href: '/sunday-school-logo.svg' });
    addHeadLink({ rel: 'icon', type: 'image/png', sizes: '48x48', href: '/sunday-school-icon-48.png' });
    addHeadLink({ rel: 'icon', type: 'image/png', sizes: '192x192', href: '/sunday-school-icon-192.png' });
    addHeadLink({ rel: 'icon', type: 'image/png', sizes: '512x512', href: '/sunday-school-icon-512.png' });
    addHeadLink({ rel: 'apple-touch-icon', sizes: '180x180', href: '/sunday-school-apple-touch-icon.png' });
    addHeadLink({ rel: 'manifest', href: '/next.webmanifest' });

    return () => {
      document.title = previousTitle;
      document.head
        .querySelectorAll<HTMLLinkElement>('link[data-next-generation-head="true"]')
        .forEach((link) => link.remove());

      previousLinks.forEach((link) => document.head.appendChild(link));

      const appleTitle = document.head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
      if (appleTitle) {
        if (hadAppleTitle && previousAppleTitle !== undefined) {
          appleTitle.content = previousAppleTitle;
        } else {
          appleTitle.remove();
        }
      }

      const themeColor = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (themeColor) {
        if (hadThemeColor && previousThemeColor !== undefined) {
          themeColor.content = previousThemeColor;
        } else {
          themeColor.remove();
        }
      }
    };
  }, []);
}

function useNextGenerationAppBadge() {
  const { user, hasAccess, unreadCount, loading, materialInbox, inboxStatus } = useNextGenerationAuth();

  useEffect(() => {
    return initializeNextGenerationBadgeSync();
  }, []);

  useEffect(() => {
    if (loading) {
      return;
    }

    if (!hasAccess) {
      void setNextGenerationBadgeCount(0);
      return;
    }

    if (materialInbox && inboxStatus !== 'ready') return;
    void setNextGenerationBadgeCount(unreadCount);
  }, [hasAccess, loading, unreadCount, materialInbox, inboxStatus]);

  useEffect(() => {
    if (!hasAccess) {
      return;
    }

    return onMessageListener(payload => {
      if (!materialInbox || payload.data?.appScope !== 'next' || !payload.notification) return;
      const url = new URL(payload.data.url || '/', window.location.origin);
      if (url.searchParams.get('inbox') !== 'materials') return;
      toast(payload.notification.title, { description: payload.notification.body, id: payload.messageId });
    });
  }, [hasAccess, materialInbox]);

  useEffect(() => {
    if (!user || !hasAccess || typeof window === 'undefined' || !('Notification' in window)) {
      return;
    }

    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (!isStandalone || Notification.permission !== 'granted') {
      return;
    }

    void requestNotificationPermission(user.uid, { topic: NEXT_GENERATION_NOTIFICATION_TOPIC });
  }, [user, hasAccess]);
}

function NextGenerationPages() {
  useNextGenerationHead();
  useNextGenerationAppBadge();
  // Preserve the public first paint through React's initial render and redirect.
  // The marker is presentation only. It never authorizes a route or data query.
  const [earlyIntro] = useState(() => typeof document !== 'undefined' && !!document.getElementById('school-launch-intro'));
  const { enabled, loading } = useSundaySchool2027Flag(true);
  const { isPastor, user, loading: authLoading } = useNextGenerationAuth();
  const { pathname, search, hash } = useLocation();
  const path = pathname.replace(/\/$/, '');
  // Start the guest list alongside the rollout check. The page still waits
  // for access and selects its own tabs before it can use any result.
  const warmGuestList = path === '/next/school' && !authLoading && !user && (loading || enabled);
  useEffect(() => {
    if (user) clearPublicMaterials();
    else if (warmGuestList) {
      // A failed speculative read is retried by the page on demand.
      void loadPublicMaterials(schoolDay().sunday).catch(() => {});
    }
  }, [user, warmGuestList]);
  useEffect(() => {
    if (!loading && !enabled) return;
    if (path === '/next' || path === '/next/school/intro') preload(walkToChurch, { as: 'image', fetchPriority: 'high' });
    if (path === '/next/school') preload(bibleLandscape, { as: 'image', fetchPriority: 'high' });
  }, [path, loading, enabled]);
  // Start the matching code download alongside the flag and member lookup.
  // These imports load UI code only. Member reads stay inside the gated pages.
  useEffect(() => {
    if (path === '/next/school') void import('../features/sunday-school/SchoolLibraryPage').catch(() => {});
    else if (path === '/next/school/class') void import('../features/sunday-school/class/SchoolClassPage').catch(() => {});
    else if (path !== '/next' && !path.startsWith('/next/school/')) void import('./NextGeneration').catch(() => {});
  }, [path]);
  const section = pathname.split('/').filter(Boolean)[1];

  const welcome = (path === '/next' || path === '/next/school/intro') && (enabled || earlyIntro)
    ? <div className="school-theme"><main className="school-frame"><SchoolIntroHero art={walkToChurch} /></main></div>
    : null;
  if (loading) return <NextPagePlaceholder>{welcome}</NextPagePlaceholder>;
  if (enabled && !section) {
    return (
      <>
        <NextPagePlaceholder>{welcome}</NextPagePlaceholder>
        <Navigate replace to={{ pathname: '/next/school/intro', search, hash }} />
      </>
    );
  }
  const page = section === 'school'
    ? <NextGenerationSchool enabled={enabled} />
    : <NextGeneration enabled={enabled} />;

  // The player handles its own access checks and doesn't need the library catalog.
  if (pathname === '/next/school/storybooks') return page;
  // The intro uses its own public class and term lists. Only staff need
  // the document catalog there (for the management dialog).
  const publicIntro = enabled && path === '/next/school/intro';
  const resourcesOnly = enabled && !isPastor && path === '/next/school';
  return (
    <NextGenerationCmsProvider listen={!publicIntro || isPastor} resourcesOnly={resourcesOnly}>
      <Suspense fallback={<NextPagePlaceholder />}>{page}</Suspense>
      <MaterialInbox />
    </NextGenerationCmsProvider>
  );
}

// Stay mounted across /next, the intro redirect, and changes between sections.
export default function NextGenerationRoutes() {
  return <NextGenerationAuthProvider><NextGenerationPages /></NextGenerationAuthProvider>;
}
