/* Aba "Ajustes" (gestão): metas de TMA/TME, regras de almoço e de nível, picos, feriados e equipe. */
(function () {
  'use strict';
  const P = window.Painel, M = window.Motor, E = P.E, el = P.el, $ = P.$;
  const FUNC = {mesa: 'Mesa', triagem: 'Triagem', estagio: 'Estágio'};
  let rasc = null, sujo = false; // cópia da equipe em edição

  const campo = (rot, inp, dica) => el('label', {class: 'fld'}, rot, inp, dica ? el('span', {class: 'mut', style: 'font-size:12px'}, dica) : '');
  const numero = (v, passo, minv, maxv) => el('input', {class: 'in num', type: 'number', step: passo || 'any', min: minv, max: maxv, value: v});
  const hora = (v) => el('input', {class: 'in num', type: 'time', step: 1800, value: v});
  const listaHoras = (v) => el('input', {class: 'in num', value: v.join(', '), placeholder: '11:30, 15:00'});
  const lerHoras = (s) => s.split(/[\s,;]+/).filter(Boolean).map((h) => M.hm(M.min(h.length <= 2 ? h + ':00' : h) || 0)).filter((h) => h !== '00:00');

  function desenhar(base) {
    if (E.view !== 'ajustes') return;
    const c = base || E.cfg, box = $('#aj-corpo');
    const i = {
      tma: numero(c.metaTMA, 0.1, 1, 60), tme: numero(c.metaTME, 0.1, 1, 60),
      picos: listaHoras(c.picos), fer: el('textarea', {class: 'in num', rows: 2, placeholder: '2026-12-25, 2027-01-01'}),
      dur: numero(c.almoco.duracao, 15, 15, 120), ini: hora(c.almoco.inicio), fim: hora(c.almoco.fim),
      minH: numero(c.almoco.minHoras, 0.5, 0, 8), maxH: numero(c.almoco.maxHoras, 0.5, 0, 8), proib: listaHoras(c.almoco.proibidos),
      tmin: numero(c.almoco.turnoMinimo, 0.5, 0, 12), rap: numero(c.almoco.maxRapidos, 1, 1, 20), junt: numero(c.almoco.maxJuntos, 1, 1, 20),
      neq: numero(c.sabado.equipes, 1, 2, 6), fsab: el('input', {class: 'in num', type: 'date', value: M.somaDias(M.segunda(c.sabado.folga.semana), 5)}),
      feq: el('select', {class: 'in'}, ...'ABCDEF'.split('').map((l) => el('option', {value: l}, 'Equipe ' + l))),
      cortes: c.nivel.cortes.map((x) => numero(x, 0.01, 0.1, 5)), minAt: numero(c.nivel.minAtendimentos, 10, 0, 5000), dias: numero(c.nivel.dias, 1, 7, 365),
      alAt: numero(c.alertas.atendimento, 1, 1, 120), alEs: numero(c.alertas.espera, 1, 1, 120), alCr: numero(c.alertas.critico, 1, 1, 180),
    };
    i.fer.value = c.feriados.join(', '); i.feq.value = c.sabado.folga.equipe;
    const salvar = el('button', {class: 'btn pri'}, 'Salvar parâmetros');
    salvar.onclick = async () => {
      const cfg = {metaTMA: Number(i.tma.value), metaTME: Number(i.tme.value), picos: lerHoras(i.picos.value),
        feriados: i.fer.value.split(/[\s,;]+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort(),
        almoco: {duracao: Number(i.dur.value), inicio: i.ini.value, fim: i.fim.value, minHoras: Number(i.minH.value), maxHoras: Number(i.maxH.value),
          proibidos: lerHoras(i.proib.value), turnoMinimo: Number(i.tmin.value), maxRapidos: Number(i.rap.value), maxJuntos: Number(i.junt.value)},
        sabado: {equipes: Number(i.neq.value), folga: {semana: i.fsab.value ? M.segunda(i.fsab.value) : c.sabado.folga.semana, equipe: i.feq.value}},
        nivel: {cortes: i.cortes.map((x) => Number(x.value)), minAtendimentos: Number(i.minAt.value), dias: Number(i.dias.value)},
        alertas: {atendimento: Number(i.alAt.value), espera: Number(i.alEs.value), critico: Number(i.alCr.value)}};
      if (cfg.alertas.critico <= cfg.alertas.espera) { P.toast('O alerta crítico precisa ser maior que o alerta de espera.', true); return; }
      salvar.disabled = true;
      try { const r = await P.api('config_salvar', {cfg: cfg}); E.cfg = M.config(r.cfg); P.toast('Parâmetros salvos. Metas e regras já valem no painel inteiro.'); desenhar(); }
      catch (e) { if (e.codigo !== 'sessao') P.toast(e.message, true); }
      finally { salvar.disabled = false; }
    };
    const padrao = el('button', {class: 'btn'}, 'Voltar ao padrão');
    padrao.onclick = async () => {
      if (!await P.confirmar('Voltar ao padrão?', el('p', {}, 'Metas TMA 8,5 e TME 7, alertas ao vivo em 15/15/30 min, almoço de 60 min entre 12:00 e 14:30, 3h a 4h depois da entrada, sem sair às 11:30 e 15:00. Ainda é preciso clicar em Salvar.'), 'Preencher')) return;
      desenhar(M.config({})); P.toast('Valores padrão preenchidos. Clique em Salvar parâmetros para gravar.');
    };
    if (!rasc || !sujo) rasc = JSON.parse(JSON.stringify(E.equipe));
    box.replaceChildren(
      el('div', {class: 'grid2'},
        el('div', {class: 'card'}, el('h2', {}, 'Metas'), el('p', {class: 'mut sm'}, 'Valem para os indicadores, gráficos e a tabela de atendentes. Dentro da meta aparece em verde; acima dela, em vermelho (no gráfico de TME, em laranja).'),
          el('div', {class: 'form'}, campo('TMA · tempo médio de atendimento (min)', i.tma), campo('TME · tempo médio de espera (min)', i.tme))),
        el('div', {class: 'card'}, el('h2', {}, 'Alertas ao vivo'), el('p', {class: 'mut sm'}, 'Notificações do navegador para a gestão, na aba Ao vivo. A espera crítica é o limite que nenhuma senha deve alcançar.'),
          el('div', {class: 'form'}, campo('Senha em atendimento há (min)', i.alAt), campo('Senha esperando há (min)', i.alEs), campo('Espera crítica (min)', i.alCr))),
        el('div', {class: 'card'}, el('h2', {}, 'Picos e feriados'),
          el('div', {class: 'frm'}, campo('Horários de pico (destacados nos gráficos)', i.picos, 'Meias horas separadas por vírgula.'),
            campo('Feriados e dias fora das médias', i.fer, 'Datas AAAA-MM-DD separadas por vírgula.')))),
      el('div', {class: 'grid2'},
        el('div', {class: 'card'}, el('h2', {}, 'Regras do almoço'), el('p', {class: 'mut sm'}, 'Usadas para gerar e conferir a escala de almoço. A duração de 60 min ainda precisa ser confirmada.'),
          el('div', {class: 'form'}, campo('Duração (min)', i.dur), campo('Janela: primeiro horário', i.ini), campo('Janela: último horário', i.fim),
            campo('Sai no mínimo quantas horas depois de entrar', i.minH), campo('No máximo', i.maxH), campo('Nunca sair às', i.proib),
            campo('Só tem almoço quem trabalha mais de (h)', i.tmin), campo('Máximo de rápidos (A/B) saindo juntos', i.rap),
            campo('Máximo da mesa saindo juntos', i.junt, 'Quantas pessoas da mesa podem começar o almoço no mesmo horário.'))),
        el('div', {class: 'card'}, el('h2', {}, 'Níveis A a E'), el('p', {class: 'mut sm'}, 'Índice = TMA da pessoa ÷ TMA da equipe, sem senhas fictícias. Só a gestão vê. Velocidade não é qualidade: serve só para a escala.'),
          el('div', {class: 'form'}, campo('A até', i.cortes[0]), campo('B até', i.cortes[1]), campo('C até', i.cortes[2]), campo('D até (acima = E)', i.cortes[3]),
            campo('Mínimo de atendimentos para ter nível', i.minAt), campo('Dias considerados', i.dias)))),
      el('div', {class: 'grid2'},
        el('div', {class: 'card'}, el('h2', {}, 'Sábados por equipe'), el('p', {class: 'mut sm'}, 'O quadro é dividido em equipes e, a cada sábado, uma delas folga, em rodízio. Quem folga no sábado fica com um turno de semana sem sábado. A equipe de cada pessoa fica na tabela Equipe, abaixo.'),
          el('div', {class: 'form'}, campo('Número de equipes', i.neq), campo('Sábado de referência', i.fsab), campo('Equipe que folgou nele', i.feq, 'Daí em diante, uma equipe por sábado: A, B, C, A...'))),
        el('div', {class: 'card'}, el('h2', {}, 'Próximas folgas de sábado'), el('ul', {class: 'avisos'}, ...[0, 1, 2, 3, 4, 5].map((k) => {
          const sem = M.somaDias(M.segunda(M.somaDias(P.hojeBA(), 1)), 7 * k), d = M.somaDias(sem, 5), l = M.equipeFolga(sem, c), EQ = M.equipesSabado(E.equipe, E.escalas, c);
          const nomes = E.equipe.filter((p) => p.ativo !== false && EQ[p.id] && EQ[p.id].eq === l).map((p) => p.nome);
          return el('li', {}, el('b', {class: 'num'}, d.slice(8, 10) + '/' + d.slice(5, 7)), el('span', {}, 'Equipe ' + l + (nomes.length ? ': ' + nomes.join(', ') : '')));
        })))),
      el('div', {class: 'acts', style: 'justify-content:flex-end'}, padrao, salvar),
      cardEquipe(), cardExportar());
  }

  /** Extração completa (com CPF e nome do cliente) para auditoria: baixa um CSV que abre no Excel ou no Google Planilhas. */
  function cardExportar() {
    const hoje = P.hojeBA(), de = el('input', {class: 'in num', type: 'date', value: M.somaDias(hoje, -6)}), ate = el('input', {class: 'in num', type: 'date', value: hoje});
    const b = el('button', {class: 'btn pri'}, 'Baixar planilha (CSV)');
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await P.api('exportar', {de: de.value, ate: ate.value});
        const q = (v) => { const t = String(v == null ? '' : v); return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
        const csv = '﻿' + [r.cab].concat(r.linhas).map((l) => l.map(q).join(';')).join('\r\n');
        const a = el('a', {href: URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'})), download: 'atendimentos_' + de.value + '_a_' + ate.value + '.csv'});
        document.body.append(a); a.click(); a.remove();
        P.toast(r.linhas.length + ' atendimentos baixados.');
      } catch (e) { P.toast(e.message, true); } finally { b.disabled = false; }
    };
    return el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'Atendimentos completos'),
      el('div', {class: 'mut sm'}, 'Todas as colunas do gestor, com CPF e nome do cliente, para cobrar pendências e auditar. Até 3 meses por vez. Guarde o arquivo em local seguro.'))),
      el('div', {class: 'row', style: 'display:flex;gap:12px;flex-wrap:wrap;align-items:end'}, campo('De', de), campo('Até', ate), b));
  }

  function cardEquipe() {
    const nomesGestor = Array.from(new Set(E.agente.map((r) => r.Agente))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const dl = el('datalist', {id: 'dl-gestor'}, ...nomesGestor.map((n) => el('option', {value: n})));
    const EQ = M.equipesSabado(E.equipe, E.escalas, E.cfg);
    const marca = () => { sujo = true; $('#eq-salvar').disabled = false; $('#eq-estado').textContent = 'Alterações não salvas'; };
    const linha = (p) => {
      const inp = (k, attrs) => { const n = el('input', Object.assign({class: 'in tin', value: p[k] || ''}, attrs || {})); n.oninput = () => { p[k] = n.value; marca(); }; return n; };
      const fn = el('select', {class: 'in tin'}, ...Object.keys(FUNC).map((k) => el('option', {value: k}, FUNC[k]))); fn.value = p.funcao || 'mesa';
      fn.onchange = () => { p.funcao = fn.value; marca(); };
      const inf = EQ[p.id] && EQ[p.id].origem === 'historico' ? EQ[p.id].eq : '';
      const sab = el('select', {class: 'in tin', style: 'min-width:92px', title: inf ? 'Sem escolha: vale a equipe ' + inf + ', pelo histórico das escalas.' : '', 'aria-label': 'Equipe do sábado'}, el('option', {value: ''}, inf ? inf + ' · hist.' : '—'), ...M.letrasEquipes(E.cfg).map((l) => el('option', {value: l}, l)));
      sab.value = p.equipeSab || ''; sab.onchange = () => { p.equipeSab = sab.value; marca(); };
      const nov = el('input', {type: 'checkbox', 'aria-label': 'Novata'}); nov.checked = !!p.novata;
      const acomp = el('select', {class: 'in tin', 'aria-label': 'Quem acompanha'}, el('option', {value: ''}, '—'), ...rasc.filter((x) => x.id !== p.id && !x.novata).map((x) => el('option', {value: x.id}, x.nome)));
      acomp.value = p.acompanha || ''; acomp.disabled = !p.novata;
      nov.onchange = () => { p.novata = nov.checked; acomp.disabled = !nov.checked; marca(); };
      acomp.onchange = () => { p.acompanha = acomp.value; marca(); };
      const niv = el('select', {class: 'in tin', 'aria-label': 'Nível fixo', title: 'Vazio: o nível sai do TMA. Escolhido: vale este nível.'}, el('option', {value: ''}, 'auto'), ...'ABCDE'.split('').map((l) => el('option', {value: l}, l)));
      niv.value = p.nivelFixo || ''; niv.onchange = () => { p.nivelFixo = niv.value; marca(); };
      const f = (p.ferias || [])[0] || {};
      const fde = el('input', {class: 'in tin num', type: 'date', value: f.de || '', 'aria-label': 'Férias: de'}), fate = el('input', {class: 'in tin num', type: 'date', value: f.ate || '', 'aria-label': 'Férias: até'});
      const fer = () => { p.ferias = fde.value && fate.value ? [{de: fde.value, ate: fate.value}] : []; marca(); };
      fde.onchange = fer; fate.onchange = fer;
      const at = el('button', {class: 'sw', role: 'switch', 'aria-checked': String(p.ativo !== false), 'aria-label': 'Ativo'});
      at.onclick = () => { p.ativo = p.ativo === false; at.setAttribute('aria-checked', String(p.ativo)); marca(); };
      const del = el('button', {class: 'btn sm bad', title: 'Remover da equipe'}, '✕');
      del.onclick = async () => { if (await P.confirmar('Remover ' + (p.nome || 'esta pessoa') + '?', el('p', {}, 'Some da equipe e das próximas escalas. As escalas antigas continuam como estão. Para afastamento temporário, use Férias ou desligue Ativo.'), 'Remover')) { rasc = rasc.filter((x) => x !== p); marca(); desenharTabela(); } };
      return el('tr', {}, el('td', {}, inp('nome', {'aria-label': 'Nome', style: 'min-width:110px'})), el('td', {}, inp('gestor', {list: 'dl-gestor', placeholder: 'como aparece no gestor', 'aria-label': 'Nome no gestor', style: 'min-width:220px'})),
        el('td', {}, fn), el('td', {}, sab), el('td', {style: 'text-align:center'}, nov), el('td', {}, acomp), el('td', {}, niv), el('td', {}, el('div', {style: 'display:flex;gap:4px'}, fde, fate)),
        el('td', {}, inp('obs', {placeholder: 'observação', 'aria-label': 'Observação'})), el('td', {}, at), el('td', {}, del));
    };
    const tb = el('tbody');
    function desenharTabela() { tb.replaceChildren(...rasc.map(linha)); }
    desenharTabela();
    const add = el('button', {class: 'btn'}, '+ Pessoa');
    add.onclick = () => {
      let n = 1, id; do { id = 'pessoa-' + n++; } while (rasc.some((x) => x.id === id));
      rasc.push({id: id, nome: '', gestor: '', funcao: 'mesa', ativo: true, ferias: []}); marca(); desenharTabela();
      const ins = tb.querySelectorAll('tr:last-child input'); if (ins[0]) ins[0].focus();
    };
    const salvar = el('button', {class: 'btn pri', id: 'eq-salvar', disabled: 'disabled'}, 'Salvar equipe');
    salvar.onclick = async () => {
      rasc.forEach((p) => { if (/^pessoa-\d+$/.test(p.id) && p.nome) p.id = M.norm(p.nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || p.id; });
      if (rasc.some((p) => !p.nome.trim())) { P.toast('Toda pessoa precisa de nome.', true); return; }
      salvar.disabled = true;
      try { const r = await P.api('equipe_salvar', {equipe: rasc}); E.equipe = r.equipe; sujo = false; rasc = null; P.toast('Equipe salva.'); desenhar(); }
      catch (e) { salvar.disabled = false; if (e.codigo !== 'sessao') P.toast(e.message, true); }
    };
    return el('div', {class: 'card'}, el('div', {class: 'hd'}, el('div', {}, el('h2', {}, 'Equipe'),
      el('div', {class: 'mut sm'}, '"Nome no gestor" liga a pessoa ao TMA e ao nível. Sábado: a equipe da pessoa no rodízio de folgas (sem escolha, vale a que o histórico mostra). Novata não conta como lugar na mesa.')),
      el('div', {class: 'acts'}, el('span', {class: 'mut sm', id: 'eq-estado'}, sujo ? 'Alterações não salvas' : ''), add, salvar)),
      dl, el('div', {class: 'twrap'}, el('table', {class: 'esc'}, el('thead', {}, el('tr', {}, ...['Nome', 'Nome no gestor', 'Função', 'Sábado', 'Novata', 'Acompanhada por', 'Nível', 'Férias (de · até)', 'Obs.', 'Ativo', ''].map((t) => el('th', {}, t)))), tb)));
  }

  // Desenha ao entrar na aba; a atualização automática não apaga o que está sendo digitado.
  let ultimaEntrada = 0;
  P.VIEWS.ajustes = (animar, entrou) => { if (entrou !== ultimaEntrada || !$('#aj-corpo').firstChild) { ultimaEntrada = entrou; desenhar(); } };
})();
