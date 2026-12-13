/* Tela "Agora": a linha do dia. Movimento por meia hora contra o dia típico, turnos e almoços da escala
   da semana e quem está atendendo agora, tudo no mesmo eixo de horas. Depende de painel.js e motor.js. */
(function () {
  'use strict';
  const P = window.Painel, E = P.E, el = P.el, $ = P.$;
  const ST = {box: null, o: null, vivo: [], vivoEm: 0, tabela: false};
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.round(m % 60)).padStart(2, '0');
  const fmt = (m) => { const t = Math.max(0, Math.floor(m * 60)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  const agoraMin = () => { const p = new Intl.DateTimeFormat('en-GB', {timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date()).split(':'); return +p[0] * 60 + +p[1]; };

  /** Pessoas da escala de hoje, com turno, almoço e a senha que estão atendendo (pelo nome no gestor). */
  function pessoasDoDia(dia) {
    const seg = Motor.segunda(dia), escala = (E.escalas || []).find((e) => e.semana === seg);
    if (!escala) return {escala: null, lista: []};
    const sab = new Date(dia + 'T12:00:00Z').getUTCDay() === 6, campo = sab ? 's' : 'u';
    const almoco = sab ? (escala.almocoSab || {}) : (escala.almoco || {}), dur = E.cfg.almoco.duracao;
    const porNome = {};
    ST.vivo.forEach((s) => { if (s.agente) porNome[Motor.norm(s.agente)] = s; });
    const lista = [];
    (E.equipe || []).forEach((p) => {
      if (p.ativo === false || Motor.deFerias(p, seg)) return;
      const t = escala.turnos && escala.turnos[p.id] && Motor.turno(escala.turnos[p.id][campo]);
      if (!t) return;
      const a = Motor.min(almoco[p.id]);
      const v = porNome[Motor.norm(p.gestor || '')] || porNome[Motor.norm(p.nome)];
      lista.push({id: p.id, nome: p.nome, ini: t.ini, fim: t.fim, al: a == null ? null : a, alFim: a == null ? null : a + dur, vivo: v || null});
    });
    lista.sort((x, y) => x.ini - y.ini || x.fim - y.fim || (x.nome < y.nome ? -1 : 1));
    return {escala: escala, lista: lista};
  }

  function desenhar() {
    const box = ST.box, o = ST.o; if (!box || !o) return;
    const hoje = o.dia === P.hojeBA(), ag = hoje ? agoraMin() : null;
    const {escala, lista} = pessoasDoDia(o.dia);
    const ini = 9 * 60, fim = 20 * 60, W = Math.max(320, box.clientWidth || 900), compacto = W < 600;
    const ml = compacto ? 72 : 100, mr = compacto ? 8 : 16, topo = compacto ? 110 : 130, lane = 22;
    const x = (m) => ml + (Math.max(ini, Math.min(fim, m)) - ini) / (fim - ini) * (W - ml - mr);
    const yPes = topo + 34, H = yPes + Math.max(1, lista.length) * lane + (lista.length ? 8 : 28);
    const fx = {}; o.faixas.forEach((r) => { fx[r.faixa] = r.senhas; });
    const rf = {}; (o.ref || []).forEach((r) => { rf[r.faixa] = r.senhas; });
    const faixas = Motor.FAIXAS, max = Math.max(4, ...faixas.map((f) => Math.max(fx[f] || 0, rf[f] || 0)));
    const y = (v) => topo - (v / max) * (topo - 18), bw = x(ini + 30) - x(ini);
    const picos = E.cfg.picos || [];
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" role="img" aria-label="Linha do dia: senhas por meia hora, turnos, almoços e atendimentos">';
    for (let h = 9; h <= 20; h++) {
      s += '<line x1="' + x(h * 60) + '" x2="' + x(h * 60) + '" y1="10" y2="' + (H - 4) + '" style="stroke:var(--grid)"/>';
      if (!compacto || h % 2 === 1) s += '<text x="' + x(h * 60) + '" y="' + (topo + 16) + '" text-anchor="middle">' + h + 'h</text>';
    }
    picos.forEach((p) => { const m = Motor.min(p); if (m != null) s += '<rect x="' + x(m) + '" y="10" width="' + bw + '" height="' + (H - 14) + '" style="fill:var(--c2);opacity:.08"/>'; });
    faixas.forEach((f) => {
      const v = fx[f]; if (!v) return;
      const m = Motor.min(f), corrente = hoje && ag >= m && ag < m + 30;
      s += '<rect class="hov" data-t="' + esc(f + ' · ' + v + (v === 1 ? ' senha' : ' senhas') + (rf[f] != null ? ' (típico ' + P.f1.format(rf[f]) + ')' : '') + (corrente ? ' · meia hora em curso' : '')) + '" x="' + (x(m) + bw * 0.18) + '" y="' + y(v) + '" width="' + (bw * 0.64) + '" height="' + (topo - y(v)) + '" rx="3" style="fill:var(--c1)' + (corrente ? ';opacity:.5' : '') + '"/>';
    });
    const pts = faixas.filter((f) => rf[f] != null).map((f) => [x(Motor.min(f)) + bw / 2, y(rf[f])]);
    if (pts.length > 1) s += '<path d="' + pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('') + '" style="fill:none;stroke:var(--mut);stroke-width:2;stroke-dasharray:4 4"/>';
    if (!lista.length) {
      s += '<text x="' + ml + '" y="' + (yPes + 12) + '">' + (escala ? 'Ninguém escalado neste dia.' : compacto ? 'Sem escala desta semana.' : 'Sem escala cadastrada para esta semana. Crie em Escalas para ver turnos e almoços aqui.') + '</text>';
    }
    const lim = E.cfg.alertas.atendimento;
    lista.forEach((p, i) => {
      const yy = yPes + i * lane;
      s += '<text x="' + (ml - 10) + '" y="' + (yy + 11) + '" text-anchor="end" style="fill:var(--fg);font-size:12.5px">' + esc(p.nome) + '</text>';
      s += '<rect class="hov" data-t="' + esc(p.nome + ' · ' + hm(p.ini) + ' às ' + hm(p.fim)) + '" x="' + x(p.ini) + '" y="' + (yy + 3) + '" width="' + Math.max(2, x(p.fim) - x(p.ini)) + '" height="10" rx="5" style="fill:var(--c1s)"/>';
      if (p.al != null) s += '<rect class="hov" data-t="' + esc(p.nome + ' · almoço ' + hm(p.al) + ' às ' + hm(p.alFim)) + '" x="' + x(p.al) + '" y="' + (yy + 3) + '" width="' + Math.max(2, x(p.alFim) - x(p.al)) + '" height="10" rx="5" style="fill:var(--mut);opacity:.55"/>';
      if (!hoje) return;
      const v = p.vivo;
      if (v && v.m != null) {
        const al = v.m >= lim, a0 = ag - v.m;
        s += '<rect class="hov" data-t="' + esc(p.nome + ' · ' + (v.senha || 'senha') + ' há ' + fmt(v.m) + ' min' + (v.guiche ? ' · guichê ' + v.guiche : '')) + '" x="' + x(a0) + '" y="' + (yy + 3) + '" width="' + Math.max(4, x(ag) - x(a0)) + '" height="10" rx="5" style="fill:var(' + (al ? '--warn' : '--c1') + ')"/>';
        if (al) s += '<text x="' + (x(ag) + 8) + '" y="' + (yy + 12) + '" style="fill:var(--warn);font-size:12px;font-weight:700">! ' + esc((v.senha || '') + ' · ' + fmt(v.m) + ' · passou de ' + lim) + '</text>';
      } else if (p.al != null && p.al <= ag && ag < p.alFim) {
        s += '<text x="' + (x(p.alFim) + 8) + '" y="' + (yy + 12) + '" style="font-size:12px">no almoço até ' + hm(p.alFim) + '</text>';
      }
    });
    if (hoje && ag >= ini && ag <= fim) s += '<line x1="' + x(ag) + '" x2="' + x(ag) + '" y1="6" y2="' + (H - 4) + '" style="stroke:var(--fg);stroke-width:1.5"/><text x="' + (x(ag) + 4) + '" y="12" style="fill:var(--fg);font-weight:600;font-size:12px">agora ' + hm(ag) + '</text>';
    s += '<line class="mira" x1="0" x2="0" y1="6" y2="' + (H - 4) + '" style="stroke:var(--mut);stroke-dasharray:2 3" opacity="0"/></svg><div class="dica" hidden></div>';
    box.classList.remove('sk'); box.innerHTML = s;
    const svg = box.querySelector('svg'), dica = box.querySelector('.dica'), mira = box.querySelector('.mira');
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * (W / r.width), alvo = e.target.closest('.hov');
      if (px > ml) { mira.setAttribute('x1', px); mira.setAttribute('x2', px); mira.setAttribute('opacity', '.7'); } else mira.setAttribute('opacity', '0');
      const m = ini + (px - ml) / (W - ml - mr) * (fim - ini);
      const t = alvo ? alvo.dataset.t : (px > ml ? hm(Math.floor(m)) : '');
      if (!t) { dica.hidden = true; return; }
      dica.hidden = false; dica.textContent = t;
      const bx = box.getBoundingClientRect();
      dica.style.left = Math.max(0, Math.min(e.clientX - bx.left + 12, box.clientWidth - dica.offsetWidth - 4)) + 'px';
      dica.style.top = (e.clientY - bx.top + 14) + 'px';
    });
    svg.addEventListener('pointerleave', () => { dica.hidden = true; mira.setAttribute('opacity', '0'); });
    const leg = $('#ag-leg');
    if (leg) leg.innerHTML = '<span><i style="background:var(--c1)"></i>senhas e atendimento em curso</span><span><i style="background:none;border-top:2px dashed var(--mut);height:0;border-radius:0"></i>dia típico</span>' +
      '<span><i style="background:var(--c1s)"></i>turno</span><span><i style="background:var(--mut);opacity:.55"></i>almoço</span><span><i style="background:var(--warn)"></i>atendimento passou de ' + lim + ' min</span>' +
      (picos.length ? '<span><i style="background:var(--c2);opacity:.35"></i>pico (' + esc(picos.join(', ')) + ')</span>' : '');
    if (ST.tabela) tabela(lista, hoje);
  }

  function tabela(lista, hoje) {
    const box = $('#ag-tab'); if (!box) return;
    box.replaceChildren(el('table', {}, el('thead', {}, el('tr', {}, ...['Atendente', 'Turno', 'Almoço', 'Agora'].map((t) => el('th', {}, t)))),
      el('tbody', {}, ...lista.map((p) => el('tr', {}, el('td', {}, p.nome), el('td', {class: 'num'}, hm(p.ini) + '–' + hm(p.fim)),
        el('td', {class: 'num'}, p.al == null ? '—' : hm(p.al) + '–' + hm(p.alFim)),
        el('td', {class: 'num'}, !hoje ? '' : p.vivo && p.vivo.m != null ? (p.vivo.senha || '') + ' · ' + fmt(p.vivo.m) + ' min' : ''))))));
  }

  $('#ag-vertab').addEventListener('click', (ev) => {
    ST.tabela = !ST.tabela; const b = ev.currentTarget;
    b.setAttribute('aria-expanded', String(ST.tabela)); b.textContent = ST.tabela ? 'Esconder tabela' : 'Ver como tabela';
    $('#ag-tab').hidden = !ST.tabela; desenhar();
  });
  let tw;
  window.addEventListener('resize', () => { clearTimeout(tw); tw = setTimeout(() => { if (E.view === 'hoje') desenhar(); }, 150); });

  window.Agora = {
    /** painel.js chama ao desenhar a tela: dia, faixas de hoje e o dia típico. */
    linha: (box, o) => { ST.box = box; ST.o = o; desenhar(); },
    /** aovivo.js chama a cada leitura (e a cada 20 s) com quem está atendendo. */
    vivo: (lista) => { ST.vivo = lista || []; ST.vivoEm = Date.now(); if (E.view === 'hoje') desenhar(); },
    pessoasDoDia: pessoasDoDia,
  };
})();
