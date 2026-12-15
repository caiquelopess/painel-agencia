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

  /* demanda média de senhas por meia hora (seg a sex ou sábado, últimos 60 dias, sem feriados nem fictícias) */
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
  function estado(t, ruim) { S.estado = t; const n = $('#es-estado'); if (n) { n.textContent = t; n.classList.toggle('ruim', !!ruim); } }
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
        g ? el('p', {class: 'mut'}, ant ? 'O rodízio parte dos turnos da semana de ' + rotulo(ant.semana) + ': cada pessoa da mesa e da triagem troca de turno, com a equipe do sábado na folga certa, equilibrando saídas tarde das últimas 4 semanas e espalhando os mais rápidos. Depois você ajusta à vontade.' : 'Crie em branco e preencha os turnos.') : el('p', {class: 'mut'}, 'Volte mais tarde ou fale com a gestão.'),
        g ? el('div', {class: 'acts'}, ant ? el('button', {class: 'btn pri', onclick: () => criar('rodizio')}, 'Gerar pelo rodízio') : '', el('button', {class: 'btn', onclick: () => criar('branco')}, 'Criar em branco')) : ''));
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

    const filhos = [];
    if (avisos.length) filhos.push(cardAvisos(avisos));
    filhos.push(cardQuadro(e));
    filhos.push(cardDia(e, rk, animar));
    filhos.push(cardCobertura(e, rk, animar));
    filhos.push(cardAlmoco(e));
    filhos.push(cardTabela(e, rk));
    if ((e.trocas || []).length || g) filhos.push(cardTrocas(e));
    if (Object.keys(e.dias || {}).length || g) filhos.push(cardDias(e));
    if (e.obs || g) filhos.push(cardObs(e));
    box.replaceChildren(...filhos);
    filhos.forEach((c) => c._depois && c._depois());
  }

  /* Quadro da semana: uma linha por pessoa, uma coluna por dia (igual à imagem enviada ao grupo). */
  function cardQuadro(e) {
    const NOMES = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const dias = NOMES.map((n, k) => { const d = M.somaDias(e.semana, k); return {d: d, r: n + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7), sab: k === 5, fer: P.feriado(d)}; });
    const tur = dias.map((x) => { const o = {}; M.turnosDoDia(e, E.equipe, x.d).forEach((t) => { o[t.id] = t.t; }); return o; });
    const grupos = [['mesa', 'Mesa'], ['triagem', 'Triagem'], ['estagio', 'Estágio']];
    const curto = (t) => t.replace('-', '–').replace(/:00/g, 'h').replace(/^0/, '').replace(/–0/, '–');
    const cls = (p, t) => (p.funcao === 'estagio' ? 'qt' : t.slice(0, 2) === '09' ? 'qa' : /20:00$/.test(t) ? 'qf' : 'qm');
    const lin = [];
    grupos.forEach(([f, rot]) => {
      const ps = E.equipe.filter((p) => p.ativo !== false && (p.funcao || 'mesa') === f && (e.turnos[p.id] || tur.some((o) => o[p.id])));
      if (!ps.length) return;
      lin.push(el('tr', {class: 'qg'}, el('td', {colspan: String(dias.length + 1)}, rot)));
      ps.forEach((p) => lin.push(el('tr', {'data-p': p.id}, el('th', {}, p.nome, p.equipeSab ? el('small', {}, ' equipe ' + p.equipeSab) : ''),
        ...dias.map((x, j) => {
          const t = tur[j][p.id];
          const [c, txt] = x.fer ? ['qx', 'Feriado'] : M.emFerias(p, x.d) ? ['qv', 'Férias'] : t ? [cls(p, t), curto(t)] : ['qo', 'Folga'];
          return el('td', {}, el('span', {class: 'qc ' + c}, txt));
        }))));
    });
    const conta = (f, teste) => dias.map((x, j) => el('td', {}, x.fer ? '—' : String(E.equipe.filter((p) => p.ativo !== false && (p.funcao || 'mesa') === f && teste(p, x, j)).length)));
    const trab = (p, x, j) => !!tur[j][p.id], folga = (p, x, j) => !tur[j][p.id] && !M.emFerias(p, x.d) && !!e.turnos[p.id];
    const rodape = [['Na mesa', conta('mesa', trab)], ['Na triagem', conta('triagem', trab)], ['Folgas da mesa', conta('mesa', folga)], ['Folgas da triagem', conta('triagem', folga)]]
      .map(([r, tds]) => el('tr', {}, el('th', {}, r), ...tds));
    const baixo = dias.filter((x, j) => !x.sab && !x.fer && E.equipe.filter((p) => p.funcao !== 'estagio' && tur[j][p.id]).length < 12).map((x) => x.r);
    return el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'Quadro da semana'),
      el('div', {class: 'mut sm'}, 'Loja: seg a sex 9h–20h, sáb 9h–18h. Mínimo de 12 (mesa + triagem) de segunda a sexta.' + (baixo.length ? ' Abaixo do mínimo: ' + baixo.join(', ') + '.' : '')))),
      el('div', {class: 'twrap'}, el('table', {class: 'quadro'},
        el('thead', {}, el('tr', {}, el('th', {}), ...dias.map((x) => el('th', {class: x.sab ? 'sab' : ''}, x.r)))),
        el('tbody', {}, ...lin), el('tfoot', {}, ...rodape))),
      el('div', {class: 'qleg'}, ...[['qa', 'Abertura 9h'], ['qf', 'Fechamento (até 20h)'], ['qm', 'Outro horário'], ['qt', 'Estágio'], ['qo', 'Folga'], ['qv', 'Férias'], ['qx', 'Feriado']]
        .map(([c, t]) => el('span', {}, el('i', {class: 'qc ' + c}), t))));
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
