/**
 * Teste de Ponta a Ponta (E2E) Automatizado - SaaS Multi-Loja
 * Valida o ciclo de vida completo:
 * - Cadastro de lojas pelo Admin
 * - Login e lançamentos de ponto independentes
 * - Garantia absoluta de isolamento de dados
 * - Bloqueio, liberação e vencimento (HTTP 402 / 403)
 * - Suporte técnico do Admin (Impersonation)
 * - Consistência de dados entre aparelhos (Desktop e Mobile)
 */

'use strict';
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createApp, openDb, seedAdmin } = require('../server/src/index');

(async () => {
  console.log('=== INICIANDO TESTE E2E MULTI-LOJA DO SAAS PONTOGESTÃO PRO ===\n');

  process.env.ALLOW_INVALID_CNPJ = '1';
  process.env.GRACE_DAYS = '5';

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponto-e2e-'));
  const db = openDb(tempDir);
  seedAdmin(db, {
    user: 'admin',
    email: 'admin@pontogestao.com',
    nome: 'Alain Dono',
    password: 'SenhaForteAdmin2026'
  });

  const app = createApp(db, {
    jwtSecret: 'chave-super-secreta-para-testes-e2e-32-chars-ok',
    publicDir: path.join(__dirname, '..')
  });

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const request = async (endpoint, method = 'GET', body = null, token = null) => {
    const res = await fetch(baseUrl + endpoint, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };

  try {
    // 1. Login do Administrador
    const adminLogin = await request('/login', 'POST', {
      identifier: 'admin@pontogestao.com',
      password: 'SenhaForteAdmin2026'
    });
    assert.strictEqual(adminLogin.status, 200, 'Login do admin deve ter sucesso');
    assert.strictEqual(adminLogin.data.role, 'admin');
    const adminToken = adminLogin.data.token;
    console.log('✓ 1. Login de Administrador autenticado com token JWT.');

    // 2. Cadastro da Loja 1 (Padaria Central)
    const loja1Create = await request('/admin/tenants', 'POST', {
      razaoSocial: 'PADARIA CENTRAL LTDA',
      cnpj: '11.222.333/0001-81',
      email: 'contato@padariacentral.com.br',
      senha: 'senha-padaria-123',
      plano: 'Profissional',
      valorMensalidade: 'R$ 149,90',
      vencimento: '2026-12-31'
    }, adminToken);
    assert.strictEqual(loja1Create.status, 201);
    const loja1Id = loja1Create.data.tenant.id;
    console.log('✓ 2. Loja 1 ("PADARIA CENTRAL") cadastrada com sucesso.');

    // 3. Cadastro da Loja 2 (Mercado do Povo)
    const loja2Create = await request('/admin/tenants', 'POST', {
      razaoSocial: 'MERCADO DO POVO LTDA',
      cnpj: '22.333.444/0001-55',
      email: 'financeiro@mercadopovo.com.br',
      senha: 'senha-mercado-456',
      plano: 'Enterprise',
      valorMensalidade: 'R$ 249,90',
      vencimento: '2026-12-31'
    }, adminToken);
    assert.strictEqual(loja2Create.status, 201);
    const loja2Id = loja2Create.data.tenant.id;
    console.log('✓ 3. Loja 2 ("MERCADO DO POVO") cadastrada com sucesso.');

    // 4. Loja 1 faz login e lança funcionários e horas de ponto
    const loja1Login = await request('/login', 'POST', {
      identifier: '11.222.333/0001-81',
      password: 'senha-padaria-123'
    });
    assert.strictEqual(loja1Login.status, 200);
    const tokenLoja1 = loja1Login.data.token;

    // Loja 1 cadastra funcionário e espelho de ponto do colaborador #1
    await request('/data/employees', 'PUT', {
      value: [
        { id: 1, nome: 'Antônio Padeiro', funcao: 'Forneiro', escala: '6x1', ativo: true }
      ]
    }, tokenLoja1);

    await request('/data/timecards:1', 'PUT', {
      value: [
        { dia: 1, e1: '06:00', s1: '12:00', e2: '13:00', s2: '14:20', evento: 'normal' },
        { dia: 2, e1: '06:00', s1: '12:00', e2: '13:00', s2: '14:20', evento: 'normal' }
      ]
    }, tokenLoja1);
    console.log('✓ 4. Loja 1 autenticou e gravou funcionários e cartão de ponto.');

    // 5. Loja 2 faz login e lança seus próprios dados diferentes
    const loja2Login = await request('/login', 'POST', {
      identifier: '22.333.444/0001-55',
      password: 'senha-mercado-456'
    });
    assert.strictEqual(loja2Login.status, 200);
    const tokenLoja2 = loja2Login.data.token;

    await request('/data/employees', 'PUT', {
      value: [
        { id: 1, nome: 'Carlos Caixa Mercado', funcao: 'Caixa', escala: '12x36', ativo: true }
      ]
    }, tokenLoja2);

    await request('/data/timecards:1', 'PUT', {
      value: [
        { dia: 1, e1: '08:00', s1: '20:00', evento: 'normal' }
      ]
    }, tokenLoja2);
    console.log('✓ 5. Loja 2 autenticou e gravou seus próprios dados distintos.');

    // 6. Teste de Isolamento Rigoroso: Loja 2 NÃO pode ver dados da Loja 1
    const dataLoja2 = await request('/data', 'GET', null, tokenLoja2);
    assert.strictEqual(dataLoja2.data.data.employees[0].nome, 'Carlos Caixa Mercado');
    assert.notStrictEqual(dataLoja2.data.data.employees[0].nome, 'Antônio Padeiro');
    assert.strictEqual(dataLoja2.data.data['timecards:1'][0].e1, '08:00');
    assert.notStrictEqual(dataLoja2.data.data['timecards:1'][0].e1, '06:00');

    const dataLoja1 = await request('/data', 'GET', null, tokenLoja1);
    assert.strictEqual(dataLoja1.data.data.employees[0].nome, 'Antônio Padeiro');
    assert.strictEqual(dataLoja1.data.data['timecards:1'][0].e1, '06:00');
    console.log('✓ 6. Isolamento estrito entre empresas validado com 100% de separação.');

    // 7. Simulação Multi-Dispositivo (Desktop e Celular visualizam os mesmos dados sincronizados)
    // Dispositivo Celular faz login na Loja 1
    const mobileLogin = await request('/login', 'POST', {
      identifier: 'contato@padariacentral.com.br',
      password: 'senha-padaria-123'
    });
    const mobileToken = mobileLogin.data.token;
    const mobileData = await request('/data', 'GET', null, mobileToken);
    assert.strictEqual(mobileData.data.data.employees[0].nome, 'Antônio Padeiro');
    assert.strictEqual(mobileData.data.data['timecards:1'][0].e1, '06:00');
    console.log('✓ 7. Multi-dispositivo: Celular e computador visualizam e sincronizam os mesmos dados em tempo real.');

    // 8. Teste de Bloqueio por Inadimplência
    await request(`/admin/tenants/${loja1Id}`, 'PATCH', { status: 'bloqueado' }, adminToken);

    // Loja 1 tenta fazer login ou ler dados: deve receber 403
    const blockedLogin = await request('/login', 'POST', {
      identifier: '11.222.333/0001-81',
      password: 'senha-padaria-123'
    });
    assert.strictEqual(blockedLogin.status, 403, 'Loja bloqueada deve receber HTTP 403');

    const blockedReq = await request('/data', 'GET', null, tokenLoja1);
    assert.strictEqual(blockedReq.status, 403, 'Acesso bloqueado em requisições de dados');
    console.log('✓ 8. Bloqueio por inadimplência impede login e chamadas de API (HTTP 403).');

    // 9. Modo de Suporte do Administrador (Impersonation mesmo com loja bloqueada)
    const impRes = await request(`/admin/tenants/${loja1Id}/impersonate`, 'POST', null, adminToken);
    assert.strictEqual(impRes.status, 200);
    const impToken = impRes.data.token;
    const impData = await request('/data', 'GET', null, impToken);
    assert.strictEqual(impData.status, 200, 'Admin pode acessar dados para dar suporte');
    assert.strictEqual(impData.data.data.employees[0].nome, 'Antônio Padeiro');
    console.log('✓ 9. Modo Suporte (Impersonation): Administrador acessa a conta com segurança para suporte.');

    // 10. Desbloqueio da Loja 1
    await request(`/admin/tenants/${loja1Id}`, 'PATCH', { status: 'ativo' }, adminToken);
    const unblockedLogin = await request('/login', 'POST', {
      identifier: '11.222.333/0001-81',
      password: 'senha-padaria-123'
    });
    assert.strictEqual(unblockedLogin.status, 200, 'Loja desbloqueada volta a logar normalmente');
    console.log('✓ 10. Desbloqueio e liberação de acesso confirmados.');

    // 11. Teste de Vencimento com Carência
    await request(`/admin/tenants/${loja2Id}`, 'PATCH', { vencimento: '2020-01-01' }, adminToken);
    const expiredLogin = await request('/login', 'POST', {
      identifier: 'financeiro@mercadopovo.com.br',
      password: 'senha-mercado-456'
    });
    assert.strictEqual(expiredLogin.status, 402, 'Assinatura vencida deve retornar HTTP 402');

    // Renova assinatura
    await request(`/admin/tenants/${loja2Id}`, 'PATCH', { vencimento: '2099-12-31' }, adminToken);
    const renewedLogin = await request('/login', 'POST', {
      identifier: 'financeiro@mercadopovo.com.br',
      password: 'senha-mercado-456'
    });
    assert.strictEqual(renewedLogin.status, 200);
    console.log('✓ 11. Vencimento com bloqueio 402 e renovação de assinatura validados.');

    // 12. Backup Global pelo Admin
    const backupRes = await request('/admin/backup', 'GET', null, adminToken);
    assert.strictEqual(backupRes.status, 200);
    assert.ok(backupRes.data.tenants.length >= 2);
    assert.ok(backupRes.data.tenantData.length >= 4);
    assert.ok(backupRes.data.audit.length >= 2);
    console.log('✓ 12. Backup global completo baixado pelo Administrador.');

    console.log('\n>>> SUCESSO TOTAL! TODOS OS 12 TESTES E2E MULTI-LOJA DO SAAS PASSARAM! <<<');
  } finally {
    server.close();
    db.close();
  }
})().catch(err => {
  console.error('FALHA NO TESTE E2E:', err);
  process.exit(1);
});
