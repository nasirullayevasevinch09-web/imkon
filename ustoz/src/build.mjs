// words.txt, lessons.txt, tasks.txt -> ../content.js
import fs from 'fs';
const R = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8').trim().split('\n');
const words = []; let th = '';
for (const l of R('words.txt')) { if (l[0] === '#') { th = l.slice(2); continue; } const [en, uz, e, ex, exuz] = l.split('|'); words.push({ en, uz, e, ex, exuz, th }); }
const lessons = [];
for (const l of R('lessons.txt')) {
  if (l[0] === '@') { const [t, u] = l.slice(2).split('|'); lessons.push({ t, u, r: [], q: [] }); continue; }
  const L = lessons.at(-1), m = l.match(/^([cto])\|/); if (!m) { L.r.push(l); continue; }
  const [k, q, ...a] = l.split('|'); if (!a.length || (k === 'c' && a.length !== 3)) throw Error(l); L.q.push({ k, q, a });
}
const tasks = R('tasks.txt').map(l => { const [w, d, t, b] = l.split('|'); return { w: +w, d: +d, t, b }; });
fs.writeFileSync(new URL('../content.js', import.meta.url), 'export default ' + JSON.stringify({ words, lessons, tasks }) + ';\n');
console.log(words.length, lessons.map(l => l.q.length).join(), tasks.length);
