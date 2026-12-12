// Configuração do painel. Nada aqui é segredo: quem protege os dados é o login (usuário e senha)
// verificado pelo servidor no Apps Script.
window.PAINEL = {
  // Endereço do aplicativo da web do Apps Script (Implantar > Nova implantação > Aplicativo da Web).
  // Termina em /exec. Ex.: 'https://script.google.com/macros/s/AKfy.../exec'
  API_URL: 'https://script.google.com/macros/s/AKfycbwZoUAA4EkPpBnaCTOQcuErm8CXdHxXg84tsbtbKvxgu3-K_q2KrldG8C1s5vXEklwutw/exec',
  // Horários de pico (ninguém sai para almoço) e feriados fora das médias.
  PICOS: ['11:00', '11:30', '15:00'],
  EXCLUIR: ['2026-12-08'],
  // De quantos em quantos segundos a página confere se há dados novos.
  ATUALIZAR_SEG: 30,
};
