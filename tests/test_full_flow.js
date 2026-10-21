/**
 * Teste End-to-End da Camada de Autenticação, Multi-Tenancy e Painel Admin
 */

// Mock de localStorage no ambiente Node
const store = {};
global.localStorage = {
  getItem: (key) => store[key] || null,
  setItem: (key, val) => { store[key] = String(val); },
  removeItem: (key) => { delete store[key]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};

// Carrega os módulos
require('../js/data.js');
require('../js/engine.js');
const StorageManager = require('../js/storage.js');

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FALHA: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ ${message}`);
  }
}

async function runTests() {
  console.log('=== TESTE DE FLUXO COMPLETO DO SAAS ===\n');

  // 1. Inicialização do sistema
  await StorageManager.initSaaS();
  assert(StorageManager.getTenants().length >= 1, 'Tenant demo criado na inicialização.');

  // 2. Login como Admin com senha padrão
  let loginAdmin = await StorageManager.login('admin', 'admin123');
  assert(loginAdmin.success === true && loginAdmin.role === 'admin', 'Login do admin bem-sucedido com senha inicial.');

  // 3. Alteração de Senha do Admin: tentativa com senha atual errada deve falhar
  let changeAdminFail = await StorageManager.changeAdminPassword('senha_errada', 'novaSenhaAdmin2026!');
  assert(changeAdminFail.success === false, 'Alteração de senha do admin com senha atual incorreta foi barrada.');

  // 4. Alteração de Senha do Admin com sucesso
  let changeAdminOk = await StorageManager.changeAdminPassword('admin123', 'novaSenhaAdmin2026!');
  assert(changeAdminOk.success === true, 'Senha do admin alterada com sucesso.');

  // 5. Testar login do admin com senha antiga (deve falhar) e nova (deve passar)
  StorageManager.logout();
  let loginOldAdmin = await StorageManager.login('admin', 'admin123');
  assert(loginOldAdmin.success === false, 'Login do admin com senha antiga foi rejeitado.');

  let loginNewAdmin = await StorageManager.login('admin', 'novaSenhaAdmin2026!');
  assert(loginNewAdmin.success === true, 'Login do admin com nova senha aprovado.');

  // 6. Admin cadastra nova empresa cliente
  let newTenantRes = await StorageManager.createTenant({
    razaoSocial: 'Padaria & Confeitaria Estrela do Sul LTDA',
    cnpj: '12.345.678/0001-90',
    email: 'financeiro@estreladosul.com.br',
    senha: 'padaria@senha123',
    plano: 'Profissional',
    valorMensal: 'R$ 189,00',
    status: 'ativo'
  });
  assert(newTenantRes.success === true, 'Nova empresa cadastrada com sucesso pelo admin.');
  const newTenantId = newTenantRes.tenant.id;

  // 7. Testar login da nova empresa por CNPJ com máscara, sem máscara, por Razão Social e por E-mail
  StorageManager.logout();

  let loginCnpjComMascara = await StorageManager.login('12.345.678/0001-90', 'padaria@senha123');
  assert(loginCnpjComMascara.success === true && loginCnpjComMascara.session.tenantId === newTenantId, 'Empresa logou com CNPJ com pontuação.');

  StorageManager.logout();
  let loginCnpjSemMascara = await StorageManager.login('12345678000190', 'padaria@senha123');
  assert(loginCnpjSemMascara.success === true && loginCnpjSemMascara.session.tenantId === newTenantId, 'Empresa logou com CNPJ apenas números.');

  StorageManager.logout();
  let loginPorRazao = await StorageManager.login('Padaria & Confeitaria Estrela do Sul LTDA', 'padaria@senha123');
  assert(loginPorRazao.success === true && loginPorRazao.session.tenantId === newTenantId, 'Empresa logou pelo nome da Razão Social.');

  StorageManager.logout();
  let loginPorEmail = await StorageManager.login('financeiro@estreladosul.com.br', 'padaria@senha123');
  assert(loginPorEmail.success === true && loginPorEmail.session.tenantId === newTenantId, 'Empresa logou pelo E-mail cadastrado.');

  // 8. Empresa altera sua própria senha
  let changeCompFail = await StorageManager.changeCompanyPassword('senha_errada', 'padariaNova2026');
  assert(changeCompFail.success === false, 'Tentativa de alteração de senha da empresa com senha atual errada foi bloqueada.');

  let changeCompOk = await StorageManager.changeCompanyPassword('padaria@senha123', 'padariaNova2026');
  assert(changeCompOk.success === true, 'Empresa alterou sua senha com sucesso.');

  // 9. Bloqueio de acesso pelo admin
  StorageManager.logout();
  await StorageManager.login('admin', 'novaSenhaAdmin2026!');
  StorageManager.updateTenant(newTenantId, { status: 'bloqueado' });

  // Empresa tenta logar enquanto bloqueada
  StorageManager.logout();
  let loginBloqueado = await StorageManager.login('12.345.678/0001-90', 'padariaNova2026');
  assert(loginBloqueado.success === false && loginBloqueado.error.includes('bloqueado'), 'Empresa bloqueada tem o acesso impedido.');

  // 10. Admin usa modo de suporte (impersonation)
  await StorageManager.login('admin', 'novaSenhaAdmin2026!');
  let impRes = StorageManager.impersonateTenant(newTenantId);
  assert(impRes.success === true, 'Admin entrou em modo de suporte (impersonação) para a empresa.');
  assert(StorageManager.isImpersonating() === true, 'Flag de impersonação ativada.');

  // Admin sai do modo de suporte
  StorageManager.exitImpersonation();
  assert(StorageManager.isImpersonating() === false, 'Admin saiu da impersonação e voltou ao perfil admin pleno.');

  console.log('\n>>> SUCESSO ABSOLUTO! TODOS OS REQUISITOS FORAM TESTADOS E VALIDADOS! <<<');
}

runTests();
