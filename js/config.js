/**
 * Configuração da API do PontoGestão SaaS
 * - Mesma origem ('') quando servido diretamente pelo backend (ex: http://192.168.1.11:3000 ou pelo próprio túnel/domínio).
 * - Aponta automaticamente para o túnel HTTPS seguro do servidor-1 quando aberto pelo GitHub Pages (alaindaniel.github.io).
 */
const GITHUB_PAGES_API_URL = 'https://job-were-fossil-experts.trycloudflare.com';

function resolveApiBaseUrl() {
  if (typeof window === 'undefined') return '';
  if (window.PONTO_API_URL) return window.PONTO_API_URL;
  const host = (window.location && window.location.hostname) ? window.location.hostname.toLowerCase() : '';
  if (host.endsWith('.github.io')) {
    return GITHUB_PAGES_API_URL;
  }
  return '';
}

const CONFIG = {
  API_BASE_URL: resolveApiBaseUrl()
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONFIG;
}
