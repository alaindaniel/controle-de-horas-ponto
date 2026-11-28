/**
 * Camada de Persistência, Sincronização e Comunicação com a API SaaS
 * - Comunicação com backend central via fetch e JWT
 * - Cache em memória de alta performance para resposta instantânea na interface
 * - Debounce e fila de tentativas automáticas com tolerância a falhas de rede (offline)
 * - Isolamento multi-tenant real e audit trail imutável no servidor
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.StorageManager = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEYS = {
    TOKEN: 'ponto_auth_token',
    ADMIN_TOKEN: 'ponto_admin_token_backup',
    SESSION: 'ponto_session',
    ACTIVE_VIEW: 'ponto_active_view',
    LOCAL_CACHE_PREFIX: 'ponto_offline_cache_'
  };

  // Cache em memória dos dados da empresa ativa
  let _cache = {
    tenantId: null,
    company: null,
    employees: null,
    timecards: {},
    auditLogs: []
  };

  // Fila de sincronização debounced
  let _pendingUpdates = new Map();
  let _syncTimer = null;
  let _isSyncing = false;
  let _retryTimer = null;

  function getBaseUrl() {
    if (typeof CONFIG !== 'undefined' && CONFIG.API_BASE_URL) {
      return CONFIG.API_BASE_URL.replace(/\/+$/, '');
    }
    return '';
  }

  function getAuthToken() {
    try {
      return localStorage.getItem(STORAGE_KEYS.TOKEN) || null;
    } catch (e) {
      return null;
    }
  }

  function setAuthToken(token) {
    try {
      if (token) {
        localStorage.setItem(STORAGE_KEYS.TOKEN, token);
      } else {
        localStorage.removeItem(STORAGE_KEYS.TOKEN);
      }
    } catch (e) {}
  }

  async function apiRequest(endpoint, options = {}) {
    const url = getBaseUrl() + endpoint;
    const token = getAuthToken();

    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }

    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers
      });
    } catch (netErr) {
      StorageManager.emitStatus('offline', 'Sem conexão com o servidor. Dados salvos neste aparelho.');
      throw {
        status: 0,
        error: 'Sem conexão com a internet ou servidor inacessível. O sistema salvará localmente e enviará assim que restabelecer a rede.',
        isNetworkError: true
      };
    }

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson ? await response.json().catch(() => ({})) : await response.text();

    if (!response.ok) {
      if (response.status === 401 && endpoint !== '/api/login') {
        StorageManager.handleSessionExpired();
        throw { status: 401, error: 'Sua sessão expirou. Por favor, entre novamente com login e senha.', code: 'SESSION_EXPIRED' };
      }
      if (response.status === 402) {
        throw { status: 402, error: (data && data.error) || 'Assinatura vencida. Regularize o pagamento para continuar utilizando.', code: 'VENCIDO' };
      }
      if (response.status === 403) {
        throw { status: 403, error: (data && data.error) || 'Acesso suspenso ou não autorizado.', code: 'BLOQUEADO' };
      }
      throw { status: response.status, error: (data && data.error) || 'Ocorreu um erro no servidor.', data };
    }

    return data;
  }

  const StorageManager = {
    // Eventos e Status de Salvamento
    _listeners: [],

    onStatusChange(fn) {
      this._listeners.push(fn);
    },

    emitStatus(status, message) {
      this._listeners.forEach(fn => {
        try { fn({ status, message, timestamp: new Date() }); } catch (e) {}
      });
      // Evento no DOM caso window exista
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
          window.dispatchEvent(new CustomEvent('ponto-save-status', { detail: { status, message } }));
        } catch (e) {}
      }
    },

    getToken() {
      return getAuthToken();
    },

    setToken(t) {
      setAuthToken(t);
    },

    getSession() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },

    setSession(session) {
      try {
        if (session) {
          localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
        } else {
          localStorage.removeItem(STORAGE_KEYS.SESSION);
        }
      } catch (e) {}
    },

    handleSessionExpired() {
      this.logout();
      if (typeof window !== 'undefined') {
        const errBox = document.getElementById('login-error-msg');
        if (errBox) {
          errBox.textContent = 'Sua sessão expirou por segurança. Faça login novamente.';
          errBox.style.display = 'block';
        }
        if (typeof window.switchView === 'function') {
          window.switchView('view-login', false);
        }
      }
    },

    getActiveTenantId() {
      const sess = this.getSession();
      return (sess && sess.tenantId) ? sess.tenantId : 'default';
    },

    getActiveTenant() {
      const sess = this.getSession();
      if (!sess) return null;
      return {
        id: sess.tenantId,
        razaoSocial: sess.displayName,
        cnpj: sess.cnpj,
        email: sess.email
      };
    },

    // =========================================================================
    // AUTENTICAÇÃO E LOGIN
    // =========================================================================

    async login(identifier, password) {
      const cleanId = String(identifier || '').trim();
      if (!cleanId || !password) {
        return { success: false, error: 'Por favor, informe o login e a senha.' };
      }

      try {
        const res = await apiRequest('/api/login', {
          method: 'POST',
          body: JSON.stringify({ identifier: cleanId, password })
        });

        setAuthToken(res.token);

        const session = {
          role: res.role,
          userId: res.role === 'admin' ? 'admin' : (res.tenant ? res.tenant.id : 'user'),
          tenantId: res.role === 'company' && res.tenant ? res.tenant.id : null,
          displayName: res.displayName || (res.tenant ? res.tenant.razaoSocial : 'Usuário'),
          cnpj: res.tenant ? res.tenant.cnpj : '',
          email: res.tenant ? res.tenant.email : '',
          impersonating: false,
          loginTime: new Date().toISOString()
        };

        this.setSession(session);

        if (res.role === 'company') {
          await this.syncLoadAll();
        }

        return { success: true, role: res.role, session, tenant: res.tenant };
      } catch (err) {
        return { success: false, error: err.error || 'Falha ao autenticar.', status: err.status, code: err.code };
      }
    },

    logout() {
      setAuthToken(null);
      this.setSession(null);
      _cache = {
        tenantId: null,
        company: null,
        employees: null,
        timecards: {},
        auditLogs: []
      };
      _pendingUpdates.clear();
      if (_syncTimer) clearTimeout(_syncTimer);
      if (_retryTimer) clearTimeout(_retryTimer);
    },

    // =========================================================================
    // MODO SUPORTE DO ADMIN (IMPERSONATION)
    // =========================================================================

    async impersonateTenant(tenantId) {
      const adminToken = getAuthToken();
      const currentSession = this.getSession();

      if (!currentSession || currentSession.role !== 'admin') {
        return { success: false, error: 'Apenas administradores podem entrar em modo de suporte.' };
      }

      try {
        const res = await apiRequest(`/api/admin/tenants/${tenantId}/impersonate`, {
          method: 'POST'
        });

        // Guarda o token de admin para poder voltar depois
        localStorage.setItem(STORAGE_KEYS.ADMIN_TOKEN, adminToken);
        setAuthToken(res.token);

        const impSession = {
          role: 'company',
          userId: 'admin',
          tenantId: res.tenant.id,
          displayName: res.tenant.razaoSocial,
          cnpj: res.tenant.cnpj,
          email: res.tenant.email,
          impersonating: true,
          originalAdminName: currentSession.displayName || 'Admin',
          loginTime: new Date().toISOString()
        };

        this.setSession(impSession);
        await this.syncLoadAll();

        return { success: true, session: impSession, tenant: res.tenant };
      } catch (err) {
        return { success: false, error: err.error || 'Erro ao entrar na conta da empresa.' };
      }
    },

    isImpersonating() {
      const sess = this.getSession();
      return !!(sess && sess.impersonating);
    },

    stopImpersonation() {
      const adminToken = localStorage.getItem(STORAGE_KEYS.ADMIN_TOKEN);
      if (adminToken) {
        setAuthToken(adminToken);
        localStorage.removeItem(STORAGE_KEYS.ADMIN_TOKEN);

        const adminSession = {
          role: 'admin',
          userId: 'admin',
          tenantId: null,
          displayName: 'Administrador',
          impersonating: false,
          loginTime: new Date().toISOString()
        };
        this.setSession(adminSession);
        _cache = { tenantId: null, company: null, employees: null, timecards: {}, auditLogs: [] };
        return adminSession;
      }
      return null;
    },

    exitImpersonation() {
      return this.stopImpersonation();
    },

    // =========================================================================
    // CARREGAMENTO E SINCRONIZAÇÃO COMPLETA DE DADOS (GET /api/data)
    // =========================================================================

    async syncLoadAll() {
      const sess = this.getSession();
      if (!sess || sess.role !== 'company') return;

      const tenantId = sess.tenantId;
      _cache.tenantId = tenantId;

      // 1. Tenta carregar do backup offline local primeiro para renderizar imediato
      this._loadLocalOfflineBackup(tenantId);

      // 2. Busca dados mais recentes do servidor
      try {
        this.emitStatus('saving', 'Carregando dados do servidor...');
        const res = await apiRequest('/api/data', { method: 'GET' });
        const data = res.data || {};

        if (data.company) {
          _cache.company = data.company;
        } else if (!_cache.company) {
          _cache.company = this._createDefaultCompany(sess);
        }

        if (Array.isArray(data.employees) && data.employees.length > 0) {
          _cache.employees = data.employees;
        } else if (!_cache.employees || _cache.employees.length === 0) {
          _cache.employees = this._createDefaultEmployees();
        }

        // Carrega timecards
        _cache.timecards = {};
        for (const [k, v] of Object.entries(data)) {
          if (k.startsWith('timecards:')) {
            const id = parseInt(k.replace('timecards:', ''), 10);
            if (id && Array.isArray(v)) {
              _cache.timecards[id] = v;
            }
          }
        }

        // Salva cópia local atualizada
        this._saveLocalOfflineBackup(tenantId);
        this.emitStatus('saved', 'Dados sincronizados com o servidor ✓');

        // Busca logs de auditoria em segundo plano
        this.fetchAuditLogs().catch(() => {});
      } catch (err) {
        if (err.isNetworkError) {
          this.emitStatus('offline', 'Modo offline ativado: utilizando dados salvos no aparelho.');
        } else {
          console.warn('Erro ao carregar dados remotos:', err);
        }
      }
    },

    _loadLocalOfflineBackup(tenantId) {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_CACHE_PREFIX + tenantId);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.company) _cache.company = parsed.company;
          if (parsed.employees) _cache.employees = parsed.employees;
          if (parsed.timecards) _cache.timecards = parsed.timecards;
          if (parsed.auditLogs) _cache.auditLogs = parsed.auditLogs;
        }
      } catch (e) {}
    },

    _saveLocalOfflineBackup(tenantId) {
      try {
        if (!tenantId) tenantId = this.getActiveTenantId();
        localStorage.setItem(STORAGE_KEYS.LOCAL_CACHE_PREFIX + tenantId, JSON.stringify({
          company: _cache.company,
          employees: _cache.employees,
          timecards: _cache.timecards,
          auditLogs: _cache.auditLogs,
          savedAt: new Date().toISOString()
        }));
      } catch (e) {}
    },

    _createDefaultCompany(sess) {
      const today = new Date();
      const firstDay = today.toISOString().slice(0, 8) + '01';
      return {
        empresa: sess ? (sess.displayName || 'Minha Empresa') : 'Minha Empresa',
        cnpj: sess ? (sess.cnpj || '') : '',
        endereco: '',
        inicioCiclo: firstDay
      };
    },

    _createDefaultEmployees() {
      const list = [];
      for (let i = 1; i <= 22; i++) {
        list.push({
          id: i,
          nome: '',
          funcao: '',
          matricula: '',
          ctps: '',
          escala: '6x1',
          ativo: false,
          cadastral: {}
        });
      }
      return list;
    },

    // =========================================================================
    // FILA DE SALVAMENTO DEBOUNCED COM TOLERÂNCIA A FALHAS (PUT /api/data/:key)
    // =========================================================================

    _queueSave(key, value) {
      const tenantId = this.getActiveTenantId();
      _pendingUpdates.set(key, value);

      // Atualiza backup local imediatamente
      this._saveLocalOfflineBackup(tenantId);
      this.emitStatus('saving', 'Salvando alterações...');

      if (_syncTimer) clearTimeout(_syncTimer);
      _syncTimer = setTimeout(() => {
        this._flushPendingSync();
      }, 500); // 500ms de debounce para digitar suavemente
    },

    async _flushPendingSync() {
      if (_pendingUpdates.size === 0 || _isSyncing) return;
      _isSyncing = true;

      const sess = this.getSession();
      if (!sess || sess.role !== 'company') {
        _isSyncing = false;
        return;
      }

      // Se houver apenas 1 chave, envia PUT /api/data/:key
      // Se houver múltiplas, envia PUT /api/data com lote de chaves
      const batchEntries = {};
      const sentKeys = [];
      for (const [k, v] of _pendingUpdates.entries()) {
        batchEntries[k] = v;
        sentKeys.push(k);
      }

      try {
        if (sentKeys.length === 1) {
          const singleKey = sentKeys[0];
          await apiRequest(`/api/data/${singleKey}`, {
            method: 'PUT',
            body: JSON.stringify({ value: batchEntries[singleKey] })
          });
        } else {
          await apiRequest('/api/data', {
            method: 'PUT',
            body: JSON.stringify({ entries: batchEntries })
          });
        }

        // Sucesso: remove da fila apenas o que já foi enviado
        sentKeys.forEach(k => _pendingUpdates.delete(k));
        _isSyncing = false;

        if (_pendingUpdates.size === 0) {
          this.emitStatus('saved', 'Salvo ✓');
        } else {
          // Há novas atualizações que entraram enquanto enviava
          this._flushPendingSync();
        }
      } catch (err) {
        _isSyncing = false;
        if (err.isNetworkError) {
          this.emitStatus('offline', 'Sem conexão: alterações guardadas localmente.');
          // Re-agenda tentativa automática para 6 segundos
          if (_retryTimer) clearTimeout(_retryTimer);
          _retryTimer = setTimeout(() => this._flushPendingSync(), 6000);
        } else {
          this.emitStatus('error', err.error || 'Erro ao sincronizar com o servidor.');
        }
      }
    },

    // =========================================================================
    // DADOS DA EMPRESA (COMPANY)
    // =========================================================================

    getCompany() {
      if (_cache.company) return _cache.company;
      const sess = this.getSession();
      _cache.company = this._createDefaultCompany(sess);
      return _cache.company;
    },

    saveCompany(companyData) {
      _cache.company = { ...companyData };
      this._queueSave('company', _cache.company);
      return _cache.company;
    },

    // =========================================================================
    // COLABORADORES (EMPLOYEES)
    // =========================================================================

    getEmployees() {
      if (_cache.employees && Array.isArray(_cache.employees) && _cache.employees.length > 0) {
        return _cache.employees;
      }
      _cache.employees = this._createDefaultEmployees();
      return _cache.employees;
    },

    saveEmployees(employees) {
      _cache.employees = employees;
      this._queueSave('employees', employees);
      return employees;
    },

    removeEmployee(employeeId) {
      const id = parseInt(employeeId, 10);
      const employees = this.getEmployees();
      const index = employees.findIndex(e => e.id === id);
      if (index === -1) return { success: false, error: 'Colaborador não encontrado.' };

      const employeeSnapshot = { ...employees[index] };
      const timecardSnapshot = this.getTimecard(id);
      const removedName = employeeSnapshot.nome || `Slot #${id}`;

      // 1. Limpa o cartão de ponto
      this.clearTimecard(id);

      // 2. Libera o slot mantendo a grade intacta
      if (id <= 22) {
        employees[index] = {
          id: id,
          nome: '',
          funcao: '',
          matricula: '',
          ctps: '',
          escala: '6x1',
          ativo: false,
          cadastral: {}
        };
      } else {
        employees.splice(index, 1);
      }

      this.saveEmployees(employees);

      // 3. Registra na trilha de auditoria antifraude com snapshot completo
      this.logAuditEvent({
        action: 'EXCLUSAO_COLABORADOR',
        severity: 'CRITICO',
        target: `#${id} - ${removedName}`,
        details: `Colaborador excluído com dupla confirmação. Slot #${id} liberado. Histórico de horas e cadastro arquivados no servidor.`,
        snapshot: {
          colaborador: employeeSnapshot,
          timecard: timecardSnapshot
        }
      });

      return { success: true, removedName, employees };
    },

    // =========================================================================
    // CARTÃO DE PONTO (TIMECARDS)
    // =========================================================================

    createEmptyTimecard() {
      const days = [];
      for (let i = 1; i <= 31; i++) {
        days.push({
          dia: i,
          e1: '',
          s1: '',
          e2: '',
          s2: '',
          evento: 'normal'
        });
      }
      return days;
    },

    getTimecard(employeeId) {
      const id = parseInt(employeeId, 10);
      if (_cache.timecards[id] && Array.isArray(_cache.timecards[id])) {
        return _cache.timecards[id];
      }
      const fresh = this.createEmptyTimecard();
      _cache.timecards[id] = fresh;
      return fresh;
    },

    saveTimecard(employeeId, daysData) {
      const id = parseInt(employeeId, 10);
      _cache.timecards[id] = daysData;
      this._queueSave(`timecards:${id}`, daysData);
      return daysData;
    },

    clearTimecard(employeeId) {
      const id = parseInt(employeeId, 10);
      let prev = null;
      try {
        prev = this.getTimecard(id);
      } catch (e) {}

      const fresh = this.createEmptyTimecard();
      this.saveTimecard(id, fresh);

      this.logAuditEvent({
        action: 'LIMPEZA_HORAS',
        severity: 'ALERTA',
        target: `Cartão de Ponto #${id}`,
        details: `Executada a macro limparHoras para o colaborador #${id}. Horários limpos no servidor.`,
        snapshot: { timecardAntes: prev }
      });

      return fresh;
    },

    // =========================================================================
    // TRILHA DE AUDITORIA ANTIFRAUDE (AUDIT TRAIL NO SERVIDOR)
    // =========================================================================

    async fetchAuditLogs(limit = 200) {
      try {
        const res = await apiRequest(`/api/audit?limit=${limit}`, { method: 'GET' });
        if (res && Array.isArray(res.logs)) {
          _cache.auditLogs = res.logs.map(l => ({
            ...l,
            dateFormatted: l.timestamp ? new Date(l.timestamp).toLocaleDateString('pt-BR') + ' ' + new Date(l.timestamp).toLocaleTimeString('pt-BR') : '-'
          }));
          this._saveLocalOfflineBackup();
        }
        return _cache.auditLogs;
      } catch (err) {
        return _cache.auditLogs || [];
      }
    },

    getAuditLogs() {
      return _cache.auditLogs || [];
    },

    async logAuditEvent(entry) {
      const sess = this.getSession();
      const now = new Date();
      const localEntry = {
        id: 'aud_' + Date.now(),
        timestamp: now.toISOString(),
        dateFormatted: now.toLocaleDateString('pt-BR') + ' ' + now.toLocaleTimeString('pt-BR'),
        action: entry.action || 'OPERACAO',
        severity: entry.severity || 'INFO',
        target: entry.target || 'Sistema',
        details: entry.details || '',
        user: {
          role: sess ? sess.role : 'desconhecido',
          name: sess ? (sess.displayName || sess.userId) : 'Sistema',
          isImpersonating: !!(sess && sess.impersonating)
        },
        snapshot: entry.snapshot || null
      };

      _cache.auditLogs.unshift(localEntry);
      this._saveLocalOfflineBackup();

      // Envia ao servidor
      try {
        await apiRequest('/api/audit', {
          method: 'POST',
          body: JSON.stringify({
            action: entry.action,
            severity: entry.severity,
            target: entry.target,
            details: entry.details,
            snapshot: entry.snapshot
          })
        });
      } catch (e) {
        // Se estiver offline, mantém na cópia local
      }

      return localEntry;
    },

    // =========================================================================
    // ALTERAÇÃO DE SENHAS
    // =========================================================================

    async changeCompanyPassword(oldPassword, newPassword) {
      try {
        const res = await apiRequest('/api/password', {
          method: 'POST',
          body: JSON.stringify({ oldPassword, newPassword })
        });
        return { success: true, ...res };
      } catch (err) {
        return { success: false, error: err.error || 'Erro ao alterar a senha da empresa.' };
      }
    },

    async changeAdminPassword(oldPassword, newPassword) {
      try {
        const res = await apiRequest('/api/admin/password', {
          method: 'POST',
          body: JSON.stringify({ oldPassword, newPassword })
        });
        return { success: true, ...res };
      } catch (err) {
        return { success: false, error: err.error || 'Erro ao alterar a senha do administrador.' };
      }
    },

    // =========================================================================
    // PAINEL DE GESTÃO DOS ASSINANTES (EXCLUSIVO SUPER ADMIN)
    // =========================================================================

    async getTenants() {
      try {
        const res = await apiRequest('/api/admin/tenants', { method: 'GET' });
        return res.tenants || [];
      } catch (err) {
        return [];
      }
    },

    async createTenant(data) {
      try {
        const res = await apiRequest('/api/admin/tenants', {
          method: 'POST',
          body: JSON.stringify(data)
        });
        return { success: true, tenant: res.tenant, senhaInicial: res.senhaInicial };
      } catch (err) {
        return { success: false, error: err.error || 'Erro ao cadastrar empresa.' };
      }
    },

    async updateTenant(id, updates) {
      try {
        const res = await apiRequest(`/api/admin/tenants/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(updates)
        });
        return { success: true, tenant: res.tenant };
      } catch (err) {
        return { success: false, error: err.error || 'Erro ao atualizar dados da empresa.' };
      }
    },

    async resetTenantPassword(id, newPassword) {
      try {
        const res = await apiRequest(`/api/admin/tenants/${id}/reset-password`, {
          method: 'POST',
          body: JSON.stringify({ newPassword })
        });
        return { success: true, novaSenha: res.novaSenha };
      } catch (err) {
        return { success: false, error: err.error || 'Erro ao redefinir a senha.' };
      }
    },

    async toggleTenantStatus(id) {
      const tenants = await this.getTenants();
      const current = tenants.find(t => t.id === id);
      if (!current) return null;
      const newStatus = current.status === 'ativo' ? 'bloqueado' : 'ativo';
      const res = await this.updateTenant(id, { status: newStatus });
      return res.success ? newStatus : null;
    },

    async deleteTenant(id, confirmCnpj) {
      try {
        const res = await apiRequest(`/api/admin/tenants/${id}`, {
          method: 'DELETE',
          body: JSON.stringify({ confirmCnpj })
        });
        return { success: true, ...res };
      } catch (err) {
        return { success: false, error: err.error || 'Erro ao excluir loja.' };
      }
    },

    async exportGlobalBackup() {
      try {
        const res = await apiRequest('/api/admin/backup', { method: 'GET' });
        return JSON.stringify(res, null, 2);
      } catch (err) {
        throw new Error(err.error || 'Erro ao gerar backup no servidor.');
      }
    },

    // Compatibilidade com inicialização do frontend
    async initDatabase() {
      // Quando abre o app com token existente, carrega dados em background
      const sess = this.getSession();
      if (sess && sess.role === 'company' && getAuthToken()) {
        await this.syncLoadAll();
      }
      return true;
    }
  };

  // Observador de eventos online para envio automático de pendências
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      StorageManager.emitStatus('saving', 'Conexão restabelecida. Enviando dados pendentes...');
      StorageManager._flushPendingSync();
    });
    window.addEventListener('offline', () => {
      StorageManager.emitStatus('offline', 'Você está offline. As alterações continuarão sendo salvas localmente.');
    });
  }

  return StorageManager;
});
