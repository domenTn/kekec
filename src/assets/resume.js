/* "Continue your plan" on the home page. The planner remembers the last route and day in
   this browser (kekec.lastPlan); if that day has not passed yet, the home page offers to
   open the planner on it again. Nothing is sent anywhere. */
import { todayInSlovenia } from './lib/calendar.js';

const card = document.querySelector('[data-resume]');
if (card) show();

function show() {
  let last = null;
  try { last = JSON.parse(localStorage.getItem('kekec.lastPlan')); } catch { return; }
  if (!last || !last.route || !last.name) return;

  const iso = /^\d{4}-\d{2}-\d{2}$/.test(last.date ?? '') ? last.date : null;
  if (iso && iso < todayInSlovenia()) return;   // that hike is over

  const q = new URLSearchParams({ route: last.route });
  if (iso) q.set('date', iso);
  card.href = `${card.getAttribute('href')}?${q}`;
  card.querySelector('[data-resume-name]').textContent = last.name;
  if (iso) {
    const locale = document.documentElement.lang === 'sl' ? 'sl-SI' : 'en-GB';
    card.querySelector('[data-resume-date]').textContent = new Intl.DateTimeFormat(locale,
      { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  }
  card.hidden = false;
}
