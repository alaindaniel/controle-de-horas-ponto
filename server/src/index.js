'use strict';
/**
 * API SaaS multi-loja — Controle de Horas e Ponto
 * - Login por CNPJ ou e-mail (loja) ou usuário/e-mail (admin)
 * - Dados isolados por loja (tenant) no SQLite
 * - Assinatura: bloqueio manual + vencimento com carência
 * - Trilha de auditoria gravada no servidor (a loja não consegue apagar)
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
let Database;
try {
  Database = require('better-sqlite3');
} catch (e) {
  // better-sqlite3 pode falhar no Windows se compilado em container Linux ou sem C++ build tools
  Database = null;
}
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const GRACE_DAYS = Number(process.env.GRACE_DAYS ?? 5);
const CORS_ORIGINS = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const BAD_LOGIN = 'Login ou senha incorretos.';
const DATA_KEY_RE = /^[a-z][a-z0-9_]{0,29}(:\d{1,6})?$/;

// ---------- utilitários ----------
const norm = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const digits = s => String(s || '').replace(/\D/g, '');
const nowIso = () => new Date().toISOString();
const todayBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

function validCnpj(raw) {
  const c = digits(raw);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const calc = len => {
    let sum = 0, pos = len - 7;
    for (let i = 0; i < len; i++) {
      sum += Number(c[i]) * pos--;
      if (pos < 2) pos = 9;
    }
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

function fmtCnpj(raw) {
  const c = digits(raw);
  return c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(raw || '').trim();
}

function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'ponto.db');
  let db;

  if (Database) {
    try {
      db = new Database(dbPath);
      db.pragma('journal_mode = WAL');
      db.pragma('foreign_keys = ON');
    } catch (e) {
      db = null;
    }
  }

  if (!db) {
    // Fallback nativo: Node 22.5+ possui node:sqlite integrado
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(dbPath);
    db.pragma = function (sql) { db.exec('PRAGMA ' + sql + ';'); };
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.transaction = function (fn) {
      return function (...args) {
        db.exec('BEGIN');
        try {
          const res = fn(...args);
          db.exec('COMMIT');
          return res;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      };
    };
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      username TEXT NOT NULL, email TEXT NOT NULL, nome TEXT NOT NULL, password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      razao_social TEXT NOT NULL,
      cnpj TEXT NOT NULL,
      cnpj_digits TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ativo',
      plano TEXT NOT NULL DEFAULT 'Profissional',
      valor_mensalidade TEXT NOT NULL DEFAULT '',
      vencimento TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tenant_data (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      key TEXT NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, key)
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      ts TEXT NOT NULL, action TEXT NOT NULL, severity TEXT NOT NULL,
      target TEXT, details TEXT, actor_role TEXT, actor_name TEXT,
      impersonating INTEGER NOT NULL DEFAULT 0, ip TEXT, snapshot TEXT
    );
    CREATE INDEX IF NOT EXISTS audit_tenant_ts ON audit (tenant_id, ts DESC);
  `);
  return db;
}

function seedAdmin(db, { user, email, nome, password }) {
  if (db.prepare('SELECT 1 FROM admin WHERE id = 1').get()) return false;
  if (!password || password.length < 8) {
    throw new Error('Defina ADMIN_PASSWORD (mínimo 8 caracteres) no .env para criar o administrador.');
  }
  db.prepare('INSERT INTO admin (id, username, email, nome, password_hash) VALUES (1, ?, ?, ?, ?)')
    .run(user || 'admin', email || 'admin@localhost', nome || 'Administrador', bcrypt.hashSync(password, 10));
  return true;
}

// ---------- app ----------
function createApp(db, { jwtSecret, publicDir } = {}) {
  if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET precisa ter no mínimo 32 caracteres.');
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || CORS_ORIGINS.includes(origin)),
    allowedHeaders: ['Authorization', 'Content-Type'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
  }));
  app.use(express.json({ limit: '2mb' }));

  const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);
  const sign = (payload, expiresIn = '12h') => jwt.sign(payload, jwtSecret, { expiresIn });

  // --- limite de tentativas de login ---
  const attempts = new Map();
  setInterval(() => {
    const n = Date.now();
    for (const [k, v] of attempts) if (v.reset <= n) attempts.delete(k);
  }, 60 * 1000).unref();
  const isLimited = k => { const a = attempts.get(k); return !!(a && a.reset > Date.now() && a.count >= 8); };
  const addFail = k => {
    let a = attempts.get(k);
    if (!a || a.reset <= Date.now()) { a = { count: 0, reset: Date.now() + 15 * 60 * 1000 }; attempts.set(k, a); }
    a.count++;
  };

  // --- assinatura ---
  function subState(t) {
    if (t.status === 'bloqueado') return 'bloqueado';
    if (t.vencimento) {
      const lim = new Date(t.vencimento + 'T00:00:00Z');
      lim.setUTCDate(lim.getUTCDate() + GRACE_DAYS);
      if (todayBR() > lim.toISOString().slice(0, 10)) return 'vencido';
    }
    return 'ok';
  }
  const stateMsg = {
    bloqueado: 'Acesso suspenso. Entre em contato com o administrador do sistema.',
    vencido: 'Assinatura vencida. Regularize o pagamento para voltar a usar o sistema.'
  };
  const publicTenant = t => ({
    id: t.id, razaoSocial: t.razao_social, cnpj: t.cnpj, email: t.email, status: t.status,
    plano: t.plano, valorMensalidade: t.valor_mensalidade, vencimento: t.vencimento,
    notes: t.notes, createdAt: t.created_at, assinatura: subState(t)
  });
  const getTenant = id => db.prepare('SELECT * FROM tenants WHERE id = ?').get(id);
  function findTenant(identifier) {
    const d = digits(identifier);
    if (d.length === 14) return db.prepare('SELECT * FROM tenants WHERE cnpj_digits = ?').get(d);
    if (String(identifier).includes('@')) {
      return db.prepare('SELECT * FROM tenants WHERE lower(email) = ?').get(norm(identifier));
    }
    return null;
  }

  // --- auditoria ---
  function logAudit(tenantId, actor, req, e) {
    db.prepare(`INSERT INTO audit (tenant_id, ts, action, severity, target, details, actor_role, actor_name, impersonating, ip, snapshot)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      tenantId, nowIso(), String(e.action || 'OPERACAO').slice(0, 60), String(e.severity || 'INFO').slice(0, 12),
      String(e.target || '').slice(0, 200), String(e.details || '').slice(0, 2000),
      actor.role || 'desconhecido', actor.name || '', actor.imp ? 1 : 0, req.ip || '',
      e.snapshot ? JSON.stringify(e.snapshot) : null);
  }

  // --- autenticação ---
  function authenticate(req, res, next) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.', code: 'NO_TOKEN' });
    try {
      req.auth = jwt.verify(m[1], jwtSecret);
      next();
    } catch (e) {
      res.status(401).json({ error: 'Sessão expirada. Faça login novamente.', code: 'BAD_TOKEN' });
    }
  }
  function companyAuth(req, res, next) {
    authenticate(req, res, () => {
      if (req.auth.role !== 'company') return res.status(403).json({ error: 'Acesso restrito a lojas.' });
      const t = getTenant(req.auth.tid);
      if (!t) return res.status(401).json({ error: 'Empresa não encontrada.', code: 'NO_TENANT' });
      if (!req.auth.imp) {
        const st = subState(t);
        if (st !== 'ok') return res.status(st === 'bloqueado' ? 403 : 402).json({ error: stateMsg[st], code: st.toUpperCase() });
      }
      req.tenant = t;
      next();
    });
  }
  function adminAuth(req, res, next) {
    authenticate(req, res, () => {
      if (req.auth.role !== 'admin') return res.status(403).json({ error: 'Acesso restrito ao administrador.' });
      next();
    });
  }

  // ===== público =====
  app.get('/api/health', (req, res) => res.json({ ok: true, time: nowIso() }));

  app.post('/api/login', (req, res) => {
    const identifier = String(req.body?.identifier || '').trim();
    const password = String(req.body?.password || '');
    if (!identifier || !password) return res.status(400).json({ error: 'Informe login e senha.' });
    const key = req.ip + '|' + norm(identifier);
    if (isLimited(key)) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos e tente de novo.' });

    const admin = db.prepare('SELECT * FROM admin WHERE id = 1').get();
    if (admin && (norm(identifier) === norm(admin.username) || norm(identifier) === norm(admin.email))) {
      if (!bcrypt.compareSync(password, admin.password_hash)) { addFail(key); return res.status(401).json({ error: BAD_LOGIN }); }
      attempts.delete(key);
      return res.json({ token: sign({ role: 'admin', name: admin.nome }), role: 'admin', displayName: admin.nome });
    }

    const t = findTenant(identifier);
    const ok = bcrypt.compareSync(password, t ? t.password_hash : DUMMY_HASH);
    if (!t || !ok) { addFail(key); return res.status(401).json({ error: BAD_LOGIN }); }
    const st = subState(t);
    if (st !== 'ok') return res.status(st === 'bloqueado' ? 403 : 402).json({ error: stateMsg[st], code: st.toUpperCase() });
    attempts.delete(key);
    logAudit(t.id, { role: 'company', name: t.razao_social }, req, {
      action: 'LOGIN_SISTEMA', severity: 'INFO', target: t.razao_social, details: 'Login efetuado com sucesso.'
    });
    res.json({
      token: sign({ role: 'company', tid: t.id, name: t.razao_social }),
      role: 'company', displayName: t.razao_social, tenant: publicTenant(t)
    });
  });

  // ===== loja =====
  app.get('/api/me', companyAuth, (req, res) => {
    res.json({ role: 'company', impersonating: !!req.auth.imp, tenant: publicTenant(req.tenant) });
  });

  app.get('/api/data', companyAuth, (req, res) => {
    const out = {};
    for (const r of db.prepare('SELECT key, value FROM tenant_data WHERE tenant_id = ?').all(req.tenant.id)) {
      try { out[r.key] = JSON.parse(r.value); } catch (e) { /* ignora chave corrompida */ }
    }
    res.json({ data: out });
  });

  const upsert = db.prepare(`INSERT INTO tenant_data (tenant_id, key, value, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (tenant_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`);

  app.put('/api/data/:key', companyAuth, (req, res) => {
    if (!DATA_KEY_RE.test(req.params.key)) return res.status(400).json({ error: 'Chave inválida.' });
    if (req.body?.value === undefined) return res.status(400).json({ error: 'Campo "value" obrigatório.' });
    const ts = nowIso();
    upsert.run(req.tenant.id, req.params.key, JSON.stringify(req.body.value), ts);
    res.json({ ok: true, updatedAt: ts });
  });

  app.put('/api/data', companyAuth, (req, res) => {
    const entries = req.body?.entries;
    if (!entries || typeof entries !== 'object') return res.status(400).json({ error: 'Campo "entries" obrigatório.' });
    const keys = Object.keys(entries);
    if (keys.length > 200 || keys.some(k => !DATA_KEY_RE.test(k))) return res.status(400).json({ error: 'Chaves inválidas.' });
    const ts = nowIso();
    db.transaction(() => keys.forEach(k => upsert.run(req.tenant.id, k, JSON.stringify(entries[k]), ts)))();
    res.json({ ok: true, updatedAt: ts, count: keys.length });
  });

  app.delete('/api/data/:key', companyAuth, (req, res) => {
    if (!DATA_KEY_RE.test(req.params.key)) return res.status(400).json({ error: 'Chave inválida.' });
    db.prepare('DELETE FROM tenant_data WHERE tenant_id = ? AND key = ?').run(req.tenant.id, req.params.key);
    res.json({ ok: true });
  });

  const mapAudit = r => ({
    id: r.id, timestamp: r.ts, action: r.action, severity: r.severity, target: r.target, details: r.details,
    user: { role: r.actor_role, name: r.actor_name, isImpersonating: !!r.impersonating },
    snapshot: r.snapshot ? JSON.parse(r.snapshot) : null
  });

  app.get('/api/audit', companyAuth, (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    const rows = db.prepare('SELECT * FROM audit WHERE tenant_id = ? ORDER BY id DESC LIMIT ?').all(req.tenant.id, limit);
    res.json({ logs: rows.map(mapAudit) });
  });

  app.post('/api/audit', companyAuth, (req, res) => {
    const e = req.body || {};
    if (!e.action) return res.status(400).json({ error: 'Campo "action" obrigatório.' });
    logAudit(req.tenant.id, { role: 'company', name: req.auth.imp ? 'Admin (suporte)' : req.tenant.razao_social, imp: req.auth.imp }, req, e);
    res.json({ ok: true });
  });

  app.post('/api/password', companyAuth, (req, res) => {
    if (req.auth.imp) return res.status(403).json({ error: 'Admin não pode alterar a senha por aqui. Use "Redefinir senha".' });
    const { oldPassword, newPassword } = req.body || {};
    if (!bcrypt.compareSync(String(oldPassword || ''), req.tenant.password_hash)) return res.status(400).json({ error: 'Senha atual incorreta.' });
    if (!newPassword || String(newPassword).length < 6) return res.status(400).json({ error: 'A nova senha deve ter pelo menos 6 caracteres.' });
    db.prepare('UPDATE tenants SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(newPassword), 10), req.tenant.id);
    logAudit(req.tenant.id, { role: 'company', name: req.tenant.razao_social }, req, {
      action: 'ALTERACAO_SENHA', severity: 'ALERTA', target: req.tenant.razao_social, details: 'Senha de acesso alterada.'
    });
    res.json({ ok: true });
  });

  // ===== admin =====
  function initTenantData(t, endereco, inicioCiclo) {
    const ts = nowIso();
    upsert.run(t.id, 'company', JSON.stringify({
      empresa: t.razao_social, cnpj: t.cnpj, endereco: endereco || '',
      inicioCiclo: inicioCiclo || todayBR().slice(0, 8) + '01'
    }), ts);
    const emps = [];
    for (let i = 1; i <= 22; i++) emps.push({ id: i, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} });
    upsert.run(t.id, 'employees', JSON.stringify(emps), ts);
  }

  app.get('/api/admin/tenants', adminAuth, (req, res) => {
    res.json({ tenants: db.prepare('SELECT * FROM tenants ORDER BY razao_social').all().map(publicTenant) });
  });

  app.post('/api/admin/tenants', adminAuth, (req, res) => {
    const b = req.body || {};
    const razao = String(b.razaoSocial || '').trim();
    if (!razao) return res.status(400).json({ error: 'Informe a razão social.' });
    if (process.env.ALLOW_INVALID_CNPJ !== '1' && !validCnpj(b.cnpj)) return res.status(400).json({ error: 'CNPJ inválido.' });
    if (digits(b.cnpj).length !== 14) return res.status(400).json({ error: 'CNPJ inválido.' });
    const email = String(b.email || '').trim();
    const admin = db.prepare('SELECT email FROM admin WHERE id = 1').get();
    if (email && ((admin && norm(admin.email) === norm(email)) || db.prepare('SELECT 1 FROM tenants WHERE lower(email) = ?').get(norm(email)))) {
      return res.status(409).json({ error: 'Este e-mail já está em uso.' });
    }
    if (db.prepare('SELECT 1 FROM tenants WHERE cnpj_digits = ?').get(digits(b.cnpj))) {
      return res.status(409).json({ error: 'Já existe uma loja com este CNPJ.' });
    }
    const senha = b.senha ? String(b.senha) : crypto.randomBytes(5).toString('hex');
    if (senha.length < 6) return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
    const t = {
      id: 'tn_' + crypto.randomBytes(8).toString('hex'), razao_social: razao, cnpj: fmtCnpj(b.cnpj), cnpj_digits: digits(b.cnpj),
      email, password_hash: bcrypt.hashSync(senha, 10), status: b.status === 'bloqueado' ? 'bloqueado' : 'ativo',
      plano: String(b.plano || 'Profissional'), valor_mensalidade: String(b.valorMensalidade || ''),
      vencimento: /^\d{4}-\d{2}-\d{2}$/.test(b.vencimento || '') ? b.vencimento : '', notes: String(b.notes || ''), created_at: nowIso()
    };
    db.transaction(() => {
      db.prepare(`INSERT INTO tenants (id, razao_social, cnpj, cnpj_digits, email, password_hash, status, plano, valor_mensalidade, vencimento, notes, created_at)
                  VALUES (@id, @razao_social, @cnpj, @cnpj_digits, @email, @password_hash, @status, @plano, @valor_mensalidade, @vencimento, @notes, @created_at)`).run(t);
      initTenantData(t, b.endereco, b.inicioCiclo);
    })();
    res.status(201).json({ tenant: publicTenant(t), senhaInicial: b.senha ? undefined : senha });
  });

  app.patch('/api/admin/tenants/:id', adminAuth, (req, res) => {
    const t = getTenant(req.params.id);
    if (!t) return res.status(404).json({ error: 'Loja não encontrada.' });
    const b = req.body || {};
    const u = {};
    if (b.razaoSocial !== undefined) { if (!String(b.razaoSocial).trim()) return res.status(400).json({ error: 'Razão social vazia.' }); u.razao_social = String(b.razaoSocial).trim(); }
    if (b.cnpj !== undefined) {
      if (process.env.ALLOW_INVALID_CNPJ !== '1' && !validCnpj(b.cnpj)) return res.status(400).json({ error: 'CNPJ inválido.' });
      const d = digits(b.cnpj);
      if (d.length !== 14) return res.status(400).json({ error: 'CNPJ inválido.' });
      const other = db.prepare('SELECT id FROM tenants WHERE cnpj_digits = ? AND id <> ?').get(d, t.id);
      if (other) return res.status(409).json({ error: 'Já existe uma loja com este CNPJ.' });
      u.cnpj = fmtCnpj(b.cnpj); u.cnpj_digits = d;
    }
    if (b.email !== undefined) {
      const em = String(b.email).trim();
      const clash = em && db.prepare('SELECT id FROM tenants WHERE lower(email) = ? AND id <> ?').get(norm(em), t.id);
      if (clash) return res.status(409).json({ error: 'Este e-mail já está em uso.' });
      u.email = em;
    }
    if (b.status !== undefined) { if (!['ativo', 'bloqueado'].includes(b.status)) return res.status(400).json({ error: 'Status inválido.' }); u.status = b.status; }
    if (b.plano !== undefined) u.plano = String(b.plano);
    if (b.valorMensalidade !== undefined) u.valor_mensalidade = String(b.valorMensalidade);
    if (b.vencimento !== undefined) {
      if (b.vencimento && !/^\d{4}-\d{2}-\d{2}$/.test(b.vencimento)) return res.status(400).json({ error: 'Vencimento inválido.' });
      u.vencimento = b.vencimento || '';
    }
    if (b.notes !== undefined) u.notes = String(b.notes);
    const cols = Object.keys(u);
    if (cols.length) {
      db.prepare(`UPDATE tenants SET ${cols.map(c => c + ' = @' + c).join(', ')} WHERE id = @id`).run({ ...u, id: t.id });
      if (u.razao_social || u.cnpj) {
        const row = db.prepare("SELECT value FROM tenant_data WHERE tenant_id = ? AND key = 'company'").get(t.id);
        const comp = row ? JSON.parse(row.value) : {};
        if (u.razao_social) comp.empresa = u.razao_social;
        if (u.cnpj) comp.cnpj = u.cnpj;
        upsert.run(t.id, 'company', JSON.stringify(comp), nowIso());
      }
      logAudit(t.id, { role: 'admin', name: req.auth.name }, req, {
        action: 'ADMIN_ALTEROU_ASSINANTE', severity: 'INFO', target: t.razao_social, details: 'Campos alterados: ' + cols.join(', ')
      });
    }
    res.json({ tenant: publicTenant(getTenant(t.id)) });
  });

  app.post('/api/admin/tenants/:id/reset-password', adminAuth, (req, res) => {
    const t = getTenant(req.params.id);
    if (!t) return res.status(404).json({ error: 'Loja não encontrada.' });
    const senha = req.body?.newPassword ? String(req.body.newPassword) : crypto.randomBytes(5).toString('hex');
    if (senha.length < 6) return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' });
    db.prepare('UPDATE tenants SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(senha, 10), t.id);
    logAudit(t.id, { role: 'admin', name: req.auth.name }, req, {
      action: 'ADMIN_REDEFINIU_SENHA', severity: 'ALERTA', target: t.razao_social, details: 'Senha redefinida pelo administrador.'
    });
    res.json({ ok: true, novaSenha: req.body?.newPassword ? undefined : senha });
  });

  app.post('/api/admin/tenants/:id/impersonate', adminAuth, (req, res) => {
    const t = getTenant(req.params.id);
    if (!t) return res.status(404).json({ error: 'Loja não encontrada.' });
    logAudit(t.id, { role: 'admin', name: req.auth.name, imp: true }, req, {
      action: 'ACESSO_SUPORTE', severity: 'ALERTA', target: t.razao_social,
      details: `Sessão de suporte iniciada pelo administrador (${req.auth.name}).`
    });
    res.json({ token: sign({ role: 'company', tid: t.id, name: t.razao_social, imp: true, admin: req.auth.name }, '2h'), tenant: publicTenant(t) });
  });

  app.get('/api/admin/tenants/:id/audit', adminAuth, (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    res.json({ logs: db.prepare('SELECT * FROM audit WHERE tenant_id = ? ORDER BY id DESC LIMIT ?').all(req.params.id, limit).map(mapAudit) });
  });

  app.delete('/api/admin/tenants/:id', adminAuth, (req, res) => {
    const t = getTenant(req.params.id);
    if (!t) return res.status(404).json({ error: 'Loja não encontrada.' });
    if (digits(req.body?.confirmCnpj) !== t.cnpj_digits) return res.status(400).json({ error: 'Para excluir, confirme o CNPJ da loja.' });
    db.prepare('DELETE FROM tenants WHERE id = ?').run(t.id);
    res.json({ ok: true });
  });

  app.post('/api/admin/password', adminAuth, (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    const a = db.prepare('SELECT * FROM admin WHERE id = 1').get();
    if (!bcrypt.compareSync(String(oldPassword || ''), a.password_hash)) return res.status(400).json({ error: 'Senha atual incorreta.' });
    if (!newPassword || String(newPassword).length < 8) return res.status(400).json({ error: 'A nova senha deve ter pelo menos 8 caracteres.' });
    db.prepare('UPDATE admin SET password_hash = ? WHERE id = 1').run(bcrypt.hashSync(String(newPassword), 10));
    res.json({ ok: true });
  });

  app.get('/api/admin/backup', adminAuth, (req, res) => {
    res.setHeader('Content-Disposition', `attachment; filename="backup_ponto_${todayBR()}.json"`);
    res.json({
      system: 'controle-ponto-saas', version: 1, timestamp: nowIso(),
      tenants: db.prepare('SELECT * FROM tenants').all(),
      tenantData: db.prepare('SELECT * FROM tenant_data').all(),
      audit: db.prepare('SELECT * FROM audit').all()
    });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

  // ===== front-end estático (opcional: mesma origem, sem CORS) =====
  if (publicDir && fs.existsSync(publicDir)) app.use(express.static(publicDir));

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Dados grandes demais.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    console.error(err);
    res.status(500).json({ error: 'Erro interno do servidor.' });
  });

  return app;
}

module.exports = { createApp, openDb, seedAdmin, validCnpj };

if (require.main === module) {
  const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const db = openDb(dataDir);
  try {
    seedAdmin(db, {
      user: process.env.ADMIN_USER, email: process.env.ADMIN_EMAIL,
      nome: process.env.ADMIN_NAME, password: process.env.ADMIN_PASSWORD
    });
    const app = createApp(db, {
      jwtSecret: process.env.JWT_SECRET,
      publicDir: process.env.PUBLIC_DIR || path.join(__dirname, '..', 'public')
    });
    const port = Number(process.env.PORT || 3000);
    app.listen(port, '0.0.0.0', () => console.log(`API do Controle de Ponto rodando na porta ${port}`));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
