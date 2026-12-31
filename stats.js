// Every stat rule in one place. Nothing here touches the screen or the database.

export const MIN = { avg: 6, momentum: 6, last5: 5, stretch: 5, consistency: 10, climbing: 7, night: 6, wins: 6, marks: 6 };
export const HOT = 7.5;          // pins above or below your average over the last 5
export const BAD = 80;           // this score or lower shows in orange
const WIN_PLAYERS = 3;           // a game needs this many people to have a winner

export const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };

// ── Seasons ─────────────────────────────────────────────────────────────
// May 1 to Aug 31 is a season. Everything else is the off-season that follows it.
export function periodOf(date) {
  const y = +date.slice(0, 4), m = +date.slice(5, 7);
  if (m >= 5 && m <= 8) return `summer-${y}`;
  return `off-${m >= 9 ? y : y - 1}`;
}
export function periodName(id) {
  const [kind, y] = id.split("-");
  return kind === "summer" ? `Summer ${y}` : `Off-season ${y}-${String(+y + 1).slice(2)}`;
}
const periodKey = id => { const [k, y] = id.split("-"); return +y + (k === "summer" ? 0 : .5); };
export const isSummer = id => id.startsWith("summer");

// ── From saved nights to a flat list ────────────────────────────────────
// A night can also hold marks: {g1: {id: {x: strikes, s: spares}}}. Games without them are left out of those stats.
// tree = { players: {id: {name}}, nights: {"2026-08-16-a": {people: {id: order}, games: {g1: {id: score}}}} }
export function build(tree) {
  const nights = [];
  for (const [id, n] of Object.entries(tree.nights || {})) {
    if (!n) continue;
    const date = id.slice(0, 10), games = [];
    for (const [k, scores] of Object.entries(n.games || {})) {
      const list = Object.entries(scores || {}).filter(([, s]) => typeof s === "number").map(([p, s]) => { const m = n.marks?.[k]?.[p]; return { p, s, x: m ? m.x || 0 : null, sp: m ? m.s || 0 : null }; });
      if (list.length) games.push({ night: id, date, no: +k.slice(1), list: list.sort((a, b) => b.s - a.s) });
    }
    games.sort((a, b) => a.no - b.no);
    nights.push({ id, date, period: periodOf(date), people: n.people || {}, games });
  }
  nights.sort((a, b) => a.id < b.id ? -1 : 1);
  const rows = [];                                   // one per score, oldest first
  for (const n of nights) for (const g of n.games) {
    const top = g.list[0].s, size = g.list.length;
    for (const { p, s, x, sp } of g.list) rows.push({
      p, s, x, sp, date: n.date, night: n.id, no: g.no, period: n.period, size,
      place: 1 + g.list.filter(x => x.s > s).length,
      win: size >= WIN_PLAYERS && s === top
    });
  }
  const periods = [...new Set(rows.map(r => r.period))].sort((a, b) => periodKey(b) - periodKey(a));
  return { nights, rows, periods, names: Object.fromEntries(Object.entries(tree.players || {}).map(([k, v]) => [k, v?.name || k])) };
}

// ── One person's numbers over any list of their games (oldest first) ────
function windows(rows, n) {
  const out = [];
  for (let i = n - 1; i < rows.length; i++) out.push({ v: mean(rows.slice(i - n + 1, i + 1).map(r => r.s)), from: rows[i - n + 1].date, to: rows[i].date });
  return out;
}
const best = (list, sign = 1) => list.reduce((b, x) => !b || sign * (x.v - b.v) > 0 ? x : b, null);

// Games in a row above (or below) the average you had going into each one, from your 6th on.
function streak(rows, sign) {
  let sum = 0, run = 0, from = null, top = null;
  rows.forEach((r, i) => {
    if (i >= 5 && sign * (r.s - sum / i) > 0) {
      if (!run) from = r.date;
      run++;
      if (!top || run > top.v) top = { v: run, from, to: r.date };
    } else run = 0;
    sum += r.s;
  });
  return top;
}
function slopeUp(rows) {
  if (rows.length < MIN.climbing) return false;
  const y = windows(rows, 5).map(w => w.v), mx = (y.length - 1) / 2, my = mean(y);
  let a = 0, b = 0;
  y.forEach((v, i) => { a += (i - mx) * (v - my); b += (i - mx) ** 2; });
  return a / b > .25;
}
export function person(p, rows) {
  const n = rows.length, s = rows.map(r => r.s), avg = mean(s), high = Math.max(...s), low = Math.min(...s);
  const last5 = n >= MIN.last5 ? mean(s.slice(-5)) : null, w5 = windows(rows, 5);
  const byNight = new Map();
  rows.forEach(r => byNight.has(r.night) ? byNight.get(r.night).push(r) : byNight.set(r.night, [r]));
  const nights = [...byNight.values()].map(g => ({ v: mean(g.map(r => r.s)), date: g[0].date, id: g[0].night, games: g }));
  const swings = [];
  for (const { games: g } of nights) for (let i = 1; i < g.length; i++)
    if (g[i].no === g[i - 1].no + 1) swings.push({ v: g[i].s - g[i - 1].s, date: g[i].date, a: g[i - 1].s, b: g[i].s });
  const up = best(swings), down = best(swings, -1);
  const big = rows.filter(r => r.size >= WIN_PLAYERS), won = big.filter(r => r.win), lost = big.filter(r => !r.win);
  const placed = rows.filter(r => r.size >= 2);
  // Strikes (x) and spares (sp) use only the games where someone counted them.
  const counted = rows.filter(r => r.x != null), most = k => counted.reduce((b, r) => !b || r[k] > b.v ? { v: r[k], date: r.date } : b, null);
  return {
    p, rows, n, avg, high, low, last5, nights,
    highOn: rows.find(r => r.s === high).date, lowOn: rows.find(r => r.s === low).date,
    momentum: n >= MIN.momentum ? last5 - avg : null,
    sd: n >= 2 ? sd(s) : null,
    stretch: best(w5), slump: best(w5, -1),
    bestNight: best(nights), worstNight: best(nights, -1),
    up: up && up.v > 0 ? up : null, down: down && down.v < 0 ? down : null,
    hotRun: streak(rows, 1), coldRun: streak(rows, -1), climbing: slopeUp(rows),
    counted: counted.length, x: counted.length ? mean(counted.map(r => r.x)) : null, sp: counted.length ? mean(counted.map(r => r.sp)) : null, mostX: most("x"), mostSp: most("sp"),
    big: big.length, wins: won.length, losses: lost.length,
    winRate: big.length ? won.length / big.length : null,
    place: placed.length ? mean(placed.map(r => r.place)) : null, placed: placed.length,
    oppWin: won.length ? mean(won.map(r => r.size - 1)) : null,
    oppLoss: lost.length ? mean(lost.map(r => r.size - 1)) : null
  };
}
export function everyone(rows) {
  const by = new Map();
  rows.forEach(r => by.has(r.p) ? by.get(r.p).push(r) : by.set(r.p, [r]));
  return [...by].map(([p, r]) => person(p, r));
}
export const isHot = x => x.momentum != null && x.momentum >= HOT;
export const isCold = x => x.momentum != null && x.momentum <= -HOT;

// ── Score sheet colors ──
// Ranks one person's scores against each other: share of their games that were better, counting
// half of any ties. Equal scores always get the same color. Needs 6 games.
export const GRADES = [["best", "Best game"], ["g1", "Top 15%", .15], ["g2", "15 to 35%", .35], ["g3", "35 to 65%", .65], ["g4", "65 to 85%", .85], ["g5", "Bottom 15%", 1]];
export function grades(scores) {
  const out = {}, n = scores.length, top = Math.max(...scores);
  if (n >= MIN.avg) for (const v of new Set(scores)) {
    const at = (scores.filter(x => x > v).length + scores.filter(x => x === v).length / 2) / n;
    out[v] = v === top ? "best" : GRADES.slice(1).find(g => at <= g[2] + 1e-9)[0];
  }
  return out;
}

// ── A whole night ───────────────────────────────────────────────────────
export function nightSummary(night) {
  const people = new Map(), big = night.games.filter(g => g.list.length >= WIN_PLAYERS);
  for (const g of night.games) for (const { p, s } of g.list) {
    const x = people.get(p) || { p, scores: {}, wins: 0 };
    x.scores[g.no] = s;
    if (g.list.length >= WIN_PLAYERS && s === g.list[0].s) x.wins++;
    people.set(p, x);
  }
  const list = [...people.values()].map(x => ({ ...x, avg: mean(Object.values(x.scores)) }))
    .sort((a, b) => b.wins - a.wins || b.avg - a.avg);
  return { list, games: night.games.map(g => g.no), winnable: big.length, top: list.filter(x => x.wins && x.wins === list[0].wins) };
}

// ── Records across every season ─────────────────────────────────────────
const f1 = v => (Math.round(v * 10 + 1e-7) / 10).toFixed(1);
export function records(data) {
  const all = everyone(data.rows), q = (k, need = "n") => all.filter(x => x[need] >= k);
  const top = (list, val, sign, show, when) => list.filter(x => val(x) != null)
    .map(x => ({ who: [x.p], v: val(x), show: show(x), ...when(x) })).sort((a, b) => sign * (b.v - a.v) || (a.to < b.to ? -1 : 1));
  const on = d => ({ from: d, to: d }), span = w => ({ from: w.from, to: w.to });
  const games = n => ({ note: `${n} games` });
  const R = (id, name, rows, full) => ({ id, name, rows: full ? rows : rows.slice(0, 5) });
  // Single games: a person can hold more than one spot.
  const singles = sign => [...data.rows].sort((a, b) => sign * (b.s - a.s) || (a.date < b.date ? -1 : 1)).slice(0, 5).map(r => ({ who: [r.p], v: r.s, show: String(r.s), ...on(r.date) }));
  const group = (sign, ok) => data.nights.flatMap(n => n.games).filter(g => g.list.length >= 2 && ok(g.list.length))
    .map(g => ({ who: g.list.map(x => x.p), v: mean(g.list.map(x => x.s)), ...on(g.date) })).map(g => ({ ...g, show: f1(g.v) }))
    .sort((a, b) => sign * (b.v - a.v) || (a.to < b.to ? -1 : 1));
  const inOne = k => data.rows.filter(r => r[k] > 0).sort((a, b) => b[k] - a[k] || (a.date < b.date ? -1 : 1)).slice(0, 5).map(r => ({ who: [r.p], v: r[k], show: String(r[k]), ...on(r.date), note: `in a ${r.s}` }));
  const perGame = (k, sign) => top(q(MIN.marks, "counted"), x => x[k], sign, x => f1(x[k]), x => ({ note: `${x.counted} counted games` }));
  const pins = v => `${Math.abs(v)} pins`, inRow = x => `${x.v} in a row`;
  return {
    positive: [
      R("high", "High game", singles(1)),
      R("avg", "Best average", top(q(MIN.avg), x => x.avg, 1, x => f1(x.avg), x => games(x.n))),
      R("night", "Best night", top(q(MIN.night), x => x.bestNight.v, 1, x => f1(x.bestNight.v), x => on(x.bestNight.date))),
      R("stretch", "Best 5-game stretch", top(q(5), x => x.stretch.v, 1, x => f1(x.stretch.v), x => span(x.stretch))),
      R("steady", "Most consistent", top(q(MIN.consistency), x => x.sd, -1, x => `±${f1(x.sd)}`, x => games(x.n))),
      R("hotrun", "Longest hot streak", top(q(6), x => x.hotRun?.v, 1, x => inRow(x.hotRun), x => span(x.hotRun))),
      R("up", "Biggest upward swing", top(all, x => x.up?.v, 1, x => pins(x.up.v), x => ({ ...on(x.up.date), note: `${x.up.a} to ${x.up.b}` }))),
      R("strikes", "Most strikes in a game", inOne("x")), R("spares", "Most spares in a game", inOne("sp")),
      R("strikeavg", "Most strikes per game", perGame("x", 1)), R("spareavg", "Most spares per game", perGame("sp", 1)),
      R("games", "Most games", top(all, x => x.n, 1, x => String(x.n), x => ({ note: `${x.nights.length} nights` })))
    ],
    negative: [
      R("low", "Low game", singles(-1)),
      R("lowavg", "Lowest average", top(q(MIN.avg), x => x.avg, -1, x => f1(x.avg), x => games(x.n))),
      R("badnight", "Worst night", top(q(MIN.night), x => x.worstNight.v, -1, x => f1(x.worstNight.v), x => on(x.worstNight.date))),
      R("slump", "Worst 5-game stretch", top(q(5), x => x.slump.v, -1, x => f1(x.slump.v), x => span(x.slump))),
      R("wild", "Most inconsistent", top(q(MIN.consistency), x => x.sd, 1, x => `±${f1(x.sd)}`, x => games(x.n))),
      R("coldrun", "Longest cold streak 🦽", top(q(6), x => x.coldRun?.v, 1, x => inRow(x.coldRun), x => span(x.coldRun))),
      R("down", "Biggest downward swing", top(all, x => x.down?.v, -1, x => pins(x.down.v), x => ({ ...on(x.down.date), note: `${x.down.a} to ${x.down.b}` }))),
      R("fewstrikes", "Fewest strikes per game", perGame("x", -1)), R("fewspares", "Fewest spares per game", perGame("sp", -1))
    ],
    group: [
      R("g5", "Best game, 5 or more people", group(1, n => n >= 5)),
      R("g4", "Best game, 4 or fewer", group(1, n => n <= 4)),
      R("b5", "Worst game, 5 or more people", group(-1, n => n >= 5)),
      R("b4", "Worst game, 4 or fewer", group(-1, n => n <= 4))
    ],
    competitive: [
      R("wins", "Wins", top(q(MIN.wins, "big"), x => x.wins, 1, x => String(x.wins), x => ({ note: `${x.big} games with 3 or more` })), 1),
      R("rate", "Win rate", top(q(MIN.wins, "big"), x => x.winRate, 1, x => `${Math.round(x.winRate * 100)}%`, x => ({ note: `${x.wins} of ${x.big}` })), 1),
      R("place", "Best average placement", top(q(MIN.wins, "placed"), x => x.place, -1, x => x.place.toFixed(2), x => games(x.placed)), 1),
      R("badplace", "Worst average placement", top(q(MIN.wins, "placed"), x => x.place, 1, x => x.place.toFixed(2), x => games(x.placed)), 1),
      R("oppwin", "Opponents per win", top(q(MIN.wins, "big"), x => x.oppWin, 1, x => f1(x.oppWin), x => ({ note: x.wins === 1 ? "1 win" : `${x.wins} wins` })), 1),
      R("opploss", "Opponents per loss", top(q(MIN.wins, "big"), x => x.oppLoss, 1, x => f1(x.oppLoss), x => ({ note: `${x.losses} losses` })), 1)
    ]
  };
}

// ── Lately: the six things most worth mentioning ────────────────────────
const cap = v => Math.max(0, Math.min(1, v));
const nth = i => ["", "2nd ", "3rd ", "4th ", "5th "][i];
export function lately(data, period, name) {
  const rows = data.rows.filter(r => r.period === period);
  if (!rows.length) return [];
  const dates = [...new Set(rows.map(r => r.date))], first = dates[0], word = isSummer(period) ? "season" : "off-season";
  const out = [], seen = new Set();
  const add = (key, base, mag, date, text) => {
    if (date < first || date > dates.at(-1) || seen.has(key)) return;
    seen.add(key);
    mag = cap(mag);
    const ago = dates.length - 1 - dates.indexOf(date);
    out.push({ text, date, score: base * mag * Math.exp(-ago * .10 * (1 - mag * .5)) });
  };
  const inPeriod = r => r.to && periodOf(r.to) === period, R = records(data), rec = id => Object.values(R).flat().find(x => x.id === id).rows;
  const career = new Map(everyone(data.rows).map(x => [x.p, x]));
  for (const x of everyone(rows)) {
    const N = name(x.p), c = career.get(x.p);
    const isBest = x.high === c.high && c.highOn === x.highOn && c.rows.findIndex(r => r.s === c.high) > 0;
    if (isBest) {
      const i = rec("high").findIndex(r => r.v === x.high && r.who[0] === x.p);
      add(`high-${x.p}`, 100, (x.high - 80) / 150, x.highOn, `${N} set a personal best of ${x.high}${i >= 0 ? `, the ${nth(i)}highest game ever` : ""}`);
    } else if (x.n >= 2 && x.rows[0].s !== x.high) add(`high-${x.p}`, 75, (x.high - 80) / 150, x.highOn, `${N} hit ${word === "season" ? "a season" : "an off-season"} high of ${x.high}`);
    const end = x.rows.at(-1).date;
    if (isHot(x)) add(`form-${x.p}`, 60, x.momentum / 20, end, `${N} is averaging ${f1(x.last5)} over the last 5, ${f1(x.momentum)} above normal`);
    if (isCold(x)) add(`form-${x.p}`, 48, -x.momentum / 20, end, `${N} is averaging ${f1(x.last5)} over the last 5, ${f1(-x.momentum)} below normal`);
    if (x.up?.v >= 30) add(`up-${x.p}`, 45, x.up.v / 80, x.up.date, `${N} followed ${x.up.a} with ${x.up.b}`);
    if (x.down && -x.down.v >= 30) add(`down-${x.p}`, 35, -x.down.v / 80, x.down.date, `${N} dropped from ${x.down.a} to ${x.down.b} a game later`);
  }
  // Good records make the news in the all-time top 5, bad ones only at number 1.
  const good = (id, mag, text) => rec(id).forEach((r, i) => inPeriod(r) && add(`${id}-${r.who[0]}`, 75, mag(r.v), r.to, text(r, nth(i))));
  const bad = (id, mag, text) => { const r = rec(id)[0]; if (r && inPeriod(r)) add(`${id}-${r.who[0]}`, 75, mag(r.v), r.to, text(r)); };
  const hi = v => (v - 80) / 150, lo = v => (115 - v) / 100;
  good("night", hi, (r, n) => `${name(r.who[0])} averaged ${r.show}, the ${n}best night ever`);
  good("stretch", hi, (r, n) => `${name(r.who[0])} averaged ${r.show} over 5 games, the ${n}best stretch ever`);
  good("hotrun", v => v / 15, (r, n) => `${name(r.who[0])} beat their average ${r.v} games in a row, ${n ? `the ${n}longest streak ever` : "the longest streak ever"}`);
  // Strike and spare records wait until enough games are counted to mean something.
  if (data.rows.filter(r => r.x != null).length >= 20) for (const [id, w] of [["strikes", "strike"], ["spares", "spare"]])
    good(id, v => v / 12, (r, n) => `${name(r.who[0])} had ${r.v} ${w}${r.v === 1 ? "" : "s"} in one game, the ${n}most ever`);
  for (const id of ["g5", "g4"]) rec(id).forEach((r, i) => i < 5 && inPeriod(r) && add(id, 75, hi(r.v), r.to, `${r.who.length} people averaged ${r.show} in one game, the ${nth(i)}best for ${id === "g5" ? "5 or more" : "4 or fewer"}`));
  bad("low", lo, r => `${name(r.who[0])} bowled a ${r.v}, the lowest game ever`);
  bad("badnight", lo, r => `${name(r.who[0])} averaged ${r.show}, the worst night ever`);
  bad("slump", lo, r => `${name(r.who[0])} averaged ${r.show} over 5 games, the worst stretch ever`);
  bad("coldrun", v => v / 15, r => `${name(r.who[0])} missed their average ${r.v} games in a row, the longest cold streak ever`);
  for (const id of ["b5", "b4"]) { const r = rec(id)[0]; if (r && inPeriod(r)) add(id, 75, lo(r.v), r.to, `${r.who.length} people averaged ${r.show} in one game, the worst for ${id === "b5" ? "5 or more" : "4 or fewer"}`); }
  return out.sort((a, b) => b.score - a.score).slice(0, 6);
}
