/* Movimento do painel: aplica os princípios de UX e animação (ver PRINCIPIOS-UX.md).
   Tudo aqui é progressivo: sem suporte ou com "reduzir movimento" ligado, a página funciona igual, só sem animar. */
(function () {
  'use strict';
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T = {rapido: 120, medio: 200, lento: 320};                       // tempo
  const MOLA = 'cubic-bezier(.34,1.56,.64,1)';                           // efeito elástico
  const SAIDA = 'cubic-bezier(.23,1,.32,1)', ENTRADA_ACEL = 'cubic-bezier(.4,0,1,1)';

  /* ---------- origem do toque: diálogos e menus nascem de onde a pessoa tocou ---------- */
  let toque = null;
  document.addEventListener('pointerdown', (ev) => { toque = {x: ev.clientX, y: ev.clientY, em: Date.now()}; }, true);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') toque = null; }, true);
  function origemEm(elm) {
    if (!toque || Date.now() - toque.em > 1500) { elm.style.transformOrigin = ''; return; }
    const r = elm.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, toque.x - r.left)), y = Math.max(0, Math.min(r.height, toque.y - r.top));
    elm.style.transformOrigin = x + 'px ' + y + 'px';
  }
  if (window.HTMLDialogElement) {
    const abrir = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function () { const r = abrir.apply(this, arguments); origemEm(this); return r; };
  }

  /* ---------- stagger + continuidade: ao trocar de aba, o conteúdo entra em cascata ---------- */
  function entrada(view) {
    if (!view || RM()) return;
    view.classList.remove('entra'); void view.offsetWidth; view.classList.add('entra');
    clearTimeout(view._entra); view._entra = setTimeout(() => view.classList.remove('entra'), 700);
  }
  /** Troca de aba com transição de página quando o navegador suporta (continuidade). */
  function trocar(fn) {
    if (RM() || !document.startViewTransition) { fn(); return; }
    document.startViewTransition(fn);
  }

  /* ---------- limiar de Doherty: resposta em menos de 400 ms; passou disso, mostra progresso ---------- */
  let pend = 0, tBarra = null;
  const barra = document.createElement('div');
  barra.id = 'progresso'; barra.setAttribute('aria-hidden', 'true');
  document.addEventListener('DOMContentLoaded', () => document.body.append(barra));
  function ocupado(d) {
    pend = Math.max(0, pend + d);
    if (pend > 0 && !tBarra && !barra.classList.contains('on')) tBarra = setTimeout(() => { tBarra = null; if (pend > 0) barra.classList.add('on'); }, 300);
    if (pend === 0) { clearTimeout(tBarra); tBarra = null; if (barra.classList.contains('on')) { barra.classList.add('fim'); setTimeout(() => barra.classList.remove('on', 'fim'), T.lento); } }
  }

  /* ---------- comprimir e esticar: a célula que recebeu algo "pousa" ---------- */
  function pousar(elms) {
    if (RM()) return;
    elms.forEach((e) => e && e.animate && e.animate(
      [{transform: 'scale(1.08, .9)'}, {transform: 'scale(.97, 1.04)', offset: .45}, {transform: 'scale(1)'}],
      {duration: T.lento + 60, easing: SAIDA}));
  }

  /* ---------- arcos: o que não pôde ser solto volta para o lugar fazendo uma curva ---------- */
  function voltar(fantasma, destino, fim) {
    if (RM() || !fantasma.animate) { fim(); return; }
    const a = fantasma.getBoundingClientRect(), b = destino.getBoundingClientRect();
    const dx = b.left - a.left, dy = b.top - a.top, meio = Math.min(-24, dy / 2 - 40);
    const an = fantasma.animate([
      {transform: 'translate(0,0) rotate(-2deg) scale(1.06)'},
      {transform: 'translate(' + dx / 2 + 'px,' + meio + 'px) rotate(-1deg) scale(1.03)', offset: .5},
      {transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(0) scale(1)'}], {duration: T.lento, easing: 'ease-in-out', fill: 'forwards'});
    an.onfinish = fim; an.oncancel = fim;
  }

  /* ---------- pico e fim: o momento importante (publicar) ganha um destaque curto ---------- */
  function comemorar(elm) {
    if (!elm) return;
    elm.classList.remove('festa'); void elm.offsetWidth; elm.classList.add('festa');
    setTimeout(() => elm.classList.remove('festa'), 1400);
  }

  /* ---------- ação secundária: um ✓ pequeno confirma o salvamento sem roubar a atenção ---------- */
  function confirmado(elm) {
    if (!elm) return;
    elm.classList.remove('ok-pop'); void elm.offsetWidth; elm.classList.add('ok-pop');
  }

  window.Movimento = {T, MOLA, SAIDA, ENTRADA_ACEL, RM, origemEm, entrada, trocar, ocupado, pousar, voltar, comemorar, confirmado};
})();
