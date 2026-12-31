// The drawings on the player pages, and the climb chart on Standings.
// Each one returns { html, bind }: bind runs once the page is on screen and handles taps and sliders.
import * as S from "./stats.js";

const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const f1 = v => (Math.round(v * 10 + 1e-7) / 10).toFixed(1), times = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const COLOR = { best: "#F5C518", g1: "#1E8A4B", g2: "#9ADDAF", g3: "#F4F5F7", g4: "#F8AAA6", g5: "#C2353C" };
const date = (d, o) => new Date(d + "T12:00:00").toLocaleDateString("en-US", o);
const short = d => date(d, { month: "short", day: "numeric" }), full = d => date(d, { month: "short", day: "numeric", year: "numeric" });
const width = () => Math.min(600, Math.max(270, document.documentElement.clientWidth - 40));
const svg = (w, h, body, label) => `<svg class="art" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const text = (x, y, t, a = "start", c = "", st = "") => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a}" class="${c}" style="${st}">${t}</text>`;
const keep = {};        // where each slider and tap was left, so a live update doesn't reset it

// ── The card at the top ─────────────────────────────────────────────────
// Real numbers. Each bar runs from the lowest in the group to the highest.
export function card(x, group, name, why, season) {
  const bar = (f, ok) => { const v = group.filter(ok).map(f), a = Math.min(...v), b = Math.max(...v); return b > a ? 12 + 88 * (f(x) - a) / (b - a) : 100; };
  const row = (t, need, have, show, f, ok, w, kind = "") => { const left = need - have; return `<details data-k="card-${t}"><summary><span>${t}</span><i>${left > 0 ? "" : `<b style="width:${bar(f, ok).toFixed(0)}%"></b>`}</i><strong${left > 0 ? ' class="soon"' : ""}>${left > 0 ? kind ? `${left} more ${kind}` : `${left} more ${left === 1 ? "game" : "games"}` : show()}</strong></summary><p>${w}</p></details>`; };
  const n = k => z => z.n >= k, M = S.MIN, mood = S.isHot(x) ? '<em class="hot">Hot</em>' : S.isCold(x) ? '<em class="cold">Cold</em>' : "";
  return `<div class="card"><div class="cardtop"><h1>${name}${mood}</h1><div><strong>${f1(x.avg)}</strong><span>${season} average</span></div></div>`
    + row("High game", 1, x.n, () => x.high, z => z.high, n(1), why.high)
    + row("Last 5", 5, x.n, () => f1(x.last5), z => z.last5, n(5), why.last5)
    + row("Best night", M.night, x.n, () => f1(x.bestNight.v), z => z.bestNight.v, n(M.night), why.night)
    + row("Wins", M.wins, x.big, () => `${x.wins} of ${x.big}`, z => z.winRate, z => z.big >= M.wins, why.wins + " The bar goes by win rate.")
    + row("Consistency", M.consistency, x.n, () => `±${f1(x.sd)}`, z => -z.sd, n(M.consistency), why.steady + " A longer bar is steadier.")
    + (x.counted ? row("Strikes", M.marks, x.counted, () => f1(x.x), z => z.x, z => z.counted >= M.marks, why.strikes, "counted") + row("Spares", M.marks, x.counted, () => f1(x.sp), z => z.sp, z => z.counted >= M.marks, why.spares, "counted") : "")
    + row("Games", 1, x.n, () => x.n, z => z.n, n(1), `Games bowled in ${season}.`)
    + `<small>The bars compare each number with everyone else’s. Tap a row to see what it means.</small></div>`;
}

// ── What it will take ───────────────────────────────────────────────────
export function calculator(rows, name, what, when) {
  const s = rows.map(r => r.s), sum = s.reduce((a, b) => a + b, 0), avg = sum / s.length, low = Math.floor(avg) + 1, id = `calc-${rows[0].p}-${what}`;
  const at = keep[id] ||= { k: 10, goal: low };
  at.goal = Math.max(low, Math.min(low + 15, at.goal));
  return {
    html: `<div class="slide"><label for="calc-k">Over the next</label><b id="calc-ko"></b><input id="calc-k" type="range" min="1" max="30" value="${at.k}"></div><div class="slide"><label for="calc-t">To get the ${what} to</label><b id="calc-to"></b><input id="calc-t" type="range" min="${low}" max="${low + 15}" value="${at.goal}"></div><div id="calc" aria-live="polite"></div>`,
    bind(root) {
      const $ = q => root.querySelector(q), W = width();
      const go = () => {
        const k = at.k = +$("#calc-k").value, goal = at.goal = +$("#calc-t").value, need = (goal * (s.length + k) - sum) / k;
        $("#calc-ko").textContent = times(k, "game"); $("#calc-to").textContent = goal;
        if (need > 300) { $("#calc").innerHTML = `<p class="answer">Not possible in ${times(k, "game")}</p><p>Give it more games or a lower goal.</p>`; return; }
        let run = 0, last = -1;             // the best stretch that long, and where the latest one good enough ended
        for (let i = 0; i + k <= s.length; i++) { const v = S.mean(s.slice(i, i + k)); run = Math.max(run, v); if (v >= need - 1e-9) last = i + k - 1; }
        const max = Math.max(need, run, avg) * 1.2, bar = (y, v, c, t) => text(0, y - 6, t, "start", "w") + `<rect y="${y}" width="${v * W / max}" height="22" rx="3" fill="${c}"/>` + text(v * W / max + 8, y + 17, f1(v), "start", "v");
        let said = "";
        if (last >= 0) {
          const day = when ? short : full, from = rows[last - k + 1].date, to = rows[last].date, ago = s.length - 1 - last;
          const dates = from === to ? day(to) : `${from.slice(0, 4) === to.slice(0, 4) ? short(from) : day(from)} to ${day(to)}`, on = k === 1 ? `a ${s[last]} on ${day(to)}` : dates;
          said = ago ? `${name} last did this ${times(ago, "game")} ago, ${on}.` : `${name} did this in the last ${k === 1 ? "game" : `${k} games`}, ${on}.`;
        } else if (run) said = k === 1 ? `${name} hasn’t bowled that${when} yet. The best is ${run}.` : `${name} hasn’t averaged that over ${k} straight games${when} yet. The best is ${f1(run)}.`;
        $("#calc").innerHTML = `<p class="answer">${k === 1 ? `Bowl a ${Math.ceil(need - 1e-9)}` : `Average ${f1(need)}`}</p>${said && `<p style="margin-bottom:12px">${said}</p>`}` + svg(W, run ? 146 : 96, bar(18, avg, "#6B6E76", "Average now") + bar(68, need, "#F5C518", "What it takes") + (run ? bar(118, run, "#7F93E6", k === 1 ? "Best game" : `Best ${k} straight games`) : ""), `Average now ${f1(avg)}, needed ${f1(need)}`);
      };
      root.querySelectorAll("#calc-k,#calc-t").forEach(i => i.oninput = go); go();
    }
  };
}

// ── Every score in order, with the average of the last 5 on top ─────────
export function scoreLine(rows) {
  const s = rows.map(r => r.s), n = s.length, avg = S.mean(s), W = width(), H = 250, L = 32, R = 42, T = 10, B = 26, id = `line-${rows[0].p}-${rows[0].period}`;
  let lo = Math.floor((Math.min(...s) - 4) / 25) * 25, hi = Math.ceil((Math.max(...s) + 4) / 25) * 25; if (hi - lo < 50) lo -= 25;
  const gap = hi - lo > 125 ? 50 : 25, x = i => n === 1 ? (L + W - R) / 2 : L + 6 + i * (W - L - R - 12) / (n - 1), y = v => T + (hi - v) * (H - T - B) / (hi - lo);
  const line = (l, st) => `<polyline points="${l.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}" fill="none" stroke-linejoin="round" stroke-linecap="round" ${st}/>`;
  const roll = s.map((_, i) => i < 4 ? null : S.mean(s.slice(i - 4, i + 1)));
  let g = ""; for (let v = Math.ceil(lo / gap) * gap; v <= hi; v += gap) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#3E4045"/>` + text(L - 7, y(v) + 4, v, "end");
  // A month name where each month starts, when there's room for it.
  const starts = rows.map((r, i) => i).filter(i => !i || rows[i].date.slice(0, 7) !== rows[i - 1].date.slice(0, 7));
  starts.forEach((i, k) => { if (k + 1 < starts.length && x(starts[k + 1]) - x(i) < 34) return; g += text(Math.min(x(i), W - R - 24), H - 6, date(rows[i].date, { month: "short" }), "start"); });
  g += line(s.map((v, i) => [i, v]), 'stroke="#7F93E6" stroke-width="1.5" stroke-opacity=".6"') + s.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${n > 70 ? 2 : 3}" fill="#9FB0F5"/>`).join("");
  g += `<line x1="${L}" x2="${W - R}" y1="${y(avg)}" y2="${y(avg)}" stroke="#F7F8FB" stroke-width="1.5" stroke-dasharray="5 4"/>` + text(W - R + 5, y(avg) + 5, f1(avg), "start", "w", "font-weight:600");
  if (n >= 6) g += line(roll.map((v, i) => [i, v]).filter(p => p[1] != null), 'stroke="#27282B" stroke-width="7"') + line(roll.map((v, i) => [i, v]).filter(p => p[1] != null), 'stroke="#F5C518" stroke-width="3.5"');
  return {
    html: `<p class="key"><span><i style="background:#9FB0F5"></i>Each game</span>${n >= 6 ? '<span><i style="background:#F5C518"></i>Last 5 average</span>' : ""}<span><i class="dash"></i>Average</span></p>`
      + svg(W, H, g + '<line id="line-x" stroke="#F7F8FB" stroke-opacity=".5"/><circle id="line-dot" r="6" fill="#F7F8FB" stroke="#27282B" stroke-width="2"/>', `${n} scores in order, from ${Math.min(...s)} to ${Math.max(...s)}, averaging ${f1(avg)}`).replace("<svg", '<svg id="line" tabindex="0"') + '<p class="read" id="line-read"></p>',
    bind(root) {
      const el = root.querySelector("#line"), dot = root.querySelector("#line-dot"), bar = root.querySelector("#line-x");
      const show = i => { i = keep[id] = Math.max(0, Math.min(n - 1, i)); const r = rows[i]; dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(r.s)); for (const [k, v] of [["x1", x(i)], ["x2", x(i)], ["y1", T], ["y2", H - B]]) bar.setAttribute(k, v); root.querySelector("#line-read").innerHTML = `<b>${r.s}</b> on ${short(r.date)}, game ${r.no}${roll[i] != null && n >= 6 ? `. Last 5 average ${f1(roll[i])}` : ""}`; };
      const at = e => { const b = el.getBoundingClientRect(); show(n === 1 ? 0 : Math.round(((e.clientX - b.left) * W / b.width - L - 6) / ((W - L - R - 12) / (n - 1)))); };
      el.onpointerdown = at; el.onpointermove = e => { if (e.pointerType === "mouse" || e.buttons) at(e); };
      el.onkeydown = e => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); show(keep[id] + d); } };
      show(keep[id] < n ? keep[id] : n - 1);
    }
  };
}

// ── Tug of war: all-time record against everyone, 10 or more games together ──
export function tugOfWar(p, nights, nameOf) {
  const H = {};
  nights.flatMap(n => n.games).forEach(g => { const a = g.list.find(z => z.p === p); if (a) g.list.forEach(b => { if (b.p !== p) (H[b.p] ??= [0, 0, 0])[a.s > b.s ? 0 : a.s < b.s ? 1 : 2]++; }); });
  const list = Object.entries(H).map(([q, h]) => { const n = h[0] + h[1] + h[2]; return { q, h, n, w: (h[0] + h[2] / 2) / n }; }).filter(z => z.n >= 10).sort((a, b) => b.w - a.w);
  if (!list.length) return null;
  const W = width(), R = 40, half = W / 2;
  return { html: svg(W, list.length * R + 8, `<line x1="${half}" x2="${half}" y1="10" y2="${list.length * R + 4}" stroke="#AFB1B7" stroke-dasharray="3 3"/>` + list.map((z, i) => {
    const y = i * R + 22, d = (z.w - .5) * (W - 24), up = d >= 0;
    return text(0, y, esc(nameOf(z.q)), "start", "w", "font-size:16px") + text(W, y, z.h.slice(0, z.h[2] ? 3 : 2).join("-"), "end", "v", "font-size:19px") + `<line x1="4" x2="${W - 4}" y1="${y + 9}" y2="${y + 9}" stroke="#3E4045" stroke-width="4" stroke-linecap="round"/><line x1="${half}" x2="${half + d}" y1="${y + 9}" y2="${y + 9}" stroke="${up ? "#23945A" : "#C23A42"}" stroke-width="6"/><circle cx="${half + d}" cy="${y + 9}" r="7" fill="${up ? "#9ADDAF" : "#F8AAA6"}" stroke="#27282B" stroke-width="2"/>`;
  }).join(""), list.map(z => `${nameOf(z.q)} ${z.h.join("-")}`).join(", ")) };
}

// ── The clubs ───────────────────────────────────────────────────────────
const CLUBS = [100, 125, 150, 175, 200];
const PIN = "M-5-46C-8-36-3-32-4-25C-5-17-12-12-12 1C-12 10-8 18-7 22H7C8 18 12 10 12 1C12-12 5-17 4-25C3-32 8-36 5-46A6 6 0 0 0-5-46Z";
export function clubs(rows, name) {
  const s = rows.map(r => r.s), W = width(), w = W / 5, next = CLUBS.find(t => !s.some(v => v >= t)), high = Math.max(...s);
  return { say: next ? `${name}’s best game is ${high}, ${times(next - high, "pin")} short of the ${next} club.` : `${name} has a game in every club.`,
    html: svg(W, 146, CLUBS.map((t, i) => { const n = s.filter(v => v >= t).length, c = w * i + w / 2; return `<g transform="translate(${c} 62) scale(1.25)"><path d="${PIN}" fill="${n ? "#F4F5F7" : "none"}" ${n ? "" : 'stroke="#6B6E76" stroke-width="1.5" stroke-dasharray="3 3"'}/>${n ? '<path d="M-4.5-28H4.5M-5-23H5" stroke="#C2353C" stroke-width="2.5"/>' : ""}</g>` + text(c, 114, `${t}+`, "middle", "v", `fill:${n ? "#F5C518" : "#AFB1B7"}`) + text(c, 134, n ? times(n, "game") : "Not yet", "middle", n ? "w" : ""); }).join(""), CLUBS.map(t => `${t} or more: ${s.filter(v => v >= t).length}`).join(", ")) };
}

// ── Career story ────────────────────────────────────────────────────────
export function story(rows) {
  const x = S.person(rows[0].p, rows), ev = [[rows[0].date, `First game on record, a ${rows[0].s}`]];
  for (const t of CLUBS) { const r = rows.find(z => z.s >= t); if (r && r !== rows[0]) ev.push([r.date, `First ${t}+ game, a ${r.s}`]); }
  for (let n = 50; n <= rows.length; n += 50) ev.push([rows[n - 1].date, `Game number ${n}`]);
  const w = rows.find(r => r.win); if (w) ev.push([w.date, `First win against 2 or more others, with a ${w.s}`]);
  if (rows.length > 1) ev.push([x.highOn, `Personal best, ${x.high}`, 1]);
  const night = x.nights.filter(n => n.games.length > 1).sort((a, b) => b.v - a.v)[0]; if (night && rows.length >= S.MIN.night) ev.push([night.date, `Best night, averaging ${f1(night.v)}`, 1]);
  if (x.counted >= S.MIN.marks) for (const [m, w] of [[x.mostX, "strikes"], [x.mostSp, "spares"]]) if (m.v > 1) ev.push([m.date, `Most ${w} in a game, ${m.v}`, 1]);
  const by = new Map(); ev.forEach(e => by.set(e[0], [...(by.get(e[0]) || []), e]));
  return { html: `<ul class="story">${[...by].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([d, l]) => `<li${l.some(e => e[2]) ? ' class="big"' : ""}><small>${full(d)}</small>${l.map(e => e[1]).join("<br>")}</li>`).join("")}</ul>` };
}

// ── Climbing the standings: everyone's rank by average, over time ───────
export function climb(rows, nameOf) {
  const rank = d => S.everyone(rows.filter(r => r.date <= d)).filter(z => z.n >= S.MIN.avg).sort((a, b) => b.avg - a.avg || b.n - a.n).map(z => z.p);
  const dates = [...new Set(rows.map(r => r.date))].filter(d => rank(d).length >= 2); if (dates.length < 3) return null;
  const P = Math.min(9, dates.length), cut = Array.from({ length: P }, (_, i) => dates[Math.round(i * (dates.length - 1) / (P - 1))]), at = cut.map(rank), end = at.at(-1);
  const W = width(), R = 28, H = end.length * R + 30, x = i => 10 + i * (W - 96) / (P - 1), y = r => 16 + r * R, id = `climb-${rows[0].period}`, from = p => at.find(o => o.includes(p)).indexOf(p);
  const nth = n => `${n}${[, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;
  const start = end.reduce((a, p) => from(p) - end.indexOf(p) > from(a) - end.indexOf(a) ? p : a);
  const draw = me => [...end].sort((a, b) => (a === me) - (b === me)).map(p => { const on = p === me, c = on ? "#F5C518" : "#6B6E76", pts = at.map((o, i) => o.includes(p) ? [x(i), y(o.indexOf(p))] : null).filter(Boolean); return `<polyline points="${pts.map(z => z.join(",")).join(" ")}" fill="none" stroke="${c}" stroke-width="${on ? 4 : 2}" stroke-linejoin="round"/>` + pts.map(z => `<circle cx="${z[0]}" cy="${z[1]}" r="${on ? 7 : 4}" fill="${c}" stroke="#27282B" stroke-width="2"/>`).join("") + text(W - 74, y(end.indexOf(p)) + 5, `${end.indexOf(p) + 1} ${esc(nameOf(p))}`, "start", "w", `font-size:15px;${on ? "font-weight:700;fill:#F5C518" : ""}`); }).join("") + text(4, H - 4, short(cut[0])) + text(x(P - 1), H - 4, short(cut.at(-1)), "end");
  return {
    html: svg(W, H, "", "Everyone's rank by average over time").replace("<svg", '<svg id="climb" tabindex="0"') + `<p class="read" id="climb-read" aria-live="polite"></p>`,
    bind(root) {
      const s = root.querySelector("#climb"), show = p => { keep[id] = p; s.innerHTML = draw(p); const a = from(p) + 1, b = end.indexOf(p) + 1; root.querySelector("#climb-read").innerHTML = `<b>${esc(nameOf(p))}</b>: ${a === b ? `started and ended up ${nth(b)}` : `started ${nth(a)}, now ${nth(b)}`}`; };
      s.onclick = e => { const b = s.getBoundingClientRect(), z = W / b.width, i = Math.max(0, Math.min(P - 1, Math.round(((e.clientX - b.left) * z - 10) / ((W - 96) / (P - 1))))), r = Math.max(0, Math.round(((e.clientY - b.top) * z - 16) / R)), p = at[i][Math.min(r, at[i].length - 1)]; show(p); };
      s.onkeydown = e => { const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0; if (d) { e.preventDefault(); show(end[(end.indexOf(keep[id]) + d + end.length) % end.length]); } };
      show(end.includes(keep[id]) ? keep[id] : start);
    }
  };
}
