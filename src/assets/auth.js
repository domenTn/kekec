/* Account UI: shows who is signed in (header, every page) and drives the login and
   registration forms. Needs the /api/ server (npm run dev); on a purely static host the
   /api/me request fails quietly. Signed out, the header shows nothing: the Profil tab
   is the one way to log in or register. */
(function () {
  'use strict';

  function request(url, method, body) {
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().then(function (data) { return data; });
    });
  }

  // --- header -----------------------------------------------------------------
  var slot = document.querySelector('[data-account]');
  if (slot) {
    request('/api/me', 'GET').then(function (data) {
      if (!data.ok) return;
      var name = document.createElement('a');
      name.href = slot.getAttribute('data-profile-url');
      name.textContent = slot.getAttribute('data-signed-in').replace('{name}', data.user.username);
      var logout = document.createElement('button');
      logout.type = 'button';
      logout.className = 'link-button';
      logout.textContent = slot.getAttribute('data-logout');
      logout.addEventListener('click', function () {
        request('/api/logout', 'POST', {}).then(function () { location.reload(); });
      });
      slot.textContent = '';
      slot.appendChild(name);
      slot.appendChild(document.createTextNode(' '));
      slot.appendChild(logout);
    }).catch(function () { /* no API on this host: nothing to show */ });
  }

  // A logout button inside a page (the profile page has one, for phones, where the
  // header has no room for the account links).
  Array.prototype.forEach.call(document.querySelectorAll('[data-logout-button]'), function (b) {
    b.addEventListener('click', function () {
      request('/api/logout', 'POST', {}).then(function () { location.reload(); });
    });
  });

  // --- forms ------------------------------------------------------------------
  var form = document.querySelector('[data-account-form]');
  if (!form) return;

  var labels = JSON.parse(document.getElementById('account-labels').textContent);
  var errorBox = form.querySelector('.form-error');
  var button = form.querySelector('button[type="submit"]');

  // After login, go back to where the reader came from (?next=/sl/poti/...). Only a page
  // on this site is accepted, or the form would be an open redirect. The check parses the
  // URL the way the browser will ("/\t/evil.example" becomes "//evil.example") and
  // compares origins, rather than trusting a pattern on the raw text.
  function redirectTarget() {
    var next = new URLSearchParams(location.search).get('next');
    if (next && next.charAt(0) === '/') {
      var url = new URL(next, location.origin);
      if (url.origin === location.origin) return url.pathname + url.search + url.hash;
    }
    return form.getAttribute('data-redirect');
  }

  // Same rules as src/auth/validate.js; the server checks again, this only answers faster.
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var USERNAME_RE = /^[\p{L}\p{N}_.-]{3,30}$/u;

  function check(p) {
    var required = Array.prototype.filter.call(form.elements, function (el) {
      return el.required && el.value.trim() === '';
    });
    if (required.length) return { error: 'required', field: required[0].name };
    if (!EMAIL_RE.test(p.email.trim()) || p.email.trim().length > 254) return { error: 'invalid_email', field: 'email' };
    if (form.getAttribute('data-account-form') !== 'register') return null;
    if (!USERNAME_RE.test(p.username.trim())) return { error: 'invalid_username', field: 'username' };
    if (p.password.length < 10 || p.password.length > 128) return { error: 'weak_password', field: 'password' };
    if (p.password !== p.passwordConfirm) return { error: 'password_mismatch', field: 'passwordConfirm' };
    return null;
  }

  function showError(code, fieldName) {
    errorBox.textContent = labels[code] || labels.server_error;
    errorBox.hidden = false;
    Array.prototype.forEach.call(form.elements, function (el) { el.removeAttribute('aria-invalid'); });
    var input = fieldName && form.elements[fieldName];
    if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    errorBox.hidden = true;

    var payload = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (el.name) payload[el.name] = el.value;
    });

    var bad = check(payload);
    if (bad) { showError(bad.error, bad.field); return; }

    button.disabled = true;
    request(form.getAttribute('action'), 'POST', payload).then(function (data) {
      if (data.ok) { location.href = redirectTarget(); return; }
      showError(data.error, data.field);
      button.disabled = false;
    }).catch(function () {
      showError('network');
      button.disabled = false;
    });
  });
}());
