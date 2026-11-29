// Analisi SAS (Sales and Space) Cremona 296.
// Stessi calcoli dello script build_sas.py della skill "sas-cremona-296": fogli SAS BY SECTION, SAS BY SUBSECTION, STORE SUMMARY.
import { read as readXlsx, utils } from "xlsx";

export const NOMI = { 1: "Accessori", 2: "Calzetteria", 4: "Lingerie e notte donna", 5: "Bambino", 6: "Uomo", 7: "Calzature donna",
  8: "Donna", 11: "Casa", 15: "Intimo e accessori bambino", 16: "Intimo, notte e scarpe uomo", 23: "Beauty", 25: "Gift e lifestyle" };
const SHEETS = ["SAS BY SECTION", "SAS BY SUBSECTION", "STORE SUMMARY"];

// arrotondamento come Python (metà al pari)
function pyRound(x, d = 0) {
  if (!isFinite(x)) return x;
  const ex = Math.abs(x).toFixed(Math.min(100, d + 40)), dot = ex.indexOf("."), tail = ex.slice(dot + 1 + d);
  if (/^50*$/.test(tail)) { // pareggio esatto: al pari, come Python
    const base = Number(Math.abs(x).toFixed(d + 1).slice(0, -1)), f = Math.pow(10, d), k = Math.round(base * f);
    const r = (k % 2 === 0 ? k : k + 1) / f; return x < 0 ? -r : r;
  }
  const r = Number(Math.abs(x).toFixed(d)); return x < 0 ? -r : r;
}
const isNum = v => typeof v === "number" && isFinite(v);
function n(v, d = 1) { if (v === null || v === undefined || (typeof v === "number" && !isFinite(v))) return null; const x = Number(v); return isFinite(x) ? pyRound(x, d) : null; }
const or0 = v => (v ? v : 0);
const pad2 = k => String(k).padStart(2, "0");
const pyStr = v => (Number.isInteger(v) ? v + ".0" : String(v));
function eur(v) { const r = pyRound(v, 0); const s = Math.abs(r).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, "."); return (r < 0 ? "-" : "") + s; }
const strip = s => String(s).trim();

export function readSasWorkbook(buf) {
  const wb = readXlsx(buf, { type: "array", sheets: SHEETS, dense: true, cellFormula: false, cellHTML: false, cellText: false });
  const out = {};
  for (const s of SHEETS) {
    const ws = wb.Sheets[s];
    if (!ws) throw new Error("manca il foglio " + s);
    out[s] = utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
  }
  return out;
}

export function computeSas(sheets, fileName) {
  const rows = s => sheets[s].map((r, i) => [i, r || []]);
  const sec = [], dep = new Map();
  for (const [i, d] of rows("SAS BY SECTION")) {
    if (i < 11 || typeof d[10] !== "string") continue;
    const lvl = d[9], rep = Math.trunc(or0(d[2]));
    if (lvl === 2) dep.set(rep, d);
    else if (lvl === 3 && !d[10].includes("UNASSIGNED")) sec.push([rep, d]);
  }
  let tot = [], SETT = "", WEEK = null; const ss = new Map();
  for (const [i, d] of rows("STORE SUMMARY")) {
    if (i === 9 && isNum(d[12])) { WEEK = Math.trunc(d[12]); SETT = "Week " + pad2(WEEK % 100) + " (" + WEEK + ")"; }
    if (d[10] === "GRAND TOTAL") tot = d;
    else if (typeof d[10] === "string" && d[10].startsWith("DEPARTMENT ") && isNum(d[2])) ss.set(Math.trunc(d[2]), d);
  }
  if (!dep.size || !tot.length) throw new Error("il file non sembra un SAS");
  const regione = (ty, bud, regPct) => { const regVs = regPct - 100, mioVs = (ty / bud - 1) * 100; return [n(regVs), n(mioVs - regVs), n(ty - bud * regPct / 100, 0)]; };
  const nuovi = [];
  const reparti = [];
  for (const [rep, d] of dep) {
    if (!NOMI[rep]) nuovi.push(pad2(rep));
    const mix = or0(d[32]), ftp = or0(d[35]);
    const r = { reparto: pad2(rep), nome: NOMI[rep] || "Reparto " + pad2(rep),
      vendite: n(d[12], 0), budget: n(d[24], 0), vs_budget_pct: d[24] ? n((d[12] / d[24] - 1) * 100) : null,
      quota_vendite_pct: n(mix), quota_regione_pct: n(d[33]), ft: n(d[37], 0), quota_spazio_pct: n(ftp),
      vendite_per_ft: n(d[39]), indice_spazio: ftp ? n(mix / ftp * 100, 0) : null,
      ytd: n(d[42], 0), _mix: mix, _reg: or0(d[33]) };
    const S = ss.get(rep) || [];
    r.ytd_budget = n(S[64], 0); r.ytd_vs_budget_pct = n((S[53] / S[64] - 1) * 100);
    reparti.push(r);
  }
  const sezioni = [];
  for (const [rep, d] of sec) {
    const D = dep.get(rep); const mix = or0(d[32]), ftp = or0(d[35]), ft = or0(d[37]), reg = or0(d[33]);
    const ftEquo = mix / 100 * or0(D[37]), delta = ftEquo - ft;
    const idx = ftp ? mix / ftp * 100 : null;
    if (ft === 0 && or0(d[12]) < 150) continue;
    let azione;
    if (ft === 0) azione = "Senza spazio dedicato";
    else if (idx >= 120 && delta >= 3) azione = "Dare spazio";
    else if (idx <= 70 && delta <= -3) azione = "Togliere spazio";
    else azione = "Mantenere";
    sezioni.push({ sezione: d[10].slice(3), reparto: pad2(rep), nome_reparto: NOMI[rep] || "",
      vendite: n(d[12], 0), quota_reparto_pct: n(mix), quota_regione_pct: n(reg), scarto_regione_pt: n(mix - reg),
      ft: n(ft, 0), quota_spazio_pct: n(ftp), ft_in_linea_vendite: n(ftEquo, 0), ft_da_spostare: n(delta, 0),
      vendite_per_ft: ft ? n(d[39]) : null, indice_spazio: idx !== null ? n(idx, 0) : null,
      potenziale_sett: n((reg - mix) / 100 * or0(D[12]), 0), azione,
      ly: n(or0(d[13]), 0), regione_ty: n(d[16], 0), regione_ly: n(d[17], 0),
      regione_vs_ly_pct: n((d[18] || 100) - 100), copertura_gg: n(d[28]), copertura_rif_gg: n(or0(d[29]) * 7), _mix: mix, _reg: reg });
  }
  let sub = [];
  for (const [i, d] of rows("SAS BY SUBSECTION")) {
    if (i < 11 || d[8] !== 5 || typeof d[9] !== "string") continue;
    const rep = Math.trunc(or0(d[0]));
    if (!dep.has(rep) || d[9].includes("UNASSIGNED") || d[9].includes("Soiled") || d[9].includes("Department Sales")) continue;
    const mix = or0(d[31]), reg = or0(d[32]);
    const pot = (reg - mix) / 100 * or0(dep.get(rep)[12]);
    sub.push({ sottosezione: d[9].slice(7), sezione: (d[7] || "").slice(3), reparto: pad2(rep), nome_reparto: NOMI[rep] || "",
      vendite: n(d[11], 0), quota_reparto_pct: n(mix, 2), quota_regione_pct: n(reg, 2), potenziale_sett: n(pot, 0) });
  }
  sub = sub.slice().sort((a, b) => b.potenziale_sett - a.potenziale_sett);
  for (const r of sezioni) {
    const rs = sub.filter(x => x.reparto === r.reparto && x.sezione === r.sezione);
    const pot = rs.filter(x => x.potenziale_sett >= 50);
    const top = rs.length ? rs.reduce((m, x) => (or0(x.vendite) > or0(m.vendite) ? x : m), rs[0]) : null;
    r.sottosez_potenziale = pot.length ? strip(pot[0].sottosezione.slice(4)) : "";
    r.potenziale_sottosez_eur = pot.length ? pot[0].potenziale_sett : null;
    r.potenziale_sezione_eur = pot.length ? n(pot.reduce((s, x) => s + x.potenziale_sett, 0), 0) : null;
    r.sottosez_traino = top && or0(top.vendite) > 0 ? strip(top.sottosezione.slice(4)) : "";
  }
  const sottosez = [];
  for (const rep of dep.keys()) {
    const rs = sub.filter(r => r.reparto === pad2(rep));
    rs.filter(x => x.potenziale_sett >= 50).slice(0, 6).forEach(r => sottosez.push(Object.assign({}, r, { tipo: "Potenziale" })));
    rs.slice().sort((a, b) => a.potenziale_sett - b.potenziale_sett).filter(x => x.potenziale_sett <= -50).slice(0, 6).forEach(r => sottosez.push(Object.assign({}, r, { tipo: "Punto di forza" })));
  }
  const opportunita = (ty, ly, regTy, regLy, mix, regMix, base) =>
    (ly && regLy) ? [n(ty - ly * regTy / regLy, 0), "vs LY regione"] : [n((mix - regMix) / 100 * base, 0), "vs quota regione"];
  function giudizio(spf, spfRif, opp, idx, cov, covRif, ft) {
    if (!ft) return ["Senza spazio", "Valutare uno spazio dedicato: vende senza ft assegnati"];
    const alto = spf >= spfRif * 1.05, basso = spf < spfRif * 0.95; let g, t;
    if (alto && opp < 0) { g = "Investire"; t = "Rende più della media per ft ma vende meno della regione: più spazio e più stock"; }
    else if (alto && (idx || 0) >= 105) { g = "Investire"; t = "Rende più della media per ft ed è stretto: dare spazio"; }
    else if (alto) { g = "Mantenere"; t = "Rende più della media ed è in linea con la regione: proteggere stock e posizione"; }
    else if (basso && opp < 0) { g = "Correggere"; t = "Rende meno della media e vende meno della regione: rivedere assortimento, presentazione e prezzi prima di dare spazio"; }
    else if (basso) { g = "Ridurre"; t = "Vende come la regione ma rende meno della media per ft: recuperare spazio"; }
    else if (opp < 0) { g = "Mantenere"; t = "Rende nella media ma vende meno della regione: spingere le sottosezioni sotto la regione"; }
    else { g = "Mantenere"; t = "Rende nella media ed è in linea con la regione"; }
    if (cov && covRif) {
      if (cov > covRif * 1.5) t += ". Copertura alta (" + pyRound(cov).toFixed(0) + " gg contro " + pyRound(covRif).toFixed(0) + "): ridurre lo stock";
      else if (cov < covRif * 0.8) t += ". Copertura bassa (" + pyRound(cov).toFixed(0) + " gg contro " + pyRound(covRif).toFixed(0) + "): rischio rotture, aumentare lo stock";
    }
    return [g, t];
  }
  const spfNeg = tot[41];
  for (const r of reparti) {
    const S = ss.get(Number(r.reparto)) || [];
    Object.assign(r, { ly: n(or0(S[13]), 0), regione_ty: n(S[16], 0), regione_ly: n(S[17], 0), regione_vs_ly_pct: n(S[18] - 100), copertura_gg: n(S[30]), copertura_rif_gg: n(S[31]) });
    [r.opportunita_eur, r.opportunita_metodo] = opportunita(S[12], S[13], S[16], S[17], r._mix, r._reg, tot[12]);
    r.stock_vs_rif_eur = n(r.vendite / 7 * (r.copertura_gg - r.copertura_rif_gg), 0);
    [r.giudizio, r.cosa_fare] = giudizio(r.vendite_per_ft, spfNeg, r.opportunita_eur, r.indice_spazio, r.copertura_gg, r.copertura_rif_gg, r.ft);
  }
  const depSpf = {}, depTy = {};
  reparti.forEach(r => { depSpf[r.reparto] = r.vendite_per_ft; depTy[r.reparto] = r.vendite; });
  for (const r of sezioni) {
    [r.opportunita_eur, r.opportunita_metodo] = opportunita(r.vendite, r.ly, r.regione_ty, r.regione_ly, r._mix, r._reg, depTy[r.reparto]);
    [r.giudizio, r.cosa_fare] = giudizio(r.vendite_per_ft || 0, depSpf[r.reparto], r.opportunita_eur, r.indice_spazio, r.copertura_gg, r.copertura_rif_gg, r.ft);
    if ((r.giudizio === "Investire" || r.giudizio === "Correggere") && r.sottosez_potenziale) r.cosa_fare += ". Lavorare su " + r.sottosez_potenziale;
  }
  const negOpp = reparti.filter(r => r.opportunita_eur < 0).reduce((s, r) => s + r.opportunita_eur, 0);
  const azioni = [];
  for (const rep of [...dep.keys()].sort((a, b) => a - b)) {
    const D = dep.get(rep), R = pad2(rep), nome = NOMI[rep] || "";
    const secs = sezioni.filter(r => r.reparto === R && r.ft > 0);
    let give = secs.filter(r => r.azione === "Dare spazio").sort((a, b) => b.ft_da_spostare - a.ft_da_spostare);
    let take = secs.filter(r => r.azione === "Togliere spazio").sort((a, b) => a.ft_da_spostare - b.ft_da_spostare);
    let fb = null;
    if (take.length && !give.length) {
      fb = "give";
      give = secs.filter(r => r.azione !== "Togliere spazio" && (r.vendite_per_ft || 0) > or0(D[39])).sort((a, b) => (b.vendite_per_ft || 0) - (a.vendite_per_ft || 0)).slice(0, 2);
    }
    if (give.length && !take.length) {
      fb = "take";
      take = secs.filter(r => r.azione !== "Dare spazio" && (r.vendite_per_ft || 0) < or0(D[39]) && r.ft >= 4).sort((a, b) => (a.vendite_per_ft || 0) - (b.vendite_per_ft || 0)).slice(0, 2);
    }
    if (give.length && take.length) {
      let need = {}, have = {};
      give.forEach(r => { need[r.sezione] = Math.max(r.ft_da_spostare, 0); });
      take.forEach(r => { have[r.sezione] = Math.max(-r.ft_da_spostare, 0); });
      if (!Object.values(need).some(v => v)) { need = {}; give.forEach(r => { need[r.sezione] = 1; }); }
      if (!Object.values(have).some(v => v)) { have = {}; take.forEach(r => { have[r.sezione] = r.ft * 0.25; }); }
      const sum = o => Object.values(o).reduce((s, v) => s + v, 0);
      const totFt = pyRound(fb === "give" ? sum(have) : fb === "take" ? sum(need) : Math.min(sum(need), sum(have)));
      const split = d => {
        const t = sum(d), out = {};
        Object.keys(d).forEach(k => { out[k] = Math.trunc(pyRound(d[k] / t * totFt)); });
        const k0 = Object.keys(d).reduce((m, k) => (d[k] > d[m] ? k : m), Object.keys(d)[0]);
        out[k0] += totFt - sum(out);
        const res = {}; Object.keys(out).forEach(k => { if (out[k] > 0) res[k] = out[k]; }); return res;
      };
      const da = split(have), a = split(need);
      if (totFt >= 2) {
        azioni.push({ reparto: R, nome_reparto: nome, tipo: "Spostare spazio", valore: totFt, unita: "ft",
          azione: "Togliere " + Object.entries(da).map(([k, v]) => v + " ft a " + k.slice(4)).join(", ") + " → darli a " + Object.entries(a).map(([k, v]) => k.slice(4) + " (+" + v + " ft)").join(", "),
          perche: give[0].sezione.slice(4) + " rende " + eur(give[0].vendite_per_ft) + " €/ft (trainata da " + give[0].sottosez_traino + "), " + take[0].sezione.slice(4) + " solo " + eur(take[0].vendite_per_ft) + " €/ft. Media reparto " + eur(D[39]) + " €/ft" });
      }
    }
    sezioni.filter(x => x.reparto === R && x.azione === "Senza spazio dedicato").forEach(r => azioni.push({ reparto: R, nome_reparto: nome, tipo: "Assortimento", valore: r.vendite, unita: "€/sett",
      azione: "Dare uno spazio dedicato a " + r.sezione.slice(4), perche: "vende " + eur(r.vendite) + " € a settimana senza ft assegnati" }));
    sottosez.filter(x => x.reparto === R && x.tipo === "Potenziale").slice(0, 2).forEach(r => {
      if (r.potenziale_sett < 200) return;
      azioni.push({ reparto: R, nome_reparto: nome, tipo: "Spingere vendite", valore: r.potenziale_sett, unita: "€/sett",
        azione: "Spingere " + strip(r.sottosezione.slice(4)) + " (" + r.sezione.slice(4) + "): stock, visibilità, posizione",
        perche: "pesa " + pyStr(r.quota_reparto_pct).replace(".", ",") + "% del reparto contro " + pyStr(r.quota_regione_pct).replace(".", ",") + "% in regione" });
    });
    sottosez.filter(x => x.reparto === R && x.tipo === "Punto di forza").slice(0, 1).forEach(r => azioni.push({ reparto: R, nome_reparto: nome, tipo: "Proteggere", valore: -r.potenziale_sett, unita: "€/sett",
      azione: "Proteggere " + strip(r.sottosezione.slice(4)) + ": mai in rottura di stock, tenerla in vista",
      perche: "pesa " + pyStr(r.quota_reparto_pct).replace(".", ",") + "% del reparto contro " + pyStr(r.quota_regione_pct).replace(".", ",") + "% in regione" }));
    if (D[24] && D[12] / D[24] < 0.75) azioni.push({ reparto: R, nome_reparto: nome, tipo: "Recuperare budget", valore: n(D[24] - D[12], 0), unita: "€/sett",
      azione: "Piano di recupero sul reparto " + nome + ": rivedere assortimento, stock e presentazione",
      perche: eur(D[12]) + " € venduti contro " + eur(D[24]) + " € di budget (" + ((D[12] / D[24] - 1) * 100).toFixed(1).replace(".", ",").replace("-", "−") + "%)" });
  }
  const ftNeg = tot[39];
  for (const r of reparti) {
    r.ft_in_linea_vendite = n(r.quota_vendite_pct / 100 * ftNeg, 0);
    r.ft_da_spostare = n(r.ft_in_linea_vendite - r.ft, 0);
    const i = r.indice_spazio || 0;
    r.azione = i >= 105 && r.ft_da_spostare >= 10 ? "Dare spazio" : i <= 95 && r.ft_da_spostare <= -10 ? "Togliere spazio" : "Mantenere";
  }
  const g = reparti.filter(r => r.azione === "Dare spazio").sort((a, b) => b.ft_da_spostare - a.ft_da_spostare);
  const t = reparti.filter(r => r.azione === "Togliere spazio").sort((a, b) => a.ft_da_spostare - b.ft_da_spostare);
  if (g.length && t.length) {
    const totFt = pyRound(Math.min(g.reduce((s, r) => s + r.ft_da_spostare, 0), -t.reduce((s, r) => s + r.ft_da_spostare, 0)));
    const split2 = list => {
      const tt = list.reduce((s, r) => s + Math.abs(r.ft_da_spostare), 0);
      const out = list.map(r => [r, Math.trunc(pyRound(Math.abs(r.ft_da_spostare) / tt * totFt))]);
      const diff = totFt - out.reduce((s, x) => s + x[1], 0); out[0][1] += diff; return out;
    };
    split2(t).forEach(([r, v]) => { r.ft_proposta = -v; });
    split2(g).forEach(([r, v]) => { r.ft_proposta = v; });
    azioni.push({ reparto: "00", nome_reparto: "Negozio", tipo: "Spazio tra reparti", valore: totFt, unita: "ft",
      azione: "Togliere " + t.map(r => (-r.ft_proposta) + " ft a " + r.nome).join(", ") + " → darli a " + g.map(r => r.nome + " (+" + r.ft_proposta + " ft)").join(", "),
      perche: g[0].nome + " rende " + eur(g[0].vendite_per_ft) + " €/ft, " + t[0].nome + " solo " + eur(t[0].vendite_per_ft) + " €/ft. Media negozio " + eur(tot[41]) + " €/ft. Da fare a passi: alcuni reparti (calze, intimo) rendono di più per natura" });
  }
  reparti.forEach(r => { if (r.ft_proposta === undefined) r.ft_proposta = 0; });
  const ordine = { "Spazio tra reparti": 0, "Recuperare budget": 0, "Spostare spazio": 1, "Dare spazio": 1, "Togliere spazio": 1, "Assortimento": 2, "Spingere vendite": 3, "Proteggere": 4 };
  azioni.forEach((a, i) => { a._i = i; });
  azioni.sort((a, b) => (ordine[a.tipo] - ordine[b.tipo]) || (b.valore - a.valore) || (a._i - b._i));
  azioni.forEach((a, i) => { a.n = i + 1; delete a._i; });
  const negozio = { settimana: SETT, week: WEEK, vendite: n(tot[12], 0), budget: n(tot[24], 0), vs_budget_pct: n((tot[12] / tot[24] - 1) * 100),
    ytd: n(tot[53], 0), ytd_budget: n(tot[64], 0), ytd_vs_budget_pct: n((tot[53] / tot[64] - 1) * 100),
    ft_totali: n(tot[39], 0), vendite_per_ft: n(tot[41]), opportunita_da_recuperare_eur: n(negOpp, 0),
    regione_ty: n(tot[16], 0), regione_ly: n(tot[17], 0), regione_vs_ly_pct: n(tot[18] - 100), ly: n(or0(tot[13]), 0),
    copertura_gg: n(tot[30]), copertura_rif_gg: n(tot[31]) };
  [...reparti, ...sezioni].forEach(r => { delete r._mix; delete r._reg; });
  return { negozio, reparti, sezioni, sottosez, azioni, nuovi, file: fileName || "", subCount: sub.length };
}

export function parseSas(buf, fileName) { return computeSas(readSasWorkbook(buf), fileName); }
