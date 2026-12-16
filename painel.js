/* Painel da agência — sem dados embutidos: tudo vem do servidor (Apps Script) depois do login. */
(function () {
  'use strict';
  const C = Object.assign({PICOS: ['11:00', '11:30', '15:00'], EXCLUIR: [], ATUALIZAR_SEG: 30}, window.PAINEL || {});
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const f0 = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 0});
  const f1 = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const f2 = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const fp = (v) => f0.format(v) + '%';
  const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const dataBR = (s) => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '—';
  const diaSem = (s) => new Date(s + 'T12:00:00Z').getUTCDay();
  const somaDias = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const hojeBA = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Bahia'}).format(new Date());
  const hora = (d) => d.toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit', timeZone: 'America/Bahia'});

  const PREF = 'painel.prefs.v1';
  const PADRAO_F = {periodo: '30', dias: 'uteis', fict: 'incluir', mes: '', de: '', ate: ''};
  const E = Object.assign({periodo: '30', dias: 'uteis', fict: 'incluir', mes: '', de: '', ate: '', metrica: 'senhas', heat: 'senhas'},
    lerJSON(localStorage, PREF), {
      token: null, user: null, faixa: [], agente: [], geradoEm: '', recebidoEm: 0, assin: '', online: true,
      cfg: Motor.config({}), equipe: [], escalas: [],
      view: 'geral', busca: '', ordem: {k: 'n', d: -1}, carregando: false, proxima: 0, usuarios: [],
    });
  const VIEWS = {}; // abas extras (escalas.js, ajustes.js) se registram aqui
  function lerJSON(st, k) { try { return JSON.parse(st.getItem(k)) || {}; } catch (e) { return {}; } }
  function salvarPrefs() { try { localStorage.setItem(PREF, JSON.stringify({periodo: E.periodo, mes: E.mes, de: E.de, ate: E.ate, dias: E.dias, fict: E.fict, metrica: E.metrica, heat: E.heat})); } catch (e) { /* sem armazenamento */ } }

  /* ================= servidor ================= */
  async function api(acao, extra) {
    if (!C.API_URL) throw new Error('Servidor não configurado.');
    let r;
    try {
      r = await fetch(C.API_URL, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'},
        body: JSON.stringify(Object.assign({acao: acao, token: E.token}, extra || {}))});
    } catch (e) { const x = new Error('Sem conexão com o servidor.'); x.codigo = 'rede'; throw x; }
    let j;
    try { j = await r.json(); } catch (e) { throw new Error('Resposta inesperada do servidor.'); }
    if (!j.ok) {
      const antigo = /a[çc][ãa]o desconhecida/i.test(j.erro || '');
      const x = new Error(antigo ? 'O servidor (Apps Script) está numa versão antiga e não conhece esta função. Atualize Coletor.gs, Api.gs e AoVivo.gs e crie uma Nova versão da implantação.' : (j.erro || 'Erro.'));
      x.codigo = antigo ? 'versao' : j.codigo;
      if (j.codigo === 'sessao' && acao !== 'login') { sair(true); toast(j.erro, true); }
      throw x;
    }
    return j;
  }

  function tabela(t, texto) {
    if (!t || !t.cab) return [];
    return t.linhas.map((l) => { const o = {}; t.cab.forEach((c, i) => { o[c] = texto.indexOf(c) >= 0 ? String(l[i] == null ? '' : l[i]) : Number(l[i]) || 0; }); return o; })
      .filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.Data));
  }

  function aplicar(d) {
    E.online = true; E.recebidoEm = Date.now(); E.geradoEm = d.geradoEm || '';
    const assin = JSON.stringify([d.faixa && d.faixa.linhas.length, d.agente && d.agente.linhas.length, d.geradoEm,
      d.cfg, d.equipe, (d.escalas || []).map((e) => e.semana + ':' + e.rev)]);
    E.faixa = tabela(d.faixa, ['Data', 'Faixa']);
    E.agente = tabela(d.agente, ['Data', 'Agente']);
    if (d.cfg) E.cfg = Motor.config(d.cfg);
    if (d.equipe) E.equipe = d.equipe;
    if (d.escalas) E.escalas = d.escalas;
    const mudou = assin !== E.assin; E.assin = assin;
    return mudou;
  }

  /* Botão "Buscar do gestor agora": o servidor baixa o parcial de hoje e devolve os dados novos. */
  let buscando = false;
  async function buscarNoGestor() {
    if (buscando || !E.user || E.user.papel === 'visualizador') return;
    buscando = true;
    const b = $('#b-gestor'), t0 = Date.now();
    const tique = () => { b.replaceChildren(el('span', {class: 'spin'}), document.createTextNode('Buscando no gestor… ' + Math.round((Date.now() - t0) / 1000) + ' s')); };
    b.disabled = true; tique(); const iv = setInterval(tique, 1000);
    try {
      aplicar(await api('atualizar_agora'));
      render(true);
      toast('Parcial de hoje atualizado às ' + hora(new Date(E.geradoEm || Date.now())) + '.');
    } catch (e) {
      if (e.codigo === 'rede') E.online = false;
      if (e.codigo !== 'sessao') toast(e.message, e.codigo !== 'cedo' && e.codigo !== 'ocupado');
      if (e.codigo === 'ocupado') setTimeout(() => carregar(false), 20000);
    } finally {
      clearInterval(iv); buscando = false; b.disabled = false; b.textContent = 'Buscar do gestor agora';
      E.proxima = Date.now() + C.ATUALIZAR_SEG * 1000; chip();
    }
  }
  $('#b-gestor').addEventListener('click', buscarNoGestor);

  async function carregar(manual) {
    if (E.carregando) return;
    E.carregando = true; $('#b-atual').disabled = true;
    try {
      const mudou = aplicar(await api('dados'));
      if (mudou || manual) render(true);
      if (manual) toast(mudou ? 'Dados atualizados.' : 'Já está tudo em dia.');
    } catch (e) {
      if (e.codigo === 'rede') E.online = false;
      if (e.codigo !== 'sessao') toast(e.message, true);
    } finally {
      E.carregando = false; $('#b-atual').disabled = false;
      E.proxima = Date.now() + C.ATUALIZAR_SEG * 1000; chip();
    }
  }

  /* ================= login / sessão ================= */
  function telaLogin() {
    $('#v-app').hidden = true; $('#v-login').hidden = false;
    $('#cfg-api').hidden = !!C.API_URL;
    setTimeout(() => $('#l-user').focus(), 50);
  }

  async function entrarComToken() {
    E.user = await api('sessao');
    $('#v-login').hidden = true; $('#v-app').hidden = false;
    $('#u-nm').textContent = E.user.nome; $('#u-av').textContent = (E.user.nome || '?').trim().charAt(0).toUpperCase();
    const gestao = E.user.papel !== 'visualizador', admin = E.user.papel === 'admin';
    $$('[data-papel]').forEach((t) => { t.hidden = (t.dataset.papel === 'gestao' && !gestao) || (t.dataset.papel === 'admin' && !admin); });
    irPara((location.hash || '#hoje').slice(1), true);
    await carregar();
    if (admin) carregarUsuarios();
  }

  $('#f-login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const b = $('#l-ok'), err = $('#l-err');
    err.textContent = '';
    const usuario = $('#l-user').value.trim(), senha = $('#l-pass').value;
    if (!usuario || !senha) { err.textContent = 'Informe usuário e senha.'; return; }
    b.disabled = true; b.replaceChildren(el('span', {class: 'spin'}), document.createTextNode('Entrando…'));
    try {
      const r = await api('login', {usuario: usuario, senha: senha});
      E.token = r.token;
      try { sessionStorage.setItem('painel.token', r.token); } catch (e) { /* ok */ }
      $('#l-pass').value = '';
      await entrarComToken();
    } catch (e) {
      err.textContent = e.message;
      const c = $('#lg-card'); c.classList.remove('tremer'); void c.offsetWidth; c.classList.add('tremer');
    } finally { b.disabled = false; b.textContent = 'Entrar'; }
  });
  $('#l-ver').addEventListener('click', () => {
    const p = $('#l-pass'), ver = p.type === 'password';
    p.type = ver ? 'text' : 'password'; $('#l-ver').setAttribute('aria-label', ver ? 'Esconder senha' : 'Mostrar senha');
  });

  function sair(silencioso) {
    if (!silencioso && E.token) api('sair').catch(() => {});
    E.token = null; E.user = null; E.assin = ''; E.faixa = []; E.agente = [];
    try { sessionStorage.removeItem('painel.token'); } catch (e) { /* ok */ }
    telaLogin();
  }
  $('#b-sair').addEventListener('click', () => sair(false));
  $('#b-atual').addEventListener('click', () => carregar(true));
  function marcarTema() { const t = document.documentElement.dataset.tema === 'claro'; $('#b-tema').setAttribute('aria-pressed', String(t)); $('meta[name=theme-color]').content = t ? '#1a1f29' : '#0b0d12'; }
  $('#b-tema').addEventListener('click', () => {
    const t = document.documentElement.dataset.tema === 'claro' ? 'escuro' : 'claro';
    document.documentElement.dataset.tema = t;
    try { localStorage.setItem('painel.tema', t); } catch (e) { /* ok */ }
    marcarTema(); render(false);
  });
  marcarTema();

  /* ================= navegação e filtros ================= */
  function irPara(v, inicial) {
    if (v === 'aovivo') v = 'hoje'; // Ao vivo virou parte de Agora
    const tab = $$('.tab').find((t) => t.dataset.view === v && !t.hidden) || $('.tab[data-view=hoje]');
    if (E.view !== tab.dataset.view) E.entrouEm = Date.now();
    E.view = tab.dataset.view;
    $$('.tab').forEach((t) => { t.setAttribute('aria-selected', String(t === tab)); t.tabIndex = t === tab ? 0 : -1; });
    $$('.view').forEach((s) => { s.hidden = s.id !== 'view-' + E.view; });
    $('#filtros').hidden = ['acessos', 'escalas', 'ajustes'].indexOf(E.view) >= 0;
    $('#df-periodo').hidden = E.view === 'hoje';
    $('#fl-dias').hidden = E.view !== 'geral';
    resumoFiltros();
    if (location.hash.slice(1) !== E.view) history.replaceState(null, '', '#' + E.view);
    if (!inicial) render(true);
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => irPara(t.dataset.view)));
  $('nav.tabs').addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const vis = $$('.tab').filter((t) => !t.hidden), i = vis.findIndex((t) => t.dataset.view === E.view);
    const n = vis[(i + (ev.key === 'ArrowRight' ? 1 : vis.length - 1)) % vis.length]; irPara(n.dataset.view); n.focus();
  });
  window.addEventListener('hashchange', () => { if (E.user) irPara(location.hash.slice(1)); });

  function marcarSegs() { $$('.seg[data-f]').forEach((g) => $$('button', g).forEach((b) => b.setAttribute('aria-pressed', String(E[g.dataset.f] === b.dataset.v)))); }
  $$('.seg[data-f]').forEach((g) => g.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    E[g.dataset.f] = b.dataset.v;
    if (g.dataset.f === 'periodo' && (b.dataset.v === 'mes' || b.dataset.v === 'datas')) prepararFiltros();
    aplicarFiltro();
  }));

  document.addEventListener('keydown', (ev) => {
    if (!E.user || ev.target.closest('input,select,textarea,dialog') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'r' || ev.key === 'R') { carregar(true); return; }
    if ((ev.key === 'f' || ev.key === 'F') && !$('#filtros').hidden) { ev.preventDefault(); abrirFiltros(); return; }
    if (ev.key === 'g' || ev.key === 'G') { irPara('hoje'); buscarNoGestor(); return; }
    const vis = $$('.tab').filter((t) => !t.hidden), n = Number(ev.key);
    if (n >= 1 && n <= vis.length) irPara(vis[n - 1].dataset.view);
  });

  /* ================= contas ================= */
  const okFict = (f) => E.fict === 'incluir' || (E.fict === 'excluir' ? !f : !!f);
  const ultimoDia = () => E.faixa.reduce((m, r) => (r.Data > m ? r.Data : m), '');
  function janela(anterior) {
    const fim0 = ultimoDia();
    if (!fim0) return null;
    if (E.periodo === 'todos') return anterior ? null : ['0000-00-00', fim0];
    if (E.periodo === 'mes' && /^\d{4}-\d{2}$/.test(E.mes)) {
      const m = anterior ? mesAntes(E.mes) : E.mes, ult = fimDoMes(m);
      return [m + '-01', anterior ? ult : (ult < fim0 ? ult : fim0)];
    }
    if (E.periodo === 'datas' && E.de && E.ate) {
      const de = E.de < E.ate ? E.de : E.ate, ate = E.de < E.ate ? E.ate : E.de, n = difDias(de, ate) + 1;
      return anterior ? [somaDias(de, -n), somaDias(de, -1)] : [de, ate];
    }
    const n = Number(E.periodo) || 30, fim = anterior ? somaDias(fim0, -n) : fim0;
    return [somaDias(fim, -(n - 1)), fim];
  }
  const mesAntes = (m) => { const d = new Date(m + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
  const fimDoMes = (m) => { const d = new Date(m + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
  const difDias = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = (m) => MESES[Number(m.slice(5, 7)) - 1] + ' de ' + m.slice(0, 4);
  const mesesComDados = () => Array.from(new Set(E.faixa.map((r) => r.Data.slice(0, 7)))).sort().reverse();
  function rotuloPeriodo() {
    if (E.periodo === 'todos') return 'Tudo';
    if (E.periodo === 'mes' && E.mes) { const t = nomeMes(E.mes); return t.charAt(0).toUpperCase() + t.slice(1); }
    if (E.periodo === 'datas' && E.de && E.ate) { const a = E.de < E.ate ? E.de : E.ate, b = E.de < E.ate ? E.ate : E.de; return dataBR(a) + '/' + a.slice(2, 4) + ' a ' + dataBR(b) + '/' + b.slice(2, 4); }
    return (Number(E.periodo) || 30) + ' dias';
  }
  function resumoFiltros() {
    const box = $('#f-resumo'); if (!box) return;
    const itens = [];
    if (E.view !== 'hoje') itens.push(rotuloPeriodo());
    if (E.view === 'geral') itens.push(E.dias === 'sabado' ? 'Sábados' : 'Seg a sex');
    itens.push(E.fict === 'incluir' ? 'Com fictícias' : E.fict === 'excluir' ? 'Sem fictícias' : 'Só fictícias');
    box.replaceChildren(...itens.map((t) => el('button', {type: 'button', onclick: abrirFiltros, title: 'Mudar filtros'}, t)));
    const n = (E.periodo !== PADRAO_F.periodo && E.view !== 'hoje' ? 1 : 0) + (E.fict !== PADRAO_F.fict ? 1 : 0) + (E.dias !== PADRAO_F.dias && E.view === 'geral' ? 1 : 0);
    $('#f-cnt').hidden = !n; $('#f-cnt').textContent = n;
  }
  function prepararFiltros() {
    const ms = mesesComDados(), sel = $('#f-mes');
    if (!E.mes || ms.indexOf(E.mes) < 0) E.mes = ms[0] || '';
    sel.replaceChildren(...ms.map((m) => el('option', {value: m}, nomeMes(m))));
    sel.value = E.mes;
    const dias = E.faixa.map((r) => r.Data).sort(), d0 = dias[0] || '', d1 = dias[dias.length - 1] || '';
    ['#f-de', '#f-ate'].forEach((id) => { const i = $(id); i.min = d0; i.max = d1; });
    if (!E.de) E.de = d1 ? somaDias(d1, -29) < d0 ? d0 : somaDias(d1, -29) : '';
    if (!E.ate) E.ate = d1;
    $('#f-de').value = E.de; $('#f-ate').value = E.ate;
    mostrarPeriodo();
  }
  function mostrarPeriodo() {
    $('#df-mes').hidden = E.periodo !== 'mes'; $('#df-datas').hidden = E.periodo !== 'datas';
    const j = E.faixa.length ? janela(false) : null;
    $('#df-per-txt').textContent = j ? 'Mostrando de ' + dataBR(j[0] < (E.faixa.map((r) => r.Data).sort()[0] || j[0]) ? E.faixa.map((r) => r.Data).sort()[0] : j[0]) + ' a ' + dataBR(j[1]) + '.' : '';
  }
  function abrirFiltros() { prepararFiltros(); marcarSegs(); const d = $('#dlg-filtros'); if (!d.open) d.showModal(); }
  function aplicarFiltro() { salvarPrefs(); marcarSegs(); mostrarPeriodo(); resumoFiltros(); render(true); }
  $('#b-filtros').addEventListener('click', abrirFiltros);
  $('#f-mes').addEventListener('change', (ev) => { E.mes = ev.target.value; E.periodo = 'mes'; aplicarFiltro(); });
  ['#f-de', '#f-ate'].forEach((id) => $(id).addEventListener('change', () => {
    const de = $('#f-de').value, ate = $('#f-ate').value; if (!de || !ate) return;
    E.de = de; E.ate = ate; E.periodo = 'datas'; aplicarFiltro();
  }));
  $('#f-limpar').addEventListener('click', () => { Object.assign(E, {periodo: PADRAO_F.periodo, dias: PADRAO_F.dias, fict: PADRAO_F.fict}); aplicarFiltro(); });
  const feriado = (d) => E.cfg.feriados.indexOf(d) >= 0 || C.EXCLUIR.indexOf(d) >= 0;
  const picos = () => E.cfg.picos;
  const filtra = (rows, j) => (!j ? [] : rows.filter((r) => r.Data >= j[0] && r.Data <= j[1] && !feriado(r.Data) && okFict(r.Fict)));
  function metricas(rows) {
    let s = 0, tS = 0, tN = 0, eS = 0, eN = 0, e10 = 0, av = 0, avN = 0, ot = 0;
    rows.forEach((r) => {
      s += r.Senhas; tS += r.TempoSoma; tN += r.TempoN; eS += r.EsperaSoma; eN += r.EsperaN; e10 += r.Espera10;
      av += r.Avaliadas || 0; ot += r.Otimo || 0; avN += r.TempoN; // pesquisa segue o filtro de fictícias, como o resto
    });
    return {senhas: s, tempo: tN ? tS / tN : 0, espera: eN ? eS / eN : 0, pct: eN ? 100 * e10 / eN : 0, n: eN, dias: new Set(rows.map((r) => r.Data)).size,
      aval: avN ? 100 * av / avN : NaN, otimo: av ? 100 * ot / av : NaN, avaliadas: av};
  }
  function porDia(rows) {
    const g = d3.group(rows, (r) => r.Data);
    return Array.from(g, ([d, rs]) => Object.assign({data: d}, metricas(rs))).sort((a, b) => (a.data < b.data ? -1 : 1));
  }
  function porFaixa(rows, nDias) {
    const g = d3.group(rows, (r) => r.Faixa);
    return Array.from(g, ([f, rs]) => { const m = metricas(rs); return {faixa: f, senhas: nDias ? m.senhas / nDias : 0, espera: m.espera, pct: m.pct, dias: nDias}; })
      .sort((a, b) => (a.faixa < b.faixa ? -1 : 1));
  }
  const tipoDia = (d) => (diaSem(d) === 6 ? 'sabado' : 'uteis');

  /* ================= desenho ================= */
  function render(animar) {
    if (!E.user) return;
    marcarSegs();
    if (VIEWS[E.view]) { VIEWS[E.view](animar && !RM, E.entrouEm); return; }
    if (!E.faixa.length && E.view !== 'acessos') {
      $$('.chart').forEach((c) => { if (!c.firstChild) c.classList.add('sk'); });
      if (E.recebidoEm) $$('.chart').forEach((c) => { c.classList.remove('sk'); vazio(c, 'Ainda não há resumos. No Apps Script, rode atualizarResumos.'); });
      return;
    }
    $$('.chart').forEach((c) => c.classList.remove('sk'));
    const a = animar && !RM;
    if (E.view === 'geral') geral(a);
    else if (E.view === 'hoje') hoje(a);
    else if (E.view === 'horarios') heat();
    else if (E.view === 'atendentes') atendentes();
    else if (E.view === 'acessos') usuariosTabela();
  }

  const fpc = (v) => (isFinite(v) ? fp(v) : '—');
  const KPIS = () => [
    {k: 'senhas', l: 'senhas no período', fmt: (v) => f0.format(v), melhor: 0},
    {k: 'tempo', l: 'TMA, tempo médio de atendimento (min)', fmt: (v) => f1.format(v), melhor: -1, meta: E.cfg.metaTMA},
    {k: 'espera', l: 'TME, tempo médio de espera (min)', fmt: (v) => f1.format(v), melhor: -1, meta: E.cfg.metaTME},
    {k: 'pct', l: 'esperaram mais de 10 min', fmt: fp, melhor: -1},
    {k: 'aval', l: 'pesquisas avaliadas no dia', fmt: fpc, melhor: 1, sub2: (m) => (isFinite(m.otimo) ? fp(m.otimo) + ' das avaliadas: Ótimo' : '')},
  ];

  function cardsKpi(box, defs, atual, ant, serie, a) {
    if (box.children.length !== defs.length) {
      box.replaceChildren(...defs.map((d) => el('div', {class: 'card kpi', 'data-k': d.k},
        el('div', {class: 'v num'}, '—'), el('div', {class: 'l'}, d.l), el('div', {class: 'mt'}), el('div', {class: 'd'}), svgEl('svg', {class: 'sp', 'aria-hidden': 'true'}))));
    }
    defs.forEach((d) => {
      const c = $('[data-k="' + d.k + '"]', box);
      contar($('.v', c), atual[d.k], d.fmt, a);
      const mt = $('.mt', c), v = atual[d.k];
      if (d.meta && isFinite(v) && atual.n) {
        const ok = v <= d.meta;
        mt.className = 'mt ' + (ok ? 'bom' : 'ruim');
        mt.textContent = (ok ? '✓ dentro da meta de ' : '✗ acima da meta de ') + f1.format(d.meta) + ' min';
        c.dataset.st = ok ? 'ok' : 'bad';
      } else { mt.className = 'mt'; mt.textContent = d.sub2 ? d.sub2(atual) : ''; delete c.dataset.st; }
      const dl = $('.d', c);
      if (ant && ant.n && ant[d.k] && ant.dias >= 0.8 * atual.dias) { // so compara com periodo anterior completo
        const v = (atual[d.k] - ant[d.k]) / ant[d.k] * 100, sobe = v > 0;
        const bom = d.melhor === 0 ? null : (d.melhor < 0 ? !sobe : sobe);
        dl.className = 'd ' + (Math.abs(v) < 0.5 ? 'neu' : bom === null ? 'neu' : bom ? 'bom' : 'ruim');
        dl.textContent = (sobe ? '▲ ' : '▼ ') + f1.format(Math.abs(v)) + '% vs. período anterior';
      } else { dl.className = 'd neu'; dl.textContent = d.sub || ''; }
      if (serie) spark($('svg.sp', c), serie.map((x) => x[d.k]), d.melhor);
    });
  }

  function geral(a) {
    const j = janela(false), rows = filtra(E.faixa, j), ant = filtra(E.faixa, janela(true));
    const m = metricas(rows), mA = metricas(ant), dias = porDia(rows);
    $('#g-lead').textContent = m.senhas
      ? 'De ' + dataBR(j[0] < dias[0].data ? dias[0].data : j[0]) + ' a ' + dataBR(j[1]) + ': ' + f0.format(m.senhas) + ' senhas, TMA de ' + f1.format(m.tempo) +
        ' min (meta ' + f1.format(E.cfg.metaTMA) + ') e TME de ' + f1.format(m.espera) + ' min (meta ' + f1.format(E.cfg.metaTME) + '). ' + fp(m.pct) + ' esperaram mais de 10 min.' + (E.fict !== 'incluir' ? (E.fict === 'so' ? ' (só senhas fictícias)' : ' (sem senhas fictícias)') : '')
      : 'Sem dados para este recorte.';
    cardsKpi($('#kpis'), KPIS(), m, E.periodo === 'todos' ? null : mA, dias, a);
    const nomes = {senhas: 'Senhas por dia', espera: 'TME por dia (min)', tempo: 'TMA por dia (min)', pct: '% que esperou mais de 10 min', aval: '% de pesquisas avaliadas no dia'};
    const metaL = {espera: E.cfg.metaTME, tempo: E.cfg.metaTMA}[E.metrica];
    $('#t-sub').textContent = nomes[E.metrica] + ' · ' + dias.length + ' dias' + (dias.some((d) => diaSem(d.data) === 6) ? ' · círculos: sábados' : '') + (metaL ? ' · meta ' + f1.format(metaL) + ' min' : '');
    linha($('#c-trend'), dias, E.metrica, a, metaL);
    const doTipo = rows.filter((r) => tipoDia(r.Data) === E.dias), nD = new Set(doTipo.map((r) => r.Data)).size;
    const fx = porFaixa(doTipo, nD);
    $('#leg-picos').textContent = 'Faixas sombreadas: picos (' + picos().join(', ') + ').';
    barras($('#c-mov'), fx, 'senhas', {un: 'senhas por dia', fmt: (v) => f1.format(v), a: a});
    barras($('#c-esp'), fx, 'espera', {un: 'min de espera (TME)', fmt: (v) => f1.format(v), a: a, limite: E.cfg.metaTME, limiteTxt: 'meta ' + f1.format(E.cfg.metaTME) + ' min'});
  }

  function hoje(a) {
    const hj = hojeBA(), ult = ultimoDia(), dia = E.faixa.some((r) => r.Data === hj) ? hj : ult;
    const rows = E.faixa.filter((r) => r.Data === dia && okFict(r.Fict));
    const m = metricas(rows);
    const base = E.faixa.filter((r) => r.Data !== dia && r.Data >= somaDias(dia, -60) && !feriado(r.Data) && okFict(r.Fict) && tipoDia(r.Data) === tipoDia(dia));
    const nB = new Set(base.map((r) => r.Data)).size, ref = porFaixa(base, nB);
    $('#h-lead').textContent = (dia === hj ? 'Hoje, ' : 'Ainda sem senhas hoje. Último dia com dados: ') + DIAS[diaSem(dia)].toLowerCase() + ' ' + dataBR(dia) +
      (m.senhas ? ': ' + f0.format(m.senhas) + (dia === hj ? ' senhas até agora' : ' senhas') + ', TME de ' + f1.format(m.espera) + ' min e TMA de ' + f1.format(m.tempo) + ' min.' : '.') +
      (E.geradoEm ? ' Dados do gestor das ' + hora(new Date(E.geradoEm)) + '.' : '');
    const refTot = d3.sum(ref.filter((r) => rows.some((x) => x.Faixa === r.faixa)), (r) => r.senhas);
    cardsKpi($('#kpis-h'), [
      {k: 'senhas', l: dia === hj ? 'senhas até agora' : 'senhas no dia', fmt: (v) => f0.format(v), melhor: 0, sub: refTot ? 'média nas mesmas faixas: ' + f0.format(refTot) : ''},
      {k: 'espera', l: 'TME (min)', fmt: (v) => f1.format(v), melhor: -1, meta: E.cfg.metaTME},
      {k: 'tempo', l: 'TMA (min)', fmt: (v) => f1.format(v), melhor: -1, meta: E.cfg.metaTMA},
      {k: 'pct', l: 'esperaram mais de 10 min', fmt: fp, melhor: -1},
      {k: 'aval', l: dia === hj ? 'pesquisas avaliadas até agora' : 'pesquisas avaliadas no dia', fmt: fpc, melhor: 1, sub2: (x) => (isFinite(x.otimo) ? fp(x.otimo) + ' das avaliadas: Ótimo' : '')},
    ], m, null, null, a);
    window.Agora.linha($('#c-hoje'), {dia: dia, faixas: porFaixa(rows, 1), ref: ref});
    if (VIEWS.aovivo) VIEWS.aovivo();
  }

  function heat() {
    const box = $('#c-heat'), rows = filtra(E.faixa, janela(false)).filter((r) => diaSem(r.Data) !== 0);
    if (!rows.length) { vazio(box, 'Sem dados para este recorte.'); return; }
    const faixas = Array.from(new Set(rows.map((r) => r.Faixa))).sort(), dias = [1, 2, 3, 4, 5, 6].filter((d) => rows.some((r) => diaSem(r.Data) === d));
    const cel = [];
    dias.forEach((d) => {
      const rs = rows.filter((r) => diaSem(r.Data) === d), n = new Set(rs.map((r) => r.Data)).size;
      faixas.forEach((f) => { const m = metricas(rs.filter((r) => r.Faixa === f)); cel.push({d: d, f: f, v: E.heat === 'senhas' ? (n ? m.senhas / n : 0) : m.espera, n: n}); });
    });
    box.replaceChildren();
    const w = Math.max(320, box.clientWidth), ml = 40, mt = 6, mb = 24, ch = Math.max(26, Math.min(44, (w - ml) / faixas.length)), h = mt + dias.length * ch + mb;
    const x = d3.scaleBand().domain(faixas).range([ml, w]).padding(0.06), y = d3.scaleBand().domain(dias).range([mt, h - mb]).padding(0.08);
    const cs = getComputedStyle(document.documentElement);
    const cor = d3.scaleSequential(d3.interpolateRgb(cs.getPropertyValue('--panel2').trim() || '#eee', cs.getPropertyValue(E.heat === 'senhas' ? '--c1' : '--c2').trim() || '#46d'))
      .domain(d3.extent(cel.filter((c) => c.v > 0), (c) => c.v).map((v, i) => (v == null ? i : v)));
    const svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + w + ' ' + h).attr('height', h).attr('role', 'img')
      .attr('aria-label', 'Mapa de calor de ' + (E.heat === 'senhas' ? 'senhas' : 'espera') + ' por dia da semana e meia hora');
    svg.selectAll('rect').data(cel).join('rect').attr('x', (c) => x(c.f)).attr('y', (c) => y(c.d)).attr('width', x.bandwidth()).attr('height', y.bandwidth())
      .attr('rx', 4).style('fill', (c) => (c.v > 0 ? cor(c.v) : 'var(--panel2)')).style('opacity', RM ? 1 : 0)
      .on('mousemove', (ev, c) => dica(ev, DIAS[c.d] + ' ' + c.f, E.heat === 'senhas' ? f1.format(c.v) + ' senhas por dia' : f1.format(c.v) + ' min de espera', c.n + ' ' + DIAS[c.d].toLowerCase() + '(s) no período'))
      .on('mouseleave', semDica)
      .transition().duration(RM ? 0 : 400).delay((c) => (RM ? 0 : faixas.indexOf(c.f) * 12)).style('opacity', 1);
    svg.selectAll('.dl').data(dias).join('text').attr('x', ml - 8).attr('y', (d) => y(d) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end').text((d) => DIAS[d]);
    svg.selectAll('.fl').data(faixas.filter((f) => f.slice(3) === '00')).join('text').attr('x', (f) => x(f) + x.bandwidth() / 2).attr('y', h - 6)
      .attr('text-anchor', 'middle').text((f) => Number(f.slice(0, 2)) + 'h');
    if (x.bandwidth() >= 30) {
      svg.selectAll('.vl').data(cel).join('text').attr('x', (c) => x(c.f) + x.bandwidth() / 2).attr('y', (c) => y(c.d) + y.bandwidth() / 2 + 4)
        .attr('text-anchor', 'middle').style('font-size', '11px').style('pointer-events', 'none')
        .style('fill', (c) => (c.v > cor.domain()[0] + (cor.domain()[1] - cor.domain()[0]) * 0.55 ? '#fff' : 'var(--fg)')).text((c) => (c.v ? f0.format(c.v) : ''));
    }
    svg.selectAll('rect.pk').data(picos().filter((p) => faixas.indexOf(p) >= 0)).join('rect').attr('class', 'pk').attr('x', (f) => x(f) - 1).attr('y', mt - 2)
      .attr('width', x.bandwidth() + 2).attr('height', h - mb - mt + 4).attr('rx', 5).style('fill', 'none').style('stroke', 'var(--c2)').style('stroke-width', 1.5).style('stroke-dasharray', '3 3');
  }

  function rankAtual() { return Motor.ranking(E.agente, E.equipe, E.cfg, ultimoDia() || hojeBA()); }
  function atendentes() {
    const j = janela(false), todas = !j ? [] : E.agente.filter((r) => r.Data >= j[0] && r.Data <= j[1] && !feriado(r.Data));
    const g = d3.group(todas, (r) => r.Agente), rk = rankAtual(), porGestor = {};
    E.equipe.forEach((p) => { if (p.gestor) porGestor[Motor.norm(p.gestor)] = p; });
    const acum = (rs) => {
      const o = {tot: 0, fic: 0, tS: 0, tN: 0, av: 0, avN: 0, ot: 0};
      rs.forEach((r) => {
        o.tot += r.Atendimentos; if (r.Fict) o.fic += r.Atendimentos;
        if (okFict(r.Fict)) { o.tS += r.TempoSoma; o.tN += r.Atendimentos; o.av += r.Avaliadas || 0; o.ot += r.Otimo || 0; o.avN += r.Atendimentos; }
      });
      o.t = o.tN ? o.tS / o.tN : NaN; o.pa = o.avN ? 100 * o.av / o.avN : NaN; o.po = o.av ? 100 * o.ot / o.av : NaN;
      return o;
    };
    const loja = acum(todas);
    let lista = Array.from(g, ([nome, rs]) => {
      const o = acum(rs), p = porGestor[Motor.norm(nome)], r = p && rk.porId[p.id];
      return Object.assign(o, {nome: p ? p.nome : nome, completo: nome, i: loja.t ? o.t / loja.t : NaN, nivel: r ? r.nivel : ''});
    });
    const cols = [{k: 'nome', l: 'Atendente'}, {k: 'tot', l: 'Atendimentos · total / fictícias', n: 1}, {k: 't', l: 'TMA (min)', n: 1},
      {k: 'i', l: 'Comparado à equipe', n: 1}, {k: 'nivel', l: 'Nível', n: 1}, {k: 'pa', l: 'Pesquisas avaliadas', n: 1}];
    $('#a-th').replaceChildren(...cols.map((c) => el('th', {class: c.n ? 'n' : '', 'aria-sort': E.ordem.k === c.k ? (E.ordem.d > 0 ? 'ascending' : 'descending') : 'none'},
      el('button', {onclick: () => { E.ordem = {k: c.k, d: E.ordem.k === c.k ? -E.ordem.d : (c.k === 'nome' || c.k === 'nivel' ? 1 : -1)}; atendentes(); }},
        c.l, E.ordem.k === c.k ? (E.ordem.d > 0 ? ' ↑' : ' ↓') : ''))));
    $('#a-sub').textContent = 'TMA e pesquisas seguem o filtro de senhas fictícias (' + ({incluir: 'incluídas', excluir: 'excluídas', so: 'só elas'})[E.fict] + '). Pesquisa: avaliadas no próprio dia. ' +
      'Nível A a E pelos últimos ' + E.cfg.nivel.dias + ' dias, sem fictícias.';
    const q = E.busca.trim().toLowerCase();
    const val = (r, k) => (typeof r[k] === 'number' && !isFinite(r[k]) ? -1 : k === 'nivel' ? (r.nivel || 'Z') : r[k]);
    lista = lista.filter((r) => !q || (r.nome + ' ' + r.completo).toLowerCase().indexOf(q) >= 0)
      .sort((a, b) => (val(a, E.ordem.k) < val(b, E.ordem.k) ? -1 : val(a, E.ordem.k) > val(b, E.ordem.k) ? 1 : 0) * E.ordem.d);
    const fmtT = (v) => (isFinite(v) ? f1.format(v) : '—');
    // TMA da pessoa contra o TMA da loja no mesmo recorte: até 5% de diferença conta como "na média"
    const compara = (r) => {
      if (!isFinite(r.i)) return '—';
      const dif = (r.i - 1) * 100, min = r.t - loja.t;
      const txt = Math.abs(dif) < 5 ? 'na média' : f0.format(Math.abs(dif)) + '% ' + (dif > 0 ? 'mais lento' : 'mais rápido');
      return el('span', {class: 'cmp ' + (Math.abs(dif) < 5 ? 'neu' : dif > 0 ? 'ruim' : 'bom'),
        title: 'TMA ' + fmtT(r.t) + ' min contra ' + fmtT(loja.t) + ' min da loja (' + (min >= 0 ? '+' : '−') + f1.format(Math.abs(min)) + ' min por atendimento)'}, txt);
    };
    const linhaAt = (r, lojaRow) => {
      const meta = E.cfg.metaTMA, ok = isFinite(r.t) && r.t <= meta;
      const barra = el('b'); barra.style.background = isFinite(r.pa) && r.pa >= (loja.pa || 0) ? 'var(--ok)' : 'var(--c2)';
      requestAnimationFrame(() => { barra.style.transform = 'scaleX(' + (isFinite(r.pa) ? r.pa / 100 : 0) + ')'; });
      return el('tr', {class: lojaRow ? 'loja' : ''},
        el('td', {title: r.completo || ''}, lojaRow ? el('b', {}, 'Loja') : r.nome),
        el('td', {class: 'n num'}, f0.format(r.tot), el('span', {class: 'mut'}, ' / ', fantasma(f0.format(r.fic) + ' fictícias'), ' ' + f0.format(r.fic))),
        el('td', {class: 'n num'}, el('span', {class: 'pill ' + (isFinite(r.t) ? (ok ? 'ok' : 'bad') : ''), title: 'Meta: ' + f1.format(meta) + ' min'}, fmtT(r.t))),
        el('td', {class: 'n'}, lojaRow ? el('span', {class: 'mut sm'}, 'referência') : compara(r)),
        el('td', {class: 'n'}, lojaRow ? '' : r.nivel ? el('span', {class: 'nv nv-' + r.nivel}, r.nivel) : el('span', {class: 'mut sm', title: 'Menos de ' + E.cfg.nivel.minAtendimentos + ' atendimentos no período do ranking'}, 'sem nível')),
        el('td', {class: 'n'}, el('div', {style: 'display:flex;gap:8px;align-items:center;justify-content:flex-end', title: isFinite(r.po) ? fp(r.po) + ' das avaliadas: Ótimo · ' + f0.format(r.av) + ' avaliadas' : ''},
          el('span', {class: 'num sm', style: 'width:42px'}, fpc(r.pa)), el('div', {class: 'ib'}, barra))));
    };
    if (!lista.length) { $('#a-tb').replaceChildren(el('tr', {}, el('td', {colspan: 6, class: 'mut'}, 'Nenhum atendente neste recorte.'))); return; }
    $('#a-tb').replaceChildren(linhaAt(loja, true), ...lista.map((r) => linhaAt(r, false)));
    const rot = ['', 'Atendimentos', 'TMA', 'Equipe', 'Nível', 'Pesquisas']; // rótulos do modo cartão (celular)
    $$('#a-tb tr').forEach((tr) => Array.from(tr.children).forEach((td, i) => { td.dataset.l = rot[i] || ''; }));
  }
  $('#a-busca').addEventListener('input', (ev) => { E.busca = ev.target.value; atendentes(); });

  /* ================= gráficos ================= */
  function vazio(box, txt) { box.replaceChildren(el('div', {class: 'vazio'}, txt)); }

  function barras(box, rows, campo, o) {
    if (!rows.length) { vazio(box, 'Sem dados para este recorte.'); return; }
    box.replaceChildren();
    const w = Math.max(280, box.clientWidth), h = 240, m = {t: 24, r: 8, b: 26, l: 34};
    const dom = rows.map((r) => r.faixa).concat((o.ref || []).map((r) => r.faixa)).filter((v, i, a) => a.indexOf(v) === i).sort();
    const x = d3.scaleBand().domain(dom).range([m.l, w - m.r]).padding(0.18);
    const ymax = d3.max(rows.concat(o.ref || []), (r) => r[campo]) || 1;
    const y = d3.scaleLinear().domain([0, Math.max(ymax, o.limite ? o.limite * 1.05 : 0)]).nice().range([h - m.b, m.t]);
    const svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + w + ' ' + h).attr('height', h).attr('role', 'img').attr('aria-label', 'Barras por meia hora: ' + o.un);
    svg.append('g').attr('transform', 'translate(' + m.l + ',0)').call(d3.axisLeft(y).ticks(4).tickSize(-(w - m.l - m.r)))
      .call((g) => { g.select('.domain').remove(); g.selectAll('line').style('stroke', 'var(--grid)'); });
    const pico = (f) => picos().indexOf(f) >= 0;
    svg.append('g').selectAll('rect').data(dom.filter(pico)).join('rect').attr('x', (f) => x(f) - x.step() * x.paddingInner() / 2).attr('width', x.step())
      .attr('y', m.t).attr('height', h - m.t - m.b).attr('rx', 4).style('fill', 'var(--fg)').style('opacity', 0.1);
    const bars = svg.append('g').selectAll('rect').data(rows).join('rect')
      .attr('x', (r) => x(r.faixa)).attr('width', x.bandwidth()).attr('rx', Math.min(4, x.bandwidth() / 3))
      .style('fill', (r) => (o.limite && r[campo] > o.limite ? 'var(--warn)' : 'var(--c1)'))
      .attr('y', o.a ? y(0) : (r) => y(r[campo])).attr('height', o.a ? 0 : (r) => y(0) - y(r[campo]));
    if (o.a) bars.transition().duration(320).delay((r, i) => i * 6).ease(d3.easeCubicOut).attr('y', (r) => y(r[campo])).attr('height', (r) => y(0) - y(r[campo]));
    if (o.limite) {
      svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(o.limite)).attr('y2', y(o.limite)).style('stroke', 'var(--bad)').style('stroke-dasharray', '4 4');
      // rótulo da meta acima do gráfico, à direita, como legenda (não briga com as barras)
      svg.append('line').attr('x1', w - m.r - 112).attr('x2', w - m.r - 92).attr('y1', 7).attr('y2', 7).style('stroke', 'var(--bad)').style('stroke-dasharray', '4 4');
      svg.append('text').attr('x', w - m.r).attr('y', 11).attr('text-anchor', 'end').style('fill', 'var(--bad)').style('font-weight', 600).text(o.limiteTxt || o.limite + ' min');
    }
    if (o.ref && o.ref.length) {
      const ln = d3.line().x((r) => x(r.faixa) + x.bandwidth() / 2).y((r) => y(r[campo]));
      const p = svg.append('path').datum(o.ref).attr('d', ln).style('fill', 'none').style('stroke', 'var(--fg)').style('stroke-width', 2).style('opacity', 0.55).style('stroke-dasharray', '5 4');
      svg.selectAll('.rp').data(o.ref).join('circle').attr('cx', (r) => x(r.faixa) + x.bandwidth() / 2).attr('cy', (r) => y(r[campo])).attr('r', 2.5).style('fill', 'var(--fg)').style('opacity', 0.55);
      if (o.a) p.style('opacity', 0).transition().delay(300).duration(400).style('opacity', 0.55);
    }
    svg.selectAll('.t').data(dom.filter((f) => f.slice(3) === '00')).join('text').attr('x', (f) => x(f) + x.bandwidth() / 2).attr('y', h - 7).attr('text-anchor', 'middle').text((f) => Number(f.slice(0, 2)) + 'h');
    if (x.bandwidth() >= 24) {
      svg.selectAll('.v').data(rows).join('text').attr('x', (r) => x(r.faixa) + x.bandwidth() / 2).attr('y', (r) => y(r[campo]) - 4).attr('text-anchor', 'middle')
        .style('font-size', '11px').text((r) => o.fmt(r[campo]));
    }
    // área de toque por coluna inteira (fácil no celular)
    svg.append('g').selectAll('rect').data(dom).join('rect').attr('x', (f) => x(f) - x.step() * x.paddingInner() / 2).attr('width', x.step()).attr('y', m.t).attr('height', h - m.t - m.b)
      .style('fill', 'transparent')
      .on('mousemove touchstart', (ev, f) => {
        const r = rows.find((q) => q.faixa === f), rf = (o.ref || []).find((q) => q.faixa === f);
        bars.style('opacity', (q) => (q.faixa === f ? 1 : 0.45));
        dica(ev, f + (pico(f) ? ' · pico' : ''), (r ? o.fmt(r[campo]) : '0') + ' ' + o.un, rf ? o.refUn + ': ' + o.fmt(rf[campo]) : (r && r.dias > 1 ? r.dias + ' dias no cálculo' : ''));
      })
      .on('mouseleave touchend', () => { bars.style('opacity', 1); semDica(); });
  }

  function linha(box, dias, campo, a, meta) {
    if (dias.length < 2) { vazio(box, dias.length ? 'Escolha um período maior para ver a evolução.' : 'Sem dados para este recorte.'); return; }
    box.replaceChildren();
    const w = Math.max(280, box.clientWidth), h = 240, m = {t: 14, r: 12, b: 26, l: 40};
    const fmt = campo === 'senhas' ? (v) => f0.format(v) : campo === 'pct' || campo === 'aval' ? fpc : (v) => f1.format(v);
    dias = dias.filter((d) => isFinite(d[campo]));
    if (dias.length < 2) { vazio(box, 'Sem dados suficientes para esta métrica.'); return; }
    const x = d3.scalePoint().domain(dias.map((d) => d.data)).range([m.l, w - m.r]);
    const y = d3.scaleLinear().domain([0, Math.max(d3.max(dias, (d) => d[campo]) || 1, meta ? meta * 1.1 : 0)]).nice().range([h - m.b, m.t]);
    const svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + w + ' ' + h).attr('height', h).attr('role', 'img').attr('aria-label', 'Linha dia a dia');
    svg.append('g').attr('transform', 'translate(' + m.l + ',0)').call(d3.axisLeft(y).ticks(4).tickSize(-(w - m.l - m.r)).tickFormat(fmt))
      .call((g) => { g.select('.domain').remove(); g.selectAll('line').style('stroke', 'var(--grid)'); });
    const id = 'gr' + Math.random().toString(36).slice(2, 7), gr = svg.append('defs').append('linearGradient').attr('id', id).attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
    gr.append('stop').attr('offset', '0%').style('stop-color', 'var(--c1)').style('stop-opacity', 0.28);
    gr.append('stop').attr('offset', '100%').style('stop-color', 'var(--c1)').style('stop-opacity', 0);
    const area = d3.area().x((d) => x(d.data)).y0(y(0)).y1((d) => y(d[campo]));
    const ln = d3.line().x((d) => x(d.data)).y((d) => y(d[campo]));
    svg.append('path').datum(dias).attr('d', area).style('fill', 'url(#' + id + ')');
    if (meta) {
      svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(meta)).attr('y2', y(meta)).style('stroke', 'var(--bad)').style('stroke-dasharray', '4 4');
      svg.append('text').attr('x', w - m.r).attr('y', y(meta) - 4).attr('text-anchor', 'end').style('fill', 'var(--bad)').text('meta ' + f1.format(meta) + ' min');
      svg.selectAll('.acima').data(dias.filter((d) => d[campo] > meta)).join('circle').attr('cx', (d) => x(d.data)).attr('cy', (d) => y(d[campo])).attr('r', 3.2).style('fill', 'var(--bad)');
    }
    const p = svg.append('path').datum(dias).attr('d', ln).style('fill', 'none').style('stroke', 'var(--c1)').style('stroke-width', 2.2).style('stroke-linejoin', 'round');
    if (a) { const L = p.node().getTotalLength(); p.attr('stroke-dasharray', L + ' ' + L).attr('stroke-dashoffset', L).transition().duration(800).ease(d3.easeCubicOut).attr('stroke-dashoffset', 0); }
    const passo = Math.ceil(dias.length / Math.max(2, Math.floor((w - m.l) / 56)));
    svg.selectAll('.t').data(dias.filter((d, i) => i % passo === 0)).join('text').attr('x', (d) => x(d.data)).attr('y', h - 7).attr('text-anchor', 'middle').text((d) => dataBR(d.data));
    const sab = dias.filter((d) => diaSem(d.data) === 6);
    svg.selectAll('.sb').data(sab).join('circle').attr('cx', (d) => x(d.data)).attr('cy', (d) => y(d[campo])).attr('r', 3.5).style('fill', 'var(--panel)').style('stroke', 'var(--fg)').style('stroke-width', 1.5);
    const foco = svg.append('g').style('display', 'none');
    foco.append('line').attr('y1', m.t).attr('y2', h - m.b).style('stroke', 'var(--mut)').style('stroke-dasharray', '3 3');
    const pt = foco.append('circle').attr('r', 5).style('fill', 'var(--panel)').style('stroke', 'var(--c1)').style('stroke-width', 2.5);
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', w - m.l - m.r).attr('height', h - m.t - m.b).style('fill', 'transparent')
      .on('mousemove touchmove', (ev) => {
        const [mx] = d3.pointer(ev.touches ? ev.touches[0] : ev, svg.node()), sx = mx * (w / svg.node().getBoundingClientRect().width);
        const d = dias.reduce((b, q) => (Math.abs(x(q.data) - sx) < Math.abs(x(b.data) - sx) ? q : b));
        foco.style('display', null).attr('transform', 'translate(' + x(d.data) + ',0)'); pt.attr('cy', y(d[campo]));
        dica(ev, DIAS[diaSem(d.data)] + ' ' + dataBR(d.data), fmt(d[campo]) + ({senhas: ' senhas', espera: ' min de TME', tempo: ' min de TMA', pct: ' acima de 10 min', aval: ' avaliadas'})[campo],
          f0.format(d.senhas) + ' senhas · TME ' + f1.format(d.espera) + ' · TMA ' + f1.format(d.tempo));
      })
      .on('mouseleave touchend', () => { foco.style('display', 'none'); semDica(); });
  }

  function spark(svg, vals, melhor) {
    const w = svg.clientWidth || 120, h = 46;
    const s = d3.select(svg).attr('viewBox', '0 0 ' + w + ' ' + h); s.selectAll('*').remove();
    vals = vals.filter((v) => isFinite(v));
    if (vals.length < 2) return;
    const x = d3.scaleLinear().domain([0, vals.length - 1]).range([2, w - 2]), y = d3.scaleLinear().domain(d3.extent(vals)).nice().range([h - 4, 6]);
    const cor = 'var(--c1)';
    s.append('path').datum(vals).attr('d', d3.area().x((v, i) => x(i)).y0(h).y1((v) => y(v)).curve(d3.curveMonotoneX)).style('fill', cor).style('opacity', 0.12);
    s.append('path').datum(vals).attr('d', d3.line().x((v, i) => x(i)).y((v) => y(v)).curve(d3.curveMonotoneX)).style('fill', 'none').style('stroke', cor).style('stroke-width', 1.6).style('opacity', 0.8);
  }

  function contar(nodo, para, fmt, a) {
    const de = nodo._v == null ? 0 : nodo._v; nodo._v = para;
    if (!a || de === para || !isFinite(para)) { nodo.textContent = fmt(para); return; }
    const t0 = performance.now(), dur = 650;
    const passo = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); nodo.textContent = fmt(de + (para - de) * e); if (k < 1 && nodo._v === para) requestAnimationFrame(passo); };
    requestAnimationFrame(passo);
  }

  /* ================= dica, avisos, diálogo ================= */
  const tip = $('#tip');
  function dica(ev, titulo, linha1, linha2) {
    const p = ev.touches ? ev.touches[0] : ev;
    tip.replaceChildren(el('b', {}, titulo), el('div', {}, linha1), linha2 ? el('div', {class: 'mut'}, linha2) : '');
    tip.classList.add('on');
    const r = tip.getBoundingClientRect();
    let x = p.clientX + 14, y = p.clientY - r.height - 12;
    if (x + r.width > innerWidth - 8) x = p.clientX - r.width - 14;
    if (y < 8) y = p.clientY + 18;
    tip.style.left = Math.max(8, x) + 'px'; tip.style.top = y + 'px';
  }
  function semDica() { tip.classList.remove('on'); }

  function toast(msg, ruim) {
    const t = el('div', {class: 'toast' + (ruim ? ' bad' : ''), role: ruim ? 'alert' : 'status'}, msg);
    const box = $('#toasts'); box.appendChild(t);
    while (box.children.length > 3) box.firstElementChild.remove();
    setTimeout(() => { t.classList.add('sai'); setTimeout(() => t.remove(), 200); }, ruim ? 5000 : 2600);
  }

  function confirmar(titulo, conteudo, rotuloOk) {
    const d = $('#dlg');
    $('#dlg-t').textContent = titulo; $('#dlg-c').replaceChildren(conteudo); $('#dlg-ok').textContent = rotuloOk || 'Confirmar';
    return new Promise((res) => { d.onclose = () => res(d.returnValue === 'ok'); d.returnValue = ''; d.showModal(); });
  }

  /* ================= ao vivo ================= */
  function chip() {
    const c = $('#chip'), t = $('#chip-t');
    if (!E.user) return;
    if (!E.online) { c.className = 'chip off'; t.textContent = 'Sem conexão'; return; }
    if (!E.geradoEm) { c.className = 'chip'; t.textContent = 'Aguardando dados'; return; }
    const g = new Date(E.geradoEm), idade = (Date.now() - g) / 60000;
    c.className = 'chip ' + (idade <= 25 ? 'on' : 'warn');
    t.textContent = (idade <= 25 ? 'Ao vivo · ' : 'Dados de ') + hora(g);
    c.title = 'Resumo gerado às ' + hora(g) + '. A página confere a cada ' + C.ATUALIZAR_SEG + ' s; o servidor busca o gestor a cada 10 min.';
  }
  setInterval(() => {
    if (!E.user) return;
    const falta = Math.max(0, Math.round((E.proxima - Date.now()) / 1000));
    const hp = $('#h-prox'); if (hp) hp.textContent = E.carregando ? 'Atualizando…' : 'Próxima conferência em ' + falta + ' s';
    if (falta === 0 && !document.hidden) carregar(false);
    chip();
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && E.user && Date.now() - E.recebidoEm > C.ATUALIZAR_SEG * 1000) carregar(false); });
  let rz = 0;
  if ('ResizeObserver' in window) new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => render(false), 120); }).observe($('#main'));

  /* ================= acessos (gestor geral) ================= */
  async function carregarUsuarios() {
    try { E.usuarios = (await api('usuarios')).usuarios; usuariosTabela(); } catch (e) { if (e.codigo !== 'sessao') toast(e.message, true); }
  }
  function usuariosTabela() {
    const tb = $('#u-tb');
    if (!E.usuarios.length) { tb.replaceChildren(el('tr', {}, el('td', {colspan: 5, class: 'mut'}, 'Nenhum acesso criado ainda.'))); return; }
    tb.replaceChildren(...E.usuarios.map((u) => {
      const sel = el('select', {class: 'in', style: 'padding:6px 8px', 'aria-label': 'Papel de ' + u.usuario},
        el('option', {value: 'visualizador'}, 'Visualizador'), el('option', {value: 'gestor'}, 'Gestor'));
      sel.value = u.papel;
      sel.onchange = () => acaoUsuario({acao: 'usuario_alterar', usuario: u.usuario, papel: sel.value}, 'Papel alterado.');
      const sw = el('button', {class: 'sw', role: 'switch', 'aria-checked': String(u.ativo), 'aria-label': 'Acesso ativo de ' + u.usuario});
      sw.onclick = () => acaoUsuario({acao: 'usuario_alterar', usuario: u.usuario, ativo: !u.ativo}, u.ativo ? 'Acesso desativado.' : 'Acesso reativado.');
      const bSenha = el('button', {class: 'btn sm'}, 'Nova senha');
      bSenha.onclick = async () => {
        const inp = el('input', {class: 'in', type: 'text', minlength: 8, value: senhaAleatoria()});
        const ok = await confirmar('Nova senha para ' + u.usuario, el('label', {class: 'fld'}, 'Senha (mín. 8 caracteres). Copie antes de confirmar:', inp), 'Salvar senha');
        if (ok) acaoUsuario({acao: 'usuario_alterar', usuario: u.usuario, senha: inp.value}, 'Senha redefinida.');
      };
      const bDel = el('button', {class: 'btn sm bad'}, 'Excluir');
      bDel.onclick = async () => { if (await confirmar('Excluir ' + u.usuario + '?', el('p', {}, 'A pessoa perde o acesso na hora. Isso não pode ser desfeito.'), 'Excluir')) acaoUsuario({acao: 'usuario_excluir', usuario: u.usuario}, 'Acesso excluído.'); };
      return el('tr', {}, el('td', {}, u.usuario), el('td', {}, u.nome), el('td', {}, sel), el('td', {}, sw),
        el('td', {class: 'n'}, el('div', {style: 'display:flex;gap:6px;justify-content:flex-end'}, bSenha, bDel)));
    }));
  }
  async function acaoUsuario(corpo, msg) {
    try { const r = await api(corpo.acao, corpo); E.usuarios = r.usuarios; usuariosTabela(); toast(msg); }
    catch (e) { if (e.codigo !== 'sessao') toast(e.message, true); usuariosTabela(); }
  }
  function senhaAleatoria() {
    const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', v = new Uint32Array(12); crypto.getRandomValues(v);
    return Array.from(v, (n) => a[n % a.length]).join('');
  }
  $('#n-gerar').addEventListener('click', () => { $('#n-senha').value = senhaAleatoria(); $('#n-senha').select(); });
  $('#f-novo').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const corpo = {usuario: $('#n-user').value.trim().toLowerCase(), nome: $('#n-nome').value.trim(), papel: $('#n-papel').value, senha: $('#n-senha').value};
    try {
      const r = await api('usuario_criar', corpo); E.usuarios = r.usuarios; usuariosTabela();
      toast('Acesso criado para ' + corpo.usuario + '. Passe a senha por um canal privado.');
      ev.target.reset();
    } catch (e) { if (e.codigo !== 'sessao') toast(e.message, true); }
  });

  /* ================= utilidades DOM ================= */
  function el(tag, attrs) {
    const n = document.createElement(tag);
    Object.keys(attrs || {}).forEach((k) => { if (k.slice(0, 2) === 'on') n[k] = attrs[k]; else if (attrs[k] != null && attrs[k] !== false) n.setAttribute(k, attrs[k]); });
    for (let i = 2; i < arguments.length; i++) { const c = arguments[i]; if (c === '' || c == null) continue; n.append(c instanceof Node ? c : document.createTextNode(String(c))); }
    return n;
  }
  /** Ícone de senha fictícia: fantasma em traço fino, herda a cor do texto. */
  function fantasma(rotulo) {
    const sp = document.createElement('span');
    sp.className = 'ghost'; sp.setAttribute('role', 'img'); sp.setAttribute('aria-label', rotulo || 'fictícia'); sp.title = rotulo || 'Senha fictícia';
    sp.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3.5 13.5V7.2a4.5 4.5 0 0 1 9 0v6.3l-1.5-1.2-1.5 1.2-1.5-1.2-1.5 1.2-1.5-1.2z"/>' +
      '<circle cx="6.4" cy="7.4" r=".75" fill="currentColor" stroke="none"/><circle cx="9.6" cy="7.4" r=".75" fill="currentColor" stroke="none"/></svg>';
    return sp;
  }
  function svgEl(tag, attrs) { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k])); return n; }

  /* ================= ponte para escalas.js e ajustes.js ================= */
  /* Tabelas editáveis (escala, equipe) viram cartões no celular: cada célula recebe o rótulo da sua coluna. */
  function rotularTabelas() {
    $$('table.esc').forEach((t) => {
      const cab = $$('thead th', t).map((th) => (th.dataset.l != null ? th.dataset.l : th.textContent.trim()));
      $$('tbody tr', t).forEach((tr) => Array.from(tr.children).forEach((td, i) => { if (td.dataset.l == null) td.dataset.l = cab[i] || ''; }));
    });
  }
  let rotTimer = 0;
  new MutationObserver(() => { cancelAnimationFrame(rotTimer); rotTimer = requestAnimationFrame(rotularTabelas); }).observe($('#main'), {childList: true, subtree: true});

  window.Painel = {E: E, C: C, VIEWS: VIEWS, api: api, el: el, svgEl: svgEl, fantasma: fantasma, toast: toast, confirmar: confirmar, dica: dica, semDica: semDica, $: $, $$: $$,
    f0: f0, f1: f1, dataBR: dataBR, diaSem: diaSem, somaDias: somaDias, hojeBA: hojeBA, hora: hora, vazio: vazio, render: render, aplicar: aplicar,
    rankAtual: rankAtual, feriado: feriado, ultimoDia: ultimoDia, carregar: carregar, RM: RM};

  /* ================= início ================= */
  marcarSegs();
  try { E.token = sessionStorage.getItem('painel.token'); } catch (e) { E.token = null; }
  if (E.token) entrarComToken().catch(() => telaLogin()); else telaLogin();
})();
