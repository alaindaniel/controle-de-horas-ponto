/**
 * Controlador Principal da Aplicação
 * Gerencia autenticação, multi-tenancy, navegação com histórico (Voltar/Início),
 * layout estilo Fechamento de Caixa 2026, cálculo de horas, relatórios e impressão.
 */

document.addEventListener('DOMContentLoaded', () => {
  // Estado Global da Aplicação
  const state = {
    session: StorageManager.getSession(),
    currentView: sessionStorage.getItem('ponto_active_view') || 'view-home',
    viewHistory: ['view-home'],
    activeEmployeeId: 1,
    company: StorageManager.getCompany(),
    employees: StorageManager.getEmployees(),
    cycleDates: [],
    adminFilter: {
      search: '',
      status: 'todos'
    },
    auditFilter: {
      search: '',
      severity: 'ALL'
    }
  };

  // Inicialização Geral
  init();

  async function init() {
    await StorageManager.initDatabase();
    state.session = StorageManager.getSession();
    reloadTenantData();
    populateSelectOptions();
    bindGlobalEvents();
    bindNavigationEvents();
    bindRemoveEmployeeEvents();
    bindAuditEvents();
    bindAuthAndAdminEvents();
    setupSaveStatusIndicator();
    updateAuthUI();
  }

  // Recarrega dados isolados da empresa/tenant ativa
  function reloadTenantData() {
    state.company = StorageManager.getCompany();
    state.employees = StorageManager.getEmployees();
    state.cycleDates = CalculoPonto.gerarDatasCiclo(state.company.inicioCiclo);
  }

  // Atualiza a interface de acordo com a sessão ativa (Admin, Empresa ou Deslogado)
  function updateAuthUI() {
    state.session = StorageManager.getSession();
    const body = document.body;
    const impBanner = document.getElementById('impersonation-banner');
    const tabNavAdmin = document.getElementById('tab-nav-admin');
    const btnOpenChangeAdmin = document.getElementById('btn-open-change-admin-password');
    const btnOpenChangeCompany = document.getElementById('btn-open-change-company-password');
    const userDisplayName = document.getElementById('user-display-name');
    const userRoleBadge = document.getElementById('user-role-badge');
    const sidebarRoleBadge = document.getElementById('sidebar-role-badge');
    const sidebarUserName = document.getElementById('sidebar-user-name');
    const sidebarCompName = document.getElementById('sidebar-company-name');
    const sidebarCycleBadge = document.getElementById('sidebar-cycle-badge');

    if (!state.session) {
      // NÃO AUTENTICADO: tela de login
      body.classList.add('not-authenticated');
      body.classList.remove('authenticated');
      if (impBanner) impBanner.style.display = 'none';
      switchView('view-login', false);
      return;
    }

    // AUTENTICADO: exibe layout completo (Sidebar e Header)
    body.classList.remove('not-authenticated');
    body.classList.add('authenticated');

    if (state.session.role === 'admin') {
      // PERFIL SUPER ADMIN
      if (tabNavAdmin) tabNavAdmin.style.display = 'flex';
      if (btnOpenChangeAdmin) btnOpenChangeAdmin.style.display = 'inline-flex';
      if (btnOpenChangeCompany) btnOpenChangeCompany.style.display = 'none';

      if (StorageManager.isImpersonating()) {
        // Modo Suporte / Impersonação de empresa cliente
        if (impBanner) impBanner.style.display = 'flex';
        const impTenantName = document.getElementById('impersonation-tenant-name');
        if (impTenantName) impTenantName.textContent = state.session.tenant?.razaoSocial || 'Empresa Cliente';

        if (userRoleBadge) {
          userRoleBadge.textContent = 'Admin (Suporte)';
          userRoleBadge.className = 'user-role-tag warning';
        }
        if (sidebarRoleBadge) sidebarRoleBadge.textContent = 'Admin (Suporte)';
        if (userDisplayName) userDisplayName.textContent = `${state.session.user?.nome || 'Admin'} ➔ ${state.session.tenant?.razaoSocial}`;
        if (sidebarUserName) sidebarUserName.textContent = state.session.tenant?.razaoSocial || 'Empresa';
      } else {
        // Super Admin Pleno
        if (impBanner) impBanner.style.display = 'none';
        if (userRoleBadge) {
          userRoleBadge.textContent = 'Super Admin';
          userRoleBadge.className = 'user-role-tag admin';
        }
        if (sidebarRoleBadge) sidebarRoleBadge.textContent = 'Super Admin';
        if (userDisplayName) userDisplayName.textContent = state.session.user?.nome || 'Administrador Geral';
        if (sidebarUserName) sidebarUserName.textContent = 'Administrador do Sistema';
      }

      reloadTenantData();
      renderHeaderInfo();
      refreshCompanyForm();
      renderAdminPanel();

      // Restaura a view ativa salva
      let targetView = state.currentView;
      if (!targetView || targetView === 'view-login') {
        targetView = StorageManager.isImpersonating() ? 'view-home' : 'view-admin';
      }
      switchView(targetView, false);

    } else {
      // PERFIL EMPRESA / CLIENTE
      if (impBanner) impBanner.style.display = 'none';
      if (tabNavAdmin) tabNavAdmin.style.display = 'none'; // Estritamente oculto para empresas!
      if (btnOpenChangeAdmin) btnOpenChangeAdmin.style.display = 'none';
      if (btnOpenChangeCompany) btnOpenChangeCompany.style.display = 'inline-flex';

      const razao = state.session.tenant?.razaoSocial || state.company.empresa || 'Minha Empresa';
      if (userRoleBadge) {
        userRoleBadge.textContent = 'Empresa';
        userRoleBadge.className = 'user-role-tag company';
      }
      if (sidebarRoleBadge) sidebarRoleBadge.textContent = 'Empresa';
      if (userDisplayName) userDisplayName.textContent = razao;
      if (sidebarUserName) sidebarUserName.textContent = razao;

      reloadTenantData();
      renderHeaderInfo();
      refreshCompanyForm();

      // Bloqueia qualquer acesso indevido à área admin
      let targetView = state.currentView;
      if (!targetView || targetView === 'view-login' || targetView === 'view-admin') {
        targetView = 'view-home';
      }
      switchView(targetView, false);
    }

    if (sidebarCompName) sidebarCompName.textContent = state.company.empresa || 'Empresa';
    if (sidebarCycleBadge) sidebarCycleBadge.textContent = `Ciclo: ${state.company.inicioCiclo || '2026'}`;
  }

  // Preenche opções estáticas de selects
  function populateSelectOptions() {
    const admFuncaoSelect = document.getElementById('adm-funcao');
    const editEmpFuncaoSelect = document.getElementById('edit-emp-funcao');
    const admInstrucaoSelect = document.getElementById('adm-instrucao');

    if (admFuncaoSelect) {
      admFuncaoSelect.innerHTML = FUNCOES_DISPONIVEIS.map(f => `<option value="${f}">${f}</option>`).join('');
    }
    if (editEmpFuncaoSelect) {
      editEmpFuncaoSelect.innerHTML = FUNCOES_DISPONIVEIS.map(f => `<option value="${f}">${f}</option>`).join('');
    }
    if (admInstrucaoSelect) {
      admInstrucaoSelect.innerHTML = GRAUS_INSTRUCAO.map(g => `<option value="${g}">${g}</option>`).join('');
    }

    refreshCompanyForm();
  }

  // Atualiza campos do formulário da empresa
  function refreshCompanyForm() {
    const inpEmpresa = document.getElementById('inp-home-empresa');
    const inpCnpj = document.getElementById('inp-home-cnpj');
    const inpEndereco = document.getElementById('inp-home-endereco');
    const inpInicio = document.getElementById('inp-home-iniciociclo');

    if (inpEmpresa) inpEmpresa.value = state.company.empresa || '';
    if (inpCnpj) inpCnpj.value = state.company.cnpj || '';
    if (inpEndereco) inpEndereco.value = state.company.endereco || '';
    if (inpInicio) inpInicio.value = state.company.inicioCiclo || '2026-06-21';
  }

  // Atualiza cabeçalho geral
  function renderHeaderInfo() {
    const firstDate = state.cycleDates[0] ? state.cycleDates[0].label.split(' - ')[0] + '/' + state.cycleDates[0].year : '';
    const lastDate = state.cycleDates[30] ? state.cycleDates[30].label.split(' - ')[0] + '/' + state.cycleDates[30].year : '';
    const cycleStr = `Ciclo: ${firstDate} a ${lastDate}`;

    const hdrEmpresa = document.getElementById('hdr-empresa-name');
    const hdrCycle = document.getElementById('hdr-cycle-info');
    const admSubhead = document.getElementById('adm-empresa-subhead');
    const resEmpresa = document.getElementById('resumo-empresa-lbl');
    const resCnpj = document.getElementById('resumo-cnpj-lbl');
    const resPeriodo = document.getElementById('resumo-periodo-lbl');

    if (hdrEmpresa) hdrEmpresa.textContent = state.company.empresa || 'Empresa';
    if (hdrCycle) hdrCycle.textContent = cycleStr;
    if (admSubhead) admSubhead.textContent = `${state.company.empresa} | CNPJ: ${state.company.cnpj}`;

    if (resEmpresa) resEmpresa.textContent = state.company.empresa;
    if (resCnpj) resCnpj.textContent = state.company.cnpj;
    if (resPeriodo) resPeriodo.textContent = `De: ${firstDate} a ${lastDate}`;
  }

  // ==========================================================================
  // NAVEGAÇÃO ENTRE TELAS, HISTÓRICO & BREADCRUMBS
  // ==========================================================================

  function switchView(targetViewId, addToHistory = true) {
    if (!state.session && targetViewId !== 'view-login') {
      targetViewId = 'view-login';
    }

    if (state.session && state.session.role === 'company' && targetViewId === 'view-admin') {
      showToast('Acesso negado: área exclusiva do Administrador do Sistema.', 'danger');
      targetViewId = 'view-home';
    }

    // Registra histórico para os botões "Voltar"
    if (addToHistory && targetViewId !== 'view-login' && state.currentView !== targetViewId) {
      state.viewHistory.push(state.currentView);
      if (state.viewHistory.length > 20) state.viewHistory.shift();
    }

    state.currentView = targetViewId;
    if (targetViewId !== 'view-login') {
      sessionStorage.setItem('ponto_active_view', targetViewId);
    }

    // Atualiza classes de visibilidade
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
    document.querySelectorAll('.sidebar-nav-item, .nav-tab').forEach(tab => tab.classList.remove('active'));

    const targetSection = document.getElementById(targetViewId);
    if (targetSection) targetSection.classList.add('active');

    // Destaca aba ativa na sidebar
    const matchingTabs = document.querySelectorAll(`[data-target="${targetViewId}"]`);
    matchingTabs.forEach(t => t.classList.add('active'));

    // Atualiza Breadcrumb no Header Superior
    updateBreadcrumb(targetViewId);

    // Refresh dos dados específicos da tela
    refreshActiveView();

    // Rola para o topo do conteúdo
    const mainWrap = document.getElementById('app-main-content');
    if (mainWrap) mainWrap.scrollTop = 0;
  }

  function updateBreadcrumb(viewId) {
    const titleEl = document.getElementById('header-breadcrumb-title');
    if (!titleEl) return;

    const emp = state.employees.find(e => e.id === state.activeEmployeeId);
    const empName = emp && emp.nome ? emp.nome : `Slot #${state.activeEmployeeId}`;

    const breadcrumbs = {
      'view-home': 'Início / Colaboradores',
      'view-cartao': `Cartão de Ponto / ${empName}`,
      'view-resumo': 'Resumo Geral de Horas',
      'view-folha': `Folha de Ponto / ${empName}`,
      'view-admissao': 'Ficha de Admissão de Funcionário',
      'view-auditoria': 'Trilha de Auditoria Antifraude & Conformidade Legal',
      'view-admin': 'Painel de Gestão dos Assinantes (Admin)'
    };

    titleEl.textContent = breadcrumbs[viewId] || 'PontoGestão Pro';
  }

  // Volta para a tela anterior
  function goBack() {
    if (state.viewHistory.length > 0) {
      const prev = state.viewHistory.pop();
      if (prev && prev !== state.currentView) {
        switchView(prev, false);
        return;
      }
    }
    // Fallback: volta para a tela inicial
    goHome();
  }

  // Volta direto para a tela principal (Home)
  function goHome() {
    switchView('view-home');
  }

  function refreshActiveView() {
    if (state.currentView === 'view-admin') {
      renderAdminPanel();
    } else if (state.currentView === 'view-auditoria') {
      renderAuditLogs();
    } else if (state.currentView === 'view-resumo') {
      renderResumoHoras();
    } else if (state.currentView === 'view-cartao') {
      renderTimecard();
    } else if (state.currentView === 'view-folha') {
      renderFolhaPontoSingle();
    } else if (state.currentView === 'view-home') {
      renderEmployeesGrid();
    }
  }

  // ==========================================================================
  // PAINEL ADMINISTRATIVO (SUPER ADMIN)
  // ==========================================================================

  
  // Indicador de Sincronização / Salvamento na Nuvem
  function setupSaveStatusIndicator() {
    const pill = document.getElementById('save-status-indicator');
    const icon = document.getElementById('save-status-icon');
    const text = document.getElementById('save-status-text');
    if (!pill || !icon || !text) return;

    StorageManager.onStatusChange(({ status, message }) => {
      pill.className = 'header-pill save-status-pill';
      if (status === 'saved') {
        pill.classList.add('save-synced');
        icon.textContent = '✓';
        text.textContent = 'Salvo';
        pill.title = message || 'Dados salvos no servidor com sucesso';
      } else if (status === 'saving') {
        pill.classList.add('save-saving');
        icon.textContent = '⏳';
        text.textContent = 'Salvando...';
        pill.title = message || 'Enviando alterações para a nuvem';
      } else if (status === 'offline') {
        pill.classList.add('save-offline');
        icon.textContent = '⚡';
        text.textContent = 'Offline';
        pill.title = message || 'Sem internet: dados guardados neste aparelho';
      } else if (status === 'error') {
        pill.classList.add('save-error');
        icon.textContent = '⚠️';
        text.textContent = 'Erro ao salvar';
        pill.title = message || 'Erro ao sincronizar';
      }
    });
  }

  function showGeneratedPasswordModal(senha) {
    const modal = document.getElementById('modal-show-generated-password');
    const box = document.getElementById('box-generated-password');
    const btnCopy = document.getElementById('btn-copy-generated-password');
    if (!modal || !box) {
      alert('Nova Senha Gerada: ' + senha);
      return;
    }
    box.textContent = senha;
    if (btnCopy) {
      btnCopy.onclick = () => {
        navigator.clipboard.writeText(senha).then(() => {
          showToast('Senha copiada para a área de transferência!', 'success');
        }).catch(() => {
          showToast('Não foi possível copiar automaticamente.', 'warning');
        });
      };
    }
    modal.classList.add('active');
  }

  let pendingDeleteTenant = null;
  function openConfirmDeleteTenantModal(tenant) {
    const modal = document.getElementById('modal-confirm-delete-tenant');
    const nameEl = document.getElementById('delete-tenant-target-name');
    const expEl = document.getElementById('delete-tenant-expected-cnpj');
    const inp = document.getElementById('inp-confirm-delete-cnpj');
    const btn = document.getElementById('btn-confirm-delete-tenant-btn');
    if (!modal) return;

    pendingDeleteTenant = tenant;
    const cleanCnpj = (tenant.cnpj || '').replace(/\D/g, '');

    if (nameEl) nameEl.textContent = tenant.razaoSocial;
    if (expEl) expEl.textContent = 'CNPJ esperado: ' + (tenant.cnpj || cleanCnpj);
    if (inp) {
      inp.value = '';
      inp.focus();
    }
    if (btn) {
      btn.disabled = true;
      btn.style.opacity = '0.5';
    }

    if (inp && btn) {
      inp.oninput = (e) => {
        const val = e.target.value.replace(/\D/g, '');
        if (val === cleanCnpj) {
          btn.disabled = false;
          btn.style.opacity = '1';
        } else {
          btn.disabled = true;
          btn.style.opacity = '0.5';
        }
      };
    }

    if (btn) {
      btn.onclick = async () => {
        if (!pendingDeleteTenant) return;
        const res = await StorageManager.deleteTenant(pendingDeleteTenant.id, cleanCnpj);
        if (res.success) {
          modal.classList.remove('active');
          showToast(`Loja "${pendingDeleteTenant.razaoSocial}" excluída definitivamente.`, 'success');
          pendingDeleteTenant = null;
          renderAdminPanel();
        } else {
          showToast(res.error || 'Erro ao excluir loja.', 'danger');
        }
      };
    }

    modal.classList.add('active');
  }

  async function renderAdminPanel() {
    if (!state.session || state.session.role !== 'admin') return;

    const tenants = await StorageManager.getTenants();

    // KPIs do SaaS
    const totalTenants = tenants.length;
    const activeTenants = tenants.filter(t => t.status === 'ativo').length;
    const blockedTenants = tenants.filter(t => t.status === 'bloqueado').length;

    // Cálculo do MRR (Receita Recorrente Mensal)
    const mrr = tenants
      .filter(t => t.status === 'ativo')
      .reduce((acc, t) => {
        const cleaned = String(t.valorMensal || t.valorMensalidade || '0').replace(/[^\d,.-]/g, '').replace(',', '.');
        const num = parseFloat(cleaned) || 0;
        return acc + num;
      }, 0);

    const kpiTotal = document.getElementById('kpi-total-tenants');
    const kpiActive = document.getElementById('kpi-active-tenants');
    const kpiBlocked = document.getElementById('kpi-blocked-tenants');
    const kpiMrr = document.getElementById('kpi-mrr-estimate');

    if (kpiTotal) kpiTotal.textContent = totalTenants;
    if (kpiActive) kpiActive.textContent = activeTenants;
    if (kpiBlocked) kpiBlocked.textContent = blockedTenants;
    if (kpiMrr) {
      kpiMrr.textContent = mrr.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    // Filtragem dos Assinantes
    const searchVal = (state.adminFilter.search || '').trim().toLowerCase();
    const statusVal = state.adminFilter.status || 'todos';

    const filtered = tenants.filter(t => {
      const matchStatus = (statusVal === 'todos') || (t.status === statusVal);
      if (!matchStatus) return false;

      if (!searchVal) return true;

      const cnpjClean = (t.cnpj || '').replace(/\D/g, '');
      const searchClean = searchVal.replace(/\D/g, '');

      const matchName = (t.razaoSocial || '').toLowerCase().includes(searchVal);
      const matchEmail = (t.email || '').toLowerCase().includes(searchVal);
      const matchCnpj = (t.cnpj || '').toLowerCase().includes(searchVal) || (searchClean && cnpjClean.includes(searchClean));

      return matchName || matchEmail || matchCnpj;
    });

    // Renderização da Tabela
    const tbody = document.getElementById('admin-tenants-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align: center; padding: 30px; color: var(--text-muted);">
            Nenhum assinante encontrado com os filtros aplicados.
          </td>
        </tr>
      `;
      return;
    }

    filtered.forEach(tenant => {
      const tr = document.createElement('tr');
      const isBlocked = tenant.status === 'bloqueado';
      const isVencido = tenant.assinatura === 'vencido';

      let statusBadgeHtml = '<span class="status-badge status-active">✅ Ativo</span>';
      if (isBlocked) {
        statusBadgeHtml = '<span class="status-badge status-blocked">⛔ Bloqueado</span>';
      } else if (isVencido) {
        statusBadgeHtml = '<span class="status-badge status-blocked" style="background:#fee2e2; color:#b91c1c;">⚠️ Vencido</span>';
      }

      tr.innerHTML = `
        <td>
          <div style="font-weight: 700; color: var(--text-color);">${escapeHtml(tenant.razaoSocial)}</div>
          <div style="font-size: 0.75rem; color: var(--text-muted);">ID: ${tenant.id}</div>
        </td>
        <td><code>${escapeHtml(tenant.cnpj)}</code></td>
        <td>
          <div>${escapeHtml(tenant.email || '-')}</div>
        </td>
        <td><span class="badge" style="background:#e0e7ff; color:#3730a3; font-weight:700;">${escapeHtml(tenant.plano || 'Profissional')}</span></td>
        <td style="font-weight: 600;">${escapeHtml(tenant.valorMensalidade || tenant.valorMensal || 'R$ 149,90')}</td>
        <td>${tenant.vencimento ? tenant.vencimento.split('-').reverse().join('/') : '-'}</td>
        <td>${statusBadgeHtml}</td>
        <td style="text-align: center; white-space: nowrap;">
          <button class="btn btn-primary btn-sm btn-action-impersonate" data-id="${tenant.id}" title="Acessar conta da empresa em modo suporte">
            👁️ Acessar
          </button>
          <button class="btn btn-secondary btn-sm btn-action-edit-tenant" data-id="${tenant.id}" title="Editar dados e plano">
            ✏️
          </button>
          <button class="btn ${isBlocked ? 'btn-success' : 'btn-warning'} btn-sm btn-action-toggle-status" data-id="${tenant.id}" title="${isBlocked ? 'Liberar Acesso' : 'Suspender/Bloquear Acesso'}">
            ${isBlocked ? '🔓 Liberar' : '🔒 Bloquear'}
          </button>
          <button class="btn btn-secondary btn-sm btn-action-reset-pass" data-id="${tenant.id}" title="Redefinir Senha da Loja">
            🔑
          </button>
          <button class="btn btn-danger btn-sm btn-action-delete-tenant" data-id="${tenant.id}" title="Excluir assinante e seus dados">
            🗑️
          </button>
        </td>
      `;

      tbody.appendChild(tr);
    });

    // Associa eventos da tabela de assinantes
    tbody.querySelectorAll('.btn-action-impersonate').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const res = await StorageManager.impersonateTenant(id);
        if (res.success) {
          updateAuthUI();
          reloadTenantData();
          switchView('view-home');
          showToast(`Você entrou na conta de "${res.tenant?.razaoSocial || 'Cliente'}" em modo de suporte.`, 'info');
        } else {
          showToast(res.error || 'Erro ao entrar na conta.', 'danger');
        }
      });
    });

    tbody.querySelectorAll('.btn-action-edit-tenant').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        openTenantEditModal(id, tenants);
      });
    });

    tbody.querySelectorAll('.btn-action-toggle-status').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const newStatus = await StorageManager.toggleTenantStatus(id);
        if (newStatus) {
          renderAdminPanel();
          showToast(`Status da empresa atualizado para: ${newStatus.toUpperCase()}`, newStatus === 'ativo' ? 'success' : 'warning');
        } else {
          showToast('Erro ao atualizar status da empresa.', 'danger');
        }
      });
    });

    tbody.querySelectorAll('.btn-action-reset-pass').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const t = tenants.find(x => x.id === id);
        const res = await StorageManager.resetTenantPassword(id);
        if (res.success && res.novaSenha) {
          showGeneratedPasswordModal(res.novaSenha);
        } else {
          showToast(res.error || 'Erro ao redefinir senha.', 'danger');
        }
      });
    });

    tbody.querySelectorAll('.btn-action-delete-tenant').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const t = tenants.find(x => x.id === id);
        if (!t) return;
        openConfirmDeleteTenantModal(t);
      });
    });
  }

  function openTenantEditModal(tenantId = null, tenantsList = []) {
    const modal = document.getElementById('modal-tenant-edit');
    const titleEl = document.getElementById('modal-tenant-title');
    const pwdGroup = document.getElementById('tenant-password-group');
    const pwdInput = document.getElementById('tenant-edit-password');

    document.getElementById('tenant-edit-id').value = tenantId || '';

    if (tenantId) {
      const t = tenantsList.find(x => x.id === tenantId);
      if (!t) return;

      titleEl.textContent = `✏️ Editar Loja: ${t.razaoSocial}`;
      document.getElementById('tenant-edit-razao').value = t.razaoSocial || '';
      document.getElementById('tenant-edit-cnpj').value = t.cnpj || '';
      document.getElementById('tenant-edit-email').value = t.email || '';
      document.getElementById('tenant-edit-plano').value = t.plano || 'Profissional';
      document.getElementById('tenant-edit-valor').value = t.valorMensalidade || t.valorMensal || 'R$ 149,90';
      document.getElementById('tenant-edit-vencimento').value = t.vencimento || '';
      document.getElementById('tenant-edit-status').value = t.status || 'ativo';
      document.getElementById('tenant-edit-notes').value = t.notes || '';

      if (pwdGroup) pwdGroup.style.display = 'none';
      if (pwdInput) pwdInput.removeAttribute('required');
    } else {
      titleEl.textContent = '➕ Cadastrar Nova Loja';
      document.getElementById('form-tenant-edit').reset();
      document.getElementById('tenant-edit-id').value = '';
      document.getElementById('tenant-edit-plano').value = 'Profissional';
      document.getElementById('tenant-edit-valor').value = 'R$ 149,90';
      document.getElementById('tenant-edit-status').value = 'ativo';
      if (pwdGroup) pwdGroup.style.display = 'block';
      if (pwdInput) pwdInput.value = '';
    }

    modal.classList.add('active');
  }

  function openTenantResetPasswordModal(tenantId) {
    const tenants = StorageManager.getTenants();
    const t = tenants.find(x => x.id === tenantId);
    if (!t) return;

    document.getElementById('reset-tenant-id').value = tenantId;
    document.getElementById('reset-tenant-name').textContent = t.razaoSocial;
    document.getElementById('reset-tenant-newpass').value = '';

    document.getElementById('modal-tenant-reset-password').classList.add('active');
  }

  // ==========================================================================
  // TELA 1: LISTA / GRADE DE FUNCIONÁRIOS (HOME)
  // ==========================================================================

  function renderEmployeesGrid() {
    const grid = document.getElementById('employees-grid');
    if (!grid) return;

    grid.innerHTML = '';
    const activeCount = state.employees.filter(e => e.nome && e.nome.trim()).length;
    const countEl = document.getElementById('count-employees');
    if (countEl) countEl.textContent = activeCount;

    state.employees.forEach((emp) => {
      const isFilled = emp.nome && emp.nome.trim().length > 0;
      const card = document.createElement('div');
      card.className = `employee-card ${isFilled ? '' : 'empty-slot'}`;

      if (isFilled) {
        card.innerHTML = `
          <div>
            <span class="emp-badge-id">#${emp.id}</span>
            <h3 class="emp-name">${emp.nome}</h3>
            <p class="emp-role">${emp.funcao || 'Função não definida'}</p>
            <div class="emp-meta">
              <span class="meta-pill">Escala: <strong>${emp.escala || '6x1'}</strong></span>
              <span class="meta-pill">CTPS: <strong>${emp.ctps || 'N/A'}</strong></span>
              ${emp.matricula ? `<span class="meta-pill">Matr.: <strong>${emp.matricula}</strong></span>` : ''}
            </div>
          </div>
          <div class="emp-actions">
            <button class="btn btn-primary btn-sm btn-open-timecard" data-id="${emp.id}">📅 Cartão de Ponto</button>
            <button class="btn btn-secondary btn-sm btn-open-folha" data-id="${emp.id}">📄 Folha de Ponto</button>
            <button class="btn btn-secondary btn-sm btn-edit-emp" data-id="${emp.id}">✏️ Editar</button>
            <button class="btn btn-danger-soft btn-sm btn-remove-emp" data-id="${emp.id}" title="Remover colaborador com dupla confirmação">🗑️ Remover</button>
          </div>
        `;
      } else {
        card.innerHTML = `
          <div>
            <span class="emp-badge-id">#${emp.id}</span>
            <h3 class="emp-name" style="color: var(--text-muted); font-style: italic;">Slot Disponível (${emp.id})</h3>
            <p class="emp-role">Nenhum funcionário cadastrado</p>
          </div>
          <div class="emp-actions">
            <button class="btn btn-secondary btn-sm btn-edit-emp" data-id="${emp.id}">➕ Preencher Slot</button>
          </div>
        `;
      }
      grid.appendChild(card);
    });

    // Eventos dos botões nos cards
    grid.querySelectorAll('.btn-open-timecard').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeEmployeeId = parseInt(btn.getAttribute('data-id'), 10);
        switchView('view-cartao');
      });
    });

    grid.querySelectorAll('.btn-open-folha').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeEmployeeId = parseInt(btn.getAttribute('data-id'), 10);
        switchView('view-folha');
      });
    });

    grid.querySelectorAll('.btn-edit-emp').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = parseInt(btn.getAttribute('data-id'), 10);
        openEmployeeEditModal(id);
      });
    });

    grid.querySelectorAll('.btn-remove-emp').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = parseInt(btn.getAttribute('data-id'), 10);
        openRemoveEmployeeDialog(id);
      });
    });
  }

  // ==========================================================================
  // TELA 2: CARTÃO DE PONTO INDIVIDUAL (f1..f22)
  // ==========================================================================

  function renderTimecard() {
    const select = document.getElementById('select-active-employee');
    if (!select) return;

    select.innerHTML = state.employees.map(e => {
      const label = e.nome ? `${e.id}. ${e.nome} (${e.funcao || 'Geral'})` : `${e.id}. [Slot Vazio]`;
      return `<option value="${e.id}" ${e.id === state.activeEmployeeId ? 'selected' : ''}>${label}</option>`;
    }).join('');

    const emp = state.employees.find(e => e.id === state.activeEmployeeId) || state.employees[0];
    const daysData = StorageManager.getTimecard(emp.id);
    const computed = CalculoPonto.calcularTotaisMes(daysData, emp.escala || '6x1');

    // Atualiza barra de estatísticas
    const cargaMin = CalculoPonto.getCargaHorariaMinutes(emp.escala || '6x1');
    const statCarga = document.getElementById('stat-carga-horaria');
    const statTot = document.getElementById('stat-total-trabalhado');
    const statHs50 = document.getElementById('stat-hs50');
    const statHs100 = document.getElementById('stat-hs100');
    const statAdnot = document.getElementById('stat-adnot');
    const statFaltas = document.getElementById('stat-faltas');

    if (statCarga) statCarga.textContent = `${emp.escala || '6x1'} (${CalculoPonto.formatMinutesToTime(cargaMin)})`;
    if (statTot) statTot.textContent = computed.totais.totalTrabalhado || '00:00';
    if (statHs50) statHs50.textContent = computed.totais.hs50 || '00:00';
    if (statHs100) statHs100.textContent = computed.totais.hs100 || '00:00';
    if (statAdnot) statAdnot.textContent = computed.totais.adNoturno || '00:00';
    if (statFaltas) statFaltas.textContent = computed.totais.faltas || '00:00';

    // Renderiza 31 linhas da tabela
    const tbody = document.getElementById('tbody-timecard-days');
    if (!tbody) return;
    tbody.innerHTML = '';

    computed.days.forEach((day, index) => {
      const dateInfo = state.cycleDates[index] || { label: `Dia ${index+1}`, dayOfWeek: '' };
      const isWeekend = dateInfo.dayOfWeek === 'dom' || dateInfo.dayOfWeek === 'sáb';

      const tr = document.createElement('tr');
      if (isWeekend) tr.className = 'weekend-row';

      tr.innerHTML = `
        <td style="font-weight:600;">${dateInfo.label}</td>
        <td>
          <select class="event-select" data-row="${index}">
            ${EVENTOS_DISPONIVEIS.map(ev => `
              <option value="${ev.id}" ${day.evento === ev.id ? 'selected' : ''}>${ev.label}</option>
            `).join('')}
          </select>
        </td>
        <td><input type="text" class="time-input" data-field="entrada" data-row="${index}" value="${day.entrada || ''}" placeholder="--:--" maxlength="5"></td>
        <td><input type="text" class="time-input" data-field="intervaloSaida" data-row="${index}" value="${day.intervaloSaida || ''}" placeholder="--:--" maxlength="5"></td>
        <td><input type="text" class="time-input" data-field="intervaloRetorno" data-row="${index}" value="${day.intervaloRetorno || ''}" placeholder="--:--" maxlength="5"></td>
        <td><input type="text" class="time-input" data-field="saida" data-row="${index}" value="${day.saida || ''}" placeholder="--:--" maxlength="5"></td>
        <td class="cell-calc">${day.totalTrabalhado || ''}</td>
        <td class="cell-calc ${day.diferencaMins > 0 ? 'highlight-pos' : (day.diferencaMins < 0 ? 'highlight-neg' : '')}">${day.diferenca || ''}</td>
        <td class="cell-calc highlight-night">${day.adNoturno || ''}</td>
        <td class="cell-calc">${day.feriado || ''}</td>
        <td class="cell-calc highlight-pos">${day.hs50 || ''}</td>
        <td class="cell-calc highlight-pos" style="color:var(--color-warning);">${day.hs100 || ''}</td>
        <td class="cell-calc">${day.dom || ''}</td>
        <td class="cell-calc highlight-neg">${day.faltas || ''}</td>
      `;
      tbody.appendChild(tr);
    });

    // Atualiza linha de totais
    const totTotal = document.getElementById('tot-col-total');
    const totAdnot = document.getElementById('tot-col-adnot');
    const totFeriado = document.getElementById('tot-col-feriado');
    const totHs50 = document.getElementById('tot-col-hs50');
    const totHs100 = document.getElementById('tot-col-hs100');
    const totDom = document.getElementById('tot-col-dom');
    const totFaltas = document.getElementById('tot-col-faltas');

    if (totTotal) totTotal.textContent = computed.totais.totalTrabalhado || '00:00';
    if (totAdnot) totAdnot.textContent = computed.totais.adNoturno || '00:00';
    if (totFeriado) totFeriado.textContent = computed.totais.feriado || '00:00';
    if (totHs50) totHs50.textContent = computed.totais.hs50 || '00:00';
    if (totHs100) totHs100.textContent = computed.totais.hs100 || '00:00';
    if (totDom) totDom.textContent = computed.totais.dom || '00:00';
    if (totFaltas) totFaltas.textContent = computed.totais.faltas || '00:00';

    bindTimecardInputEvents();
  }

  function bindTimecardInputEvents() {
    const inputs = document.querySelectorAll('.timecard-table input.time-input');
    inputs.forEach(input => {
      input.addEventListener('input', (e) => {
        let val = e.target.value.replace(/\D/g, '');
        if (val.length >= 3) {
          val = val.slice(0, 2) + ':' + val.slice(2, 4);
        }
        e.target.value = val;
      });

      input.addEventListener('change', (e) => {
        const rowIdx = parseInt(e.target.getAttribute('data-row'), 10);
        const field = e.target.getAttribute('data-field');
        const days = StorageManager.getTimecard(state.activeEmployeeId);
        days[rowIdx][field] = e.target.value.trim();
        StorageManager.saveTimecard(state.activeEmployeeId, days);
        renderTimecard();
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const all = Array.from(inputs);
          const nextIdx = all.indexOf(e.target) + 1;
          if (nextIdx < all.length) all[nextIdx].focus();
        }
      });
    });

    document.querySelectorAll('.timecard-table select.event-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        const rowIdx = parseInt(e.target.getAttribute('data-row'), 10);
        const days = StorageManager.getTimecard(state.activeEmployeeId);
        days[rowIdx].evento = e.target.value;
        StorageManager.saveTimecard(state.activeEmployeeId, days);
        renderTimecard();
      });
    });
  }

  // ==========================================================================
  // TELA 3: RESUMO DE HORAS (resumoHoras)
  // ==========================================================================

  function renderResumoHoras() {
    const tbody = document.getElementById('tbody-resumo-horas');
    if (!tbody) return;

    tbody.innerHTML = '';

    let sumAdNot = 0;
    let sumFeriado = 0;
    let sumHs50 = 0;
    let sumHs100 = 0;
    let sumDom = 0;
    let sumFaltas = 0;

    state.employees.forEach(emp => {
      const days = StorageManager.getTimecard(emp.id);
      const computed = CalculoPonto.calcularTotaisMes(days, emp.escala || '6x1');
      const tot = computed.totais;

      if (tot.adNoturnoMins) sumAdNot += tot.adNoturnoMins;
      if (tot.feriadoMins) sumFeriado += tot.feriadoMins;
      if (tot.hs50Mins) sumHs50 += tot.hs50Mins;
      if (tot.hs100Mins) sumHs100 += tot.hs100Mins;
      if (tot.domMins) sumDom += tot.domMins;
      if (tot.faltasMins) sumFaltas += tot.faltasMins;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="font-weight: 700; color: var(--text-muted);">${emp.id}</td>
        <td>
          <strong style="color: var(--color-primary); cursor: pointer;" class="btn-resumo-goto-emp" data-id="${emp.id}">
            ${emp.nome || `[Slot ${emp.id} - Vazio]`}
          </strong>
          ${emp.funcao ? `<span style="font-size:0.75rem; color:var(--text-muted); display:block;">${emp.funcao}</span>` : ''}
        </td>
        <td class="num-col" style="color: #7c3aed;">${tot.adNoturno !== '00:00' ? tot.adNoturno : ''}</td>
        <td class="num-col">${tot.feriado !== '00:00' ? tot.feriado : ''}</td>
        <td class="num-col" style="color: var(--color-success);">${tot.hs50 !== '00:00' ? tot.hs50 : ''}</td>
        <td class="num-col" style="color: var(--color-warning);">${tot.hs100 !== '00:00' ? tot.hs100 : ''}</td>
        <td class="num-col">${tot.dom !== '00:00' ? tot.dom : ''}</td>
        <td class="num-col" style="color: var(--color-danger);">${tot.faltas !== '00:00' ? tot.faltas : ''}</td>
      `;
      tbody.appendChild(tr);
    });

    const elSumAdNot = document.getElementById('sum-adnot');
    const elSumFeriado = document.getElementById('sum-feriado');
    const elSumHs50 = document.getElementById('sum-hs50');
    const elSumHs100 = document.getElementById('sum-hs100');
    const elSumDom = document.getElementById('sum-dom');
    const elSumFaltas = document.getElementById('sum-faltas');

    const strAdNot = CalculoPonto.formatMinutesToTime(sumAdNot);
    const strFeriado = CalculoPonto.formatMinutesToTime(sumFeriado);
    const strHs50 = CalculoPonto.formatMinutesToTime(sumHs50);
    const strHs100 = CalculoPonto.formatMinutesToTime(sumHs100);
    const strDom = CalculoPonto.formatMinutesToTime(sumDom);
    const strFaltas = CalculoPonto.formatMinutesToTime(sumFaltas);

    if (elSumAdNot) elSumAdNot.textContent = strAdNot;
    if (elSumFeriado) elSumFeriado.textContent = strFeriado;
    if (elSumHs50) elSumHs50.textContent = strHs50;
    if (elSumHs100) elSumHs100.textContent = strHs100;
    if (elSumDom) elSumDom.textContent = strDom;
    if (elSumFaltas) elSumFaltas.textContent = strFaltas;

    // Atualiza também os cards de KPI do topo do resumo
    const kpiAdNot = document.getElementById('kpi-resumo-adnot');
    const kpiHs50 = document.getElementById('kpi-resumo-hs50');
    const kpiHs100 = document.getElementById('kpi-resumo-hs100');
    const kpiFeriado = document.getElementById('kpi-resumo-feriado');
    const kpiDom = document.getElementById('kpi-resumo-dom');
    const kpiFaltas = document.getElementById('kpi-resumo-faltas');

    if (kpiAdNot) kpiAdNot.textContent = strAdNot;
    if (kpiHs50) kpiHs50.textContent = strHs50;
    if (kpiHs100) kpiHs100.textContent = strHs100;
    if (kpiFeriado) kpiFeriado.textContent = strFeriado;
    if (kpiDom) kpiDom.textContent = strDom;
    if (kpiFaltas) kpiFaltas.textContent = strFaltas;

    // Clique no nome para ir direto ao cartão
    tbody.querySelectorAll('.btn-resumo-goto-emp').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeEmployeeId = parseInt(btn.getAttribute('data-id'), 10);
        switchView('view-cartao');
      });
    });
  }

  // ==========================================================================
  // TELA 4: FOLHA DE PONTO INDIVIDUAL (folhaPonto)
  // ==========================================================================

  function renderFolhaPontoSingle() {
    // Atualiza seletor de colaborador na folha
    const selFolha = document.getElementById('select-folha-employee');
    if (selFolha) {
      selFolha.innerHTML = state.employees.map(e => {
        const label = e.nome ? `${e.id}. ${e.nome} (${e.funcao || 'Geral'})` : `${e.id}. [Slot Vazio]`;
        return `<option value="${e.id}" ${e.id === state.activeEmployeeId ? 'selected' : ''}>${label}</option>`;
      }).join('');
    }

    const container = document.getElementById('folha-preview-single');
    if (!container) return;

    const emp = state.employees.find(e => e.id === state.activeEmployeeId) || state.employees[0];
    const refDateObj = new Date(state.company.inicioCiclo || '2026-06-21');
    const targetMonthIndex = (refDateObj.getMonth() + 1) % 12;
    const targetYear = targetMonthIndex === 0 ? refDateObj.getFullYear() + 1 : refDateObj.getFullYear();

    const monthNames = [
      'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO',
      'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'
    ];
    const refLabel = `${monthNames[targetMonthIndex].slice(0, 3)}-${targetYear}`;
    const daysOfMonth = CalculoPonto.gerarDatasFolhaPonto(targetYear, targetMonthIndex);
    const lastDayNum = daysOfMonth.length;
    const periodoLabel = `De: 01/${String(targetMonthIndex + 1).padStart(2, '0')}/${targetYear} a ${String(lastDayNum).padStart(2, '0')}/${String(targetMonthIndex + 1).padStart(2, '0')}/${targetYear}`;

    container.innerHTML = `
      <div class="folha-header">
        <div class="header-main-row">
          <div class="company-logo-text">
            <h2 class="title-doc">FOLHA DE PONTO</h2>
          </div>
          <div class="ref-badge">
            <span class="ref-label">Ref:</span>
            <span class="ref-val">${refLabel}</span>
          </div>
        </div>

        <div class="header-info-grid">
          <div class="info-cell full"><span class="lbl">Empresa:</span> <span class="val">${state.company.empresa || ''}</span></div>
          <div class="info-cell"><span class="lbl">CNPJ:</span> <span class="val">${state.company.cnpj || ''}</span></div>
          <div class="info-cell full"><span class="lbl">Endereço:</span> <span class="val">${state.company.endereco || ''}</span></div>
          <div class="info-cell"><span class="lbl">Funcionário:</span> <strong class="val">${emp.nome || '[Não Selecionado]'}</strong></div>
          <div class="info-cell"><span class="lbl">Matrícula:</span> <span class="val">${emp.matricula || '-'}</span></div>
          <div class="info-cell"><span class="lbl">Função:</span> <span class="val">${emp.funcao || ''}</span></div>
          <div class="info-cell"><span class="lbl">CTPS:</span> <span class="val">${emp.ctps || '-'}</span></div>
          <div class="info-cell"><span class="lbl">Período:</span> <span class="val">${periodoLabel}</span></div>
          <div class="info-cell"><span class="lbl">Escala:</span> <span class="val">${emp.escala || '6x1'}</span></div>
        </div>
      </div>

      <table class="folha-ponto-table">
        <thead>
          <tr>
            <th rowspan="2" class="col-data">Data</th>
            <th colspan="4" class="col-jornada">Jornada</th>
            <th rowspan="2" class="col-extra">Hs. Extras + Atrasos -</th>
            <th rowspan="2" class="col-ass">Assinatura do Funcionário</th>
          </tr>
          <tr>
            <th class="col-sub">Entrada</th>
            <th class="col-sub" colspan="2">Intervalo</th>
            <th class="col-sub">Saída</th>
          </tr>
        </thead>
        <tbody>
          ${daysOfMonth.map(d => `
            <tr>
              <td class="cell-date"><strong>${d.dayNumber}</strong> - ${d.dayOfWeek}</td>
              <td class="cell-time"></td>
              <td class="cell-time"></td>
              <td class="cell-time"></td>
              <td class="cell-time"></td>
              <td class="cell-extra"></td>
              <td class="cell-ass-line"></td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="folha-footer">
        <div class="obs-box">
          <div class="obs-title">OBSERVAÇÕES</div>
          <div class="obs-content"></div>
        </div>

        <div class="resumo-totais-folha">
          <div class="tot-box">
            <span>Horas Extras</span>
            <div class="tot-line"></div>
          </div>
          <div class="tot-box">
            <span>Faltas/Atrasos</span>
            <div class="tot-line"></div>
          </div>
        </div>

        <div class="signatures-row">
          <div class="sign-block">
            <div class="sign-line"></div>
            <span>Funcionário</span>
          </div>
          <div class="sign-block">
            <div class="sign-line"></div>
            <span>Empresa</span>
          </div>
        </div>
      </div>
    `;
  }

  // ==========================================================================
  // EVENTOS DE NAVEGAÇÃO (BOTÕES VOLTAR E INÍCIO)
  // ==========================================================================

  function bindNavigationEvents() {
    // Botões Voltar (Header e páginas)
    document.querySelectorAll('.btn-nav-back').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        goBack();
      });
    });

    // Botões Início (Header e páginas)
    document.querySelectorAll('.btn-nav-home').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        goHome();
      });
    });

    // Seletor de Colaborador na Folha de Ponto
    const selFolha = document.getElementById('select-folha-employee');
    if (selFolha) {
      selFolha.addEventListener('change', (e) => {
        state.activeEmployeeId = parseInt(e.target.value, 10);
        renderFolhaPontoSingle();
        updateBreadcrumb('view-folha');
      });
    }

    const btnFolhaPrev = document.getElementById('btn-folha-prev');
    const btnFolhaNext = document.getElementById('btn-folha-next');

    if (btnFolhaPrev) {
      btnFolhaPrev.addEventListener('click', () => {
        if (state.activeEmployeeId > 1) {
          state.activeEmployeeId -= 1;
          renderFolhaPontoSingle();
          updateBreadcrumb('view-folha');
        }
      });
    }

    if (btnFolhaNext) {
      btnFolhaNext.addEventListener('click', () => {
        if (state.activeEmployeeId < state.employees.length) {
          state.activeEmployeeId += 1;
          renderFolhaPontoSingle();
          updateBreadcrumb('view-folha');
        }
      });
    }

    // Botão PDF na Folha
    const btnFolhaPdf = document.getElementById('btn-folha-pdf');
    if (btnFolhaPdf) {
      btnFolhaPdf.addEventListener('click', () => {
        const emp = state.employees.find(e => e.id === state.activeEmployeeId);
        const nomeSanit = (emp?.nome || 'colaborador').replace(/\s+/g, '_');
        PDFPrintManager.exportToPDF(`Folha_Ponto_${nomeSanit}.pdf`, 'folha-preview-single');
      });
    }
  }

  // ==========================================================================
  // EVENTOS DE AUTENTICAÇÃO E ADMIN
  // ==========================================================================

  function bindAuthAndAdminEvents() {
    // 1. Submissão do Formulário de Login
    const formLogin = document.getElementById('form-login');
    const loginError = document.getElementById('login-error-msg');

    if (formLogin) {
      formLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const identifier = document.getElementById('login-identifier').value.trim();
        const password = document.getElementById('login-password').value;

        if (loginError) loginError.style.display = 'none';

        const result = await StorageManager.login(identifier, password);
        if (result.success) {
          updateAuthUI();
          if (result.role === 'admin') {
            switchView('view-admin');
            showToast('Bem-vindo, Administrador!', 'success');
          } else {
            switchView('view-home');
            showToast(`Bem-vindo, ${result.session?.displayName || 'Empresa'}!`, 'success');
          }
        } else {
          if (loginError) {
            loginError.textContent = result.error || 'Credenciais inválidas.';
            loginError.style.display = 'block';
          }
        }
      });
    }

    // 2. Botão de Logout
    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout) {
      btnLogout.addEventListener('click', () => {
        StorageManager.logout();
        sessionStorage.removeItem('ponto_active_view');
        updateAuthUI();
        showToast('Sessão encerrada com sucesso.', 'info');
      });
    }

    // 3. Sair do modo impersonação (Voltar ao Admin)
    const btnExitImp = document.getElementById('btn-exit-impersonation');
    if (btnExitImp) {
      btnExitImp.addEventListener('click', () => {
        StorageManager.exitImpersonation();
        updateAuthUI();
        switchView('view-admin');
        showToast('Você retornou ao Painel Administrativo.', 'info');
      });
    }

    // 4. Modal Alterar Senha do Admin
    const btnOpenChangeAdmin = document.getElementById('btn-open-change-admin-password');
    const btnAdminChangePass = document.getElementById('btn-admin-change-pass');
    const modalChangeAdmin = document.getElementById('modal-change-admin-password');
    const formChangeAdmin = document.getElementById('form-change-admin-password');

    function openModalAdminPass() {
      if (formChangeAdmin) formChangeAdmin.reset();
      if (modalChangeAdmin) modalChangeAdmin.classList.add('active');
    }

    if (btnOpenChangeAdmin) btnOpenChangeAdmin.addEventListener('click', openModalAdminPass);
    if (btnAdminChangePass) btnAdminChangePass.addEventListener('click', openModalAdminPass);

    if (formChangeAdmin) {
      formChangeAdmin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const currentPass = document.getElementById('admin-pass-current').value;
        const newPass = document.getElementById('admin-pass-new').value;
        const confirmPass = document.getElementById('admin-pass-confirm').value;

        if (newPass !== confirmPass) {
          showToast('A confirmação da nova senha não confere!', 'danger');
          return;
        }

        const res = await StorageManager.changeAdminPassword(currentPass, newPass);
        if (res.success) {
          modalChangeAdmin.classList.remove('active');
          formChangeAdmin.reset();
          showToast('Senha de Administrador alterada com sucesso!', 'success');
        } else {
          showToast(res.error || 'Erro ao alterar senha.', 'danger');
        }
      });
    }

    // 5. Modal Alterar Senha da Empresa
    const btnOpenChangeCompany = document.getElementById('btn-open-change-company-password');
    const modalChangeCompany = document.getElementById('modal-change-company-password');
    const formChangeCompany = document.getElementById('form-change-company-password');

    if (btnOpenChangeCompany) {
      btnOpenChangeCompany.addEventListener('click', () => {
        if (formChangeCompany) formChangeCompany.reset();
        if (modalChangeCompany) modalChangeCompany.classList.add('active');
      });
    }

    if (formChangeCompany) {
      formChangeCompany.addEventListener('submit', async (e) => {
        e.preventDefault();
        const currentPass = document.getElementById('company-pass-current').value;
        const newPass = document.getElementById('company-pass-new').value;
        const confirmPass = document.getElementById('company-pass-confirm').value;

        if (newPass !== confirmPass) {
          showToast('A confirmação da nova senha não confere!', 'danger');
          return;
        }

        const res = await StorageManager.changeCompanyPassword(currentPass, newPass);
        if (res.success) {
          modalChangeCompany.classList.remove('active');
          formChangeCompany.reset();
          showToast('Sua senha foi alterada com sucesso!', 'success');
        } else {
          showToast(res.error || 'Erro ao alterar senha da empresa.', 'danger');
        }
      });
    }

    // 6. Painel Admin: Filtros e Busca
    const adminSearchInput = document.getElementById('admin-search-input');
    const adminFilterStatus = document.getElementById('admin-filter-status');

    if (adminSearchInput) {
      adminSearchInput.addEventListener('input', (e) => {
        state.adminFilter.search = e.target.value;
        renderAdminPanel();
      });
    }

    if (adminFilterStatus) {
      adminFilterStatus.addEventListener('change', (e) => {
        state.adminFilter.status = e.target.value;
        renderAdminPanel();
      });
    }

    // 7. Painel Admin: Novo Assinante
    const btnAdminNewTenant = document.getElementById('btn-admin-new-tenant');
    if (btnAdminNewTenant) {
      btnAdminNewTenant.addEventListener('click', () => {
        openTenantEditModal(null);
      });
    }

    // 8. Painel Admin: Form Salvar / Criar Assinante
    const formTenantEdit = document.getElementById('form-tenant-edit');
    if (formTenantEdit) {
      formTenantEdit.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('tenant-edit-id').value.trim();
        const razaoSocial = document.getElementById('tenant-edit-razao').value.trim();
        const cnpj = document.getElementById('tenant-edit-cnpj').value.trim();
        const email = document.getElementById('tenant-edit-email').value.trim();
        const plano = document.getElementById('tenant-edit-plano').value;
        const valorMensalidade = document.getElementById('tenant-edit-valor').value.trim();
        const vencimento = document.getElementById('tenant-edit-vencimento').value;
        const status = document.getElementById('tenant-edit-status').value;
        const notes = document.getElementById('tenant-edit-notes').value.trim();

        if (id) {
          const res = await StorageManager.updateTenant(id, {
            razaoSocial,
            cnpj,
            email,
            plano,
            valorMensalidade,
            vencimento,
            status,
            notes
          });
          if (res.success) {
            document.getElementById('modal-tenant-edit').classList.remove('active');
            renderAdminPanel();
            showToast('Loja atualizada com sucesso!', 'success');
          } else {
            showToast(res.error || 'Erro ao atualizar dados da loja.', 'danger');
          }
        } else {
          const senha = document.getElementById('tenant-edit-password').value.trim();
          const res = await StorageManager.createTenant({
            razaoSocial,
            cnpj,
            email,
            senha: senha || undefined,
            plano,
            valorMensalidade,
            vencimento,
            status,
            notes
          });

          if (res.success) {
            document.getElementById('modal-tenant-edit').classList.remove('active');
            renderAdminPanel();
            showToast(`Loja "${razaoSocial}" cadastrada com sucesso!`, 'success');
            if (res.senhaInicial) {
              showGeneratedPasswordModal(res.senhaInicial);
            }
          } else {
            showToast(res.error || 'Erro ao cadastrar loja.', 'danger');
          }
        }
      });
    }

    // 9. Painel Admin: Resetar Senha do Assinante
    const formResetPass = document.getElementById('form-tenant-reset-pass');
    if (formResetPass) {
      formResetPass.addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('reset-tenant-id').value;
        const newPass = document.getElementById('reset-tenant-newpass').value;

        if (!newPass) {
          showToast('Digite a nova senha.', 'warning');
          return;
        }

        const res = await StorageManager.resetTenantPassword(id, newPass);
        if (res.success) {
          document.getElementById('modal-tenant-reset-password').classList.remove('active');
          showToast('Senha do assinante redefinida com sucesso!', 'success');
        } else {
          showToast(res.error || 'Erro ao resetar senha.', 'danger');
        }
      });
    }

    // 10. Backup Global do SaaS e Restauração
    const btnExportGlobal = document.getElementById('btn-admin-export-global');
    const btnImportGlobal = document.getElementById('btn-admin-import-global');
    const fileImportGlobal = document.getElementById('file-import-global');

    if (btnExportGlobal) {
      btnExportGlobal.addEventListener('click', async () => {
        try {
          const jsonStr = await StorageManager.exportGlobalBackup();
          const blob = new Blob([jsonStr], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `backup_ponto_${new Date().toISOString().slice(0, 10)}.json`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          showToast('Backup do servidor baixado com sucesso!', 'success');
        } catch (err) {
          showToast(err.message || 'Erro ao baixar backup.', 'danger');
        }
      });
    }

    if (btnImportGlobal && fileImportGlobal) {
      btnImportGlobal.addEventListener('click', () => {
        fileImportGlobal.click();
      });

      fileImportGlobal.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          const res = StorageManager.importGlobalBackup(ev.target.result);
          if (res.success) {
            showToast('Base global restaurada com sucesso!', 'success');
            setTimeout(() => window.location.reload(), 1000);
          } else {
            showToast(`Erro na restauração: ${res.error}`, 'danger');
          }
        };
        reader.readAsText(file);
      });
    }
  }

  // ==========================================================================
  // EVENTOS GLOBAIS E DIÁLOGOS
  // ==========================================================================

  function bindGlobalEvents() {
    // Navegação pelas abas / menu
    document.querySelectorAll('.nav-tab, .sidebar-nav-item').forEach(tab => {
      tab.addEventListener('click', () => {
        const target = tab.getAttribute('data-target');
        if (target) switchView(target);
      });
    });

    // Atalhos da Página Inicial
    const btnQuickFolha = document.getElementById('btn-quick-folha-ponto');
    const btnQuickResumo = document.getElementById('btn-quick-resumo');
    const btnQuickAdm = document.getElementById('btn-quick-admissao');

    if (btnQuickFolha) btnQuickFolha.addEventListener('click', () => switchView('view-folha'));
    if (btnQuickResumo) btnQuickResumo.addEventListener('click', () => switchView('view-resumo'));
    if (btnQuickAdm) btnQuickAdm.addEventListener('click', () => switchView('view-admissao'));

    // Formulário de Edição da Empresa
    const formCompanyQuick = document.getElementById('form-company-quick-edit');
    if (formCompanyQuick) {
      formCompanyQuick.addEventListener('submit', (e) => {
        e.preventDefault();
        state.company.empresa = document.getElementById('inp-home-empresa').value.trim();
        state.company.cnpj = document.getElementById('inp-home-cnpj').value.trim();
        state.company.endereco = document.getElementById('inp-home-endereco').value.trim();
        state.company.inicioCiclo = document.getElementById('inp-home-iniciociclo').value;

        StorageManager.saveCompany(state.company);
        state.cycleDates = CalculoPonto.gerarDatasCiclo(state.company.inicioCiclo);
        renderHeaderInfo();
        showToast('Configurações da empresa salvas com sucesso!', 'success');
      });
    }

    // Seletor de Colaborador no Cartão de Ponto
    const selectEmp = document.getElementById('select-active-employee');
    if (selectEmp) {
      selectEmp.addEventListener('change', (e) => {
        state.activeEmployeeId = parseInt(e.target.value, 10);
        renderTimecard();
        updateBreadcrumb('view-cartao');
      });
    }

    // Botões Anterior e Próximo no Cartão
    const btnPrev = document.getElementById('btn-tc-prev');
    const btnNext = document.getElementById('btn-tc-next');

    if (btnPrev) {
      btnPrev.addEventListener('click', () => {
        if (state.activeEmployeeId > 1) {
          state.activeEmployeeId -= 1;
          renderTimecard();
          updateBreadcrumb('view-cartao');
        }
      });
    }

    if (btnNext) {
      btnNext.addEventListener('click', () => {
        if (state.activeEmployeeId < state.employees.length) {
          state.activeEmployeeId += 1;
          renderTimecard();
          updateBreadcrumb('view-cartao');
        }
      });
    }

    // Macro limparHoras
    const btnClearHours = document.getElementById('btn-tc-clear-hours');
    if (btnClearHours) {
      btnClearHours.addEventListener('click', () => {
        const emp = state.employees.find(e => e.id === state.activeEmployeeId);
        document.getElementById('clear-hours-emp-name').textContent = emp ? emp.nome || `Slot ${emp.id}` : '';
        document.getElementById('modal-confirm-clear-hours').classList.add('active');
      });
    }

    const btnConfirmClearHours = document.getElementById('btn-confirm-clear-hours-action');
    if (btnConfirmClearHours) {
      btnConfirmClearHours.addEventListener('click', () => {
        StorageManager.clearTimecard(state.activeEmployeeId);
        document.getElementById('modal-confirm-clear-hours').classList.remove('active');
        renderTimecard();
        showToast('Horas do período limpas e eventos redefinidos para "normal".', 'success');
      });
    }

    // Diálogo Macro folhaPonto()
    const btnOpenBatch = document.getElementById('btn-open-folha-batch-dialog');
    if (btnOpenBatch) {
      btnOpenBatch.addEventListener('click', () => {
        openBatchDialog();
      });
    }

    const btnConfirmBatchPrint = document.getElementById('btn-confirm-batch-print');
    if (btnConfirmBatchPrint) {
      btnConfirmBatchPrint.addEventListener('click', () => {
        const inputStr = document.getElementById('inp-batch-interval').value;
        const res = CalculoPonto.parseIntervalo(inputStr, state.employees.length);
        const errEl = document.getElementById('batch-interval-error');

        if (!res.valid) {
          errEl.textContent = res.error;
          errEl.style.display = 'block';
          return;
        }
        errEl.style.display = 'none';
        document.getElementById('modal-folhaponto-dialog').classList.remove('active');

        PDFPrintManager.prepareBatchFolhaPontoPrint(res.list, state.company, state.employees, state.company.inicioCiclo);
      });
    }

    // Impressão individual da folha de ponto
    const btnFolhaSingle = document.getElementById('btn-folha-print-single');
    if (btnFolhaSingle) {
      btnFolhaSingle.addEventListener('click', () => {
        PDFPrintManager.prepareBatchFolhaPontoPrint([state.activeEmployeeId], state.company, state.employees, state.company.inicioCiclo);
      });
    }

    // Exportar para PDF & Impressão
    const btnResumoPdf = document.getElementById('btn-resumo-pdf');
    const btnResumoPrint = document.getElementById('btn-resumo-print');
    if (btnResumoPdf) {
      btnResumoPdf.addEventListener('click', () => {
        PDFPrintManager.exportToPDF(`Resumo_Horas_${state.company.inicioCiclo}.pdf`, 'resumo-printable-area');
      });
    }
    if (btnResumoPrint) {
      btnResumoPrint.addEventListener('click', () => window.print());
    }

    const btnTcPdf = document.getElementById('btn-tc-pdf');
    const btnTcPrint = document.getElementById('btn-tc-print');
    if (btnTcPdf) {
      btnTcPdf.addEventListener('click', () => {
        const emp = state.employees.find(e => e.id === state.activeEmployeeId);
        const nomeSanit = (emp?.nome || 'funcionario').replace(/\s+/g, '_');
        PDFPrintManager.exportToPDF(`Cartao_Ponto_${nomeSanit}.pdf`, 'timecard-printable-area');
      });
    }
    if (btnTcPrint) {
      btnTcPrint.addEventListener('click', () => window.print());
    }

    // Macro limparFormulario (Ficha de Admissão)
    const btnAdmClear = document.getElementById('btn-adm-clear');
    const btnAdmReset = document.getElementById('btn-adm-reset');
    if (btnAdmClear) {
      btnAdmClear.addEventListener('click', () => {
        limparFormularioAdmissao();
        showToast('Formulário de admissão limpo com sucesso.', 'info');
      });
    }
    if (btnAdmReset) {
      btnAdmReset.addEventListener('click', () => {
        limparFormularioAdmissao();
        showToast('Formulário de admissão limpo.', 'info');
      });
    }

    // Salvar Admissão
    const formAdm = document.getElementById('form-admission');
    if (formAdm) {
      formAdm.addEventListener('submit', (e) => {
        e.preventDefault();
        salvarAdmissao();
      });
    }

    const btnAdmPdf = document.getElementById('btn-adm-pdf');
    const btnAdmPrint = document.getElementById('btn-adm-print');
    if (btnAdmPdf) {
      btnAdmPdf.addEventListener('click', () => {
        const nome = document.getElementById('adm-nome').value.trim() || 'ficha_admissao';
        PDFPrintManager.exportToPDF(`Ficha_Admissao_${nome.replace(/\s+/g, '_')}.pdf`, 'admission-printable-area');
      });
    }
    if (btnAdmPrint) {
      btnAdmPrint.addEventListener('click', () => window.print());
    }

    // Backup e Restauração Local do Tenant
    const btnExportBackup = document.getElementById('btn-export-backup');
    const btnImportBackup = document.getElementById('btn-import-backup');
    const fileImportBackup = document.getElementById('file-import-backup');

    if (btnExportBackup) {
      btnExportBackup.addEventListener('click', () => {
        StorageManager.exportBackup();
        showToast('Backup dos dados da empresa baixado!', 'success');
      });
    }

    if (btnImportBackup && fileImportBackup) {
      btnImportBackup.addEventListener('click', () => {
        fileImportBackup.click();
      });

      fileImportBackup.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          const res = StorageManager.importBackup(ev.target.result);
          if (res.success) {
            reloadTenantData();
            renderHeaderInfo();
            refreshCompanyForm();
            renderEmployeesGrid();
            renderTimecard();
            renderResumoHoras();
            showToast('Dados da empresa restaurados com sucesso!', 'success');
          } else {
            showToast(`Erro ao restaurar: ${res.error}`, 'danger');
          }
        };
        reader.readAsText(file);
      });
    }

    // Fechar Modais (ao clicar no X ou Cancelar)
    document.querySelectorAll('.btn-close-modal').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('active'));
      });
    });

    // Form Modal de Edição de Funcionário
    const btnOpenNewEmp = document.getElementById('btn-open-new-emp-modal');
    if (btnOpenNewEmp) {
      btnOpenNewEmp.addEventListener('click', () => {
        const emptySlot = state.employees.find(e => !e.nome || !e.nome.trim());
        openEmployeeEditModal(emptySlot ? emptySlot.id : null);
      });
    }

    const formEditEmp = document.getElementById('form-edit-emp');
    if (formEditEmp) {
      formEditEmp.addEventListener('submit', (e) => {
        e.preventDefault();
        const id = parseInt(document.getElementById('edit-emp-id').value, 10);
        const nome = document.getElementById('edit-emp-nome').value.trim();
        const funcao = document.getElementById('edit-emp-funcao').value;
        const ctps = document.getElementById('edit-emp-ctps').value.trim();
        const matricula = document.getElementById('edit-emp-matricula').value.trim();
        const escala = document.getElementById('edit-emp-escala').value;

        if (id) {
          const emp = state.employees.find(e => e.id === id);
          if (emp) {
            emp.nome = nome;
            emp.funcao = funcao;
            emp.ctps = ctps;
            emp.matricula = matricula;
            emp.escala = escala;
            emp.ativo = true;
          }
        } else {
          const newId = state.employees.length + 1;
          state.employees.push({
            id: newId,
            nome,
            funcao,
            ctps,
            matricula,
            escala,
            ativo: true,
            cadastral: {}
          });
        }

        StorageManager.saveEmployees(state.employees);
        document.getElementById('modal-employee-edit').classList.remove('active');
        renderEmployeesGrid();
        renderResumoHoras();
        renderTimecard();
        showToast('Colaborador salvo com sucesso!', 'success');
      });
    }
  }

  function openBatchDialog() {
    const modal = document.getElementById('modal-folhaponto-dialog');
    const errEl = document.getElementById('batch-interval-error');
    if (errEl) errEl.style.display = 'none';
    const inpBatch = document.getElementById('inp-batch-interval');
    if (inpBatch) inpBatch.value = `1-${state.employees.length}`;
    if (modal) modal.classList.add('active');
  }

  // ==========================================================================
  // REMOÇÃO DE COLABORADOR COM DUPLA CONFIRMAÇÃO
  // ==========================================================================

  let pendingRemoveEmployeeId = null;

  function openRemoveEmployeeDialog(empId) {
    const emp = state.employees.find(e => e.id === empId);
    if (!emp || !emp.nome) return;

    pendingRemoveEmployeeId = empId;

    // Preenche etapa 1
    const name1 = document.getElementById('remove-step1-emp-name');
    const role1 = document.getElementById('remove-step1-emp-role');
    const slot1 = document.getElementById('remove-step1-emp-slot');
    if (name1) name1.textContent = emp.nome;
    if (role1) role1.textContent = emp.funcao || 'Geral';
    if (slot1) slot1.textContent = `Slot #${emp.id}`;

    // Preenche etapa 2
    const name2 = document.getElementById('remove-step2-emp-name');
    if (name2) name2.textContent = emp.nome;

    const inpKeyword = document.getElementById('inp-confirm-remove-keyword');
    const btnFinal = document.getElementById('btn-confirm-remove-final');
    if (inpKeyword) inpKeyword.value = '';
    if (btnFinal) {
      btnFinal.disabled = true;
      btnFinal.style.opacity = '0.5';
      btnFinal.style.cursor = 'not-allowed';
    }

    // Inicializa mostrando a Etapa 1
    const step1 = document.getElementById('remove-emp-step-1');
    const step2 = document.getElementById('remove-emp-step-2');
    if (step1) step1.style.display = 'block';
    if (step2) step2.style.display = 'none';

    const modal = document.getElementById('modal-confirm-remove-employee');
    if (modal) modal.classList.add('active');
  }

  function bindRemoveEmployeeEvents() {
    const btnStep1Next = document.getElementById('btn-remove-step1-next');
    const btnStep2Back = document.getElementById('btn-remove-step2-back');
    const inpKeyword = document.getElementById('inp-confirm-remove-keyword');
    const btnFinal = document.getElementById('btn-confirm-remove-final');
    const step1 = document.getElementById('remove-emp-step-1');
    const step2 = document.getElementById('remove-emp-step-2');
    const modal = document.getElementById('modal-confirm-remove-employee');

    // Avança para a Etapa 2 (Segunda Confirmação)
    if (btnStep1Next) {
      btnStep1Next.addEventListener('click', () => {
        if (step1) step1.style.display = 'none';
        if (step2) step2.style.display = 'block';
        if (inpKeyword) {
          inpKeyword.value = '';
          inpKeyword.focus();
        }
      });
    }

    // Volta para a Etapa 1
    if (btnStep2Back) {
      btnStep2Back.addEventListener('click', () => {
        if (step2) step2.style.display = 'none';
        if (step1) step1.style.display = 'block';
      });
    }

    // Valida a digitação da palavra REMOVER em tempo real
    if (inpKeyword && btnFinal) {
      inpKeyword.addEventListener('input', (e) => {
        const val = e.target.value.trim().toUpperCase();
        if (val === 'REMOVER') {
          btnFinal.disabled = false;
          btnFinal.style.opacity = '1';
          btnFinal.style.cursor = 'pointer';
        } else {
          btnFinal.disabled = true;
          btnFinal.style.opacity = '0.5';
          btnFinal.style.cursor = 'not-allowed';
        }
      });

      inpKeyword.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !btnFinal.disabled) {
          e.preventDefault();
          btnFinal.click();
        }
      });
    }

    // Executa a exclusão definitiva
    if (btnFinal) {
      btnFinal.addEventListener('click', () => {
        if (!pendingRemoveEmployeeId) return;

        const val = inpKeyword ? inpKeyword.value.trim().toUpperCase() : '';
        if (val !== 'REMOVER') {
          showToast('Digite a palavra REMOVER para autorizar a exclusão.', 'warning');
          return;
        }

        const res = StorageManager.removeEmployee(pendingRemoveEmployeeId);
        if (res.success) {
          if (modal) modal.classList.remove('active');
          const removedName = res.removedName;
          pendingRemoveEmployeeId = null;

          reloadTenantData();
          renderEmployeesGrid();
          renderTimecard();
          renderResumoHoras();
          renderFolhaPontoSingle();

          showToast(`Colaborador "${removedName}" foi removido e o slot foi liberado.`, 'success');
        } else {
          showToast(res.error || 'Erro ao remover colaborador.', 'danger');
        }
      });
    }
  }

  function openEmployeeEditModal(empId) {
    const modal = document.getElementById('modal-employee-edit');
    const titleEl = document.getElementById('modal-emp-title');
    const btnDelete = document.getElementById('btn-edit-emp-delete');
    const emp = empId ? state.employees.find(e => e.id === empId) : null;

    document.getElementById('edit-emp-id').value = empId || '';
    if (emp && emp.nome) {
      if (titleEl) titleEl.textContent = `Editar Colaborador (#${emp.id})`;
      document.getElementById('edit-emp-nome').value = emp.nome;
      document.getElementById('edit-emp-funcao').value = emp.funcao || FUNCOES_DISPONIVEIS[0];
      document.getElementById('edit-emp-ctps').value = emp.ctps || '';
      document.getElementById('edit-emp-matricula').value = emp.matricula || '';
      document.getElementById('edit-emp-escala').value = emp.escala || '6x1';

      if (btnDelete) {
        btnDelete.style.display = 'inline-flex';
        btnDelete.onclick = () => {
          modal.classList.remove('active');
          openRemoveEmployeeDialog(emp.id);
        };
      }
    } else {
      if (titleEl) titleEl.textContent = empId ? `Cadastrar no Slot #${empId}` : 'Novo Colaborador';
      document.getElementById('edit-emp-nome').value = '';
      document.getElementById('edit-emp-funcao').value = FUNCOES_DISPONIVEIS[0];
      document.getElementById('edit-emp-ctps').value = '';
      document.getElementById('edit-emp-matricula').value = '';
      document.getElementById('edit-emp-escala').value = '6x1';

      if (btnDelete) btnDelete.style.display = 'none';
    }
    if (modal) modal.classList.add('active');
  }

  // Macro limparFormulario
  function limparFormularioAdmissao() {
    const formAdm = document.getElementById('form-admission');
    if (formAdm) formAdm.reset();
    document.getElementById('adm-nome').value = '';
    document.getElementById('adm-data-admissao').value = '';
    document.getElementById('adm-jornada').value = '';
    document.getElementById('adm-escala').value = '6x1';
    document.getElementById('adm-salario').value = '';
    document.getElementById('adm-hora-entrada').value = '';
    document.getElementById('adm-intervalo').value = '';
    document.getElementById('adm-hora-saida').value = '';
    document.getElementById('adm-vt-ida-qtd').value = '1';
    document.getElementById('adm-vt-ida-val').value = 'R$ 4,30';
    document.getElementById('adm-vt-volta-qtd').value = '1';
    document.getElementById('adm-vt-volta-val').value = 'R$ 4,30';
    document.getElementById('adm-nome-pai').value = '';
    document.getElementById('adm-nome-mae').value = '';
    document.getElementById('adm-nome-conjuge').value = '';
    document.getElementById('adm-filhos-qtd').value = '';
    document.getElementById('adm-ctps-num').value = '';
    document.getElementById('adm-ctps-serie').value = '';
    document.getElementById('adm-ctps-uf').value = '';
    document.getElementById('adm-rg-num').value = '';
    document.getElementById('adm-rg-emissor').value = '';
    document.getElementById('adm-rg-uf').value = '';
    document.getElementById('adm-cpf').value = '';
    document.getElementById('adm-pis').value = '';
    document.getElementById('adm-reservista').value = '';
    document.getElementById('adm-reservista-cat').value = '';
    document.getElementById('adm-titulo').value = '';
    document.getElementById('adm-endereco').value = '';
    document.getElementById('adm-complemento').value = '';
    document.getElementById('adm-bairro').value = '';
    document.getElementById('adm-cep').value = '';
    document.getElementById('adm-cidade').value = '';
    document.getElementById('adm-telefone').value = '';
    document.getElementById('adm-celular').value = '';
  }

  function salvarAdmissao() {
    const nome = document.getElementById('adm-nome').value.trim();
    const funcao = document.getElementById('adm-funcao').value;
    const escala = document.getElementById('adm-escala').value;
    const ctpsNum = document.getElementById('adm-ctps-num').value.trim();
    const ctpsSerie = document.getElementById('adm-ctps-serie').value.trim();
    const ctpsFormat = ctpsNum ? `${ctpsNum}${ctpsSerie ? '/' + ctpsSerie : ''}` : '';

    let slot = state.employees.find(e => !e.nome || !e.nome.trim());
    if (slot) {
      slot.nome = nome;
      slot.funcao = funcao;
      slot.escala = escala;
      slot.ctps = ctpsFormat;
      slot.ativo = true;
    } else {
      const newId = state.employees.length + 1;
      slot = {
        id: newId,
        nome,
        funcao,
        escala,
        ctps: ctpsFormat,
        matricula: '',
        ativo: true,
        cadastral: {}
      };
      state.employees.push(slot);
    }

    StorageManager.saveEmployees(state.employees);
    renderEmployeesGrid();
    renderResumoHoras();
    renderTimecard();

    showToast(`Funcionário ${nome} admitido e cadastrado com sucesso no Slot #${slot.id}!`, 'success');
  }

  // ==========================================================================
  // TRILHA DE AUDITORIA ANTIFRAUDE & CONFORMIDADE LEGAL
  // ==========================================================================

  function renderAuditLogs() {
    const logs = StorageManager.getAuditLogs();
    const activeTenant = StorageManager.getActiveTenant();

    // Atualiza nome do tenant no banner de segurança
    const tenantDisplay = document.getElementById('audit-tenant-display');
    if (tenantDisplay) {
      tenantDisplay.textContent = activeTenant ? `${activeTenant.razaoSocial} (${activeTenant.cnpj || 'ID: ' + activeTenant.id})` : (state.session ? state.session.displayName : 'Sistema');
    }

    // Atualiza KPIs
    const totalEl = document.getElementById('audit-kpi-total');
    const critEl = document.getElementById('audit-kpi-criticos');
    const alertEl = document.getElementById('audit-kpi-alertas');
    const infoEl = document.getElementById('audit-kpi-info');

    const totalCount = logs.length;
    const critCount = logs.filter(l => l.severity === 'CRITICO').length;
    const alertCount = logs.filter(l => l.severity === 'ALERTA').length;
    const infoCount = logs.filter(l => l.severity === 'INFO').length;

    if (totalEl) totalEl.textContent = totalCount;
    if (critEl) critEl.textContent = critCount;
    if (alertEl) alertEl.textContent = alertCount;
    if (infoEl) infoEl.textContent = infoCount;

    // Aplica Filtros
    let filtered = [...logs];
    const sev = state.auditFilter.severity;
    if (sev && sev !== 'ALL') {
      filtered = filtered.filter(l => l.severity === sev);
    }

    const term = (state.auditFilter.search || '').trim().toLowerCase();
    if (term) {
      filtered = filtered.filter(l => {
        const action = (l.action || '').toLowerCase();
        const target = (l.target || '').toLowerCase();
        const details = (l.details || '').toLowerCase();
        const user = (l.user ? l.user.name : '').toLowerCase();
        const date = (l.dateFormatted || '').toLowerCase();
        return action.includes(term) || target.includes(term) || details.includes(term) || user.includes(term) || date.includes(term);
      });
    }

    const tbody = document.getElementById('audit-logs-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td colspan="7" style="text-align: center; padding: 36px 16px; color: #64748b; font-size: 0.9rem;">
          🛡️ Nenhum registro de auditoria encontrado para os filtros selecionados.
        </td>
      `;
      tbody.appendChild(tr);
      return;
    }

    filtered.forEach(log => {
      const tr = document.createElement('tr');
      tr.style.borderBottom = '1px solid #f1f5f9';

      // Severidade
      let sevBadge = '<span class="audit-badge audit-badge-info">ℹ️ INFO</span>';
      if (log.severity === 'CRITICO') {
        sevBadge = '<span class="audit-badge audit-badge-critico">🚨 CRÍTICO</span>';
      } else if (log.severity === 'ALERTA') {
        sevBadge = '<span class="audit-badge audit-badge-alerta">⚠️ ALERTA</span>';
      }

      // Usuário / Responsável
      let userBadge = '';
      if (log.user) {
        if (log.user.role === 'admin') {
          userBadge = `<span class="audit-user-tag audit-user-role-admin">👑 Admin (${escapeHtml(log.user.name)})</span>`;
        } else {
          userBadge = `<span class="audit-user-tag audit-user-role-company">🏢 ${escapeHtml(log.user.name)}</span>`;
        }
        if (log.user.isImpersonating) {
          userBadge += `<span style="font-size: 0.68rem; color: #b91c1c; font-weight: 700; display: block; margin-top: 2px;">(Modo Suporte)</span>`;
        }
      } else {
        userBadge = '<span style="color: #94a3b8; font-size: 0.75rem;">Sistema</span>';
      }

      // Snapshot Button
      let snapAction = '<span style="color: #cbd5e1; font-size: 0.75rem;">-</span>';
      if (log.snapshot) {
        snapAction = `
          <button class="btn btn-sm btn-secondary btn-view-audit-snap" data-log-id="${log.id}" style="padding: 3px 8px; font-size: 0.72rem; display: inline-flex; align-items: center; gap: 4px;">
            🔍 <span>Comprovante</span>
          </button>
        `;
      }

      tr.innerHTML = `
        <td style="padding: 10px 14px; font-size: 0.78rem; color: #475569; white-space: nowrap;">${escapeHtml(log.dateFormatted || '-')}</td>
        <td style="padding: 10px 14px; white-space: nowrap;">${sevBadge}</td>
        <td style="padding: 10px 14px; white-space: nowrap;"><span class="audit-tag-action">${escapeHtml(log.action || '-')}</span></td>
        <td style="padding: 10px 14px; font-size: 0.825rem; font-weight: 700; color: #1e293b;">${escapeHtml(log.target || '-')}</td>
        <td style="padding: 10px 14px; white-space: nowrap;">${userBadge}</td>
        <td style="padding: 10px 14px; font-size: 0.825rem; color: #334155; line-height: 1.4; max-width: 380px;">${escapeHtml(log.details || '-')}</td>
        <td style="padding: 10px 14px; text-align: center; white-space: nowrap;">${snapAction}</td>
      `;

      tbody.appendChild(tr);
    });

    // Event listeners para botões de comprovante / snapshot
    tbody.querySelectorAll('.btn-view-audit-snap').forEach(btn => {
      btn.addEventListener('click', () => {
        const logId = btn.getAttribute('data-log-id');
        openAuditSnapshotModal(logId);
      });
    });
  }

  function openAuditSnapshotModal(logId) {
    const logs = StorageManager.getAuditLogs();
    const log = logs.find(l => l.id === logId);
    if (!log || !log.snapshot) return;

    const modal = document.getElementById('modal-audit-snapshot');
    const titleEl = document.getElementById('snap-title-event');
    const subtitleEl = document.getElementById('snap-subtitle-event');
    const empBox = document.getElementById('snap-employee-box');
    const empFields = document.getElementById('snap-employee-fields');
    const timecardBox = document.getElementById('snap-timecard-box');
    const timecardSummary = document.getElementById('snap-timecard-summary');
    const jsonRaw = document.getElementById('snap-json-raw');

    if (titleEl) titleEl.textContent = `Operação: ${log.action} (${log.target || 'Sistema'})`;
    if (subtitleEl) subtitleEl.textContent = `Registrado em ${log.dateFormatted} por ${log.user.name} (${log.user.role.toUpperCase()})`;

    // Dados do Colaborador Arquivado
    if (log.snapshot.colaborador) {
      const colab = log.snapshot.colaborador;
      empBox.style.display = 'block';
      empFields.innerHTML = `
        <div><strong>Nome:</strong> ${escapeHtml(colab.nome || '-')}</div>
        <div><strong>Função:</strong> ${escapeHtml(colab.funcao || '-')}</div>
        <div><strong>CTPS:</strong> ${escapeHtml(colab.ctps || 'Não informada')}</div>
        <div><strong>Matrícula:</strong> ${escapeHtml(colab.matricula || 'Não informada')}</div>
        <div><strong>Escala:</strong> ${escapeHtml(colab.escala || '6x1')}</div>
        <div><strong>Slot Original:</strong> #${colab.id}</div>
      `;
    } else {
      empBox.style.display = 'none';
    }

    // Horas Trabalhadas Arquivadas
    const tc = log.snapshot.timecard || log.snapshot.timecardAntes;
    const diasArray = Array.isArray(tc) ? tc : (tc && Array.isArray(tc.dias) ? tc.dias : []);
    if (diasArray.length > 0) {
      const preenchidos = diasArray.filter(d => (d.e1 && d.s1) || (d.e2 && d.s2) || (d.evento && d.evento !== 'normal'));
      timecardBox.style.display = 'block';
      timecardSummary.innerHTML = `
        <div style="margin-bottom: 6px;">Total de <strong>${preenchidos.length} dias</strong> com lançamentos ou ocorrências arquivadas antes do apagamento.</div>
        <div style="font-size: 0.75rem; color: #64748b;">Os horários e cálculos originais estão preservados no comprovante de integridade abaixo para eventual perícia trabalhista.</div>
      `;
    } else {
      timecardBox.style.display = 'none';
    }

    // JSON Raw
    if (jsonRaw) {
      jsonRaw.textContent = JSON.stringify(log.snapshot, null, 2);
    }

    // Botão de copiar JSON
    const btnCopy = document.getElementById('btn-copy-snap-json');
    if (btnCopy) {
      btnCopy.onclick = () => {
        navigator.clipboard.writeText(JSON.stringify(log.snapshot, null, 2))
          .then(() => showToast('Comprovante JSON copiado com sucesso!', 'success'))
          .catch(() => showToast('Não foi possível copiar para a área de transferência.', 'warning'));
      };
    }

    if (modal) modal.classList.add('active');
  }

  function bindAuditEvents() {
    const searchInp = document.getElementById('audit-search-input');
    const sevSelect = document.getElementById('audit-severity-filter');
    const btnRefresh = document.getElementById('btn-refresh-audit');
    const btnPrint = document.getElementById('btn-print-audit');
    const btnExport = document.getElementById('btn-export-audit-json');

    if (searchInp) {
      searchInp.addEventListener('input', (e) => {
        state.auditFilter.search = e.target.value;
        renderAuditLogs();
      });
    }

    if (sevSelect) {
      sevSelect.addEventListener('change', (e) => {
        state.auditFilter.severity = e.target.value;
        renderAuditLogs();
      });
    }

    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => {
        renderAuditLogs();
        showToast('Trilha de auditoria atualizada!', 'info');
      });
    }

    if (btnPrint) {
      btnPrint.addEventListener('click', () => {
        window.print();
      });
    }

    if (btnExport) {
      btnExport.addEventListener('click', () => {
        exportAuditJson();
      });
    }
  }

  function exportAuditJson() {
    const logs = StorageManager.getAuditLogs();
    const activeTenant = StorageManager.getActiveTenant();
    const tenantId = StorageManager.getActiveTenantId();

    const dataObj = {
      sistema: 'PontoGestão Pro 2026',
      finalidade: 'Comprovação Jurídica e Auditoria Antifraude de Cartões de Ponto',
      geradoEm: new Date().toISOString(),
      tenant: activeTenant ? {
        id: activeTenant.id,
        razaoSocial: activeTenant.razaoSocial,
        cnpj: activeTenant.cnpj
      } : { id: tenantId },
      totalEventos: logs.length,
      logs: logs
    };

    const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditoria_antifraude_${tenantId}_${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Relatório de auditoria exportado com sucesso!', 'success');
  }

  function escapeHtml(text) {
    if (!text) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Notificações Toast
  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }
});
