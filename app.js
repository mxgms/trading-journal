/* Trading Journal
 * 1) Crie um projeto Supabase.
 * 2) Execute supabase/schema.sql no SQL Editor.
 * 3) Cole a Project URL e a chave publishable (ou anon legada) abaixo.
 * Nunca coloque service_role/secret key no navegador.
 */
const SUPABASE_URL = "https://idkhcusvwktztzkdycog.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Xin-QSjegzhqbC7CyqGGWg_-rbOjWlm";

const ASSETS = ["Nasdaq", "Oil", "Gold", "SP500"];
const DIRECTIONS = ["Compra", "Venda"];
const MISTAKES = [
  "Caçou trade", "Moveu stop", "Tamanho inadequado", "Sem plano",
  "Saída antecipada", "Saída tardia", "Direção errada", "Ignorou o sinal"
];
const EMOTIONS = [
  "Calmo", "Confiante", "Ansioso", "Medo de ficar de fora",
  "Vingança", "Frustrado", "Eufórico", "Incerto"
];
const SETUPS = [
  "Pullback em Linha Rápida", "Rompimento em Linha Lenta",
  "Ejeção", "Continuidade em Linha Lenta"
];
const COMPLIANCE_LEVELS = ["Integral", "Parcial", "Não cumprida"];

const $ = (id) => document.getElementById(id);
const configured = SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("COLE_AQUI") &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_ANON_KEY.includes("COLE_AQUI");

let db = null;
let currentUser = null;
let trades = [];
let selectedDate = toISODate(new Date());
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let authMode = "login";
let toastTimer = null;
let periodStart = toISODate(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
let periodEnd = toISODate(new Date());

function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function parseLocalDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function money(value) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value || 0));
}
function signedMoney(value) {
  const n = Number(value || 0);
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${money(Math.abs(n))}`;
}
function pnlClass(value) {
  return Number(value) > 0 ? "positive-text" : Number(value) < 0 ? "negative-text" : "";
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
}
function showToast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3600);
}
function setBusy(button, busy, label) {
  button.disabled = busy;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.textContent = label || "Aguarde...";
  } else if (button.dataset.originalText) {
    button.textContent = button.dataset.originalText;
    delete button.dataset.originalText;
  }
}
function dayTrades(date) {
  return trades.filter(t => t.trade_date === date)
    .sort((a, b) => (a.trade_time || "").localeCompare(b.trade_time || "") || a.created_at.localeCompare(b.created_at));
}
function dayTotal(items) {
  return items.reduce((sum, t) => sum + Number(t.gross_pnl), 0);
}

function renderCalendar() {
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  $("calendar-title").textContent = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(calendarMonth);
  const first = new Date(year, month, 1);
  const mondayOffset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - mondayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 41);

  const startIso = toISODate(start);
  const endIso = toISODate(end);
  const today = toISODate(new Date());

  const byDate = new Map();
  trades.forEach(t => {
    if (t.trade_date >= startIso && t.trade_date <= endIso) {
      const arr = byDate.get(t.trade_date) || [];
      arr.push(t);
      byDate.set(t.trade_date, arr);
    }
  });

  const grid = $("calendar-grid");
  grid.innerHTML = "";
  for (let i = 0; i < 42; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const iso = toISODate(date);
    const items = byDate.get(iso) || [];
    const total = dayTotal(items);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "calendar-day";
    if (date.getMonth() !== month) btn.classList.add("outside");
    if (iso === selectedDate) btn.classList.add("selected");
    if (iso === today) btn.classList.add("today");
    let result = "";
    if (items.length) {
      const cls = pnlClass(total);
      const label = total === 0 ? "$0" : `${total > 0 ? "+" : "−"}${money(Math.abs(total))}`;
      result = `<span class="day-result ${cls}">${escapeHTML(label)}</span>`;
    }
    btn.innerHTML = `<span class="day-number">${date.getDate()}</span>${result}`;
    btn.setAttribute("aria-label", `${iso}, ${items.length} trades, resultado ${money(total)}`);
    btn.addEventListener("click", () => {
      selectedDate = iso;
      if (date.getMonth() !== calendarMonth.getMonth()) calendarMonth = new Date(date.getFullYear(), date.getMonth(), 1);
      renderAll();
    });
    grid.appendChild(btn);
  }
}

function periodTrades() {
  return trades.filter(t => t.trade_date >= periodStart && t.trade_date <= periodEnd);
}

function calculateProfitMetrics(items) {
  const gains = items.filter(t => Number(t.gross_pnl) > 0).map(t => Number(t.gross_pnl));
  const losses = items.filter(t => Number(t.gross_pnl) < 0).map(t => Math.abs(Number(t.gross_pnl)));
  const grossProfit = gains.reduce((a, b) => a + b, 0);
  const grossLoss = losses.reduce((a, b) => a + b, 0);
  const profitFactor = grossLoss > 0 ? (grossProfit / grossLoss).toFixed(2).replace(".", ",") : (grossProfit > 0 ? "∞" : "—");
  const avgGain = gains.length ? grossProfit / gains.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const payoff = avgLoss > 0 ? (avgGain / avgLoss).toFixed(2).replace(".", ",") : (avgGain > 0 ? "∞" : "—");
  return { profitFactor, payoff, rawPf: grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? 99 : 0) };
}

function renderStats() {
  const items = periodTrades();
  const total = dayTotal(items);
  const wins = items.filter(t => Number(t.gross_pnl) > 0).length;
  const losses = items.filter(t => Number(t.gross_pnl) < 0).length;
  const resolved = wins + losses;
  const drawdown = calculateMaxDrawdown(items);
  const { profitFactor, payoff, rawPf } = calculateProfitMetrics(items);

  $("month-drawdown").textContent = drawdown > 0 ? `−${money(drawdown)}` : money(0);
  $("month-drawdown").className = `stat-value ${drawdown > 0 ? "negative-text" : ""}`;
  $("month-pnl").textContent = signedMoney(total);
  $("month-pnl").className = `stat-value ${pnlClass(total)}`;
  $("month-count").textContent = items.length;
  $("month-winrate").textContent = resolved ? `${(wins / resolved * 100).toFixed(1).replace(".", ",")}%` : "—";
  $("month-profit-factor").textContent = profitFactor;
  $("month-profit-factor").className = `stat-value ${profitFactor === "—" ? "" : rawPf >= 1 ? "positive-text" : "negative-text"}`;
  $("month-payoff").textContent = `Payoff médio: ${payoff}`;
  $("month-average").textContent = items.length ? signedMoney(total / items.length) : money(0);
  $("month-average").className = `stat-value ${pnlClass(items.length ? total / items.length : 0)}`;
  $("month-period").textContent = `${formatDateBR(periodStart)} a ${formatDateBR(periodEnd)}`;
  $("equity-period-label").textContent = `${formatDateBR(periodStart)} a ${formatDateBR(periodEnd)}`;
  renderEquityChart(items);
}

function chronologicalTrades(items) {
  return items.slice().sort((a, b) =>
    a.trade_date.localeCompare(b.trade_date) ||
    (a.trade_time || "").localeCompare(b.trade_time || "") ||
    (a.created_at || "").localeCompare(b.created_at || "")
  );
}

function equitySeries(items) {
  const ordered = chronologicalTrades(items);
  const dayStats = new Map();

  ordered.forEach(t => {
    const pnl = Number(t.gross_pnl || 0);
    const cur = dayStats.get(t.trade_date) || { total: 0, count: 0, seen: 0 };
    cur.total = Number((cur.total + pnl).toFixed(2));
    cur.count += 1;
    dayStats.set(t.trade_date, cur);
  });

  let cumulative = 0;
  return ordered.map(t => {
    const pnl = Number(t.gross_pnl || 0);
    cumulative += pnl;
    const stats = dayStats.get(t.trade_date);
    stats.seen += 1;
    return {
      date: t.trade_date,
      time: t.trade_time ? t.trade_time.slice(0, 5) : "",
      asset: t.asset,
      pnl,
      dayPnl: stats.total,
      dayIndex: stats.seen,
      dayCount: stats.count,
      value: Number(cumulative.toFixed(2))
    };
  });
}

function calculateMaxDrawdown(items) {
  let peak = 0;
  let maxDrawdown = 0;
  equitySeries(items).forEach(point => {
    peak = Math.max(peak, point.value);
    maxDrawdown = Math.max(maxDrawdown, peak - point.value);
  });
  return Number(maxDrawdown.toFixed(2));
}

function renderEquityChart(items) {
  const root = $("equity-chart");
  const series = equitySeries(items);
  if (!series.length) {
    root.innerHTML = '<div class="equity-empty">Registre operações no período para visualizar a curva financeira.</div>';
    return;
  }
  const values = [0, ...series.map(p => p.value)];
  let min = Math.min(...values), max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * 0.14;
  min -= pad; max += pad;
  const W = 1000, H = 250, left = 76, right = 20, top = 16, bottom = 34;
  const y = v => top + (max - v) * (H - top - bottom) / (max - min);
  const chartValues = [{ date: series[0].date, value: 0, isOrigin: true }, ...series];
  const chartX = i => left + (chartValues.length === 1 ? (W - left - right) / 2 : i * (W - left - right) / (chartValues.length - 1));
  const points = chartValues.map((p, i) => [chartX(i), y(p.value), p]);
  const path = points.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const area = `${path} L${points[points.length - 1][0].toFixed(1)},${y(0).toFixed(1)} L${points[0][0].toFixed(1)},${y(0).toFixed(1)} Z`;
  const ticks = 4;
  const grid = Array.from({ length: ticks + 1 }, (_, i) => {
    const value = max - i * (max - min) / ticks, yy = y(value);
    return `<line class="equity-gridline" x1="${left}" y1="${yy}" x2="${W - right}" y2="${yy}"/><text class="equity-axis" x="${left - 10}" y="${yy + 4}" text-anchor="end">${escapeHTML(money(value))}</text>`;
  }).join("");

  const circles = points.slice(1).map(([cx, cy], idx) =>
    `<circle class="equity-point" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" data-idx="${idx}"></circle>`
  ).join("");

  const startLabel = formatDateBR(series[0].date), endLabel = formatDateBR(series[series.length - 1].date);
  root.innerHTML = `<div id="equity-tooltip" class="equity-tooltip"></div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><defs><linearGradient id="equityFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#c9a45c" stop-opacity=".25"/><stop offset="100%" stop-color="#c9a45c" stop-opacity=".015"/></linearGradient></defs>${grid}<line class="equity-zero" x1="${left}" y1="${y(0)}" x2="${W - right}" y2="${y(0)}"/><path class="equity-area" d="${area}"/><path class="equity-line" d="${path}"/>${circles}<text class="equity-axis" x="${left}" y="${H - 8}">${escapeHTML(startLabel)}</text><text class="equity-axis" x="${W - right}" y="${H - 8}" text-anchor="end">${escapeHTML(endLabel)}</text></svg>`;

  const tooltip = $("equity-tooltip");
  root.querySelectorAll(".equity-point").forEach(circle => {
    circle.addEventListener("mouseenter", () => {
      const pt = series[Number(circle.dataset.idx)];
      if (!pt) return;
      const rect = circle.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      const seqLabel = pt.dayCount > 1 ? ` · Trade ${pt.dayIndex}/${pt.dayCount}` : "";
      const dayLine = pt.dayCount > 1
        ? `<br>Saldo do dia (${pt.dayCount} trades): <span class="${pnlClass(pt.dayPnl)}">${escapeHTML(signedMoney(pt.dayPnl))}</span>`
        : "";
      tooltip.innerHTML = `<strong>${escapeHTML(formatDateBR(pt.date))}${pt.time ? ` · ${escapeHTML(pt.time)}` : ""}</strong>${escapeHTML(seqLabel)} · ${escapeHTML(pt.asset)}<br>Operação: <span class="${pnlClass(pt.pnl)}">${escapeHTML(signedMoney(pt.pnl))}</span>${dayLine}<br>Acumulado: <strong>${escapeHTML(signedMoney(pt.value))}</strong>`;
      tooltip.style.left = `${rect.left - rootRect.left + rect.width / 2}px`;
      tooltip.style.top = `${rect.top - rootRect.top}px`;
      tooltip.classList.add("visible");
    });
    circle.addEventListener("mouseleave", () => tooltip.classList.remove("visible"));
  });
}

function formatDateBR(iso) {
  return new Intl.DateTimeFormat("pt-BR").format(parseLocalDate(iso));
}

function renderCountBreakdown(rootId, counts, emptyText) {
  const root = $(rootId);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (!rows.length) {
    root.innerHTML = `<p class="muted small">${emptyText}</p>`;
    return;
  }
  const max = rows[0][1];
  root.innerHTML = rows.map(([name, count]) =>
    `<div class="breakdown-row"><span class="breakdown-label">${escapeHTML(name)}</span><div class="bar-track"><div class="bar-fill" style="width:${count / max * 100}%"></div></div><span class="breakdown-value">${count}</span></div>`
  ).join("");
}

function renderImpactBreakdown(rootId, statsMap, emptyText) {
  const root = $(rootId);
  const rows = [...statsMap.entries()].sort((a, b) => b[1].count - a[1].count || Math.abs(b[1].pnl) - Math.abs(a[1].pnl));
  if (!rows.length) {
    root.innerHTML = `<p class="muted small">${emptyText}</p>`;
    return;
  }
  const max = rows[0][1].count;
  root.innerHTML = rows.map(([name, data]) =>
    `<div class="breakdown-row"><span class="breakdown-label">${escapeHTML(name)}</span><div class="bar-track"><div class="bar-fill ${data.pnl < 0 ? "bar-negative" : ""}" style="width:${data.count / max * 100}%"></div></div><span class="breakdown-value">${data.count}x · <span class="${pnlClass(data.pnl)}">${escapeHTML(signedMoney(data.pnl))}</span></span></div>`
  ).join("");
}

function renderMoneyBreakdown(rootId, totals, emptyText) {
  const root = $(rootId);
  const rows = [...totals.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (!rows.length) {
    root.innerHTML = `<p class="muted small">${emptyText}</p>`;
    return;
  }
  const max = Math.max(...rows.map(([, v]) => Math.abs(v)), 0.01);
  root.innerHTML = rows.map(([name, value]) =>
    `<div class="breakdown-row"><span class="breakdown-label">${escapeHTML(name)}</span><div class="bar-track"><div class="bar-fill ${value < 0 ? "bar-negative" : ""}" style="width:${Math.max(3, Math.abs(value) / max * 100)}%"></div></div><span class="breakdown-value ${pnlClass(value)}">${escapeHTML(signedMoney(value))}</span></div>`
  ).join("");
}

function renderComplianceBreakdown(items) {
  const root = $("compliance-breakdown");
  if (!items.length) {
    root.innerHTML = '<p class="muted small">Nenhuma operação registrada no período.</p>';
    return;
  }
  const map = new Map(COMPLIANCE_LEVELS.map(level => [level, { count: 0, wins: 0, losses: 0, pnl: 0 }]));
  items.forEach(t => {
    const key = COMPLIANCE_LEVELS.includes(t.compliance) ? t.compliance : "Não cumprida";
    const entry = map.get(key);
    const pnl = Number(t.gross_pnl || 0);
    entry.count += 1;
    entry.pnl += pnl;
    if (pnl > 0) entry.wins += 1;
    if (pnl < 0) entry.losses += 1;
  });

  root.innerHTML = `<div class="compliance-cards">${COMPLIANCE_LEVELS.map(level => {
    const d = map.get(level);
    const resolved = d.wins + d.losses;
    const winrate = resolved ? `${(d.wins / resolved * 100).toFixed(0)}% acerto` : "Sem trades";
    return `<div class="compliance-card">
      <div class="compliance-card-top"><span>${escapeHTML(level)}</span><span>${d.count} ${d.count === 1 ? "trade" : "trades"}</span></div>
      <div class="compliance-card-pnl ${pnlClass(d.pnl)}">${escapeHTML(signedMoney(d.pnl))}</div>
      <div class="compliance-card-meta">${escapeHTML(winrate)}</div>
    </div>`;
  }).join("")}</div>`;
}

function renderBreakdowns() {
  const items = periodTrades();
  const mistakeImpact = new Map();
  const emotionImpact = new Map();
  const setupCounts = new Map();
  const directionCounts = new Map();
  const assetTotals = new Map();
  const setupTotals = new Map();

  items.forEach(t => {
    const pnl = Number(t.gross_pnl || 0);
    (t.mistakes || []).forEach(m => {
      const cur = mistakeImpact.get(m) || { count: 0, pnl: 0 };
      cur.count += 1;
      cur.pnl += pnl;
      mistakeImpact.set(m, cur);
    });
    const emoKey = t.emotion || "Não informado";
    const emoCur = emotionImpact.get(emoKey) || { count: 0, pnl: 0 };
    emoCur.count += 1;
    emoCur.pnl += pnl;
    emotionImpact.set(emoKey, emoCur);

    setupCounts.set(t.setup, (setupCounts.get(t.setup) || 0) + 1);
    directionCounts.set(t.direction, (directionCounts.get(t.direction) || 0) + 1);
    assetTotals.set(t.asset, (assetTotals.get(t.asset) || 0) + pnl);
    setupTotals.set(t.setup, (setupTotals.get(t.setup) || 0) + pnl);
  });

  renderComplianceBreakdown(items);
  renderImpactBreakdown("mistakes-breakdown", mistakeImpact, "Nenhuma falha registrada no período.");
  renderImpactBreakdown("emotions-breakdown", emotionImpact, "Nenhum estado emocional registrado no período.");
  renderCountBreakdown("setups-breakdown", setupCounts, "Nenhum setup registrado no período.");
  renderCountBreakdown("directions-breakdown", directionCounts, "Nenhuma operação registrada no período.");
  renderMoneyBreakdown("assets-breakdown", assetTotals, "Nenhuma operação registrada no período.");
  renderMoneyBreakdown("setup-results-breakdown", setupTotals, "Nenhum resultado por setup no período.");
}

function renderDay() {
  const date = parseLocalDate(selectedDate);
  $("selected-date-title").textContent = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric" }).format(date);
  const items = dayTrades(selectedDate);
  const total = dayTotal(items);
  $("day-pnl").textContent = signedMoney(total);
  $("day-pnl").className = `day-pnl ${pnlClass(total)}`;
  $("day-count").textContent = items.length;
  const list = $("day-trades");
  if (!items.length) {
    list.innerHTML = `<div class="empty-state">Nenhuma operação registrada nesta data.<br>Use “＋ Trade” para adicionar uma operação.</div>`;
    return;
  }
  list.innerHTML = items.map(t => {
    const mistakes = (t.mistakes || []).length ? ` · ${escapeHTML(t.mistakes.join(", "))}` : "";
    const compliance = t.compliance ? ` · Plano: ${escapeHTML(t.compliance)}` : " · Plano: não informado";
    const time = t.trade_time ? `${escapeHTML(t.trade_time.slice(0, 5))} · ` : "";
    return `<article class="trade-item">
      <div class="trade-item-main">
        <div class="trade-item-top">
          <span class="trade-asset">${escapeHTML(t.asset)}</span>
          <span class="pill ${t.direction === "Compra" ? "buy" : "sell"}">${escapeHTML(t.direction)}</span>
        </div>
        <div class="trade-setup">${escapeHTML(t.setup)}</div>
        <div class="trade-item-meta">${time}${escapeHTML(t.emotion || "Emoção não informada")}${compliance}${mistakes}</div>
      </div>
      <div>
        <div class="trade-item-result ${pnlClass(t.gross_pnl)}">${signedMoney(t.gross_pnl)}</div>
        <button class="trade-edit" type="button" data-edit="${escapeHTML(t.id)}">Editar</button>
      </div>
    </article>`;
  }).join("");
  list.querySelectorAll("[data-edit]").forEach(btn => btn.addEventListener("click", () => openTradeDialog(btn.dataset.edit)));
}

function renderAll() {
  renderCalendar();
  renderStats();
  renderDay();
  renderBreakdowns();
}

async function loadTrades() {
  const PAGE_SIZE = 1000;
  const allTrades = [];
  let from = 0;

  while (true) {
    const { data, error } = await db
      .from("trades")
      .select("id, trade_date, trade_time, asset, direction, setup, emotion, mistakes, compliance, gross_pnl, notes, created_at")
      .order("trade_date", { ascending: false })
      .order("trade_time", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || !data.length) break;

    allTrades.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  trades = allTrades;
  renderAll();
}

function csvCell(value) {
  const text = Array.isArray(value) ? value.join(" | ") : (value ?? "");
  return `"${String(text).replace(/"/g, '""')}"`;
}
function exportRows() {
  return periodTrades().slice().sort((a, b) =>
    a.trade_date.localeCompare(b.trade_date) || (a.trade_time || "").localeCompare(b.trade_time || "")
  ).map(t => ({
    id: t.id,
    data: t.trade_date,
    horario: t.trade_time || "",
    ativo: t.asset,
    direcao: t.direction,
    setup: t.setup,
    estado_emocional: t.emotion || "",
    falhas_operacionais: t.mistakes || [],
    conformidade_plano: t.compliance || "Não informado",
    resultado_bruto_usd: Number(t.gross_pnl),
    observacoes: t.notes || "",
    criado_em: t.created_at || ""
  }));
}
function downloadBlob(content, mimeType, filename) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportTradesCSV() {
  const rows = exportRows();
  const headers = [
    "ID", "Data", "Horário", "Ativo", "Direção", "Setup",
    "Estado emocional", "Falhas operacionais", "Conformidade com o plano", "Resultado bruto (USD)",
    "Observações", "Criado em"
  ];
  const lines = [headers.map(csvCell).join(";"), ...rows.map(r => [
    r.id, r.data, r.horario, r.ativo, r.direcao, r.setup,
    r.estado_emocional, r.falhas_operacionais, r.conformidade_plano, r.resultado_bruto_usd,
    r.observacoes, r.criado_em
  ].map(csvCell).join(";"))];
  const csv = "\uFEFF" + lines.join("\r\n");
  const suffix = `${periodStart}_${periodEnd}`;
  downloadBlob(csv, "text/csv;charset=utf-8", `momentum-trades_${suffix}.csv`);
  showToast(`${rows.length} operações exportadas em CSV.`);
}
function exportTradesJSON() {
  const rows = exportRows();
  const payload = {
    sistema: "Momentum Trading — Diário operacional",
    exportado_em: new Date().toISOString(),
    periodo: { data_inicial: periodStart, data_final: periodEnd },
    quantidade_de_trades: rows.length,
    trades: rows
  };
  const suffix = `${periodStart}_${periodEnd}`;
  downloadBlob(JSON.stringify(payload, null, 2), "application/json;charset=utf-8", `momentum-trades_${suffix}.json`);
  showToast(`${rows.length} operações exportadas em JSON.`);
}

function renderChoices() {
  $("emotion-options").innerHTML = EMOTIONS.map(v =>
    `<label class="choice"><input type="radio" name="emotion" value="${escapeHTML(v)}">${escapeHTML(v)}</label>`
  ).join("");
  $("mistake-options").innerHTML = MISTAKES.map(v =>
    `<label class="choice"><input type="checkbox" name="mistakes" value="${escapeHTML(v)}">${escapeHTML(v)}</label>`
  ).join("");
}
function getSelectedEmotion() {
  return document.querySelector('input[name="emotion"]:checked')?.value || null;
}
function setSelectedEmotion(value) {
  document.querySelectorAll('input[name="emotion"]').forEach(input => { input.checked = input.value === value; });
}
function getSelectedMistakes() {
  return [...document.querySelectorAll('input[name="mistakes"]:checked')].map(input => input.value);
}
function setSelectedMistakes(values) {
  const selected = new Set(values || []);
  document.querySelectorAll('input[name="mistakes"]').forEach(input => { input.checked = selected.has(input.value); });
}
function resetTradeForm() {
  $("trade-form").reset();
  $("trade-id").value = "";
  $("trade-date").value = selectedDate;
  $("dialog-title").textContent = "Novo trade";
  $("delete-trade-btn").hidden = true;
  $("save-trade-btn").textContent = "Salvar trade";
  setSelectedEmotion(null);
  setSelectedMistakes([]);
}
function openTradeDialog(id = null) {
  resetTradeForm();
  if (id) {
    const t = trades.find(item => item.id === id);
    if (!t) return;
    $("trade-id").value = t.id;
    $("trade-date").value = t.trade_date;
    $("trade-time").value = t.trade_time || "";
    $("trade-asset").value = t.asset;
    $("trade-direction").value = t.direction;
    $("trade-setup").value = t.setup;
    $("trade-compliance").value = t.compliance || "";
    $("trade-pnl").value = t.gross_pnl;
    $("trade-notes").value = t.notes || "";
    setSelectedEmotion(t.emotion);
    setSelectedMistakes(t.mistakes);
    $("dialog-title").textContent = "Editar trade";
    $("delete-trade-btn").hidden = false;
    $("save-trade-btn").textContent = "Salvar alterações";
  }
  $("trade-dialog").showModal();
}
function closeTradeDialog() {
  $("trade-dialog").close();
}
function validateTrade() {
  const date = $("trade-date").value;
  const pnl = $("trade-pnl").value;
  if (!date) throw new Error("Informe a data da operação.");
  if (!ASSETS.includes($("trade-asset").value)) throw new Error("Selecione um ativo válido.");
  if (!DIRECTIONS.includes($("trade-direction").value)) throw new Error("Selecione a direção.");
  if (!SETUPS.includes($("trade-setup").value)) throw new Error("Selecione um setup válido.");
  const compliance = $("trade-compliance").value;
  if (!COMPLIANCE_LEVELS.includes(compliance)) throw new Error("Informe a conformidade com o plano operacional.");
  if (pnl === "" || !Number.isFinite(Number(pnl))) throw new Error("Informe um resultado financeiro válido.");
  if (Math.abs(Number(pnl)) > 100000000) throw new Error("O valor informado excede o limite permitido.");
  const emotion = getSelectedEmotion();
  if (!emotion || !EMOTIONS.includes(emotion)) throw new Error("Selecione o estado emocional predominante.");
  const mistakes = getSelectedMistakes();
  if (mistakes.some(v => !MISTAKES.includes(v))) throw new Error("Há uma falha operacional inválida.");
  return {
    trade_date: date,
    trade_time: $("trade-time").value || null,
    asset: $("trade-asset").value,
    direction: $("trade-direction").value,
    setup: $("trade-setup").value,
    compliance,
    emotion,
    mistakes,
    gross_pnl: Number(Number(pnl).toFixed(2)),
    notes: $("trade-notes").value.trim() || null
  };
}

async function saveTrade(event) {
  event.preventDefault();
  if (!currentUser?.id) return showToast("Sessão expirada. Faça login novamente.", true);
  const button = $("save-trade-btn");
  try {
    const payload = validateTrade();
    const id = $("trade-id").value;
    setBusy(button, true, "Salvando...");
    let result;
    if (id) {
      result = await db
        .from("trades")
        .update(payload)
        .eq("id", id)
        .eq("user_id", currentUser.id)
        .select()
        .single();
    } else {
      result = await db
        .from("trades")
        .insert({ ...payload, user_id: currentUser.id })
        .select()
        .single();
    }
    if (result.error) throw result.error;
    selectedDate = payload.trade_date;
    calendarMonth = new Date(parseLocalDate(selectedDate).getFullYear(), parseLocalDate(selectedDate).getMonth(), 1);
    closeTradeDialog();
    await loadTrades();
    showToast(id ? "Trade atualizado." : "Trade registrado.");
  } catch (error) {
    showToast(error.message || "Não foi possível salvar o trade.", true);
  } finally {
    setBusy(button, false);
  }
}
async function deleteTrade() {
  if (!currentUser?.id) return showToast("Sessão expirada. Faça login novamente.", true);
  const id = $("trade-id").value;
  if (!id || !confirm("Excluir permanentemente este trade?")) return;
  const button = $("delete-trade-btn");
  setBusy(button, true, "Excluindo...");
  try {
    const { error } = await db
      .from("trades")
      .delete()
      .eq("id", id)
      .eq("user_id", currentUser.id);
    if (error) throw error;
    closeTradeDialog();
    await loadTrades();
    showToast("Trade excluído.");
  } catch (error) {
    showToast(error.message || "Não foi possível excluir o trade.", true);
  } finally {
    setBusy(button, false);
  }
}

function setQuickPeriod(startIso, endIso) {
  $("period-start").value = startIso;
  $("period-end").value = endIso;
  periodStart = startIso;
  periodEnd = endIso;
  renderStats();
  renderBreakdowns();
}

function showAuth(mode) {
  authMode = mode;
  $("login-tab").classList.toggle("active", mode === "login");
  $("signup-tab").classList.toggle("active", mode === "signup");
  $("login-tab").setAttribute("aria-selected", String(mode === "login"));
  $("signup-tab").setAttribute("aria-selected", String(mode === "signup"));
  $("auth-submit").textContent = mode === "login" ? "Entrar" : "Criar conta";
  $("auth-password").autocomplete = mode === "login" ? "current-password" : "new-password";
  $("auth-name-field").hidden = mode !== "signup";
  $("auth-name").required = mode === "signup";
  $("auth-hint").textContent = mode === "login"
    ? "Seus registros são privados e vinculados à sua conta."
    : "Use um e-mail válido. A confirmação pode ser solicitada pelo Supabase.";
}
async function handleAuth(event) {
  event.preventDefault();
  if (!configured) return showToast("Configure o Supabase em app.js antes de autenticar.", true);
  if (!db) return showToast("Serviço de autenticação indisponível. Recarregue a página.", true);
  const button = $("auth-submit");
  setBusy(button, true);
  try {
    const email = $("auth-email").value.trim();
    const password = $("auth-password").value;
    if (authMode === "signup") {
      const fullName = $("auth-name").value.trim();
      if (!fullName) throw new Error("Informe seu nome.");
      const { data, error } = await db.auth.signUp({
        email, password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: "https://mxgms.github.io/trading-journal/"
        }
      });
      if (error) throw error;
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error("Este e-mail já está cadastrado. Use a aba Entrar.");
      }
      if (!data.session) {
        showToast("Conta criada. Verifique seu e-mail para confirmar o cadastro.");
      } else {
        showToast("Conta criada com sucesso.");
      }
    } else {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    showToast(error.message || "Falha na autenticação.", true);
  } finally {
    setBusy(button, false);
  }
}
async function logout() {
  if (!db) return showLogin();
  const { error } = await db.auth.signOut();
  if (error) showToast(error.message, true);
}
function showApp(user) {
  currentUser = user;
  $("auth-view").hidden = true;
  $("app-view").hidden = false;
  const fullName = user.user_metadata?.full_name || user.user_metadata?.name || (user.email || "Trader").split("@")[0];
  $("user-email").textContent = fullName;
  $("page-title").textContent = `Diário operacional - Momentum Trading - ${fullName}`;
  setTimeout(() => loadTrades().catch(error => showToast(error.message || "Erro ao carregar operações.", true)), 0);
}
function showLogin() {
  currentUser = null;
  trades = [];
  $("app-view").hidden = true;
  $("auth-view").hidden = false;
}

function bindEvents() {
  $("login-tab").addEventListener("click", () => showAuth("login"));
  $("signup-tab").addEventListener("click", () => showAuth("signup"));
  $("auth-form").addEventListener("submit", handleAuth);
  $("export-csv").addEventListener("click", exportTradesCSV);
  $("export-json").addEventListener("click", exportTradesJSON);
  $("apply-period").addEventListener("click", () => {
    const start = $("period-start").value;
    const end = $("period-end").value;
    if (!start || !end) return showToast("Selecione as duas datas do período.", true);
    if (start > end) return showToast("A data inicial não pode ser posterior à data final.", true);
    setQuickPeriod(start, end);
  });
  $("period-current-week").addEventListener("click", () => {
    const now = new Date();
    const mondayOffset = (now.getDay() + 6) % 7;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);
    setQuickPeriod(toISODate(monday), toISODate(now));
  });
  $("period-current-month").addEventListener("click", () => {
    const now = new Date();
    setQuickPeriod(toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), toISODate(now));
  });
  $("period-last-30").addEventListener("click", () => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    setQuickPeriod(toISODate(start), toISODate(now));
  });
  $("period-current-year").addEventListener("click", () => {
    const now = new Date();
    setQuickPeriod(toISODate(new Date(now.getFullYear(), 0, 1)), toISODate(now));
  });
  $("logout-btn").addEventListener("click", logout);
  $("new-trade-btn").addEventListener("click", () => openTradeDialog());
  $("add-day-trade-btn").addEventListener("click", () => openTradeDialog());
  $("prev-month").addEventListener("click", () => {
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
    selectedDate = toISODate(calendarMonth);
    renderAll();
  });
  $("next-month").addEventListener("click", () => {
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
    selectedDate = toISODate(calendarMonth);
    renderAll();
  });
  $("today-btn").addEventListener("click", () => {
    const now = new Date();
    calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    selectedDate = toISODate(now);
    renderAll();
  });
  $("close-dialog").addEventListener("click", closeTradeDialog);
  $("cancel-trade-btn").addEventListener("click", closeTradeDialog);
  $("trade-form").addEventListener("submit", saveTrade);
  $("delete-trade-btn").addEventListener("click", deleteTrade);
  $("trade-dialog").addEventListener("click", (event) => {
    if (event.target === $("trade-dialog")) closeTradeDialog();
  });
}

async function init() {
  bindEvents();
  renderChoices();
  $("period-start").value = periodStart;
  $("period-end").value = periodEnd;
  $("auth-name-field").hidden = true;

  if (!configured) {
    $("config-warning").hidden = false;
    $("auth-submit").disabled = true;
    return;
  }

  if (!window.supabase?.createClient) {
    $("auth-submit").disabled = true;
    showToast("Falha ao carregar o cliente do banco de dados. Verifique sua conexão e recarregue a página.", true);
    return;
  }

  try {
    db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data: { session }, error } = await db.auth.getSession();
    if (error) throw error;
    if (session?.user) showApp(session.user);
    db.auth.onAuthStateChange((_event, sessionNow) => {
      if (sessionNow?.user) {
        if (currentUser?.id !== sessionNow.user.id) showApp(sessionNow.user);
      } else {
        showLogin();
      }
    });
  } catch (error) {
    showLogin();
    showToast(error.message || "Erro ao iniciar a aplicação.", true);
  }
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
