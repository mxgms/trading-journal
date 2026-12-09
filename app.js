/* Trading Journal
 * 1) Cria um projeto Supabase.
 * 2) Executa supabase/schema.sql no SQL Editor.
 * 3) Cola a Project URL e a chave publishable (ou anon legada) abaixo.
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
function monthTrades() {
  const ym = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}`;
  return trades.filter(t => t.trade_date.startsWith(ym));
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
  const today = toISODate(new Date());
  const byDate = new Map();
  monthTrades().forEach(t => {
    const arr = byDate.get(t.trade_date) || [];
    arr.push(t);
    byDate.set(t.trade_date, arr);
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
function renderStats() {
  const items = periodTrades();
  const total = dayTotal(items);
  const wins = items.filter(t => Number(t.gross_pnl) > 0).length;
  const losses = items.filter(t => Number(t.gross_pnl) < 0).length;
  const resolved = wins + losses;
  $("month-pnl").textContent = signedMoney(total);
  $("month-pnl").className = `stat-value ${pnlClass(total)}`;
  $("month-count").textContent = items.length;
  $("month-winrate").textContent = resolved ? `${(wins / resolved * 100).toFixed(1).replace(".", ",")}%` : "—";
  $("month-average").textContent = items.length ? signedMoney(total / items.length) : money(0);
  $("month-average").className = `stat-value ${pnlClass(items.length ? total / items.length : 0)}`;
  $("month-period").textContent = `${formatDateBR(periodStart)} a ${formatDateBR(periodEnd)}`;
}
function formatDateBR(iso) {
  return new Intl.DateTimeFormat("pt-BR").format(parseLocalDate(iso));
}
function renderCountBreakdown(rootId, counts, emptyText) {
  const root = $(rootId);
  const rows = [...counts.entries()].sort((a,b) => b[1] - a[1]);
  if (!rows.length) {
    root.innerHTML = `<p class="muted small">${emptyText}</p>`;
    return;
  }
  const max = rows[0][1];
  root.innerHTML = rows.map(([name, count]) =>
    `<div class="breakdown-row"><span class="breakdown-label">${escapeHTML(name)}</span><div class="bar-track"><div class="bar-fill" style="width:${count/max*100}%"></div></div><span class="breakdown-value">${count}</span></div>`
  ).join("");
}
function renderMoneyBreakdown(rootId, totals, emptyText) {
  const root = $(rootId);
  const rows = [...totals.entries()].sort((a,b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (!rows.length) {
    root.innerHTML = `<p class="muted small">${emptyText}</p>`;
    return;
  }
  const max = Math.max(...rows.map(([,v]) => Math.abs(v)), 0.01);
  root.innerHTML = rows.map(([name, value]) =>
    `<div class="breakdown-row"><span class="breakdown-label">${escapeHTML(name)}</span><div class="bar-track"><div class="bar-fill ${value < 0 ? "bar-negative" : ""}" style="width:${Math.max(3,Math.abs(value)/max*100)}%"></div></div><span class="breakdown-value ${pnlClass(value)}">${escapeHTML(signedMoney(value))}</span></div>`
  ).join("");
}
function renderBreakdowns() {
  const items = periodTrades();
  const mistakeCounts = new Map();
  const setupCounts = new Map();
  const emotionCounts = new Map();
  const directionCounts = new Map();
  const assetTotals = new Map();
  const setupTotals = new Map();
  items.forEach(t => {
    (t.mistakes || []).forEach(m => mistakeCounts.set(m, (mistakeCounts.get(m) || 0) + 1));
    setupCounts.set(t.setup, (setupCounts.get(t.setup) || 0) + 1);
    emotionCounts.set(t.emotion || "Não informado", (emotionCounts.get(t.emotion || "Não informado") || 0) + 1);
    directionCounts.set(t.direction, (directionCounts.get(t.direction) || 0) + 1);
    assetTotals.set(t.asset, (assetTotals.get(t.asset) || 0) + Number(t.gross_pnl));
    setupTotals.set(t.setup, (setupTotals.get(t.setup) || 0) + Number(t.gross_pnl));
  });
  renderCountBreakdown("mistakes-breakdown", mistakeCounts, "Nenhuma falha registrada no período.");
  renderCountBreakdown("setups-breakdown", setupCounts, "Nenhum setup registrado no período.");
  renderCountBreakdown("emotions-breakdown", emotionCounts, "Nenhum estado emocional registrado no período.");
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
    const emotion = t.emotion ? ` · ${escapeHTML(t.emotion)}` : "";
    const mistakes = (t.mistakes || []).length ? ` · ${escapeHTML(t.mistakes.join(", "))}` : "";
    const time = t.trade_time ? `${escapeHTML(t.trade_time.slice(0, 5))} · ` : "";
    return `<article class="trade-item">
      <div class="trade-item-main">
        <div class="trade-item-top">
          <span class="trade-asset">${escapeHTML(t.asset)}</span>
          <span class="pill ${t.direction === "Compra" ? "buy" : "sell"}">${escapeHTML(t.direction)}</span>
        </div>
        <div class="trade-setup">${escapeHTML(t.setup)}</div>
        <div class="trade-item-meta">${time}${escapeHTML(t.emotion || "Emoção não informada")}${mistakes}</div>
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
  const { data, error } = await db
    .from("trades")
    .select("id, trade_date, trade_time, asset, direction, setup, emotion, mistakes, gross_pnl, notes, created_at")
    .order("trade_date", { ascending: false });
  if (error) throw error;
  trades = data || [];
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
    "Estado emocional", "Falhas operacionais", "Resultado bruto (USD)",
    "Observações", "Criado em"
  ];
  const lines = [headers.map(csvCell).join(";"), ...rows.map(r => [
    r.id, r.data, r.horario, r.ativo, r.direcao, r.setup,
    r.estado_emocional, r.falhas_operacionais, r.resultado_bruto_usd,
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
  $("emotion-options").innerHTML = EMOTIONS.map((v, i) =>
    `<label class="choice"><input type="radio" name="emotion" value="${escapeHTML(v)}" ${i === 0 ? "" : ""}>${escapeHTML(v)}</label>`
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
    emotion,
    mistakes,
    gross_pnl: Number(Number(pnl).toFixed(2)),
    notes: $("trade-notes").value.trim() || null
  };
}

async function saveTrade(event) {
  event.preventDefault();
  const button = $("save-trade-btn");
  try {
    const payload = validateTrade();
    const id = $("trade-id").value;
    setBusy(button, true, "Salvando...");
    let result;
    if (id) {
      result = await db.from("trades").update(payload).eq("id", id).select().single();
    } else {
      result = await db.from("trades").insert({ ...payload, user_id: currentUser.id }).select().single();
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
  const id = $("trade-id").value;
  if (!id || !confirm("Excluir permanentemente este trade?")) return;
  const button = $("delete-trade-btn");
  setBusy(button, true, "Excluindo...");
  try {
    const { error } = await db.from("trades").delete().eq("id", id);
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
    periodStart = start;
    periodEnd = end;
    renderStats();
    renderBreakdowns();
  });
  $("period-current-month").addEventListener("click", () => {
    const now = new Date();
    $("period-start").value = toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
    $("period-end").value = toISODate(now);
    $("apply-period").click();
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
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const { data: { session }, error } = await db.auth.getSession();
  if (error) showToast(error.message, true);
  if (session?.user) showApp(session.user);
  db.auth.onAuthStateChange((_event, sessionNow) => {
    if (sessionNow?.user) {
      if (currentUser?.id !== sessionNow.user.id) showApp(sessionNow.user);
    } else {
      showLogin();
    }
  });
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
