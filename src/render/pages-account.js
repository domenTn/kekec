import { esc, jsonScript } from './html.js';
import { urlAccount, urlHome, urlRoute } from '../lib/paths.js';
import { icon } from '../lib/icons.js';

// Account pages (login, register, "my account") and the "my hike" box on route pages.
// The server answers with error codes (src/auth/validate.js, src/auth/api.js); the
// messages for them are i18n strings, handed to the scripts as an inline JSON block so
// they need no extra fetch. All of it needs the /api/ server; on a purely static host
// the scripts leave these parts hidden.

const ERROR_CODES = [
  'bad_origin', 'bad_request', 'date_in_future', 'email_taken', 'invalid_credentials',
  'invalid_date', 'invalid_duration', 'invalid_email', 'invalid_username', 'network',
  'not_found', 'not_logged_in', 'note_too_long', 'password_mismatch', 'required',
  'same_password', 'server_error', 'too_many_entries', 'too_many_requests', 'unknown_route',
  'username_taken', 'weak_password', 'wrong_password'
];

const errorLabels = (i18n) => Object.fromEntries(ERROR_CODES.map(c => [c, i18n.t(`account.error.${c}`)]));

/** "Log in" link that comes back to `returnTo` afterwards. */
const loginLink = (i18n, returnTo) =>
  `<a href="${esc(`${urlAccount('login', i18n.lang)}?next=${encodeURIComponent(returnTo)}`)}">${esc(i18n.t('my.loginLink'))}</a>`;

function field(i18n, { name, type, autocomplete, hint, extra = '' }) {
  const id = `f-${name}`;
  return `<div class="field">
    <label for="${id}">${esc(i18n.t(`account.${name}`))}</label>
    <input id="${id}" name="${name}" type="${type}" autocomplete="${autocomplete}" required${extra}${hint ? ` aria-describedby="${id}-hint"` : ''}>
    ${hint ? `<p class="muted" id="${id}-hint">${esc(i18n.t(hint))}</p>` : ''}
  </div>`;
}

function accountForm(i18n, { kind, action, fields, submit, otherKind }) {
  return `<h1>${esc(i18n.t(`account.${kind}`))}</h1>
<p class="lead">${esc(i18n.t(`account.${kind}Lead`))}</p>

<form class="account-form" method="post" action="${action}" data-account-form="${kind}" data-redirect="${esc(urlHome(i18n.lang))}" novalidate>
  <input type="hidden" name="lang" value="${i18n.lang}">
  ${fields.map(f => field(i18n, f)).join('\n  ')}
  <p class="form-error" role="alert" hidden></p>
  <button class="button button-block" type="submit">${esc(i18n.t(submit))}</button>
</form>
<noscript><p class="notice">${esc(i18n.t('account.needsJs'))}</p></noscript>

<p>${esc(i18n.t(`account.cta.${otherKind}`))} <a href="${esc(urlAccount(otherKind, i18n.lang))}">${esc(i18n.t(`account.${otherKind}`))}</a></p>
<script type="application/json" id="account-labels">${jsonScript(errorLabels(i18n))}</script>`;
}

export function loginPage({ i18n }) {
  return accountForm(i18n, {
    kind: 'login', action: '/api/login', submit: 'account.login', otherKind: 'register',
    fields: [
      { name: 'email', type: 'email', autocomplete: 'email', extra: ' maxlength="254"' },
      { name: 'password', type: 'password', autocomplete: 'current-password', extra: ' maxlength="128"' }
    ]
  });
}

export function registerPage({ i18n }) {
  return accountForm(i18n, {
    kind: 'register', action: '/api/register', submit: 'account.registerSubmit', otherKind: 'login',
    fields: [
      { name: 'username', type: 'text', autocomplete: 'username', hint: 'account.usernameHint', extra: ' minlength="3" maxlength="30"' },
      { name: 'email', type: 'email', autocomplete: 'email', extra: ' maxlength="254"' },
      { name: 'password', type: 'password', autocomplete: 'new-password', hint: 'account.passwordHint', extra: ' minlength="10" maxlength="128"' },
      { name: 'passwordConfirm', type: 'password', autocomplete: 'new-password', extra: ' maxlength="128"' }
    ]
  });
}

/** Labels for src/assets/my.js, with {placeholders} left in for the script to fill. */
function myLabels(i18n) {
  const keys = ['save', 'saved', 'remove', 'edit', 'delete', 'account', 'total'];
  return { ...errorLabels(i18n), ...Object.fromEntries(keys.map(k => [k, i18n.t(`my.${k}`)])) };
}

/** Date, duration and note: the same fields for logging a hike and for editing one. */
function hikeFields(i18n, prefix) {
  const t = (k) => esc(i18n.t(k));
  const id = (name) => `${prefix}${name}`;
  return `<div class="field-row">
        <div class="field">
          <label for="${id('hikedOn')}">${t('my.date')}</label>
          <input id="${id('hikedOn')}" name="hikedOn" type="date" min="1950-01-01" required>
        </div>
        <div class="field">
          <label for="${id('duration')}">${t('my.duration')}</label>
          <input id="${id('duration')}" name="duration" type="text" inputmode="numeric" placeholder="5:30" maxlength="5" aria-describedby="${id('duration')}-hint">
          <p class="muted" id="${id('duration')}-hint">${t('my.durationHint')}</p>
        </div>
      </div>
      <div class="field">
        <label for="${id('note')}">${t('my.note')}</label>
        <textarea id="${id('note')}" name="note" rows="3" maxlength="500" aria-describedby="${id('note')}-hint"></textarea>
        <p class="muted" id="${id('note')}-hint">${t('my.noteHint')}</p>
      </div>`;
}

/**
 * "My hike" box on a route page: save the route, log a hike. Rendered hidden; my.js
 * shows the signed-in or the signed-out half once /api/ has answered.
 */
export function myRouteSection({ i18n, route }) {
  const t = (k) => esc(i18n.t(k));
  return `<section class="my-route" data-my-route="${esc(route.id)}" hidden>
  <h2>${t('my.heading')}</h2>
  <p data-when="out" hidden>${loginLink(i18n, urlRoute(route.id, i18n.lang))}${t('my.loginHint')}</p>
  <div data-when="in" hidden>
    <p><button type="button" class="button button-quiet" data-fav aria-pressed="false">${t('my.save')}</button></p>
    <form class="account-form hike-form" data-hike-form novalidate>
      <h3>${t('my.logHeading')}</h3>
      <input type="hidden" name="routeId" value="${esc(route.id)}">
      ${hikeFields(i18n, 'f-')}
      <p class="form-error" role="alert" hidden></p>
      <p class="form-ok" role="status" hidden>${t('my.logged')} <a href="${esc(urlAccount('profile', i18n.lang))}">${t('my.seeAll')}</a></p>
      <button class="button" type="submit">${t('my.submit')}</button>
    </form>
  </div>
  <script type="application/json" id="my-data">${jsonScript({ labels: myLabels(i18n) })}</script>
</section>`;
}

/** "My account": profile line, saved routes, hike log, password change. Filled in by my.js. */
export function profilePage({ i18n, site }) {
  const t = (k) => esc(i18n.t(k));
  const routes = Object.fromEntries(site.routes.map(r => [r.id, {
    name: `${r.mountain.name} · ${r.name}`, url: urlRoute(r.id, i18n.lang), gainM: r.gainM
  }]));
  return `<h1>${t('account.profile')}</h1>
<div data-profile>
  <div class="card signin-card" data-when="out" hidden>
    ${icon('user')}
    <p>${t('my.signinLead')}</p>
    <p class="form-actions">
      <a class="button" href="${esc(`${urlAccount('login', i18n.lang)}?next=${encodeURIComponent(urlAccount('profile', i18n.lang))}`)}">${t('account.login')}</a>
      <a class="button button-quiet" href="${esc(urlAccount('register', i18n.lang))}">${t('account.register')}</a>
    </p>
  </div>
  <div data-when="in" hidden>
    <div class="profile-head">
      <p class="lead" data-profile-user></p>
      <button type="button" class="button button-quiet" data-logout-button>${t('account.logout')}</button>
    </div>

    <section>
      <h2>${t('my.favourites')}</h2>
      <ul class="plain-list fav-list" data-fav-list></ul>
      <p class="muted" data-fav-empty hidden>${t('my.favouritesEmpty')}</p>
    </section>

    <section>
      <h2>${t('my.hikes')}</h2>
      <p data-hike-total></p>
      <div class="table-scroll">
        <table class="hikes" data-hike-table>
          <thead><tr><th scope="col">${t('my.col.date')}</th><th scope="col">${t('my.col.route')}</th><th scope="col">${t('my.col.time')}</th><th scope="col">${t('my.col.note')}</th><th scope="col"><span class="visually-hidden">${t('my.delete')}</span></th></tr></thead>
          <tbody data-hike-list></tbody>
        </table>
      </div>
      <p class="muted" data-hike-empty hidden>${t('my.hikesEmpty')}</p>
      <p class="form-ok" role="status" data-hike-updated hidden>${t('my.updated')}</p>

      <form class="account-form hike-form" data-hike-edit novalidate hidden>
        <h3>${t('my.editHeading')}</h3>
        <p class="muted" data-edit-route></p>
        ${hikeFields(i18n, 'f-edit-')}
        <p class="form-error" role="alert" hidden></p>
        <p class="form-actions">
          <button class="button" type="submit">${t('my.saveChanges')}</button>
          <button class="button button-quiet" type="button" data-edit-cancel>${t('my.cancel')}</button>
        </p>
      </form>
    </section>

    <section>
      <h2>${t('account.passwordHeading')}</h2>
      <form class="account-form" data-password-form novalidate>
        ${field(i18n, { name: 'currentPassword', type: 'password', autocomplete: 'current-password', extra: ' maxlength="128"' })}
        ${field(i18n, { name: 'newPassword', type: 'password', autocomplete: 'new-password', hint: 'account.passwordHint', extra: ' minlength="10" maxlength="128"' })}
        ${field(i18n, { name: 'newPasswordConfirm', type: 'password', autocomplete: 'new-password', extra: ' maxlength="128"' })}
        <p class="form-error" role="alert" hidden></p>
        <p class="form-ok" role="status" hidden>${t('account.passwordChanged')}</p>
        <button class="button" type="submit">${t('account.passwordSubmit')}</button>
      </form>
    </section>
  </div>
  <p class="form-error" role="alert" hidden></p>
</div>
<noscript><p class="notice">${t('account.needsJs')}</p></noscript>
<script type="application/json" id="my-data">${jsonScript({ labels: myLabels(i18n), routes })}</script>`;
}
