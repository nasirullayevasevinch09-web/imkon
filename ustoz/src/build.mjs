// words*.txt, lessons.txt, tasks.txt -> ../content.js
import fs from 'fs';
const R = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8').trim().split('\n');
const words = []; let th = '';
for (const [f, fo] of [['words.txt'], ['words2.txt'], ['words_hotel.txt', 'hotel']]) for (const l of R(f)) { if (l[0] === '#') { th = l.slice(2); continue; } const [en, uz, e, ex, exuz] = l.split('|'); if (!exuz || words.some(w => w.en.toLowerCase() === en.toLowerCase())) throw Error('takror yoki chala: ' + l); words.push({ en, uz, e, ex, exuz, th, ...(fo ? { f: fo } : {}) }); }
const lessons = []; let st = 'A1';
for (const l of R('lessons.txt')) {
  if (l.startsWith('@@')) { st = l.slice(3); continue; }
  if (l[0] === '@') { const [t, u] = l.slice(2).split('|'); lessons.push({ s: st, t, u, r: [], q: [] }); continue; }
  const L = lessons.at(-1), m = l.match(/^([cto])\|/); if (!m) { L.r.push(l); continue; }
  const [k, q, ...a] = l.split('|'); if (!a.length || (k === 'c' && a.length !== 3)) throw Error(l); L.q.push({ k, q, a });
}
const tasks = [['tasks.txt'], ['tasks_hotel.txt', 'hotel']].flatMap(([f, fo]) => R(f).map(l => { const [w, d, t, b] = l.split('|'); return { w: +w, d: +d, t, b, ...(fo ? { f: fo } : {}) }; }));
// Podkastlar: n-epizod n-grammatika darsi bilan birga ochiladi. N hikoyachi, A va B suhbatdoshlar.
const pods = [];
for (const l of R('podcasts.txt')) {
  if (l[0] === '@') { pods.push({ t: l.slice(2), l: [], q: [] }); continue; }
  const P = pods.at(-1); if (l[0] !== '?') { P.l.push([l[0], l.slice(3)]); continue; }
  const [, q, ...a] = l.split('|'); if (new Set(a).size !== 3) throw Error(l); P.q.push({ k: 'c', q, a });
}
if (pods.some(p => p.q.length !== 5)) throw Error('savollar soni');
fs.writeFileSync(new URL('../content.js', import.meta.url), 'export default ' + JSON.stringify({ words, lessons, tasks, pods }) + ';\n');
console.log(words.length, lessons.length, tasks.length, pods.length);
