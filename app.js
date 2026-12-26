'use strict';
/* ==========================================================
   Meu mês — lógica do app
   1. Utilidades  2. Avisos  3. Dados  4. Cálculos do mês
   5. Telas  6. Lançamentos  7. Dívidas  8. Limites  9. Backup/início
   ========================================================== */

/* 1. Utilidades ------------------------------------------- */
const KEY = 'meu-mes-v1';
const $ = s => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const today = () => new Date().toLocaleDateString('sv-SE');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Remove emojis e símbolos decorativos de nomes digitados ou vindos de dados antigos
const semEmoji = s => String(s).replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '').replace(/\s+/g, ' ').trim();
const ymOf = d => d.slice(0, 7);
const fmtDay = d => d.slice(8) + '/' + d.slice(5, 7);
const parts = m => m.split('-').map(Number);
const addMonths = (m, n) => { const [y, mo] = parts(m); const d = new Date(y, mo - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const monthDiff = (a, b) => { const [ya, ma] = parts(a), [yb, mb] = parts(b); return (yb - ya) * 12 + (mb - ma); };
const dateIn = (m, day) => { const [y, mo] = parts(m); return m + '-' + String(Math.min(day, new Date(y, mo, 0).getDate())).padStart(2, '0'); };
const monthShort = m => { const [y, mo] = parts(m); return new Date(y, mo - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', ''); };
const vibrar = () => { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} };

// Valores em reais: ponto nos milhares e vírgula nos centavos
const parseMoney = s => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
const fmtMoney = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function maskMoney(el) {
  el.addEventListener('keydown', e => {
    if (e.key === '.' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (!el.value.includes(',') && el.value) el.value += ',';
    }
  });
  el.addEventListener('input', () => {
    const v = el.value.replace(/[^\d,]/g, '');
    const i = v.indexOf(',');
    const int = (i >= 0 ? v.slice(0, i) : v).replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const dec = i >= 0 ? v.slice(i + 1).replace(/,/g, '').slice(0, 2) : null;
    el.value = dec === null ? int : (int || '0') + ',' + dec;
  });
}
document.querySelectorAll('.money').forEach(maskMoney);

/* 2. Avisos e confirmações (SweetAlert2) ------------------- */
const S = Swal.mixin({ heightAuto: false });
const aviso = (title, text, icon = 'error') => S.fire({ title, text, icon, confirmButtonText: 'Ok' });
const confirmar = (title, text, ok, perigo) => S.fire({
  title, text, icon: 'warning', showCancelButton: true, confirmButtonText: ok, cancelButtonText: 'Cancelar',
  reverseButtons: true, focusCancel: true, customClass: perigo ? { confirmButton: 'perigo' } : {}
}).then(r => r.isConfirmed);
const toast = (title, icon = 'success') => S.fire({ toast: true, position: 'top', icon, title, showConfirmButton: false, timer: icon === 'warning' ? 3500 : 2000, timerProgressBar: true });
// O <dialog> modal fica acima de tudo: fecha antes de abrir o aviso e reabre depois
async function avisoNoDialog(dlg, title, text, focusSel) {
  dlg.close(); await aviso(title, text, 'warning'); dlg.showModal(); $(focusSel).focus();
}

/* 3. Dados -------------------------------------------------- */
const CATS_OUT = ['Moradia', 'Mercado', 'Restaurantes', 'Transporte', 'Saúde', 'Educação', 'Lazer', 'Contas e assinaturas', 'Compras', 'Outros'];
const CATS_IN = ['Salário', 'Renda extra', 'Outros'];
const DEF_CAT = 'Outros';
const CAT_DEBT = 'Dívidas';

const fresh = () => ({ v: 2, tx: [], debts: [], recurring: [], skip: [], budgets: {}, cats: { out: [...CATS_OUT], in: [...CATS_IN] } });

// Aceita dados novos e também os de versões antigas (backup incluso)
function normalize(d) {
  if (!d || !Array.isArray(d.tx) || !Array.isArray(d.debts)) return fresh();
  const s = fresh(), cm = ymOf(today());
  s.tx = d.tx.map(t => ({ paid: true, ...t, cat: semEmoji(t.cat || DEF_CAT) || DEF_CAT }));
  s.debts = d.debts.map(x => {
    if (x.start) return { ...x, paidIdx: Array.isArray(x.paidIdx) ? x.paidIdx : [] };
    const p = Math.min(x.n, Math.max(0, x.paid | 0)); // formato antigo: contador de parcelas pagas
    return { id: x.id, name: x.name, total: x.total, n: x.n, start: addMonths(cm, -p), paidIdx: Array.from({ length: p }, (_, i) => i) };
  });
  if (Array.isArray(d.recurring)) s.recurring = d.recurring.map(r => ({ ...r, cat: semEmoji(r.cat || DEF_CAT) || DEF_CAT }));
  if (Array.isArray(d.skip)) s.skip = d.skip;
  if (d.budgets && typeof d.budgets === 'object') {
    for (const [k, v] of Object.entries(d.budgets)) { const c = semEmoji(k); if (c) s.budgets[c] = Math.max(s.budgets[c] || 0, v); }
  }
  if (d.cats && Array.isArray(d.cats.out) && Array.isArray(d.cats.in)) {
    const limpa = l => [...new Set(l.map(semEmoji).filter(Boolean))];
    s.cats = { out: limpa(d.cats.out), in: limpa(d.cats.in) };
    if (!s.cats.out.length) s.cats.out = [...CATS_OUT];
    if (!s.cats.in.length) s.cats.in = [...CATS_IN];
  }
  return s;
}
function load() { try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return fresh(); } }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch (e) {
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    aviso('Não foi possível salvar', 'Baixe um backup e libere espaço no navegador.');
    return false;
  }
}

let state = load();
let month = ymOf(today());
let tab = 'mes';
let convertTxId = null;   // lançamento que está sendo movido para Dívidas
let paidTouched = false;  // o usuário mexeu no "Já está paga"?
let lastCat = DEF_CAT;

/* 4. Cálculos do mês ---------------------------------------- */
const parcela = d => d.total / d.n;

// Cria os lançamentos das contas fixas do mês que ainda não existem
function materialize(m) {
  const cm = ymOf(today());
  if (m > addMonths(cm, 12)) return;
  let changed = false;
  for (const r of state.recurring) {
    if (m < r.start || (r.end && m > r.end)) continue;
    if (state.skip.includes(r.id + '|' + m)) continue;
    if (state.tx.some(t => t.recId === r.id && t.rm === m)) continue;
    state.tx.push({ id: uid(), type: r.type, desc: r.desc, value: r.value, cat: r.cat, date: dateIn(m, r.day), paid: m < cm, recId: r.id, rm: m });
    changed = true;
  }
  if (changed) save();
}

function monthData(m) {
  materialize(m);
  const items = state.tx.filter(t => t.date.startsWith(m));
  const parcels = [];
  for (const d of state.debts) {
    const idx = monthDiff(d.start, m);
    if (idx >= 0 && idx < d.n) parcels.push({ d, idx, value: parcela(d), paid: d.paidIdx.includes(idx) });
  }
  const ent = items.filter(t => t.type === 'in').reduce((s, t) => s + t.value, 0);
  const saiTx = items.filter(t => t.type === 'out').reduce((s, t) => s + t.value, 0);
  const parc = parcels.reduce((s, p) => s + p.value, 0);
  return { items, parcels, ent, saiTx, parc, sai: saiTx + parc, sobra: ent - saiTx - parc };
}

function status(t) {
  if (t.type === 'in') return null;
  if (t.paid) return { txt: 'Paga', cls: 'ok' };
  const td = today();
  if (t.date < td) return { txt: 'Atrasada', cls: 'late' };
  if (t.date === td) return { txt: 'Vence hoje', cls: 'today' };
  return { txt: 'Vence ' + fmtDay(t.date), cls: '' };
}

/* 5. Telas ---------------------------------------------------- */
const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const chkBtn = (attr, on, label) => `<button class="chk${on ? ' on' : ''}" ${attr} aria-pressed="${on}" aria-label="${label}">${ICON_CHECK}</button>`;

function txRow(t) {
  const out = t.type === 'out', st = status(t);
  const lead = out ? chkBtn(`data-chk-tx="${t.id}"`, t.paid, t.paid ? 'Desmarcar como paga' : 'Marcar como paga') : '<span class="dot" aria-hidden="true">+</span>';
  return `<li class="item${out && t.paid ? ' is-paid' : ''}">${lead}
    <button class="main" data-tx="${t.id}"><b>${esc(t.desc)}</b>
      <small>${esc(t.cat)} · ${fmtDay(t.date)}${t.recId ? ' · fixa' : ''}${st ? ` · <span class="st ${st.cls}">${st.txt}</span>` : ''}</small></button>
    <span class="val ${out ? 'neg' : 'pos'}">${out ? '−' : '+'} ${brl(t.value)}</span></li>`;
}

function parcelRow(p) {
  return `<li class="item is-debt${p.paid ? ' is-paid' : ''}">${chkBtn(`data-chk-debt="${p.d.id}|${p.idx}"`, p.paid, p.paid ? 'Desmarcar parcela paga' : 'Marcar parcela como paga')}
    <button class="main" data-debt="${p.d.id}"><b>${esc(p.d.name)}</b>
      <small>${CAT_DEBT} · parcela ${p.idx + 1} de ${p.d.n} · <span class="st ${p.paid ? 'ok' : ''}">${p.paid ? 'Paga' : 'Pendente'}</span></small></button>
    <span class="val neg">− ${brl(p.value)}</span></li>`;
}

function debtCard(d) {
  const idx = monthDiff(d.start, month), inRange = idx >= 0 && idx < d.n;
  const done = d.paidIdx.length, pct = Math.min(100, Math.round(done / d.n * 100));
  const falta = Math.max(0, d.n - done) * parcela(d);
  const info = inRange ? `Parcela ${idx + 1} de ${d.n} neste mês · ${brl(parcela(d))}`
    : idx < 0 ? `Começa em ${monthShort(d.start)}` : `Última parcela em ${monthShort(addMonths(d.start, d.n - 1))}`;
  const on = inRange && d.paidIdx.includes(idx);
  const toggle = inRange ? `<button class="toggle${on ? ' on' : ''}" data-chk-debt="${d.id}|${idx}" aria-pressed="${on}">${on ? 'Parcela do mês paga' : 'Marcar parcela do mês como paga'}</button>` : '';
  return `<li class="item debt"><div class="row"><b>${esc(d.name)}</b><span class="val">${done >= d.n ? 'Quitada' : brl(falta) + ' a pagar'}</span></div>
    <small>${done} de ${d.n} pagas · ${info}</small>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="btns">${toggle}<button data-debt="${d.id}">Editar</button></div></li>`;
}

const catColor = c => {
  const all = [...state.cats.out, CAT_DEBT], i = all.indexOf(c);
  const h = i >= 0 ? (i * 47 + 15) % 360 : [...c].reduce((s, ch) => s + ch.charCodeAt(0), 0) % 360;
  return `hsl(${h} 62% 56%)`;
};

function donut(rows, total) {
  let acc = 0;
  const slices = rows.filter(r => r.v > 0).map((r, i) => {
    const pct = r.v / total * 100;
    const c = `<circle class="slice" r="15.9155" cx="21" cy="21" fill="none" stroke="${r.color}" stroke-width="6" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${25 - acc}" style="animation-delay:${i * 70}ms"/>`;
    acc += pct; return c;
  }).join('');
  return `<div class="donut-wrap"><svg viewBox="0 0 42 42" class="donut" role="img" aria-label="Saídas por categoria"><circle r="15.9155" cx="21" cy="21" fill="none" stroke="var(--line)" stroke-width="6"/>${slices}</svg>
    <div class="donut-center"><span>Saídas</span><b>${brl(total)}</b></div></div>`;
}

function renderCats(md) {
  const spent = {};
  md.items.filter(t => t.type === 'out').forEach(t => { spent[t.cat] = (spent[t.cat] || 0) + t.value; });
  if (md.parc > 0) spent[CAT_DEBT] = (spent[CAT_DEBT] || 0) + md.parc;
  const names = new Set([...Object.keys(spent), ...Object.keys(state.budgets)]);
  const rows = [...names].map(c => ({ cat: c, v: spent[c] || 0, color: catColor(c) })).sort((a, b) => b.v - a.v);
  const total = rows.reduce((s, r) => s + r.v, 0);

  const prevM = addMonths(month, -1), prev = monthData(prevM).sai;
  let cmp = 'Sem saídas no mês anterior para comparar.';
  if (prev > 0) {
    const diff = Math.round((md.sai - prev) / prev * 100);
    cmp = `Mês anterior: ${brl(prev)} · ` + (diff === 0 ? 'saídas iguais' : `saídas ${Math.abs(diff)}% ${diff > 0 ? 'maiores' : 'menores'} neste mês`);
  }

  if (!rows.length) { $('#catView').innerHTML = '<p class="empty">Sem saídas neste mês ainda.</p>'; return; }
  const list = rows.map(r => {
    const lim = state.budgets[r.cat], ratio = lim ? r.v / lim : 0;
    const cls = ratio >= 1 ? 'over' : ratio >= .8 ? 'warn' : '';
    const sub = lim ? `${brl(r.v)} de ${brl(lim)}${ratio >= 1 ? ' · passou do limite' : ''}` : (total ? Math.round(r.v / total * 100) + '% das saídas' : '');
    return `<li><button class="cat-row" data-cat="${esc(r.cat)}"><span class="swatch" style="background:${r.color}"></span>
      <span class="main"><b>${esc(r.cat)}</b><small class="${cls}">${sub}</small>${lim ? `<div class="bar"><i class="${cls}" style="width:${Math.min(100, ratio * 100)}%"></i></div>` : ''}</span>
      <span class="val">${brl(r.v)}</span></button></li>`;
  }).join('');
  $('#catView').innerHTML = `${total > 0 ? donut(rows, total) : ''}<p class="hint">${cmp}</p>
    <ul class="list">${list}</ul><p class="hint">Toque em uma categoria para definir um limite mensal.</p>`;
}

function render() {
  const md = monthData(month);
  $('#monthLabel').textContent = (([y, mo]) => new Date(y, mo - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }))(parts(month));
  $('#ent').textContent = brl(md.ent);
  $('#sai').textContent = brl(md.sai);
  $('#sobra').textContent = brl(md.sobra);
  $('#sobra').classList.toggle('neg', md.sobra < 0);

  const geral = md.items.slice().sort((a, b) => a.date.localeCompare(b.date)).map(txRow).concat(md.parcels.map(parcelRow));
  $('#txList').innerHTML = geral.length ? geral.join('') : '<li class="empty">Nada neste mês ainda. Toque em + para adicionar.</li>';

  renderCats(md);

  $('#debtSummary').innerHTML = `
    <div><span>Entradas do mês</span><b class="pos">${brl(md.ent)}</b></div>
    <div><span>Saídas do mês</span><b class="neg">${brl(md.sai)}</b></div>`;
  const cards = state.debts.map(debtCard);
  const saidas = md.items.filter(t => t.type === 'out').sort((a, b) => a.date.localeCompare(b.date)).map(txRow);
  const grupos = [].concat(cards.length ? ['<li class="sub">Dívidas parceladas</li>'].concat(cards) : [])
    .concat(saidas.length ? ['<li class="sub">Saídas do mês</li>'].concat(saidas) : []);
  $('#debtList').innerHTML = grupos.length ? grupos.join('') : '<li class="empty">Nenhuma saída ou dívida neste mês. Toque em + para adicionar.</li>';
}

const TABS = { mes: 'view-mes', cat: 'view-cat', div: 'view-div' };
function setTab(t) {
  tab = t;
  for (const k in TABS) { $('#' + TABS[k]).hidden = k !== t; $('#tab-' + k).setAttribute('aria-selected', k === t); }
}
for (const k in TABS) $('#tab-' + k).onclick = () => setTab(k);

function shiftMonth(n) { month = addMonths(month, n); render(); }
$('#prev').onclick = () => shiftMonth(-1);
$('#next').onclick = () => shiftMonth(1);

// Toques nas listas (marcar como paga, abrir edição, definir limite)
$('main').addEventListener('click', e => {
  const c = e.target.closest('[data-chk-tx]');
  if (c) { const t = state.tx.find(x => x.id === c.dataset.chkTx); if (t) { t.paid = !t.paid; if (save()) { vibrar(); render(); } } return; }
  const cd = e.target.closest('[data-chk-debt]');
  if (cd) {
    const [id, idx] = cd.dataset.chkDebt.split('|'), d = state.debts.find(x => x.id === id), i = Number(idx);
    if (d) { const k = d.paidIdx.indexOf(i); k >= 0 ? d.paidIdx.splice(k, 1) : d.paidIdx.push(i); if (save()) { vibrar(); render(); } }
    return;
  }
  const t = e.target.closest('[data-tx]'); if (t) return openTx(t.dataset.tx);
  const d = e.target.closest('[data-debt]'); if (d) return openDebt(d.dataset.debt);
  const k = e.target.closest('[data-cat]'); if (k) return editBudget(k.dataset.cat);
});

/* 6. Lançamentos ----------------------------------------------- */
const curType = () => document.querySelector('input[name=t-type]:checked').value;

function fillCats(type, selected) {
  const base = state.cats[type];
  const list = selected && !base.includes(selected) ? [...base, selected] : base;
  $('#t-cat').innerHTML = list.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('') + '<option value="__new">Criar nova categoria…</option>';
  $('#t-cat').value = selected && list.includes(selected) ? selected : (base.includes(DEF_CAT) ? DEF_CAT : base[0]);
  lastCat = $('#t-cat').value;
}
const syncTxForm = () => { $('#t-paid-wrap').hidden = curType() !== 'out'; };

function openTx(id) {
  const t = state.tx.find(x => x.id === id);
  const rec = t && t.recId ? state.recurring.find(r => r.id === t.recId) : null;
  $('#txTitle').textContent = t ? 'Editar lançamento' : 'Novo lançamento';
  $('#t-id').value = t ? t.id : '';
  document.querySelector(`input[name=t-type][value=${t ? t.type : 'out'}]`).checked = true;
  $('#t-desc').value = t ? t.desc : '';
  $('#t-value').value = t ? fmtMoney(t.value) : '';
  $('#t-date').value = t ? t.date : (month === ymOf(today()) ? today() : month + '-01');
  fillCats(t ? t.type : 'out', t && t.cat);
  $('#t-paid').checked = t ? !!t.paid : $('#t-date').value <= today();
  paidTouched = !!t;
  $('#t-rec').checked = false;
  $('#t-rec-wrap').hidden = !!t;
  $('#t-recinfo').hidden = !(t && t.recId);
  $('#t-stop').hidden = !(rec && !rec.end);
  $('#t-del').hidden = !t;
  syncTxForm();
  $('#txDlg').showModal();
}

document.querySelectorAll('input[name=t-type]').forEach(r => r.addEventListener('change', () => {
  if (!r.checked) return;
  if (r.value === 'debt') {      // escolher "Dívida" leva ao cadastro de dívida
    const pre = { name: $('#t-desc').value.trim(), total: $('#t-value').value, fromTx: $('#t-id').value || null };
    $('#txDlg').close();
    openDebt(null, pre);
    return;
  }
  fillCats(r.value, null); syncTxForm();
}));
$('#t-date').addEventListener('change', () => { if (!paidTouched) $('#t-paid').checked = $('#t-date').value <= today(); });
$('#t-paid').addEventListener('change', () => { paidTouched = true; });
$('#t-cat').addEventListener('change', async () => {
  const sel = $('#t-cat');
  if (sel.value !== '__new') { lastCat = sel.value; return; }
  const type = curType(), dlg = $('#txDlg');
  dlg.close();
  const r = await S.fire({
    title: 'Nova categoria', input: 'text', inputAttributes: { maxlength: 24, autocomplete: 'off' }, inputPlaceholder: 'Ex.: Pets',
    showCancelButton: true, confirmButtonText: 'Criar', cancelButtonText: 'Cancelar',
    preConfirm: v => { v = semEmoji(v || ''); if (!v) { Swal.showValidationMessage('Digite um nome.'); return false; } return v; }
  });
  let chosen = lastCat;
  if (r.isConfirmed) { if (!state.cats[type].includes(r.value)) { state.cats[type].push(r.value); save(); } chosen = r.value; }
  dlg.showModal(); fillCats(type, chosen);
});

$('#txForm').onsubmit = async e => {
  e.preventDefault();
  const value = parseMoney($('#t-value').value);
  if (!(value > 0)) { await avisoNoDialog($('#txDlg'), 'Valor inválido', 'Digite um valor maior que zero.', '#t-value'); return; }
  const type = curType() === 'in' ? 'in' : 'out';
  const old = state.tx.find(x => x.id === $('#t-id').value);
  const cat = $('#t-cat').value === '__new' ? DEF_CAT : $('#t-cat').value;
  const rec = { id: old ? old.id : uid(), type, desc: $('#t-desc').value.trim(), value, cat, date: $('#t-date').value, paid: type === 'out' ? $('#t-paid').checked : true };
  if (old && old.recId) { rec.recId = old.recId; rec.rm = old.rm; }
  if (!old && $('#t-rec').checked) {
    const r = { id: uid(), type, desc: rec.desc, value, cat, day: Number(rec.date.slice(8)), start: ymOf(rec.date), end: null };
    state.recurring.push(r); rec.recId = r.id; rec.rm = r.start;
  }
  const i = state.tx.findIndex(x => x.id === rec.id);
  i >= 0 ? state.tx[i] = rec : state.tx.push(rec);
  if (!save()) return;
  month = ymOf(rec.date); $('#txDlg').close(); render();
  const lim = type === 'out' && state.budgets[rec.cat];
  const gasto = lim ? state.tx.filter(t => t.type === 'out' && t.cat === rec.cat && t.date.startsWith(month)).reduce((s, t) => s + t.value, 0) : 0;
  if (lim && gasto > lim) toast(`${rec.cat}: passou do limite (${brl(gasto)} de ${brl(lim)})`, 'warning');
  else toast(rec.recId && !old ? 'Conta fixa salva' : 'Lançamento salvo');
};

$('#t-del').onclick = async () => {
  const dlg = $('#txDlg'), id = $('#t-id').value, t = state.tx.find(x => x.id === id);
  dlg.close();
  const fixa = t && t.recId;
  if (!(await confirmar('Excluir lançamento?', fixa ? 'Só este mês será excluído. A conta continua se repetindo nos outros meses.' : 'Esta ação não pode ser desfeita.', 'Excluir', true))) { dlg.showModal(); return; }
  if (fixa) state.skip.push(t.recId + '|' + t.rm);
  state.tx = state.tx.filter(x => x.id !== id);
  if (save()) { render(); toast('Lançamento excluído'); }
};

$('#t-stop').onclick = async () => {
  const dlg = $('#txDlg'), t = state.tx.find(x => x.id === $('#t-id').value), r = t && state.recurring.find(x => x.id === t.recId);
  if (!r) return;
  dlg.close();
  if (!(await confirmar('Parar de repetir?', 'Este mês fica como está. Os próximos meses ainda não pagos serão removidos.', 'Parar de repetir', false))) { dlg.showModal(); return; }
  r.end = t.rm;
  state.tx = state.tx.filter(x => !(x.recId === r.id && x.rm > r.end && !x.paid));
  if (save()) { render(); toast('A conta não se repete mais'); }
};

/* 7. Dívidas ---------------------------------------------------- */
function openDebt(id, pre) {
  convertTxId = pre && pre.fromTx ? pre.fromTx : null;
  const d = state.debts.find(x => x.id === id);
  $('#dTitle').textContent = d ? 'Editar dívida' : 'Nova dívida';
  $('#d-id').value = d ? d.id : '';
  $('#d-name').value = d ? d.name : '';
  $('#d-total').value = d ? fmtMoney(d.total) : '';
  $('#d-n').value = d ? d.n : 1;
  $('#d-start').value = d ? d.start : month;
  $('#d-paid').value = d ? d.paidIdx.length : 0;
  $('#d-del').hidden = !d;
  if (pre) { $('#d-name').value = pre.name; $('#d-total').value = pre.total; }
  $('#debtDlg').showModal();
}

$('#debtForm').onsubmit = async e => {
  e.preventDefault();
  const total = parseMoney($('#d-total').value);
  if (!(total > 0)) { await avisoNoDialog($('#debtDlg'), 'Valor inválido', 'Digite um valor total maior que zero.', '#d-total'); return; }
  const old = state.debts.find(x => x.id === $('#d-id').value), isNew = !old;
  const n = Math.max(1, parseInt($('#d-n').value, 10));
  const start = /^\d{4}-\d{2}$/.test($('#d-start').value) ? $('#d-start').value : month;
  const p = Math.min(n, Math.max(0, parseInt($('#d-paid').value, 10) || 0));
  const paidIdx = old && old.paidIdx.length === p ? old.paidIdx.filter(i => i < n) : Array.from({ length: p }, (_, i) => i);
  const rec = { id: old ? old.id : uid(), name: $('#d-name').value.trim(), total, n, start, paidIdx };
  const converted = !!convertTxId;
  if (converted) {
    const ct = state.tx.find(x => x.id === convertTxId);
    if (ct && ct.recId) state.skip.push(ct.recId + '|' + ct.rm);
    state.tx = state.tx.filter(x => x.id !== convertTxId); convertTxId = null;
  }
  const i = state.debts.findIndex(x => x.id === rec.id);
  i >= 0 ? state.debts[i] = rec : state.debts.push(rec);
  if (!save()) return;
  $('#debtDlg').close(); if (isNew) setTab('div'); render();
  toast(converted ? 'Lançamento movido para Dívidas' : 'Dívida salva');
};

$('#d-del').onclick = async () => {
  const dlg = $('#debtDlg'), id = $('#d-id').value;
  dlg.close();
  if (!(await confirmar('Excluir dívida?', 'Esta ação não pode ser desfeita.', 'Excluir', true))) { dlg.showModal(); return; }
  state.debts = state.debts.filter(x => x.id !== id);
  if (save()) { render(); toast('Dívida excluída'); }
};

/* 8. Limite por categoria ---------------------------------------- */
async function editBudget(cat) {
  const cur = state.budgets[cat];
  const r = await S.fire({
    title: 'Limite mensal', text: cat, input: 'text', inputValue: cur ? fmtMoney(cur) : '', inputPlaceholder: '0,00',
    inputAttributes: { inputmode: 'decimal', autocomplete: 'off' }, showCancelButton: true, confirmButtonText: 'Salvar',
    cancelButtonText: 'Cancelar', showDenyButton: !!cur, denyButtonText: 'Remover limite',
    didOpen: () => maskMoney(Swal.getInput()),
    preConfirm: v => { const n = parseMoney(v); if (!(n > 0)) { Swal.showValidationMessage('Digite um valor maior que zero.'); return false; } return n; }
  });
  if (r.isConfirmed) { state.budgets[cat] = r.value; if (save()) { render(); toast('Limite salvo'); } }
  else if (r.isDenied) { delete state.budgets[cat]; if (save()) { render(); toast('Limite removido'); } }
}

/* 9. Backup e início ------------------------------------------------ */
$('#add').onclick = () => tab === 'div' ? openDebt() : openTx();
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

$('#export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
  a.download = `meu-mes-backup-${today()}.json`;
  a.click(); URL.revokeObjectURL(a.href); toast('Backup baixado');
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  let d;
  try {
    d = JSON.parse(await f.text());
    if (!Array.isArray(d.tx) || !Array.isArray(d.debts)) throw 0;
  } catch (_) { e.target.value = ''; aviso('Backup inválido', 'O arquivo escolhido não é um backup do Meu mês.'); return; }
  e.target.value = '';
  if (!(await confirmar('Restaurar backup?', 'Isso substitui todos os dados atuais pelos do arquivo.', 'Restaurar', true))) return;
  state = normalize(d);
  if (save()) { render(); toast('Backup restaurado'); }
};

if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

render();
