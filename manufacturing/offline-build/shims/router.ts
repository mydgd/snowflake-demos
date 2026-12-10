/** Hash router standing in for next/navigation: #/production?plant=1000 */
import { useSyncExternalStore } from 'react';
declare const __ICON__: string;
export const asset = (src: string) => (src === '/icon.svg' ? __ICON__ : src);
export const toHash = (href: string) => (href.startsWith('#') || /^[a-z]+:/i.test(href) ? href : '#' + (href.startsWith('/') ? href : '/' + href));
const read = () => {
  const h = window.location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = h.split('?');
  return { path: path || '/', qs };
};
let snap = read();
const subs = new Set<() => void>();
window.addEventListener('hashchange', () => { snap = read(); window.scrollTo(0, 0); subs.forEach((f) => f()); });
const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };
const getPath = () => snap.path;
const getQs = () => snap.qs;
export const usePathname = () => useSyncExternalStore(subscribe, getPath);
export function useSearchParams() {
  const qs = useSyncExternalStore(subscribe, getQs);
  return new URLSearchParams(qs);
}
const go = (href: string, replace: boolean) => {
  const h = toHash(href);
  if (replace) { history.replaceState(null, '', h); snap = read(); subs.forEach((f) => f()); }
  else window.location.hash = h.slice(1);
};
const router = { push: (h: string) => go(h, false), replace: (h: string) => go(h, true), back: () => history.back(), refresh: () => {}, prefetch: () => {} };
export const useRouter = () => router;
export const redirect = (h: string) => go(h, true);
export const notFound = () => {};
