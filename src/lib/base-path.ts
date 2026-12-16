/**
 * Runtime subpath & asset helper so STAR works seamlessly at root (`/`)
 * as well as under a reverse-proxy or direct port subpath such as `/star/`
 * (e.g. http://tarakanita.ddns.net:7410/star/ -> 0.0.0.0:7410).
 */
export const DEFAULT_LOGO_PATH = '/assets/tarakanita-logo.png';
export const DEFAULT_BANNER_PATH = '/src/assets/images/school_banner_tarakanita_1796395716030.jpg';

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

export function resolveAssetImageUrl(rawUrl?: string | null, fallbackPath: string = DEFAULT_LOGO_PATH): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.includes('Gemini_Generated_Image_grui3grui3grui3g')) {
    return withBasePath(fallbackPath);
  }
  // Convert Google Drive share links into direct image URLs
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch?.[1]) {
    return `https://drive.google.com/uc?export=view&id=${driveFileMatch[1]}`;
  }
  const driveOpenMatch = trimmed.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i);
  if (driveOpenMatch?.[1]) {
    return `https://drive.google.com/uc?export=view&id=${driveOpenMatch[1]}`;
  }
  return withBasePath(trimmed);
}
