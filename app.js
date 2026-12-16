// ---------- origine dei dati ----------
// I record arrivano dalla scheda Record dell'archivio, tramite l'app Apps Script del pannello.
// Se l'app non risponde, la pagina usa l'ultima copia salvata in data.js.
const URL_DATI = 'https://script.google.com/macros/s/AKfycbxVwnzo-EBqHz3-ewydbLcv3H0gSx8UgqMK9Ora1BZufA3v58sn9DY_5AN5Lv0di-BZ8Q/exec?p=record';
let RECORDS = [], UPDATED = {}, DATI = null;

function daArchivio(dati){
  const ordine = ['CORSE', 'CONCORSI', 'CORSE_Indoor', 'CONCORSI_Indoor'];
  const lista = dati.record.slice().sort((a,b) =>
    (ordine.indexOf(a.foglio) - ordine.indexOf(b.foglio)) || ((+a.riga || 1e6) - (+b.riga || 1e6)));
  return lista.map((r, i) => {
    const concorso = r.foglio.indexOf('CONCORSI') === 0;
    let prest = r.prest || '';
    if(concorso && /^\d+\.\d+$/.test(prest)) prest = prest.replace('.', ',');
    const w = r.w || '';
    return {
      tipo: concorso ? 'CONCORSI' : 'CORSE',
      ambiente: /Indoor/.test(r.foglio) ? 'indoor' : 'outdoor',
      sezione: 'attivo',
      sex: r.sesso, cat: r.cat, gara: r.gara, atleta: r.atleta, prest,
      wind: r.mp ? (w ? w + ' (MP)' : 'MP') : w,
      data: r.data, luogo: r.luogo, societa: r.societa, idx: i,
    };
  });
}

async function caricaDati(){
  try{
    if(/^INDIRIZZO_APP/.test(URL_DATI)) throw new Error('indirizzo non impostato');
    const risposta = await fetch(URL_DATI, { cache: 'no-store' });
    if(!risposta.ok) throw new Error('HTTP ' + risposta.status);
    DATI = await risposta.json();
    RECORDS = daArchivio(DATI);
    UPDATED = DATI.aggiornato || {};
  }catch(e){
    console.warn('Archivio non raggiungibile, uso data.js:', e.message);
    const testo = await fetch('data.js').then(r => r.text());
    RECORDS = JSON.parse(testo.match(/const RECORDS\s*=\s*(\[[\s\S]*?\]);/)[1]);
    UPDATED = JSON.parse(testo.match(/const UPDATED\s*=\s*(\{[\s\S]*?\});/)[1]);
    DATI = null;
  }
}

// ---------- classificazione per l'ordinamento predefinito ----------
const GARA_ORDER_OUTDOOR = ['100','200','400','800','1500','5000','10000','10KM','1/2MARATONA','MARATONA','4X100','4X400','LUNGO','ALTO','TRIPLO','PESO','DISCO','GIAVELLOTTO','CLAVA'];
const GARA_ORDER_INDOOR = ['60','200','400','800','1500','LUNGO','ALTO','PESO'];
function normalizeGara(g){
  return (g || '').toUpperCase().replace(/\s+/g, '').replace(/INDOOR$/, '');
}
function garaRank(g, ambiente){
  const order = ambiente === 'indoor' ? GARA_ORDER_INDOOR : GARA_ORDER_OUTDOOR;
  const idx = order.indexOf(normalizeGara(g));
  return idx === -1 ? 1000 : idx;
}
function catSortKey(cat){
  const m = (cat || '').match(/([A-Za-z]+)\s*[-/]?\s*(\d+)/);
  return {
    letter: m ? m[1].toUpperCase() : (cat || '').toUpperCase(),
    num: m ? parseInt(m[2], 10) : 0,
  };
}
function preparaOrdinamento(){ RECORDS.forEach(r => {
  r.sexOrder = r.sex === 'F' ? 0 : 1;
  r.garaRank = garaRank(r.gara, r.ambiente);
  const k = catSortKey(r.cat);
  r.catLetter = k.letter;
  r.catNum = k.num;
}); }
function defaultCompare(a, b){
  if(a.sexOrder !== b.sexOrder) return a.sexOrder - b.sexOrder;
  if(a.garaRank !== b.garaRank) return a.garaRank - b.garaRank;
  if(a.garaRank === 1000){ // gara non elencata: ordine alfabetico tra loro
    const ga = (a.gara||'').toLowerCase(), gb = (b.gara||'').toLowerCase();
    if(ga !== gb) return ga < gb ? -1 : 1;
  }
  if(a.catLetter !== b.catLetter) return a.catLetter < b.catLetter ? -1 : 1;
  if(a.catNum !== b.catNum) return a.catNum - b.catNum;
  return a.idx - b.idx;
}

// ---------- configurazione tab ----------
const TABS = [
  { key: 'outdoor', label: 'Outdoor', ambiente: 'outdoor', sheets: ['CORSE', 'CONCORSI'] },
  { key: 'indoor',  label: 'Indoor',  ambiente: 'indoor',  sheets: ['CORSE_Indoor', 'CONCORSI_Indoor'] },
];

let state = {
  tab: TABS[0].key,
  sex: 'ALL',
  search: '',
  sortKey: 'idx',
  sortDir: 'asc',
};

// ---------- utilità ----------
function parseWind(raw){
  if(!raw) return { display:'', mp:false };
  const hasMP = /mp/i.test(raw);
  const rest = hasMP ? raw.replace(/mp/i,'').replace(/[()]/g,'').trim() : raw.trim();
  const isNumeric = /^[+-]?\d+([.,]\d+)?$/.test(rest);
  let display;
  if(isNumeric){
    const num = parseFloat(rest.replace(',', '.'));
    display = (num > 0 ? '+' : '') + num.toFixed(1);
  } else {
    display = rest; // es. 'nd' o altro testo non numerico
  }
  return { display, mp: hasMP };
}

function currentTabConfig(){
  return TABS.find(t => t.key === state.tab);
}

function filteredRecords(){
  const cfg = currentTabConfig();
  const q = state.search.trim().toLowerCase();
  return RECORDS.filter(r => {
    if(r.ambiente !== cfg.ambiente) return false;
    if(r.sezione === 'trasferito') return false;
    if(r.gara.toUpperCase() === 'PENTATHLON') return false;
    if(state.sex !== 'ALL' && r.sex !== state.sex) return false;
    if(q){
      const hay = (r.atleta+' '+r.cat+' '+r.gara+' '+r.societa+' '+r.luogo).toLowerCase();
      if(!hay.includes(q)) return false;
    }
    return true;
  });
}

function dateSortValue(str){
  if(!str) return -1;
  const m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(!m) return -1; // date non standard (es. testo libero) vanno in fondo
  const [, gg, mm, yyyy] = m;
  return parseInt(yyyy,10)*10000 + parseInt(mm,10)*100 + parseInt(gg,10);
}

function sortRecords(list){
  const { sortKey, sortDir } = state;
  const dir = sortDir === 'asc' ? 1 : -1;
  if(sortKey === 'idx'){
    return list.slice().sort((a,b) => defaultCompare(a,b) * dir);
  }
  if(sortKey === 'data'){
    return list.slice().sort((a,b) => {
      const av = dateSortValue(a.data), bv = dateSortValue(b.data);
      if(av !== bv) return (av-bv)*dir;
      return a.idx-b.idx;
    });
  }
  return list.slice().sort((a,b) => {
    let av = a[sortKey], bv = b[sortKey];
    av = (av||'').toString().toLowerCase();
    bv = (bv||'').toString().toLowerCase();
    if(av < bv) return -1*dir;
    if(av > bv) return 1*dir;
    return (a.idx-b.idx);
  });
}

// ---------- rendering ----------
function renderTabs(){
  const wrap = document.getElementById('tabs');
  wrap.innerHTML = '';
  TABS.forEach(t => {
    const count = RECORDS.filter(r => r.ambiente===t.ambiente && r.sezione==='attivo' && r.gara.toUpperCase()!=='PENTATHLON').length;
    const btn = document.createElement('button');
    btn.className = 'tab' + (t.key===state.tab ? ' active' : '');
    btn.innerHTML = t.label + '<span class="tab-count">' + count + '</span>';
    btn.addEventListener('click', () => { state.tab = t.key; render(); });
    wrap.appendChild(btn);
  });
}

function renderUpdated(){
  const cfg = currentTabConfig();
  const dates = cfg.sheets.map(s => UPDATED[s] || '—');
  const uniq = [...new Set(dates)];
  let label;
  if(uniq.length === 1){
    label = uniq[0];
  } else {
    label = cfg.sheets.map((s,i) => (s.includes('CONCORSI') ? 'Concorsi' : 'Corse') + ' ' + dates[i]).join(' · ');
  }
  document.getElementById('updated-date').textContent = label;
}

function renderHeaderArrows(){
  document.querySelectorAll('#records-table thead th').forEach(th => {
    const arrow = th.querySelector('.arrow');
    if(th.dataset.key === state.sortKey){
      arrow.textContent = state.sortDir === 'asc' ? '▲' : '▼';
    } else {
      arrow.textContent = '';
    }
  });
}

function renderTable(){
  const tbody = document.getElementById('tbody');
  const emptyState = document.getElementById('empty-state');
  const list = sortRecords(filteredRecords());

  document.getElementById('result-count').textContent =
    list.length + (list.length === 1 ? ' record' : ' record trovati');

  if(list.length === 0){
    tbody.innerHTML = '';
    emptyState.style.display = 'block';
    return;
  }
  emptyState.style.display = 'none';

  const rows = list.map(r => {
    const wind = parseWind(r.wind);
    const mpBadge = wind.mp ? '<span class="badge-mp">MP</span>' : '';
    return `<tr>
      <td>${r.sex}</td>
      <td>${r.cat}</td>
      <td>${r.gara}</td>
      <td class="atleta wrap">${r.atleta}</td>
      <td class="prest">${r.prest}${mpBadge}</td>
      <td>${wind.display}</td>
      <td>${r.data}</td>
      <td class="wrap">${r.luogo}</td>
      <td class="wrap">${r.societa}</td>
    </tr>`;
  }).join('');
  tbody.innerHTML = rows;
}

function render(){
  renderTabs();
  renderUpdated();
  renderHeaderArrows();
  renderTable();
}

// ---------- eventi ----------
document.querySelectorAll('#sesso-filter button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#sesso-filter button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.sex = btn.dataset.sex;
    renderTable();
  });
});

document.getElementById('search').addEventListener('input', (e) => {
  state.search = e.target.value;
  renderTable();
});

document.querySelectorAll('#records-table thead th').forEach(th => {
  th.addEventListener('click', () => {
    const key = th.dataset.key;
    if(state.sortKey === key){
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.sortKey = key;
      state.sortDir = 'asc';
    }
    renderHeaderArrows();
    renderTable();
  });
});

// ---------- download dell'Excel ----------
function caricaScript(src){
  return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
}
async function scaricaExcel(){
  const btn = document.getElementById('btn-excel');
  if(!DATI){ alert('Il file Excel si può scaricare solo quando la pagina legge i dati dall\'archivio.'); return; }
  const testo = btn.textContent;
  btn.disabled = true; btn.textContent = 'Preparo il file…';
  try{
    if(!window.ExcelJS) await caricaScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
    const modello = await fetch('modello.xlsx').then(r => { if(!r.ok) throw new Error('modello non trovato'); return r.arrayBuffer(); });
    const esito = await RecordExcel.generaExcel(ExcelJS, modello, DATI);
    const blob = new Blob([esito.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = esito.nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }catch(e){
    alert('Non sono riuscito a preparare il file: ' + e.message);
  }finally{
    btn.disabled = false; btn.textContent = testo;
  }
}
document.getElementById('btn-excel').addEventListener('click', scaricaExcel);

(async function avvio(){
  document.getElementById('tbody').innerHTML = '<tr><td colspan="9" style="padding:30px;text-align:center;color:#5b6472">Carico i record…</td></tr>';
  await caricaDati();
  preparaOrdinamento();
  document.getElementById('btn-excel').style.display = DATI ? '' : 'none';
  render();
})();
