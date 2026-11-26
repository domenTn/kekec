// URL shape, DESIGN.md §3.3.
//
//   /sl/gore/triglav              /en/mountains/triglav
//   /sl/poti/triglav-tominskova   /en/routes/triglav-tominskova
//
// Path segments are translated; the slug id is IDENTICAL across languages. That is
// what makes the language switcher able to land on the same page rather than the
// homepage -- switching language is a segment substitution, never a lookup.

export const LANGS = ['sl', 'en'];
export const DEFAULT_LANG = 'sl';   // "/" serves SI

/**
 * Where the site sits under its host: '' at the root (npm run dev), '/kekec' on a
 * GitHub project page (https://<user>.github.io/kekec/). Every URL builder below
 * prepends it, so the pages never need to know which host they are on.
 */
let BASE = '';
export function setBase(base = '') {
  const b = String(base).replace(/\/+$/, '');
  BASE = b && !b.startsWith('/') ? `/${b}` : b;
}
export const basePath = () => BASE;

/** Translated path segments. Keys are stable internal names; values are per-language. */
const SEGMENTS = {
  mountains: { sl: 'gore',    en: 'mountains' },
  routes:    { sl: 'poti',    en: 'routes' },
  login:     { sl: 'prijava', en: 'login' },
  register:  { sl: 'registracija', en: 'register' },
  profile:   { sl: 'moj-racun', en: 'my-account' },
  plan:      { sl: 'nacrtuj', en: 'plan' },
  beginners: { sl: 'za-zacetnike', en: 'beginners' }
};

export function segment(name, lang) {
  const s = SEGMENTS[name];
  if (!s) throw new Error(`unknown path segment: ${name}`);
  return s[lang];
}

/**
 * Every top-level page, in nav order. `key` doubles as the i18n key suffix.
 *
 * `browse` is the merged Gore + Poti index: mountains and their routes are one
 * hierarchy, not two parallel lists, so they get one page and one nav entry. It lives
 * on the `mountains` segment because a mountain is the parent of a route -- route
 * detail pages keep their own `routes` segment but have no index of their own.
 *
 * `plan` is the prototype's centre: pick a route and a day, and it rates the route for
 * your fitness, shows the weather, the start and return times and the water and food.
 * `beginners` is the short guide with the safety tip of the day and the 112 card. It is
 * not a tab: the home page's "Varnost / SOS" tile and the planner lead to it, and the
 * fourth tab is the account.
 */
export const PAGES = [
  { key: 'home',      segment: null },
  { key: 'browse',    segment: 'mountains' },
  { key: 'plan',      segment: 'plan' },
  { key: 'beginners', segment: 'beginners', nav: false }
];

/**
 * Account pages. Kept out of PAGES on purpose: they are reached from the header's
 * account links, not from the nav, and they only work where the /api/ server runs, so
 * the static build (GitHub Pages) leaves them out.
 */
export const ACCOUNT_PAGES = ['login', 'register', 'profile'];
export const urlAccount = (key, lang) => `${BASE}/${lang}/${segment(key, lang)}/`;

/** The pages that get a tab (the account tab is added by the layout). */
export const NAV_PAGES = PAGES.filter(p => p.nav !== false);

// --- URL builders. All return site-absolute paths with a trailing slash, because
// --- every page is emitted as <dir>/index.html (clean URLs on any static host).

export const urlHome      = (lang) => `${BASE}/${lang}/`;
export const urlPage      = (key, lang) => {
  const page = PAGES.find(p => p.key === key);
  if (!page) throw new Error(`unknown page: ${key}`);
  return page.segment === null ? urlHome(lang) : `${BASE}/${lang}/${segment(page.segment, lang)}/`;
};
/** A file the build copies to dist/assets/: "site.css" -> "/assets/site.css". */
export const urlAsset     = (file) => `${BASE}/assets/${file}`;
/**
 * A mountain is an anchor on the browse page, not a page of its own.
 *
 * The hub page carried three things: the commonSection warning, the route comparison
 * table and the hut list. The warning now renders on every route page (where it is
 * actually read, next to the grade it qualifies), and the browse page already lists
 * every mountain with all its routes and both grades -- which IS the comparison table
 * from §2.4. The hub was a third copy of the same rows and one more click between a
 * reader and the route they wanted.
 */
export const urlMountain  = (id, lang) => `${urlPage('browse', lang)}#${id}`;
export const urlRoute     = (id, lang) => `${BASE}/${lang}/${segment('routes', lang)}/${id}/`;
/**
 * The planner with a route already chosen and, optionally, the step to open
 * ("ready", "day" or "pack"). The query keys are the same in both languages.
 */
export const urlPlan      = (routeId, lang, step) => `${urlPage('plan', lang)}?${new URLSearchParams(
  Object.entries({ route: routeId, step }).filter(([, v]) => v))}`;

/**
 * Output file for a site-absolute URL: "/sl/gore/triglav/" -> "sl/gore/triglav/index.html".
 * The base is not part of dist/: the host maps "/kekec/" onto it.
 */
export const fileFor = (url) =>
  `${withoutBase(url).replace(/^\/|\/$/g, '')}/index.html`.replace(/^\//, '');

const withoutBase = (url) => (BASE && url.startsWith(`${BASE}/`) ? url.slice(BASE.length) : url);

/**
 * The same page in the other language. §3.3: "make the language switcher land on
 * *the same page*, never the homepage."
 */
export function alternate(url, fromLang, toLang) {
  const rest = withoutBase(url).slice(`/${fromLang}/`.length);
  if (rest === '') return urlHome(toLang);
  const [seg, ...tail] = rest.split('/');
  const name = Object.keys(SEGMENTS).find(k => SEGMENTS[k][fromLang] === seg);
  if (!name) throw new Error(`cannot map segment "${seg}" from ${fromLang} to ${toLang}`);
  return `${BASE}/${toLang}/${segment(name, toLang)}/${tail.join('/')}`;
}
