/* Aba "Relatórios" (gestão): resumo diário, comparativo semanal, atendimentos longos, TMA por atendente e pesquisas.
 * Cada relatório vira {titulo, sub, kpis, tabelas}; a mesma estrutura desenha a tela, o CSV e o PDF (impressão). */
(function () {
  'use strict';
  const P = window.Painel, M = window.Motor, E = P.E, el = P.el, $ = P.$, f0 = P.f0, f1 = P.f1;
  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const TIPOS = [
    {k: 'diario', l: 'Resumo diário'}, {k: 'semanal', l: 'Comparativo semanal'}, {k: 'longos', l: 'Atendimentos longos'},
    {k: 'tma', l: 'TMA por atendente'}, {k: 'pesquisas', l: 'Pesquisas respondidas'},
  ];
  const R = {tipo: 'diario', dia: '', semana: '', de: '', ate: '', min: 30, cont: null, atual: null, seq: 0};

  const br = (d) => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
  const pct = (a, b) => (b ? 100 * a / b : NaN);
  const fmt1 = (v) => (isFinite(v) ? f1.format(v) : '—');
  const fmtP = (v) => (isFinite(v) ? f0.format(v) + '%' : '—');
  const okF = (f) => R.cont === 'incluir' || (R.cont === 'excluir' ? !f : !!f);
  const segunda = (d) => M.segunda(d);

  /* ---------- contas sobre os dados que o painel já tem ---------- */
  function soma(rows) {
    const o = {senhas: 0, tS: 0, tN: 0, eS: 0, eN: 0, e10: 0, av: 0, ot: 0};
    rows.forEach((r) => { o.senhas += r.Senhas; o.tS += r.TempoSoma; o.tN += r.TempoN; o.eS += r.EsperaSoma; o.eN += r.EsperaN; o.e10 += r.Espera10; o.av += r.Avaliadas || 0; o.ot += r.Otimo || 0; });
    o.tma = o.tN ? o.tS / o.tN : NaN; o.tme = o.eN ? o.eS / o.eN : NaN; o.p10 = pct(o.e10, o.eN); o.pa = pct(o.av, o.tN); o.po = pct(o.ot, o.av);
    return o;
  }
  const faixas = (de, ate) => E.faixa.filter((r) => r.Data >= de && r.Data <= ate && okF(r.Fict));
  const nomes = () => { const m = {}; E.equipe.forEach((p) => { if (p.gestor) m[M.norm(p.gestor)] = p.nome; }); return m; };
  function porAtendente(de, ate) {
    const nm = nomes(), g = {};
    E.agente.filter((r) => r.Data >= de && r.Data <= ate && !P.feriado(r.Data)).forEach((r) => {
      const k = r.Agente, o = g[k] || (g[k] = {nome: nm[M.norm(k)] || k, tot: 0, n: 0, tS: 0, av: 0, ot: 0, dias: new Set()});
      o.tot += r.Atendimentos; o.dias.add(r.Data);
      if (okF(r.Fict)) { o.n += r.Atendimentos; o.tS += r.TempoSoma; o.av += r.Avaliadas || 0; o.ot += r.Otimo || 0; }
    });
    return Object.values(g).map((o) => Object.assign(o, {tma: o.n ? o.tS / o.n : NaN, pa: pct(o.av, o.n), po: pct(o.ot, o.av), nd: o.dias.size}))
      .filter((o) => o.n).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }
  const kpisDe = (m) => [
    {l: 'Senhas', v: f0.format(m.senhas)}, {l: 'TMA (min)', v: fmt1(m.tma), ruim: m.tma > E.cfg.metaTMA},
    {l: 'TME (min)', v: fmt1(m.tme), ruim: m.tme > E.cfg.metaTME}, {l: 'Esperaram mais de 10 min', v: fmtP(m.p10)},
    {l: 'Pesquisas avaliadas', v: fmtP(m.pa)}, {l: 'Avaliadas como Ótimo', v: fmtP(m.po)},
  ];

  /* ---------- os relatórios ---------- */
  function diario() {
    const d = R.dia, rows = faixas(d, d);
    if (!rows.length) return {titulo: 'Resumo diário', sub: br(d), vazio: 'Sem atendimentos neste dia.'};
    const m = soma(rows), g = d3.group(rows, (r) => r.Faixa);
    const fx = Array.from(g, ([f, rs]) => { const s = soma(rs); return [f, s.senhas, fmt1(s.tme), fmtP(s.p10), fmt1(s.tma)]; }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const pico = fx.reduce((a, b) => (b[1] > a[1] ? b : a), fx[0]);
    const at = porAtendente(d, d).map((o) => [o.nome, o.tot, fmt1(o.tma), fmtP(o.pa)]);
    return {titulo: 'Resumo diário', sub: DIAS[P.diaSem(d)] + ', ' + br(d) + (d === P.hojeBA() ? ' · parcial até agora' : ''),
      kpis: kpisDe(m), nota: 'Maior movimento: ' + pico[0] + ' (' + pico[1] + ' senhas).',
      tabelas: [
        {titulo: 'Por meia hora', cab: ['Faixa', 'Senhas', 'Espera média (min)', '> 10 min', 'TMA (min)'], linhas: fx},
        {titulo: 'Por atendente', cab: ['Atendente', 'Atendimentos', 'TMA (min)', 'Pesquisas avaliadas'], linhas: at},
      ]};
  }

  function semanal() {
    const s = R.semana, sAnt = P.somaDias(s, -7), fim = P.somaDias(s, 5), fimAnt = P.somaDias(sAnt, 5);
    const a = soma(faixas(s, fim)), b = soma(faixas(sAnt, fimAnt));
    if (!a.senhas && !b.senhas) return {titulo: 'Comparativo semanal', sub: 'Semana de ' + br(s), vazio: 'Sem atendimentos nessas semanas.'};
    const varia = (x, y, melhorMaior) => {
      if (!isFinite(x) || !isFinite(y) || !y) return '—';
      const d = 100 * (x - y) / y, sinal = d > 0 ? '+' : d < 0 ? '−' : '';
      return sinal + f0.format(Math.abs(d)) + '%' + (Math.abs(d) < 1 ? '' : (d > 0) === melhorMaior ? ' ▲ melhor' : ' ▼ pior');
    };
    const linhaM = (l, x, y, f, mm) => [l, f(x), f(y), varia(x, y, mm)];
    const met = [
      linhaM('Senhas', a.senhas, b.senhas, (v) => f0.format(v), true), linhaM('TMA (min)', a.tma, b.tma, fmt1, false),
      linhaM('TME (min)', a.tme, b.tme, fmt1, false), linhaM('Esperaram > 10 min', a.p10, b.p10, fmtP, false),
      linhaM('Pesquisas avaliadas', a.pa, b.pa, fmtP, true), linhaM('Avaliadas como Ótimo', a.po, b.po, fmtP, true),
    ];
    const dias = [0, 1, 2, 3, 4, 5].map((i) => {
      const d1 = P.somaDias(s, i), d0 = P.somaDias(sAnt, i), x = soma(faixas(d1, d1)), y = soma(faixas(d0, d0));
      return [DIAS[i + 1], x.senhas || '—', y.senhas || '—', fmt1(x.tma), fmt1(y.tma), fmt1(x.tme), fmt1(y.tme)];
    });
    const at = porAtendente(s, fim), ant = {}; porAtendente(sAnt, fimAnt).forEach((o) => { ant[o.nome] = o; });
    const atL = at.map((o) => { const y = ant[o.nome] || {}; return [o.nome, o.tot, y.tot || '—', fmt1(o.tma), fmt1(y.tma), varia(o.tma, y.tma, false)]; });
    return {titulo: 'Comparativo semanal', sub: br(s) + ' a ' + br(fim) + ' contra ' + br(sAnt) + ' a ' + br(fimAnt),
      kpis: kpisDe(a),
      tabelas: [
        {titulo: 'Semana contra a anterior', cab: ['Indicador', 'Esta semana', 'Anterior', 'Variação'], linhas: met},
        {titulo: 'Dia a dia', cab: ['Dia', 'Senhas', 'Senhas ant.', 'TMA', 'TMA ant.', 'TME', 'TME ant.'], linhas: dias},
        {titulo: 'Por atendente', cab: ['Atendente', 'Atend.', 'Atend. ant.', 'TMA', 'TMA ant.', 'Variação TMA'], linhas: atL},
      ]};
  }

  async function longos(seq) {
    const r = await P.api('longos', {de: R.de, ate: R.ate, min: R.min});
    if (seq !== R.seq) return null;
    const nm = nomes(), lin = r.linhas.filter((x) => okF(x.f));
    let n = 0, s = 0; r.totais.filter((t) => okF(t.f)).forEach((t) => { n += t.n; s += t.s || 0; });
    const tmaGeral = n ? s / n : NaN, sL = lin.reduce((a, x) => a + x.t, 0), tmaSem = n - lin.length ? (s - sL) / (n - lin.length) : NaN;
    const g = {}; lin.forEach((x) => { const k = nm[M.norm(x.a || '')] || x.a || '—'; const o = g[k] || (g[k] = {n: 0, s: 0, max: 0}); o.n++; o.s += x.t; o.max = Math.max(o.max, x.t); });
    const porAt = Object.keys(g).map((k) => [k, g[k].n, fmt1(g[k].s / g[k].n), fmt1(g[k].max)]).sort((a, b) => b[1] - a[1]);
    const hm = (h) => String(h || '').slice(0, 5);
    return {titulo: 'Atendimentos longos', sub: 'Acima de ' + r.min + ' min · ' + br(R.de) + ' a ' + br(R.ate) + (r.linhas.length >= 3000 ? ' · mostrando os 3.000 mais longos' : ''),
      kpis: [
        {l: 'Atendimentos longos', v: f0.format(lin.length)}, {l: 'do total de atendimentos', v: fmtP(pct(lin.length, n))},
        {l: 'TMA geral (min)', v: fmt1(tmaGeral)}, {l: 'TMA sem os longos (min)', v: fmt1(tmaSem)},
        {l: 'Peso dos longos no TMA', v: isFinite(tmaGeral - tmaSem) ? '+' + fmt1(tmaGeral - tmaSem) + ' min' : '—'},
      ],
      vazio: lin.length ? '' : 'Nenhum atendimento acima de ' + r.min + ' min neste período.',
      tabelas: [
        {titulo: 'Por atendente', cab: ['Atendente', 'Longos', 'Média (min)', 'Maior (min)'], linhas: porAt},
        {titulo: 'Lista', cab: ['Data', 'Hora', 'Senha', 'Serviço', 'Atendente', 'Guichê', 'Tempo (min)', 'Espera (min)', 'CPF', 'Observação'],
          linhas: lin.map((x) => [br(x.dia), hm(x.hora), x.senha || '', x.serv || '', nm[M.norm(x.a || '')] || x.a || '', x.g || '', fmt1(x.t), fmt1(x.e), x.doc || '', x.obs || ''])},
      ]};
  }

  function tma() {
    const lst = porAtendente(R.de, R.ate), loja = soma(faixas(R.de, R.ate)), meta = E.cfg.metaTMA;
    if (!lst.length) return {titulo: 'TMA por atendente', sub: br(R.de) + ' a ' + br(R.ate), vazio: 'Sem atendimentos neste período.'};
    const cmp = (t) => { if (!isFinite(t) || !loja.tma) return '—'; const d = 100 * (t / loja.tma - 1); return Math.abs(d) < 5 ? 'na média' : f0.format(Math.abs(d)) + '% ' + (d > 0 ? 'mais lento' : 'mais rápido'); };
    const lin = lst.slice().sort((a, b) => a.tma - b.tma).map((o) => [o.nome, o.n, o.nd, f1.format(o.n / o.nd), fmt1(o.tma), cmp(o.tma), o.tma <= meta ? 'dentro' : 'acima']);
    return {titulo: 'TMA por atendente', sub: br(R.de) + ' a ' + br(R.ate) + ' · meta ' + f1.format(meta) + ' min',
      kpis: [{l: 'TMA da loja (min)', v: fmt1(loja.tma), ruim: loja.tma > meta}, {l: 'Atendentes', v: f0.format(lst.length)},
        {l: 'Dentro da meta', v: f0.format(lst.filter((o) => o.tma <= meta).length)}, {l: 'Acima da meta', v: f0.format(lst.filter((o) => o.tma > meta).length)}],
      nota: 'Velocidade não é qualidade: use para organizar a escala e orientar, não para expor no grupo.',
      tabelas: [{titulo: 'Do mais rápido ao mais lento', cab: ['Atendente', 'Atendimentos', 'Dias', 'Por dia', 'TMA (min)', 'Comparado à loja', 'Meta'], linhas: lin}]};
  }

  function pesquisas() {
    const rows = faixas(R.de, R.ate), loja = soma(rows);
    if (!rows.length) return {titulo: 'Pesquisas respondidas', sub: br(R.de) + ' a ' + br(R.ate), vazio: 'Sem atendimentos neste período.'};
    const g = d3.group(rows, (r) => r.Data);
    const dias = Array.from(g, ([d, rs]) => { const s = soma(rs); return [br(d), s.tN, s.av, fmtP(s.pa), fmtP(s.po)]; }).sort((a, b) => (a[0].split('/').reverse().join() < b[0].split('/').reverse().join() ? -1 : 1));
    const at = porAtendente(R.de, R.ate).sort((a, b) => (b.pa || 0) - (a.pa || 0)).map((o) => [o.nome, o.n, o.av, fmtP(o.pa), fmtP(o.po)]);
    return {titulo: 'Pesquisas respondidas', sub: br(R.de) + ' a ' + br(R.ate) + ' · só as avaliadas no mesmo dia do atendimento',
      kpis: [{l: 'Atendimentos', v: f0.format(loja.tN)}, {l: 'Pesquisas avaliadas', v: f0.format(loja.av)},
        {l: 'Taxa de resposta', v: fmtP(loja.pa)}, {l: 'Avaliadas como Ótimo', v: fmtP(loja.po)}],
      tabelas: [
        {titulo: 'Por atendente', cab: ['Atendente', 'Atendimentos', 'Avaliadas', 'Taxa', 'Ótimo'], linhas: at},
        {titulo: 'Por dia', cab: ['Dia', 'Atendimentos', 'Avaliadas', 'Taxa', 'Ótimo'], linhas: dias},
      ]};
  }

  /* ---------- tela ---------- */
  const campo = (rot, inp) => el('label', {class: 'fld'}, rot, inp);
  const data = (v, on) => { const i = el('input', {class: 'in num', type: 'date', value: v}); i.onchange = () => { if (i.value) on(i.value); }; return i; };

  function controles() {
    const ult = P.ultimoDia() || P.hojeBA();
    if (!R.dia) R.dia = ult;
    if (!R.semana) R.semana = segunda(ult);
    if (!R.ate) { R.ate = ult; R.de = P.somaDias(ult, -29); }
    if (R.cont == null) R.cont = E.fict;
    const tipo = el('div', {class: 'seg rel-tipos', role: 'group', 'aria-label': 'Relatório'},
      ...TIPOS.map((t) => el('button', {type: 'button', 'aria-pressed': String(R.tipo === t.k), onclick: () => { R.tipo = t.k; desenhar(); }}, t.l)));
    const per = el('div', {class: 'rel-per'});
    if (R.tipo === 'diario') per.append(campo('Dia', data(R.dia, (v) => { R.dia = v; gerar(); })));
    else if (R.tipo === 'semanal') per.append(campo('Semana de', data(R.semana, (v) => { R.semana = segunda(v); gerar(); })));
    else {
      per.append(campo('De', data(R.de, (v) => { R.de = v; gerar(); })), campo('Até', data(R.ate, (v) => { R.ate = v; gerar(); })));
      if (R.tipo === 'longos') {
        const mi = el('input', {class: 'in num', type: 'number', min: 5, max: 240, step: 5, value: R.min, style: 'width:90px'});
        mi.onchange = () => { R.min = Number(mi.value) || 30; gerar(); };
        per.append(campo('Acima de (min)', mi));
      }
    }
    const cont = el('select', {class: 'in', 'aria-label': 'Contagem'}, el('option', {value: 'incluir'}, 'Total'), el('option', {value: 'excluir'}, 'Base'), el('option', {value: 'so'}, 'Extra'));
    cont.value = R.cont; cont.onchange = () => { R.cont = cont.value; gerar(); };
    per.append(campo('Contagem', cont));
    const csv = el('button', {class: 'btn', id: 'rel-csv', onclick: baixarCSV}, 'Baixar CSV');
    const pdf = el('button', {class: 'btn pri', id: 'rel-pdf', onclick: () => { document.body.classList.add('imp-rel'); window.print(); }}, 'Salvar PDF');
    return el('div', {class: 'card rel-ctl no-print'}, tipo, el('div', {class: 'rel-linha'}, per, el('div', {class: 'acts'}, csv, pdf)));
  }

  function desenharRel(rel) {
    const box = $('#rel-saida');
    if (!rel) return;
    R.atual = rel;
    const partes = [el('div', {class: 'rel-cab'}, el('h2', {}, rel.titulo), el('div', {class: 'mut'}, rel.sub),
      el('div', {class: 'mut sm rel-so-imp'}, 'Contagem: ' + ({incluir: 'Total', excluir: 'Base', so: 'Extra'})[R.cont] + ' · gerado em ' + new Date().toLocaleString('pt-BR', {timeZone: 'America/Bahia'})))];
    if (rel.kpis) partes.push(el('div', {class: 'rel-kpis'}, ...rel.kpis.map((k) => el('div', {class: 'rel-k' + (k.ruim ? ' ruim' : '')}, el('div', {class: 'v num'}, k.v), el('div', {class: 'l'}, k.l)))));
    if (rel.nota) partes.push(el('p', {class: 'mut sm'}, rel.nota));
    if (rel.vazio) partes.push(el('div', {class: 'vazio'}, rel.vazio));
    (rel.tabelas || []).filter((t) => t.linhas.length).forEach((t) => {
      partes.push(el('h3', {class: 'rel-t'}, t.titulo), el('div', {class: 'twrap'}, el('table', {class: 'rel-tab'},
        el('thead', {}, el('tr', {}, ...t.cab.map((c, i) => el('th', {class: i ? 'n' : ''}, c)))),
        el('tbody', {}, ...t.linhas.map((l) => el('tr', {}, ...l.map((v, i) => el('td', {class: i ? 'n num' : ''}, String(v)))))))));
    });
    box.replaceChildren(el('div', {class: 'card rel-doc'}, ...partes));
    if (window.Movimento) window.Movimento.entrada(box);
  }

  async function gerar() {
    const seq = ++R.seq, box = $('#rel-saida');
    if (!box) return;
    if (R.de > R.ate) { const t = R.de; R.de = R.ate; R.ate = t; }
    try {
      if (R.tipo === 'longos') { box.replaceChildren(el('div', {class: 'card vazio'}, 'Buscando atendimentos longos…')); desenharRel(await longos(seq)); }
      else desenharRel({diario: diario, semanal: semanal, tma: tma, pesquisas: pesquisas}[R.tipo]());
    } catch (e) { if (seq === R.seq) box.replaceChildren(el('div', {class: 'card vazio'}, e.message)); }
  }

  function baixarCSV() {
    const rel = R.atual; if (!rel) return;
    const q = (v) => { const t = String(v == null ? '' : v); return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const L = [[rel.titulo], [rel.sub], []];
    if (rel.kpis) { rel.kpis.forEach((k) => L.push([k.l, k.v])); L.push([]); }
    (rel.tabelas || []).forEach((t) => { L.push([t.titulo], t.cab); t.linhas.forEach((l) => L.push(l)); L.push([]); });
    const csv = '﻿' + L.map((l) => l.map(q).join(';')).join('\r\n');
    const nome = 'relatorio_' + R.tipo + '_' + (R.tipo === 'diario' ? R.dia : R.tipo === 'semanal' ? R.semana : R.de + '_a_' + R.ate) + '.csv';
    const a = el('a', {href: URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'})), download: nome});
    document.body.append(a); a.click(); a.remove();
  }
  window.addEventListener('afterprint', () => document.body.classList.remove('imp-rel'));

  function desenhar() {
    if (E.view !== 'relatorios') return;
    $('#rel-corpo').replaceChildren(controles(), el('div', {id: 'rel-saida'}));
    gerar();
  }
  let ultimaEntrada = 0, assin = '';
  P.VIEWS.relatorios = (animar, entrou) => {
    const a = E.faixa.length + ':' + E.agente.length + ':' + E.geradoEm;
    if (entrou !== ultimaEntrada || !$('#rel-corpo').firstChild) { ultimaEntrada = entrou; assin = a; desenhar(); return; }
    if (a !== assin && R.tipo !== 'longos') { assin = a; gerar(); } // dados novos chegaram: refaz sem mexer nos controles
  };
  window.Relatorios = {R: R, gerar: gerar};
})();
