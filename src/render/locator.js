import { esc, join } from './html.js';
import { DIFFICULTY_KEYS } from '../lib/enums.js';
import { urlRoute } from '../lib/paths.js';
import { icon } from '../lib/icons.js';

// Two small maps of Slovenia, drawn at build time as inline SVG: no script, no tiles, no
// requests, so they are there offline too. Points only, never lines (DESIGN.md §4).
//
//  - locatorMap: on a route page, where in Slovenia this one summit is.
//  - overviewMap: at the top of Gore in poti, every mountain, so a reader looking for a
//    hike can see what is near them. filters.js greys out what the search leaves out.

/** Prešernov trg. [lat, lon], the same order as Mountain.coords. */
export const LJUBLJANA = [46.0514, 14.5061];

const WIDTH = 600;      // viewBox units; the height follows from the shape of the country
const PAD = 32;         // room for the halo of a summit on the border: Sotinski breg, Mangart

// The locator is shown about 190 px wide, a third of its viewBox, so its sizes are three
// times what they look like. The overview is shown 340 to 450 px wide.
const LOCATOR = { tolerance: 2, font: 36, cityR: 7, markerR: 30 };
const OVERVIEW = { tolerance: 1, font: 20, cityR: 5, markerR: 11 };
const PIN_R = 14, HALO_R = LOCATOR.markerR;

const r1 = (n) => Math.round(n * 10) / 10;

/**
 * Marker shapes, one per grade, the same glyphs as the badges (● ◆ ▲ ✕), since
 * difficulty is never told by colour alone (§4). Centred on 0,0, about 20 units across.
 */
const CROSS = [[-3, -10], [3, -10], [3, -3], [10, -3], [10, 3], [3, 3], [3, 10], [-3, 10], [-3, 3], [-10, 3], [-10, -3], [-3, -3]];
export const SHAPES = {
  'lahka': 'M-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0Z',
  'zahtevna': 'M0-10 10 0 0 10-10 0Z',
  'zelo-zahtevna': 'M0-11.5 10 6H-10Z',
  // A plus turned through 45 degrees.
  'brezpotje': 'M' + CROSS.map(([a, b]) => `${r1((a - b) / Math.SQRT2)} ${r1((a + b) / Math.SQRT2)}`).join('L') + 'Z'
};

/**
 * Equirectangular, longitude scaled by the cosine of the middle latitude. Over a country
 * a degree and a half tall that cannot be told from a conformal projection at this size,
 * and it needs no library (§7: no geo toolchain).
 */
function projection(outline) {
  const lons = outline.map(p => p[0]), lats = outline.map(p => p[1]);
  const west = Math.min(...lons), east = Math.max(...lons);
  const south = Math.min(...lats), north = Math.max(...lats);
  const kx = Math.cos(((north + south) / 2) * Math.PI / 180);
  const scale = (WIDTH - 2 * PAD) / ((east - west) * kx);
  return {
    width: WIDTH,
    height: Math.round((north - south) * scale + 2 * PAD),
    /** [lat, lon] to [x, y] in viewBox units */
    xy: ([lat, lon]) => [PAD + (lon - west) * kx * scale, PAD + (north - lat) * scale]
  };
}

/** Douglas-Peucker: drop the points that move the line by less than `tol`. */
function simplify(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let far = -1, max = tol;
    for (let i = a + 1; i < b; i++) {
      // A closed ring starts and ends on the same point: there the distance is to it.
      const d = len ? Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len
                    : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
      if (d > max) { max = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Whole units and relative moves, since the outline is most of the bytes on the map.
 * A minus sign separates numbers on its own, so only the others need a space.
 */
function pathData(points) {
  const [[x0, y0], ...rest] = points.map(p => p.map(Math.round));
  const moves = [];
  let px = x0, py = y0;
  for (const [x, y] of rest) {
    if (x === px && y === py) continue;
    moves.push(x - px, y - py);
    px = x; py = y;
  }
  return `M${x0} ${y0}l${moves.reduce((s, n, i) => s + (i && n >= 0 ? ' ' : '') + n, '')}Z`;
}

const countries = new WeakMap();

/** The outline is the same on every page, so it is projected and simplified once per size. */
function country(outline, tolerance) {
  if (!countries.has(outline)) countries.set(outline, new Map());
  const done = countries.get(outline);
  if (!done.has(tolerance)) {
    const p = projection(outline);
    done.set(tolerance, { ...p, d: pathData(simplify(outline.map(([lon, lat]) => p.xy([lat, lon])), tolerance)) });
  }
  return done.get(tolerance);
}

/** Straight-line distance and the compass point from Ljubljana: the locator's caption. */
export function fromLjubljana([lat, lon]) {
  const rad = (d) => d * Math.PI / 180;
  const [f1, f2, dl] = [rad(LJUBLJANA[0]), rad(lat), rad(lon - LJUBLJANA[1])];
  const h = Math.sin((f2 - f1) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h));
  const bearing = Math.atan2(Math.sin(dl) * Math.cos(f2),
    Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl)) * 180 / Math.PI;
  return { km: Math.round(km), dir: ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'][Math.round((bearing + 360) / 45) % 8] };
}

/**
 * Ljubljana's dot and name, for orientation. The name goes right of the dot, else left
 * (Kum, level with it to the east), else under it (Šmarna gora, 9 km north), else over
 * it: wherever no marker covers it.
 */
function ljubljana(xy, markers, { font, cityR, markerR }) {
  const [cx, cy] = xy(LJUBLJANA).map(r1);
  const w = font * 0.56 * 'Ljubljana'.length, h = font, gap = cityR + 4;
  const clear = ({ left, top }) => markers.every(([x, y]) =>
    x + markerR < left || x - markerR > left + w || y + markerR < top || y - markerR > top + h);
  const spots = [
    { left: cx + gap, top: cy - h / 2, x: cx + gap, y: cy + font * 0.35, anchor: 'start' },
    { left: cx - gap - w, top: cy - h / 2, x: cx - gap, y: cy + font * 0.35, anchor: 'end' },
    { left: cx - w / 2, top: cy + gap, x: cx, y: cy + gap + font * 0.8, anchor: 'middle' },
    { left: cx - w / 2, top: cy - gap - h, x: cx, y: cy - gap - font * 0.2, anchor: 'middle' }
  ];
  const at = spots.find(clear) ?? spots[2];
  return `<circle class="loc-city" cx="${cx}" cy="${cy}" r="${cityR}"/>
    <text class="loc-label" x="${r1(at.x)}" y="${r1(at.y)}" text-anchor="${at.anchor}" font-size="${font}">Ljubljana</text>`;
}

/** The map for one point: a summit, given as [lat, lon]. */
export function locatorMap({ i18n, outline, coords, name }) {
  if (!outline?.length || !coords) return '';
  const { width, height, xy, d } = country(outline, LOCATOR.tolerance);
  const [x, y] = xy(coords).map(r1);
  const { km, dir } = fromLjubljana(coords);

  return `<figure class="locator">
  <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(i18n.t('map.label', { name }))}">
    <path class="loc-land" d="${d}"/>
    <circle class="loc-halo" cx="${x}" cy="${y}" r="${HALO_R}"/>
    ${ljubljana(xy, [[x, y]], LOCATOR)}
    <circle class="loc-pin" cx="${x}" cy="${y}" r="${PIN_R}"/>
  </svg>
  <figcaption>${esc(i18n.t('map.fromLjubljana', { km, dir: i18n.t(`map.dir.${dir}`) }))}
    <small>${esc(i18n.t('map.crowFlies'))} &middot; <a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a></small></figcaption>
</figure>`;
}

/**
 * Every mountain as one marker, in the colour and shape of its hardest route.
 *
 * A marker opens the route: a mountain with one route links straight to its page, and
 * filters.js does the same for a mountain the filters have left one route of. For more,
 * it lists them in the box under the map. Without the script that box never opens, and
 * such a marker falls back to the mountain's block in the list.
 *
 * The map is a picture of the list under it, which stays the way in for keyboards and
 * screen readers, so it is hidden from them and its links are out of the tab order.
 */
export function overviewMap({ i18n, outline, mountains }) {
  if (!outline?.length) return '';
  const { width, height, xy, d } = country(outline, OVERVIEW.tolerance);
  // North first: where two summits overlap, the one further south is drawn on top.
  const pins = mountains.filter(m => m.coords && m.hardestDifficulty)
    .map(m => ({ m, at: xy(m.coords).map(r1) }))
    .sort((a, b) => a.at[1] - b.at[1]);
  // Its markers are smaller than the locator's halo, so it needs less of the margin.
  const inset = PAD - OVERVIEW.markerR - 4;
  const href = (m) => m.routes?.length === 1 ? urlRoute(m.routes[0].id, i18n.lang) : `#${m.id}`;

  return `<div class="overview" id="overview" data-order="${DIFFICULTY_KEYS.join(' ')}">
  <figure aria-hidden="true">
    <svg viewBox="${inset} ${inset} ${width - 2 * inset} ${height - 2 * inset}">
      <defs>${DIFFICULTY_KEYS.map(k => `<path id="om-${k}" d="${SHAPES[k]}"/>`).join('')}</defs>
      <path class="loc-land" d="${d}"/>
      ${ljubljana(xy, pins.map(p => p.at), OVERVIEW)}
      <g class="om-pins">
${join(pins.map(({ m, at: [x, y] }) => `        <a class="om-pin" href="${esc(href(m))}" data-mountain="${esc(m.id)}" data-difficulty="${esc(m.hardestDifficulty)}" tabindex="-1"><title>${esc(m.name)}, ${m.elevation} m</title><use href="#om-${esc(m.hardestDifficulty)}" x="${x}" y="${y}"/></a>`))}
      </g>
    </svg>
  </figure>
  <div class="om-choice" id="om-choice" hidden>
    <p class="om-choice-head"><strong data-om-name></strong>
      <button type="button" class="om-close" data-om-close aria-label="${esc(i18n.t('map.close'))}">${icon('cross')}</button></p>
    <ul class="route-rows" data-om-routes></ul>
  </div>
</div>`;
}
