/**
 * Runtime subpath helper so STAR works seamlessly at root (`/`)
 * as well as under a reverse-proxy subpath such as `/star/`
 * (e.g. http://tarakanita.ddns.net/star/ -> localhost:7410).
 */
export function getAppBasePath(): string {
  if (typeof window === 'undefined') return '';
  const pathname = window.location.pathname || '/';
  if (pathname === '/star' || pathname.startsWith('/star/')) {
    return '/star';
  }
  const viteBase = import.meta.env.BASE_URL || '/';
  if (viteBase && viteBase !== '/' && viteBase !== './') {
    return viteBase.replace(/\/+$/, '');
  }
  return '';
}

export function withBasePath(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (
    /^(?:https?:)?\/\//i.test(pathOrUrl) ||
    pathOrUrl.startsWith('data:') ||
    pathOrUrl.startsWith('blob:') ||
    pathOrUrl.startsWith('#')
  ) {
    return pathOrUrl;
  }
  const base = getAppBasePath();
  if (!base) return pathOrUrl;
  if (pathOrUrl === base || pathOrUrl.startsWith(`${base}/`)) {
    return pathOrUrl;
  }
  if (pathOrUrl.startsWith('/')) {
    return `${base}${pathOrUrl}`;
  }
  if (pathOrUrl.startsWith('./')) {
    return `${base}/${pathOrUrl.slice(2)}`;
  }
  return `${base}/${pathOrUrl}`;
}
