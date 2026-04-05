// TRADELOG PRO — app.js (Mejorado)
// Correcciones: IDs faltantes, funciones duplicadas eliminadas,
// comisiones activas, psicotrading, revenge trading, paginacion

// DATA LAYER
let storedDb = localStorage.getItem('tradelog_db');
let db;
try {
  db = storedDb ? JSON.parse(storedDb) : { cuentas: [], estrategias: [] };
} catch(e) {
  console.error('Error parseando DB:', e);
  db = { cuentas: [], estrategias: [] };
}
if (!db.cuentas) db.cuentas = [];
if (!db.estrategias) db.estrategias = [];

let curIdx = localStorage.getItem('tradelog_idx') !== null
  ? parseInt(localStorage.getItem('tradelog_idx'))
  : null;

let pendingPhoto = null;
let historialPage = 1;
const TRADES_PER_PAGE = 15;

const ACTIVOS = {
  crypto: ['BTC/USDT','ETH/USDT','BNB/USDT','SOL/USDT','XRP/USDT','ADA/USDT','DOGE/USDT','MATIC/USDT','LTC/USDT','LINK/USDT'],
  forex: ['EUR/USD','GBP/USD','USD/JPY','USD/CHF','AUD/USD','NZD/USD','USD/CAD','EUR/GBP','EUR/JPY','GBP/JPY'],
  acciones: ['AAPL','TSLA','NVDA','MSFT','AMZN','META','GOOGL','NFLX','AMD','BABA']
};

const EXNESS_SPREAD = {
  standard:      { crypto: 0.0010, forex: 0.00020, acciones: 0.0010 },
  standard_plus: { crypto: 0.0008, forex: 0.00016, acciones: 0.0008 },
  pro:           { crypto: 0.0005, forex: 0.00010, acciones: 0.0005 },
  raw_spread:    { crypto: 0.0003, forex: 0.00005, acciones: 0.0003 },
  zero:          { crypto: 0.0001, forex: 0.00002, acciones: 0.0001 }
};

// COMISION EXNESS - ACTIVADA
function calcCommission(margen, leverage, mercado, accType) {
  const tipo = accType || 'standard';
  const spreads = EXNESS_SPREAD[tipo] || EXNESS_SPREAD.standard;
  const rate = spreads[mercado] || 0.001;
  const notional = margen * leverage;
  return notional * rate;
}

function calcDailyWeeklyMonthly(trades) {
  const now = new Date();
  const today = now.toISOString().split('T')[0];
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  const startWeekStr = startOfWeek.toISOString().split('T')[0];
  const startOfMonth = today.substring(0, 7) + '-01';
  let daily = 0, weekly = 0, monthly = 0;
  trades.forEach(t => {
    if (!t.fecha) return;
    const pnl = t.pnl || 0;
    if (t.fecha === today) daily += pnl;
    if (t.fecha >= startWeekStr) weekly += pnl;
    if (t.fecha >= startOfMonth) monthly += pnl;
  });
  return { daily, weekly, monthly };
}

function calcAvgRR(trades) {
  let totalRR = 0, count = 0;
  trades.forEach(t => {
    if (t.sl && t.tp && t.sl > 0) {
      const riesgo = Math.abs(t.entrada - t.sl);
      const beneficio = Math.abs(t.tp - t.entrada);
      if (riesgo > 0) { totalRR += beneficio / riesgo; count++; }
    }
  });
  return count > 0 ? (totalRR / count).toFixed(2) : '\u2014';
}

function save() {
  localStorage.setItem('tradelog_db', JSON.stringify(db));
  localStorage.setItem('tradelog_idx', String(curIdx));
}

let charts = {};

// NAVIGATION
function nav(id) {
  document.querySelectorAll('.mobile-bottom-nav button').forEach(b => b.classList.remove('active'));
  const mobBtn = document.getElementById('mob-btn-' + id);
  if (mobBtn) mobBtn.classList.add('active');
  const mm = document.getElementById('mobile-menu');
  if (mm) mm.classList.remove('open');
  document.querySelectorAll('.pantalla').forEach(p => p.style.display = 'none');
  document.querySelectorAll('nav#main-nav button').forEach(b => b.classList.remove('active'));
  document.getElementById('p-' + id).style.display = 'block';
  const btn = document.getElementById('btn-' + id);
  if (btn) btn.classList.add('active');
  if (id === 'inicio') updateDash();
  if (id === 'analisis') updateStats();
  if (id === 'cuentas') renderAccs();
  if (id === 'historial') { historialPage = 1; filtrarHistorial(); }
  if (id === 'estrategias') { renderEstrategias(); renderStatsEstrategia(); }
  if (id === 'operar') { actualizarActivos(); setFechaHoy(); previewPnl(); updateCommLabel(); checkRevengeOnTradeForm(); }
}

function setFechaHoy() {
  document.getElementById('in-fecha').value = new Date().toISOString().split('T')[0];
}

function toggleMenu() {
  document.getElementById('mobile-menu').classList.toggle('open');
}

// TOAST
function showToast(msg, tipo) {
  tipo = tipo || 'success';
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show toast-' + tipo;
  clearTimeout(t._to);
  t._to = setTimeout(function() { t.classList.remove('show'); }, 3500);
}

// ACCOUNTS
function crearCuenta() {
  const n = document.getElementById('acc-name').value.trim();
  const b = parseFloat(document.getElementById('acc-bal').value);
  const tipo = document.getElementById('acc-type').value;
  const limite = parseInt(document.getElementById('acc-limit').value) || 5;
  if (!n || isNaN(b) || b <= 0) return showToast('Datos invalidos', 'danger');
  db.cuentas.push({ nombre: n, inicial: b, tipo: tipo, limiteDiario: limite, trades: [] });
  document.getElementById('acc-name').value = '';
  document.getElementById('acc-bal').value = '';
  save();
  showToast('Cuenta creada: ' + n);
  renderAccs();
}

function renderAccs() {
  const cont = document.getElementById('acc-list-manager');
  if (!db.cuentas || !db.cuentas.length) { cont.innerHTML = '<div class="empty-state">No hay cuentas creadas</div>'; return; }
  const TL = { standard:'Standard', standard_plus:'Standard+', pro:'Pro', raw_spread:'Raw Spread', zero:'Zero' };
  var html = '';
  db.cuentas.forEach(function(c, i) {
    var pnl = c.trades.reduce(function(a,t){return a+t.pnl;},0);
    var comm = c.trades.reduce(function(a,t){return a+(t.comision||0);},0);
    var bal = c.inicial + pnl;
    var isAct = curIdx === i;
    html += '<div class="acc-manager-item"><div style="flex:1"><div class="acc-name">' + c.nombre;
    if (isAct) html += ' <span style="color:var(--accent2);font-size:0.72rem;">(activa)</span>';
    html += '</div><div class="acc-bal-txt"><span class="badge badge-tipo">' + (TL[c.tipo]||'Standard') + '</span> $' + bal.toFixed(2) + ' balance &middot; Comis: <span style="color:var(--warning)">-$' + comm.toFixed(2) + '</span> &middot; ' + c.trades.length + ' trades</div></div>';
    html += '<div class="acc-actions"><button class="btn-acc ' + (isAct?'active-acc':'') + '" onclick="setAcc(' + i + ')">' + (isAct?'Activa':'Activar') + '</button>';
    html += '<button class="btn-del" onclick="delAcc(' + i + ')">&#10005;</button></div></div>';
  });
  cont.innerHTML = html;
}

function setAcc(i) { curIdx = i; save(); updateHeaderAcc(); renderAccs(); nav('inicio'); }

function delAcc(i) {
  if (!confirm('Eliminar la cuenta "' + db.cuentas[i].nombre + '" y todos sus trades?')) return;
  db.cuentas.splice(i, 1);
  if (curIdx === i) curIdx = null;
  else if (curIdx > i) curIdx--;
  save(); renderAccs(); updateHeaderAcc();
}

function updateHeaderAcc() {
  if (curIdx === null || !db.cuentas[curIdx]) {
    document.getElementById('hdr-acc-label').textContent = 'Sin cuenta';
    document.getElementById('hdr-acc-bal').textContent = '\u2014';
    return;
  }
  var c = db.cuentas[curIdx];
  var bal = c.inicial + c.trades.reduce(function(a,t){return a+t.pnl;},0);
  document.getElementById('hdr-acc-label').textContent = c.nombre;
  document.getElementById('hdr-acc-bal').textContent = '$' + bal.toFixed(2);
}

// OVERTRADING
function checkOvertrading() {
  if (curIdx === null || !db.cuentas[curIdx]) return null;
  var c = db.cuentas[curIdx];
  var limite = c.limiteDiario || 5;
  var hoy = new Date().toISOString().split('T')[0];
  var tradesHoy = c.trades.filter(function(t){return t.fecha === hoy;});
  var pnlHoy = tradesHoy.reduce(function(a,t){return a+t.pnl;},0);
  var porFecha = {};
  c.trades.forEach(function(t) { porFecha[t.fecha] = porFecha[t.fecha] || []; porFecha[t.fecha].push(t); });
  var diasConExceso = Object.entries(porFecha).filter(function(e){return e[1].length > limite;});
  return {
    tradesHoy: tradesHoy.length, pnlHoy: pnlHoy, limite: limite,
    exceso: tradesHoy.length >= limite,
    critico: tradesHoy.length >= limite * 1.5,
    diasConExceso: diasConExceso.length,
    porFecha: porFecha
  };
}

function renderOvertradingWidget(ot) {
  var w = document.getElementById('overtrading-widget');
  if (!ot) { w.style.display = 'none'; return; }
  var clase = 'ot-ok', titulo = 'Disciplina OK', msg = 'Has hecho ' + ot.tradesHoy + ' de ' + ot.limite + ' trades permitidos hoy.';
  if (ot.critico) {
    clase = 'ot-critico'; titulo = 'SOBRETRADEO CRITICO';
    msg = 'Llevas ' + ot.tradesHoy + ' trades hoy (limite: ' + ot.limite + '). Has superado tu limite en un ' + Math.round((ot.tradesHoy/ot.limite-1)*100) + '%. Detente y descansa.';
  } else if (ot.exceso) {
    clase = 'ot-warning'; titulo = 'Limite diario alcanzado';
    msg = 'Llevas ' + ot.tradesHoy + ' trades hoy. Has alcanzado tu limite diario de ' + ot.limite + '. Considera parar.';
  }
  w.style.display = 'block';
  w.className = 'overtrading-card ' + clase;
  var pnlColor = ot.pnlHoy >= 0 ? 'var(--success)' : 'var(--danger)';
  var pnlSign = ot.pnlHoy >= 0 ? '+' : '';
  w.innerHTML = '<div class="ot-titulo">' + titulo + '</div><div class="ot-msg">' + msg + '</div><div class="ot-bar-wrap"><div class="ot-bar" style="width:' + Math.min(100,(ot.tradesHoy/ot.limite)*100) + '%"></div></div><div class="ot-meta">' + ot.tradesHoy + '/' + ot.limite + ' trades &middot; P&amp;L hoy: <span style="color:' + pnlColor + '">' + pnlSign + '$' + ot.pnlHoy.toFixed(2) + '</span></div>';
  renderOvertradingBanner(ot);
}

function renderOvertradingBanner(ot) {
  var banner = document.getElementById('overtrading-banner');
  var msgEl = document.getElementById('overtrading-msg');
  if (!ot || !ot.exceso) { banner.style.display = 'none'; return; }
  var pnlSign = ot.pnlHoy >= 0 ? '+' : '';
  var msg = ot.critico
    ? 'SOBRETRADEO CRITICO: ' + ot.tradesHoy + ' trades hoy (limite: ' + ot.limite + '). P&L: ' + pnlSign + '$' + ot.pnlHoy.toFixed(2) + '. Detente ahora!'
    : 'Limite diario alcanzado: ' + ot.tradesHoy + '/' + ot.limite + ' trades. P&L: ' + pnlSign + '$' + ot.pnlHoy.toFixed(2) + '. Considera parar.';
  msgEl.textContent = msg;
  banner.style.display = 'flex';
}

function renderOvertradingAnalysis(ot, trades) {
  var box = document.getElementById('overtrading-analysis');
  if (!ot || !trades.length) { box.style.display = 'none'; return; }
  var limite = ot.limite;
  var diasNormales = Object.entries(ot.porFecha).filter(function(e){return e[1].length <= limite;});
  var diasExceso = Object.entries(ot.porFecha).filter(function(e){return e[1].length > limite;});
  var pnlNormal = diasNormales.reduce(function(a,e){return a + e[1].reduce(function(b,t){return b+t.pnl;},0);},0);
  var pnlExceso = diasExceso.reduce(function(a,e){return a + e[1].reduce(function(b,t){return b+t.pnl;},0);},0);
  var tsNorm = diasNormales.flatMap(function(e){return e[1];});
  var tsExc = diasExceso.flatMap(function(e){return e[1];});
  var wrNormal = tsNorm.length ? (tsNorm.filter(function(t){return t.pnl>0;}).length/tsNorm.length*100) : 0;
  var wrExceso = tsExc.length ? (tsExc.filter(function(t){return t.pnl>0;}).length/tsExc.length*100) : 0;
  box.style.display = 'block';
  var pnlNColor = pnlNormal >= 0 ? 'var(--success)' : 'var(--danger)';
  var pnlEColor = pnlExceso >= 0 ? 'var(--success)' : 'var(--danger)';
  var html = '<h3>Analisis de Sobretradeo</h3><div class="ot-analysis-grid">';
  html += '<div class="ot-col ok"><div class="ot-col-title">Dias dentro del limite</div><div class="ot-col-val">' + diasNormales.length + ' dias</div><div class="ot-col-stat">P&amp;L: <span style="color:' + pnlNColor + '">' + (pnlNormal>=0?'+':'') + '$' + pnlNormal.toFixed(2) + '</span></div><div class="ot-col-stat">Win Rate: ' + wrNormal.toFixed(1) + '%</div></div>';
  html += '<div class="ot-col danger"><div class="ot-col-title">Dias sobretradeados (&gt;' + limite + ')</div><div class="ot-col-val">' + diasExceso.length + ' dias</div><div class="ot-col-stat">P&amp;L: <span style="color:' + pnlEColor + '">' + (pnlExceso>=0?'+':'') + '$' + pnlExceso.toFixed(2) + '</span></div><div class="ot-col-stat">Win Rate: ' + wrExceso.toFixed(1) + '%</div></div></div>';
  if (diasExceso.length > 0 && pnlExceso < 0) {
    html += '<div class="ot-conclusion danger-bg"><strong>Conclusion:</strong> En tus dias de sobretradeo has perdido $' + Math.abs(pnlExceso).toFixed(2) + '. Tu rendimiento mejora cuando respetas el limite de ' + limite + ' trades diarios.</div>';
  } else if (diasExceso.length > 0) {
    html += '<div class="ot-conclusion ok-bg">Aunque sobretradeas a veces, tu P&amp;L en esos dias sigue siendo positivo. Aun asi considera si es sostenible.</div>';
  } else {
    html += '<div class="ot-conclusion ok-bg">Excelente. Siempre has operado dentro de tu limite diario de ' + limite + ' trades.</div>';
  }
  box.innerHTML = html;
}

// REVENGE TRADING DETECTION
function checkRevengeTradingToday() {
  if (curIdx === null || !db.cuentas[curIdx]) return null;
  var c = db.cuentas[curIdx];
  var hoy = new Date().toISOString().split('T')[0];
  var tradesHoy = c.trades.filter(function(t){return t.fecha === hoy;});
  if (tradesHoy.length < 2) return null;
  var consecutiveLosses = 0;
  var marginIncreasing = false;
  var lastMargin = 0;
  for (var i = tradesHoy.length - 1; i >= 0; i--) {
    if (tradesHoy[i].pnl < 0) {
      consecutiveLosses++;
      if (lastMargin > 0 && tradesHoy[i].margen > lastMargin * 1.2) marginIncreasing = true;
      lastMargin = tradesHoy[i].margen;
    } else { break; }
  }
  var lastLosses = [];
  for (var j = tradesHoy.length - 1; j >= 0 && tradesHoy[j].pnl < 0; j--) {
    lastLosses.unshift(tradesHoy[j]);
  }
  if (lastLosses.length >= 2) {
    for (var k = 1; k < lastLosses.length; k++) {
      if (lastLosses[k].margen > lastLosses[k-1].margen * 1.2) { marginIncreasing = true; break; }
    }
  }
  var pnlHoy = tradesHoy.reduce(function(a,t){return a+t.pnl;},0);
  var level = 'none';
  if (consecutiveLosses >= 3 && marginIncreasing) level = 'critical';
  else if (consecutiveLosses >= 3) level = 'warning';
  else if (consecutiveLosses >= 2 && marginIncreasing) level = 'warning';
  if (level === 'none') return null;
  return { level: level, consecutiveLosses: consecutiveLosses, marginIncreasing: marginIncreasing, pnlHoy: pnlHoy, tradesHoy: tradesHoy.length };
}

function renderRevengeWidget(revenge) {
  var w = document.getElementById('revenge-widget');
  if (!revenge) { w.style.display = 'none'; return; }
  var titulo, msg;
  if (revenge.level === 'critical') {
    titulo = 'REVENGE TRADING DETECTADO';
    msg = 'Llevas ' + revenge.consecutiveLosses + ' perdidas consecutivas' + (revenge.marginIncreasing ? ' y estas incrementando el margen' : '') + '. P&amp;L del dia: ' + (revenge.pnlHoy>=0?'+':'') + '$' + revenge.pnlHoy.toFixed(2) + '. <strong>Detente, respira y analiza antes de operar de nuevo.</strong>';
  } else {
    titulo = 'Posible Revenge Trading';
    msg = revenge.consecutiveLosses + ' perdidas consecutivas hoy' + (revenge.marginIncreasing ? ' con margen creciente' : '') + '. P&amp;L del dia: ' + (revenge.pnlHoy>=0?'+':'') + '$' + revenge.pnlHoy.toFixed(2) + '. Evalua si estas operando por frustracion.';
  }
  w.style.display = 'block';
  w.innerHTML = '<div class="ot-titulo">' + titulo + '</div><div class="ot-msg">' + msg + '</div><div class="ot-bar-wrap"><div class="ot-bar" style="width:' + Math.min(100, revenge.consecutiveLosses * 33) + '%"></div></div><div class="ot-meta">' + revenge.consecutiveLosses + ' perdidas seguidas &middot; ' + revenge.tradesHoy + ' trades hoy</div>';
  renderRevengeBanner(revenge);
}

function renderRevengeBanner(revenge) {
  var banner = document.getElementById('revenge-banner');
  var msgEl = document.getElementById('revenge-msg');
  if (!revenge) { banner.style.display = 'none'; return; }
  msgEl.textContent = revenge.level === 'critical'
    ? 'REVENGE TRADING: ' + revenge.consecutiveLosses + ' perdidas seguidas' + (revenge.marginIncreasing ? ' con margen creciente' : '') + '. Para y analiza!'
    : 'Alerta: ' + revenge.consecutiveLosses + ' perdidas consecutivas hoy. Evalua tu estado emocional.';
  banner.style.display = 'flex';
}

function checkRevengeOnTradeForm() {
  var warning = document.getElementById('revenge-trade-warning');
  var revenge = checkRevengeTradingToday();
  if (!revenge) { warning.style.display = 'none'; return; }
  if (revenge.level === 'critical') {
    warning.innerHTML = '<strong>ALERTA DE REVENGE TRADING</strong><br>Llevas ' + revenge.consecutiveLosses + ' perdidas consecutivas hoy' + (revenge.marginIncreasing ? ' y estas aumentando el margen' : '') + '. Antes de abrir esta operacion, preguntate: Estas siguiendo tu plan o estas operando por frustracion?';
  } else {
    warning.innerHTML = '<strong>Precaucion</strong><br>' + revenge.consecutiveLosses + ' perdidas seguidas hoy. Asegurate de que esta operacion sigue tu estrategia y no es una reaccion emocional.';
  }
  warning.style.display = 'block';
}

// PHOTO
function previewFoto(event) {
  var file = event.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { showToast('La imagen es muy grande (max 5MB)', 'danger'); return; }
  var reader = new FileReader();
  reader.onload = function(e) {
    pendingPhoto = e.target.result;
    document.getElementById('photo-preview-container').innerHTML = '<img src="' + pendingPhoto + '" class="photo-preview-img" alt="Trade screenshot">';
    document.getElementById('btn-remove-photo').style.display = 'block';
    document.getElementById('photo-upload-area').style.borderColor = 'var(--accent2)';
  };
  reader.readAsDataURL(file);
}

function removerFoto() {
  pendingPhoto = null;
  document.getElementById('photo-preview-container').innerHTML = '<div class="photo-placeholder"><div class="photo-icon-svg"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></div><span>Subir captura de pantalla</span><span class="photo-hint">JPG, PNG - max 5MB</span></div>';
  document.getElementById('btn-remove-photo').style.display = 'none';
  document.getElementById('in-foto').value = '';
  document.getElementById('photo-upload-area').style.borderColor = '';
}

// AI ANALYSIS
function analizarFotoConIA(trade) {
  var modal = document.getElementById('ai-modal');
  var content = document.getElementById('ai-modal-content');
  modal.style.display = 'flex';
  content.innerHTML = '<div class="ai-loading"><div class="ai-spinner"></div><p>Analizando tu trade con IA...</p></div>';
  var messages = [];
  var userContent = [];
  if (trade.foto) {
    var base64Data = trade.foto.split(',')[1];
    var mimeMatch = trade.foto.match(/data:([^;]+);/);
    var mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    userContent.push({ type: 'image', source: { type: 'base64', media_type: mimeType, data: base64Data } });
  }
  var promptText = 'Eres un analista de trading profesional. Analiza este trade y da feedback constructivo.\n\nDATOS DEL TRADE:\n- Activo: ' + trade.activo + ' (' + trade.mercado + ')\n- Direccion: ' + trade.dir + '\n- Apalancamiento: 1:' + trade.lev + '\n- Margen: $' + trade.margen + '\n- Entrada: ' + trade.entrada + ' | Salida: ' + trade.salida + '\n- P&L Bruto: ' + ((trade.pnlBruto||trade.pnl)>=0?'+':'') + '$' + (trade.pnlBruto||trade.pnl).toFixed(2) + '\n- Comision Exness: -$' + (trade.comision||0).toFixed(2) + '\n- P&L Neto: ' + (trade.pnl>=0?'+':'') + '$' + trade.pnl.toFixed(2) + '\n- Fecha: ' + trade.fecha + '\n- Notas: ' + (trade.notas || '(Sin notas)') + '\n\nPor favor responde en espanol con:\n1. Resultado del trade\n2. Analisis de gestion de riesgo\n3. Observaciones generales\n4. Fortalezas\n5. Areas de mejora\n6. Puntuacion (0-10)\n\nMaximo 300 palabras.';
  userContent.push({ type: 'text', text: promptText });
  messages.push({ role: 'user', content: userContent });
  fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'claude-sonnet-4-20250514', max_tokens: 1000, messages: messages })
  }).then(function(r){return r.json();}).then(function(data) {
    var text = (data.content || []).map(function(b){return b.text||'';}).join('') || 'Error al obtener respuesta.';
    var pnlClass = trade.pnl >= 0 ? 'pos' : 'neg';
    var pnlSign = trade.pnl >= 0 ? '+' : '';
    var photoHtml = trade.foto ? '<img src="' + trade.foto + '" class="ai-trade-photo" alt="Trade">' : '';
    content.innerHTML = '<div class="ai-trade-header"><div class="ai-trade-info"><strong>' + trade.activo + '</strong> &middot; ' + trade.dir + ' &middot; 1:' + trade.lev + '</div><div class="ai-trade-pnl ' + pnlClass + '">' + pnlSign + '$' + trade.pnl.toFixed(2) + '</div></div>' + photoHtml + '<div class="ai-response">' + formatAIResponse(text) + '</div>';
  }).catch(function(err) {
    content.innerHTML = '<div class="ai-error">Error al conectar con la IA: ' + err.message + '<br><small>Verifica tu conexion a internet.</small></div>';
  });
}

function formatAIResponse(text) {
  return text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>').replace(/^/, '<p>').replace(/$/, '</p>');
}

function closeAiModal(e) {
  if (!e || e.target === document.getElementById('ai-modal')) {
    document.getElementById('ai-modal').style.display = 'none';
  }
}

function closeTradeModal(e) {
  if (!e || e.target === document.getElementById('trade-modal')) {
    document.getElementById('trade-modal').style.display = 'none';
  }
}

// COMMISSION LABEL
function updateCommLabel() {
  var el = document.getElementById('comm-type-label');
  if (!el) return;
  if (curIdx === null || !db.cuentas[curIdx]) { el.textContent = 'Activa una cuenta'; return; }
  var c = db.cuentas[curIdx];
  var TL = { standard:'Standard', standard_plus:'Standard+', pro:'Pro', raw_spread:'Raw Spread', zero:'Zero' };
  var mer = (document.getElementById('in-mercado') || {}).value || 'crypto';
  var rate = ((EXNESS_SPREAD[c.tipo||'standard'][mer] || 0.001) * 100).toFixed(3);
  el.textContent = (TL[c.tipo||'standard'] || 'Standard') + ' - ' + rate + '% del notional';
}

// TRADING
function actualizarActivos() {
  var mer = document.getElementById('in-mercado').value;
  var sel = document.getElementById('in-activo');
  sel.innerHTML = ACTIVOS[mer].map(function(a){return '<option value="' + a + '">' + a + '</option>';}).join('');
  updateCommLabel();
  previewPnl();
}

function setDir(dir) {
  document.getElementById('in-dir').value = dir;
  document.getElementById('btn-long').className = 'dir-btn' + (dir === 'LONG' ? ' active long' : '');
  document.getElementById('btn-short').className = 'dir-btn' + (dir === 'SHORT' ? ' active short' : '');
  previewPnl();
}

function calcPnl(m, e, s, l, dir) {
  if (!m || !e || !s || e === 0) return 0;
  var varP = dir === 'LONG' ? (s / e - 1) : (1 - s / e);
  return m * varP * l;
}

function previewPnl() {
  var m = parseFloat(document.getElementById('in-monto').value);
  var e = parseFloat(document.getElementById('in-ent').value);
  var s = parseFloat(document.getElementById('in-sal').value);
  var l = parseFloat(document.getElementById('in-lev').value);
  var d = document.getElementById('in-dir').value;
  var mer = document.getElementById('in-mercado').value;
  var accType = (curIdx !== null && db.cuentas[curIdx]) ? db.cuentas[curIdx].tipo : 'standard';
  var bruto = calcPnl(m, e, s, l, d);
  var comm = (!isNaN(m) && !isNaN(l) && m > 0) ? calcCommission(m, l, mer, accType) : 0;
  var neto = bruto - comm;
  function setVal(id, val, color) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = (val >= 0 ? '+' : '') + '$' + val.toFixed(2);
    el.style.color = color || (val >= 0 ? 'var(--success)' : 'var(--danger)');
  }
  setVal('bruto-preview', bruto);
  var commEl = document.getElementById('comm-preview');
  if (commEl) { commEl.textContent = '-$' + comm.toFixed(4); commEl.style.color = 'var(--warning)'; }
  setVal('pnl-preview', neto);
}

function ejecutarTrade() {
  if (curIdx === null) return showToast('Activa una cuenta primero', 'danger');
  var m = parseFloat(document.getElementById('in-monto').value);
  var e = parseFloat(document.getElementById('in-ent').value);
  var s = parseFloat(document.getElementById('in-sal').value);
  var l = parseFloat(document.getElementById('in-lev').value);
  var d = document.getElementById('in-dir').value;
  var mer = document.getElementById('in-mercado').value;
  if (!m || !e || !s || isNaN(m) || isNaN(e) || isNaN(s)) return showToast('Completa todos los campos financieros', 'danger');
  var accType = db.cuentas[curIdx].tipo || 'standard';
  var pnlBruto = calcPnl(m, e, s, l, d);
  var comision = calcCommission(m, l, mer, accType);
  var pnl = pnlBruto - comision;
  var trade = {
    id: Date.now(),
    activo: document.getElementById('in-activo').value,
    mercado: mer, dir: d, lev: l, margen: m,
    entrada: e, salida: s,
    sl: parseFloat(document.getElementById('in-sl').value) || null,
    tp: parseFloat(document.getElementById('in-tp').value) || null,
    timeframe: document.getElementById('in-tf').value || null,
    pnlBruto: parseFloat(pnlBruto.toFixed(4)),
    comision: parseFloat(comision.toFixed(4)),
    pnl: parseFloat(pnl.toFixed(4)),
    fecha: document.getElementById('in-fecha').value,
    notas: document.getElementById('in-notas').value,
    foto: pendingPhoto || null,
    emoBefore: document.getElementById('in-emo-before').value || null,
    emoAfter: document.getElementById('in-emo-after').value || null,
    confianza: parseInt(document.getElementById('in-confianza').value) || null
  };
  db.cuentas[curIdx].trades.push(trade);
  save();
  updateHeaderAcc();
  ['in-monto','in-ent','in-sal','in-notas','in-sl','in-tp','in-confianza'].forEach(function(id){document.getElementById(id).value='';});
  ['in-tf','in-emo-before','in-emo-after'].forEach(function(id){document.getElementById(id).value='';});
  ['pnl-preview','bruto-preview'].forEach(function(id){var el=document.getElementById(id);if(el){el.textContent='$0.00';el.style.color='';}});
  var cp = document.getElementById('comm-preview');
  if (cp) cp.textContent = '-$0.00';
  removerFoto();
  showToast('Trade registrado: ' + (pnl >= 0 ? '+' : '') + '$' + pnl.toFixed(2));
  updateDash();
  nav('inicio');
}

function eliminarTrade(id) {
  if (!confirm('Eliminar esta operacion?')) return;
  db.cuentas[curIdx].trades = db.cuentas[curIdx].trades.filter(function(t){return t.id !== id;});
  save(); updateHeaderAcc(); filtrarHistorial();
}

// TRADE DETAIL MODAL
function verDetalleTrade(id) {
  if (curIdx === null) return;
  var trade = db.cuentas[curIdx].trades.find(function(t){return t.id === id;});
  if (!trade) return;
  var modal = document.getElementById('trade-modal');
  var content = document.getElementById('trade-modal-content');
  document.getElementById('modal-trade-title').textContent = trade.activo + ' - ' + trade.dir + ' - 1:' + trade.lev;
  var photoHtml = trade.foto ? '<div class="modal-photo-wrap"><img src="' + trade.foto + '" class="modal-trade-photo" alt="Captura del trade"></div>' : '';
  var pnlBruto = trade.pnlBruto || trade.pnl;
  var pnlBColor = pnlBruto >= 0 ? 'var(--success)' : 'var(--danger)';
  var pnlClass = trade.pnl >= 0 ? 'success-text' : 'danger-text';
  var html = photoHtml + '<div class="modal-trade-grid">';
  html += '<div class="modal-stat"><span>Fecha</span><strong>' + trade.fecha + '</strong></div>';
  html += '<div class="modal-stat"><span>Mercado</span><strong>' + trade.mercado + '</strong></div>';
  html += '<div class="modal-stat"><span>Entrada</span><strong>' + trade.entrada + '</strong></div>';
  html += '<div class="modal-stat"><span>Salida</span><strong>' + trade.salida + '</strong></div>';
  html += '<div class="modal-stat"><span>Margen</span><strong>$' + trade.margen.toFixed(2) + '</strong></div>';
  html += '<div class="modal-stat"><span>Apalancamiento</span><strong>1:' + trade.lev + '</strong></div>';
  if (trade.timeframe) html += '<div class="modal-stat"><span>Timeframe</span><strong>' + trade.timeframe + '</strong></div>';
  if (trade.sl) html += '<div class="modal-stat"><span>SL</span><strong>' + trade.sl + '</strong></div>';
  if (trade.tp) html += '<div class="modal-stat"><span>TP</span><strong>' + trade.tp + '</strong></div>';
  html += '<div class="modal-stat"><span>P&amp;L Bruto</span><strong style="color:' + pnlBColor + '">' + (pnlBruto>=0?'+':'') + '$' + pnlBruto.toFixed(2) + '</strong></div>';
  html += '<div class="modal-stat"><span>Comision</span><strong style="color:var(--warning)">-$' + (trade.comision||0).toFixed(4) + '</strong></div>';
  html += '<div class="modal-stat full"><span>P&amp;L Neto</span><strong class="' + pnlClass + '" style="font-size:1.4rem">' + (trade.pnl>=0?'+':'') + '$' + trade.pnl.toFixed(2) + '</strong></div>';
  if (trade.emoBefore) html += '<div class="modal-stat"><span>Emocion Antes</span><strong>' + trade.emoBefore + '</strong></div>';
  if (trade.emoAfter) html += '<div class="modal-stat"><span>Emocion Despues</span><strong>' + trade.emoAfter + '</strong></div>';
  if (trade.confianza) html += '<div class="modal-stat"><span>Confianza</span><strong>' + trade.confianza + '/10</strong></div>';
  if (trade.notas) html += '<div class="modal-stat full"><span>Notas</span><strong style="font-family:var(--font-main);font-size:0.9rem;font-weight:400">' + trade.notas + '</strong></div>';
  html += '</div><div class="modal-actions"><button class="btn-action" onclick="analizarTradeIA(' + id + ')">Analizar con IA</button></div>';
  content.innerHTML = html;
  modal.style.display = 'flex';
}

function analizarTradeIA(id) {
  var trade = db.cuentas[curIdx].trades.find(function(t){return t.id === id;});
  if (trade) analizarFotoConIA(trade);
}

// EXPORT CSV
function exportarCSV() {
  if (curIdx === null || !db.cuentas[curIdx]) return showToast('No hay cuenta activa', 'danger');
  var c = db.cuentas[curIdx];
  if (!c.trades.length) return showToast('No hay operaciones para exportar', 'danger');
  var headers = ['Fecha','Activo','Mercado','Direccion','Apalancamiento','Margen','Entrada','Salida','SL','TP','Timeframe','PnL Bruto','Comision','PnL Neto','Emocion Antes','Emocion Despues','Confianza','Notas'];
  var rows = c.trades.map(function(t) {
    return [t.fecha, t.activo, t.mercado, t.dir, '1:'+t.lev, t.margen.toFixed(2), t.entrada, t.salida, t.sl||'', t.tp||'', t.timeframe||'', (t.pnlBruto||t.pnl).toFixed(2), (t.comision||0).toFixed(4), t.pnl.toFixed(2), t.emoBefore||'', t.emoAfter||'', t.confianza||'', (t.notas||'').replace(/,/g,';').replace(/\n/g,' ')];
  });
  var csv = [headers].concat(rows).map(function(r){return r.join(',');}).join('\n');
  var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = c.nombre + '_' + new Date().toISOString().split('T')[0] + '.csv';
  a.click(); URL.revokeObjectURL(url);
  showToast('CSV exportado correctamente');
}

// DASHBOARD
function updateDash() {
  updateHeaderAcc();
  if (curIdx === null || !db.cuentas[curIdx]) {
    document.getElementById('txt-cuenta-activa').textContent = 'Selecciona una cuenta en configuracion';
    document.getElementById('overtrading-widget').style.display = 'none';
    document.getElementById('revenge-widget').style.display = 'none';
    document.getElementById('overtrading-banner').style.display = 'none';
    document.getElementById('revenge-banner').style.display = 'none';
    return;
  }
  var c = db.cuentas[curIdx];
  var trades = c.trades;
  var totalPnl = trades.reduce(function(a,t){return a+t.pnl;},0);
  var totalComm = trades.reduce(function(a,t){return a+(t.comision||0);},0);
  var wins = trades.filter(function(t){return t.pnl>0;});
  var losses = trades.filter(function(t){return t.pnl<=0;});
  var wr = trades.length ? wins.length / trades.length * 100 : 0;
  var grossWin = wins.reduce(function(a,t){return a+t.pnl;},0);
  var grossLoss = Math.abs(losses.reduce(function(a,t){return a+t.pnl;},0));
  var pf = grossLoss > 0 ? (grossWin/grossLoss).toFixed(2) : (wins.length > 0 ? '\u221E' : '\u2014');

  document.getElementById('txt-cuenta-activa').textContent = c.nombre;
  document.getElementById('dash-balance').textContent = '$' + (c.inicial + totalPnl).toFixed(2);
  var pnlEl = document.getElementById('dash-pnl');
  pnlEl.textContent = (totalPnl >= 0 ? '+' : '') + '$' + totalPnl.toFixed(2);
  pnlEl.style.color = totalPnl >= 0 ? 'var(--success)' : 'var(--danger)';
  document.getElementById('dash-wr').textContent = wr.toFixed(1) + '%';
  document.getElementById('dash-trades').textContent = trades.length;
  document.getElementById('dash-pf').textContent = pf;
  document.getElementById('dash-comm').textContent = '-$' + totalComm.toFixed(2);

  var dPnl = calcDailyWeeklyMonthly(trades);
  var setDPnl = function(id, val) {
    var el = document.getElementById(id);
    el.textContent = (val >= 0 ? '+' : '') + '$' + val.toFixed(2);
    el.style.color = val >= 0 ? 'var(--success)' : 'var(--danger)';
  };
  setDPnl('dash-pnl-diario', dPnl.daily);
  setDPnl('dash-pnl-semanal', dPnl.weekly);
  setDPnl('dash-pnl-mensual', dPnl.monthly);

  // Overtrading
  var ot = checkOvertrading();
  renderOvertradingWidget(ot);

  // Revenge trading
  var revenge = checkRevengeTradingToday();
  renderRevengeWidget(revenge);

  // Streaks
  var wStreak = 0, lStreak = 0, curW = 0, curL = 0;
  trades.forEach(function(t) {
    if (t.pnl > 0) { curW++; curL=0; wStreak=Math.max(wStreak,curW); }
    else { curL++; curW=0; lStreak=Math.max(lStreak,curL); }
  });
  document.getElementById('dash-wstreak').textContent = wStreak;
  document.getElementById('dash-lstreak').textContent = lStreak;

  // Equity chart in dashboard
  renderDashEquityChart('c-equity-dash', trades, c.inicial);

  // Last trades (clickeable)
  var list = document.getElementById('lista-trades-dash');
  if (!trades.length) {
    list.innerHTML = '<div class="empty-state">Sin operaciones registradas. Ve a Nueva Orden para guardar tu primer trade.</div>';
  } else {
    var html = '';
    trades.slice(-6).reverse().forEach(function(t) {
      var pnlCls = t.pnl >= 0 ? 'pos' : 'neg';
      var pnlSign = t.pnl >= 0 ? '+' : '';
      var badgeCls = 'badge-' + t.dir.toLowerCase();
      html += '<div class="trade-item" onclick="verDetalleTrade(' + t.id + ')"><div class="t-left"><span class="t-activo">' + t.activo + ' <span class="badge ' + badgeCls + '">' + t.dir + '</span></span><span class="t-meta">' + t.fecha + ' &middot; 1:' + t.lev + '</span></div><span class="t-pnl ' + pnlCls + '">' + pnlSign + '$' + t.pnl.toFixed(2) + '</span></div>';
    });
    list.innerHTML = html;
  }
}

// Dashboard equity chart (simple bar chart using Chart.js)
function renderDashEquityChart(id, trades, inicial) {
  destroyChart(id);
  var canvas = document.getElementById(id);
  if (!canvas || !trades || trades.length === 0) {
    if (canvas && canvas.parentElement) canvas.parentElement.innerHTML = '<div style="padding:20px;text-align:center;color:#666;">Sin trades</div>';
    return;
  }
  var bal = inicial;
  var vals = [inicial];
  trades.forEach(function(t) { bal += t.pnl; vals.push(parseFloat(bal.toFixed(2))); });
  var labels = vals.map(function(v,i){return i;});
  var lineColor = vals[vals.length-1] >= inicial ? '#22c55e' : '#ef4444';
  charts[id] = new Chart(canvas, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [{
        data: vals,
        borderColor: lineColor,
        backgroundColor: lineColor + '20',
        fill: true, tension: 0.2, pointRadius: 1.5,
        pointBackgroundColor: vals.map(function(v){return v >= inicial ? '#22c55e' : '#ef4444';})
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#7d8590', font: { size: 8 }, maxRotation: 0 }, grid: { color: '#21262d' } },
        y: { ticks: { color: '#7d8590', font: { size: 9 }, callback: function(v){return '$'+v;} }, grid: { color: '#21262d' } }
      }
    }
  });
}

// HISTORIAL with pagination and search
function filtrarHistorial() {
  if (curIdx === null || !db.cuentas[curIdx]) {
    document.getElementById('tabla-historial').innerHTML = '<div class="empty-state">No hay cuenta activa</div>';
    document.getElementById('historial-pagination').innerHTML = '';
    return;
  }
  var c = db.cuentas[curIdx];
  var filM = document.getElementById('fil-mercado').value;
  var filR = document.getElementById('fil-res').value;
  var filBuscar = (document.getElementById('fil-buscar').value || '').trim().toUpperCase();

  var trades = c.trades.slice().reverse();
  if (filM) trades = trades.filter(function(t){return t.mercado === filM;});
  if (filR === 'win') trades = trades.filter(function(t){return t.pnl > 0;});
  if (filR === 'loss') trades = trades.filter(function(t){return t.pnl <= 0;});
  if (filBuscar) trades = trades.filter(function(t){return t.activo.toUpperCase().indexOf(filBuscar) !== -1;});

  var cont = document.getElementById('tabla-historial');
  var pagCont = document.getElementById('historial-pagination');
  if (!trades.length) { cont.innerHTML = '<div class="empty-state">No hay operaciones con estos filtros</div>'; pagCont.innerHTML = ''; return; }

  // Pagination
  var totalPages = Math.ceil(trades.length / TRADES_PER_PAGE);
  if (historialPage > totalPages) historialPage = totalPages;
  var start = (historialPage - 1) * TRADES_PER_PAGE;
  var pageTrades = trades.slice(start, start + TRADES_PER_PAGE);

  var html = '<table class="tabla-hist"><thead><tr><th>Fecha</th><th>Activo</th><th>Mercado</th><th>Dir.</th><th>Apal.</th><th>Margen</th><th>Entrada</th><th>Salida</th><th>Comis.</th><th>P&amp;L Neto</th><th></th></tr></thead><tbody>';
  pageTrades.forEach(function(t) {
    var pnlCls = t.pnl >= 0 ? 'success-text' : 'danger-text';
    var pnlSign = t.pnl >= 0 ? '+' : '';
    var fotoDot = t.foto ? ' <span class="has-foto-dot" title="Tiene captura"></span>' : '';
    html += '<tr onclick="verDetalleTrade(' + t.id + ')" style="cursor:pointer">';
    html += '<td>' + t.fecha + '</td>';
    html += '<td><strong>' + t.activo + '</strong>' + fotoDot + '</td>';
    html += '<td><span class="badge badge-' + t.mercado + '">' + t.mercado + '</span></td>';
    html += '<td><span class="badge badge-' + t.dir.toLowerCase() + '">' + t.dir + '</span></td>';
    html += '<td class="mono">1:' + t.lev + '</td>';
    html += '<td class="mono">$' + t.margen.toFixed(2) + '</td>';
    html += '<td class="mono">' + t.entrada + '</td>';
    html += '<td class="mono">' + t.salida + '</td>';
    html += '<td class="mono" style="color:var(--warning)">-$' + (t.comision||0).toFixed(3) + '</td>';
    html += '<td class="mono ' + pnlCls + '">' + pnlSign + '$' + t.pnl.toFixed(2) + '</td>';
    html += '<td onclick="event.stopPropagation()"><button class="btn-del" onclick="eliminarTrade(' + t.id + ')">&#10005;</button></td>';
    html += '</tr>';
  });
  html += '</tbody></table>';
  cont.innerHTML = html;

  // Render pagination
  if (totalPages <= 1) { pagCont.innerHTML = ''; return; }
  var pagHtml = '<button onclick="historialGoPage(1)" ' + (historialPage===1?'disabled':'') + '>&laquo;</button>';
  pagHtml += '<button onclick="historialGoPage(' + (historialPage-1) + ')" ' + (historialPage===1?'disabled':'') + '>&lsaquo;</button>';
  pagHtml += '<span class="page-info">' + historialPage + ' / ' + totalPages + '</span>';
  pagHtml += '<button onclick="historialGoPage(' + (historialPage+1) + ')" ' + (historialPage===totalPages?'disabled':'') + '>&rsaquo;</button>';
  pagHtml += '<button onclick="historialGoPage(' + totalPages + ')" ' + (historialPage===totalPages?'disabled':'') + '>&raquo;</button>';
  pagCont.innerHTML = pagHtml;
}

function historialGoPage(p) {
  historialPage = p;
  filtrarHistorial();
}

// STATS (Analisis)
function updateStats() {
  if (curIdx === null || !db.cuentas[curIdx]) return;
  var c = db.cuentas[curIdx];
  var trades = c.trades;
  if (!trades.length) return;

  var wins = trades.filter(function(t){return t.pnl>0;});
  var losses = trades.filter(function(t){return t.pnl<=0;});
  var wr = wins.length / trades.length * 100;
  var grossWin = wins.reduce(function(a,t){return a+t.pnl;},0);
  var grossLoss = Math.abs(losses.reduce(function(a,t){return a+t.pnl;},0));
  var pf = grossLoss > 0 ? grossWin/grossLoss : (wins.length > 0 ? Infinity : 0);
  var avgWin = wins.length ? grossWin/wins.length : 0;
  var avgLoss = losses.length ? grossLoss/losses.length : 0;
  var exp = (wr/100)*avgWin - ((1-wr/100)*avgLoss);

  // Drawdown
  var peak = c.inicial, maxDD = 0, bal = c.inicial;
  trades.forEach(function(t) {
    bal += t.pnl;
    if (bal > peak) peak = bal;
    var dd = (peak-bal)/peak*100;
    if (dd > maxDD) maxDD = dd;
  });

  // Streaks
  var wStreak = 0, lStreak = 0, curW = 0, curL = 0;
  trades.forEach(function(t) {
    if (t.pnl > 0) { curW++; curL=0; wStreak=Math.max(wStreak,curW); }
    else { curL++; curW=0; lStreak=Math.max(lStreak,curL); }
  });

  // Update stat elements
  document.getElementById('st-wr').textContent = wr.toFixed(1) + '%';
  document.getElementById('wr-fill').style.width = wr.toFixed(1) + '%';
  document.getElementById('st-pf').textContent = isFinite(pf) ? pf.toFixed(2) : '\u221E';
  document.getElementById('st-exp').textContent = (exp >= 0 ? '+' : '') + '$' + exp.toFixed(2);
  document.getElementById('st-exp').className = exp >= 0 ? 'success-text' : 'danger-text';
  document.getElementById('st-dd').textContent = maxDD.toFixed(1) + '%';
  document.getElementById('st-best').textContent = '+$' + Math.max.apply(null, trades.map(function(t){return t.pnl;})).toFixed(2);
  document.getElementById('st-worst').textContent = '$' + Math.min.apply(null, trades.map(function(t){return t.pnl;})).toFixed(2);
  document.getElementById('st-wstreak').textContent = wStreak;
  document.getElementById('st-lstreak').textContent = lStreak;
  document.getElementById('st-avg-win').textContent = '+$' + avgWin.toFixed(2);
  document.getElementById('st-avg-loss').textContent = '-$' + avgLoss.toFixed(2);
  document.getElementById('st-rr').textContent = calcAvgRR(trades);

  // PSICOTRADING STATS
  renderPsicotradingStats(trades);

  // Overtrading analysis
  var ot = checkOvertrading();
  renderOvertradingAnalysis(ot, trades);

  // Charts
  setTimeout(function() {
    renderEquityChartJS('c-equity', trades, c.inicial);
    renderWinLossPie('c-pie', trades);
    renderAssetBarChart('c-activo', trades);
    renderDayOfWeekChart('c-diasemana', trades);
    renderCalendarChart('c-calendar', trades);
    renderHeatmapChart('c-heatmap', trades);
  }, 50);

  renderTablaActivos(trades);
}

// PSICOTRADING STATS (NEW)
function renderPsicotradingStats(trades) {
  var goodEmotions = ['calmado', 'confiado', 'satisfecho', 'contento', 'orgulloso'];
  var badEmotions = ['ansioso', 'frustrado', 'impulsivo', 'nervioso', 'cansado', 'arrepentido', 'confuso'];

  // Trades ganados con buena emocion antes
  var winsGoodEmo = trades.filter(function(t) {
    return t.pnl > 0 && t.emoBefore && goodEmotions.indexOf(t.emoBefore) !== -1;
  }).length;
  var totalWithEmoBefore = trades.filter(function(t){return t.emoBefore;}).length;

  // Trades perdidos con mala emocion antes
  var lossesBadEmo = trades.filter(function(t) {
    return t.pnl <= 0 && t.emoBefore && badEmotions.indexOf(t.emoBefore) !== -1;
  }).length;

  // Confianza promedio
  var confianzaTrades = trades.filter(function(t){return t.confianza && t.confianza > 0;});
  var avgConfianza = confianzaTrades.length
    ? (confianzaTrades.reduce(function(a,t){return a+t.confianza;},0) / confianzaTrades.length).toFixed(1)
    : '\u2014';

  // Score emocional: % de trades con buena emocion que fueron ganadores
  var tradesWithGoodEmo = trades.filter(function(t){return t.emoBefore && goodEmotions.indexOf(t.emoBefore) !== -1;});
  var winsWithGoodEmo = tradesWithGoodEmo.filter(function(t){return t.pnl > 0;}).length;
  var scoreEmo = tradesWithGoodEmo.length > 0
    ? (winsWithGoodEmo / tradesWithGoodEmo.length * 100).toFixed(0) + '%'
    : '\u2014';

  document.getElementById('st-psy-good').textContent = totalWithEmoBefore > 0
    ? winsGoodEmo + '/' + totalWithEmoBefore
    : '\u2014';
  document.getElementById('st-psy-bad').textContent = totalWithEmoBefore > 0
    ? lossesBadEmo + '/' + totalWithEmoBefore
    : '\u2014';
  document.getElementById('st-confianza').textContent = avgConfianza + (avgConfianza !== '\u2014' ? '/10' : '');
  document.getElementById('st-score-emo').textContent = scoreEmo;
}

// TABLA DE ACTIVOS (single definition)
function renderTablaActivos(trades) {
  var tabla = document.getElementById('tabla-activos');
  if (!tabla || !trades || !trades.length) return;
  var map = {};
  trades.forEach(function(t) {
    var act = t.activo || 'Unknown';
    if (!map[act]) map[act] = {trades:0,wins:0,pnl:0};
    map[act].trades++;
    if (t.pnl > 0) map[act].wins++;
    map[act].pnl += t.pnl;
  });
  var rows = Object.entries(map).sort(function(a,b){return b[1].pnl-a[1].pnl;});
  var html = '<table class="tabla-activos-tbl"><thead><tr><th>Activo</th><th>Trades</th><th>Win Rate</th><th>P&amp;L</th></tr></thead><tbody>';
  rows.forEach(function(r) {
    var activo = r[0], s = r[1];
    var wrA = s.trades > 0 ? (s.wins/s.trades*100).toFixed(0) + '%' : '0%';
    var color = s.pnl >= 0 ? 'var(--success)' : 'var(--danger)';
    html += '<tr><td>' + activo + '</td><td>' + s.trades + '</td><td>' + wrA + '</td><td style="color:' + color + '">' + (s.pnl>=0?'+':'') + '$' + s.pnl.toFixed(2) + '</td></tr>';
  });
  html += '</tbody></table>';
  tabla.innerHTML = html;
}

// CHART HELPERS
function destroyChart(id) {
  try { if (charts[id]) { charts[id].destroy(); delete charts[id]; } } catch(e) {}
}

function renderEquityChartJS(id, trades, inicial) {
  destroyChart(id);
  var canvas = document.getElementById(id);
  if (!canvas || !trades || trades.length === 0) return;
  var bal = inicial;
  var vals = [inicial];
  trades.forEach(function(t) { bal += t.pnl; vals.push(parseFloat(bal.toFixed(2))); });
  var labels = vals.map(function(v,i){return i+1;});
  var lineColor = vals[vals.length-1] >= inicial ? '#22c55e' : '#ef4444';
  charts[id] = new Chart(canvas, {
    type: 'line',
    data: { labels: labels, datasets: [{ data: vals, borderColor: lineColor, backgroundColor: lineColor + '20', fill: true, tension: 0.1, pointRadius: 2, pointBackgroundColor: vals.map(function(v){return v >= inicial ? '#22c55e' : '#ef4444';}) }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#7d8590', font: { size: 9 }, maxRotation: 0 }, grid: { color: '#21262d' } }, y: { ticks: { color: '#7d8590', font: { size: 10 }, callback: function(v){return '$'+v;} }, grid: { color: '#21262d' } } } }
  });
}

function renderWinLossPie(id, trades) {
  destroyChart(id);
  var canvas = document.getElementById(id);
  if (!canvas) return;
  var w = trades.filter(function(t){return t.pnl>0;}).length;
  var l = trades.filter(function(t){return t.pnl<=0;}).length;
  if (w === 0 && l === 0) return;
  charts[id] = new Chart(canvas, {
    type: 'doughnut',
    data: { labels: ['Ganados', 'Perdidos'], datasets: [{ data: [w, l], backgroundColor: ['#22c55e', '#ef4444'], borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { color: '#fff' } } } }
  });
}

function renderAssetBarChart(id, trades) {
  destroyChart(id);
  var canvas = document.getElementById(id);
  if (!canvas || !trades || trades.length === 0) return;
  var map = {};
  trades.forEach(function(t) { var a = t.activo||'?'; map[a] = (map[a]||0) + t.pnl; });
  var sorted = Object.entries(map).sort(function(a,b){return b[1]-a[1];});
  var labels = sorted.map(function(x){return x[0];});
  var data = sorted.map(function(x){return x[1];});
  var colors = data.map(function(v){return v >= 0 ? '#22c55e' : '#ef4444';});
  charts[id] = new Chart(canvas, {
    type: 'bar',
    data: { labels: labels, datasets: [{ data: data, backgroundColor: colors, borderRadius: 4 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#7d8590', font: { size: 10 } }, grid: { display: false } }, y: { ticks: { color: '#7d8590', callback: function(v){return '$'+v;} }, grid: { color: '#21262d' } } } }
  });
}

function renderDayOfWeekChart(id, trades) {
  destroyChart(id);
  var canvas = document.getElementById(id);
  if (!canvas || !trades || trades.length === 0) return;
  var days = ['Domingo','Lunes','Martes','Miercoles','Jueves','Viernes','Sabado'];
  var pnlByDay = [0,0,0,0,0,0,0];
  trades.forEach(function(t) { if (!t.fecha) return; var d = new Date(t.fecha); pnlByDay[d.getDay()] += t.pnl; });
  charts[id] = new Chart(canvas, {
    type: 'bar',
    data: { labels: days, datasets: [{ data: pnlByDay, backgroundColor: pnlByDay.map(function(v){return v >= 0 ? '#22c55e' : '#ef4444';}), borderRadius: 4 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#7d8590', font: { size: 10 } }, grid: { display: false } }, y: { ticks: { color: '#7d8590', callback: function(v){return '$'+v;} }, grid: { color: '#21262d' } } } }
  });
}

function renderCalendarChart(id, trades) {
  destroyChart(id);
  var canvas = document.getElementById(id);
  if (!canvas || !trades || trades.length === 0) {
    if (canvas && canvas.parentElement) canvas.parentElement.innerHTML = '<div style="padding:20px;text-align:center;color:#666;">Sin trades</div>';
    return;
  }
  var pnlByDate = {};
  trades.forEach(function(t) { if (!t.fecha) return; var d = new Date(t.fecha); if (isNaN(d.getTime())) return; var ds = d.toISOString().split('T')[0]; pnlByDate[ds] = (pnlByDate[ds]||0) + t.pnl; });
  var now = new Date();
  var last30 = [];
  for (var i = 29; i >= 0; i--) { var d = new Date(now); d.setDate(d.getDate()-i); var ds = d.toISOString().split('T')[0]; last30.push({date:ds, pnl:pnlByDate[ds]||0, day:d.getDate()}); }
  var data = last30.map(function(d){return d.pnl;});
  var colors = data.map(function(v){return v >= 0 ? '#22c55e' : '#ef4444';});
  charts[id] = new Chart(canvas, {
    type: 'bar',
    data: { labels: last30.map(function(d){return d.day;}), datasets: [{ data: data, backgroundColor: colors.map(function(c){return c+'33';}), borderColor: colors, borderWidth: 1, borderRadius: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#7d8590', font: { size: 9 }, maxRotation: 0 }, grid: { color: '#21262d' } }, y: { ticks: { color: '#7d8590', font: { size: 10 }, callback: function(v){return '$'+v;} }, grid: { color: '#21262d' } } } }
  });
}

function renderHeatmapChart(id, trades) {
  destroyChart(id);
  var canvas = document.getElementById(id);
  if (!canvas || !trades || trades.length === 0) {
    if (canvas && canvas.parentElement) canvas.parentElement.innerHTML = '<div style="padding:20px;text-align:center;color:#666;">Sin trades</div>';
    return;
  }
  var pnlByDate = {};
  trades.forEach(function(t) { if (!t.fecha) return; var d = new Date(t.fecha); if (isNaN(d.getTime())) return; var ds = d.toISOString().split('T')[0]; pnlByDate[ds] = (pnlByDate[ds]||0) + t.pnl; });
  var now = new Date();
  var labels = [], data = [], bgColors = [];
  var dayNames = ['Dom','Lun','Mar','Mie','Jue','Vie','Sab'];
  for (var i = 13; i >= 0; i--) { var d = new Date(now); d.setDate(d.getDate()-i); var ds = d.toISOString().split('T')[0]; labels.push(dayNames[d.getDay()]+' '+d.getDate()); var pnl = pnlByDate[ds]||0; data.push(pnl); bgColors.push(pnl >= 0 ? '#22c55e' : '#ef4444'); }
  charts[id] = new Chart(canvas, {
    type: 'bar',
    data: { labels: labels, datasets: [{ data: data, backgroundColor: bgColors.map(function(c){return c+'55';}), borderColor: bgColors, borderWidth: 1, borderRadius: 3 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: '#7d8590', font: { size: 10 }, maxRotation: 30 }, grid: { color: '#21262d' } }, y: { ticks: { color: '#7d8590', font: { size: 10 }, callback: function(v){return '$'+v;} }, grid: { color: '#21262d' } } } }
  });
}

// ESTRATEGIAS
function crearEstrategia() {
  var nombre = document.getElementById('estrategia-nombre').value.trim();
  var desc = document.getElementById('estrategia-desc').value.trim();
  var tf = document.getElementById('estrategia-tf').value;
  if (!nombre) return showToast('Ingresa un nombre', 'danger');
  if (!db.estrategias) db.estrategias = [];
  db.estrategias.push({ nombre: nombre, desc: desc, tf: tf, fechaCreacion: new Date().toISOString().split('T')[0] });
  save();
  document.getElementById('estrategia-nombre').value = '';
  document.getElementById('estrategia-desc').value = '';
  document.getElementById('estrategia-tf').value = '5m';
  renderEstrategias();
  showToast('Estrategia creada: ' + nombre);
}

function renderEstrategias() {
  var container = document.getElementById('lista-estrategias');
  if (!db.estrategias || !db.estrategias.length) {
    container.innerHTML = '<div class="empty-state">Sin estrategias creadas</div>';
    return;
  }
  var html = '';
  db.estrategias.forEach(function(e, i) {
    html += '<div class="estrategia-item"><div class="estrategia-info"><div class="estrategia-nombre">' + e.nombre + '</div><div class="estrategia-meta">TF: ' + e.tf + ' &middot; Creada: ' + e.fechaCreacion + '</div>';
    if (e.desc) html += '<div class="estrategia-desc">' + e.desc + '</div>';
    html += '</div><div class="estrategia-actions"><button class="btn-del" onclick="eliminarEstrategia(' + i + ')">Eliminar</button></div></div>';
  });
  container.innerHTML = html;
}

function eliminarEstrategia(idx) {
  if (!confirm('Eliminar esta estrategia?')) return;
  db.estrategias.splice(idx, 1);
  save();
  renderEstrategias();
  renderStatsEstrategia();
}

function renderStatsEstrategia() {
  var container = document.getElementById('stats-por-estrategia');
  if (!db.estrategias || !db.estrategias.length || curIdx === null || !db.cuentas[curIdx]) {
    container.innerHTML = '<div class="empty-state">Crea estrategias y selecciona una cuenta para ver estadisticas</div>';
    return;
  }
  var trades = db.cuentas[curIdx].trades;
  var stats = db.estrategias.map(function(e) {
    var strats = trades.filter(function(t){return t.notas && t.notas.toLowerCase().indexOf(e.nombre.toLowerCase()) !== -1;});
    var w = strats.filter(function(t){return t.pnl>0;});
    var pnl = strats.reduce(function(a,t){return a+t.pnl;},0);
    return { nombre: e.nombre, trades: strats.length, wins: w.length, pnl: pnl, tf: e.tf };
  }).filter(function(s){return s.trades > 0;});
  if (!stats.length) {
    container.innerHTML = '<div class="empty-state">No hay trades asociados a estrategias. Incluye el nombre de la estrategia en las notas del trade.</div>';
    return;
  }
  var html = '<table class="tabla-activos-tbl"><thead><tr><th>Estrategia</th><th>Timeframe</th><th>Trades</th><th>Win Rate</th><th>P&amp;L</th></tr></thead><tbody>';
  stats.forEach(function(s) {
    var wrS = s.trades ? (s.wins / s.trades * 100).toFixed(1) : '0';
    var color = s.pnl >= 0 ? 'var(--success)' : 'var(--danger)';
    html += '<tr><td>' + s.nombre + '</td><td>' + s.tf + '</td><td>' + s.trades + '</td><td>' + wrS + '%</td><td style="color:' + color + '">' + (s.pnl>=0?'+':'') + '$' + s.pnl.toFixed(2) + '</td></tr>';
  });
  html += '</tbody></table>';
  container.innerHTML = html;
}

// INIT
window.onload = function() {
  if (typeof Chart === 'undefined') {
    showToast('Chart.js no se cargo. Revisa tu conexion a internet.', 'danger');
  }
  actualizarActivos();
  setFechaHoy();
  updateDash();
  updateCommLabel();
  renderEstrategias();
};