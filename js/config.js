/**
 * Configuração da API do PontoGestão SaaS
 * API_BASE_URL: Vazio para usar a mesma origem (quando o site é servido pelo backend Node).
 * Ou URL completa (ex: 'http://192.168.1.100:3000' ou 'https://app.seudominio.com.br') quando rodando em outro host.
 */
const CONFIG = {
  API_BASE_URL: (typeof window !== 'undefined' && window.PONTO_API_URL) ? window.PONTO_API_URL : ''
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONFIG;
}
