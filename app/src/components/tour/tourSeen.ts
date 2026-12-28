import type { TourView } from './steps';

/**
 * Which tours this browser has already shown: one cookie per view, kept for a year, no personal data.
 * Later this becomes a flag on the user; only this file has to change then.
 */
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const cookieName = (view: TourView) => `tp_tour_${view}`;

export function isTourSeen(view: TourView): boolean {
  if (!navigator.cookieEnabled) return true; // can't be remembered: don't show the tour on every visit
  return document.cookie.split('; ').includes(`${cookieName(view)}=1`);
}

export function markTourSeen(view: TourView): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${cookieName(view)}=1; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax${secure}`;
}
