/* Motor das escalas: lógica pura (sem tela), usada pelo painel e pelos testes.
 * Regras (HANDOFF.md, seção 2):
 *  - Almoço começa entre 3h e 4h depois da entrada, dentro da janela (12:00 a 14:30), nunca nos horários proibidos (11:30 e 15:00).
 *  - Mesa e triagem são grupos separados. Estágio não pesa no movimento.
 *  - Novata não conta como lugar na mesa; quando a pessoa que acompanha almoça, outro experiente fica com ela.
 *  - Ranking A a E só decide a ordem dentro dos horários justos: no máximo N rápidos (A/B) saindo no mesmo horário.
 *  - Escala de trabalho: rodízio dos mesmos turnos da semana anterior, equilibrando a carga (saídas tarde, sábados)
 *    das últimas semanas e espalhando os mais rápidos entre os turnos.
 *  - Sábado por equipes: o quadro é dividido em equipes (A, B, C) e, a cada sábado, uma equipe folga, em rodízio.
 *    Quem folga no sábado recebe um turno de semana sem sábado; as outras equipes trabalham.
 *  - Almoço: no máximo N pessoas da mesa saindo no mesmo horário.
 */
(function (root, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else root.Motor = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PADRAO = {
    metaTMA: 8.5, metaTME: 7,
    picos: ['11:00', '11:30', '15:00'],
    feriados: ['2026-12-08'],
    almoco: {duracao: 60, inicio: '12:00', fim: '14:30', minHoras: 3, maxHoras: 4, proibidos: ['11:30', '15:00'], turnoMinimo: 6, maxRapidos: 2, maxJuntos: 2},
    sabado: {equipes: 3, folga: {semana: '2026-12-07', equipe: 'A'}}, // a equipe A folgou no sábado 12/12/2026
    nivel: {cortes: [0.9, 1.0, 1.1, 1.2], minAtendimentos: 120, dias: 90},
    alertas: {atendimento: 15, espera: 15, critico: 30},
  };

  function config(c) {
    c = c || {};
    return {
      metaTMA: num(c.metaTMA, PADRAO.metaTMA), metaTME: num(c.metaTME, PADRAO.metaTME),
      picos: lista(c.picos, PADRAO.picos), feriados: lista(c.feriados, PADRAO.feriados),
      almoco: Object.assign({}, PADRAO.almoco, c.almoco || {}),
      nivel: Object.assign({}, PADRAO.nivel, c.nivel || {}),
      alertas: Object.assign({}, PADRAO.alertas, c.alertas || {}),
      sabado: {equipes: Math.min(6, Math.max(2, Math.round(num((c.sabado || {}).equipes, PADRAO.sabado.equipes)))),
        folga: Object.assign({}, PADRAO.sabado.folga, (c.sabado || {}).folga || {})},
    };
  }

  /* ---------- equipes do sábado ---------- */
  const LETRAS = 'ABCDEF';
  /** Letras das equipes em uso (A, B, C...). */
  function letrasEquipes(cfg) { return LETRAS.slice(0, config(cfg).sabado.equipes).split(''); }
  /** Equipe que folga no sábado da semana (segunda-feira AAAA-MM-DD). */
  function equipeFolga(semana, cfg) {
    const s = config(cfg).sabado, n = s.equipes, base = segunda(s.folga.semana || PADRAO.sabado.folga.semana);
    const k = Math.round((Date.parse(segunda(semana) + 'T12:00:00Z') - Date.parse(base + 'T12:00:00Z')) / (7 * 864e5));
    const i0 = Math.max(0, LETRAS.indexOf(s.folga.equipe || 'A'));
    return LETRAS[(((i0 + k) % n) + n) % n];
  }
  /**
   * Equipe do sábado de cada pessoa: a escolhida em Ajustes; sem escolha, a que o histórico mostra
   * (semanas publicadas em que a pessoa trabalhou de segunda a sexta e folgou no sábado, as mais recentes pesando mais).
   * Novata sem histórico vai na equipe de quem a acompanha. Devolve {id: {eq, origem: 'ajustes'|'historico'|''}}.
   */
  function equipesSabado(equipe, escalas, cfg) {
    const L = letrasEquipes(cfg), out = {}, pub = (escalas || []).filter((e) => e.status === 'publicada').sort((a, b) => (a.semana < b.semana ? 1 : -1));
    (equipe || []).forEach((p) => {
      if (L.indexOf(p.equipeSab) >= 0) { out[p.id] = {eq: p.equipeSab, origem: 'ajustes'}; return; }
      const voto = {}; let k = 0;
      pub.forEach((e) => {
        const t = e.turnos && e.turnos[p.id];
        if (!t || !turno(t.u) || deFerias(p, e.semana)) return;
        if (!turno(t.s)) { const l = equipeFolga(e.semana, cfg); voto[l] = (voto[l] || 0) + Math.pow(0.8, k); }
        k++;
      });
      const best = Object.keys(voto).sort((a, b) => voto[b] - voto[a])[0];
      out[p.id] = {eq: best || '', origem: best ? 'historico' : ''};
    });
    (equipe || []).forEach((p) => {
      if (!out[p.id].eq && p.novata && p.acompanha && out[p.acompanha] && out[p.acompanha].eq) out[p.id] = {eq: out[p.acompanha].eq, origem: 'historico'};
    });
    return out;
  }
  function num(v, p) { const n = Number(v); return isFinite(n) && n > 0 ? n : p; }
  function lista(v, p) { return Array.isArray(v) ? v.slice() : p.slice(); }

  /* ---------- horas ---------- */
  function min(h) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(h || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function hm(m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  /** "09:00-18:00" (aceita "9-18", "09h-18h", "13:48 - 19") -> {ini, fim} em minutos, ou null */
  function turno(t) {
    const p = String(t || '').toLowerCase().replace(/h/g, ':').replace(/\s/g, '').split('-');
    if (p.length !== 2) return null;
    const norm = (x) => { x = x.replace(/:$/, ''); return /^\d{1,2}$/.test(x) ? x + ':00' : x; };
    const a = min(norm(p[0])), b = min(norm(p[1]));
    return a == null || b == null || b <= a ? null : {ini: a, fim: b};
  }
  function textoTurno(t) { const x = turno(t); return x ? hm(x.ini) + '-' + hm(x.fim) : ''; }
  function curto(t) { // "09:00-18:00" -> "9h às 18h"
    const x = turno(t); if (!x) return '';
    const f = (m) => (m % 60 ? hm(m).replace(/^0/, '') : Math.floor(m / 60) + 'h');
    return f(x.ini) + ' às ' + f(x.fim);
  }
  function somaDias(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function segunda(d) { const x = new Date(d + 'T12:00:00Z'), w = x.getUTCDay(); return somaDias(d, w === 0 ? -6 : 1 - w); }

  /* ---------- sorteio repetível (mesma semana = mesmo resultado) ---------- */
  function rng(semente) {
    let h = 1779033703;
    for (let i = 0; i < semente.length; i++) { h = Math.imul(h ^ semente.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /* ---------- equipe ---------- */
  /** Férias num dia específico. */
  function emFerias(p, dia) { return (p.ferias || []).some((f) => f && f.de && f.ate && f.de <= dia && f.ate >= dia); }
  /** De férias "na semana": 3 ou mais dias úteis (seg a sex) de férias. Quem sai ou volta no meio da semana
   *  com menos dias fora continua na escala; os dias fora aparecem pelo emFerias e pelos ajustes por dia. */
  function deFerias(p, semana) {
    let n = 0; for (let k = 0; k < 5; k++) if (emFerias(p, somaDias(semana, k))) n++;
    return n >= 3;
  }
  /**
   * Quem trabalha num dia: o turno da semana (ou do sábado), sem quem está de férias naquele dia,
   * com os ajustes do dia por cima (escala.dias[AAAA-MM-DD][id] = {t: turno ou '' para não trabalhar, a: almoço}).
   */
  function turnosDoDia(escala, equipe, dia) {
    if (!escala) return [];
    const P = porId(equipe), sab = new Date(dia + 'T12:00:00Z').getUTCDay() === 6, campo = sab ? 's' : 'u';
    const almoco = sab ? (escala.almocoSab || {}) : (escala.almoco || {}), out = {};
    Object.keys(escala.turnos || {}).forEach((id) => {
      const p = P[id], t = escala.turnos[id] && escala.turnos[id][campo];
      if (!p || p.ativo === false || emFerias(p, dia) || !turno(t)) return;
      out[id] = {id: id, p: p, t: textoTurno(t), al: almoco[id] || '', ajuste: false};
    });
    const aj = (escala.dias || {})[dia] || {};
    Object.keys(aj).forEach((id) => {
      if (!P[id]) return;
      if (!turno(aj[id].t)) { delete out[id]; return; }
      out[id] = {id: id, p: P[id], t: textoTurno(aj[id].t), al: aj[id].a || '', ajuste: true};
    });
    return Object.keys(out).map((id) => out[id]);
  }
  function ativos(equipe, semana) { return (equipe || []).filter((p) => p.ativo !== false && !deFerias(p, semana)); }
  function porId(equipe) { const o = {}; (equipe || []).forEach((p) => { o[p.id] = p; }); return o; }

  /* ---------- ranking A a E (índice = TMA da pessoa / TMA da equipe; menor = mais rápido) ---------- */
  function ranking(agente, equipe, cfg, ate) {
    cfg = config(cfg);
    const de = somaDias(ate, -(cfg.nivel.dias - 1));
    const rows = (agente || []).filter((r) => r.Data >= de && r.Data <= ate && !Number(r.Fict) && cfg.feriados.indexOf(r.Data) < 0);
    const tot = {}; let n = 0, s = 0;
    rows.forEach((r) => {
      const k = norm(r.Agente), t = tot[k] || (tot[k] = {n: 0, s: 0});
      t.n += Number(r.Atendimentos) || 0; t.s += Number(r.TempoSoma) || 0;
      n += Number(r.Atendimentos) || 0; s += Number(r.TempoSoma) || 0;
    });
    const tmaEquipe = n ? s / n : 0, out = {};
    (equipe || []).forEach((p) => {
      const t = tot[norm(p.gestor || p.nome)];
      const r = {n: t ? t.n : 0, tma: t && t.n ? t.s / t.n : 0, i: 1, nivel: ''};
      if (r.n && tmaEquipe) r.i = r.tma / tmaEquipe;
      if (r.n >= cfg.nivel.minAtendimentos) r.nivel = 'ABCDE'.charAt(cfg.nivel.cortes.filter((c) => r.i > c).length);
      // Nível definido pelo gestor (Ajustes) vale sobre o calculado; sem histórico, a velocidade segue o nível.
      if (/^[A-E]$/.test(p.nivelFixo || '')) {
        r.nivel = p.nivelFixo; r.fixo = true;
        if (r.n < cfg.nivel.minAtendimentos) r.i = {A: 0.85, B: 0.95, C: 1.05, D: 1.15, E: 1.25}[p.nivelFixo];
      }
      out[p.id] = r;
    });
    return {porId: out, tmaEquipe: tmaEquipe, de: de, ate: ate};
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(); }
  const rapido = (r) => !!r && (r.nivel === 'A' || r.nivel === 'B');
  const peso = (r) => (r && r.nivel ? 1 / Math.min(1.4, Math.max(0.7, r.i)) : 1); // capacidade: mais rápido rende mais

  /* ---------- almoço ---------- */
  function precisaAlmoco(t, cfg) { const x = turno(t); return !!x && x.fim - x.ini > config(cfg).almoco.turnoMinimo * 60; }
  /** Horários justos de início do almoço para um turno (em minutos). */
  function opcoesAlmoco(t, cfg) {
    const a = config(cfg).almoco, x = turno(t);
    if (!x) return [];
    const proib = a.proibidos.map(min), j0 = min(a.inicio), j1 = min(a.fim), out = [];
    // começa na primeira meia hora cheia depois do mínimo (entrada 10:36 + 3h = 13:36 -> 14:00)
    for (let s = Math.ceil((x.ini + a.minHoras * 60) / 30) * 30; s <= x.ini + a.maxHoras * 60; s += 30) {
      if (s < j0 || s > j1 || proib.indexOf(s) >= 0 || s + a.duracao > x.fim) continue;
      out.push(s);
    }
    return out;
  }
  /** Se nenhum horário justo couber (turno estranho), ainda oferece a janela inteira, sem os proibidos. */
  function opcoesComReserva(t, cfg) {
    const o = opcoesAlmoco(t, cfg); if (o.length) return o;
    const a = config(cfg).almoco, x = turno(t), proib = a.proibidos.map(min), out = [];
    if (!x) return out;
    for (let s = min(a.inicio); s <= min(a.fim); s += 30) if (proib.indexOf(s) < 0 && s >= x.ini && s + a.duracao <= x.fim) out.push(s);
    return out;
  }

  const FAIXAS = (() => { const o = []; for (let m = 9 * 60; m < 20 * 60; m += 30) o.push(m); return o; })();

  function grupos(escala, equipe, semana, campo) {
    const P = porId(equipe), mesa = [], triagem = [], todos = [];
    Object.keys((escala && escala.turnos) || {}).forEach((id) => {
      const p = P[id], t = escala.turnos[id] && escala.turnos[id][campo || 'u'];
      if (!p || p.ativo === false || deFerias(p, semana || escala.semana) || !turno(t)) return;
      const x = {id: id, p: p, t: t, tr: turno(t)};
      todos.push(x);
      if (p.funcao === 'triagem') triagem.push(x); else if (p.funcao !== 'estagio') mesa.push(x);
    });
    return {mesa: mesa, triagem: triagem, todos: todos};
  }

  /** Atendentes de mesa presentes e capacidade em cada meia hora (segunda a sexta: campo 'u'; sábado: 's'). */
  function cobertura(escala, equipe, rank, demanda, cfg, campo) {
    cfg = config(cfg);
    const g = grupos(escala, equipe, escala.semana, campo || 'u'), R = (rank && rank.porId) || {}, dur = cfg.almoco.duracao;
    const almoco = campo === 's' ? (escala.almocoSab || {}) : (escala.almoco || {});
    return FAIXAS.map((m) => {
      let pres = 0, cap = 0; const fora = [], trab = [];
      g.mesa.forEach((x) => {
        if (!(x.tr.ini <= m && m < x.tr.fim)) return;
        const s = min(almoco[x.id]);
        if (s != null && s <= m && m < s + dur) { fora.push(x.id); return; }
        trab.push(x.id);
        if (x.p.novata) return; // novata não ocupa lugar sozinha
        pres++; cap += peso(R[x.id]);
      });
      const d = demanda ? Number(demanda[hm(m)] || 0) : 0;
      return {faixa: hm(m), presentes: pres, capacidade: cap, demanda: d, carga: cap ? d / cap : (d ? 99 : 0), fora: fora, trabalhando: trab};
    });
  }

  function gerarAlmoco(escala, equipe, rank, demanda, cfg, opts) {
    cfg = config(cfg); opts = opts || {};
    const a = cfg.almoco, R = (rank && rank.porId) || {}, fixos = opts.fixos || {}, atual = escala.almoco || {};
    const g = grupos(escala, equipe, escala.semana, 'u');
    const pessoas = g.mesa.concat(g.triagem).filter((x) => x.tr.fim - x.tr.ini > a.turnoMinimo * 60);
    const ops = pessoas.map((x) => (fixos[x.id] && min(atual[x.id]) != null ? [min(atual[x.id])] : opcoesComReserva(x.t, cfg)));
    const dem = FAIXAS.map((m) => (demanda && demanda[hm(m)] != null ? Number(demanda[hm(m)]) : 1));
    const base = FAIXAS.map((m) => {
      let cap = 0;
      g.mesa.forEach((x) => { if (!x.p.novata && x.tr.ini <= m && m < x.tr.fim) cap += peso(R[x.id]); });
      return cap;
    });
    const custo = (esc) => {
      const cap = base.slice(); let c = 0; const porIni = {}, tri = [], juntos = {};
      pessoas.forEach((x, k) => {
        const s = esc[k]; if (s == null) return;
        if (x.p.funcao === 'triagem') { tri.push(s); return; }
        if (!x.p.novata) FAIXAS.forEach((m, i) => { if (s <= m && m < s + a.duracao) cap[i] -= peso(R[x.id]); });
        if (rapido(R[x.id])) porIni[s] = (porIni[s] || 0) + 1;
        if (!x.p.novata) juntos[s] = (juntos[s] || 0) + 1;
        c += 0.002 * Math.abs(s - (x.tr.ini + (a.minHoras + a.maxHoras) * 30)) / 30; // desempate: perto do meio da janela justa
      });
      FAIXAS.forEach((m, i) => { const l = dem[i] / Math.max(cap[i], 0.3); c += l * l; });
      Object.keys(porIni).forEach((s) => { if (porIni[s] > a.maxRapidos) c += 1000 * (porIni[s] - a.maxRapidos); });
      Object.keys(juntos).forEach((s) => { if (juntos[s] > a.maxJuntos) c += 400 * (juntos[s] - a.maxJuntos); });
      for (let i = 0; i < tri.length; i++) for (let j = i + 1; j < tri.length; j++) if (Math.abs(tri[i] - tri[j]) < a.duracao) c += 500;
      return c;
    };
    const sorte = rng('almoco|' + (escala.semana || '') + '|' + pessoas.map((x) => x.id + x.t).join(','));
    let melhor = null, melhorC = Infinity;
    for (let rodada = 0; rodada < 40; rodada++) {
      const esc = ops.map((o) => (o.length ? o[Math.floor(sorte() * o.length)] : null));
      let c = custo(esc), mexeu = true;
      while (mexeu) {
        mexeu = false;
        const ordem = pessoas.map((x, k) => k).sort(() => sorte() - 0.5);
        ordem.forEach((k) => {
          ops[k].forEach((s) => {
            if (s === esc[k]) return;
            const v = esc[k]; esc[k] = s; const c2 = custo(esc);
            if (c2 < c - 1e-9) { c = c2; mexeu = true; } else esc[k] = v;
          });
        });
      }
      if (c < melhorC) { melhorC = c; melhor = esc.slice(); }
    }
    const out = {};
    Object.keys(atual).forEach((id) => { if (fixos[id]) out[id] = atual[id]; });
    pessoas.forEach((x, k) => { if (melhor && melhor[k] != null) out[x.id] = hm(melhor[k]); });
    return {almoco: out, custo: melhorC};
  }

  /** Quando quem acompanha a novata almoça, quem fica com ela: o experiente presente mais "lento" (preserva os rápidos). */
  function coberturaNovatas(escala, equipe, rank, cfg) {
    cfg = config(cfg);
    const P = porId(equipe), R = (rank && rank.porId) || {}, al = escala.almoco || {}, dur = cfg.almoco.duracao, out = [];
    const g = grupos(escala, equipe, escala.semana, 'u');
    g.mesa.filter((x) => x.p.novata).forEach((nv) => {
      const mentor = nv.p.acompanha && P[nv.p.acompanha];
      const sm = mentor && min(al[mentor.id]);
      if (!mentor || sm == null) return;
      const livres = g.mesa.filter((x) => x.id !== nv.id && x.id !== mentor.id && !x.p.novata && x.tr.ini <= sm && sm + dur <= x.tr.fim &&
        !(min(al[x.id]) != null && min(al[x.id]) < sm + dur && sm < min(al[x.id]) + dur));
      livres.sort((x, y) => (R[y.id] ? R[y.id].i : 1) - (R[x.id] ? R[x.id].i : 1));
      out.push({novata: nv.id, mentor: mentor.id, inicio: hm(sm), cobre: livres.length ? livres[0].id : ''});
    });
    return out;
  }

  /** Avisos sobre a escala. tipo: 'erro' (quebra regra), 'aviso' (atenção), 'info'. */
  function validar(escala, equipe, rank, cfg, escalas) {
    cfg = config(cfg);
    const a = cfg.almoco, R = (rank && rank.porId) || {}, out = [], P = porId(equipe), al = escala.almoco || {};
    const nome = (id) => (P[id] ? P[id].nome : id);
    ativos(equipe, escala.semana).forEach((p) => {
      const t = escala.turnos && escala.turnos[p.id];
      if (!t || (!turno(t.u) && !turno(t.s))) out.push({tipo: 'info', ids: [p.id], txt: nome(p.id) + ' está sem turno nesta semana.'});
    });
    (equipe || []).forEach((p) => {
      const t = escala.turnos && escala.turnos[p.id];
      if (t && (turno(t.u) || turno(t.s)) && deFerias(p, escala.semana)) out.push({tipo: 'erro', ids: [p.id], txt: nome(p.id) + ' está de férias, mas tem turno.'});
    });
    const g = grupos(escala, equipe, escala.semana, 'u'), porIni = {}, tri = [];
    g.mesa.concat(g.triagem).forEach((x) => {
      const s = min(al[x.id]), precisa = x.tr.fim - x.tr.ini > a.turnoMinimo * 60;
      if (s == null) { if (precisa) out.push({tipo: 'aviso', ids: [x.id], txt: nome(x.id) + ' trabalha ' + curto(x.t) + ' e está sem almoço.'}); return; }
      if (a.proibidos.map(min).indexOf(s) >= 0) out.push({tipo: 'erro', ids: [x.id], txt: nome(x.id) + ' sai às ' + hm(s) + ', horário de pico.'});
      else if (opcoesAlmoco(x.t, cfg).indexOf(s) < 0) {
        const o = opcoesAlmoco(x.t, cfg);
        out.push({tipo: 'aviso', ids: [x.id], txt: nome(x.id) + ' almoça às ' + hm(s) + ', fora da janela justa' + (o.length ? ' (' + o.map(hm).join(', ') + ')' : '') + '.'});
      }
      if (s + a.duracao > x.tr.fim || s < x.tr.ini) out.push({tipo: 'erro', ids: [x.id], txt: nome(x.id) + ': almoço fora do turno.'});
      if (x.p.funcao === 'triagem') tri.push(x); else if (rapido(R[x.id])) (porIni[s] = porIni[s] || []).push(x.id);
    });
    const juntos = {};
    g.mesa.forEach((x) => { const s = min(al[x.id]); if (s != null && !x.p.novata) (juntos[s] = juntos[s] || []).push(x.id); });
    Object.keys(juntos).forEach((s) => {
      if (juntos[s].length > a.maxJuntos) out.push({tipo: 'aviso', ids: juntos[s], txt: juntos[s].length + ' pessoas da mesa saem juntas para almoçar às ' + hm(Number(s)) + ' (' + juntos[s].map(nome).join(', ') + '). O limite é ' + a.maxJuntos + '.'});
    });
    // Sábado por equipes
    const EQ = equipesSabado(equipe, escalas, cfg), folga = equipeFolga(escala.semana, cfg), trocou = {};
    (escala.trocas || []).forEach((t) => { if (t.parte !== 'semana') { trocou[t.a] = 1; trocou[t.b] = 1; } });
    ativos(equipe, escala.semana).filter((p) => p.funcao !== 'estagio').forEach((p) => {
      const t = escala.turnos && escala.turnos[p.id], eq = EQ[p.id] && EQ[p.id].eq;
      if (!t || !eq || !turno(t.u)) return;
      if (eq === folga && turno(t.s)) out.push({tipo: trocou[p.id] ? 'info' : 'aviso', ids: [p.id], txt: nome(p.id) + ' é da equipe ' + eq + ', que folga neste sábado, mas está escalada' + (trocou[p.id] ? ' (troca).' : '.')});
      else if (eq !== folga && !turno(t.s)) out.push({tipo: 'info', ids: [p.id], txt: nome(p.id) + ' (equipe ' + eq + ') está sem sábado; quem folga nesta semana é a equipe ' + folga + '.'});
    });
    Object.keys(porIni).forEach((s) => {
      if (porIni[s].length > a.maxRapidos) out.push({tipo: 'aviso', ids: porIni[s], txt: porIni[s].length + ' dos mais rápidos saem juntos às ' + hm(Number(s)) + ' (' + porIni[s].map(nome).join(', ') + ').'});
    });
    for (let i = 0; i < tri.length; i++) for (let j = i + 1; j < tri.length; j++) {
      const s1 = min(al[tri[i].id]), s2 = min(al[tri[j].id]);
      if (Math.abs(s1 - s2) < a.duracao) out.push({tipo: 'aviso', ids: [tri[i].id, tri[j].id], txt: 'Triagem: ' + nome(tri[i].id) + ' e ' + nome(tri[j].id) + ' almoçam ao mesmo tempo.'});
    }
    // Ajustes por dia e férias que começam ou terminam no meio da semana
    const DS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'], dd = (d) => DS[Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(escala.semana + 'T12:00:00Z')) / 864e5)] + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7);
    Object.keys(escala.dias || {}).sort().forEach((d) => Object.keys(escala.dias[d]).forEach((id) => {
      const v = escala.dias[d][id], p = P[id];
      if (p && emFerias(p, d)) out.push({tipo: 'erro', ids: [id], txt: dd(d) + ': ' + nome(id) + ' está de férias, mas tem ajuste para trabalhar.'});
      else out.push({tipo: 'info', ids: [id], txt: dd(d) + ': ' + nome(id) + (turno(v.t) ? ' trabalha ' + curto(v.t) + (v.a ? ', almoço ' + v.a : '') : ' não trabalha') + ' (ajuste do dia).'});
    }));
    (equipe || []).forEach((p) => {
      const t = escala.turnos && escala.turnos[p.id];
      if (!t || !turno(t.u) || deFerias(p, escala.semana)) return;
      const fora = [0, 1, 2, 3, 4].map((k) => somaDias(escala.semana, k)).filter((d) => emFerias(p, d));
      if (fora.length) out.push({tipo: 'info', ids: [p.id], txt: nome(p.id) + ' está de férias em ' + fora.map(dd).join(', ') + '; nesses dias não entra na escala.'});
    });
    // Novata: fora do turno de quem acompanha, outro experiente precisa estar na mesa o tempo todo (seg a sex e sábado).
    [['u', ''], ['s', 'No sábado, ']].forEach(([campo, pre]) => {
      const gg = grupos(escala, equipe, escala.semana, campo), em = {};
      gg.todos.forEach((x) => { em[x.id] = x; });
      gg.mesa.filter((x) => x.p.novata && x.p.acompanha).forEach((nv) => {
        const m = em[nv.p.acompanha], nm = nome(nv.p.acompanha), gaps = [];
        if (!m) gaps.push([nv.tr.ini, nv.tr.fim]);
        else {
          if (nv.tr.ini < m.tr.ini) gaps.push([nv.tr.ini, Math.min(m.tr.ini, nv.tr.fim)]);
          if (nv.tr.fim > m.tr.fim) gaps.push([Math.max(m.tr.fim, nv.tr.ini), nv.tr.fim]);
        }
        gaps.forEach(([a, b]) => {
          const quem = gg.mesa.filter((x) => x.id !== nv.id && x.id !== nv.p.acompanha && !x.p.novata && x.tr.ini <= a && x.tr.fim >= b);
          const txt = pre + nome(nv.id) + ' fica sem ' + nm + ' das ' + hm(a) + ' às ' + hm(b);
          out.push(quem.length ? {tipo: 'info', ids: [nv.id], txt: txt + '; acompanha quem estiver na mesa.'}
            : {tipo: 'aviso', ids: [nv.id], txt: txt + ' e nenhum experiente fica o período todo.'});
        });
      });
    });
    coberturaNovatas(escala, equipe, rank, cfg).forEach((c) => {
      out.push(c.cobre ? {tipo: 'info', ids: [c.novata, c.cobre], txt: 'Às ' + c.inicio + ' (' + nome(c.mentor) + ' no almoço), ' + nome(c.novata) + ' fica com ' + nome(c.cobre) + '.'}
        : {tipo: 'aviso', ids: [c.novata], txt: 'Às ' + c.inicio + ' ninguém experiente fica livre para acompanhar ' + nome(c.novata) + '.'});
    });
    return out;
  }

  /* ---------- escala de trabalho (rodízio) ---------- */
  function carga(t) {
    if (!t) return 0;
    const u = turno(t.u), s = turno(t.s);
    let c = 0;
    if (u) c += u.fim >= 20 * 60 ? 2 : u.fim >= 19 * 60 ? 1 : 0;
    if (s) c += 1;
    return c;
  }
  const chave = (t) => (t ? textoTurno(t.u) + '|' + textoTurno(t.s) : '|');

  /** Carga acumulada nas últimas semanas (saída 19h = 1, 20h = 2, sábado = 1). */
  function historico(escalas, antesDe, semanas) {
    const h = {};
    (escalas || []).filter((e) => e.semana < antesDe).sort((x, y) => (x.semana < y.semana ? 1 : -1)).slice(0, semanas || 4)
      .forEach((e) => Object.keys(e.turnos || {}).forEach((id) => { h[id] = (h[id] || 0) + carga(e.turnos[id]); }));
    return h;
  }

  /**
   * Monta a semana a partir dos turnos da semana anterior: cada função (mesa, triagem) roda entre os mesmos turnos.
   * Fixos (opts.fixos[id]) mantêm o turno atual. Estágio repete o da semana anterior.
   */
  function gerarTrabalho(semana, anterior, escalas, equipe, rank, cfg, opts) {
    opts = opts || {};
    const R = (rank && rank.porId) || {}, fixos = opts.fixos || {}, atual = opts.atual || {};
    const hist = historico(escalas, semana, 4), ant = (anterior && anterior.turnos) || {}, out = {};
    const P = porId(equipe), sorte = rng('trabalho|' + semana);
    const EQ = equipesSabado(equipe, escalas, cfg), folga = equipeFolga(semana, cfg);
    ['mesa', 'triagem', 'estagio'].forEach((fn) => {
      const doGrupo = (p) => (p.funcao || 'mesa') === fn;
      const gente = ativos(equipe, semana).filter(doGrupo);
      const livres = gente.filter((p) => !(fixos[p.id] && atual[p.id]));
      gente.filter((p) => fixos[p.id] && atual[p.id]).forEach((p) => { out[p.id] = copia(atual[p.id]); });
      if (fn === 'estagio') { livres.forEach((p) => { out[p.id] = copia(ant[p.id] || {u: '', s: ''}); }); return; }
      // pacotes: os turnos da semana anterior desta função (sem os que ficaram fixos)
      let pac = Object.keys(ant).filter((id) => P[id] && doGrupo(P[id]) && (turno(ant[id].u) || turno(ant[id].s))).map((id) => copia(ant[id]));
      gente.filter((p) => fixos[p.id] && atual[p.id]).forEach((p) => {
        const k = pac.findIndex((x) => chave(x) === chave(atual[p.id])); if (k >= 0) pac.splice(k, 1);
      });
      const maisComum = () => {
        const n = {}; pac.forEach((x) => { n[chave(x)] = (n[chave(x)] || 0) + 1; });
        const k = Object.keys(n).sort((x, y) => n[y] - n[x] || (x < y ? -1 : 1))[0];
        return pac.findIndex((x) => chave(x) === k);
      };
      if (!livres.length) return;
      // Sábado por equipes: quem é da equipe de folga recebe turno sem sábado; os demais, turno com sábado.
      // Sem equipe conhecida para ninguém do grupo, vale o rodízio simples de antes.
      const temEq = livres.some((p) => EQ[p.id] && EQ[p.id].eq);
      const folgam = temEq ? livres.filter((p) => EQ[p.id] && EQ[p.id].eq === folga) : [];
      const trabalham = temEq ? livres.filter((p) => folgam.indexOf(p) < 0) : livres;
      const comum = (lst) => { const n = {}; lst.forEach((x) => { n[chave(x)] = (n[chave(x)] || 0) + 1; }); const k = Object.keys(n).sort((x, y) => n[y] - n[x] || (x < y ? -1 : 1))[0]; return lst.findIndex((x) => chave(x) === k); };
      const ajustar = (lst, n, criar) => { lst = lst.slice(); while (lst.length > n) lst.splice(comum(lst), 1); while (lst.length < n) lst.push(lst.length ? copia(lst[comum(lst)]) : criar()); return lst; };
      let pF, pS;
      if (temEq) {
        const semSab = pac.filter((x) => !turno(x.s)), comSab = pac.filter((x) => turno(x.s));
        const sabComum = comSab.length ? comSab[comum(comSab)].s : '09:00-13:00';
        pF = ajustar(semSab, folgam.length, () => ({u: comSab.length ? comSab[comum(comSab)].u : '09:00-18:00', s: ''}));
        pS = ajustar(comSab, trabalham.length, () => ({u: semSab.length ? semSab[comum(semSab)].u : '09:00-18:00', s: sabComum}));
        pac = pF.concat(pS);
      } else {
        while (pac.length > livres.length && pac.length) pac.splice(maisComum(), 1);
        while (pac.length < livres.length) pac.push(pac.length ? copia(pac[maisComum()]) : {u: '', s: ''});
      }
      const ordemP = folgam.concat(trabalham), nF = folgam.length;
      livres.length = 0; ordemP.forEach((p) => livres.push(p));
      const n = livres.length, mesmoBloco = (i, j) => (i < nF) === (j < nF);
      const perf = (esc) => { // rápidos espalhados: cada grupo de entrada com índice médio perto de 1
        let c = 0; const ent = {}, sab = {};
        esc.forEach((k, i) => {
          const p = livres[i], r = R[p.id], u = turno(pac[k].u), s = turno(pac[k].s), v = r && r.nivel ? r.i : 1;
          if (p.novata) return;
          if (u) (ent[u.ini] = ent[u.ini] || []).push(v);
          if (s) (sab[s.ini] = sab[s.ini] || []).push(v);
        });
        [ent, sab].forEach((gr) => Object.keys(gr).forEach((k) => { const v = gr[k]; if (v.length > 1) { const m = v.reduce((a, b) => a + b, 0) / v.length; c += 25 * v.length * (m - 1) * (m - 1); } }));
        return c;
      };
      const custo = (esc) => {
        let c = 0;
        esc.forEach((k, i) => {
          const p = livres[i], tot = (hist[p.id] || 0) + carga(pac[k]);
          c += tot * tot;
          if (chave(pac[k]) === chave(ant[p.id])) c += 4; // rodízio: evita repetir a mesma semana
        });
        return c + perf(esc);
      };
      let melhor = null, melhorC = Infinity;
      for (let rodada = 0; rodada < 25; rodada++) {
        const a1 = Array.from({length: nF}, (x, i) => i).sort(() => sorte() - 0.5), a2 = Array.from({length: n - nF}, (x, i) => i + nF).sort(() => sorte() - 0.5);
        const esc = a1.concat(a2);
        let c = custo(esc);
        for (let it = 0; it < 60 * n; it++) {
          const i = Math.floor(sorte() * n), j = Math.floor(sorte() * n); if (i === j || !mesmoBloco(i, j)) continue;
          const t = esc[i]; esc[i] = esc[j]; esc[j] = t;
          const c2 = custo(esc);
          if (c2 <= c) c = c2; else { esc[j] = esc[i]; esc[i] = t; }
        }
        if (c < melhorC) { melhorC = c; melhor = esc.slice(); }
      }
      livres.forEach((p, i) => { out[p.id] = copia(pac[melhor[i]]); });
    });
    return out;
  }
  function copia(t) { return {u: textoTurno(t && t.u), s: textoTurno(t && t.s)}; }

  /* ---------- troca entre duas pessoas da mesma função ---------- */
  function podeTrocar(escala, equipe, a, b) {
    const P = porId(equipe), pa = P[a], pb = P[b];
    if (!pa || !pb || a === b) return 'Escolha duas pessoas diferentes.';
    if ((pa.funcao || 'mesa') !== (pb.funcao || 'mesa')) return 'Só dá para trocar entre pessoas da mesma função (mesa com mesa, triagem com triagem).';
    if (deFerias(pa, escala.semana) || deFerias(pb, escala.semana)) return 'Uma das pessoas está de férias nesta semana.';
    return '';
  }
  function trocar(escala, a, b, parte) {
    const e = JSON.parse(JSON.stringify(escala));
    e.turnos = e.turnos || {}; e.almoco = e.almoco || {};
    const ta = e.turnos[a] || {u: '', s: ''}, tb = e.turnos[b] || {u: '', s: ''};
    if (parte !== 'sabado') { const u = ta.u; ta.u = tb.u; tb.u = u; const x = e.almoco[a]; e.almoco[a] = e.almoco[b]; e.almoco[b] = x; }
    if (parte !== 'semana') { const s = ta.s; ta.s = tb.s; tb.s = s; }
    e.turnos[a] = ta; e.turnos[b] = tb;
    ['almoco'].forEach((k) => Object.keys(e[k]).forEach((id) => { if (!e[k][id]) delete e[k][id]; }));
    return e;
  }

  /* ---------- texto para o grupo ---------- */
  function textoGrupo(escala, equipe) {
    const P = porId(equipe), nome = (id) => (P[id] ? P[id].nome : id), dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
    const linhas = ['*Escala da semana ' + dm(escala.semana) + ' a ' + dm(somaDias(escala.semana, 5)) + '*'];
    const bloco = (titulo, campo) => {
      const g = {};
      Object.keys(escala.turnos || {}).forEach((id) => { const t = textoTurno(escala.turnos[id][campo]); if (t && P[id]) (g[t] = g[t] || []).push(nome(id)); });
      const ks = Object.keys(g).sort();
      if (!ks.length) return;
      linhas.push('', '*' + titulo + '*');
      ks.forEach((k) => linhas.push(curto(k) + ': ' + g[k].sort((x, y) => x.localeCompare(y, 'pt-BR')).join(', ')));
    };
    bloco('Segunda a sexta', 'u'); bloco('Sábado', 's');
    const al = {}; Object.keys(escala.almoco || {}).forEach((id) => { if (P[id]) (al[escala.almoco[id]] = al[escala.almoco[id]] || []).push(id); });
    const ks = Object.keys(al).sort();
    if (ks.length) {
      linhas.push('', '*Almoço (segunda a sexta)*');
      ks.forEach((k) => linhas.push(k + ' — ' + al[k].map(nome).join(', ')));
    }
    const DS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'], dias = Object.keys(escala.dias || {}).sort();
    if (dias.length) {
      linhas.push('', '*Ajustes por dia*');
      dias.forEach((d) => Object.keys(escala.dias[d]).forEach((id) => {
        const v = escala.dias[d][id], k = Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(escala.semana + 'T12:00:00Z')) / 864e5);
        linhas.push(DS[k] + ' ' + dm(d) + ' — ' + nome(id) + ': ' + (turno(v.t) ? curto(v.t) + (v.a ? ', almoço ' + v.a : '') : 'não trabalha'));
      }));
    }
    (equipe || []).forEach((p) => {
      const t = escala.turnos && escala.turnos[p.id]; if (!t || !turno(t.u) || deFerias(p, escala.semana)) return;
      const fora = [0, 1, 2, 3, 4].map((k) => somaDias(escala.semana, k)).filter((d) => emFerias(p, d));
      if (fora.length) linhas.push(p.nome + ': de férias até ' + dm(fora[fora.length - 1]) + (fora[0] > escala.semana ? '' : ', entra ' + DS[fora.length].toLowerCase()) + '.');
    });
    (equipe || []).forEach((p) => { if (p.obs && escala.turnos && escala.turnos[p.id] && turno(escala.turnos[p.id].u) && p.funcao === 'estagio') linhas.push(p.nome + ': ' + p.obs); });
    return linhas.join('\n');
  }

  return {PADRAO: PADRAO, config: config, min: min, hm: hm, turno: turno, textoTurno: textoTurno, curto: curto, somaDias: somaDias, segunda: segunda,
    deFerias: deFerias, emFerias: emFerias, turnosDoDia: turnosDoDia, ativos: ativos, porId: porId, norm: norm, ranking: ranking, rapido: rapido, precisaAlmoco: precisaAlmoco, opcoesAlmoco: opcoesAlmoco,
    cobertura: cobertura, gerarAlmoco: gerarAlmoco, coberturaNovatas: coberturaNovatas, validar: validar, carga: carga, historico: historico,
    gerarTrabalho: gerarTrabalho, podeTrocar: podeTrocar, trocar: trocar, textoGrupo: textoGrupo, FAIXAS: FAIXAS.map(hm), equipeFolga: equipeFolga, equipesSabado: equipesSabado, letrasEquipes: letrasEquipes};
});
