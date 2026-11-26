/* Tip of the day: the page carries every tip; this picks the reader's day's one, so a
   page built yesterday still shows today's tip. Same rule as src/lib/calendar.js. */
import { tipIndex, todayInSlovenia } from './lib/calendar.js';

const box = document.querySelector('[data-tip]');
const data = document.getElementById('tips-data');
if (box && data) {
  const tips = JSON.parse(data.textContent);
  box.querySelector('[data-tip-text]').textContent = tips[tipIndex(todayInSlovenia(), tips.length)];
}
