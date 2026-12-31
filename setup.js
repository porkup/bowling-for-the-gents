// One-time setup, at the address ending in #setup. Loads the starting scores into an empty
// database and compares them with what the first app had saved. It never changes the old scores.
import { store, esc, count, nameOf } from "./app.js";
import { DB_URL } from "./config.js";

export async function setupPage(app, top, title) {
  const draw = body => { app.innerHTML = top(title("Setup"), false) + `<section>${body}</section>`; };
  draw("<p>Checking…</p>");
  const seed = await (await fetch("seed.json")).json();
  const flat = Object.entries(seed.nights).flatMap(([id, n]) => Object.values(n.games).flatMap(g => Object.entries(g).map(([p, s]) => `${id.slice(0, 10)}|${seed.players[p].name}|${s}`)));
  const have = Object.values(store.tree.nights || {}).length;
  draw(have ? `<h2>Ready</h2><p>The scores are loaded. There’s nothing left to do here.</p><p style="margin:16px 0"><button class="go" data-go="home">Open the site</button></p><div id="old"></div>`
    : `<h2>Load the scores</h2><p>${flat.length} scores from ${new Set(flat.map(x => x.slice(0, 10))).size} dates, from the December stats sheet.</p><p style="margin:16px 0"><button class="go" id="load">Load the scores</button></p><p id="said" role="status"></p><div id="old"></div>`);
  const b = document.getElementById("load");
  if (b) b.onclick = async () => {
    b.disabled = true; document.getElementById("said").textContent = "Loading…";
    if (Object.keys(store.tree.nights || {}).length) return setupPage(app, top, title);
    const all = {}; for (const part of ["players", "nights"]) for (const [k, v] of Object.entries(seed[part])) all[`${part}/${k}`] = v;
    store.write(all);
    if (await store.settle(15000)) { document.getElementById("said").textContent = store.status === "refused" ? "The database refused. Its rules need to be updated first (see the README)." : "It couldn’t reach the database. Try again in a minute."; b.disabled = false; }
    else setupPage(app, top, title);
  };
  try {
    const old = await (await fetch(`${DB_URL}/games.json`)).json(); if (!old) return;
    const list = Object.values(old).filter(Boolean).map(g => `${String(g.date).trim()}|${String(g.player).trim().replace(/^Patchen$/, "Daniel")}|${+g.score}`);
    const minus = (a, c) => { const m = new Map(); c.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return a.filter(x => { const k = m.get(x) || 0; if (k) m.set(x, k - 1); return !k; }); };
    const show = (t, l) => l.length ? `<h2 style="font-size:22px;margin-top:20px">${t}: ${l.length}</h2><ul>${l.sort().map(x => `<li>${esc(x.split("|").join(", "))}</li>`).join("")}</ul>` : "";
    const a = minus(list, flat), c = minus(flat, list), at = document.getElementById("old");
    if (at) at.innerHTML = `<h2 style="margin-top:26px">Compared with the first app</h2><p>It has ${count(list.length, "score")} saved.${a.length ? "" : " Every one of them is in the stats sheet too."}</p>${show("Only in the first app", a)}${c.length > 60 ? `<p style="margin-top:14px">${c.length} scores are only in the stats sheet.</p>` : show("Only in the stats sheet", c)}`;
  } catch { }
}
