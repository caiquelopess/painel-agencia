/* Aba "Ao vivo": fila e atendimentos em curso, lidos do Monitor de agência do gestor,
   com alertas do navegador para a gestão. Depende de painel.js (window.Painel). */
(function () {
  'use strict';
  const P = window.Painel, E = P.E, el = P.el, $ = P.$;
  const INTERVALO = 30; // s entre leituras (o servidor guarda a leitura por 45 s para todos)
  const ST = {dados: null, lidoEm: 0, erro: '', proxima: 0, lendo: false, vistos: lerVistos(), som: lerPref('aovivo.som', true), primeira: true};

  function lerPref(k, p) { try { const v = localStorage.getItem(k); return v == null ? p : v === '1'; } catch (e) { return p; } }
  function gravarPref(k, v) { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) { /* ok */ } }
  function lerVistos() { try { return new Set(JSON.parse(sessionStorage.getItem('aovivo.vistos')) || []); } catch (e) { return new Set(); } }
  function gravarVistos() { try { sessionStorage.setItem('aovivo.vistos', JSON.stringify(Array.from(ST.vistos).slice(-400))); } catch (e) { /* ok */ } }

  const gestao = () => E.user && E.user.papel !== 'visualizador';
  const lim = () => E.cfg.alertas;
  // minutos "agora": soma o tempo desde a leitura, para o relógio andar entre uma leitura e outra
  const agoraMin = (s) => (s.min == null ? null : s.min + (Date.now() - ST.lidoEm) / 60000);
  const fmt = (m) => { if (m == null) return '—'; const t = Math.max(0, Math.floor(m * 60)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

  function nivelEspera(m) {
    const a = lim(); if (m == null) return '';
    if (m >= a.critico) return 'crit';
    if (m >= a.critico - 5) return 'quase';
    if (m >= a.espera) return 'alerta';
    return m >= a.espera * 0.66 ? 'atencao' : 'ok';
  }
  function nivelAtend(m) { const a = lim(); if (m == null) return ''; return m >= a.atendimento ? 'alerta' : m >= a.atendimento * 0.8 ? 'atencao' : 'ok'; }

  /* ---------- leitura ---------- */
  async function ler(manual) {
    if (!gestao() || ST.lendo) return;
    ST.lendo = true; if (manual) desenhar();
    try {
      const r = await P.api('ao_vivo');
      ST.dados = r; ST.lidoEm = r.em ? Math.min(Date.now(), new Date(r.em).getTime()) : Date.now(); ST.erro = '';
      avaliarAlertas();
    } catch (e) {
      if (e.codigo === 'sessao') return;
      ST.erro = e.message;
    } finally {
      ST.lendo = false; ST.proxima = Date.now() + INTERVALO * 1000; ST.primeira = false; desenhar();
    }
  }

  /* ---------- alertas ---------- */
  function avisar(chave, titulo, corpo, critico) {
    if (ST.vistos.has(chave)) return;
    ST.vistos.add(chave); gravarVistos();
    P.toast(titulo + ' · ' + corpo, critico);
    if (ST.som) bipe(critico);
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(titulo, {body: corpo, tag: chave, renotify: true, requireInteraction: !!critico, silent: !ST.som});
        n.onclick = () => { window.focus(); P.$('.tab[data-view=aovivo]') && location.replace('#aovivo'); n.close(); };
      } catch (e) { /* alguns celulares só notificam por service worker; o aviso na tela continua */ }
    }
  }
  function avaliarAlertas() {
    const d = ST.dados; if (!d || !d.configurado) return;
    const a = lim(), hoje = P.hojeBA();
    d.esperando.forEach((s) => {
      const m = agoraMin(s); if (m == null) return;
      const id = hoje + '|' + (s.senha || s.chegada) + '|';
      if (m >= a.critico) avisar(id + 'crit', 'Espera crítica: ' + s.senha, 'Esperando há ' + fmt(m) + ' min. Passou de ' + a.critico + ' min.', true);
      else if (m >= a.critico - 5) avisar(id + 'quase', 'Tmax ' + a.critico + ': ' + s.senha, 'Esperando há ' + fmt(m) + ' min. Faltam ' + Math.ceil(a.critico - m) + ' min para ' + a.critico + '.', true);
      else if (m >= a.espera) avisar(id + 'esp', 'Senha esperando: ' + s.senha, 'Na fila há ' + fmt(m) + ' min.', false);
    });
    d.atendendo.forEach((s) => {
      const m = agoraMin(s); if (m == null || m < a.atendimento) return;
      avisar(hoje + '|' + (s.senha || s.agente) + '|atd', 'Atendimento longo: ' + (s.agente || 'guichê ' + s.guiche),
        'Senha ' + (s.senha || '?') + ' há ' + fmt(m) + ' min' + (s.guiche ? ' · guichê ' + s.guiche : '') + '.', false);
    });
  }
  let ctx = null;
  function bipe(forte) {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      [0, forte ? 0.22 : null].forEach((t) => {
        if (t == null) return;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = forte ? 880 : 660; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.18); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
      });
    } catch (e) { /* sem som */ }
  }

  /* ---------- tela ---------- */
  function contagem() {
    const d = ST.dados; if (!d || !d.configurado) return {fila: 0, crit: 0, alerta: 0};
    let crit = 0, alerta = 0;
    d.esperando.forEach((s) => { const n = nivelEspera(agoraMin(s)); if (n === 'crit' || n === 'quase') crit++; else if (n === 'alerta') alerta++; });
    d.atendendo.forEach((s) => { if (nivelAtend(agoraMin(s)) === 'alerta') alerta++; });
    return {fila: d.esperando.length, crit: crit, alerta: alerta};
  }
  function selo() {
    const t = $('.tab[data-view=aovivo]'); if (!t) return;
    const c = contagem(), n = c.crit + c.alerta;
    let b = t.querySelector('.cnt');
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = el('span', {class: 'cnt'}); t.append(b); }
    b.className = 'cnt' + (c.crit ? ' crit' : '');
    b.textContent = n; b.title = c.crit ? c.crit + ' perto ou acima do limite crítico' : n + ' em alerta';
    document.title = (c.crit ? '⚠ ' : '(' + n + ') ') + 'Painel da agência';
  }

  function kpi(rotulo, valor, sub, nivel) {
    return el('div', {class: 'card kpi av-k ' + (nivel || '')}, el('div', {class: 'l'}, rotulo), el('div', {class: 'v num'}, valor), el('div', {class: 'mt'}, sub || ''));
  }
  function barra(m, max) {
    const p = Math.max(0, Math.min(100, (m || 0) / max * 100));
    return el('span', {class: 'av-bar', 'aria-hidden': 'true'}, el('i', {style: 'width:' + p.toFixed(1) + '%'}));
  }

  function desenhar() {
    selo();
    if (E.view !== 'aovivo') return;
    const box = $('#av-corpo'); if (!box) return;
    if (ehOcupado()) return;
    const d = ST.dados, a = lim();
    const topo = $('#av-estado');
    if (topo) topo.textContent = ST.lendo ? 'Lendo o gestor…' : ST.erro ? 'Falhou: ' + ST.erro
      : ST.lidoEm ? 'Lido do gestor às ' + new Date(ST.lidoEm).toLocaleTimeString('pt-BR', {timeZone: 'America/Bahia'}) + ' · próxima em ' + Math.max(0, Math.round((ST.proxima - Date.now()) / 1000)) + ' s' : '';
    botaoNotif();
    if (!d) { if (!box.firstChild) box.replaceChildren(el('div', {class: 'card vazio'}, el('span', {class: 'spin'}), ' Lendo o monitor do gestor…')); return; }
    if (!d.configurado) {
      box.replaceChildren(el('div', {class: 'card'}, el('h2', {}, 'Monitor de agência ainda não reconhecido'),
        el('p', {}, 'O servidor abriu o Monitor de agência do gestor, mas ainda não reconheceu a lista de senhas (fila e atendimentos).'),
        el('ol', {}, el('li', {}, 'No Apps Script, rode testarMonitor com a loja aberta.'),
          el('li', {}, 'Copie o log e mande para ajustarmos a leitura. O log mostra as consultas que a página do monitor faz.'))));
      return;
    }
    const esp = d.esperando.map((s) => Object.assign({}, s, {m: agoraMin(s)})), atd = d.atendendo.map((s) => Object.assign({}, s, {m: agoraMin(s)}));
    const maxE = esp.reduce((x, s) => Math.max(x, s.m || 0), 0), maxA = atd.reduce((x, s) => Math.max(x, s.m || 0), 0);
    const nE = nivelEspera(esp.length ? maxE : null);
    const lead = !esp.length ? 'Ninguém esperando agora.'
      : nE === 'crit' ? 'Tem senha acima de ' + a.critico + ' min de espera. Chame já.'
      : nE === 'quase' ? 'Uma senha está a menos de 5 min do limite de ' + a.critico + ' min.'
      : esp.length + (esp.length === 1 ? ' senha esperando' : ' senhas esperando') + '; a mais antiga há ' + fmt(maxE) + ' min.';
    const linhaE = (s) => el('tr', {class: 'nv-' + nivelEspera(s.m)}, el('td', {class: 'num b'}, s.senha || '—'), el('td', {}, s.servico || ''),
      el('td', {class: 'num'}, s.chegada || ''), el('td', {class: 'num'}, el('span', {class: 'av-t'}, fmt(s.m)), barra(s.m, a.critico)));
    const linhaA = (s) => el('tr', {class: 'nv-' + nivelAtend(s.m)}, el('td', {}, s.agente || '—'), el('td', {class: 'num'}, s.guiche || ''),
      el('td', {class: 'num b'}, s.senha || ''), el('td', {class: 'num'}, el('span', {class: 'av-t'}, fmt(s.m)), barra(s.m, a.atendimento * 1.5)));
    box.replaceChildren(
      el('p', {class: 'lead av-lead ' + nE}, lead),
      el('div', {class: 'grid4'},
        kpi('Esperando agora', esp.length, '', esp.length ? '' : 'ok'),
        kpi('Maior espera', esp.length ? fmt(maxE) : '—', 'Alerta ' + a.espera + ' · limite ' + a.critico + ' min', nE),
        kpi('Em atendimento', atd.length, ''),
        kpi('Atendimento mais longo', atd.length ? fmt(maxA) : '—', 'Alerta ' + a.atendimento + ' min', nivelAtend(atd.length ? maxA : null))),
      el('div', {class: 'grid2'},
        el('div', {class: 'card'}, el('h2', {}, 'Fila'), el('div', {class: 'mut sm'}, 'Da mais antiga para a mais nova. A barra enche até o limite de ' + a.critico + ' min.'),
          esp.length ? el('div', {class: 'twrap'}, el('table', {class: 'av-tab'}, el('thead', {}, el('tr', {}, ...['Senha', 'Serviço', 'Chegou', 'Esperando'].map((t) => el('th', {}, t)))), el('tbody', {}, ...esp.map(linhaE))))
            : el('p', {class: 'vazio-es'}, 'Fila vazia.')),
        el('div', {class: 'card'}, el('h2', {}, 'Em atendimento'), el('div', {class: 'mut sm'}, 'Alerta quando uma senha passa de ' + a.atendimento + ' min com o mesmo atendente.'),
          atd.length ? el('div', {class: 'twrap'}, el('table', {class: 'av-tab'}, el('thead', {}, el('tr', {}, ...['Atendente', 'Guichê', 'Senha', 'Tempo'].map((t) => el('th', {}, t)))), el('tbody', {}, ...atd.map(linhaA))))
            : el('p', {class: 'vazio-es'}, 'Ninguém em atendimento.'))));
  }
  function ehOcupado() { const a = document.activeElement; return a && a.closest && a.closest('#av-corpo') && /INPUT|SELECT|TEXTAREA/.test(a.tagName); }

  function botaoNotif() {
    const b = $('#av-notif'), s = $('#av-som'); if (!b) return;
    s.setAttribute('aria-pressed', String(ST.som)); s.textContent = ST.som ? 'Som ligado' : 'Som desligado';
    if (!('Notification' in window)) { b.disabled = true; b.textContent = 'Navegador sem notificações'; return; }
    const p = Notification.permission;
    b.disabled = p !== 'default';
    b.textContent = p === 'granted' ? 'Notificações ativas' : p === 'denied' ? 'Notificações bloqueadas no navegador' : 'Ativar notificações';
    b.title = p === 'denied' ? 'Libere nas configurações do site (cadeado ao lado do endereço).' : 'Avisos mesmo com a aba em segundo plano, enquanto o painel estiver aberto.';
  }
  $('#av-notif').addEventListener('click', async () => {
    try { await Notification.requestPermission(); } catch (e) { /* ok */ }
    botaoNotif();
    if (Notification.permission === 'granted') { try { new Notification('Alertas ligados', {body: 'Você será avisado sobre esperas e atendimentos longos.'}); } catch (e) { /* ok */ } }
  });
  $('#av-som').addEventListener('click', () => { ST.som = !ST.som; gravarPref('aovivo.som', ST.som); if (ST.som) bipe(false); botaoNotif(); });
  $('#av-ler').addEventListener('click', () => ler(true));

  // relógio: atualiza tempos a cada segundo, lê o gestor a cada INTERVALO e reavalia alertas entre leituras
  setInterval(() => {
    if (!gestao()) return;
    if (!ST.lendo && Date.now() >= ST.proxima) { ler(false); return; }
    if (ST.dados) avaliarAlertas();
    desenhar();
  }, 1000);

  P.VIEWS.aovivo = () => desenhar();
  window.AoVivo = {ST: ST, ler: ler, nivelEspera: nivelEspera};
})();
