// Configuração do painel. Nada aqui é segredo: quem protege os dados é o login (usuário e senha)
// verificado pelo servidor no Apps Script.
window.PAINEL = {
  // Endereço do aplicativo da web do Apps Script (Implantar > Nova implantação > Aplicativo da Web).
  // Termina em /exec. Ex.: 'https://script.google.com/macros/s/AKfy.../exec'
  API_URL: '/api',
  // Horários de pico (ninguém sai para almoço) e feriados fora das médias.
  PICOS: ['11:00', '11:30', '15:00'],
  EXCLUIR: ['2026-12-08'],
  // De quantos em quantos segundos a página confere se há dados novos.
  ATUALIZAR_SEG: 30,
};
