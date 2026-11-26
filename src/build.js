import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Report, bold, dim } from './lib/report.js';
import { createI18n } from './lib/i18n.js';
import { validate, validateContent, reportApproxCoords } from './lib/validate.js';
import { derive } from './lib/derive.js';
import { LANGS, DEFAULT_LANG, ACCOUNT_PAGES, setBase, urlPage, urlAccount, urlMountain, urlRoute, fileFor } from './lib/paths.js';
import { layout } from './render/layout.js';
import * as core from './render/pages-core.js';
import * as account from './render/pages-account.js';
import * as plan from './render/pages-plan.js';
import { BROWSER_LIB } from './render/pages-plan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const checkOnly = process.argv.includes('--check');

// GitHub Pages (.github/workflows/pages.yml): `--static` builds the site without the
// account pages, because there is no /api/ server behind it; `--base /kekec` puts every
// link under the project page's path.
const flag = (name) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
};
const accounts = !process.argv.includes('--static');
setBase(flag('--base') ?? '');

const readJson = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));

function write(relPath, contents) {
  const full = path.join(DIST, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, contents);
  return full;
}

// --- 1. load ---------------------------------------------------------------
const raw = {
  mountains: readJson('data', 'mountains.json'),
  routes: readJson('data', 'routes.json'),
  trailheads: readJson('data', 'trailheads.json'),
  huts: readJson('data', 'huts.json')
};
const dicts = { sl: readJson('i18n', 'sl.json'), en: readJson('i18n', 'en.json') };
const content = { tips: readJson('data', 'tips.json'), guide: readJson('data', 'guide.json') };

const report = new Report();

// --- 2. validate before anything is derived or rendered --------------------
// §7: the build FAILS on the listed conditions. Failing here means no half-correct
// dist/ is ever produced from bad data.
validate(raw, report);
validateContent(content, report);
reportApproxCoords(raw, report);

// --- 3. derive: commonSection propagation, §2.4 ----------------------------
const site = { ...derive(raw), ...content };

// The propagation is a safety guarantee, so say out loud when it fired.
for (const r of site.routes) {
  if (r.raisedByCommonSection) {
    report.note(dim(`  propagated: ${r.id} "${r.authoredDifficulty}" -> "${r.difficulty}" (commonSection)`));
  }
}

if (report.failed) {
  report.print();
  console.error('\n' + bold('Build failed. No output written.'));
  process.exit(1);
}

if (checkOnly) {
  report.print({ enCoverage: createI18n('en', dicts, report).coverage() });
  console.log('\n' + bold('Data OK.') + ` ${site.mountains.length} mountains, ${site.routes.length} routes.`);
  process.exit(0);
}

// --- 4. render both language trees from one data source --------------------
fs.rmSync(DIST, { recursive: true, force: true });

let pageCount = 0;
const emit = ({ i18n, url, title, body, activePage, scripts }) => {
  write(fileFor(url), layout({ i18n, url, title, body, activePage, scripts, accounts }));
  pageCount++;
  i18n.resetFallback();   // the "not yet translated" notice is per page
};

for (const lang of LANGS) {
  const i18n = createI18n(lang, dicts, report);
  const ctx = { i18n, site, dict: dicts.sl, accounts };

  // The search box lives on the home page; the filters live on browse.
  emit({ i18n, url: urlPage('home', lang), title: null, body: core.homePage(ctx),
         activePage: 'home', scripts: ['search.js', { module: 'tip.js' }] });
  emit({ i18n, url: urlPage('browse', lang), title: i18n.t('browse.heading'), body: core.browsePage(ctx),
         activePage: 'browse', scripts: ['filters.js'] });
  emit({ i18n, url: urlPage('plan', lang), title: i18n.t('plan.heading'), body: plan.planPage(ctx),
         activePage: 'plan', scripts: [{ module: 'plan.js' }] });
  emit({ i18n, url: urlPage('beginners', lang), title: i18n.t('beginners.heading'), body: plan.beginnersPage(ctx),
         activePage: 'beginners', scripts: [{ module: 'tip.js' }] });

  for (const key of accounts ? ACCOUNT_PAGES : []) {
    emit({ i18n, url: urlAccount(key, lang), title: i18n.t(`account.${key}`),
           body: account[`${key}Page`](ctx), activePage: 'profile',
           scripts: key === 'profile' ? ['my.js'] : [] });
  }

  // The "my hike" box on a route page stays hidden unless my.js shows it.
  for (const route of site.routes) {
    emit({ i18n, url: urlRoute(route.id, lang), title: `${route.mountain.name} · ${route.name}`,
           body: core.routePage({ ...ctx, route }), activePage: 'browse',
           scripts: accounts ? ['my.js'] : [] });
  }
}

// --- 5. assets and machine-readable data ----------------------------------
for (const f of fs.readdirSync(path.join(ROOT, 'src', 'assets'))) {
  write(path.join('assets', f), fs.readFileSync(path.join(ROOT, 'src', 'assets', f)));
}
for (const f of BROWSER_LIB) {
  write(path.join('assets', 'lib', f), fs.readFileSync(path.join(ROOT, 'src', 'lib', f)));
}

// One JSON payload per language, for the search box on the home page (§4.1).
for (const lang of LANGS) {
  const i18n = createI18n(lang, dicts, report);
  write(`assets/data.${lang}.json`, JSON.stringify({
    mountains: site.mountains.map(m => ({
      id: m.id, name: m.name, elevation: m.elevation, region: m.region, url: urlMountain(m.id, lang)
    })),
    trailheads: site.trailheads.map(t => ({ id: t.id, name: t.name })),
    routes: site.routes.map(r => ({
      id: r.id, name: r.name, mountainId: r.mountainId, mountainName: r.mountain.name,
      difficulty: r.difficulty, approachDifficulty: r.approachDifficulty,
      region: r.mountain.region, gainM: r.gainM, timeUpMin: r.timeUpMin,
      trailheadId: r.trailheadId, url: urlRoute(r.id, lang)
    })),
    labels: Object.fromEntries(Object.keys(dicts.sl)
      .filter(k => k.startsWith('difficulty.') || k.startsWith('region.') ||
                   k.startsWith('filter.') || k.startsWith('search.'))
      .map(k => [k, i18n.t(k)]))
  }));
}

// "/" serves SI (§3.3).
write('index.html', `<!DOCTYPE html>
<html lang="${DEFAULT_LANG}"><head><meta charset="utf-8">
<title>Kekec</title>
<link rel="canonical" href="${urlPage('home', DEFAULT_LANG)}">
<meta http-equiv="refresh" content="0; url=${urlPage('home', DEFAULT_LANG)}">
${LANGS.map(l => `<link rel="alternate" hreflang="${l}" href="${urlPage('home', l)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${urlPage('home', DEFAULT_LANG)}">
</head><body><p><a href="${urlPage('home', DEFAULT_LANG)}">Kekec</a></p></body></html>
`);

// GitHub Pages answers every missing path with this file, at whatever depth, so its
// links are absolute. The dev server has its own 404.
write('404.html', `<!DOCTYPE html>
<html lang="${DEFAULT_LANG}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>404 — Kekec</title>
</head><body><h1>404</h1>
<p>Te strani ni. / This page does not exist.</p>
<p><a href="${urlPage('home', DEFAULT_LANG)}">Kekec</a> · <a href="${urlPage('home', 'en')}" lang="en">English</a></p>
</body></html>
`);

// --- 6. report -------------------------------------------------------------
report.print({ enCoverage: createI18n('en', dicts, report).coverage() });

if (report.failed) {
  console.error('\n' + bold('Build failed after rendering. dist/ may be incomplete.'));
  process.exit(1);
}

console.log('\n' + bold('Built') + ` ${pageCount} pages -> dist/`);
console.log(dim(`  ${site.mountains.length} mountains, ${site.routes.length} routes, ${LANGS.length} languages`));
