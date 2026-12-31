import * as S from "./stats.js";
import * as G from "./graphics.js";
import { save as exportData } from "./export.js";
import { FirebaseStore, PreviewStore } from "./store.js";
import { openNight, closeNight, syncNight, tonight, nextId } from "./entry.js";
import { setupPage } from "./setup.js";

const app = document.getElementById("app");
export const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const f1 = v => (Math.round(v * 10 + 1e-7) / 10).toFixed(1), signed = v => `${v > 0 ? "+" : "-"}${f1(Math.abs(v))}`;
const day = (d, o) => new Date(d + "T12:00:00").toLocaleDateString("en-US", o);
export const longDay = d => day(d, { weekday: "long", month: "long", day: "numeric" });
export const shortDay = (d, year) => day(d, { month: "short", day: "numeric", ...(year && { year: "numeric" }) });
const span = (a, b, y = true) => a === b ? shortDay(a, y) : `${shortDay(a, y && a.slice(0, 4) !== b.slice(0, 4))} to ${shortDay(b, y)}`;
export const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const names = l => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
const scoreCls = s => s <= S.BAD ? ' class="bad"' : "";

export const state = { period: null, sort: "avg", filter: "positive", allNights: false, flash: "" };
export let store, data;
export const nameOf = p => data.names[p] || p;
const N = p => esc(nameOf(p));

// ── Getting around ──────────────────────────────────────────────────────
let shown = null;
const route = () => location.hash.slice(1) || "home";
export function go(to, opts = {}) {
  if (route() !== to) { shown = to; opts.replace ? history.replaceState(null, "", "#" + to) : (location.hash = to); }
  render(true, opts);
}
addEventListener("hashchange", () => { if (route() !== shown) render(true); });
app.addEventListener("click", e => {
  const el = e.target.closest("[data-go],[data-sort],[data-filter],[data-more]");
  if (!el) return;
  if (el.dataset.go) { e.preventDefault(); return go(el.dataset.go, JSON.parse(el.dataset.opts || "{}")); }
  const x = document.querySelector(".pills")?.scrollLeft;
  if (el.dataset.sort) state.sort = el.dataset.sort;
  if (el.dataset.filter) state.filter = el.dataset.filter;
  if (el.dataset.more) state.allNights = true;
  render();
  const p = document.querySelector(".pills"); if (p && x) p.scrollLeft = x;
});
app.addEventListener("change", e => { if (e.target.id === "period") { state.period = e.target.value; state.allNights = false; render(); } });

// ── Shared pieces ───────────────────────────────────────────────────────
const TABS = [["home", "Home"], ["standings", "Standings"], ["players", "Players"], ["scores", "Scores"], ["all-time", "All Time"]];
const top = (inner, pick = true) => `<div class="top"><header class="bar"><a class="brand" href="#home" data-go="home">Bowling for the Gënts</a>${pick && data.periods.length ? `<select id="period" aria-label="Season">${data.periods.map(p => `<option value="${p}"${p === state.period ? " selected" : ""}>${S.periodName(p)}</option>`).join("")}</select>` : ""}</header>${inner}</div>${trouble()}`;
const trouble = () => store.status === "offline" ? `<p class="notice" role="status">Can’t reach the scores right now. These may be out of date.</p>` : store.status === "refused" ? `<p class="notice" role="status">The database is refusing changes, so nothing new is being saved.</p>` : "";
const tabs = on => `<nav class="tabs" aria-label="Main"><div>${TABS.map(([id, t]) => `<a href="#${id}" data-go="${id}"${on === id ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</div></nav>`;
const title = (t, sub = "") => `<div class="head"><h1>${t}</h1>${sub && `<p>${sub}</p>`}</div>`;
const part = (t, body, cls = "") => `<section class="part"><h2${cls && ` class="${cls}"`}>${t}</h2><div class="in">${body}</div></section>`;
const nothing = `<p class="wait">No games here yet.</p>`;
const here = () => data.rows.filter(r => r.period === state.period);

// ── Home ────────────────────────────────────────────────────────────────
function headline(n, s) {
  const g = s.winnable, w = s.top;
  if (!g) return s.list.length === 1 ? `${N(s.list[0].p)} bowled ${count(n.games.length, "game")}` : s.list.length === 2 ? `${N(s.list[0].p)} and ${N(s.list[1].p)} bowled ${count(n.games.length, "game")}` : `${s.list.length} people bowled`;
  const k = w[0].wins;
  if (w.length > 1) return `${esc(names(w.map(x => nameOf(x.p))))} each won ${k === 1 ? "a game" : `${k} games`}`;
  return `${N(w[0].p)} won ${k === g ? g === 1 ? "the game" : g === 2 ? "both games" : `all ${g} games` : `${k} of ${g} games`}`;
}
function nightTable(s, rows, cls, head) {
  const k = s.games.length, first = k <= 2 ? 44 : k === 3 ? 36 : k <= 5 ? 29 : 24;
  const size = [27, 27, 27, 25, 23, 22][k] || 21, win = [42, 42, 42, 34, 28, 25][k] || 22;
  const w = (95 - first) / k, cols = `<colgroup><col style="width:${first}%">${s.games.map((_, i) => `<col style="width:${i === k - 1 ? w + 5 : w}%">`).join("")}</colgroup>`;
  return `<table class="night ${cls}" style="--n:${size}px;--w:${win}px">${cols}${head ? `<thead><tr><th scope="col">Name</th>${s.games.map(g => `<th scope="col">${k <= 3 ? "Game " : `<span aria-label="Game ${g}">G`}${g}${k <= 3 ? "" : "</span>"}</th>`).join("")}</tr></thead>` : ""}<tbody>${rows.map(x => `<tr><th scope="row">${N(x.p)}</th>${s.games.map(g => { const v = x.scores[g]; return `<td${v != null && !(cls === "first-t") ? scoreCls(v) : ""}>${v ?? ""}</td>`; }).join("")}</tr>`).join("")}</tbody></table>`;
}
function home() {
  const nights = data.nights.filter(n => n.period === state.period && n.games.length);
  if (!nights.length) return top(title("Home")) + nothing;
  const date = nights.at(-1).date, both = nights.filter(n => n.date === date).sort((a, b) => count2(b) - count2(a));
  const n = both[0], s = S.nightSummary(n), h = headline(n, s), rows = here(), all = S.everyone(rows);
  const lead = all.filter(x => x.n >= S.MIN.avg).sort((a, b) => b.avg - a.avg)[0];
  const hot = all.filter(S.isHot).sort((a, b) => b.momentum - a.momentum), cold = all.filter(S.isCold).sort((a, b) => a.momentum - b.momentum);
  // Better than the average they walked in with, once they have enough games to have one.
  const beat = both.flatMap(m => S.nightSummary(m).list).filter(x => {
    const before = rows.filter(r => r.p === x.p && r.date < date);
    return before.length >= S.MIN.avg && x.avg > S.mean(before.map(r => r.s));
  }).map(x => nameOf(x.p));
  const news = S.lately(data, state.period, nameOf);
  const list = (t, cls, l) => `<div><h2 class="${cls}">${t}</h2><div class="in">${l.length ? l.map(x => `<a class="pair" href="#player-${x.p}" data-go="player-${x.p}"><span>${N(x.p)}</span><span class="num">${signed(x.momentum)}</span></a>`).join("") : `<p class="mut">Nobody right now</p>`}</div></div>`;
  const high = Math.max(...rows.map(r => r.s));
  return top(`<div class="head hero"><p>${longDay(date)}</p><h1${h.length > 24 ? ' class="long"' : ""}>${h}</h1></div>${nightTable(s, s.list.slice(0, 1), "first-t", true).replace("<tbody><tr>", '<tbody><tr class="first">')}`)
    + nightTable(s, s.list.slice(1), "rest")
    + both.slice(1).map(m => { const t = S.nightSummary(m); return `<section class="part"><h2>Also that night</h2><div style="padding-top:10px">${nightTable(t, t.list, "rest", true)}</div></section>`; }).join("")
    + (beat.length ? `<p class="beat">Beat their average: ${esc(names(beat))}</p>` : "")
    + `<section class="part two">${list("Hot", "hot", hot)}${list("Cold", "cold", cold)}</section>`
    + (news.length ? `<section class="part"><h2>Lately</h2><ul class="news in">${news.map(x => `<li><span>${esc(x.text)}</span><time datetime="${x.date}">${shortDay(x.date)}</time></li>`).join("")}</ul></section>` : "")
    + `<section class="part"><h2>${S.isSummer(state.period) ? "This summer" : "This off-season"}</h2><div class="in"><p>${lead ? `${N(lead.p)} leads with an average of ${f1(lead.avg)}. ` : ""}${count(all.length, "person has", "people have")} bowled ${count(rows.length, "game")} over ${count(new Set(rows.map(r => r.date)).size, "night")} and average ${f1(S.mean(rows.map(r => r.s)))}. The high game is ${high}, by ${esc(names([...new Set(rows.filter(r => r.s === high).map(r => nameOf(r.p)))]))}.</p><a class="link" href="#glossary" data-go="glossary">Glossary</a></div></section>` + tabs("home");
}
const count2 = n => n.games.reduce((t, g) => t + g.list.length, 0);

// ── Standings ───────────────────────────────────────────────────────────
const SORTS = {
  avg: ["Avg", x => x.avg, x => f1(x.avg), x => count(x.n, "game"), "n", S.MIN.avg],
  high: ["High", x => x.high, x => x.high, x => shortDay(x.highOn), "n", 1],
  last5: ["Last 5", x => x.last5, x => f1(x.last5), x => esc(x.rows.slice(-5).map(r => r.s).join(", ")), "n", 5],
  momentum: ["Momentum", x => x.momentum, x => signed(x.momentum), x => `${f1(x.last5)} last 5, ${f1(x.avg)} average${x.climbing ? ", climbing" : ""}`, "n", 6],
  stretch: ["Stretch", x => x.stretch?.v, x => f1(x.stretch.v), x => span(x.stretch.from, x.stretch.to, false), "n", 5],
  steady: ["Consistency", x => -x.sd, x => `±${f1(x.sd)}`, x => count(x.n, "game"), "n", S.MIN.consistency],
  strikes: ["Strikes", x => x.x, x => f1(x.x), x => `Most in a game: ${x.mostX.v}. ${count(x.counted, "counted game")}`, "counted", S.MIN.marks],
  spares: ["Spares", x => x.sp, x => f1(x.sp), x => `Most in a game: ${x.mostSp.v}. ${count(x.counted, "counted game")}`, "counted", S.MIN.marks],
  games: ["Games", x => x.n, x => x.n, x => count(x.nights.length, "night"), "n", 1],
  wins: ["Wins", x => x.wins + x.winRate / 100, x => x.wins, x => `${Math.round(x.winRate * 100)}% of ${x.big} games with 3 or more`, "big", S.MIN.wins]
};
function standings() {
  // Strikes and Spares appear once someone has counted them, and list only the people who have.
  const all = S.everyone(here()), anyMarks = all.some(x => x.counted), marks = k => k === "strikes" || k === "spares";
  if (marks(state.sort) && !anyMarks) state.sort = "avg";
  const [, val, show, sub, need, min] = SORTS[state.sort];
  const ok = all.filter(x => x[need] >= min).sort((a, b) => val(b) - val(a) || b.n - a.n), short = all.filter(x => x[need] < min && (need !== "counted" || x.counted)).sort((a, b) => b[need] - a[need] || b.n - a.n);
  const tone = x => state.sort !== "momentum" ? "" : S.isHot(x) ? " hot" : S.isCold(x) ? " cold" : "";
  let rank = 0;
  return top(`<div class="head" style="padding-bottom:4px"><h1>Standings</h1></div><div class="pills" role="group" aria-label="Sort by">${Object.entries(SORTS).filter(([k]) => anyMarks || !marks(k)).map(([k, [t]]) => `<button data-sort="${k}" aria-pressed="${k === state.sort}">${t}</button>`).join("")}</div>`)
    + `<section style="padding-top:6px"><ul class="rows">${ok.map((x, i) => { if (!i || show(x) !== show(ok[i - 1])) rank = i + 1; return `<li><a href="#player-${x.p}" data-go="player-${x.p}"><span class="rank">${rank}</span><span class="who">${N(x.p)}<small>${sub(x)}</small></span><span class="num${tone(x)}">${show(x)}</span></a></li>`; }).join("")}${short.map(x => `<li><a href="#player-${x.p}" data-go="player-${x.p}"><span class="rank"></span><span class="who mut">${N(x.p)}</span><span class="plain">${need === "counted" ? `Count ${min - x[need]} more to rank` : need === "big" ? `${min - x[need]} more with 3 or more people` : `Bowl ${min - x[need]} more to rank`}</span></a></li>`).join("")}</ul></section>` + climbing() + tabs("standings");
}

function climbing() {
  const g = G.climb(here(), nameOf); if (!g) return "";
  after.push(g.bind);
  return part("Climbing the standings", `<p class="say">Rank by average as the ${S.isSummer(state.period) ? "summer" : "off-season"} went on. People join once they have ${S.MIN.avg} games. Tap anyone to follow them.</p>${g.html}`);
}

// ── Players ─────────────────────────────────────────────────────────────
function players() {
  const all = S.everyone(here()).sort((a, b) => b.n - a.n || (nameOf(a.p) < nameOf(b.p) ? -1 : 1));
  return top(title("Players")) + `<section style="padding-top:6px"><ul class="rows">${all.map(x => `<li><a href="#player-${x.p}" data-go="player-${x.p}"><span class="who">${N(x.p)}<small>Averages ${f1(x.avg)}</small></span><span style="text-align:right"><span class="num">${x.n}</span><small>${x.n === 1 ? "game" : "games"}</small></span></a></li>`).join("")}</ul></section>` + tabs("players");
}
function player(p) {
  if (!data.names[p]) return top(title("Not found")) + tabs("players");
  const all = here(), rows = all.filter(r => r.p === p), career = data.rows.filter(r => r.p === p), name = N(p), summer = S.isSummer(state.period);
  const back = `<div class="head cardhead"><a class="back" href="#players" data-go="players">Players</a>`;
  // Every section says which games it covers: the season picked at the top, or the whole career.
  const season = S.periodName(state.period), tag = (t, now) => `<span>${t}</span><small class="tag${now ? " now" : ""}">${now ? season : "Career"}</small>`;
  const show = (t, now, say, g) => { if (!g) return ""; if (g.bind) after.push(g.bind); return part(tag(t, now), `${say && `<p class="say">${say}</p>`}${g.html}`); };
  const head = rows.length ? G.card(S.person(p, rows), S.everyone(all), name, WHY, season) : `<h1>${name}</h1><p>No games in ${season}. Pick another season above to see its stats.</p>`;
  if (!career.length) return top(`${back}${head}</div>`) + tabs("players");
  // A finished season's average can't change, so there the goal is the career average.
  const live = rows.length && state.period === S.periodOf(tonight());
  const calc = live ? G.calculator(rows, name, `${summer ? "season" : "off-season"} average`, summer ? " this summer" : " this off-season") : G.calculator(career, name, "career average", "");
  const club = G.clubs(career, name), grade = S.grades(rows.map(r => r.s));      // same colors as the score sheet
  return top(`${back}${head}</div>`)
    + (rows.length ? show("Every game", 1, "", G.scoreLine(rows)) : "")
    + show("The clubs", 0, club.say, club)
    + show("Tug of war", 0, `Head-to-head records against anyone ${name} has bowled 10 or more games with. ${name}’s wins are the first number.`, G.tugOfWar(p, data.nights, nameOf))
    + show("What it will take", live, "Drag the sliders to pick a goal and see the scores it needs.", calc)
    + show("Career story", 0, "", G.story(career))
    + (rows.length ? `<section class="part"><h2>${tag("By night", 1)}</h2><ul class="rows in flush">${[...S.person(p, rows).nights].reverse().map(n => `<li><button data-go="night-${n.id}"><span class="who" style="font-size:17px;flex:none">${shortDay(n.date)}</span><span class="num" style="font-size:20px;display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;flex:1">${n.games.map(g => `<span class="chip ${grade[g.s] || ""}">${g.s}</span>`).join("")}</span></button></li>`).join("")}</ul></section>` : "") + tabs("players");
}

// ── Scores ──────────────────────────────────────────────────────────────
const sizeOf = n => { const p = new Set(n.games.flatMap(g => g.list.map(x => x.p))); return `${count(n.games.length, "game")}, ${count(p.size, "person", "people")}`; };
const toggle = on => `<div class="pills big-pills"><a href="#scores" data-go="scores"${on === 0 ? ' aria-current="page"' : ""}>Nights</a><a href="#sheet" data-go="sheet"${on === 1 ? ' aria-current="page"' : ""}>Score sheet</a></div>`;
function scores() {
  const now = tonight(), mine = data.nights.filter(n => n.date === now && (n.games.length || Object.values(n.people).some(v => v != null)));
  const past = data.nights.filter(n => n.period === state.period && n.games.length && n.date !== now).reverse(), dbl = d => past.filter(n => n.date === d).length > 1;
  const list = state.allNights ? past : past.slice(0, 6);
  const flash = state.flash ? `<p class="saved" role="status">${esc(state.flash)}</p>` : "";
  const block = mine.length ? mine.map((n, i) => {
    const next = (n.games.at(-1)?.no || 0) + 1;
    return `<div class="head"${i ? ' style="padding-top:0"' : ""}><p style="font-size:18px;font-weight:700">Tonight, ${shortDay(now)}${mine.length > 1 ? `, group ${i + 1}` : ""}</p><p style="margin-bottom:14px">${n.games.length ? sizeOf(n) : "No scores yet"}</p><button class="go" data-go="night-${n.id}" data-opts='{"add":${next}}'>Add game ${next}</button><div class="links">${n.games.length ? `<button class="link" data-go="night-${n.id}">Fix a score</button>` : ""}${i === mine.length - 1 ? `<button class="link" data-go="night-${nextId(now)}" data-opts='{"pick":1}'>Add a separate group</button>` : ""}</div></div>`;
  }).join("") : `<div class="head"><p style="font-size:18px;font-weight:700">Tonight, ${shortDay(now)}</p><p style="margin-bottom:14px">No scores yet</p><button class="go" data-go="night-${nextId(now)}" data-opts='{"pick":1}'>Start tonight’s scores</button></div>`;
  return top(toggle(0) + block) + flash + `<section class="part"><h2>${mine.length ? "Earlier" : "Past nights"}</h2><div class="in flush">${list.length ? `<ul class="rows">${list.map(n => `<li><button data-go="night-${n.id}"><span class="who" style="font-size:17px">${day(n.date, { weekday: "long", month: "short", day: "numeric" })}</span><span class="plain">${dbl(n.date) ? esc(names([...new Set(n.games.flatMap(g => g.list.map(x => nameOf(x.p))))].slice(0, 2))) + (new Set(n.games.flatMap(g => g.list.map(x => x.p))).size > 2 ? " and others" : "") : sizeOf(n)}</span></button></li>`).join("")}</ul>${past.length > list.length ? `<button class="link" data-more="1">Show all ${new Set(past.map(n => n.date)).size} nights</button>` : ""}` : `<p class="mut">None yet ${S.isSummer(state.period) ? "this summer" : "this off-season"}.</p>`}</div></section>` + tabs("scores");
}
function sheet() {
  const rows = here(), n = new Map(); rows.forEach(r => n.set(r.p, (n.get(r.p) || 0) + 1));
  const cols = [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const nights = data.nights.filter(x => x.period === state.period && x.games.length).reverse();
  after.push(root => root.querySelector("#export").onclick = async e => {
    const b = e.currentTarget; b.disabled = true;
    try { await exportData(data); } catch (x) { if (!/declin|cancel|denied/i.test(`${x?.code} ${x?.message}`)) root.querySelector("#sheet-said").textContent = "The file couldn’t be saved. Try again."; }
    b.disabled = false;
  });
  const grade = Object.fromEntries(cols.map(p => [p, S.grades(rows.filter(r => r.p === p).map(r => r.s))]));
  return top(toggle(1) + `<div class="sheettop"><p id="sheet-said">View only. To fix a score, open its night.</p><button id="export">Export data</button></div>`)
    + `<div class="grades"><ul>${S.GRADES.map(([k, t]) => `<li class="${k}">${t}</li>`).join("")}</ul><p>Each person is compared with their own games ${S.isSummer(state.period) ? "this summer" : "this off-season"}. No color until they have ${S.MIN.avg}.</p></div><div class="wide" style="padding:0 0 24px"><table class="sheet"><thead><tr><th scope="col">Date</th>${cols.map(p => `<th scope="col">${N(p)}</th>`).join("")}</tr></thead><tbody>${nights.map(x => [...x.games].reverse().map((g, i, all) => { const m = Object.fromEntries(g.list.map(q => [q.p, q.s])); return `<tr${i === all.length - 1 ? ' class="end"' : ""}><th scope="row">${i ? "" : shortDay(x.date)}</th>${cols.map(p => m[p] != null ? `<td${grade[p][m[p]] ? ` class="${grade[p][m[p]]}"` : ""}>${m[p]}</td>` : "<td></td>").join("")}</tr>`; }).join("")).join("")}</tbody></table></div>` + tabs("scores");
}

// ── All Time ────────────────────────────────────────────────────────────
function allTime() {
  const R = S.records(data)[state.filter];
  const when = r => [r.to ? span(r.from, r.to) : "", r.note || ""].filter(Boolean).join(", ");
  return top(`<div class="head" style="padding-bottom:4px"><h1>All Time</h1></div><div class="pills" role="group" aria-label="Show">${["positive", "negative", "group", "competitive"].map(k => `<button data-filter="${k}" aria-pressed="${k === state.filter}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>`, false)
    + `<section style="padding-top:6px">${R.filter(x => x.rows.length).map(x => { const r = x.rows[0], tied = state.filter === "group" ? r.who : [...new Set(x.rows.filter(q => q.show === r.show).flatMap(q => q.who))]; return `<details data-k="${x.id}"><summary><span class="who">${x.name}<small>${esc(names(tied.map(nameOf)))}</small></span><span class="num">${r.show}</span></summary><ul class="top5">${x.rows.map((q, i) => `<li><span class="rank">${1 + x.rows.findIndex(z => z.show === q.show)}</span><span>${esc(names(q.who.map(nameOf)))}<small>${when(q)}</small></span><span class="num">${q.show}</span></li>`).join("")}</ul></details>`; }).join("")}</section>` + tabs("all-time");
}

// ── Glossary ────────────────────────────────────────────────────────────
const WHY = {
  avg: `All your scores in the season added up and divided by how many games you bowled. You need ${S.MIN.avg} games to be ranked.`,
  high: "Your best single game of the season.", low: "Your lowest single game of the season.",
  last5: "The average of your 5 most recent games. You need 5 games.",
  momentum: `Your last 5 average minus your season average. ${S.HOT} pins above is Hot and ${S.HOT} below is Cold. You need 6 games. “Climbing” shows when your 5-game average keeps rising, by more than a quarter of a pin a game, once you have 7.`,
  stretch: "The best 5 games in a row you’ve had, averaged. You need 5 games.",
  steady: `How far a typical game lands from your average (the standard deviation). Lower is steadier. You need ${S.MIN.consistency} games.`,
  night: "Your highest average for one night. You need 6 games.",
  hotrun: "Most games in a row above the average you had going into each one. It starts counting at your 6th game.",
  coldrun: "Most games in a row below the average you had going into each one. It starts counting at your 6th game.",
  up: "The biggest jump from one game to the next on the same night.", down: "The biggest drop from one game to the next on the same night.",
  wins: "Top score in a game with 3 or more people. A tie counts as a win for everyone tied. Win rate only counts games with 3 or more. You need 6 of those.",
  strikes: `Average strikes per game, using only games where someone counted them. You need ${S.MIN.marks} counted games.`,
  spares: `Average spares per game, using only games where someone counted them. You need ${S.MIN.marks} counted games.`,
  place: "The average spot you finish in, not counting games bowled alone. You need 6 games."
};
const glossary = () => top(title("Glossary"), false) + `<section>${[["Average", WHY.avg], ["Last 5", WHY.last5], ["Momentum, Hot and Cold", WHY.momentum], ["5-game stretch", "Any 5 games in a row, averaged. The best and worst ones are kept. You need 5 games."], ["Consistency", WHY.steady], ["Best and worst night", "The highest or lowest average for one night. You need 6 games."], ["Hot and cold streaks", "Games in a row above or below the average you had going into each one. It starts counting at your 6th game, and later games never change a finished streak."], ["Swings", "The biggest jump or drop from one game to the next on the same night."], ["Wins and win rate", WHY.wins], ["Average placement", WHY.place], ["Opponents per win or loss", "How many other people were in the games you won or lost, on average. You need 6 games with 3 or more people."], ["Group games", "The average of everyone in one game, with at least 2 people."], ["Personal best and season high", "A personal best is your highest game ever. A season high is your highest that season."], ["Seasons", "Each summer is a season, from May 1 to August 31. Everything else is off-season. It counts for All Time and personal bests but not season standings."], ["Strikes and spares", `The average per game, using only games where someone counted them. You need ${S.MIN.marks} counted games.`], ["Orange scores", `${S.BAD} or lower.`]].map(([t, w]) => `<h2 style="font-size:22px;margin:0 0 2px">${t}</h2><p style="margin-bottom:18px">${w}</p>`).join("")}</section>` + tabs("home");

// ── Drawing the page ────────────────────────────────────────────────────
const PAGES = { home, standings, players, scores, sheet, "all-time": allTime, glossary };
let last = "", after = [];       // after: what to switch on once a page is drawn
export function render(moved = false, opts = {}) {
  const r = route(); shown = r;
  if (!store.tree) {
    app.innerHTML = `<div class="top"><header class="bar"><span class="brand">Bowling for the Gënts</span></header></div><p class="wait" role="status">${store.status === "loading" ? "Loading scores…" : store.status === "refused" ? "The database won’t let anyone in. Its rules need to be updated." : "Can’t reach the scores right now. This page will keep trying."}</p>`;
    last = ""; return;
  }
  data = S.build(store.tree);
  if (!data.periods.includes(state.period)) {
    const now = S.periodOf(tonight());
    state.period = data.periods.includes(now) ? now : data.periods[0] || null;
  }
  if (r.startsWith("night-")) { if (moved || last !== r) { last = r; openNight(app, r.slice(6), opts); scrollTo(0, 0); } else syncNight(); return; }
  closeNight(); app.classList.remove("entry");
  after = [];
  const html = r === "setup" ? null : !data.rows.length && r !== "scores" ? top(title("No scores yet"), false) + `<p class="wait">Nothing has been loaded. <a href="#setup" data-go="setup">Set it up</a></p>` + tabs(r)
    : r.startsWith("player-") ? player(r.slice(7)) : (PAGES[r] || home)();
  if (html === null) { if (moved || last !== r) setupPage(app, top, title); last = r; return; }
  const open = moved ? [] : [...app.querySelectorAll("details[open]")].map(d => d.dataset.k), y = scrollY, side = app.querySelector(".wide")?.scrollLeft;
  app.innerHTML = html; last = r;
  after.forEach(f => f(app));
  app.querySelectorAll("details").forEach(d => { if (open.includes(d.dataset.k)) d.open = true; });
  if (moved) { scrollTo(0, 0); if (r !== "scores") state.flash = ""; } else { scrollTo(0, y); if (side) app.querySelector(".wide").scrollLeft = side; }
}

async function start() {
  const db = window.claude?.use ? await window.claude.use("db") : null;
  store = db ? new PreviewStore(db) : new FirebaseStore();
  store.onChange(() => render());
  render();
  store.start();
}
start();
