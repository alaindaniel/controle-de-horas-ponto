'use strict';
// Teste de integração da API:  cd server && npm install && npm test
process.env.ALLOW_INVALID_CNPJ = '1';
process.env.GRACE_DAYS = '5';
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createApp, openDb, seedAdmin, validCnpj } = require('./index');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponto-test-'));
  const db = openDb(dir);
  seedAdmin(db, { user: 'admin', email: 'dono@teste.com', nome: 'Dono', password: 'SenhaAdmin123' });
  const app = createApp(db, { jwtSecret: 'x'.repeat(40) });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const call = async (method, url, body, token) => {
    const r = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const ok = m => console.log('✓', m);

  assert.ok(validCnpj('11.222.333/0001-81'));
  assert.ok(!validCnpj('11.222.333/0001-82'));
  ok('Validação de CNPJ');

  assert.strictEqual((await call('POST', '/login', { identifier: 'admin', password: 'errada' })).status, 401);
  const adm = await call('POST', '/login', { identifier: 'dono@teste.com', password: 'SenhaAdmin123' });
  assert.strictEqual(adm.status, 200);
  const A = adm.body.token;
  ok('Login admin');

  const c1 = await call('POST', '/admin/tenants', { razaoSocial: 'LOJA UM LTDA', cnpj: '11.222.333/0001-81', email: 'um@loja.com', senha: 'senha-um' }, A);
  const c2 = await call('POST', '/admin/tenants', { razaoSocial: 'LOJA DOIS LTDA', cnpj: '22333444000155', senha: 'senha-dois' }, A);
  assert.strictEqual(c1.status, 201);
  assert.strictEqual(c2.status, 201);
  assert.strictEqual((await call('POST', '/admin/tenants', { razaoSocial: 'X', cnpj: '11222333000181', senha: 'abcdef' }, A)).status, 409);
  ok('Cadastro de lojas e CNPJ duplicado');

  const l1 = await call('POST', '/login', { identifier: '11222333000181', password: 'senha-um' });
  const l1b = await call('POST', '/login', { identifier: 'UM@loja.com', password: 'senha-um' });
  const l2 = await call('POST', '/login', { identifier: '22.333.444/0001-55', password: 'senha-dois' });
  assert.strictEqual(l1.status, 200);
  assert.strictEqual(l1b.status, 200);
  assert.strictEqual(l2.status, 200);
  ok('Login da loja por CNPJ (com ou sem máscara) e por e-mail');

  // isolamento
  await call('PUT', '/data/employees', { value: [{ id: 1, nome: 'Maria' }] }, l1.body.token);
  await call('PUT', '/data/timecards:1', { value: [{ dayIndex: 1, entrada: '08:00' }] }, l1.body.token);
  const d1 = await call('GET', '/data', null, l1.body.token);
  const d2 = await call('GET', '/data', null, l2.body.token);
  assert.strictEqual(d1.body.data.employees[0].nome, 'Maria');
  assert.strictEqual(d1.body.data['timecards:1'][0].entrada, '08:00');
  assert.notStrictEqual(d2.body.data.employees[0].nome, 'Maria');
  ok('Isolamento de dados entre lojas');

  // segurança
  assert.strictEqual((await call('GET', '/data')).status, 401);
  assert.strictEqual((await call('GET', '/admin/tenants', null, l1.body.token)).status, 403);
  assert.strictEqual((await call('PUT', '/data/..%2Fx', { value: 1 }, l1.body.token)).status, 400);
  ok('Rotas protegidas');

  // auditoria no servidor
  await call('POST', '/audit', { action: 'EXCLUSAO_COLABORADOR', severity: 'CRITICO', target: '#1', snapshot: { nome: 'Maria' } }, l1.body.token);
  const au = await call('GET', '/audit', null, l1.body.token);
  assert.ok(au.body.logs.some(x => x.action === 'EXCLUSAO_COLABORADOR' && x.snapshot.nome === 'Maria'));
  assert.ok(au.body.logs.some(x => x.action === 'LOGIN_SISTEMA'));
  ok('Trilha de auditoria gravada no servidor');

  // bloqueio e vencimento
  const id1 = c1.body.tenant.id;
  await call('PATCH', '/admin/tenants/' + id1, { status: 'bloqueado' }, A);
  assert.strictEqual((await call('GET', '/data', null, l1.body.token)).status, 403);
  assert.strictEqual((await call('POST', '/login', { identifier: 'um@loja.com', password: 'senha-um' })).status, 403);
  const imp = await call('POST', `/admin/tenants/${id1}/impersonate`, null, A);
  assert.strictEqual((await call('GET', '/data', null, imp.body.token)).status, 200);
  await call('PATCH', '/admin/tenants/' + id1, { status: 'ativo', vencimento: '2020-01-01' }, A);
  assert.strictEqual((await call('POST', '/login', { identifier: 'um@loja.com', password: 'senha-um' })).status, 402);
  await call('PATCH', '/admin/tenants/' + id1, { vencimento: '2099-01-01' }, A);
  assert.strictEqual((await call('POST', '/login', { identifier: 'um@loja.com', password: 'senha-um' })).status, 200);
  ok('Bloqueio, vencimento e acesso de suporte do admin');

  // senha
  assert.strictEqual((await call('POST', '/password', { oldPassword: 'x', newPassword: 'novasenha' }, l2.body.token)).status, 400);
  assert.strictEqual((await call('POST', '/password', { oldPassword: 'senha-dois', newPassword: 'novasenha' }, l2.body.token)).status, 200);
  assert.strictEqual((await call('POST', '/login', { identifier: '22333444000155', password: 'novasenha' })).status, 200);
  const rp = await call('POST', `/admin/tenants/${c2.body.tenant.id}/reset-password`, {}, A);
  assert.ok(rp.body.novaSenha);
  ok('Troca e redefinição de senha');

  // limite de tentativas
  let last;
  for (let i = 0; i < 9; i++) last = await call('POST', '/login', { identifier: 'spam@x.com', password: 'x' });
  assert.strictEqual(last.status, 429);
  ok('Limite de tentativas de login');

  // exclusão exige CNPJ
  assert.strictEqual((await call('DELETE', '/admin/tenants/' + id1, { confirmCnpj: '000' }, A)).status, 400);
  assert.strictEqual((await call('DELETE', '/admin/tenants/' + id1, { confirmCnpj: '11222333000181' }, A)).status, 200);
  ok('Exclusão com confirmação de CNPJ');

  server.close();
  db.close();
  console.log('\n>>> TODOS OS TESTES DA API PASSARAM <<<');
})().catch(e => { console.error('FALHOU:', e); process.exit(1); });
