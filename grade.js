/* Grade da escala: uma linha por pessoa, uma coluna por dia (seg a sáb).
   Converte a escala salva (turnos da semana + ajustes por dia) em grade e de volta, e aplica as regras
   de horário da loja. Funções puras: rodam no navegador e no Node (testes). */
(function (raiz) {
  'use strict';
  const M = typeof module !== 'undefined' && module.exports ? require('./motor.js') : raiz.Motor;

  const FERIAS = 'F', FERIADO = 'X';
  // Horários padrão: quem trabalha no sábado faz 8h30 nos outros dias; quem folga, 8h24.
  const PADRAO = {ab: {sab: '09:00-18:30', semSab: '09:00-18:24'}, fc: {sab: '10:30-20:00', semSab: '10:36-20:00'}, sabado: '09:00-18:00'};
  const META = 42 * 60, META_EST = 30 * 60, DIA = 8 * 60 + 24, DIA_SAB = 8 * 60 + 30;

  const datas = (semana) => [0, 1, 2, 3, 4, 5].map((k) => M.somaDias(semana, k));
  const feriado = (d, cfg) => ((cfg && cfg.feriados) || []).indexOf(d) >= 0;
  const trabalha = (v) => !!M.turno(v);
  const tipo = (v) => (!trabalha(v) ? '' : v.slice(0, 2) === '09' ? 'ab' : /20:00$/.test(v) ? 'fc' : 'outro');
  const pessoas = (equipe) => (equipe || []).filter((p) => p.ativo !== false);

  /** Duração trabalhada em minutos (desconta 1h de almoço em turno acima de 6h). */
  function duracao(v) {
    const t = M.turno(v); if (!t) return 0;
    const d = t.fim - t.ini; return d > 360 ? d - 60 : d;
  }

  /** Grade {id: [6 valores]}: 'HH:MM-HH:MM' trabalha, '' folga, 'F' férias, 'X' feriado. */
  function grade(e, equipe, cfg) {
    const ds = datas(e.semana), g = {};
    const dia = ds.map((d) => { const o = {}; M.turnosDoDia(e, equipe, d).forEach((x) => { o[x.id] = x.t; }); return o; });
    pessoas(equipe).forEach((p) => {
      const temSemana = !!(e.turnos || {})[p.id] || dia.some((o) => o[p.id]);
      const ferias = ds.some((d) => M.emFerias(p, d));
      if (!temSemana && !ferias) return;
      g[p.id] = ds.map((d, j) => (feriado(d, cfg) ? FERIADO : M.emFerias(p, d) ? FERIAS : dia[j][p.id] || ''));
    });
    return g;
  }

  /** Grava a grade na escala: turno mais comum de seg a sex vira o turno da semana, o resto vira ajuste por dia. */
  function compilar(e, g, equipe, cfg) {
    const ds = datas(e.semana), P = M.porId(equipe), turnos = {}, dias = {}, almoco = {};
    Object.keys(g).forEach((id) => {
      const lin = g[id], cont = {};
      lin.slice(0, 5).forEach((v) => { if (trabalha(v)) cont[v] = (cont[v] || 0) + 1; });
      const u = Object.keys(cont).sort((a, b) => cont[b] - cont[a] || (a < b ? -1 : 1))[0] || '';
      turnos[id] = {u: u, s: trabalha(lin[5]) ? lin[5] : ''};
      if (u && M.precisaAlmoco(u, cfg)) almoco[id] = almocoValido(u, (e.almoco || {})[id], cfg);
      lin.forEach((v, j) => {
        if (j === 5 || v === FERIAS) return;
        const t = v === FERIADO ? '' : v;
        if (t === u && v !== FERIADO) return;
        (dias[ds[j]] = dias[ds[j]] || {})[id] = {t: t, a: t && M.precisaAlmoco(t, cfg) ? almocoValido(t, almoco[id] || (e.almoco || {})[id], cfg) : ''};
      });
    });
    // quem está na escala salva mas saiu da grade (ex.: inativo) some da semana
    e.turnos = turnos; e.dias = dias; e.almoco = almoco;
    e.fixos = e.fixos || {};
    Object.keys(e.fixos).forEach((id) => { if (!turnos[id]) delete e.fixos[id]; });
    void P;
    return e;
  }
  function almocoValido(t, atual, cfg) {
    const op = M.opcoesAlmoco(t, cfg); if (!op.length) return '';
    const m = M.min(atual); if (m != null && op.indexOf(m) >= 0) return atual;
    return M.hm(op[Math.floor(op.length / 2)]);
  }

  /** Turno padrão de abertura ou fechamento, conforme a pessoa trabalha ou não no sábado. */
  const padrao = (t, comSab) => PADRAO[t][comSab ? 'sab' : 'semSab'];

  /** Depois de mudar o sábado: ajusta 18:24 ⇄ 18:30 e 10:36 ⇄ 10:30 nos outros dias. */
  function ajustarSabado(lin) {
    const comSab = trabalha(lin[5]);
    return lin.map((v, j) => {
      if (j === 5 || !trabalha(v)) return v;
      if (v === PADRAO.ab.sab || v === PADRAO.ab.semSab) return padrao('ab', comSab);
      if (v === PADRAO.fc.sab || v === PADRAO.fc.semSab) return padrao('fc', comSab);
      return v;
    });
  }

  /** Horas da semana: trabalhadas + crédito de feriado e férias (um dia no horário da pessoa). */
  function horas(lin, p) {
    const est = p && p.funcao === 'estagio', comSab = trabalha(lin[5]);
    let min = 0, cred = 0;
    lin.forEach((v) => { if (trabalha(v)) min += duracao(v); else if (!est && (v === FERIADO || v === FERIAS)) cred += comSab ? DIA_SAB : DIA; });
    const meta = est ? META_EST : META, total = min + Math.min(cred, meta);
    return {min: min, cred: cred, total: total, meta: meta, dif: total - meta};
  }

  /** Quantos trabalham e quantos folgam, por função e dia. */
  function contagem(g, equipe) {
    const P = M.porId(equipe), z = () => [0, 0, 0, 0, 0, 0];
    const c = {mesa: z(), triagem: z(), folgaMesa: z(), folgaTriagem: z(), abre: z()};
    Object.keys(g).forEach((id) => {
      const f = (P[id] || {}).funcao || 'mesa'; if (f === 'estagio') return;
      g[id].forEach((v, j) => {
        if (trabalha(v)) { c[f][j]++; if (tipo(v) === 'ab') c.abre[j]++; }
        else if (v === '') c[f === 'mesa' ? 'folgaMesa' : 'folgaTriagem'][j]++;
      });
    });
    return c;
  }

  /**
   * Nova semana a partir da anterior: a mesa inverte abertura e fechamento, a triagem mantém;
   * no sábado trabalha a equipe da vez (a outra folga); quem trabalha no sábado ganha uma folga
   * de seg a sex, que anda um dia em relação à última folga e se espalha para não esvaziar a loja.
   */
  function gerar(semana, anterior, equipe, cfg, minimo) {
    minimo = minimo || 12;
    const ds = datas(semana), folgaEq = M.equipeFolga(semana, cfg), gp = anterior ? grade(anterior, equipe, cfg) : {}, g = {};
    const uteis = [0, 1, 2, 3, 4].filter((j) => !feriado(ds[j], cfg));
    const ativosSem = pessoas(equipe);
    const tipoAnt = (id) => {
      const lin = gp[id] || [], cont = {ab: 0, fc: 0};
      lin.slice(0, 5).forEach((v) => { const t = tipo(v); if (t === 'ab' || t === 'fc') cont[t]++; });
      return cont.ab || cont.fc ? (cont.ab >= cont.fc ? 'ab' : 'fc') : '';
    };
    const folgaAnt = (id) => (gp[id] || []).slice(0, 5).findIndex((v) => v === '');
    const sabado = (p) => {
      if (p.funcao === 'estagio') return gp[p.id] ? trabalha(gp[p.id][5]) : true;
      if (p.equipeSab) return p.equipeSab !== folgaEq;
      return p.funcao === 'triagem';
    };
    // monta as linhas sem folga
    let nAb = 0, nFc = 0;
    ativosSem.forEach((p) => {
      if (p.funcao === 'estagio') {
        const lin = gp[p.id]; if (!lin) return;
        g[p.id] = ds.map((d, j) => (feriado(d, cfg) ? FERIADO : M.emFerias(p, d) ? FERIAS : trabalha(lin[j]) ? lin[j] : (j < 5 ? lin.slice(0, 5).find(trabalha) || '' : lin[5])));
        return;
      }
      const comSab = sabado(p);
      let t = tipoAnt(p.id);
      if (p.funcao !== 'triagem' && p.equipeSab && t) t = t === 'ab' ? 'fc' : 'ab';
      if (!t) t = nAb <= nFc ? 'ab' : 'fc';
      if (t === 'ab') nAb++; else nFc++;
      g[p.id] = ds.map((d, j) => (feriado(d, cfg) ? FERIADO : M.emFerias(p, d) ? FERIAS : j === 5 ? (comSab ? PADRAO.sabado : '') : padrao(t, comSab)));
    });
    // folga de seg a sex para quem trabalha no sábado (mesa e triagem, cada uma no seu grupo)
    const P = M.porId(equipe);
    const total = (j) => Object.keys(g).filter((id) => (P[id].funcao || 'mesa') !== 'estagio' && trabalha(g[id][j])).length;
    const folgas = (j, f) => Object.keys(g).filter((id) => (P[id].funcao || 'mesa') === f && g[id][j] === '').length;
    const fila = Object.keys(g).filter((id) => P[id].funcao !== 'estagio' && trabalha(g[id][5]) && g[id].slice(0, 5).filter(trabalha).length >= uteis.length && uteis.length);
    fila.sort((a, b) => ((P[a].funcao === 'triagem') - (P[b].funcao === 'triagem')) || (folgaAnt(a) - folgaAnt(b)));
    fila.forEach((id) => {
      const f = P[id].funcao || 'mesa', k0 = folgaAnt(id);
      const ordem = uteis.slice().sort((a, b) => {
        const pa = ((a - (k0 + 1)) % 5 + 5) % 5, pb = ((b - (k0 + 1)) % 5 + 5) % 5;
        return folgas(a, f) - folgas(b, f) || pa - pb;
      });
      const j = ordem.find((x) => total(x) - 1 >= minimo && trabalha(g[id][x])) ?? ordem.find((x) => trabalha(g[id][x]));
      if (j != null) g[id][j] = '';
    });
    return g;
  }

  const api = {grade: grade, compilar: compilar, ajustarSabado: ajustarSabado, horas: horas, contagem: contagem, gerar: gerar,
    padrao: padrao, duracao: duracao, tipo: tipo, trabalha: trabalha, datas: datas, PADRAO: PADRAO, FERIAS: FERIAS, FERIADO: FERIADO};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Grade = api;
})(typeof window !== 'undefined' ? window : globalThis);
