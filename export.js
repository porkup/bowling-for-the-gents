// Every score ever saved, as one spreadsheet file: a row per person per game, oldest first.
import * as S from "./stats.js";

export function toCSV(data) {
  // Names are typed by anyone, so quote them, and don't let a spreadsheet read one as a formula.
  const cell = v => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [["Date", "Season", "Group", "Game", "Player", "Score", "Strikes", "Spares"]];
  // Group is 2 or more only when people bowled separately on the same date.
  const group = {}; data.nights.forEach(n => { if (n.games.length) group[n.id] = 1 + data.nights.filter(o => o.date === n.date && o.games.length && o.id < n.id).length; });
  for (const r of data.rows) lines.push([r.date, S.periodName(r.period), group[r.night], r.no, data.names[r.p] || r.p, r.s, r.x, r.sp]);
  return "\uFEFF" + lines.map(l => l.map(cell).join(",")).join("\r\n") + "\r\n";
}

export async function save(data) {
  const name = "Bowling for the Gents scores.csv", text = toCSV(data);
  if (window.claude?.use) {                     // the test version on claude.ai
    const d = await window.claude.use("downloads"); if (!d) throw new Error("unavailable");
    return d.save({ filename: name, data: text });
  }
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
