/**
 * Script de Migração: Importa a loja "VIA TAQUALITO COMÉRCIO DE ALIMENTOS LTDA"
 * com seus dados cadastrais e os 22 funcionários para o banco SQLite do SaaS.
 * 
 * Uso: node scripts/import_taqualito.js [caminho_data_dir]
 */

'use strict';
const path = require('path');
const fs = require('fs');

let bcrypt;
try {
  bcrypt = require('bcryptjs');
} catch (e) {
  bcrypt = require(path.join(__dirname, '..', 'server', 'node_modules', 'bcryptjs'));
}
const { openDb } = require('../server/src/index');

const dataDir = process.argv[2] || process.env.DATA_DIR || path.join(__dirname, '..', 'data');
console.log(`[Migração Taqualito] Abrindo banco de dados em: ${dataDir}`);

const db = openDb(dataDir);

const TAQUALITO_DATA = {
  empresa: 'VIA TAQUALITO COMÉRCIO DE ALIMENTOS LTDA',
  cnpj: '64.864.904/0001-48',
  cnpj_digits: '64864904000148',
  endereco: 'Estrada Rodrigues Caldas nº 127 suc 305A',
  inicioCiclo: '2026-06-21',
  email: 'contato@taqualito.com.br',
  senhaInicial: '123456',
  plano: 'Profissional',
  valorMensalidade: 'R$ 149,90',
  vencimento: '2026-12-31'
};

const EMPLOYEES_TAQUALITO = [
  { id: 1, nome: 'Josemildo Dantas da Costa', funcao: 'Gerente', matricula: '', ctps: '', escala: '6x1', ativo: true, cadastral: {} },
  { id: 2, nome: 'Anne Caroline Sanabio dos Santos', funcao: 'Auxiliar de gerente', matricula: '', ctps: '00196064/36730', escala: '6x1', ativo: true, cadastral: {} },
  { id: 3, nome: 'Juan Luiz Sanabio dos Santos', funcao: 'Auxiliar de gerente', matricula: '', ctps: '00196064/24723', escala: '6x1', ativo: true, cadastral: {} },
  { id: 4, nome: 'Juliane Jacob da Silva', funcao: 'Caixa', matricula: '', ctps: '17934003/00773', escala: '6x1', ativo: true, cadastral: {} },
  { id: 5, nome: 'Anna Gabrielly Ferreira Siqueira', funcao: 'Caixa', matricula: '', ctps: '15156646/00786', escala: '6x1', ativo: true, cadastral: {} },
  { id: 6, nome: 'Ana Carla de Souza Ferreira', funcao: 'Chefe de cozinha', matricula: '', ctps: '06405381/00050', escala: '6x1', ativo: true, cadastral: {} },
  { id: 7, nome: 'Adrielly Cristiny Sant’ana da Silva', funcao: 'Auxiliar de Cozinha', matricula: '', ctps: '21648579/00760', escala: '6x1', ativo: true, cadastral: {} },
  { id: 8, nome: 'Beatriz Cristina Cruver de Oliveira', funcao: 'Auxiliar de Cozinha', matricula: '', ctps: '1830650/00774', escala: '6x1', ativo: true, cadastral: {} },
  { id: 9, nome: 'Samara do Conceição do Nascimento', funcao: 'Auxiliar de Cozinha', matricula: '', ctps: '20202646/00769', escala: '6x1', ativo: true, cadastral: {} },
  { id: 10, nome: 'Aline Lima de Oliveira', funcao: 'Aux. de Serviços Gerais', matricula: '', ctps: '16180605/00700', escala: '6x1', ativo: true, cadastral: {} },
  { id: 11, nome: 'Wesley Alves', funcao: 'Auxiliar de Cozinha', matricula: '', ctps: '18363645/00710', escala: '6x1', ativo: true, cadastral: {} },
  { id: 12, nome: 'Vitor Nascimento Fontoura Gomes', funcao: 'Chapeiro', matricula: '', ctps: '15338939/00770', escala: '6x1', ativo: true, cadastral: {} },
  { id: 13, nome: 'Kethelyn Cristine Alves Maria de Jesus', funcao: 'Chapeiro', matricula: '', ctps: '0610916/0060', escala: '6x1', ativo: true, cadastral: {} },
  { id: 14, nome: 'Andreya Thauani Silva de Souza', funcao: 'Atendente de lanchonete', matricula: '', ctps: '19311359/00750', escala: '6x1', ativo: true, cadastral: {} },
  { id: 15, nome: 'Kaylane Regina Madeira dos Santos', funcao: 'Atendente de lanchonete', matricula: '', ctps: '20514491/00710', escala: '6x1', ativo: true, cadastral: {} },
  { id: 16, nome: 'Kauã Lisboa Bezerra', funcao: 'Atendente de lanchonete', matricula: '', ctps: '18133307/00783', escala: '6x1', ativo: true, cadastral: {} },
  { id: 17, nome: 'Juliana Ramos Pereira Araújo', funcao: 'Atendente de lanchonete', matricula: '', ctps: '21405742/00739', escala: '6x1', ativo: true, cadastral: {} },
  { id: 18, nome: 'Tatiane Soares do Nascimento', funcao: 'Atendente de lanchonete', matricula: '', ctps: '16296195/00745', escala: '6x1', ativo: true, cadastral: {} },
  { id: 19, nome: 'Isabele Fernanda Machado Moreira do Poço', funcao: 'Atendente de lanchonete', matricula: '', ctps: '22730588/00701', escala: '6x1', ativo: true, cadastral: {} },
  { id: 20, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 21, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 22, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} }
];

const now = new Date().toISOString();

// Verifica se tenant Taqualito já existe
let tenant = db.prepare('SELECT * FROM tenants WHERE cnpj_digits = ?').get(TAQUALITO_DATA.cnpj_digits);

if (!tenant) {
  const tenantId = 'tn_taqualito_prod';
  const hash = bcrypt.hashSync(TAQUALITO_DATA.senhaInicial, 10);

  db.prepare(`
    INSERT INTO tenants (id, razao_social, cnpj, cnpj_digits, email, password_hash, status, plano, valor_mensalidade, vencimento, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'ativo', ?, ?, ?, 'Primeiro cliente migrado da planilha', ?)
  `).run(
    tenantId,
    TAQUALITO_DATA.empresa,
    TAQUALITO_DATA.cnpj,
    TAQUALITO_DATA.cnpj_digits,
    TAQUALITO_DATA.email,
    hash,
    TAQUALITO_DATA.plano,
    TAQUALITO_DATA.valorMensalidade,
    TAQUALITO_DATA.vencimento,
    now
  );

  tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
  console.log(`✓ Loja cadastrada com ID: ${tenantId}`);
} else {
  console.log(`ℹ Loja já cadastrada com ID: ${tenant.id}`);
}

const upsert = db.prepare(`
  INSERT INTO tenant_data (tenant_id, key, value, updated_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT (tenant_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`);

// Grava dados da empresa
upsert.run(tenant.id, 'company', JSON.stringify({
  empresa: TAQUALITO_DATA.empresa,
  cnpj: TAQUALITO_DATA.cnpj,
  endereco: TAQUALITO_DATA.endereco,
  inicioCiclo: TAQUALITO_DATA.inicioCiclo
}), now);

// Grava lista de 22 funcionários
upsert.run(tenant.id, 'employees', JSON.stringify(EMPLOYEES_TAQUALITO), now);

console.log(`✓ Empresa "${TAQUALITO_DATA.empresa}" e os 22 colaboradores importados com sucesso para o banco SQLite!`);
db.close();
