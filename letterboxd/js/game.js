// Guessing game. Players share one screen and take turns.
import { STARS, rated, filmTable } from './stats.js';
import { esc, star, filmLink } from './app.js';

const MODES = { stars: 'Guess the rating', who: 'Who gave this rating?', higher: 'Which film did they rate higher?', clue: 'Name the film from its cast' };
const cfg = { modes: ['stars', 'who', 'higher', 'clue'], rounds: 10, time: 0, names: '', auto: false };
try { Object.assign(cfg, JSON.parse(localStorage.getItem('lblab-game')) || {}); } catch { /* first visit */ }
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let tick = null, onKey = null;
export function stopGame() { clearInterval(tick); tick = null; if (onKey) document.removeEventListener('keydown', onKey); onKey = null; }

// Each maker returns { text, sub, options: [{ label, points }], films } or null when the data does not permit the question.
const MAKE = {
  stars({ P, table }, fresh) {
    const p = pick(P), r = pick(rated(p.rows).filter(fresh)); if (!r) return null;
    return { stars: true, text: `What did ${p.user.name} give ${r.title}${r.year ? ` (${r.year})` : ''}?`, sub: 'Exact: 3 points. Half a star away: 1 point.', options: STARS.map(s => ({ label: star(s), points: s === r.rating ? 3 : Math.abs(s - r.rating) === .5 ? 1 : 0 })), films: [table.get(r.key)] };
  },
  who({ P, table }, fresh) {
    if (P.length < 2) return null;
    const c = [...table.values()].filter(f => fresh(f) && f.n >= 2).flatMap(f => f.by.map((r, i) => ({ f, r, i })).filter(({ r }) => r?.rating != null && f.by.filter(x => x?.rating === r.rating).length === 1)); if (!c.length) return null;
    const { f, r } = pick(c);
    return { text: `Who gave ${f.film.title}${f.film.year ? ` (${f.film.year})` : ''} ${star(r.rating)}?`, sub: '2 points.', options: P.flatMap((p, i) => f.by[i]?.rating != null ? [{ label: p.user.name, points: f.by[i] === r ? 2 : 0 }] : []), films: [f] };
  },
  higher({ P, table }, fresh) {
    const p = pick(P), a = pick(rated(p.rows).filter(fresh)); if (!a) return null;
    const b = pick(rated(p.rows).filter(x => fresh(x) && x.rating !== a.rating)); if (!b) return null;
    return { text: `Which film did ${p.user.name} rate higher?`, sub: '1 point.', options: [a, b].map(x => ({ label: `${x.title}${x.year ? ` (${x.year})` : ''}`, points: x.rating === Math.max(a.rating, b.rating) ? 1 : 0 })), films: [a, b].map(x => table.get(x.key)) };
  },
  clue({ P, table }, fresh) {
    const has = f => f.film.meta && f.film.meta.cast.length >= 3, pool = [...table.values()].filter(has), f = pick(pool.filter(fresh)); if (!f) return null;
    const m = f.film.meta, clash = x => x.film.meta.cast.filter(c => m.cast.slice(0, 4).includes(c)).length >= 2;
    const near = shuffle(pool.filter(x => x !== f && x.film.title !== f.film.title && !clash(x))).sort((x, y) => Math.abs(x.film.year - f.film.year) - Math.abs(y.film.year - f.film.year)).slice(0, 10), wrong = shuffle(near).slice(0, 3); if (wrong.length < 3) return null;
    return { text: `Which film has ${m.cast.slice(0, 3).join(', ')}?`, sub: [m.genres.join(', '), m.directors.length && 'Directed by ' + m.directors.join(' and '), '2 points'].filter(Boolean).join('. ') + '.', options: shuffle([f, ...wrong]).map(x => ({ label: x.film.title, points: x === f ? 2 : 0 })), films: [f] };
  },
};

export function gameView(el, P) {
  stopGame();
  const table = new Map(filmTable(P).map(f => [f.key, f])), ctx = { P, table };
  const possible = Object.keys(MODES).filter(m => { for (let i = 0; i < 12; i++) if (MAKE[m](ctx, () => true)) return true; return false; });
  el.innerHTML = `<section class="panel game"><h2>Guessing game</h2><p class="sub">The questions use the selected people and the filters above.</p>
    <fieldset class="modes"><legend class="sub">Questions</legend>${Object.entries(MODES).map(([k, l]) => `<label><input type="checkbox" value="${k}" ${possible.includes(k) ? cfg.modes.includes(k) ? 'checked' : '' : 'disabled'}> ${l}${possible.includes(k) ? '' : ' <span class="sub">(not enough data)</span>'}</label>`).join('')}</fieldset>
    <div class="fgrid"><label>Rounds <input type="number" id="gr" min="1" max="200" value="${cfg.rounds}"></label>
    <label>Time for each round <select id="gt">${[[0, 'No limit'], [10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, '60 seconds']].map(([v, l]) => `<option value="${v}"${v === cfg.time ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Players, with commas between <input type="text" id="gn" value="${esc(cfg.names)}" placeholder="Player 1"></label></div>
    <label><input type="checkbox" id="ga" ${cfg.auto ? 'checked' : ''}> Go to the next round when the time ends</label>
    <div class="row" style="margin-top:16px"><button type="button" class="primary" id="go">Start game</button><button type="button" id="ph">Power hour: 60 rounds in 60 minutes</button></div><p class="hint" id="gm" role="status"></p></section>`;
  const q = s => el.querySelector(s);
  const start = () => {
    cfg.modes = [...el.querySelectorAll('.modes input:checked')].map(i => i.value); cfg.rounds = Math.min(200, Math.max(1, Math.round(+q('#gr').value) || 10)); cfg.time = +q('#gt').value; cfg.names = q('#gn').value; cfg.auto = q('#ga').checked;
    if (!cfg.modes.length) { q('#gm').textContent = 'Select one question type or more.'; return; }
    try { localStorage.setItem('lblab-game', JSON.stringify(cfg)); } catch { /* storage is off */ }
    play(el, P, ctx);
  };
  q('#go').onclick = start; q('#ph').onclick = () => { q('#gr').value = 60; q('#gt').value = '60'; q('#ga').checked = true; start(); };
}

function play(el, P, ctx) {
  const names = cfg.names.split(',').map(s => s.trim()).filter(Boolean), players = (names.length ? names : ['Player 1']).slice(0, 12).map(name => ({ name, pts: 0, right: 0, turns: 0 })), used = new Set(); let round = 0;
  const question = () => {
    for (const fresh of [f => !used.has(f.key), () => true]) for (const m of shuffle(cfg.modes)) for (let i = 0; i < 6; i++) { const q = MAKE[m](ctx, fresh); if (q) { q.films.forEach(f => used.add(f.key)); return q; } }
    return null;
  };
  const board = () => `<div class="scroll"><table><tr><th>Player</th><th class="num">Points</th><th class="num">Correct</th></tr>${[...players].sort((a, b) => b.pts - a.pts).map(p => `<tr><td>${esc(p.name)}</td><td class="num">${p.pts}</td><td class="num">${p.right} / ${p.turns}</td></tr>`).join('')}</table></div>`;
  const end = () => {
    stopGame(); const top = Math.max(...players.map(p => p.pts)), win = players.filter(p => p.pts === top);
    el.innerHTML = `<section class="panel game"><h2>Final score</h2><p class="q">${players.length === 1 ? `${top} points` : win.length > 1 ? `${esc(win.map(w => w.name).join(' and '))} tie with ${top} points` : `${esc(win[0].name)} wins with ${top} points`}</p>${board()}<div class="row" style="margin-top:16px"><button type="button" class="primary" id="again">Play again</button><button type="button" id="setup">Change settings</button></div></section>`;
    el.querySelector('#again').onclick = () => play(el, P, ctx); el.querySelector('#setup').onclick = () => gameView(el, P); el.querySelector('#again').focus();
  };
  const next = () => {
    stopGame(); if (round >= cfg.rounds) return end();
    const Q = question(); if (!Q) { el.innerHTML = '<section class="panel game"><p>There is not enough data for a question. Select more people or reset the filters.</p></section>'; return; }
    const who = players[round % players.length]; round++; let done = false; const auto = cfg.auto && cfg.time > 0;
    el.innerHTML = `<section class="panel game"><div class="row" style="justify-content:space-between"><span class="sub">Round ${round} of ${cfg.rounds}</span><span class="big">${players.length > 1 ? esc(who.name) + '’s turn' : who.pts + ' points'}</span></div>${cfg.time ? '<div class="clock"><div></div></div>' : ''}
      <p class="q">${esc(Q.text)}</p><p class="sub">${esc(Q.sub)}</p><div class="opts${Q.stars ? ' stars' : ''}">${Q.options.map((o, i) => `<button type="button" data-i="${i}">${esc(o.label)}</button>`).join('')}</div><div id="res" aria-live="polite"></div>
      <div class="row" style="margin-top:16px"><button type="button" class="primary" id="nx" hidden>${round < cfg.rounds ? 'Next round' : 'See final score'}</button><button type="button" id="quit">End game</button></div><p class="hint">Keyboard: number keys select an answer. Enter goes to the next round.</p></section>`;
    const best = Math.max(...Q.options.map(o => o.points)), btns = [...el.querySelectorAll('[data-i]')];
    const answer = i => {
      if (done) return; done = true; const pts = i == null ? 0 : Q.options[i].points; who.pts += pts; who.turns++; if (pts === best) who.right++;
      btns.forEach((b, j) => { b.disabled = true; if (Q.options[j].points === best) { b.classList.add('right'); b.append(' ✓'); } else if (j === i) { b.classList.add('wrong'); b.append(' ✗'); } });
      el.querySelector('#res').innerHTML = `<p class="big">${i == null ? 'Time is up.' : pts === best ? 'Correct.' : pts ? 'Close.' : 'Not correct.'} ${pts} point${pts === 1 ? '' : 's'}</p>${Q.films.map(f => `<p>${filmLink(f.film)}: ${f.by.map((r, k) => r?.rating != null ? `${esc(P[k].user.name)} ${star(r.rating)}` : '').filter(Boolean).join(', ') || 'no ratings'}</p>`).join('')}${players.length > 1 ? board() : ''}`;
      if (!auto) { clearInterval(tick); }
      const n = el.querySelector('#nx'); n.hidden = auto; if (!auto) n.focus();
    };
    btns.forEach((b, i) => b.onclick = () => answer(i)); el.querySelector('#nx').onclick = next; el.querySelector('#quit').onclick = end;
    onKey = e => { if (e.target.matches('input,select') || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key === '0' ? 9 : +e.key - 1; if (!done && /^\d$/.test(e.key) && k < btns.length) answer(k); }; document.addEventListener('keydown', onKey);
    if (cfg.time) {
      // With automatic rounds, answers close early so that players can read the result and the round length stays exact.
      const t0 = performance.now(), close = auto ? cfg.time - Math.min(8, cfg.time * .3) : cfg.time, bar = el.querySelector('.clock div');
      tick = setInterval(() => { const t = (performance.now() - t0) / 1000; bar.style.width = Math.max(0, 1 - t / (done && auto ? cfg.time : close)) * 100 + '%'; if (!done && t >= close) answer(null); if (auto && t >= cfg.time) next(); }, 100);
    }
  };
  next();
}
