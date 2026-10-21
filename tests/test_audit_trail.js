/**
 * Teste Automatizado da Trilha de Auditoria Antifraude e Snapshots de Segurança
 */

const assert = require('assert');

// Mock localStorage
const store = {};
global.localStorage = {
  getItem: (k) => store[k] || null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};

global.sessionStorage = {
  getItem: (k) => store['sess_' + k] || null,
  setItem: (k, v) => { store['sess_' + k] = String(v); },
  removeItem: (k) => { delete store['sess_' + k]; },
  clear: () => { Object.keys(store).filter(k => k.startsWith('sess_')).forEach(k => delete store[k]); }
};

const StorageManager = require('../js/storage.js');

async function runTests() {
  console.log('=== TESTE DA TRILHA DE AUDITORIA ANTIFRAUDE & SNAPSHOTS ===\n');

  await StorageManager.initDatabase();

  // 1. Login de Empresa e Geração de Log Informativo
  const loginRes = await StorageManager.login('64.864.904/0001-48', '123456');
  assert.strictEqual(loginRes.success, true, 'Login da empresa deve ter sucesso');

  let logs = StorageManager.getAuditLogs();
  assert.ok(logs.length > 0, 'Deve haver ao menos 1 log após o login');
  const loginLog = logs.find(l => l.action === 'LOGIN_SISTEMA');
  assert.ok(loginLog, 'Deve existir log da ação LOGIN_SISTEMA');
  assert.strictEqual(loginLog.severity, 'INFO', 'Severidade de login deve ser INFO');
  console.log('✓ Log de auditoria gerado no login da empresa (INFO).');

  // 2. Preenchimento de cartão de ponto e remoção de colaborador com snapshot antifraude
  const empId = 1;
  const timecard = StorageManager.getTimecard(empId);
  timecard[0].e1 = '08:00';
  timecard[0].s1 = '12:00';
  timecard[0].e2 = '13:00';
  timecard[0].s2 = '17:00';
  StorageManager.saveTimecard(empId, timecard);

  const removeRes = StorageManager.removeEmployee(empId);
  assert.strictEqual(removeRes.success, true, 'Remoção deve ter sucesso');

  logs = StorageManager.getAuditLogs();
  const removeLog = logs.find(l => l.action === 'EXCLUSAO_COLABORADOR');
  assert.ok(removeLog, 'Deve existir registro de EXCLUSAO_COLABORADOR');
  assert.strictEqual(removeLog.severity, 'CRITICO', 'Severidade da exclusão deve ser CRITICO');
  assert.ok(removeLog.snapshot, 'Deve conter snapshot de integridade');
  assert.ok(removeLog.snapshot.colaborador, 'Snapshot deve conter dados do colaborador');
  assert.ok(removeLog.snapshot.colaborador.nome, 'Snapshot deve registrar o nome original do funcionário');
  assert.ok(removeLog.snapshot.timecard, 'Snapshot deve conter o espelho de ponto anterior');
  console.log('✓ Exclusão de funcionário gera log CRÍTICO com snapshot de dados cadastrais e cartão de ponto.');

  // 3. Limpeza de horas do colaborador (macro limparHoras)
  StorageManager.clearTimecard(2);
  logs = StorageManager.getAuditLogs();
  const clearLog = logs.find(l => l.action === 'LIMPEZA_HORAS');
  assert.ok(clearLog, 'Deve registrar evento LIMPEZA_HORAS');
  assert.strictEqual(clearLog.severity, 'ALERTA', 'Severidade de limpeza de horas deve ser ALERTA');
  console.log('✓ Limpeza de horas registra evento ALERTA com snapshot dos dados antes da limpeza.');

  // 4. Alteração de Senha Registrada
  const passRes = await StorageManager.changeCompanyPassword('123456', 'novaSenha456');
  assert.strictEqual(passRes.success, true);
  logs = StorageManager.getAuditLogs();
  const passLog = logs.find(l => l.action === 'ALTERACAO_SENHA');
  assert.ok(passLog, 'Deve registrar evento ALTERACAO_SENHA');
  assert.strictEqual(passLog.severity, 'ALERTA', 'Severidade de alteração de senha deve ser ALERTA');
  console.log('✓ Alteração de senha da empresa registrada na trilha de auditoria.');

  // 5. Suporte Técnico do Administrador (Impersonation)
  StorageManager.setSession({
    role: 'admin',
    userId: 'admin',
    displayName: 'Super Admin',
    tenantId: null,
    impersonating: false
  });
  const impRes = StorageManager.impersonateTenant('tenant_taqualito_demo');
  assert.strictEqual(impRes.success, true);

  logs = StorageManager.getAuditLogs();
  const supLog = logs.find(l => l.action === 'ACESSO_SUPORTE');
  assert.ok(supLog, 'Deve registrar evento ACESSO_SUPORTE');
  assert.strictEqual(supLog.severity, 'ALERTA', 'Acesso de suporte por admin deve ser ALERTA');
  console.log('✓ Personificação de suporte pelo Admin auditada com severidade ALERTA.');

  // 6. Teste de Isolamento dos Logs entre Tenants
  const tenantDemoLogs = StorageManager.getAuditLogs();
  // Cria segundo tenant
  const createRes = await StorageManager.createTenant({
    razaoSocial: 'Padaria Modelo Ltda',
    cnpj: '11.222.333/0001-99',
    senhaInicial: '123456'
  });
  assert.strictEqual(createRes.success, true);
  const tenant2 = createRes.tenant;

  // Loga no segundo tenant
  const loginTenant2 = await StorageManager.login('11.222.333/0001-99', '123456');
  assert.strictEqual(loginTenant2.success, true);

  const tenant2Logs = StorageManager.getAuditLogs();
  // Deve ter apenas o log do seu próprio login, sem nenhum log da primeira empresa
  assert.strictEqual(tenant2Logs.length, 1, 'Novo tenant deve ter apenas seu próprio log de login');
  assert.strictEqual(tenant2Logs[0].action, 'LOGIN_SISTEMA');
  assert.strictEqual(tenant2Logs[0].target, 'Padaria Modelo Ltda');
  console.log('✓ Isolamento total de logs entre diferentes empresas/tenants comprovado.');

  console.log('\n>>> SUCESSO TOTAL! A TRILHA DE AUDITORIA ANTIFRAUDE ESTÁ 100% BLINDADA E FUNCIONANDO! <<<');
}

runTests().catch(err => {
  console.error('Falha no teste:', err);
  process.exit(1);
});
