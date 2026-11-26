/* Saved routes, the hike log and the password change.

   Route pages: the "My hike" box (save the route, log a hike).
   "My account": profile line, saved routes, hike log with totals (edit, delete),
   password change.

   Everything talks to /api/ (src/auth/api.js). Without that server -- a purely static
   host -- the requests fail and these parts simply stay hidden. The server checks every
   input again; the checks here only save a round trip and give a quicker message. */
(function () {
  'use strict';

  var dataEl = document.getElementById('my-data');
  if (!dataEl) return;
  var data = JSON.parse(dataEl.textContent);
  var L = data.labels;
  var lang = document.documentElement.lang;

  // --- helpers -------------------------------------------------------------------
  function api(method, url, body) {
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().then(function (json) { json.status = res.status; return json; });
    });
  }

  function fill(template, vars) {
    return template.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? vars[k] : m; });
  }

  /** Show the signed-in ("in") or signed-out ("out") half of a box. */
  function showHalf(root, state) {
    root.querySelectorAll('[data-when]').forEach(function (el) {
      el.hidden = el.getAttribute('data-when') !== state;
    });
    root.hidden = false;
  }

  // Local date, not UTC: just after midnight in Slovenia it is already "today".
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function formatDate(iso) {
    var p = iso.split('-');
    return lang === 'sl' ? Number(p[2]) + '. ' + Number(p[1]) + '. ' + p[0] : iso;
  }

  function formatDuration(min) {
    if (min == null) return '';
    var h = Math.floor(min / 60), m = min % 60;
    if (h === 0) return m + ' min';
    return m === 0 ? h + ' h' : h + ' h ' + String(m).padStart(2, '0');
  }

  /** A field marked wrong by the last attempt must not stay red after the next one. */
  function clearMarks(form) {
    Array.prototype.forEach.call(form.elements || [], function (el) { el.removeAttribute('aria-invalid'); });
  }

  // `host` is a form, or the profile box; its own .form-error is a direct child, so a
  // form nested inside the profile box never catches the profile's messages.
  function showError(host, code, fieldName) {
    var box = host.querySelector(':scope > .form-error');
    box.textContent = L[code] || L.server_error;
    box.hidden = false;
    clearMarks(host);
    var input = fieldName && host.elements && host.elements[fieldName];
    if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
  }

  function hideMessages(form) {
    form.querySelectorAll(':scope > .form-error, :scope .form-ok').forEach(function (el) { el.hidden = true; });
  }

  /** Same rules as parseHike() in src/auth/validate.js. */
  function checkHike(form) {
    var date = form.elements.hikedOn.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1950-01-01') return { error: 'invalid_date', field: 'hikedOn' };
    if (date > today()) return { error: 'date_in_future', field: 'hikedOn' };
    var dur = form.elements.duration.value.trim();
    if (dur !== '') {
      var m = /^(\d{1,2})(?::([0-5]\d))?$/.exec(dur);
      var min = m ? Number(m[1]) * 60 + Number(m[2] || 0) : 0;
      if (!m || min <= 0 || min > 48 * 60) return { error: 'invalid_duration', field: 'duration' };
    }
    if (form.elements.note.value.trim().length > 500) return { error: 'note_too_long', field: 'note' };
    return null;
  }

  // --- route page: "My hike" -------------------------------------------------------
  var box = document.querySelector('[data-my-route]');
  if (box) {
    var routeId = box.getAttribute('data-my-route');
    var favButton = box.querySelector('[data-fav]');
    var form = box.querySelector('[data-hike-form]');
    var ok = form.querySelector('.form-ok');

    var setSaved = function (saved) {
      favButton.setAttribute('aria-pressed', String(saved));
      favButton.textContent = saved ? L.saved : L.save;
    };

    api('GET', '/api/favourites').then(function (res) {
      if (res.status === 401) return showHalf(box, 'out');
      if (!res.ok) return;
      setSaved(res.favourites.some(function (f) { return f.routeId === routeId; }));
      form.elements.hikedOn.value = today();
      form.elements.hikedOn.max = today();
      showHalf(box, 'in');
    }).catch(function () { /* no API here: the box stays hidden */ });

    favButton.addEventListener('click', function () {
      var saved = favButton.getAttribute('aria-pressed') === 'true';
      favButton.disabled = true;
      var request = saved
        ? api('DELETE', '/api/favourites/' + encodeURIComponent(routeId))
        : api('POST', '/api/favourites', { routeId: routeId });
      request.then(function (res) {
        if (res.status === 401) return showHalf(box, 'out');
        if (res.ok) setSaved(!saved);
      }).catch(function () {}).then(function () { favButton.disabled = false; });
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      hideMessages(form);
      clearMarks(form);
      var bad = checkHike(form);
      if (bad) return showError(form, bad.error, bad.field);

      var button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      api('POST', '/api/hikes', {
        routeId: routeId,
        hikedOn: form.elements.hikedOn.value,
        duration: form.elements.duration.value,
        note: form.elements.note.value
      }).then(function (res) {
        if (res.ok) {
          form.elements.duration.value = '';
          form.elements.note.value = '';
          ok.hidden = false;
        } else {
          showError(form, res.error, res.field);
        }
      }).catch(function () { showError(form, 'network'); })
        .then(function () { button.disabled = false; });
    });
  }

  // --- "My account" ----------------------------------------------------------------
  var profile = document.querySelector('[data-profile]');
  if (profile) {
    var routes = data.routes;
    var errorHost = profile;   // .form-error lives directly in it

    var routeLink = function (id) {
      var r = routes[id];
      if (!r) return document.createTextNode(id);   // route no longer in the guide
      var a = document.createElement('a');
      a.href = r.url;
      a.textContent = r.name;
      return a;
    };

    var smallButton = function (label, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'link-button';
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    };

    var favList = profile.querySelector('[data-fav-list]');
    var favEmpty = profile.querySelector('[data-fav-empty]');
    var hikeList = profile.querySelector('[data-hike-list]');
    var hikeTable = profile.querySelector('[data-hike-table]');
    var hikeEmpty = profile.querySelector('[data-hike-empty]');
    var hikeTotal = profile.querySelector('[data-hike-total]');
    var hikeUpdated = profile.querySelector('[data-hike-updated]');
    var editForm = profile.querySelector('[data-hike-edit]');
    var passwordForm = profile.querySelector('[data-password-form]');
    var hikes = [];
    var editing = null;   // the hike open in the edit form

    // The server's order: newest hike first, and the later entry first on the same day.
    var sortHikes = function () {
      hikes.sort(function (a, b) {
        return a.hikedOn < b.hikedOn ? 1 : a.hikedOn > b.hikedOn ? -1 : b.id - a.id;
      });
    };

    var openEdit = function (h) {
      editing = h;
      hikeUpdated.hidden = true;
      hideMessages(editForm);
      clearMarks(editForm);
      editForm.querySelector('[data-edit-route]').textContent = routes[h.routeId] ? routes[h.routeId].name : h.routeId;
      editForm.elements.hikedOn.value = h.hikedOn;
      editForm.elements.hikedOn.max = today();
      editForm.elements.duration.value = h.durationMin == null ? ''
        : Math.floor(h.durationMin / 60) + ':' + String(h.durationMin % 60).padStart(2, '0');
      editForm.elements.note.value = h.note || '';
      editForm.hidden = false;
      editForm.scrollIntoView({ block: 'nearest' });
      editForm.elements.hikedOn.focus();
    };

    var closeEdit = function () {
      editing = null;
      editForm.hidden = true;
    };

    var renderFavourites = function (favourites) {
      favList.textContent = '';
      favourites.forEach(function (f) {
        var li = document.createElement('li');
        li.appendChild(routeLink(f.routeId));
        li.appendChild(document.createTextNode(' '));
        li.appendChild(smallButton(L.remove, function () {
          api('DELETE', '/api/favourites/' + encodeURIComponent(f.routeId)).then(function (res) {
            if (!res.ok) return showError(errorHost, res.error);
            li.remove();
            favEmpty.hidden = favList.children.length > 0;
          }).catch(function () { showError(errorHost, 'network'); });
        }));
        favList.appendChild(li);
      });
      favEmpty.hidden = favourites.length > 0;
    };

    var renderHikes = function () {
      hikeList.textContent = '';
      var gain = 0;
      hikes.forEach(function (h) {
        gain += routes[h.routeId] ? routes[h.routeId].gainM : 0;
        var tr = document.createElement('tr');
        var cells = [formatDate(h.hikedOn), routeLink(h.routeId), formatDuration(h.durationMin), h.note || ''];
        cells.forEach(function (c) {
          var td = document.createElement('td');
          if (typeof c === 'string') td.textContent = c; else td.appendChild(c);   // never innerHTML
          tr.appendChild(td);
        });
        var actions = document.createElement('td');
        actions.appendChild(smallButton(L.edit, function () { openEdit(h); }));
        actions.appendChild(smallButton(L.delete, function () {
          hikeUpdated.hidden = true;
          api('DELETE', '/api/hikes/' + h.id).then(function (res) {
            if (!res.ok) return showError(errorHost, res.error);
            if (editing && editing.id === h.id) closeEdit();
            hikes = hikes.filter(function (x) { return x.id !== h.id; });
            renderHikes();
          }).catch(function () { showError(errorHost, 'network'); });
        }));
        tr.appendChild(actions);
        hikeList.appendChild(tr);
      });
      hikeTable.hidden = hikes.length === 0;
      hikeEmpty.hidden = hikes.length > 0;
      hikeTotal.hidden = hikes.length === 0;
      hikeTotal.textContent = fill(L.total, { count: hikes.length, gain: gain.toLocaleString(lang) });
    };

    editForm.addEventListener('submit', function (event) {
      event.preventDefault();
      hideMessages(editForm);
      clearMarks(editForm);
      var bad = checkHike(editForm);
      if (bad) return showError(editForm, bad.error, bad.field);

      var id = editing.id;
      var button = editForm.querySelector('button[type="submit"]');
      button.disabled = true;
      api('PUT', '/api/hikes/' + id, {
        hikedOn: editForm.elements.hikedOn.value,
        duration: editForm.elements.duration.value,
        note: editForm.elements.note.value
      }).then(function (res) {
        if (!res.ok) return showError(editForm, res.error, res.field);
        hikes = hikes.map(function (x) { return x.id === id ? res.hike : x; });
        sortHikes();
        closeEdit();
        renderHikes();
        hikeUpdated.hidden = false;
      }).catch(function () { showError(editForm, 'network'); })
        .then(function () { button.disabled = false; });
    });
    editForm.querySelector('[data-edit-cancel]').addEventListener('click', closeEdit);

    /** Same rules as validatePassword() in src/auth/validate.js, plus "not the same as now". */
    var checkPassword = function (el) {
      if (el.currentPassword.value === '') return { error: 'required', field: 'currentPassword' };
      var pw = el.newPassword.value;
      if (pw.length < 10 || pw.length > 128) return { error: 'weak_password', field: 'newPassword' };
      if (pw !== el.newPasswordConfirm.value) return { error: 'password_mismatch', field: 'newPasswordConfirm' };
      if (pw === el.currentPassword.value) return { error: 'same_password', field: 'newPassword' };
      return null;
    };

    passwordForm.addEventListener('submit', function (event) {
      event.preventDefault();
      hideMessages(passwordForm);
      clearMarks(passwordForm);
      var el = passwordForm.elements;
      var bad = checkPassword(el);
      if (bad) return showError(passwordForm, bad.error, bad.field);

      var button = passwordForm.querySelector('button[type="submit"]');
      button.disabled = true;
      api('POST', '/api/password', {
        currentPassword: el.currentPassword.value,
        newPassword: el.newPassword.value,
        newPasswordConfirm: el.newPasswordConfirm.value
      }).then(function (res) {
        if (!res.ok) return showError(passwordForm, res.error, res.field);
        passwordForm.reset();
        passwordForm.querySelector('.form-ok').hidden = false;
      }).catch(function () { showError(passwordForm, 'network'); })
        .then(function () { button.disabled = false; });
    });

    api('GET', '/api/me').then(function (res) {
      if (res.status === 401) return showHalf(profile, 'out');
      if (!res.ok) return;
      profile.querySelector('[data-profile-user]').textContent = fill(L.account, {
        name: res.user.username, email: res.user.email, since: formatDate(res.user.since)
      });
      showHalf(profile, 'in');
      return Promise.all([api('GET', '/api/favourites'), api('GET', '/api/hikes')]).then(function (both) {
        if (both[0].ok) renderFavourites(both[0].favourites);
        if (both[1].ok) { hikes = both[1].hikes; renderHikes(); }
      });
    }).catch(function () { /* no API here */ });
  }
}());
