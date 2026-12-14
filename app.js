'use strict';
const KEY = 'meu-mes-v1';
const $ = s => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const today = () => new Date().toLocaleDateString('sv-SE');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Avisos e confirmações (SweetAlert2)
const S = Swal.mixin({ heightAuto: false });
const aviso = (title, text, icon = 'error') => S.fire({ title, text, icon, confirmButtonText: 'Ok' });
const confirmar = (title, text, ok, perigo) => S.fire({
  title, text, icon: 'warning', showCancelButton: true, confirmButtonText: ok, cancelButtonText: 'Cancelar',
  reverseButtons: true, focusCancel: true, customClass: perigo ? { confirmButton: 'perigo' } : {}
}).then(r => r.isConfirmed);
const toast = title => S.fire({ toast: true, position: 'top', icon: 'success', title, showConfirmButton: false, timer: 2000, timerProgressBar: true });
// O <dialog> modal fica acima de tudo; por isso fecha antes de abrir o aviso e reabre depois
async function avisoNoDialog(dlg, title, text, focusSel) {
  dlg.close(); await aviso(title, text, 'warning'); dlg.showModal(); $(focusSel).focus();
}

let state = load();
let month = today().slice(0, 7);
let tab = 'mes';
let convertTxId = null; // lançamento que está sendo movido para Dívidas

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.tx) && Array.isArray(d.debts)) return d;
  } catch (e) {}
  return { tx: [], debts: [] };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch (e) {
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    aviso('Não foi possível salvar', 'Baixe um backup e libere espaço no navegador.');
    return false;
  }
}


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
    let int = (i >= 0 ? v.slice(0, i) : v).replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const dec = i >= 0 ? v.slice(i + 1).replace(/,/g, '').slice(0, 2) : null;
    el.value = dec === null ? int : (int || '0') + ',' + dec;
  });
}
document.querySelectorAll('.money').forEach(el => { maskMoney(el); el.addEventListener('input', () => el.setCustomValidity('')); });

const parcela = d => d.total / d.n;
const restante = d => Math.max(0, d.n - d.paid) * parcela(d);

function render() {
  const [y, m] = month.split('-').map(Number);
  $('#monthLabel').textContent = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  const items = state.tx.filter(t => t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
  const ent = items.filter(t => t.type === 'in').reduce((s, t) => s + t.value, 0);
  const sai = items.filter(t => t.type === 'out').reduce((s, t) => s + t.value, 0);
  const parc = state.debts.filter(d => d.paid < d.n).reduce((s, d) => s + parcela(d), 0);
  const sobra = ent - sai - parc;

  $('#ent').textContent = brl(ent);
  $('#sai').textContent = brl(sai + parc); // saídas já incluem as parcelas das dívidas
  const h = $('#sobra');
  h.textContent = brl(sobra);
  h.classList.toggle('neg', sobra < 0);

  const txRow = t => `
    <li><button class="item" data-tx="${t.id}">
      <span class="main"><b>${esc(t.desc)}</b><small>${t.date.split('-').reverse().join('/')}</small></span>
      <span class="val ${t.type === 'in' ? 'pos' : 'neg'}">${t.type === 'in' ? '+' : '−'} ${brl(t.value)}</span>
    </button></li>`;
  const rowsTx = items.map(txRow);
  const rowsDebt = state.debts.filter(d => d.paid < d.n).map(d => `
    <li><button class="item is-debt" data-debt="${d.id}">
      <span class="main"><b>${esc(d.name)}</b><small>Dívida · parcela ${d.paid + 1} de ${d.n}</small></span>
      <span class="val neg">− ${brl(parcela(d))}</span>
    </button></li>`);
  $('#txList').innerHTML = (rowsTx.length + rowsDebt.length)
    ? rowsTx.concat(rowsDebt).join('')
    : '<li class="empty">Nada neste mês ainda. Toque em + para adicionar.</li>';

  $('#debtSummary').innerHTML = `
    <div><span>Entradas do mês</span><b class="pos">${brl(ent)}</b></div>
    <div><span>Saídas do mês</span><b class="neg">${brl(sai + parc)}</b></div>`;

  const cardsDebt = state.debts.map(d => {
    const pct = Math.min(100, Math.round(d.paid / d.n * 100));
    const quitada = d.paid >= d.n;
    return `<li class="item debt">
      <div class="row"><b>${esc(d.name)}</b><span class="val">${quitada ? 'Quitada' : brl(restante(d)) + ' a pagar'}</span></div>
      <small>${d.paid} de ${d.n} parcelas pagas · parcela de ${brl(parcela(d))}</small>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="btns">
        ${quitada
          ? `<button class="toggle on" data-unpay="${d.id}" aria-pressed="true">✓ Paga · desmarcar</button>`
          : `<button class="toggle" data-pay="${d.id}" aria-pressed="false">Marcar parcela paga</button>`}
        ${!quitada && d.paid > 0 ? `<button data-unpay="${d.id}">Desfazer última</button>` : ''}
        <button data-debt="${d.id}">Editar</button>
      </div></li>`;
  });
  const rowsSaida = items.filter(t => t.type === 'out').map(txRow);
  const grupos = []
    .concat(cardsDebt.length ? ['<li class="sub">Dívidas parceladas</li>'].concat(cardsDebt) : [])
    .concat(rowsSaida.length ? ['<li class="sub">Saídas do mês</li>'].concat(rowsSaida) : []);
  $('#debtList').innerHTML = grupos.length
    ? grupos.join('')
    : '<li class="empty">Nenhuma saída ou dívida neste mês. Toque em + para adicionar.</li>';
}

function setTab(t) {
  tab = t;
  $('#view-mes').hidden = t !== 'mes';
  $('#view-div').hidden = t !== 'div';
  $('#tab-mes').setAttribute('aria-selected', t === 'mes');
  $('#tab-div').setAttribute('aria-selected', t === 'div');
}
$('#tab-mes').onclick = () => setTab('mes');
$('#tab-div').onclick = () => setTab('div');

function shiftMonth(n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  render();
}
$('#prev').onclick = () => shiftMonth(-1);
$('#next').onclick = () => shiftMonth(1);

// Lançamentos
function openTx(id) {
  const t = state.tx.find(x => x.id === id);
  $('#txTitle').textContent = t ? 'Editar lançamento' : 'Novo lançamento';
  $('#t-id').value = t ? t.id : '';
  document.querySelector(`input[name=t-type][value=${t ? t.type : 'out'}]`).checked = true;
  $('#t-desc').value = t ? t.desc : '';
  $('#t-value').value = t ? fmtMoney(t.value) : '';
  $('#t-date').value = t ? t.date : (month === today().slice(0, 7) ? today() : month + '-01');
  $('#t-del').hidden = !t;
  $('#txDlg').showModal();
}
document.querySelectorAll('input[name=t-type]').forEach(r => r.addEventListener('change', () => {
  if (r.value !== 'debt' || !r.checked) return;
  const pre = { name: $('#t-desc').value.trim(), total: $('#t-value').value, fromTx: $('#t-id').value || null };
  $('#txDlg').close();
  openDebt(null, pre);
}));
$('#txForm').onsubmit = async e => {
  e.preventDefault();
  const value = parseMoney($('#t-value').value);
  if (!(value > 0)) { await avisoNoDialog($('#txDlg'), 'Valor inválido', 'Digite um valor maior que zero.', '#t-value'); return; }
  const id = $('#t-id').value || uid();
  const rec = {
    id, type: document.querySelector('input[name=t-type]:checked').value,
    desc: $('#t-desc').value.trim(), value, date: $('#t-date').value
  };
  const i = state.tx.findIndex(x => x.id === id);
  i >= 0 ? state.tx[i] = rec : state.tx.push(rec);
  if (!save()) return;
  month = rec.date.slice(0, 7); $('#txDlg').close(); render(); toast('Lançamento salvo');
};
$('#t-del').onclick = async () => {
  const dlg = $('#txDlg'), id = $('#t-id').value;
  dlg.close();
  if (!(await confirmar('Excluir lançamento?', 'Esta ação não pode ser desfeita.', 'Excluir', true))) { dlg.showModal(); return; }
  state.tx = state.tx.filter(x => x.id !== id);
  if (save()) { render(); toast('Lançamento excluído'); }
};
$('#txList').onclick = e => {
  const d = e.target.closest('[data-debt]'); if (d) return openDebt(d.dataset.debt);
  const b = e.target.closest('[data-tx]'); if (b) openTx(b.dataset.tx);
};

// Dívidas
function openDebt(id, pre) {
  convertTxId = pre && pre.fromTx ? pre.fromTx : null;
  const d = state.debts.find(x => x.id === id);
  $('#dTitle').textContent = d ? 'Editar dívida' : 'Nova dívida';
  $('#d-id').value = d ? d.id : '';
  $('#d-name').value = d ? d.name : '';
  $('#d-total').value = d ? fmtMoney(d.total) : '';
  $('#d-n').value = d ? d.n : 1;
  $('#d-paid').value = d ? d.paid : 0;
  $('#d-del').hidden = !d;
  if (pre) { $('#d-name').value = pre.name; $('#d-total').value = pre.total; }
  $('#debtDlg').showModal();
}
$('#debtForm').onsubmit = async e => {
  e.preventDefault();
  const total = parseMoney($('#d-total').value);
  if (!(total > 0)) { await avisoNoDialog($('#debtDlg'), 'Valor inválido', 'Digite um valor total maior que zero.', '#d-total'); return; }
  const isNew = !$('#d-id').value;
  const id = $('#d-id').value || uid();
  const n = Math.max(1, parseInt($('#d-n').value, 10));
  const rec = {
    id, name: $('#d-name').value.trim(), total,
    n, paid: Math.min(n, Math.max(0, parseInt($('#d-paid').value, 10)))
  };
  const i = state.debts.findIndex(x => x.id === id);
  const converted = !!convertTxId;
  if (converted) { state.tx = state.tx.filter(x => x.id !== convertTxId); convertTxId = null; }
  i >= 0 ? state.debts[i] = rec : state.debts.push(rec);
  if (!save()) return;
  $('#debtDlg').close(); if (isNew) setTab('div'); render(); toast(converted ? 'Lançamento movido para Dívidas' : 'Dívida salva');
};
$('#d-del').onclick = async () => {
  const dlg = $('#debtDlg'), id = $('#d-id').value;
  dlg.close();
  if (!(await confirmar('Excluir dívida?', 'Esta ação não pode ser desfeita.', 'Excluir', true))) { dlg.showModal(); return; }
  state.debts = state.debts.filter(x => x.id !== id);
  if (save()) { render(); toast('Dívida excluída'); }
};
$('#debtList').onclick = e => {
  const t = e.target.closest('[data-tx]'); if (t) return openTx(t.dataset.tx);
  const u = e.target.closest('[data-unpay]');
  if (u) { const d = state.debts.find(x => x.id === u.dataset.unpay); if (d && d.paid > 0) { d.paid--; save(); render(); } return; }
  const p = e.target.closest('[data-pay]');
  if (p) { const d = state.debts.find(x => x.id === p.dataset.pay); if (d && d.paid < d.n) { d.paid++; save(); render(); } return; }
  const b = e.target.closest('[data-debt]'); if (b) openDebt(b.dataset.debt);
};

$('#add').onclick = () => tab === 'mes' ? openTx() : openDebt();
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// Backup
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
  state = d;
  if (save()) { render(); toast('Backup restaurado'); }
};

// Armazenamento persistente + PWA
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

render();
