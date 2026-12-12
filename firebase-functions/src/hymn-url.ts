// The manual form, release review and scheduled jobs accept the same YouTube URLs.
export function normalizeHymnUrl(description: string) {
  let url: URL;
  try {
    url = new URL(description.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const video =
    host === 'youtu.be'
      ? url.pathname.slice(1)
      : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)
        ? url.pathname === '/watch'
          ? url.searchParams.get('v')
          : /^\/(?:live|shorts|embed)\/([\w-]+)$/.exec(url.pathname)?.[1]
        : '';
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !video ||
    !/^[\w-]{11}$/.test(video) ||
    /\s/.test(description.trim())
  )
    return null;
  return 'https://www.youtube.com/watch?v=' + video;
}
