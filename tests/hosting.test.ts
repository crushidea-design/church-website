import { readdir, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { isRaahSurface } from '../src/lib/appSurface';
import { prepareHosting } from '../scripts/prepare-hosting.mjs';

const root = new URL('../', import.meta.url);
const sourceHtml = await readFile(new URL('index.html', root), 'utf8');
const hosting = JSON.parse(await readFile(new URL('firebase.hosting.json', root), 'utf8')).hosting;
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function metadata(hostname: string, pathname: string, surface?: string) {
  const values: Record<string, string> = {};
  const document = {
    title: '함께 지어져가는 교회',
    documentElement: { dataset: { appSurface: surface } },
    querySelector: () => null,
    getElementById: (id: string) => ({ setAttribute: (_key: string, value: string) => { values[id] = value; } }),
  };
  const script = sourceHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  expect(script).toBeTruthy();
  vm.runInNewContext(script!, { window: { location: { hostname, pathname } }, document });
  return { title: document.title, manifest: values['app-manifest'], appleIcon: values['app-apple-icon'] };
}

const schoolHtml = await readFile(new URL('next.html', root), 'utf8');
const firstVisit = schoolHtml.match(/<script data-public-flag="">([\s\S]*?)<\/script>/)![1];
function visit(pathname: string, enabled: unknown, checked = false, hostname = 'builttogether.church', standalone = false) {
  const window: { navigator: { standalone: boolean }; schoolFirstVisit?: Promise<boolean> } = { navigator: { standalone } };
  const artwork: Record<string, {media?: string}> = {};
  const requests: RequestInit[] = [];
  const memory = new Map(checked ? [['school-flag-checked', '1']] : []);
  vm.runInNewContext(firstVisit, {
    window, location: { pathname, hostname }, AbortController, setTimeout, clearTimeout,
    document: {
      currentScript: { dataset: { publicFlag: 'masked-url' } },
      getElementById: (id: string) => (artwork[id] = {}),
    },
    sessionStorage: { getItem: memory.get.bind(memory), setItem: memory.set.bind(memory) },
    fetch: async (_url: string, options: RequestInit) => {
      requests.push(options);
      return { ok: true, json: () => ({ fields: { sunday_school_2027: { booleanValue: enabled } } }) };
    },
  });
  return { artwork, requests, memory, result: window.schoolFirstVisit };
}

const showIntro = schoolHtml.match(/<script data-school-intro>([\s\S]*?)<\/script>/)![1];
async function launchIntro(pathname: string, enabled: unknown, elapsed = 800, boot = true) {
  const image = { src: '' };
  const content = { querySelector: (selector: string) => selector === 'img' ? image : null };
  let shown = false;
  const elements: Record<string, unknown> = {
    'intro-art': { href: '/assets/art.webp' },
    'school-boot': boot ? {} : null,
    'school-intro-template': { content, replaceWith: (node: unknown) => { shown = node === content; } },
  };
  const schoolFirstVisit = Promise.resolve(enabled);
  vm.runInNewContext(showIntro, {
    window: { schoolFirstVisit }, location: { pathname }, performance: { now: () => elapsed },
    document: { getElementById: (id: string) => elements[id] },
  });
  await schoolFirstVisit;
  return shown && image.src;
}

describe('public school document', () => {
  it('requests just the landing art and a fresh public field without credentials', async () => {
    const first = visit('/next/', true);
    expect(await first.result).toBe(true);
    expect(first.artwork).toEqual({ 'intro-art': { media: 'all' } });
    expect(first.requests).toMatchObject([{ credentials: 'omit', cache: 'no-store' }]);
    expect([...first.memory]).toEqual([['school-flag-checked', '1']]);
    const again = visit('/next/school', true, true);
    expect(again.artwork).toEqual({ 'school-art': { media: 'all' } });
    expect(again.requests).toHaveLength(0);
  });

  it('rechecks the public flag on a restored standalone intro launch only', async () => {
    expect(visit('/next', true, true).requests).toHaveLength(0);
    expect(visit('/next/school', true, true, 'builttogether.church', true).requests).toHaveLength(0);
    const restored = visit('/next', true, true, 'builttogether.church', true);
    expect(restored.requests).toHaveLength(1);
    expect(await restored.result).toBe(true);
  });

  it('shows the public intro before app modules only for a fresh, positive result', async () => {
    expect(await launchIntro('/next/', true)).toBe('/assets/art.webp');
    expect(await launchIntro('/next/school/intro', true)).toBe('/assets/art.webp');
    expect(await launchIntro('/next/school', true)).toBe(false);
    expect(await launchIntro('/next', false)).toBe(false);
    expect(await launchIntro('/next', 'true')).toBe(false);
    expect(await launchIntro('/next', true, 5000)).toBe(false);
    expect(await launchIntro('/next', true, 900, false)).toBe(false);
  });

  it('skips other paths and hosts and never treats a string as a release', async () => {
    const post = visit('/next/post/example', true);
    expect(post.artwork).toEqual({});
    expect(post.requests).toHaveLength(0);
    expect(visit('/next', true, false, 'preview.web.app').requests).toHaveLength(0);
    const malformed = visit('/next/school/intro', 'true');
    expect(await malformed.result).toBe(false);
    expect(malformed.memory.size).toBe(0);
  });
});

describe('Hosting surface selection', () => {
  it('requires the RAAH build marker or exact production hostname', () => {
    expect(isRaahSurface('raah.builttogether.church')).toBe(true);
    expect(isRaahSurface('demo--preview.web.app', 'raah')).toBe(true);
    expect(isRaahSurface('demo--preview.web.app')).toBe(false);
    expect(isRaahSurface('raah.builttogether.church.example.com')).toBe(false);
    expect(isRaahSurface('localhost', '?surface=raah')).toBe(false);
  });

  it.each(['/', '/members', '/next', '/next-generation/example'])('keeps preview RAAH metadata at %s', (pathname) => {
    expect(metadata('preview.web.app', pathname, 'raah')).toEqual({ title: 'RAAH', manifest: '/raah.webmanifest', appleIcon: '/raah-apple-touch-icon.png' });
  });

  it('preserves church, next-generation and path-based RAAH metadata', () => {
    expect(metadata('preview.web.app', '/')).toEqual({ title: '함께 지어져가는 교회', manifest: undefined, appleIcon: undefined });
    expect(metadata('preview.web.app', '/raah')).toEqual({ title: 'RAAH', manifest: '/raah-path.webmanifest', appleIcon: '/raah-apple-touch-icon.png' });
    expect(metadata('raah.builttogether.church', '/')).toEqual({ title: 'RAAH', manifest: '/raah.webmanifest', appleIcon: '/raah-apple-touch-icon.png' });
  });

  it.each(['/next', '/next/school/intro', '/next/young-adults', '/next/post/id', '/next-generation/children'])('uses the school app identity at %s', pathname => {
    expect(metadata('preview.web.app', pathname)).toEqual({
      title: '한우리 주일학교', manifest: '/next.webmanifest', appleIcon: '/sunday-school-apple-touch-icon.png',
    });
  });

  it('keeps the school icons consistent across standalone HTML and both install manifests', async () => {
    for (const name of ['next.html', 'public/next-generation-preview.html']) {
      const html = await readFile(new URL(name, root), 'utf8');
      expect(html).toContain('name="apple-mobile-web-app-title" content="한우리 주일학교"');
      expect(html).toContain('rel="apple-touch-icon" sizes="180x180" href="/sunday-school-apple-touch-icon.png"');
      expect(html).toContain('href="/sunday-school-logo.svg"');
    }
    const checkPng = async (src: string, size: number) => {
      const png = await readFile(new URL('public' + src, root));
      expect(png.toString('ascii', 1, 4)).toBe('PNG');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
    };
    await checkPng('/sunday-school-apple-touch-icon.png', 180);
    for (const app of ['next', 'next-generation']) {
      const manifest = JSON.parse(await readFile(new URL(`public/${app}.webmanifest`, root), 'utf8'));
      expect(manifest).toMatchObject({ name: '한우리 주일학교', short_name: '한우리 주일학교', start_url: '/' + app, scope: '/' + app });
      if (app === 'next') expect(manifest.id).toBe('/next');
      for (const { src, sizes, purpose } of manifest.icons) {
        const size = parseInt(sizes, 10);
        expect(src).toBe(`/sunday-school-${purpose === 'maskable' ? 'maskable' : 'icon'}-${size}.png`);
        await checkPng(src, size);
      }
    }
  });
});

describe('Hosting build preparation', () => {
  it('ships the storybook player, font notice and signatures without private slides or scripts', async () => {
    const names = await readdir(new URL('public/storybooks/', root));
    expect(names.sort()).toEqual(['books.css', 'books.js', 'camera-layers.js', 'index.html',
      'nanum-gothic-license.txt', 'signature-day.png', 'signature-night.png']);
    const notice = await readFile(new URL('public/storybooks/nanum-gothic-license.txt', root), 'utf8');
    const license = await readFile(new URL('node_modules/@expo-google-fonts/nanum-gothic/LICENSE_FONT', root), 'utf8');
    expect(notice.trim()).toBe(license.replace(/[ \t]+$/gm, '').trim());
    const motion = await readFile(new URL('public/storybooks/camera-layers.js', root), 'utf8');
    expect(motion).not.toMatch(/data:image|youtube|youtu\.be|[a-f0-9]{24}|[가-힣]/i);
  });

  it('isolates RAAH entry and manifest, retains assets, and is repeatable without changing the Netlify build', async () => {
    const dist = await mkdtemp(path.join(tmpdir(), 'church-hosting-'));
    temporary.push(dist);
    await mkdir(path.join(dist, 'assets'));
    await writeFile(path.join(dist, 'assets/app-hash.js'), 'built bundle');
    await writeFile(path.join(dist, 'index.html'), sourceHtml);
    await writeFile(path.join(dist, 'next.html'), '<html>next</html>');
    await writeFile(path.join(dist, '_redirects'), 'netlify-only');
    await writeFile(path.join(dist, '.env'), 'PRIVATE_BUILD_SETTING=synthetic');
    await writeFile(path.join(dist, 'firebase-debug.log'), 'emulator diagnostics');
    const original = '{"id":"https://raah.builttogether.church/","start_url":"https://raah.builttogether.church/","scope":"https://raah.builttogether.church/"}';
    await writeFile(path.join(dist, 'raah.webmanifest'), original);
    await prepareHosting(dist);
    await writeFile(path.join(dist, 'hosting/raah/stale.txt'), 'old');
    await prepareHosting(dist);
    expect(await readFile(path.join(dist, 'index.html'), 'utf8')).toBe(sourceHtml);
    expect(await readFile(path.join(dist, 'raah.webmanifest'), 'utf8')).toBe(original);
    for (const surface of ['church', 'raah']) {
      const target = path.join(dist, 'hosting', surface);
      expect(await readFile(path.join(target, 'assets/app-hash.js'), 'utf8')).toBe('built bundle');
      await expect(readFile(path.join(target, '_redirects'))).rejects.toThrow();
      await expect(readFile(path.join(target, '.env'))).rejects.toThrow();
      await expect(readFile(path.join(target, 'firebase-debug.log'))).rejects.toThrow();
      await expect(readFile(path.join(target, 'stale.txt'))).rejects.toThrow();
    }
    expect(await readFile(path.join(dist, 'hosting/church/index.html'), 'utf8')).toBe(sourceHtml);
    expect(await readFile(path.join(dist, 'hosting/raah/index.html'), 'utf8')).toContain('data-app-surface="raah"');
    await expect(readFile(path.join(dist, 'hosting/raah/next.html'))).rejects.toThrow();
    expect(JSON.parse(await readFile(path.join(dist, 'hosting/raah/raah.webmanifest'), 'utf8'))).toEqual({ id: '/', start_url: '/', scope: '/' });
  });
});

describe('Hosting function boundary', () => {
  it('routes RAAH and the legacy OAuth callback before the general API allowlist and SPA', () => {
    for (const site of hosting) {
      expect(site.rewrites.slice(0, 3)).toEqual([
        { source: '/.netlify/functions/raah-calendar-callback', function: { functionId: 'raahApi', region: 'asia-northeast1' } },
        { source: '/api/raah/**', function: { functionId: 'raahApi', region: 'asia-northeast1' } },
        { source: '/api/**', function: { functionId: 'siteApi', region: 'asia-northeast1' } },
      ]);
      expect(site.rewrites.at(-1)).toEqual({ source: '**', destination: '/index.html' });
      // No scheduled function may become an HTTP rewrite or a Hosting deploy dependency.
      expect(site.rewrites.filter((rule: { function?: unknown }) => rule.function)).toHaveLength(3);
    }
  });
});
