// Search, sort and filter for the merged Gore + Poti page.
// DESIGN.md §4.1 item 2: "With geometry gone this is the primary way to explore the site."
//
// Everything below operates on the static rows already in the DOM. No re-render, no
// index fetch, and the unfiltered page is what a reader without JS gets.

(function () {
  var root = document.getElementById('browse');
  var count = document.getElementById('f-count');
  var empty = document.getElementById('no-results');
  var clear = document.getElementById('f-clear');
  var q = document.getElementById('browse-q');
  if (!root) return;

  var boxes = Array.prototype.slice.call(document.querySelectorAll('#filters input[type=checkbox]'));
  var blocks = Array.prototype.slice.call(root.querySelectorAll('.mountain-block'));

  // The map above the list (render/locator.js): one marker per mountain. It takes the
  // colour and shape of the hardest route still listed, so ticking "lahka" turns a
  // mountain with an easy way up green, and goes grey when nothing of it is listed.
  var map = document.getElementById('overview');
  var order = map ? map.getAttribute('data-order').split(' ') : [];
  var pins = map ? Array.prototype.slice.call(map.querySelectorAll('.om-pin')) : [];
  var pinFor = {};
  pins.forEach(function (pin) { pinFor[pin.getAttribute('data-mountain')] = pin; });

  function paint(pin, hardest) {
    pin.classList.toggle('is-off', !hardest);
    pin.querySelector('use').setAttribute('href', '#om-' + (hardest || pin.getAttribute('data-difficulty')));
  }

  /** Listed markers on top of the grey ones, each set in its first order (north first). */
  function restack() {
    if (!pins.length) return;
    var layer = pins[0].parentNode;
    pins.forEach(function (pin) { if (pin.classList.contains('is-off')) layer.appendChild(pin); });
    pins.forEach(function (pin) { if (!pin.classList.contains('is-off')) layer.appendChild(pin); });
  }

  // Tapping a marker opens the route rather than scrolling down to the list: straight
  // to its page when the mountain has one route still listed, else from a short list of
  // them under the map.
  var choice = document.getElementById('om-choice');
  var picked = null;
  var blockFor = {};
  blocks.forEach(function (block) { blockFor[block.dataset.mountain] = block; });

  /** The links of the routes still listed under a mountain. */
  function listedRoutes(block) {
    return Array.prototype.filter.call(block.querySelectorAll('.route-row'), function (row) {
      return !row.classList.contains('is-hidden');
    }).map(function (row) { return row.querySelector('a'); });
  }

  function closeChoice() {
    if (picked) picked.classList.toggle('is-picked', false);
    picked = null;
    if (choice) choice.hidden = true;
  }

  function openChoice(pin, links) {
    closeChoice();
    picked = pin;
    pin.classList.toggle('is-picked', true);
    choice.querySelector('[data-om-name]').textContent = pin.querySelector('title').textContent;
    var list = choice.querySelector('[data-om-routes]');
    list.replaceChildren.apply(list, links.map(function (link) {
      var row = document.createElement('li');
      row.className = 'route-row';
      row.appendChild(link.cloneNode(true));
      return row;
    }));
    // No scrolling: the list opens right under the map, and the map stays in view.
    choice.hidden = false;
  }

  if (map && choice) {
    map.addEventListener('click', function (event) {
      var pin = event.target.closest ? event.target.closest('.om-pin') : null;
      var block = pin && blockFor[pin.getAttribute('data-mountain')];
      var links = block ? listedRoutes(block) : [];
      if (!links.length) return;
      event.preventDefault();
      if (links.length === 1) location.href = links[0].href;
      else if (pin === picked) closeChoice();
      else openChoice(pin, links);
    });
    choice.querySelector('[data-om-close]').addEventListener('click', closeChoice);
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape') closeChoice(); });
  }

  function fold(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  /** Ticked values in one checkbox group. Empty means "no constraint from this group". */
  function checked(name) {
    return boxes.filter(function (b) { return b.name === name && b.checked; })
                .map(function (b) { return b.value; });
  }

  function apply() {
    var diffs = checked('difficulty');
    var regions = checked('region');
    var terms = fold(q && q.value ? q.value.trim() : '').split(/\s+/).filter(Boolean);
    var shown = 0;
    closeChoice();   // its list was of the routes listed before this change

    blocks.forEach(function (block) {
      // A mountain matches the text query as a whole -- its name, its region, and every
      // route and trailhead under it -- so typing a mountain name keeps all of its routes
      // rather than only those whose own name repeats it.
      var hay = block.dataset.search || '';
      var textOk = terms.every(function (t) { return hay.indexOf(t) !== -1; });
      var regionOk = !regions.length || regions.indexOf(block.dataset.region) !== -1;

      var visibleInBlock = 0;
      var hardest = null;
      if (textOk && regionOk) {
        Array.prototype.forEach.call(block.querySelectorAll('.route-row'), function (row) {
          var ok = !diffs.length || diffs.indexOf(row.dataset.difficulty) !== -1;
          row.classList.toggle('is-hidden', !ok);
          if (!ok) return;
          visibleInBlock++; shown++;
          if (!hardest || order.indexOf(row.dataset.difficulty) > order.indexOf(hardest)) hardest = row.dataset.difficulty;
        });
      }

      block.classList.toggle('is-hidden', visibleInBlock === 0);
      var pin = pinFor[block.dataset.mountain];
      if (pin) paint(pin, hardest);
    });
    restack();

    if (count) count.textContent = String(shown);
    if (empty) empty.hidden = shown !== 0;

    var active = diffs.length || regions.length || terms.length;
    if (clear) clear.hidden = !active;

    // Keep the filter state in the URL so a filtered view can be linked and reloaded.
    // The #mountain part stays: route pages link back to /sl/gore/#storzic, and dropping
    // it here, before the browser has scrolled, landed the reader at the top of the list.
    var params = new URLSearchParams();
    diffs.forEach(function (v) { params.append('difficulty', v); });
    regions.forEach(function (v) { params.append('region', v); });
    if (q && q.value.trim()) params.set('q', q.value.trim());
    var qs = params.toString();
    history.replaceState(null, '', (qs ? '?' + qs : location.pathname) + location.hash);
  }

  // Restore state from the URL, including repeated values for the multi-selects.
  var initial = new URLSearchParams(location.search);
  var wantDiff = initial.getAll('difficulty');
  var wantRegion = initial.getAll('region');
  boxes.forEach(function (b) {
    var want = b.name === 'difficulty' ? wantDiff : wantRegion;
    if (want.indexOf(b.value) !== -1) b.checked = true;
  });
  if (q && initial.get('q')) q.value = initial.get('q');

  boxes.forEach(function (b) { b.addEventListener('change', apply); });
  if (q) { q.addEventListener('input', apply); q.addEventListener('search', apply); }
  if (clear) clear.addEventListener('click', function () {
    boxes.forEach(function (b) { b.checked = false; });
    if (q) q.value = '';
    apply();
  });

  apply();
})();
