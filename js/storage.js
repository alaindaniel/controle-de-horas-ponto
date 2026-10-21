/**
 * Camada de Persistência, Autenticação e Banco de Dados Multi-Empresa (Multi-Tenant)
 * Suporta múltiplos assinantes com isolamento total de dados e Painel Administrativo.
 */

const STORAGE_KEYS = {
  DB_INITIALIZED: 'ponto_db_initialized_v2',
  ADMIN_CONFIG: 'ponto_admin_config_v2',
  TENANTS_LIST: 'ponto_tenants_list_v2',
  CURRENT_SESSION: 'ponto_current_session_v2',
  // Legados para migração automática:
  LEGACY_COMPANY: 'ponto_sys_company_v1',
  LEGACY_EMPLOYEES: 'ponto_sys_employees_v1',
  LEGACY_TIMECARDS: 'ponto_sys_timecards_v1',
  LEGACY_ADMISSIONS: 'ponto_sys_admissions_v1'
};

const StorageManager = {
  /**
   * Função utilitária de Hashing SHA-256 com fallback síncrono
   */
  async hashPassword(plainText) {
    if (!plainText) return '';
    try {
      if (typeof window !== 'undefined' && window.crypto && window.crypto.subtle) {
        const msgUint8 = new TextEncoder().encode(plainText);
        const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgUint8);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {
      console.warn('Web Crypto não disponível, usando hash fallback:', e);
    }
    // Fallback simples para ambientes sem Web Crypto
    let hash = 0;
    for (let i = 0; i < plainText.length; i++) {
      const char = plainText.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0;
    }
    return 'h_' + Math.abs(hash).toString(16);
  },

  /**
   * Normaliza textos para busca case-insensitive e sem acentos
   */
  normalizeText(str) {
    if (!str) return '';
    return str.toString()
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  },

  /**
   * Limpa CNPJ retornando apenas dígitos numéricos
   */
  cleanCnpj(cnpj) {
    return (cnpj || '').toString().replace(/\D/g, '');
  },

  /**
   * Inicializa o banco de dados caso seja o primeiro acesso
   */
  async initDatabase() {
    const isInit = localStorage.getItem(STORAGE_KEYS.DB_INITIALIZED);
    if (!isInit) {
      // 1. Cria credenciais padrão do Administrador (senha inicial: admin123)
      const adminHash = await this.hashPassword('admin123');
      const adminConfig = {
        username: 'admin',
        email: 'admin@pontogestao.com',
        passwordHash: adminHash,
        nome: 'Super Administrador',
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEYS.ADMIN_CONFIG, JSON.stringify(adminConfig));

      // 2. Cria empresa padrão de demonstração ("VIA TAQUALITO COMÉRCIO DE ALIMENTOS LTDA")
      const taqualitoHash = await this.hashPassword('123456');
      const defaultTenantId = 'tenant_taqualito_demo';
      const defaultTenant = {
        id: defaultTenantId,
        razaoSocial: 'VIA TAQUALITO COMÉRCIO DE ALIMENTOS LTDA',
        cnpj: '64.864.904/0001-48',
        email: 'contato@taqualito.com.br',
        passwordHash: taqualitoHash,
        status: 'ativo', // 'ativo' | 'bloqueado'
        plano: 'Profissional',
        valorMensalidade: 'R$ 149,90',
        vencimento: '2026-11-21',
        createdAt: new Date().toISOString(),
        notes: 'Empresa modelo pré-carregada da planilha original'
      };

      const tenants = [defaultTenant];
      localStorage.setItem(STORAGE_KEYS.TENANTS_LIST, JSON.stringify(tenants));

      // 3. Migra dados da empresa modelo para o tenant isolado
      this.migrateLegacyDataToTenant(defaultTenantId);

      localStorage.setItem(STORAGE_KEYS.DB_INITIALIZED, 'true');
    }
  },

  async initSaaS() {
    return await this.initDatabase();
  },

  /**
   * Migra dados legados (se existirem) para o tenant especificado
   */
  migrateLegacyDataToTenant(tenantId) {
    const legCompany = localStorage.getItem(STORAGE_KEYS.LEGACY_COMPANY);
    const legEmployees = localStorage.getItem(STORAGE_KEYS.LEGACY_EMPLOYEES);
    const legTimecards = localStorage.getItem(STORAGE_KEYS.LEGACY_TIMECARDS);
    const legAdmissions = localStorage.getItem(STORAGE_KEYS.LEGACY_ADMISSIONS);

    let compData = legCompany ? JSON.parse(legCompany) : (typeof INITIAL_COMPANY_DATA !== 'undefined' ? INITIAL_COMPANY_DATA : {});
    let empData = legEmployees ? JSON.parse(legEmployees) : (typeof INITIAL_EMPLOYEES !== 'undefined' ? INITIAL_EMPLOYEES : []);

    if ((!empData || empData.length === 0) && typeof require !== 'undefined') {
      try {
        const d = require('./data.js');
        if (d.INITIAL_EMPLOYEES) empData = d.INITIAL_EMPLOYEES;
        if (d.INITIAL_COMPANY_DATA) compData = d.INITIAL_COMPANY_DATA;
      } catch (e) {}
    }

    localStorage.setItem(this.getTenantKey(tenantId, 'company'), JSON.stringify(compData));
    localStorage.setItem(this.getTenantKey(tenantId, 'employees'), JSON.stringify(empData));
    if (legTimecards) localStorage.setItem(this.getTenantKey(tenantId, 'timecards'), legTimecards);
    if (legAdmissions) localStorage.setItem(this.getTenantKey(tenantId, 'admissions'), legAdmissions);
  },

  /**
   * Retorna a chave de armazenamento isolada por tenant
   */
  getTenantKey(tenantId, subKey) {
    return `ponto_tenant_${tenantId}_${subKey}`;
  },

  // =========================================================================
  // GESTÃO DE SESSÃO E AUTENTICAÇÃO
  // =========================================================================

  /**
   * Retorna a sessão ativa no momento
   */
  getSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CURRENT_SESSION);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error('Erro ao ler sessão:', e);
    }
    return null;
  },

  /**
   * Salva a sessão ativa
   */
  setSession(session) {
    localStorage.setItem(STORAGE_KEYS.CURRENT_SESSION, JSON.stringify(session));
  },

  /**
   * Encerra a sessão atual (Logout)
   */
  logout() {
    localStorage.removeItem(STORAGE_KEYS.CURRENT_SESSION);
  },

  /**
   * Realiza login no sistema verificando Admin ou Assinante (por CNPJ, Razão Social ou Email)
   */
  async login(identifier, password) {
    await this.initDatabase();

    const inputHash = await this.hashPassword(password);
    const normInput = this.normalizeText(identifier);
    const cleanDigits = this.cleanCnpj(identifier);

    // 1. Verifica se é o Administrador
    const adminConfig = this.getAdminConfig();
    if (adminConfig) {
      const matchAdmin = (normInput === this.normalizeText(adminConfig.username)) ||
                         (normInput === this.normalizeText(adminConfig.email));
      if (matchAdmin) {
        if (adminConfig.passwordHash === inputHash) {
          const session = {
            role: 'admin',
            userId: 'admin',
            displayName: adminConfig.nome || 'Administrador',
            email: adminConfig.email,
            tenantId: null,
            impersonating: false,
            loginTime: new Date().toISOString()
          };
          this.setSession(session);
          return { success: true, role: 'admin', session };
        } else {
          return { success: false, error: 'Senha de administrador incorreta.' };
        }
      }
    }

    // 2. Busca entre os Assinantes cadastrados
    const tenant = this.findTenantByIdentifier(identifier);
    if (!tenant) {
      return { success: false, error: 'Nenhuma empresa ou administrador encontrado com os dados informados.' };
    }

    // Verifica status da assinatura
    if (tenant.status === 'bloqueado') {
      return {
        success: false,
        error: 'Acesso suspenso ou bloqueado. Por favor, entre em contato com o administrador do sistema.'
      };
    }

    // Valida senha do assinante
    if (tenant.passwordHash !== inputHash) {
      return { success: false, error: 'Senha de acesso incorreta.' };
    }

    // Login do assinante com sucesso
    const session = {
      role: 'company',
      userId: tenant.id,
      tenantId: tenant.id,
      displayName: tenant.razaoSocial,
      cnpj: tenant.cnpj,
      email: tenant.email,
      impersonating: false,
      loginTime: new Date().toISOString()
    };
    this.setSession(session);

    // Registra evento de auditoria
    this.logAuditEvent({
      action: 'LOGIN_SISTEMA',
      severity: 'INFO',
      target: tenant.razaoSocial,
      details: `Login efetuado com sucesso via ${identifier}.`
    });

    return { success: true, role: 'company', session };
  },

  /**
   * Acesso como empresa (Impersonation) exclusivo do Administrador
   */
  impersonateTenant(tenantId) {
    const session = this.getSession();
    if (!session || session.role !== 'admin') {
      return { success: false, error: 'Apenas administradores podem acessar contas de clientes.' };
    }
    const tenant = this.getTenantById(tenantId);
    if (!tenant) {
      return { success: false, error: 'Empresa não encontrada.' };
    }

    const impSession = {
      role: 'company',
      userId: 'admin',
      tenantId: tenant.id,
      displayName: tenant.razaoSocial,
      cnpj: tenant.cnpj,
      email: tenant.email,
      impersonating: true,
      originalAdminName: session.displayName || 'Admin',
      loginTime: new Date().toISOString()
    };
    this.setSession(impSession);

    // Registra evento de auditoria antifraude na empresa acessada
    this.logAuditEvent({
      action: 'ACESSO_SUPORTE',
      severity: 'ALERTA',
      target: tenant.razaoSocial,
      details: `Sessão de suporte técnico iniciada pelo Administrador (${session.displayName || 'Admin'}). Todas as ações são monitoradas.`
    });

    return { success: true, session: impSession };
  },

  /**
   * Verifica se a sessão atual está em modo impersonação
   */
  isImpersonating() {
    const session = this.getSession();
    return !!(session && session.impersonating);
  },

  /**
   * Retorna ao Painel de Admin saindo do modo de personificação
   */
  stopImpersonation() {
    const session = this.getSession();
    if (session && session.impersonating) {
      const adminConfig = this.getAdminConfig();
      const adminSession = {
        role: 'admin',
        userId: 'admin',
        displayName: adminConfig.nome || 'Administrador',
        email: adminConfig.email,
        tenantId: null,
        impersonating: false,
        loginTime: new Date().toISOString()
      };
      this.setSession(adminSession);
      return adminSession;
    }
    return null;
  },

  exitImpersonation() {
    return this.stopImpersonation();
  },

  // =========================================================================
  // GESTÃO DO ADMINISTRADOR E SENHA
  // =========================================================================

  getAdminConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_CONFIG);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error('Erro ao ler admin config:', e);
    }
    return null;
  },

  saveAdminConfig(config) {
    localStorage.setItem(STORAGE_KEYS.ADMIN_CONFIG, JSON.stringify(config));
  },

  /**
   * Altera a senha do Administrador exigindo a senha atual
   */
  async changeAdminPassword(oldPassword, newPassword) {
    const admin = this.getAdminConfig();
    if (!admin) return { success: false, error: 'Configuração do administrador não encontrada.' };

    const oldHash = await this.hashPassword(oldPassword);
    if (admin.passwordHash !== oldHash) {
      return { success: false, error: 'Senha atual incorreta. A senha de administrador não foi alterada.' };
    }

    if (!newPassword || newPassword.length < 5) {
      return { success: false, error: 'A nova senha deve ter no mínimo 5 caracteres.' };
    }

    admin.passwordHash = await this.hashPassword(newPassword);
    admin.updatedAt = new Date().toISOString();
    this.saveAdminConfig(admin);
    return { success: true };
  },

  /**
   * Altera a senha da empresa logada (ou especificada por tenantId)
   */
  async changeCompanyPassword(arg1, arg2, arg3) {
    let tenantId, oldPassword, newPassword;
    if (arg3 !== undefined) {
      tenantId = arg1;
      oldPassword = arg2;
      newPassword = arg3;
    } else {
      tenantId = this.getActiveTenantId();
      oldPassword = arg1;
      newPassword = arg2;
    }

    const tenant = this.getTenantById(tenantId);
    if (!tenant) return { success: false, error: 'Empresa não encontrada.' };

    const oldHash = await this.hashPassword(oldPassword);
    if (tenant.passwordHash !== oldHash) {
      return { success: false, error: 'Senha atual incorreta.' };
    }

    if (!newPassword || newPassword.length < 4) {
      return { success: false, error: 'A nova senha deve ter pelo menos 4 caracteres.' };
    }

    tenant.passwordHash = await this.hashPassword(newPassword);
    this.updateTenant(tenant.id, tenant);

    this.logAuditEvent({
      action: 'ALTERACAO_SENHA',
      severity: 'ALERTA',
      target: tenant.razaoSocial,
      details: 'Senha de acesso da empresa atualizada com sucesso.'
    });

    return { success: true };
  },

  // =========================================================================
  // GESTÃO DE ASSINANTES (TENANTS / EMPRESAS)
  // =========================================================================

  getTenants() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.TENANTS_LIST);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error('Erro ao ler lista de assinantes:', e);
    }
    return [];
  },

  saveTenants(tenants) {
    localStorage.setItem(STORAGE_KEYS.TENANTS_LIST, JSON.stringify(tenants));
  },

  getTenantById(id) {
    return this.getTenants().find(t => t.id === id) || null;
  },

  /**
   * Busca assinante por CNPJ (formatado ou limpo), Razão Social ou Email
   */
  findTenantByIdentifier(identifier) {
    if (!identifier) return null;
    const norm = this.normalizeText(identifier);
    const clean = this.cleanCnpj(identifier);
    const tenants = this.getTenants();

    return tenants.find(t => {
      // 1. Match exato por dígitos de CNPJ
      if (clean && clean.length >= 8 && this.cleanCnpj(t.cnpj) === clean) return true;
      // 2. Match por CNPJ normalizado
      if (this.normalizeText(t.cnpj) === norm) return true;
      // 3. Match por Razão Social
      if (this.normalizeText(t.razaoSocial) === norm) return true;
      // 4. Match por Email
      if (this.normalizeText(t.email) === norm) return true;
      return false;
    }) || null;
  },

  /**
   * Cadastra um novo assinante
   */
  async createTenant(data) {
    const tenants = this.getTenants();

    // Valida unicidade de CNPJ / Razão Social
    const exists = this.findTenantByIdentifier(data.cnpj) || this.findTenantByIdentifier(data.razaoSocial);
    if (exists) {
      return { success: false, error: 'Já existe um assinante cadastrado com este CNPJ ou Razão Social.' };
    }

    const tenantId = 'tenant_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    const passwordHash = await this.hashPassword(data.senha || '123456');

    const newTenant = {
      id: tenantId,
      razaoSocial: data.razaoSocial.trim(),
      cnpj: data.cnpj.trim(),
      email: (data.email || '').trim(),
      passwordHash: passwordHash,
      status: data.status || 'ativo',
      plano: data.plano || 'Profissional',
      valorMensalidade: data.valorMensalidade || 'R$ 149,90',
      vencimento: data.vencimento || '',
      createdAt: new Date().toISOString(),
      notes: data.notes || ''
    };

    tenants.push(newTenant);
    this.saveTenants(tenants);

    // Inicializa dados isolados da nova empresa
    const initialCompany = {
      empresa: newTenant.razaoSocial,
      cnpj: newTenant.cnpj,
      endereco: data.endereco || '',
      inicioCiclo: data.inicioCiclo || new Date().toISOString().slice(0, 8) + '01'
    };
    localStorage.setItem(this.getTenantKey(tenantId, 'company'), JSON.stringify(initialCompany));

    // Inicializa 22 slots vazios prontos para cadastro de funcionários
    const emptyEmployees = [];
    for (let i = 1; i <= 22; i++) {
      emptyEmployees.push({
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
    localStorage.setItem(this.getTenantKey(tenantId, 'employees'), JSON.stringify(emptyEmployees));

    return { success: true, tenant: newTenant };
  },

  /**
   * Atualiza dados de um assinante
   */
  updateTenant(id, updates) {
    const tenants = this.getTenants();
    const index = tenants.findIndex(t => t.id === id);
    if (index === -1) return { success: false, error: 'Assinante não encontrado.' };

    tenants[index] = { ...tenants[index], ...updates };
    this.saveTenants(tenants);

    // Se mudou Razão Social ou CNPJ, atualiza também a config interna da empresa
    if (updates.razaoSocial || updates.cnpj) {
      const compKey = this.getTenantKey(id, 'company');
      const curComp = JSON.parse(localStorage.getItem(compKey) || '{}');
      if (updates.razaoSocial) curComp.empresa = updates.razaoSocial;
      if (updates.cnpj) curComp.cnpj = updates.cnpj;
      localStorage.setItem(compKey, JSON.stringify(curComp));
    }

    return { success: true, tenant: tenants[index] };
  },

  /**
   * Alterna status (Ativo <-> Bloqueado) de um assinante
   */
  toggleTenantStatus(id) {
    const tenant = this.getTenantById(id);
    if (!tenant) return null;
    const newStatus = tenant.status === 'ativo' ? 'bloqueado' : 'ativo';
    this.updateTenant(id, { status: newStatus });
    return newStatus;
  },

  /**
   * Reseta a senha de um assinante pelo Administrador
   */
  async resetTenantPassword(id, newPassword) {
    const tenant = this.getTenantById(id);
    if (!tenant) return { success: false, error: 'Assinante não encontrado.' };
    const hash = await this.hashPassword(newPassword);
    return this.updateTenant(id, { passwordHash: hash });
  },

  /**
   * Exclui um assinante e remove todos os seus dados isolados
   */
  deleteTenant(id) {
    let tenants = this.getTenants();
    tenants = tenants.filter(t => t.id !== id);
    this.saveTenants(tenants);

    // Remove chaves isoladas da empresa
    localStorage.removeItem(this.getTenantKey(id, 'company'));
    localStorage.removeItem(this.getTenantKey(id, 'employees'));
    localStorage.removeItem(this.getTenantKey(id, 'timecards'));
    localStorage.removeItem(this.getTenantKey(id, 'admissions'));
    return { success: true };
  },

  // =========================================================================
  // DADOS ESPECÍFICOS DO TENANT LOGADO (ISOLAMENTO COMPLETO)
  // =========================================================================

  /**
   * Retorna o ID do tenant em contexto (ou o tenant padrão se admin estiver personificando)
   */
  getActiveTenantId() {
    const session = this.getSession();
    if (session && session.tenantId) {
      return session.tenantId;
    }
    // Fallback para a empresa modelo
    const tenants = this.getTenants();
    return (tenants.length > 0) ? tenants[0].id : 'tenant_taqualito_demo';
  },

  /**
   * Obtém os dados da empresa do tenant ativo
   */
  getCompany() {
    const tenantId = this.getActiveTenantId();
    try {
      const raw = localStorage.getItem(this.getTenantKey(tenantId, 'company'));
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error('Erro ao ler empresa do tenant:', e);
    }
    const tenant = this.getTenantById(tenantId);
    return {
      empresa: tenant ? tenant.razaoSocial : 'Minha Empresa',
      cnpj: tenant ? tenant.cnpj : '',
      endereco: '',
      inicioCiclo: '2026-06-21'
    };
  },

  /**
   * Salva os dados da empresa do tenant ativo
   */
  saveCompany(companyData) {
    const tenantId = this.getActiveTenantId();
    localStorage.setItem(this.getTenantKey(tenantId, 'company'), JSON.stringify(companyData));

    // Sincroniza também na lista de tenants caso o nome tenha mudado
    const tenant = this.getTenantById(tenantId);
    if (tenant && (tenant.razaoSocial !== companyData.empresa || tenant.cnpj !== companyData.cnpj)) {
      this.updateTenant(tenantId, {
        razaoSocial: companyData.empresa,
        cnpj: companyData.cnpj
      });
    }
  },

  /**
   * Obtém os funcionários do tenant ativo
   */
  getEmployees() {
    const tenantId = this.getActiveTenantId();
    try {
      const raw = localStorage.getItem(this.getTenantKey(tenantId, 'employees'));
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) return list;
      }
    } catch (e) {
      console.error('Erro ao ler funcionários do tenant:', e);
    }
    // Cria 22 slots vazios se não houver
    const empty = [];
    for (let i = 1; i <= 22; i++) {
      empty.push({ id: i, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} });
    }
    this.saveEmployees(empty);
    return empty;
  },

  /**
   * Salva os funcionários do tenant ativo
   */
  saveEmployees(employees) {
    const tenantId = this.getActiveTenantId();
    localStorage.setItem(this.getTenantKey(tenantId, 'employees'), JSON.stringify(employees));
  },

  /**
   * Obtém o cartão de ponto de um colaborador do tenant ativo
   */
  getTimecard(employeeId) {
    const tenantId = this.getActiveTenantId();
    try {
      const raw = localStorage.getItem(this.getTenantKey(tenantId, 'timecards'));
      const allCards = raw ? JSON.parse(raw) : {};
      if (allCards[employeeId] && Array.isArray(allCards[employeeId])) {
        return allCards[employeeId];
      }
    } catch (e) {
      console.error('Erro ao ler cartão do tenant:', e);
    }
    return this.createEmptyTimecard();
  },

  /**
   * Salva o cartão de ponto de um colaborador do tenant ativo
   */
  saveTimecard(employeeId, daysData) {
    const tenantId = this.getActiveTenantId();
    try {
      const raw = localStorage.getItem(this.getTenantKey(tenantId, 'timecards'));
      const allCards = raw ? JSON.parse(raw) : {};
      allCards[employeeId] = daysData;
      localStorage.setItem(this.getTenantKey(tenantId, 'timecards'), JSON.stringify(allCards));
    } catch (e) {
      console.error('Erro ao salvar cartão do tenant:', e);
    }
  },

  /**
   * Limpa as horas de um colaborador (macro limparHoras)
   */
  clearTimecard(employeeId) {
    let prev = null;
    try {
      prev = this.getTimecard(employeeId);
    } catch(e) {}

    const fresh = this.createEmptyTimecard();
    this.saveTimecard(employeeId, fresh);

    this.logAuditEvent({
      action: 'LIMPEZA_HORAS',
      severity: 'ALERTA',
      target: `Cartão de Ponto #${employeeId}`,
      details: `Executada a macro limparHoras para o colaborador #${employeeId}. Horários limpos e eventos redefinidos para normal.`,
      snapshot: { timecardAntes: prev }
    });

    return fresh;
  },

  /**
   * Remove um colaborador do tenant ativo e limpa seu cartão de ponto
   * Arquiva snapshot completo nos logs de auditoria contra fraudes
   */
  removeEmployee(employeeId) {
    const id = parseInt(employeeId, 10);
    let employees = this.getEmployees();
    const index = employees.findIndex(e => e.id === id);
    if (index === -1) return { success: false, error: 'Colaborador não encontrado.' };

    const employeeSnapshot = { ...employees[index] };
    const timecardSnapshot = this.getTimecard(id);
    const removedName = employeeSnapshot.nome || `Slot #${id}`;

    // Limpa os registros de ponto do colaborador
    this.clearTimecard(id);

    // Se estiver entre os 22 slots originais da planilha, reseta o slot para ficar vago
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
      // Se for além do 22, remove da lista
      employees.splice(index, 1);
    }

    this.saveEmployees(employees);

    // Registra evento na Trilha de Auditoria Antifraude com o snapshot do colaborador
    this.logAuditEvent({
      action: 'EXCLUSAO_COLABORADOR',
      severity: 'CRITICO',
      target: `#${id} - ${removedName}`,
      details: `Colaborador excluído mediante dupla confirmação. Slot #${id} liberado. Histórico e espelho de horas arquivados para comprovação de auditoria.`,
      snapshot: {
        colaborador: employeeSnapshot,
        timecard: timecardSnapshot
      }
    });

    return { success: true, removedName, employees };
  },

  // =========================================================================
  // TRILHA DE AUDITORIA & REGISTROS CONTRA FRAUDE (AUDIT TRAIL)
  // =========================================================================

  /**
   * Retorna os logs de auditoria do tenant ativo
   */
  getAuditLogs() {
    const tenantId = this.getActiveTenantId();
    try {
      const raw = localStorage.getItem(this.getTenantKey(tenantId, 'audit_logs'));
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.error('Erro ao ler logs de auditoria:', e);
    }
    return [];
  },

  /**
   * Salva os logs de auditoria do tenant ativo
   */
  saveAuditLogs(logs) {
    const tenantId = this.getActiveTenantId();
    localStorage.setItem(this.getTenantKey(tenantId, 'audit_logs'), JSON.stringify(logs));
  },

  /**
   * Registra um novo evento na trilha de auditoria
   */
  logAuditEvent(entry) {
    const logs = this.getAuditLogs();
    const session = this.getSession();

    const now = new Date();
    const dateFormatted = now.toLocaleDateString('pt-BR') + ' ' + now.toLocaleTimeString('pt-BR');

    const logEntry = {
      id: 'audit_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      timestamp: now.toISOString(),
      dateFormatted: dateFormatted,
      action: entry.action || 'OPERACAO',
      severity: entry.severity || 'INFO', // 'CRITICO' | 'ALERTA' | 'INFO'
      target: entry.target || 'Sistema',
      details: entry.details || '',
      user: {
        role: session ? session.role : 'desconhecido',
        name: session ? (session.displayName || session.userId) : 'Sistema',
        tenantId: this.getActiveTenantId(),
        isImpersonating: !!(session && session.impersonating)
      },
      clientInfo: typeof navigator !== 'undefined' ? {
        platform: navigator.platform || 'Web',
        userAgent: navigator.userAgent ? navigator.userAgent.slice(0, 100) : ''
      } : {},
      snapshot: entry.snapshot || null
    };

    // Insere no início para cronologia decrescente
    logs.unshift(logEntry);

    // Mantém até 500 registros por empresa para auditoria de longo prazo
    if (logs.length > 500) logs.pop();

    this.saveAuditLogs(logs);
    return logEntry;
  },

  createEmptyTimecard() {
    const days = [];
    for (let i = 1; i <= 31; i++) {
      days.push({
        dayIndex: i,
        evento: 'normal',
        entrada: '',
        intervaloSaida: '',
        intervaloRetorno: '',
        saida: ''
      });
    }
    return days;
  },

  // =========================================================================
  // BACKUP E RESTAURAÇÃO GLOBAL DO SAAS
  // =========================================================================

  /**
   * Exporta todo o banco de dados do sistema (todas as empresas, admin e cartões)
   */
  exportGlobalBackup() {
    const tenants = this.getTenants();
    const tenantsData = {};

    tenants.forEach(t => {
      tenantsData[t.id] = {
        company: JSON.parse(localStorage.getItem(this.getTenantKey(t.id, 'company')) || '{}'),
        employees: JSON.parse(localStorage.getItem(this.getTenantKey(t.id, 'employees')) || '[]'),
        timecards: JSON.parse(localStorage.getItem(this.getTenantKey(t.id, 'timecards')) || '{}'),
        admissions: JSON.parse(localStorage.getItem(this.getTenantKey(t.id, 'admissions')) || '{}')
      };
    });

    const fullBackup = {
      system: 'PontoGestao_Pro_SaaS',
      version: '2.0',
      timestamp: new Date().toISOString(),
      adminConfig: this.getAdminConfig(),
      tenantsList: tenants,
      tenantsData: tenantsData
    };

    const blob = new Blob([JSON.stringify(fullBackup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_saas_ponto_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  /**
   * Restaura o backup global
   */
  importGlobalBackup(jsonString) {
    try {
      const data = JSON.parse(jsonString);
      if (data.adminConfig) this.saveAdminConfig(data.adminConfig);
      if (data.tenantsList) this.saveTenants(data.tenantsList);

      if (data.tenantsData) {
        Object.keys(data.tenantsData).forEach(tId => {
          const tData = data.tenantsData[tId];
          if (tData.company) localStorage.setItem(this.getTenantKey(tId, 'company'), JSON.stringify(tData.company));
          if (tData.employees) localStorage.setItem(this.getTenantKey(tId, 'employees'), JSON.stringify(tData.employees));
          if (tData.timecards) localStorage.setItem(this.getTenantKey(tId, 'timecards'), JSON.stringify(tData.timecards));
          if (tData.admissions) localStorage.setItem(this.getTenantKey(tId, 'admissions'), JSON.stringify(tData.admissions));
        });
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = StorageManager;
}
if (typeof window !== 'undefined') {
  window.StorageManager = StorageManager;
}

