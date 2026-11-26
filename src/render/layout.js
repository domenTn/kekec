import { esc, join } from './html.js';
import { LANGS, DEFAULT_LANG, NAV_PAGES, urlPage, urlAccount, urlAsset, alternate } from '../lib/paths.js';
import { icon } from '../lib/icons.js';

/** Tab bar: fixed to the bottom of the screen on a phone, in the header on a desktop. */
const TAB_ICONS = { home: 'home', browse: 'mountain', plan: 'compass', profile: 'user' };

/**
 * The page shell. `scripts` are classic deferred scripts ("x.js" in dist/assets/) or ES
 * modules ({ module: "x.js" }); modules are deferred by the browser anyway.
 *
 * `body` must already be rendered, because the "not yet translated" notice (§3.3)
 * depends on whether anything inside it fell back to Slovenian -- which is only
 * known after the body has been built.
 *
 * `accounts: false` is the static build (GitHub Pages): no /api/ server, so no profile
 * tab, no login links and no auth.js.
 */
export function layout({ i18n, url, title, body, activePage, bodyClass = '', head = '', scripts = [], accounts = true }) {
  const { lang, t } = i18n;
  const fullTitle = title ? `${title} — ${t('site.title')}` : `${t('site.title')} — ${t('site.tagline')}`;
  const other = LANGS.find(l => l !== lang);

  const alternates = join(LANGS.map(l =>
    `<link rel="alternate" hreflang="${l}" href="${esc(alternate(url, lang, l))}">`
  ));

  // The profile tab leads to "my account", which itself offers login and registration.
  const tabs = [...NAV_PAGES.map(p => ({ key: p.key, href: urlPage(p.key, lang) })),
                ...(accounts ? [{ key: 'profile', href: urlAccount('profile', lang) }] : [])];
  const nav = join(tabs.map(({ key, href }) =>
    `<li><a href="${esc(href)}"${key === activePage ? ' aria-current="page"' : ''}>${icon(TAB_ICONS[key])}<span>${esc(t(`tab.${key}`))}</span></a></li>`));

  // §3.3: missing EN renders SI with a visible notice.
  const fallbackNotice = i18n.hadFallback()
    ? `<p class="notice notice-translate">${esc(t('site.notTranslated'))}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#285943">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(t('site.tagline'))}">
${alternates}
<link rel="alternate" hreflang="x-default" href="${esc(alternate(url, lang, DEFAULT_LANG))}">
<link rel="stylesheet" href="${esc(urlAsset('site.css'))}">
${head}
</head>
<body class="${esc(bodyClass)}">
<a class="skip" href="#main">${esc(t('site.skipToContent'))}</a>
<header class="site-header">
  <div class="bar">
    <a class="brand" href="${esc(urlPage('home', lang))}">${icon('mountain')}<span>${esc(t('site.title'))}</span></a>
    <nav class="tabbar" aria-label="${esc(t('site.mainNav'))}"><ul>${nav}</ul></nav>
    <div class="bar-right">
      ${accounts ? `<span class="account" data-account data-signed-in="${esc(t('account.signedInAs'))}" data-logout="${esc(t('account.logout'))}" data-profile-url="${esc(urlAccount('profile', lang))}">
        <a href="${esc(urlAccount('login', lang))}">${esc(t('account.login'))}</a>
        <a href="${esc(urlAccount('register', lang))}">${esc(t('account.register'))}</a>
      </span>` : ''}
      <a class="lang-switch" href="${esc(alternate(url, lang, other))}" lang="${other}" hreflang="${other}">${esc(t('site.switchTo'))}</a>
    </div>
  </div>
</header>
<main id="main">
${fallbackNotice}
${body}
</main>
<footer class="site-footer">
  <p>${esc(t('footer.disclaimer'))}</p>
  <p>${esc(t('footer.dataNote'))}</p>
</footer>
${join([...(accounts ? ['auth.js'] : []), ...scripts].map(s => typeof s === 'string'
  ? `<script src="${esc(urlAsset(s))}" defer></script>`
  : `<script type="module" src="${esc(urlAsset(s.module))}"></script>`))}
</body>
</html>
`;
}
