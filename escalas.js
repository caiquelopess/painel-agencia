/* Aba "Escalas": escala de trabalho, almoço, cobertura da mesa e trocas. Lógica das regras em motor.js. */
(function () {
  'use strict';
  const P = window.Painel, M = window.Motor, E = P.E, el = P.el, $ = P.$;
  const DIAS_TXT = {u: 'Segunda a sexta', s: 'Sábado'};
  const FUNC = {mesa: 'Mesa', triagem: 'Triagem', estagio: 'Estágio'};
  const S = {semana: null, dia: 'u', esc: null, salvando: false, fila: null, timer: 0, estado: ''};

  const gestao = () => E.user && E.user.papel !== 'visualizador';
  const semanaAtual = () => M.segunda(P.hojeBA());
  const doServidor = (sem) => E.escalas.find((e) => e.semana === sem) || null;
  const nomeDe = (id) => { const p = E.equipe.find((x) => x.id === id); return p ? p.nome : id; };
  const dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const rotulo = (sem) => dm(sem) + ' a ' + dm(M.somaDias(sem, 5));

  function escolherSemana() {
    if (S.semana) return;
    const hoje = semanaAtual(), lista = E.escalas.map((e) => e.semana).sort();
    S.semana = lista.indexOf(hoje) >= 0 ? hoje : (lista.find((s) => s > hoje) || lista[lista.length - 1] || hoje);
  }
  function carregarEsc() {
    const srv = doServidor(S.semana);
    if (!S.esc || S.esc.semana !== S.semana || (srv && srv.rev > (S.esc.rev || 0) && !S.fila)) S.esc = srv ? JSON.parse(JSON.stringify(srv)) : null;
  }

  /* demanda média de senhas por meia hora (seg a sex ou sábado, últimos 60 dias, sem feriados nem senhas extras) */
  function demanda(tipo) {
    const fim = P.ultimoDia(); if (!fim) return null;
    const ini = P.somaDias(fim, -59), soma = {}, dias = new Set();
    E.faixa.forEach((r) => {
      if (r.Data < ini || r.Data > fim || P.feriado(r.Data) || r.Fict) return;
      const sab = P.diaSem(r.Data) === 6; if (P.diaSem(r.Data) === 0 || (tipo === 's') !== sab) return;
      dias.add(r.Data); soma[r.Faixa] = (soma[r.Faixa] || 0) + r.Senhas;
    });
    if (!dias.size) return null;
    const o = {}; Object.keys(soma).forEach((k) => { o[k] = soma[k] / dias.size; }); return o;
  }
  const rank = () => (gestao() ? P.rankAtual() : {porId: {}});

  /* ---------- salvar (automático, em fila) ---------- */
  function mudou(msg) {
    S.fila = JSON.parse(JSON.stringify(S.esc));
    estado('Salvando…');
    clearTimeout(S.timer); S.timer = setTimeout(enviar, 700);
    desenhar(false);
    if (msg) P.toast(msg);
  }
  async function enviar() {
    if (S.salvando || !S.fila) return;
    S.salvando = true;
    const e = S.fila; S.fila = null;
    try {
      const r = await P.api('escala_salvar', {escala: e, rev: (doServidor(e.semana) || {rev: 0}).rev || 0});
      const i = E.escalas.findIndex((x) => x.semana === r.escala.semana);
      if (i >= 0) E.escalas[i] = r.escala; else E.escalas.push(r.escala);
      if (S.esc && S.esc.semana === r.escala.semana) S.esc.rev = r.escala.rev;
      estado('Salvo às ' + P.hora(new Date()));
    } catch (err) {
      estado('Não salvou', true);
      if (err.codigo === 'conflito') {
        P.toast(err.message, true); S.esc = null; await P.carregar(false); desenhar(true);
      } else if (err.codigo !== 'sessao') { P.toast('Não consegui salvar: ' + err.message, true); S.fila = S.fila || e; }
    } finally {
      S.salvando = false;
      if (S.fila) enviar();
    }
  }
  function estado(t, ruim) {
    S.estado = t; const n = $('#es-estado'); if (!n) return;
    n.textContent = t; n.classList.toggle('ruim', !!ruim);
    if (/^Salvo/.test(t) && window.Movimento) window.Movimento.confirmado(n); else n.classList.remove('ok-pop');
  }
  window.addEventListener('beforeunload', (ev) => { if (S.fila || S.salvando) { ev.preventDefault(); ev.returnValue = ''; } });

  /* ---------- ações ---------- */
  function rotuloSab(sem) { const d = M.somaDias(sem, 5); return d.slice(8, 10) + '/' + d.slice(5, 7); }
  function anteriorA(sem) { return E.escalas.filter((e) => e.semana < sem).sort((a, b) => (a.semana < b.semana ? 1 : -1))[0] || null; }

  async function criar(modo) {
    const ant = anteriorA(S.semana);
    if (modo === 'rodizio' && !ant) { P.toast('Não há semana anterior para fazer o rodízio.', true); return; }
    const turnos = modo === 'rodizio' ? M.gerarTrabalho(S.semana, ant, E.escalas, E.equipe, rank(), E.cfg) : {};
    if (modo === 'branco') M.ativos(E.equipe, S.semana).forEach((p) => { turnos[p.id] = {u: '', s: ''}; });
    S.esc = {semana: S.semana, status: 'rascunho', rev: 0, turnos: turnos, almoco: {}, fixos: {}, trocas: [], obs: ''};
    if (modo === 'rodizio') S.esc.almoco = M.gerarAlmoco(S.esc, E.equipe, rank(), demanda('u'), E.cfg).almoco;
    mudou(modo === 'rodizio' ? 'Semana criada pelo rodízio da semana de ' + rotulo(ant.semana) + ', com almoço.' : 'Semana criada em branco.');
  }

  async function regerarTurnos() {
    const ant = anteriorA(S.semana);
    if (!ant) { P.toast('Não há semana anterior para o rodízio.', true); return; }
    const nf = Object.keys(S.esc.fixos || {}).filter((k) => S.esc.fixos[k]).length;
    if (!await P.confirmar('Gerar os turnos de novo?', el('p', {}, 'Os turnos de ' + DIAS_TXT.u.toLowerCase() + ' e sábado serão sorteados de novo pelo rodízio da semana de ' + rotulo(ant.semana) +
      ', equilibrando sábados e saídas tarde das últimas 4 semanas e espalhando os mais rápidos. ' + (nf ? nf + ' pessoa(s) com 📌 ficam como estão. ' : 'Use 📌 para manter o turno de alguém. ') +
      'O almoço é refeito em seguida.'), 'Gerar turnos')) return;
    S.esc.turnos = M.gerarTrabalho(S.semana, ant, E.escalas, E.equipe, rank(), E.cfg, {fixos: S.esc.fixos, atual: S.esc.turnos});
    S.esc.almoco = M.gerarAlmoco(S.esc, E.equipe, rank(), demanda('u'), E.cfg, {fixos: S.esc.fixos}).almoco;
    mudou('Turnos e almoço gerados.');
  }
  function regerarAlmoco() {
    S.esc.almoco = M.gerarAlmoco(S.esc, E.equipe, rank(), demanda('u'), E.cfg, {fixos: S.esc.fixos}).almoco;
    mudou('Almoço gerado' + (Object.keys(S.esc.fixos || {}).some((k) => S.esc.fixos[k]) ? ' (os 📌 ficaram como estavam).' : '.'));
  }

  async function publicar() {
    const pub = S.esc.status === 'publicada';
    const erros = M.validar(S.esc, E.equipe, rank(), E.cfg, E.escalas).filter((v) => v.tipo === 'erro');
    if (!pub && erros.length && !await P.confirmar('Publicar com ' + erros.length + ' problema(s)?', el('ul', {}, ...erros.map((v) => el('li', {}, v.txt))), 'Publicar mesmo assim')) return;
    if (pub && !await P.confirmar('Voltar para rascunho?', el('p', {}, 'Quem tem acesso de visualizador deixa de ver esta semana até você publicar de novo.'), 'Voltar para rascunho')) return;
    S.esc.status = pub ? 'rascunho' : 'publicada';
    mudou(pub ? 'A escala voltou para rascunho.' : 'Escala publicada: quem tem acesso já vê.');
    if (!pub && window.Movimento) window.Movimento.comemorar($('#es-corpo .card'));
  }

  async function excluir() {
    if (!await P.confirmar('Excluir o rascunho de ' + rotulo(S.semana) + '?', el('p', {}, 'Turnos, almoço e trocas desta semana serão apagados.'), 'Excluir')) return;
    try { await P.api('escala_excluir', {semana: S.semana}); E.escalas = E.escalas.filter((e) => e.semana !== S.semana); S.esc = null; S.fila = null; P.toast('Rascunho excluído.'); desenhar(true); }
    catch (e) { if (e.codigo !== 'sessao') P.toast(e.message, true); }
  }

  async function compartilhar() {
    const txt = M.textoGrupo(S.esc, E.equipe);
    try {
      if (navigator.share && matchMedia('(pointer:coarse)').matches) { await navigator.share({text: txt}); return; }
      await navigator.clipboard.writeText(txt); P.toast('Texto copiado. É só colar no grupo.');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      const ta = el('textarea', {class: 'in', rows: 12, readonly: 'readonly'}); ta.value = txt;
      P.confirmar('Copie o texto', ta, 'Fechar'); setTimeout(() => ta.select(), 50);
    }
  }

  async function novaTroca(pre) {
    const pessoas = M.ativos(E.equipe, S.semana).filter((p) => S.esc.turnos[p.id] && (M.turno(S.esc.turnos[p.id].u) || M.turno(S.esc.turnos[p.id].s)) && p.funcao !== 'estagio');
    const opt = (p) => el('option', {value: p.id}, p.nome + ' · ' + FUNC[p.funcao || 'mesa'] + ' · ' + (M.curto(S.esc.turnos[p.id].u) || 'folga') + (S.esc.turnos[p.id].s ? ' · sáb ' + M.curto(S.esc.turnos[p.id].s) : ''));
    const sa = el('select', {class: 'in'}, ...pessoas.map(opt)), sb = el('select', {class: 'in'});
    if (pre) sa.value = pre;
    const parte = el('select', {class: 'in'}, el('option', {value: 'semana'}, 'Segunda a sexta (com o almoço)'), el('option', {value: 'sabado'}, 'Só o sábado'), el('option', {value: 'ambos'}, 'Semana inteira'));
    const motivo = el('input', {class: 'in', maxlength: 120, placeholder: 'Ex.: curso na quarta à noite'});
    const prev = el('div', {class: 'prev sm'});
    const atualiza = () => {
      const a = E.equipe.find((p) => p.id === sa.value);
      const pode = pessoas.filter((p) => p.id !== sa.value && (p.funcao || 'mesa') === (a.funcao || 'mesa'));
      const v = sb.value; sb.replaceChildren(...pode.map(opt)); if (pode.some((p) => p.id === v)) sb.value = v;
      if (!sb.value) { prev.textContent = 'Ninguém da mesma função para trocar.'; return; }
      const nv = M.trocar(S.esc, sa.value, sb.value, parte.value), t = (id, k) => M.curto(nv.turnos[id][k]) || 'folga';
      prev.replaceChildren(el('b', {}, 'Como fica'), el('div', {}, nomeDe(sa.value) + ': ' + t(sa.value, 'u') + (nv.almoco[sa.value] ? ', almoço ' + nv.almoco[sa.value] : '') + ' · sáb ' + t(sa.value, 's')),
        el('div', {}, nomeDe(sb.value) + ': ' + t(sb.value, 'u') + (nv.almoco[sb.value] ? ', almoço ' + nv.almoco[sb.value] : '') + ' · sáb ' + t(sb.value, 's')));
    };
    sa.onchange = atualiza; sb.onchange = atualiza; parte.onchange = atualiza; atualiza();
    const corpo = el('div', {class: 'frm'}, el('p', {class: 'mut', style: 'margin:0'}, 'Troca entre pessoas da mesma função (mesa com mesa). O almoço acompanha o turno de segunda a sexta.'),
      el('label', {class: 'fld'}, 'Quem pediu', sa), el('label', {class: 'fld'}, 'Troca com', sb), el('label', {class: 'fld'}, 'O que trocar', parte), el('label', {class: 'fld'}, 'Motivo (só a gestão vê)', motivo), prev);
    if (!await P.confirmar('Nova troca · semana ' + rotulo(S.semana), corpo, 'Fazer a troca')) return;
    const erro = M.podeTrocar(S.esc, E.equipe, sa.value, sb.value); if (erro) { P.toast(erro, true); return; }
    const antes = M.validar(S.esc, E.equipe, rank(), E.cfg, E.escalas).filter((v) => v.tipo !== 'info').length;
    const nv = M.trocar(S.esc, sa.value, sb.value, parte.value);
    nv.trocas = (S.esc.trocas || []).concat([{id: Date.now().toString(36), em: new Date().toISOString(), por: E.user.usuario, a: sa.value, b: sb.value, parte: parte.value, motivo: motivo.value.trim()}]);
    S.esc = nv;
    const depois = M.validar(S.esc, E.equipe, rank(), E.cfg, E.escalas).filter((v) => v.tipo !== 'info').length;
    mudou('Troca feita: ' + nomeDe(sa.value) + ' ⇄ ' + nomeDe(sb.value) + '.' + (depois > antes ? ' Atenção: surgiram avisos no almoço; veja abaixo ou gere o almoço de novo.' : ''));
  }
  function desfazer(t) {
    const nv = M.trocar(S.esc, t.a, t.b, t.parte);
    nv.trocas = S.esc.trocas.map((x) => (x.id === t.id ? Object.assign({}, x, {desfeita: new Date().toISOString()}) : x));
    S.esc = nv; mudou('Troca desfeita.');
  }

  /* ---------- desenho ---------- */
  function desenhar(animar) {
    if (E.view !== 'escalas') return;
    escolherSemana(); carregarEsc();
    const box = $('#es-corpo'), g = gestao(), e = S.esc, rk = rank();
    if (animar && window.Movimento) window.Movimento.entrada(box);
    $('#es-sem').textContent = 'Semana de ' + rotulo(S.semana) + (S.semana === semanaAtual() ? ' · esta semana' : S.semana > semanaAtual() ? ' · próxima' + (S.semana > M.somaDias(semanaAtual(), 7) ? 's' : '') : '');
    const st = $('#es-status');
    st.hidden = !e; if (e) { st.textContent = e.status === 'publicada' ? 'Publicada' : 'Rascunho'; st.className = 'tag ' + (e.status === 'publicada' ? 'ok' : 'warn'); }
    P.$$('#es-acoes [data-a]').forEach((b) => { b.hidden = !g || !e; });
    $('#es-pub').textContent = e && e.status === 'publicada' ? 'Voltar para rascunho' : 'Publicar';
    $('#es-excluir').hidden = !g || !e || e.status === 'publicada';
    $('#es-zap').hidden = !e;
    $('#es-imp').hidden = !e;
    estado(S.estado);
    if (!e) {
      $('#es-lead').textContent = '';
      const ant = anteriorA(S.semana);
      box.replaceChildren(el('div', {class: 'card vazio-es'},
        el('h2', {}, g ? 'Ainda não há escala para esta semana' : 'A escala desta semana ainda não foi publicada'),
        g ? el('p', {class: 'mut'}, ant ? 'O rodízio parte da semana de ' + rotulo(ant.semana) + ': a mesa inverte abertura e fechamento, no sábado trabalha a equipe da vez e quem trabalha no sábado ganha uma folga na semana. Depois você ajusta tocando nos horários ou arrastando.' : 'Crie em branco e preencha os turnos.') : el('p', {class: 'mut'}, 'Volte mais tarde ou fale com a gestão.'),
        g ? el('div', {class: 'acts'}, ant ? el('button', {class: 'btn pri', onclick: gerarDeNovo}, 'Gerar pelo rodízio') : '', el('button', {class: 'btn', onclick: () => criar('branco')}, 'Criar em branco')) : ''));
      return;
    }
    let avisos = M.validar(e, E.equipe, rk, E.cfg, E.escalas);
    // escala antiga importada das imagens: não tinha almoço nem a equipe de hoje, então esses avisos não ajudam
    if (e.importada) avisos = [{tipo: 'info', ids: [], txt: 'Escala antiga, importada da imagem do grupo: sem horários de almoço. Serve de histórico para o rodízio.'}]
      .concat(avisos.filter((v) => !/sem almoço|sem turno nesta semana/.test(v.txt)));
    const nErro = avisos.filter((v) => v.tipo === 'erro').length, nAv = avisos.filter((v) => v.tipo === 'aviso').length;
    const almocos = Object.keys(e.almoco || {}).length;
    $('#es-lead').textContent = (e.status === 'publicada' ? 'Escala publicada' : 'Rascunho') + ' · ' + Object.keys(e.turnos || {}).filter((id) => M.turno(e.turnos[id].u) || M.turno(e.turnos[id].s)).length + ' pessoas na escala, ' +
      almocos + ' com almoço marcado. Sábado ' + rotuloSab(e.semana) + ': folga a equipe ' + M.equipeFolga(e.semana, E.cfg) + '. ' + (nErro + nAv ? (nErro ? nErro + ' problema(s) e ' : '') + nAv + ' aviso(s).' : 'Todas as regras atendidas.') + (e.por ? ' Última alteração: ' + e.por + '.' : '');

    const filhos = [cardGrade(e)];
    const avs = avisos.filter((v) => !/ajuste para trabalhar|equipe [A-F], que folga/.test(v.txt) || v.tipo === 'erro');
    if (avs.length) filhos.push(cardAvisos(avs));
    if (e.obs || g) filhos.push(cardObs(e));
    filhos.push(el('div', {class: 'card mais'}, el('button', {class: 'btn', 'aria-expanded': String(!!S.detalhes), onclick: () => { S.detalhes = !S.detalhes; desenhar(true); }},
      (S.detalhes ? '▾ Esconder' : '▸ Mais detalhes') + ': almoço, linha do dia, cobertura, trocas e ajustes')));
    if (S.detalhes) {
      filhos.push(cardDia(e, rk, animar));
      filhos.push(cardCobertura(e, rk, animar));
      filhos.push(cardAlmoco(e));
      filhos.push(cardTabela(e, rk));
      if ((e.trocas || []).length || g) filhos.push(cardTrocas(e));
      if (Object.keys(e.dias || {}).length || g) filhos.push(cardDias(e));
    }
    box.replaceChildren(...filhos);
    filhos.forEach((c) => c._depois && c._depois());
  }

  /* ---------- grade editável (pessoa x dia) ---------- */
  const G = window.Grade;
  const NOMES_D = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const curtoT = (t) => t.replace('-', '–').replace(/:00/g, 'h').replace(/^0/, '').replace(/–0/, '–');
  const hhmm = (m) => (m < 0 ? '−' : '') + Math.floor(Math.abs(m) / 60) + 'h' + (Math.abs(m) % 60 ? String(Math.abs(m) % 60).padStart(2, '0') : '');
  const fecharMenu = () => { const m = document.getElementById('gr-menu'); if (m) m.remove(); };

  function editar(fn, msg, depois) {
    const e = S.esc, g = G.grade(e, E.equipe, E.cfg);
    S.hist = S.hist || []; S.hist.push({semana: e.semana, esc: JSON.stringify(e)}); if (S.hist.length > 50) S.hist.shift();
    fn(g);
    G.compilar(e, g, E.equipe, E.cfg);
    if (depois) depois(e);
    mudou(msg);
  }
  function desfazerGrade() {
    const h = (S.hist || []).filter((x) => x.semana === S.semana).pop(); if (!h) return;
    S.hist.splice(S.hist.lastIndexOf(h), 1);
    const rev = S.esc.rev; S.esc = JSON.parse(h.esc); S.esc.rev = rev; mudou('Desfeito.');
  }
  function definir(id, j, v) {
    setTimeout(() => { if (window.Movimento) window.Movimento.pousar([document.querySelector('.gc[data-id="' + id + '"][data-j="' + j + '"]')]); }, 0);
    editar((g) => { g[id][j] = v; if (j === 5) g[id] = G.ajustarSabado(g[id]); },
      nomeDe(id) + ', ' + NOMES_D[j] + ': ' + (v ? curtoT(v) : 'folga') + '.');
  }
  function semanaToda(id, t) {
    editar((g) => { const comSab = G.trabalha(g[id][5]); g[id] = g[id].map((v, j) => (j < 5 && G.trabalha(v) ? G.padrao(t, comSab) : v)); },
      nomeDe(id) + ': ' + (t === 'ab' ? 'abertura' : 'fechamento') + ' de segunda a sexta.');
  }
  function trocarCelulas(a, b) {
    const pousa = () => { if (window.Movimento) window.Movimento.pousar([a, b].map((c) => document.querySelector('.gc[data-id="' + c.id + '"][data-j="' + c.j + '"]'))); };
    setTimeout(pousa, 0);
    editar((g) => {
      const va = g[a.id][a.j], vb = g[b.id][b.j]; g[a.id][a.j] = vb; g[b.id][b.j] = va;
      if (a.j === 5) g[a.id] = G.ajustarSabado(g[a.id]); if (b.j === 5 && b.id !== a.id) g[b.id] = G.ajustarSabado(g[b.id]);
      if (a.id === b.id && (a.j === 5 || b.j === 5)) g[a.id] = G.ajustarSabado(g[a.id]);
    }, a.id === b.id ? nomeDe(a.id) + ': ' + NOMES_D[a.j] + ' ⇄ ' + NOMES_D[b.j] + '.' : NOMES_D[a.j] + ': ' + nomeDe(a.id) + ' ⇄ ' + nomeDe(b.id) + '.');
  }

  function abrirMenu(cel, id, j) {
    fecharMenu();
    const g = G.grade(S.esc, E.equipe, E.cfg), lin = g[id], v = lin[j], p = E.equipe.find((x) => x.id === id), comSab = G.trabalha(lin[5]);
    const it = (txt, sub, fn, atual) => el('button', {class: 'gm-i' + (atual ? ' on' : ''), role: 'menuitem', onclick: () => { fecharMenu(); fn(); }}, el('span', {}, txt), sub ? el('small', {}, sub) : '');
    const itens = [];
    if (j === 5) {
      itens.push(it('Trabalha', '9h–18h · horário do sábado', () => definir(id, 5, G.PADRAO.sabado), v === G.PADRAO.sabado));
    } else if (p.funcao !== 'estagio') {
      itens.push(it('Abertura', curtoT(G.padrao('ab', comSab)), () => definir(id, j, G.padrao('ab', comSab)), G.tipo(v) === 'ab'));
      itens.push(it('Fechamento', curtoT(G.padrao('fc', comSab)), () => definir(id, j, G.padrao('fc', comSab)), G.tipo(v) === 'fc'));
    }
    itens.push(it('Folga', '', () => definir(id, j, ''), v === ''));
    itens.push(it('Outro horário…', '', async () => {
      const inp = el('input', {class: 'in num', value: G.trabalha(v) ? v : '', placeholder: '09:00-18:00', 'aria-label': 'Horário'});
      setTimeout(() => inp.focus(), 50);
      if (!await P.confirmar(nomeDe(id) + ' · ' + NOMES_D[j], el('label', {class: 'fld'}, 'Horário (ex.: 09:00-15:00 ou 9-15)', inp), 'Usar')) return;
      const t = M.textoTurno(inp.value.trim()); if (!t) { P.toast('Horário inválido. Use, por exemplo, 09:00-15:00.', true); return; }
      definir(id, j, t);
    }));
    if (j < 5 && p.funcao !== 'estagio') {
      itens.push(el('div', {class: 'gm-s'}, 'Semana toda (seg a sex)'));
      itens.push(it('Abertura', curtoT(G.padrao('ab', comSab)), () => semanaToda(id, 'ab')));
      itens.push(it('Fechamento', curtoT(G.padrao('fc', comSab)), () => semanaToda(id, 'fc')));
    }
    const m = el('div', {id: 'gr-menu', class: 'gm', role: 'menu'}, el('div', {class: 'gm-t'}, nomeDe(id) + ' · ' + NOMES_D[j] + ' ' + G.datas(S.esc.semana)[j].slice(8, 10)), ...itens);
    document.body.append(m);
    const r = cel.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = (r.bottom + 4 + m.offsetHeight > innerHeight ? Math.max(8, r.top - m.offsetHeight - 4) : r.bottom + 4) + 'px';
    const b = m.querySelector('.gm-i.on') || m.querySelector('.gm-i'); if (b) b.focus();
  }
  document.addEventListener('pointerdown', (ev) => { if (!ev.target.closest('#gr-menu') && !ev.target.closest('.gc')) fecharMenu(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') fecharMenu(); });
  window.addEventListener('scroll', fecharMenu, true);

  // arrastar uma célula sobre outra da mesma linha ou coluna = trocar
  let arr = null;
  function iniciarArraste(ev, cel) {
    if (ev.button > 0) return;
    arr = {cel: cel, x: ev.clientX, y: ev.clientY, on: false, id: cel.dataset.id, j: +cel.dataset.j};
  }
  document.addEventListener('pointermove', (ev) => {
    if (!arr) return;
    if (!arr.on) {
      if (Math.hypot(ev.clientX - arr.x, ev.clientY - arr.y) < 6) return;
      arr.on = true; S.arrastando = true; fecharMenu();
      arr.g = arr.cel.cloneNode(true); arr.g.classList.add('gfant'); document.body.append(arr.g); arr.cel.classList.add('gorig');
    }
    ev.preventDefault();
    arr.g.style.left = (ev.clientX - 40) + 'px'; arr.g.style.top = (ev.clientY - 16) + 'px';
    P.$$('.gc.galvo').forEach((n) => n.classList.remove('galvo'));
    const t = document.elementFromPoint(ev.clientX, ev.clientY), c = t && t.closest('.gc[data-id]');
    if (c && c !== arr.cel && (c.dataset.id === arr.id || +c.dataset.j === arr.j)) c.classList.add('galvo');
  }, {passive: false});
  function fimArraste(ev) {
    if (!arr) return;
    const a = arr; arr = null; S.arrastando = false;
    P.$$('.gc.galvo').forEach((n) => n.classList.remove('galvo'));
    if (!a.on) { abrirMenu(a.cel, a.id, a.j); return; }
    const t = ev && document.elementFromPoint(ev.clientX, ev.clientY), c = t && t.closest('.gc[data-id]');
    const b = c && c !== a.cel ? {id: c.dataset.id, j: +c.dataset.j} : null;
    const valido = b && (b.id === a.id || b.j === a.j);
    if (!valido) { // arco: volta para o lugar em vez de sumir
      const fim = () => { a.g.remove(); a.cel.classList.remove('gorig'); };
      if (window.Movimento) window.Movimento.voltar(a.g, a.cel, fim); else fim();
      if (b) P.toast('Solte na mesma linha (muda o dia) ou na mesma coluna (troca entre pessoas).', true);
      return;
    }
    a.g.remove(); a.cel.classList.remove('gorig');
    trocarCelulas({id: a.id, j: a.j}, b);
  }
  document.addEventListener('pointerup', fimArraste);
  document.addEventListener('pointercancel', () => { if (arr && arr.g) { arr.g.remove(); arr.cel.classList.remove('gorig'); } arr = null; S.arrastando = false; });

  function cardGrade(e) {
    const g = G.grade(e, E.equipe, E.cfg), ds = G.datas(e.semana), edita = gestao(), P2 = M.porId(E.equipe);
    const c = G.contagem(g, E.equipe);
    const grupos = [['mesa', 'Mesa'], ['triagem', 'Triagem'], ['estagio', 'Estágio']];
    const cls = (p, v) => (v === G.FERIADO ? 'qx' : v === G.FERIAS ? 'qv' : v === '' ? 'qo' : p.funcao === 'estagio' ? 'qt' : G.tipo(v) === 'ab' ? 'qa' : G.tipo(v) === 'fc' ? 'qf' : 'qm');
    const txt = (v) => (v === G.FERIADO ? 'Feriado' : v === G.FERIAS ? 'Férias' : v === '' ? 'Folga' : curtoT(v));
    const lin = [];
    grupos.forEach(([f, rot]) => {
      const ids = Object.keys(g).filter((id) => (P2[id].funcao || 'mesa') === f);
      if (!ids.length) return;
      lin.push(el('tr', {class: 'qg'}, el('td', {colspan: String(ds.length + 2)}, rot)));
      ids.forEach((id) => {
        const p = P2[id], h = G.horas(g[id], p);
        lin.push(el('tr', {'data-p': id}, el('th', {}, p.nome, p.equipeSab ? el('small', {}, ' equipe ' + p.equipeSab) : ''),
          ...g[id].map((v, j) => {
            const fixo = v === G.FERIADO || v === G.FERIAS;
            const cel = el(edita && !fixo ? 'button' : 'span', {class: 'qc gc ' + cls(p, v), 'data-id': id, 'data-j': String(j), 'aria-label': p.nome + ', ' + NOMES_D[j] + ': ' + txt(v) + (edita && !fixo ? '. Enter abre as opções; arraste para trocar.' : '')}, txt(v));
            if (edita && !fixo) {
              cel.addEventListener('pointerdown', (ev) => iniciarArraste(ev, cel));
              cel.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrirMenu(cel, id, j); } });
              cel.addEventListener('click', (ev) => { if (ev.detail === 0) abrirMenu(cel, id, j); });
            }
            return el('td', {}, cel);
          }),
          el('td', {class: 'gh' + (h.dif ? ' ruim' : ''), title: 'Trabalhadas ' + hhmm(h.min) + (h.cred ? ' + ' + hhmm(Math.min(h.cred, h.meta)) + ' de feriado/férias' : '') + '. Meta ' + hhmm(h.meta) + '.'},
            h.dif ? hhmm(h.total) + ' (' + (h.dif > 0 ? '+' : '') + hhmm(h.dif) + ')' : hhmm(h.total) + ' ✓')));
      });
    });
    const feri = ds.map((d) => P.feriado(d));
    const linhaC = (rot, arr2, alerta) => el('tr', {}, el('th', {}, rot), ...arr2.map((n, j) => el('td', {class: alerta && alerta(n, j) ? 'ruim' : ''}, feri[j] ? '—' : String(n))), el('td', {}));
    const tot = c.mesa.map((n, j) => n + c.triagem[j]);
    const baixo = (n, j) => j < 5 && !feri[j] && tot[j] < 12;
    const rodape = [linhaC('Mesa + triagem', tot, baixo), linhaC('Na mesa', c.mesa), linhaC('Na triagem', c.triagem), linhaC('Abrem às 9h', c.abre), linhaC('Folgas da mesa', c.folgaMesa), linhaC('Folgas da triagem', c.folgaTriagem)];
    const nBaixo = tot.filter((n, j) => baixo(n, j)).length, nHoras = Object.keys(g).filter((id) => G.horas(g[id], P2[id]).dif).length;
    const temHist = (S.hist || []).some((x) => x.semana === e.semana);
    const resumo = el('div', {class: 'gres'},
      el('span', {class: 'tag ' + (nBaixo ? 'bad' : 'ok')}, nBaixo ? nBaixo + ' dia(s) abaixo de 12' : 'Mínimo de 12 atendido'),
      el('span', {class: 'tag ' + (nHoras ? 'warn' : 'ok')}, nHoras ? nHoras + ' pessoa(s) fora de 42h' : 'Todos com 42h'),
      el('span', {class: 'tag'}, 'Sábado ' + ds[5].slice(8, 10) + '/' + ds[5].slice(5, 7) + ': folga a equipe ' + M.equipeFolga(e.semana, E.cfg)));
    return el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'Escala da semana'),
      el('div', {class: 'mut sm'}, edita ? 'Toque num horário para mudar. Arraste para trocar: na mesma coluna troca duas pessoas no dia; na mesma linha muda a folga de dia. Salva sozinho.' : 'Loja: seg a sex 9h–20h, sáb 9h–18h.')),
      edita ? el('div', {class: 'acts'}, el('button', {class: 'btn sm', disabled: temHist ? null : 'disabled', onclick: desfazerGrade}, '↶ Desfazer'),
        el('button', {class: 'btn sm', onclick: gerarDeNovo, title: 'Refaz a semana a partir da anterior: a mesa inverte abertura e fechamento, a equipe do sábado alterna e as folgas andam um dia.'}, '↻ Gerar pelo rodízio')) : ''),
      resumo,
      el('div', {class: 'twrap'}, el('table', {class: 'quadro grade'},
        el('thead', {}, el('tr', {}, el('th', {}), ...ds.map((d, j) => el('th', {class: j === 5 ? 'sab' : ''}, NOMES_D[j] + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7))), el('th', {class: 'hcol'}, 'Horas'))),
        el('tbody', {}, ...lin), el('tfoot', {}, ...rodape))),
      el('div', {class: 'qleg'}, ...[['qa', 'Abertura 9h'], ['qf', 'Fechamento até 20h'], ['qm', 'Outro horário'], ['qt', 'Estágio'], ['qo', 'Folga'], ['qv', 'Férias'], ['qx', 'Feriado']]
        .map(([k, t]) => el('span', {}, el('i', {class: 'qc ' + k}), t))));
  }

  async function gerarDeNovo() {
    const ant = anteriorA(S.semana);
    if (!ant) { P.toast('Não há semana anterior para o rodízio.', true); return; }
    if (S.esc && !await P.confirmar('Gerar a semana de novo?', el('p', {}, 'A semana é refeita a partir da de ' + rotulo(ant.semana) + ': a mesa inverte abertura e fechamento, no sábado trabalha a equipe da vez e quem trabalha no sábado ganha uma folga na semana, um dia depois da última. Dá para desfazer.'), 'Gerar')) return;
    if (!S.esc) S.esc = {semana: S.semana, status: 'rascunho', rev: 0, turnos: {}, almoco: {}, fixos: {}, trocas: [], obs: ''};
    editar((g) => { const ng = G.gerar(S.semana, ant, E.equipe, E.cfg); Object.keys(g).forEach((k) => delete g[k]); Object.assign(g, ng); },
      'Semana gerada pelo rodízio da semana de ' + rotulo(ant.semana) + ', com almoço.',
      (e) => { e.almoco = M.gerarAlmoco(e, E.equipe, rank(), demanda('u'), E.cfg, {fixos: e.fixos}).almoco; });
  }

  function cardAvisos(avisos) {
    const ord = {erro: 0, aviso: 1, info: 2}, ic = {erro: '⛔', aviso: '⚠️', info: 'ℹ️'};
    return el('div', {class: 'card'}, el('h2', {}, 'Regras e avisos'),
      el('ul', {class: 'avisos'}, ...avisos.slice().sort((a, b) => ord[a.tipo] - ord[b.tipo]).map((v) => el('li', {class: v.tipo, onmouseenter: () => realce(v.ids), onmouseleave: () => realce([])}, el('span', {'aria-hidden': 'true'}, ic[v.tipo]), v.txt))));
  }
  function realce(ids) { P.$$('[data-p]').forEach((n) => n.classList.toggle('real', ids.indexOf(n.dataset.p) >= 0)); }

  /* Linha do tempo do dia: turno (barra clara) e almoço (barra forte). Arraste o almoço para mudar (gestão, segunda a sexta). */
  function cardDia(e, rk, animar) {
    const seg = el('div', {class: 'seg', role: 'group', 'aria-label': 'Dia'},
      ...['u', 's'].map((k) => el('button', {'aria-pressed': String(S.dia === k), onclick: () => { S.dia = k; desenhar(true); }}, DIAS_TXT[k])));
    const box = el('div', {class: 'chart', style: 'min-height:120px'});
    const c = el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'O dia na loja'),
      el('div', {class: 'mut sm'}, S.dia === 'u' ? (gestao() ? 'Barra clara: turno. Barra forte: almoço (' + E.cfg.almoco.duracao + ' min). Arraste o almoço para mudar o horário.' : 'Barra clara: turno. Barra forte: almoço.') : 'Turnos de sábado.')), seg), box);
    c._depois = () => gantt(box, e, rk, animar);
    return c;
  }

  function gantt(box, e, rk, animar) {
    const campo = S.dia, al = campo === 'u' ? (e.almoco || {}) : {}, dur = E.cfg.almoco.duracao, g = gestao();
    const ordemF = {mesa: 0, triagem: 1, estagio: 2};
    const linhas = Object.keys(e.turnos || {}).map((id) => ({id: id, p: E.equipe.find((x) => x.id === id), t: M.turno(e.turnos[id][campo])}))
      .filter((x) => x.p && x.t && !M.deFerias(x.p, e.semana))
      .sort((a, b) => ordemF[a.p.funcao || 'mesa'] - ordemF[b.p.funcao || 'mesa'] || a.t.ini - b.t.ini || (M.min(al[a.id]) || 0) - (M.min(al[b.id]) || 0) || a.p.nome.localeCompare(b.p.nome, 'pt-BR'));
    if (!linhas.length) { P.vazio(box, 'Ninguém trabalha ' + (campo === 's' ? 'no sábado' : 'de segunda a sexta') + ' nesta semana.'); return; }
    box.replaceChildren();
    const w = Math.max(320, box.clientWidth), ml = Math.min(120, w * 0.26), rh = 26, mt = 20, h = mt + linhas.length * rh + 6;
    const x = d3.scaleLinear().domain([8 * 60 + 30, 20 * 60 + 30]).range([ml, w - 6]);
    const svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + w + ' ' + h).attr('height', h).attr('role', 'img').attr('aria-label', 'Linha do tempo dos turnos e almoços');
    const pk = E.cfg.picos.map(M.min).filter((m) => m != null);
    svg.selectAll('.pk').data(pk).join('rect').attr('x', (m) => x(m)).attr('width', x(m30(0)) - x(0)).attr('y', mt - 4).attr('height', h - mt).style('fill', 'var(--c2)').style('opacity', 0.1);
    const passoH = w < 560 ? 120 : 60;
    for (let m = 9 * 60; m <= 20 * 60; m += 60) {
      svg.append('line').attr('x1', x(m)).attr('x2', x(m)).attr('y1', mt - 4).attr('y2', h).style('stroke', 'var(--grid)');
      if ((m - 9 * 60) % passoH === 0) svg.append('text').attr('x', x(m)).attr('y', 12).attr('text-anchor', 'middle').text(m / 60 + 'h');
    }
    const cor = (p) => (p.funcao === 'triagem' ? 'var(--c3)' : p.funcao === 'estagio' ? 'var(--mut)' : 'var(--c1)');
    const gr = svg.selectAll('g.ln').data(linhas).join('g').attr('class', 'ln').attr('data-p', (d) => d.id).attr('transform', (d, i) => 'translate(0,' + (mt + i * rh) + ')');
    gr.append('text').attr('x', ml - 8).attr('y', rh / 2 + 4).attr('text-anchor', 'end').style('fill', 'var(--fg)').style('font-size', '12.5px')
      .text((d) => d.p.nome + (d.p.novata ? ' ✦' : '') + (rk.porId[d.id] && rk.porId[d.id].nivel ? ' · ' + rk.porId[d.id].nivel : ''));
    gr.append('rect').attr('class', 'tb').attr('y', 5).attr('height', rh - 10).attr('rx', 6).style('fill', (d) => cor(d.p)).style('opacity', 0.22)
      .attr('x', (d) => x(d.t.ini)).attr('width', (d) => (animar ? 0 : x(d.t.fim) - x(d.t.ini)))
      .on('mousemove', (ev, d) => P.dica(ev, d.p.nome, FUNC[d.p.funcao || 'mesa'] + ' · ' + M.curto(e.turnos[d.id][campo]), al[d.id] ? 'Almoço ' + al[d.id] : ''))
      .on('mouseleave', P.semDica)
      .transition().duration(animar && !P.RM ? 500 : 0).delay((d, i) => i * 18).attr('width', (d) => x(d.t.fim) - x(d.t.ini));
    if (campo !== 'u') return;
    const comAl = linhas.filter((d) => M.min(al[d.id]) != null);
    const ar = gr.filter((d) => M.min(al[d.id]) != null).append('rect').attr('class', 'al' + (g ? ' arr' : '')).attr('y', 4).attr('height', rh - 8).attr('rx', 6)
      .attr('x', (d) => x(M.min(al[d.id]))).attr('width', x(dur) - x(0)).style('fill', (d) => cor(d.p))
      .on('mousemove', (ev, d) => P.dica(ev, d.p.nome + ' · almoço ' + al[d.id] + '–' + M.hm(M.min(al[d.id]) + dur), 'Horários justos: ' + (M.opcoesAlmoco(e.turnos[d.id].u, E.cfg).map(M.hm).join(', ') || 'nenhum'), g ? 'Arraste para mudar' : ''))
      .on('mouseleave', P.semDica);
    gr.filter((d) => M.min(al[d.id]) != null).append('text').attr('class', 'alt').attr('y', rh / 2 + 4).attr('x', (d) => x(M.min(al[d.id])) + 6)
      .style('fill', '#fff').style('font-size', '11px').style('pointer-events', 'none').text((d) => (x(dur) - x(0) >= 40 ? al[d.id] : ''));
    if (!g || !comAl.length) return;
    ar.call(d3.drag().on('start', function () { P.semDica(); S.arrastando = true; d3.select(this).classed('arrastando', true); })
      .on('drag', function (ev, d) {
        const s = Math.round(x.invert(ev.x - (x(dur) - x(0)) / 2) / 30) * 30, ok = M.opcoesAlmoco(e.turnos[d.id].u, E.cfg).indexOf(s) >= 0;
        d3.select(this).attr('x', x(s)).style('fill', ok ? cor(d.p) : 'var(--bad)');
        d3.select(this.parentNode).select('.alt').attr('x', x(s) + 6).text(x(dur) - x(0) >= 40 ? M.hm(s) : '');
        P.dica(ev.sourceEvent, nomeDe(d.id) + ' · almoço ' + M.hm(s), ok ? 'Horário justo' : 'Fora da janela justa');
        this._s = s;
      })
      .on('end', function (ev, d) {
        d3.select(this).classed('arrastando', false); S.arrastando = false; P.semDica();
        if (this._s == null || M.hm(this._s) === e.almoco[d.id]) { if (S.pendente) { S.pendente = false; desenhar(false); } return; }
        S.pendente = false;
        const t = M.turno(e.turnos[d.id].u); if (this._s < t.ini || this._s + dur > t.fim) { P.toast('O almoço precisa caber no turno.', true); desenhar(false); return; }
        e.almoco[d.id] = M.hm(this._s); e.fixos = e.fixos || {}; e.fixos[d.id] = true;
        mudou(nomeDe(d.id) + ' almoça às ' + e.almoco[d.id] + ' (marcado com 📌 para não mudar ao gerar de novo).');
      }));
  }
  function m30(m) { return m + 30; }

  function cardCobertura(e, rk, animar) {
    const box = el('div', {class: 'chart'});
    const c = el('div', {class: 'card'}, el('h2', {}, 'Atendentes de mesa na loja · ' + DIAS_TXT[S.dia].toLowerCase()),
      el('div', {class: 'mut sm'}, 'Quantas pessoas da mesa estão atendendo em cada meia hora (novata não conta como lugar). Cor: senhas por atendente, pela média dos últimos 60 dias' + (gestao() ? ', considerando a velocidade de cada um' : '') + '. Mais escuro = mais carregado.'), box);
    c._depois = () => {
      const dem = demanda(S.dia), cob = M.cobertura(e, E.equipe, rk, dem, E.cfg, S.dia).filter((r) => r.presentes || r.demanda);
      if (!cob.length) { P.vazio(box, 'Sem turnos para mostrar.'); return; }
      box.replaceChildren();
      const w = Math.max(280, box.clientWidth), h = 220, m = {t: 16, r: 6, b: 26, l: 28};
      const x = d3.scaleBand().domain(cob.map((r) => r.faixa)).range([m.l, w - m.r]).padding(0.16);
      const y = d3.scaleLinear().domain([0, d3.max(cob, (r) => r.presentes + r.fora.length) || 1]).nice().range([h - m.b, m.t]);
      const cs = getComputedStyle(document.documentElement);
      const cor = d3.scaleSequential(d3.interpolateRgb(cs.getPropertyValue('--c1s').trim() || '#dde', cs.getPropertyValue('--c1').trim() || '#46d')).domain(d3.extent(cob.filter((r) => r.presentes), (r) => r.carga));
      const svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + w + ' ' + h).attr('height', h).attr('role', 'img').attr('aria-label', 'Atendentes de mesa por meia hora');
      svg.append('g').attr('transform', 'translate(' + m.l + ',0)').call(d3.axisLeft(y).ticks(4).tickSize(-(w - m.l - m.r))).call((gg) => { gg.select('.domain').remove(); gg.selectAll('line').style('stroke', 'var(--grid)'); });
      const pico = (f) => E.cfg.picos.indexOf(f) >= 0;
      svg.selectAll('.fo').data(cob).join('rect').attr('x', (r) => x(r.faixa)).attr('width', x.bandwidth()).attr('rx', 3)
        .attr('y', (r) => y(r.presentes + r.fora.length)).attr('height', (r) => y(r.presentes) - y(r.presentes + r.fora.length))
        .style('fill', 'none').style('stroke', 'var(--mut)').style('stroke-dasharray', '3 3');
      const b = svg.selectAll('.pr').data(cob).join('rect').attr('x', (r) => x(r.faixa)).attr('width', x.bandwidth()).attr('rx', 3)
        .style('fill', (r) => (dem && r.presentes ? cor(r.carga) : 'var(--c1)')).style('stroke', (r) => (pico(r.faixa) ? 'var(--c2)' : 'none')).style('stroke-width', 2)
        .attr('y', animar && !P.RM ? y(0) : (r) => y(r.presentes)).attr('height', animar && !P.RM ? 0 : (r) => y(0) - y(r.presentes));
      if (animar && !P.RM) b.transition().duration(500).delay((r, i) => i * 12).attr('y', (r) => y(r.presentes)).attr('height', (r) => y(0) - y(r.presentes));
      if (x.bandwidth() >= 18) svg.selectAll('.vl').data(cob).join('text').attr('x', (r) => x(r.faixa) + x.bandwidth() / 2).attr('y', (r) => y(r.presentes) - 4).attr('text-anchor', 'middle').text((r) => r.presentes);
      svg.selectAll('.t').data(cob.filter((r) => r.faixa.slice(3) === '00')).join('text').attr('x', (r) => x(r.faixa) + x.bandwidth() / 2).attr('y', h - 7).attr('text-anchor', 'middle').text((r) => Number(r.faixa.slice(0, 2)) + 'h');
      svg.append('g').selectAll('rect').data(cob).join('rect').attr('x', (r) => x(r.faixa)).attr('width', x.bandwidth()).attr('y', m.t).attr('height', h - m.t - m.b).style('fill', 'transparent')
        .on('mousemove touchstart', (ev, r) => P.dica(ev, r.faixa + (pico(r.faixa) ? ' · pico' : ''), r.presentes + ' na mesa' + (r.fora.length ? ' · no almoço: ' + r.fora.map(nomeDe).join(', ') : ''),
          dem ? P.f1.format(r.demanda) + ' senhas em média · ' + P.f1.format(r.presentes ? r.demanda / r.presentes : 0) + ' por atendente' : ''))
        .on('mouseleave touchend', P.semDica);
    };
    return c;
  }

  function cardAlmoco(e) {
    const al = e.almoco || {}, gr = {};
    Object.keys(al).forEach((id) => { if (al[id]) (gr[al[id]] = gr[al[id]] || []).push(id); });
    const ks = Object.keys(gr).sort();
    const P2 = M.porId(E.equipe);
    const est = E.equipe.filter((p) => p.funcao === 'estagio' && p.obs && e.turnos[p.id] && M.turno(e.turnos[p.id].u));
    return el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'Almoço · segunda a sexta'),
      el('div', {class: 'mut sm'}, 'Do jeito que vai para o grupo. Triagem aparece em itálico.')),
      gestao() ? el('button', {class: 'btn sm', onclick: regerarAlmoco, title: 'Refaz o almoço com as regras atuais. Quem tem 📌 fica como está.'}, '↻ Gerar almoço') : ''),
      ks.length ? el('div', {class: 'al-lista'}, ...ks.map((k) => el('div', {class: 'al-h'}, el('b', {class: 'num'}, k),
        el('div', {}, ...gr[k].sort((a, b) => ((P2[a] || {}).funcao === 'triagem') - ((P2[b] || {}).funcao === 'triagem') || nomeDe(a).localeCompare(nomeDe(b), 'pt-BR'))
          .map((id) => el('span', {class: 'pp' + ((P2[id] || {}).funcao === 'triagem' ? ' tri' : ''), 'data-p': id}, nomeDe(id) + ((P2[id] || {}).novata ? ' ✦' : '')))))))
        : el('p', {class: 'mut'}, 'Nenhum almoço marcado.'),
      ...est.map((p) => el('p', {class: 'mut sm', style: 'margin:8px 0 0'}, p.nome + ' (estágio): ' + p.obs + '.')));
  }

  function cardTabela(e, rk) {
    const g = gestao(), P2 = M.porId(E.equipe);
    const ids = E.equipe.filter((p) => p.ativo !== false && (e.turnos[p.id] || !M.deFerias(p, e.semana))).map((p) => p.id);
    Object.keys(e.turnos || {}).forEach((id) => { if (ids.indexOf(id) < 0 && P2[id]) ids.push(id); });
    const ordemF = {mesa: 0, triagem: 1, estagio: 2};
    ids.sort((a, b) => ordemF[P2[a].funcao || 'mesa'] - ordemF[P2[b].funcao || 'mesa'] || (M.turno((e.turnos[a] || {}).u) || {ini: 9e9}).ini - (M.turno((e.turnos[b] || {}).u) || {ini: 9e9}).ini || P2[a].nome.localeCompare(P2[b].nome, 'pt-BR'));
    const conhecidos = Array.from(new Set([].concat(...E.escalas.map((x) => Object.values(x.turnos || {}).map((t) => t.u).concat(Object.values(x.turnos || {}).map((t) => t.s)))).filter(Boolean))).sort();
    const dl = el('datalist', {id: 'dl-turnos'}, ...conhecidos.map((t) => el('option', {value: t})));
    const campoTurno = (id, k) => {
      const t = (e.turnos[id] || {})[k] || '';
      if (!g) return el('span', {class: 'num'}, t ? M.curto(t) : (k === 's' ? 'folga' : '—'));
      const inp = el('input', {class: 'in tin num', list: 'dl-turnos', value: t, placeholder: k === 's' ? 'folga' : '09:00-18:00', 'aria-label': (k === 's' ? 'Sábado de ' : 'Turno de ') + nomeDe(id)});
      inp.onchange = () => {
        const v = inp.value.trim(), n = v ? M.textoTurno(v) : '';
        if (v && !n) { P.toast('Turno inválido. Use o formato 09:00-18:00.', true); inp.value = t; return; }
        e.turnos[id] = e.turnos[id] || {u: '', s: ''}; e.turnos[id][k] = n;
        if (k === 'u' && e.almoco[id] && (!n || M.opcoesAlmoco(n, E.cfg).indexOf(M.min(e.almoco[id])) < 0)) delete e.almoco[id];
        mudou(nomeDe(id) + ': ' + (k === 's' ? 'sábado ' : '') + (n ? M.curto(n) : 'sem turno') + '.');
      };
      return inp;
    };
    const campoAlmoco = (id) => {
      const t = (e.turnos[id] || {}).u, a = e.almoco[id] || '', p = P2[id];
      if (!g) return el('span', {class: 'num'}, a || (p.funcao === 'estagio' && p.obs ? p.obs : '—'));
      if (!M.turno(t)) return el('span', {class: 'mut'}, '—');
      const just = M.opcoesAlmoco(t, E.cfg).map(M.hm), outros = [];
      for (let m = M.min(E.cfg.almoco.inicio) - 60; m <= M.min(E.cfg.almoco.fim) + 30; m += 30) if (just.indexOf(M.hm(m)) < 0) outros.push(M.hm(m));
      const sel = el('select', {class: 'in tin', 'aria-label': 'Almoço de ' + nomeDe(id)}, el('option', {value: ''}, '—'),
        el('optgroup', {label: 'Horários justos'}, ...just.map((h) => el('option', {value: h}, h))),
        el('optgroup', {label: 'Fora da regra'}, ...outros.map((h) => el('option', {value: h}, h + (E.cfg.almoco.proibidos.indexOf(h) >= 0 ? ' (pico)' : '')))));
      sel.value = a;
      if (a && sel.value !== a) { sel.append(el('option', {value: a}, a)); sel.value = a; }
      sel.onchange = () => { if (sel.value) e.almoco[id] = sel.value; else delete e.almoco[id]; e.fixos = e.fixos || {}; e.fixos[id] = true; mudou(nomeDe(id) + ': almoço ' + (sel.value || 'removido') + ' (📌).'); };
      return sel;
    };
    const fixo = (id) => {
      const on = !!(e.fixos || {})[id];
      return el('button', {class: 'pin' + (on ? ' on' : ''), 'aria-pressed': String(on), title: on ? 'Fixo: não muda ao gerar de novo. Clique para soltar.' : 'Fixar: manter turno e almoço ao gerar de novo',
        onclick: () => { e.fixos = e.fixos || {}; if (on) delete e.fixos[id]; else e.fixos[id] = true; mudou(); }}, '📌');
    };
    const hist = M.historico(E.escalas, e.semana, 4);
    const cab = [g ? el('th', {class: 'pinh', title: 'Fixo'}, '📌') : '', el('th', {}, 'Pessoa'), el('th', {}, 'Função'), el('th', {}, 'Segunda a sexta'), el('th', {}, 'Sábado'), el('th', {}, 'Almoço'),
      g ? el('th', {class: 'n', title: 'Nível A a E (só a gestão vê)'}, 'Nível') : '', g ? el('th', {class: 'n', title: 'Carga das 4 semanas anteriores: saída 19h = 1, 20h = 2, sábado = 1'}, 'Carga 4 sem.') : '', g ? el('th', {}, '') : ''];
    const linhas = ids.map((id) => {
      const p = P2[id], r = rk.porId[id], fer = M.deFerias(p, e.semana);
      return el('tr', {'data-p': id, class: fer ? 'fer' : ''}, g ? el('td', {}, fixo(id)) : '',
        el('td', {}, p.nome + (p.novata ? ' ✦' : ''), fer ? el('span', {class: 'tag warn', style: 'margin-left:6px'}, 'férias') : ''),
        el('td', {class: 'mut sm'}, FUNC[p.funcao || 'mesa']), el('td', {}, campoTurno(id, 'u')), el('td', {}, campoTurno(id, 's')), el('td', {}, campoAlmoco(id)),
        g ? el('td', {class: 'n'}, r && r.nivel ? el('span', {class: 'nv nv-' + r.nivel}, r.nivel) : el('span', {class: 'mut sm'}, '—')) : '',
        g ? el('td', {class: 'n num'}, String((hist[id] || 0) + M.carga(e.turnos[id]))) : '',
        g && p.funcao !== 'estagio' && !fer ? el('td', {class: 'n'}, el('button', {class: 'btn sm', onclick: () => novaTroca(id), title: 'Trocar o horário desta pessoa com outra da mesma função'}, '⇄')) : g ? el('td', {}) : '');
    });
    return el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'Escala de trabalho'),
      el('div', {class: 'mut sm'}, g ? 'Edite direto na tabela; salva sozinho. ✦ = novata (acompanhada). Carga 4 sem. inclui esta semana.' : '✦ = novata (acompanhada).')),
      g ? el('div', {class: 'acts'}, el('button', {class: 'btn sm', onclick: regerarTurnos, title: 'Sorteia de novo pelo rodízio da semana anterior. Quem tem 📌 fica.'}, '↻ Gerar turnos'), el('button', {class: 'btn sm pri', onclick: () => novaTroca()}, '⇄ Nova troca')) : ''),
    dl, el('div', {class: 'twrap'}, el('table', {class: 'esc'}, el('thead', {}, el('tr', {}, ...cab)), el('tbody', {}, ...linhas))));
  }

  function cardTrocas(e) {
    const tr = (e.trocas || []).slice().reverse(), g = gestao();
    const txtParte = {semana: 'segunda a sexta', sabado: 'sábado', ambos: 'semana inteira'};
    return el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'Trocas da semana'),
      el('div', {class: 'mut sm'}, 'Mesa troca com mesa, triagem com triagem. Fica registrado quem fez e quando.')),
      g ? el('button', {class: 'btn sm pri', onclick: () => novaTroca()}, '⇄ Nova troca') : ''),
      tr.length ? el('ul', {class: 'trocas'}, ...tr.map((t) => el('li', {class: t.desfeita ? 'desf' : ''},
        el('div', {}, el('b', {}, nomeDe(t.a) + ' ⇄ ' + nomeDe(t.b)), ' · ' + txtParte[t.parte], t.desfeita ? el('span', {class: 'tag'}, 'desfeita') : ''),
        el('div', {class: 'mut sm'}, new Date(t.em).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bahia'}) + (t.por ? ' · ' + t.por : '') + (t.motivo ? ' · ' + t.motivo : '')),
        g && !t.desfeita ? el('button', {class: 'btn sm', onclick: () => desfazer(t)}, 'Desfazer') : '')))
        : el('p', {class: 'mut'}, 'Nenhuma troca nesta semana.'));
  }

  /* Ajustes por dia: alguém entra, sai ou muda de turno só em datas específicas (cobertura de férias, curso, consulta). */
  function cardDias(e) {
    const g = gestao(), DS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    const datas = DS.map((n, k) => ({d: M.somaDias(e.semana, k), n: n}));
    const rot = (d) => { const x = datas.find((y) => y.d === d); return (x ? x.n : '') + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7); };
    const itens = [];
    Object.keys(e.dias || {}).sort().forEach((d) => Object.keys(e.dias[d]).forEach((id) => itens.push({d: d, id: id, v: e.dias[d][id]})));
    const tirar = (it) => { delete e.dias[it.d][it.id]; if (!Object.keys(e.dias[it.d]).length) delete e.dias[it.d]; mudou('Ajuste removido.'); };
    const lista = itens.length ? el('ul', {class: 'trocas'}, ...itens.map((it) => el('li', {},
      el('div', {}, el('b', {}, rot(it.d)), ' · ' + nomeDe(it.id) + ': ' + (M.turno(it.v.t) ? M.curto(it.v.t) + (it.v.a ? ', almoço ' + it.v.a : '') : 'não trabalha')),
      g ? el('button', {class: 'btn sm', onclick: () => tirar(it)}, 'Remover') : '')))
      : el('p', {class: 'mut'}, 'Nenhum ajuste. Use para quem cobre férias por alguns dias, curso, consulta ou folga avulsa.');
    let form = '';
    if (g) {
      const fd = el('select', {class: 'in', 'aria-label': 'Dia'}, ...datas.map((x) => el('option', {value: x.d}, rot(x.d))));
      const fp = el('select', {class: 'in', 'aria-label': 'Pessoa'}, ...E.equipe.filter((p) => p.ativo !== false).map((p) => el('option', {value: p.id}, p.nome)));
      const ft = el('input', {class: 'in num', list: 'dl-turnos', placeholder: 'turno (vazio = não trabalha)', 'aria-label': 'Turno no dia'});
      const fa = el('input', {class: 'in num', placeholder: 'almoço, ex. 14:30', 'aria-label': 'Almoço no dia', style: 'max-width:150px'});
      const sug = () => { if (fa.value) return; const o = M.opcoesAlmoco(M.textoTurno(ft.value), E.cfg); if (o.length) fa.placeholder = 'almoço, ex. ' + M.hm(o[Math.floor(o.length / 2)]); };
      ft.oninput = sug;
      const add = el('button', {class: 'btn pri'}, 'Adicionar ajuste');
      add.onclick = () => {
        const t = ft.value.trim() ? M.textoTurno(ft.value) : '';
        if (ft.value.trim() && !t) { P.toast('Turno inválido. Use, por exemplo, 11-20 ou 11:00-20:00.', true); return; }
        let a = '';
        if (t) { const m = M.min(fa.value.trim().length <= 2 && fa.value.trim() ? fa.value.trim() + ':00' : fa.value.trim()); if (fa.value.trim() && m == null) { P.toast('Almoço inválido. Use, por exemplo, 14:30.', true); return; }
          a = m != null ? M.hm(m) : (M.opcoesAlmoco(t, E.cfg).length && M.precisaAlmoco(t, E.cfg) ? M.hm(M.opcoesAlmoco(t, E.cfg)[Math.floor(M.opcoesAlmoco(t, E.cfg).length / 2)]) : ''); }
        e.dias = e.dias || {}; e.dias[fd.value] = e.dias[fd.value] || {}; e.dias[fd.value][fp.value] = {t: t, a: a};
        mudou(nomeDe(fp.value) + ', ' + rot(fd.value) + ': ' + (t ? M.curto(t) + (a ? ', almoço ' + a : '') : 'não trabalha') + '.');
      };
      form = el('div', {class: 'acts', style: 'flex-wrap:wrap;margin-top:10px'}, fd, fp, ft, fa, add);
    }
    return el('div', {class: 'card'}, el('h2', {}, 'Ajustes por dia'),
      el('div', {class: 'mut sm'}, 'Valem só na data escolhida e passam por cima do turno da semana. Quem está de férias num dia sai da escala daquele dia sozinho.'), lista, form);
  }

  function cardObs(e) {
    if (!gestao()) return el('div', {class: 'card'}, el('h2', {}, 'Observações'), el('p', {style: 'white-space:pre-wrap;margin:6px 0 0'}, e.obs));
    const ta = el('textarea', {class: 'in', rows: 2, maxlength: 500, placeholder: 'Ex.: Kátia acompanhada pela Jéssica nesta semana.'}); ta.value = e.obs || '';
    ta.onchange = () => { e.obs = ta.value; mudou(); };
    return el('div', {class: 'card'}, el('h2', {}, 'Observações'), ta);
  }

  /* ---------- topo: semana, publicar, compartilhar ---------- */
  $('#es-ant').addEventListener('click', () => { S.semana = M.somaDias(S.semana, -7); S.esc = null; desenhar(true); });
  $('#es-prox').addEventListener('click', () => { S.semana = M.somaDias(S.semana, 7); S.esc = null; desenhar(true); });
  $('#es-hoje').addEventListener('click', () => { S.semana = semanaAtual(); S.esc = null; desenhar(true); });
  $('#es-pub').addEventListener('click', publicar);
  $('#es-excluir').addEventListener('click', excluir);
  $('#es-zap').addEventListener('click', compartilhar);
  $('#es-imp').addEventListener('click', () => window.print());

  // Não redesenha no meio de uma edição (arrastando, digitando ou com diálogo aberto): espera terminar.
  const ocupado = () => S.arrastando || !!document.querySelector('dialog[open]') || (document.activeElement && document.activeElement.closest && document.activeElement.closest('#es-corpo') && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName));
  let ultimaEntrada = 0;
  P.VIEWS.escalas = (animar, entrou) => {
    if (entrou !== ultimaEntrada) { ultimaEntrada = entrou; S.pendente = false; desenhar(animar); return; }
    if (ocupado()) { S.pendente = true; return; }
    desenhar(animar);
  };
  document.addEventListener('focusout', () => setTimeout(() => { if (S.pendente && !ocupado() && E.view === 'escalas') { S.pendente = false; desenhar(false); } }, 50));
  window.Escalas = {S: S, desenhar: desenhar}; // usado nos testes
})();
