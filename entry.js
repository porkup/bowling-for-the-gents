// One night, one scoreboard. People go down the side, games go across the top.
// Rows and columns are only ever added while it's open, so a box you're typing in never moves.
import { store, data, state, go, esc, nameOf, longDay, count, names } from "./app.js";
import { periodOf, BAD } from "./stats.js";

// Counting strikes and spares is optional. The switch is remembered on this phone only.
const MARKS = "gents-marks";
let counting = false; try { counting = localStorage.getItem(MARKS) === "1"; } catch { }

let v = null;        // the open night: { id, root, people: [], games: [], picking }

// A night that runs past midnight still belongs to the day it started.
export function tonight(now = new Date()) {
  const d = new Date(now.getTime() - 5 * 3600e3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const saved = id => store.tree?.nights?.[id];
export function nextId(date) { for (const c of "abcdefghijklmnopqrstuvwxyz") if (!saved(`${date}-${c}`)) return `${date}-${c}`; }
const slug = s => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const scoreAt = (g, p) => { const s = saved(v.id)?.games?.[`g${g}`]?.[p]; return typeof s === "number" ? s : null; };
const box = (g, p) => document.getElementById(`s-g${g}-${p}`);
const boxes = () => [...v.root.querySelectorAll(".board input")];

export function openNight(root, id, opts) {
  closeNight();
  if (!/^\d{4}-\d\d-\d\d-[a-z]$/.test(id)) return go("scores", { replace: true });
  v = { id, root, people: [], games: [], timers: new Map(), had: !!saved(id) };
  root.classList.add("entry");
  if (opts.pick || !everyoneHere().length) return pick(true);
  board(opts.add);
}
export function closeNight() {
  if (!v) return;
  if (v.timers.size) for (const [key] of v.timers) { const [g, p] = key.split("|"); save(+g, p); }
  v = null;
}
function everyoneHere() {
  const n = saved(v.id), ids = new Map(Object.entries(n?.people || {}).filter(([, o]) => o != null));
  for (const g of Object.values(n?.games || {})) for (const [p, s] of Object.entries(g || {})) if (s != null && !ids.has(p)) ids.set(p, 999);
  return [...ids].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(x => x[0]);
}
const marksAt = (g, p) => saved(v.id)?.marks?.[`g${g}`]?.[p] || null;
const gamesHere = () => [...new Set([...Object.entries(saved(v.id)?.games || {}), ...Object.entries(saved(v.id)?.marks || {})].filter(([, s]) => Object.values(s || {}).some(x => x != null)).map(([k]) => +k.slice(1)))].sort((a, b) => a - b);

// ── The scoreboard ──────────────────────────────────────────────────────
function board(add) {
  v.picking = false; v.people = []; v.games = [];
  v.root.innerHTML = `<div class="top"><div class="head" style="padding-top:6px"><a class="back" href="#scores" id="back">Scores</a><h1>${longDay(v.id.slice(0, 10))}</h1><div style="display:flex;justify-content:space-between;align-items:center;gap:16px"><span id="size"></span><button class="link" id="redate" aria-expanded="false">Change date</button></div><form class="move" id="move" hidden><input class="field" type="date" id="newdate" aria-label="New date" max="${tonight()}" value="${v.id.slice(0, 10)}"><button>Move</button></form></div></div>
<div class="wide" id="scroll"><table class="board"><thead><tr><th scope="col"><span style="font-size:14px;font-weight:500">Name</span></th></tr></thead><tbody></tbody></table></div>
<div class="under"><button class="alt" id="addgame"></button><button class="alt" id="addperson">Add person</button></div>
<div class="count"><button id="counting" role="switch" aria-checked="${counting}"><span>Count strikes and spares</span><i></i></button><div id="marks"></div></div>
<div class="links"><button class="link" id="remove">Delete something</button></div>
<div class="done"><p id="status" role="status"></p><button class="go" id="done">Done</button></div>`;
  const $ = s => v.root.querySelector(s);
  $("#back").onclick = e => { e.preventDefault(); go("scores"); };
  $("#addperson").onclick = () => pick(false);
  $("#addgame").onclick = () => addGame();
  $("#counting").onclick = e => { counting = !counting; try { localStorage.setItem(MARKS, counting ? "1" : "0"); } catch { } e.currentTarget.setAttribute("aria-checked", counting); marks(); if (counting) $("#marks").scrollIntoView({ block: "nearest" }); };
  $("#marks").onclick = tapMark;
  $("#remove").onclick = () => { saveTyping(); remover(); };
  $("#done").onclick = done;
  $("#redate").onclick = e => { const m = $("#move"); m.hidden = !m.hidden; e.target.setAttribute("aria-expanded", !m.hidden); };
  $("#move").onsubmit = e => { e.preventDefault(); move($("#newdate").value); };
  const t = $(".board");
  t.addEventListener("focusin", e => { if (e.target.matches("input")) { e.target.dataset.was = e.target.value; e.target.select(); } });
  t.addEventListener("input", typed);
  t.addEventListener("focusout", e => { if (e.target.matches("input") && v) commit(e.target); });
  t.addEventListener("keydown", e => {
    if (e.key === "Enter") { e.preventDefault(); const n = below(e.target); n ? n.focus() : e.target.blur(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const c = boxes().filter(x => x.dataset.g === e.target.dataset.g); c[c.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1)]?.focus(); }
  });
  syncNight();
  if (!v.games.length) column(1);
  label();
  if (add) addGame(add);
}
function row(p) {
  const i = everyoneHere().indexOf(p), tr = document.createElement("tr");
  tr.innerHTML = `<th scope="row">${esc(nameOf(p))}</th>`;
  v.people.push(p);
  v.games.forEach(g => tr.append(cell(g, p)));
  v.root.querySelector(".board tbody").append(tr);
  return i;
}
function column(g) {
  const at = v.games.filter(x => x < g).length;
  v.games.splice(at, 0, g);
  const th = document.createElement("th"); th.scope = "col"; th.textContent = `Game ${g}`;
  const head = v.root.querySelector(".board thead tr"); head.insertBefore(th, head.children[at + 1] || null);
  v.root.querySelectorAll(".board tbody tr").forEach((tr, i) => tr.insertBefore(cell(g, v.people[i]), tr.children[at + 1] || null));
}
function cell(g, p) {
  const td = document.createElement("td"), s = scoreAt(g, p);
  td.innerHTML = `<input id="s-g${g}-${esc(p)}" data-g="${g}" data-p="${esc(p)}" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" enterkeyhint="next" aria-label="${esc(nameOf(p))}, game ${g}">`;
  const el = td.firstChild; el.value = s ?? ""; el.classList.toggle("bad", s != null && s <= BAD);
  return td;
}
// Brings in whatever anyone else has added, without touching the box being typed in.
export function syncNight() {
  if (!v) return;
  if (v.picking === "delete" && !document.querySelector("dialog[open]")) return remover();
  if (v.picking) return;
  everyoneHere().filter(p => !v.people.includes(p)).forEach(row);
  gamesHere().filter(g => !v.games.includes(g)).forEach(column);
  for (const el of boxes()) {
    const s = scoreAt(+el.dataset.g, el.dataset.p), key = `${el.dataset.g}|${el.dataset.p}`;
    if (el === document.activeElement || v.timers.has(key) || el.classList.contains("wrong")) continue;
    const t = s ?? ""; if (el.value !== String(t)) el.value = t;
    el.classList.toggle("bad", s != null && s <= BAD);
  }
  marks(); label();
}
// ── Strikes and spares: one game at a time, plus and minus for each person ──
// Blank means that game wasn't counted. The first tap on either one starts the count for both.
function marks() {
  const at = v.root.querySelector("#marks"); if (!at) return;
  if (!counting) { at.innerHTML = ""; return; }
  if (!v.games.includes(v.markGame)) v.markGame = v.games.at(-1);
  const g = v.markGame, step = (p, k, word) => { const m = marksAt(g, p), n = m ? m[k] || 0 : null, full = m && !room(m, k); return `<div class="step" role="group" aria-label="${esc(nameOf(p))}, ${word}"><button data-p="${esc(p)}" data-k="${k}" data-d="-1" aria-label="One fewer">−</button><b>${n ?? ""}</b><button data-p="${esc(p)}" data-k="${k}" data-d="1" aria-label="One more"${full ? " disabled" : ""}>+</button></div>`; };
  at.innerHTML = (v.games.length > 1 ? `<div class="which" role="group" aria-label="Which game">${v.games.map(x => `<button data-game="${x}" aria-pressed="${x === g}">Game ${x}</button>`).join("")}</div>` : "")
    + `<div class="marks"><span>${v.games.length > 1 ? "" : `Game ${g}`}</span><span>Strikes</span><span>Spares</span>${v.people.map(p => `<span class="who">${esc(nameOf(p))}</span>${step(p, "x", "strikes")}${step(p, "s", "spares")}`).join("")}</div><p>Blank means not counted, so that game stays out of strike and spare stats. For a zero, tap minus.</p>`;
}
// Most a game can hold: 12 strikes, or 11 marks once there's a spare.
const room = (m, k) => { const x = (m.x || 0) + (k === "x"), s = (m.s || 0) + (k === "s"); return x <= 12 && s <= 10 && (s ? x + s <= 11 : true); };
function tapMark(e) {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.game) { v.markGame = +b.dataset.game; return marks(); }
  const g = v.markGame, { p, k } = b.dataset, up = b.dataset.d === "1", m = marksAt(g, p), at = `nights/${v.id}/marks/g${g}/${p}`;
  if (!m) return store.write({ [at]: { x: 0, s: 0, ...(up && { [k]: 1 }) } });
  if (up) { if (room(m, k)) store.write({ [`${at}/${k}`]: (m[k] || 0) + 1 }); }
  else if (m[k]) store.write({ [`${at}/${k}`]: m[k] - 1 });
  else if (!m.x && !m.s) store.write({ [at]: null });          // minus from 0 and 0: back to not counted
}
function tally() {
  let scores = 0; const ps = new Set(), gs = new Set();
  for (const [g, s] of Object.entries(saved(v.id)?.games || {})) for (const [p, x] of Object.entries(s || {})) if (x != null) { scores++; ps.add(p); gs.add(g); }
  return { scores, text: `${count(gs.size, "game")}, ${count(ps.size, "person", "people")}, ${count(scores, "score")}` };
}
const waiting = () => [...store.pending.keys()].filter(k => k.includes("/games/") || store.pending.get(k) === null).length || store.unsaved;
function label() {
  if (!v || v.picking) return;
  const $ = s => v.root.querySelector(s), last = v.games.at(-1), t = tally(), empty = last && !boxes().some(b => +b.dataset.g === last && b.value);
  $("#addgame").textContent = `Add game ${empty ? last : (last || 0) + 1}`;
  $("#addgame").hidden = !!empty;
  $("#size").textContent = t.scores ? t.text.split(", ").slice(0, 2).join(", ") : "No scores yet";
  const st = $("#status"), bad = v.root.querySelector(".wrong");
  let msg, warn = false;
  if (bad) { msg = "The highest score is 300."; warn = true; }
  else if (store.status === "refused" && store.unsaved) { msg = "The database is refusing changes. Nothing new is saved."; warn = true; }
  else if (store.unsaved && store.status === "offline") { msg = `${count(waiting(), "change")} not saved yet. Keep this open and it will keep trying.`; warn = true; }
  else if (store.unsaved || v.timers.size) msg = "Saving…";
  else msg = t.scores ? "Everything is saved." : "Scores save as you type.";
  if (st.textContent !== msg) st.textContent = msg;
  st.classList.toggle("warn", warn);
}
function addGame(want) {
  const last = v.games.at(-1) || 0, blank = last && !boxes().some(b => +b.dataset.g === last && b.value);
  const g = want && !v.games.includes(want) ? want : want || (blank ? last : last + 1);
  if (!v.games.includes(g)) column(g);
  v.markGame = g; marks(); label();
  const s = v.root.querySelector("#scroll"); s.scrollLeft = s.scrollWidth;
  boxes().find(b => +b.dataset.g === g && !b.value)?.focus();
}

// ── Typing ──────────────────────────────────────────────────────────────
function typed(e) {
  const el = e.target, key = `${el.dataset.g}|${el.dataset.p}`;
  el.value = el.value.replace(/\D/g, "").slice(0, 3);
  clearTimeout(v.timers.get(key)); v.timers.delete(key);
  const n = +el.value, wrong = n > 300;
  el.classList.toggle("wrong", wrong); el.classList.remove("bad");
  if (wrong) return label();
  v.timers.set(key, setTimeout(() => commit(el), 700));
  // Once no more digits could fit (3 digits, or 31 to 99), the score is finished: hop to the next empty box.
  if (!el.dataset.was && (el.value.length === 3 || n > 30)) { const next = below(el); next ? next.focus() : el.blur(); }
  label();
}
function below(el) {
  const c = boxes().filter(x => x.dataset.g === el.dataset.g), i = c.indexOf(el);
  return [...c.slice(i + 1), ...c.slice(0, i)].find(x => !x.value);
}
function commit(el) {
  if (!v || el.classList.contains("wrong")) return;
  save(+el.dataset.g, el.dataset.p, el);
}
function save(g, p, el = box(g, p)) {
  const key = `${g}|${p}`; clearTimeout(v.timers.get(key)); v.timers.delete(key);
  if (!el) return;
  const s = el.value === "" ? null : +el.value;
  if (document.activeElement !== el) el.classList.toggle("bad", s != null && s <= BAD);
  if (s !== scoreAt(g, p)) store.write({ [`nights/${v.id}/games/g${g}/${p}`]: s }); else label();
}

const saveTyping = () => [...v.timers.keys()].forEach(k => { const [g, p] = k.split("|"); save(+g, p); });

// ── Deleting: tap a score, a person, a game or the whole night, then confirm ──
function remover() {
  const id = v.id, day = longDay(id.slice(0, 10)), ps = everyoneHere(), gs = gamesHere();
  if (!ps.length) return leave(id, "");
  v.picking = "delete";
  const side = v.root.querySelector("#scroll")?.scrollLeft || 0, waits = store.unsaved && store.status !== "live";
  v.root.innerHTML = `<div class="top"><div class="head" style="padding-top:6px"><a class="back" href="#night-${id}" id="back">Scoreboard</a><h1>Delete something</h1><p>${day}. Tap a score, a person or a game.</p></div></div>
<div class="wide" id="scroll"><table class="board del"><thead><tr><th scope="col"><span style="font-size:14px;font-weight:500">Name</span></th>${gs.map(g => `<th scope="col"><button data-g="${g}">Game ${g}</button></th>`).join("")}</tr></thead><tbody>${ps.map(p => `<tr><th scope="row"><button data-p="${esc(p)}">${esc(nameOf(p))}</button></th>${gs.map(g => `<td>${scoreAt(g, p) == null ? "" : `<button data-g="${g}" data-p="${esc(p)}" aria-label="${esc(nameOf(p))}, game ${g}, ${scoreAt(g, p)}">${scoreAt(g, p)}</button>`}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
<div class="under"><button class="alt" id="all">Delete the whole night</button></div>
<div class="done"><p id="status" role="status"${waits ? ' class="warn"' : ""}>${waits ? "Not saved yet. Keep this open and it will keep trying." : store.unsaved ? "Saving…" : ""}</p><button class="go" id="stop">Back to the scoreboard</button></div>`;
  const $ = s => v.root.querySelector(s), back = e => { e.preventDefault(); board(); };
  $("#scroll").scrollLeft = side; $("#back").onclick = back; $("#stop").onclick = back;
  const at = (g, p) => `nights/${id}/games/g${g}/${p}`, mk = (g, p) => `nights/${id}/marks/g${g}/${p}`;
  $(".board").onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    const g = b.dataset.g && +b.dataset.g, p = b.dataset.p, out = {};
    if (g && p) {
      if (!await sure(`Delete ${nameOf(p)}’s ${scoreAt(g, p)}?`, `Only game ${g} is deleted.`)) return;
      out[at(g, p)] = null; if (marksAt(g, p)) out[mk(g, p)] = null;
    } else if (p) {
      const mine = gs.filter(x => scoreAt(x, p) != null);
      if (!await sure(`Delete ${nameOf(p)} from this night?`, mine.length ? `This deletes ${count(mine.length, "score")}: ${names(mine.map(x => String(scoreAt(x, p))))}.` : "They have no scores yet.")) return;
      mine.forEach(x => out[at(x, p)] = null); gs.forEach(x => { if (marksAt(x, p)) out[mk(x, p)] = null; }); out[`nights/${id}/people/${p}`] = null;
    } else {
      const later = gs.filter(x => x > g), n = ps.filter(x => scoreAt(g, x) != null).length;
      if (!await sure(`Delete game ${g}?`, `This deletes ${count(n, "score")}.${later.length ? ` ${later.map(x => `Game ${x} becomes game ${x - 1}`).join(", ")}.` : ""}`)) return;
      // Later games each move down one. Written score by score, so nothing from the old game is left behind.
      const last = gs.at(-1);
      for (let x = g; x <= last; x++) for (const q of ps) { const next = x < last ? scoreAt(x + 1, q) : null; if (next !== scoreAt(x, q)) out[at(x, q)] = next;
        const m = x < last ? marksAt(x + 1, q) : null; if (m || marksAt(x, q)) out[mk(x, q)] = m && { x: m.x || 0, s: m.s || 0 }; }
    }
    if (!v || v.id !== id) return;
    store.write(out);
    if (!gamesHere().length) { store.write({ [`nights/${id}`]: null }); return leave(id, `Deleted ${day}.`); }
    remover();
  };
  $("#all").onclick = async () => {
    const other = data.nights.some(n => n.date === id.slice(0, 10) && n.id !== id && n.games.length);
    if (!await sure(`Delete all of ${day}?`, `This deletes ${tally().text}.${other ? " The other group that night stays." : ""}`)) return;
    store.write({ [`nights/${id}`]: null }); leave(id, `Deleted ${day}.`);
  };
}
function leave(id, said) { state.flash = said; if (data.periods.includes(periodOf(id.slice(0, 10)))) state.period = periodOf(id.slice(0, 10)); go("scores"); }
function sure(ask, what) {
  return new Promise(done => {
    const d = document.createElement("dialog"); d.setAttribute("aria-labelledby", "ask");
    d.innerHTML = `<h2 id="ask">${esc(ask)}</h2><p>${esc(what)} This can’t be undone.</p><button class="go danger" value="yes">Yes, delete</button><button class="alt" value="no" autofocus>Cancel</button>`;
    d.onclick = e => { if (e.target === d) d.close("no"); else if (e.target.value) d.close(e.target.value); };
    d.onclose = () => { d.remove(); done(d.returnValue === "yes"); };
    document.body.append(d); d.showModal();
  });
}

// ── Done: check it all landed, tidy up, go back ─────────────────────────
async function done() {
  const bad = v.root.querySelector(".wrong"); if (bad) return bad.focus();
  document.activeElement?.blur?.();
  saveTyping();
  const btn = v.root.querySelector("#done"), id = v.id; btn.disabled = true;
  const left = await store.settle();
  if (!v || v.id !== id) return;
  btn.disabled = false;
  if (left) return label();
  const t = tally(), tidy = {};
  const counted = p => Object.values(saved(id)?.marks || {}).some(g => p ? g?.[p] : Object.values(g || {}).some(Boolean));
  if (!t.scores) { if (!counted() && saved(id)) tidy[`nights/${id}`] = null; }
  else for (const p of Object.keys(saved(id).people || {}))
    if (saved(id).people[p] != null && !Object.values(saved(id).games || {}).some(g => g?.[p] != null) && !counted(p)) tidy[`nights/${id}/people/${p}`] = null;
  if (Object.keys(tidy).length) store.write(tidy);
  state.flash = t.scores ? `Saved: ${t.text}.` : "";
  if (t.scores) state.period = periodOf(id.slice(0, 10));
  go("scores");
}
async function move(date) {
  const st = v.root.querySelector("#status"), from = v.id;
  if (!date || date === from.slice(0, 10)) return void (v.root.querySelector("#move").hidden = true);
  if (await store.settle(4000)) return label();
  const night = saved(from), to = nextId(date);
  store.write({ [`nights/${to}`]: structuredClone(night), [`nights/${from}`]: null });
  st.textContent = "";
  go(`night-${to}`, { replace: true });
}

// ── Who's bowling ───────────────────────────────────────────────────────
function near(a, b) {
  a = slug(a); b = slug(b);
  if (a.length < 2) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  d[0] = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length] <= (Math.max(a.length, b.length) > 5 ? 2 : 1);
}
function pick(first) {
  saveTyping();
  v.picking = true;
  const here = new Set(everyoneHere()), fresh = !here.size, year = new Map(), now = periodOf(v.id.slice(0, 10)), chosen = new Set(), added = {};
  data.rows.forEach(r => year.set(r.p, (year.get(r.p) || 0) + 1 + (r.period === now || r.period.endsWith(v.id.slice(0, 4)) ? 1000 : 0)));
  const known = [...year].filter(([p]) => !here.has(p)).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  v.root.innerHTML = `<div class="top"><div class="head" style="padding-top:6px"><a class="back" href="#scores" id="back">${fresh ? "Scores" : "Scoreboard"}</a><h1>${fresh ? "Who’s bowling?" : "Add people"}</h1><p>${longDay(v.id.slice(0, 10))}</p></div></div>
<section><div class="people" id="people">${known.map(p => `<button type="button" aria-pressed="false" data-p="${esc(p)}">${esc(nameOf(p))}</button>`).join("")}</div>
<form class="newname" id="new"><label for="name">Someone new</label><input class="field" id="name" maxlength="16" autocomplete="off" autocapitalize="words" enterkeyhint="done" placeholder="Their name"><p id="like" class="bad" role="status" hidden></p><button class="alt" id="add" hidden></button></form></section>
<div class="done"><p id="status" role="status"></p><button class="go" id="start" disabled></button></div>`;
  const $ = s => v.root.querySelector(s);
  const paint = () => { $("#start").disabled = !chosen.size; $("#start").textContent = fresh ? "Start game 1" : chosen.size > 1 ? `Add ${chosen.size} people` : "Add to scoreboard"; $("#status").textContent = chosen.size ? names([...chosen].map(p => added[p] || nameOf(p))) : "Tap everyone who’s bowling."; };
  const chip = p => v.root.querySelector(`#people [data-p="${CSS.escape(p)}"]`);
  const flip = (p, on = !chosen.has(p)) => { on ? chosen.add(p) : chosen.delete(p); chip(p)?.setAttribute("aria-pressed", on); paint(); };
  $("#back").onclick = e => { e.preventDefault(); fresh ? go("scores") : board(); };
  $("#people").onclick = e => { const b = e.target.closest("button"); if (b) flip(b.dataset.p); };
  const input = $("#name"), clean = () => input.value.trim().replace(/\s+/g, " ");
  input.oninput = () => {
    const n = clean(), id = slug(n), like = id && !data.names[id] ? known.filter(p => near(n, nameOf(p))) : [];
    $("#like").hidden = !like.length; $("#like").textContent = like.length ? `Is this ${names(like.map(nameOf)).replace(/ and ([^ ]+( H)?)$/, " or $1")}? If so, tap the name above.` : "";
    $("#add").hidden = !id; $("#add").textContent = here.has(id) ? `${n} is already on the scoreboard` : year.has(id) ? `Add ${nameOf(id)}` : `Add ${n} as a new person`;
    $("#add").disabled = here.has(id);
    if (id) $("#new").scrollIntoView({ block: "nearest" });
  };
  $("#new").onsubmit = e => {
    e.preventDefault();
    const n = clean(), id = slug(n); if (!id || here.has(id)) return;
    if (!chip(id)) { added[id] = n; const b = document.createElement("button"); b.type = "button"; b.dataset.p = id; b.textContent = n; $("#people").append(b); }
    flip(id, true); input.value = ""; input.oninput(); input.blur();
  };
  $("#start").onclick = () => {
    const last = Math.max(0, ...Object.values(saved(v.id)?.people || {}).filter(o => o != null && o < 999)), out = {};
    [...chosen].forEach((p, i) => { out[`nights/${v.id}/people/${p}`] = last + i + 1; if (added[p] && !store.tree.players?.[p]) out[`players/${p}`] = { name: added[p] }; });
    const games = [...v.games]; v.picking = false;
    Object.assign(data.names, added);
    v.people = []; v.games = [];
    const show = v; v = null; store.write(out); v = show;      // draw the board once, not twice
    board(); games.filter(g => !v.games.includes(g)).forEach(column); label();
    const g = v.games.at(-1); boxes().find(b => +b.dataset.g === g && chosen.has(b.dataset.p) && !b.value)?.focus();
  };
  paint();
}
