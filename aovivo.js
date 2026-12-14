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
      ultLinha = 0; ST.dados = r; ST.lidoEm = r.em ? Math.min(Date.now(), new Date(r.em).getTime()) : Date.now(); ST.erro = '';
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
    const naTela = P.E && P.E.view === 'hoje' && document.visibilityState === 'visible';
    if (!naTela) P.toast(titulo + ' · ' + corpo, critico);
    if (ST.som) bipe(critico);
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(titulo, {body: corpo, tag: chave, renotify: true, requireInteraction: !!critico, silent: !ST.som});
        n.onclick = () => { window.focus(); location.replace('#hoje'); n.close(); };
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
    const t = $('.tab[data-view=hoje]'); if (!t) return;
    const c = contagem(), n = c.crit + c.alerta;
    let b = t.querySelector('.cnt');
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = el('span', {class: 'cnt'}); t.append(b); }
    b.className = 'cnt' + (c.crit ? ' crit' : '');
    b.textContent = n; b.title = c.crit ? c.crit + ' perto ou acima do limite crítico' : n + ' em alerta';
    document.title = (c.crit ? '⚠ ' : '(' + n + ') ') + 'Painel da agência';
  }

  let ultLinha = 0;
  function desenhar() {
    selo();
    if (E.view !== 'hoje' || !gestao()) return;
    const box = $('#av-corpo'); if (!box) return;
    const d = ST.dados, a = lim();
    const topo = $('#av-estado');
    if (topo) topo.textContent = ST.lendo ? 'Lendo o gestor…' : ST.erro ? 'Falhou: ' + ST.erro
      : ST.lidoEm ? 'Monitor lido às ' + new Date(ST.lidoEm).toLocaleTimeString('pt-BR', {timeZone: 'America/Bahia'}) + ' · próxima em ' + Math.max(0, Math.round((ST.proxima - Date.now()) / 1000)) + ' s' : '';
    botaoNotif();
    const alarme = $('#ag-alarme'), mesas = $('#ag-mesas');
    if (!d) {
      if (!box.firstChild) box.replaceChildren(el('div', {class: 'vazio'}, el('span', {class: 'spin'}), ' Lendo o monitor do gestor…'));
      return;
    }
    if (!d.configurado) {
      alarme.replaceChildren(); mesas.replaceChildren(el('p', {class: 'mut sm'}, 'Aparece quando o monitor for reconhecido.'));
      box.replaceChildren(el('h3', {style: 'margin:0 0 6px;font-size:15px'}, 'Ainda não reconheci o Monitor de agência'),
        el('p', {class: 'mut', style: 'margin:0'}, 'O servidor abre o monitor do gestor, mas ainda não achou a lista de senhas. No Apps Script, rode testarMonitor com a loja aberta e mande o log.'));
      return;
    }
    const esp = d.esperando.map((s) => Object.assign({}, s, {m: agoraMin(s)})).sort((x, y) => (y.m || 0) - (x.m || 0));
    const atd = d.atendendo.map((s) => Object.assign({}, s, {m: agoraMin(s)})).sort((x, y) => (y.m || 0) - (x.m || 0));
    const v = esp[0], nv = v ? nivelEspera(v.m) : '';
    // faixa de alarme: só com senha perto do Tmax ou acima dele
    if (v && (nv === 'quase' || nv === 'crit')) {
      const falta = a.critico - v.m, passou = falta <= 0;
      alarme.replaceChildren(el('div', {class: 'ag-alarme' + (passou ? ' passou' : ''), role: 'alert'},
        el('span', {class: 'ic', 'aria-hidden': 'true'}, '⚠'),
        el('div', {}, el('b', {}, 'Tmax ' + a.critico + ': '), (v.senha || 'Uma senha') + ' está há ', el('b', {class: 'num'}, fmt(v.m)), ' na fila. ' + (passou ? 'Passou do limite.' : 'Chame em seguida.')),
        el('div', {class: 'cd num'}, passou ? '+' + fmt(-falta) : fmt(falta), el('small', {}, passou ? 'acima de ' + a.critico + ' min' : 'até ' + a.critico + ' min'))));
    } else alarme.replaceChildren();
    const chip = (s) => {
      const n = nivelEspera(s.m), marca = n === 'crit' || n === 'quase' ? '⚠' : n === 'alerta' ? '!' : '';
      return el('li', {class: 'fchip ' + n, title: (s.servico ? s.servico + ' · ' : '') + (s.chegada ? 'chegou ' + s.chegada : '')},
        marca ? el('span', {'aria-hidden': 'true'}, marca) : '', el('b', {class: 'num'}, s.senha || '—'), el('span', {class: 'q num'}, fmt(s.m)),
        s.ficticia ? el('span', {class: 'q', title: 'Senha fictícia (nome do cliente com apóstrofo)'}, 'fict.') : '',
        marca ? el('span', {class: 'sr'}, n === 'alerta' ? ' passou de ' + a.espera + ' min' : ' perto do limite') : '');
    };
    const maxA = atd.length ? atd[0].m : null;
    box.replaceChildren(el('div', {class: 'ag-fila'},
      el('div', {class: 'ag-big num'}, String(esp.length), el('small', {}, esp.length === 1 ? 'esperando' : 'esperando')),
      esp.length ? el('ul', {class: 'fchips', 'aria-label': 'Fila, da mais antiga para a mais nova'}, ...esp.map(chip))
        : el('div', {class: 'ag-ok'}, el('span', {'aria-hidden': 'true', style: 'font-size:20px'}, '✓'), 'Ninguém esperando. A fila está zerada.')),
      el('div', {class: 'ag-sub'}, el('span', {}, 'Em atendimento: ', el('b', {class: 'num'}, String(atd.length))),
        el('span', {}, 'Mais longo: ', el('b', {class: 'num' + (maxA != null && maxA >= a.atendimento ? ' cmp ruim' : '')}, maxA == null ? '—' : fmt(maxA) + ' min')),
        el('span', {}, 'Alertas: espera ' + a.espera + ' min · atendimento ' + a.atendimento + ' min · Tmax ' + a.critico + ' min')));
    mesas.replaceChildren(...(atd.length ? atd.map((s) => {
      const al = nivelAtend(s.m) === 'alerta', p = Math.max(0, Math.min(100, (s.m || 0) / (a.atendimento * 1.5) * 100));
      return el('div', {class: 'mesa' + (al ? ' alerta' : '')},
        el('span', {}, s.agente || 'Guichê ' + (s.guiche || '?'), el('span', {class: 's'}, (s.guiche ? ' · guichê ' + s.guiche : '') + (s.senha ? ' · ' + s.senha : '') + (s.ficticia ? ' · fictícia' : ''))),
        el('span', {class: 't num'}, (al ? '! ' : '') + fmt(s.m)), el('span', {class: 'b', 'aria-hidden': 'true'}, el('i', {style: 'width:' + p.toFixed(1) + '%'})));
    }) : [el('p', {class: 'mut sm'}, 'Ninguém em atendimento.')]));
    if (window.Agora && Date.now() - ultLinha > 20000) { ultLinha = Date.now(); window.Agora.vivo(atd); }
  }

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
