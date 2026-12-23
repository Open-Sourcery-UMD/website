export function logInPath(returnTo: string): string {
  return `/log-in?next=${encodeURIComponent(returnTo)}`;
}

/** Only same-site paths: "//host" and "/\host" would leave for another site */
export function returnPath(): string {
  const next = new URLSearchParams(window.location.search).get('next');
  if (!next?.startsWith('/')) return '/';

  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin ? url.pathname + url.search + url.hash : '/';
}
