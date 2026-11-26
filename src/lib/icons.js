// Line icons, 24x24, drawn with currentColor so they take the text colour. Browser-safe:
// the build renders them into pages and src/assets/plan.js imports the same file from
// /assets/lib/. Decorative only -- every icon sits next to a word that says the same.

const P = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h5v-6h3v6h5V10"/>',
  mountain: '<path d="m2 20 7-12 4 6.5 2.5-3.5L22 20z"/><path d="m7.2 11 1.8 1.6 1.6-1.4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.4-3.9 4.4-6 8-6s6.6 2.1 8 6"/>',
  weather: '<path d="M8 2.5v1.5M2.5 8H4M4.1 4.1l1 1M11.9 4.1l-1 1"/><path d="M5.3 10.6a3 3 0 1 1 5.3-2.8"/><path d="M8.5 20h8.8a3.7 3.7 0 0 0 .3-7.4 5.2 5.2 0 0 0-10 1.5A3 3 0 0 0 8.5 20z"/>',
  backpack: '<path d="M6 9a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M9.5 5V4a2.5 2.5 0 0 1 5 0v1"/><path d="M9 13h6v4H9z"/>',
  heart: '<path d="M12 20s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 5.8-8 11-8 11z"/><path d="M5 11.5h3.5l1.5-2.5 2.5 5 1.5-2.5H19"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.1 7.5 9.5 4.4-1.4 7.5-4.9 7.5-9.5V6z"/><path d="M12 8v4.5M12 16h.01"/>',
  phone: '<path d="M5 3.5h3.5l1.8 4.6-2.3 1.5a11 11 0 0 0 6.4 6.4l1.5-2.3 4.6 1.8V19a2 2 0 0 1-2 2A17 17 0 0 1 3 5.5a2 2 0 0 1 2-2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  distance: '<circle cx="5.5" cy="18.5" r="2"/><circle cx="18.5" cy="5.5" r="2"/><path d="M7.5 18.5H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7.5"/>',
  gain: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  chevron: '<path d="m9 5.5 6.5 6.5L9 18.5"/>',
  back: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  cross: '<path d="M6 6l12 12M18 6 6 18"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  water: '<path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z"/>',
  food: '<path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10"/><path d="M17 21V3c-2.5 1.5-3.5 4-3.5 8h3.5"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.8-3.6 3.2-5.5 6-5.5s5.2 1.9 6 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.5c2.3.2 4 1.8 4.6 4.5"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  book: '<path d="M12 6.5C10 5 7.5 4.5 4 4.5v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-14c-3.5 0-6 .5-8 2z"/><path d="M12 6.5v14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>',
  sunrise: '<path d="M3 19h18M6.5 15.5a5.5 5.5 0 0 1 11 0"/><path d="M12 3v5M9.5 5.5 12 3l2.5 2.5M4.6 9.6l1.3 1.3M19.4 9.6l-1.3 1.3"/>',
  sunset: '<path d="M3 19h18M6.5 15.5a5.5 5.5 0 0 1 11 0"/><path d="M12 3v5M9.5 5.5 12 8l2.5-2.5M4.6 9.6l1.3 1.3M19.4 9.6l-1.3 1.3"/>',
  start: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>',
  summit: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
  turn: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  finish: '<path d="M4 21V4h14l-1.5 4.5L18 13H4"/><path d="M8 4v9M12 4v9M14 4v9" stroke-dasharray="2.2 2.2"/>',
  // weather kinds from src/lib/weather.js
  clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  partly: '<path d="M8 2.5v1.5M2.5 8H4M4.1 4.1l1 1M11.9 4.1l-1 1"/><path d="M5.3 10.6a3 3 0 1 1 5.3-2.8"/><path d="M8.5 20h8.8a3.7 3.7 0 0 0 .3-7.4 5.2 5.2 0 0 0-10 1.5A3 3 0 0 0 8.5 20z"/>',
  cloudy: '<path d="M7 19h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 19z"/>',
  fog: '<path d="M6.5 13a5.5 5.5 0 0 1 10.8-1.5"/><path d="M3 16h18M5 19.5h14M7 12.5h-3"/>',
  drizzle: '<path d="M7 15h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 15z"/><path d="M9 18v.5M13 18v.5M17 18v.5M11 21v.5M15 21v.5"/>',
  rain: '<path d="M7 14h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 14z"/><path d="m9 17-1 3M13 17l-1 3M17 17l-1 3"/>',
  snow: '<path d="M7 14h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 14z"/><path d="M8.5 18h.01M12.5 18h.01M16.5 18h.01M10.5 21h.01M14.5 21h.01" stroke-width="3"/>',
  storm: '<path d="M7 14h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.6A3.2 3.2 0 0 0 7 14z"/><path d="m12.5 14-2.5 4h4l-2.5 4"/>',
  unknown: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>'
};

export const ICONS = Object.keys(P);

/** Inline SVG for `name`; unknown names render nothing rather than a broken box. */
export function icon(name, cls = '') {
  const body = P[name];
  if (!body) return '';
  return `<svg class="icon${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" width="24" height="24" fill="none" ` +
    `stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ` +
    `aria-hidden="true" focusable="false">${body}</svg>`;
}
