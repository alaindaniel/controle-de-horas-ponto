/**
 * Teste unitário para remoção de colaborador com liberação de slots e limpeza de ponto
 */

const store = {};
global.localStorage = {
  getItem: (key) => store[key] || null,
  setItem: (key, val) => { store[key] = String(val); },
  removeItem: (key) => { delete store[key]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};

require('../js/data.js');
require('../js/engine.js');
const StorageManager = require('../js/storage.js');

function assert(cond, msg) {
  if (!cond) {
    console.error('❌ FALHA:', msg);
    process.exit(1);
  } else {
    console.log('✓', msg);
  }
}

async function run() {
  console.log('=== TESTE DE REMOÇÃO DE COLABORADOR ===\n');

  await StorageManager.initDatabase();

  // 1. Obtém colaboradores iniciais
  let emps = StorageManager.getEmployees();
  assert(emps.length === 22, 'Total inicial de 22 colaboradores/slots.');
  assert(emps[0].nome === 'Josemildo Dantas da Costa', 'Slot 1 ocupado por Josemildo.');

  // Preenche algumas horas no cartão de ponto do Slot 1
  let timecard = StorageManager.getTimecard(1);
  timecard[0].entrada = '08:00';
  timecard[0].saida = '17:00';
  StorageManager.saveTimecard(1, timecard);
  assert(StorageManager.getTimecard(1)[0].entrada === '08:00', 'Horas gravadas no cartão de Josemildo.');

  // 2. Remove o colaborador do Slot 1
  const removeRes = StorageManager.removeEmployee(1);
  assert(removeRes.success === true, 'Remoção do colaborador concluída com sucesso.');
  assert(removeRes.removedName === 'Josemildo Dantas da Costa', 'Nome do colaborador retornado corretamente.');

  // 3. Verifica se o slot 1 foi liberado (nome vazio, inativo, mas slot permanece preservado de 1 a 22)
  emps = StorageManager.getEmployees();
  assert(emps.length === 22, 'Array continua com 22 slots.');
  assert(emps[0].id === 1 && emps[0].nome === '', 'Slot 1 agora está vazio e liberado.');
  assert(emps[0].ativo === false, 'Slot 1 marcado como inativo.');

  // 4. Verifica se o cartão de ponto do Slot 1 foi limpo
  const cleanCard = StorageManager.getTimecard(1);
  assert(cleanCard[0].entrada === '', 'Horas do cartão de ponto do Slot 1 foram limpas.');
  assert(cleanCard[0].evento === 'normal', 'Evento do dia restaurado para normal.');

  console.log('\n>>> SUCESSO! A REMOÇÃO E LIBERAÇÃO DE SLOTS FUNCIONAM COM PRECISÃO! <<<');
}

run();
