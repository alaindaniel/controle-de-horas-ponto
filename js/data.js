/**
 * Dados de Demonstração e Definições do Sistema
 * Dados fictícios para demonstração pública (LGPD Compliant)
 */

const INITIAL_COMPANY_DATA = {
  empresa: 'EMPRESA DEMONSTRAÇÃO SAAS LTDA',
  cnpj: '00.000.000/0001-91',
  endereco: 'Av. Paulista, 1000 - São Paulo/SP',
  inicioCiclo: '2026-06-21'
};

const FUNCOES_DISPONIVEIS = [
  'Atendente de lanchonete',
  'Forneiro',
  'Gerente',
  'Sub gerente',
  'Caixa',
  'Auxiliar de gerente',
  'Caixa responsável',
  'Atendente responsável',
  'Confeiteiro',
  'Auxiliar de Confeiteiro',
  'Auxiliar de Cozinha',
  'Aux. de Serviços Gerais',
  'Chapeiro'
];

const ESCALAS_DISPONIVEIS = [
  { id: '6x1', label: '6x1 (07:20 diárias)', carga: '07:20', minutes: 440 },
  { id: '12x36', label: '12x36 (12:00 diárias)', carga: '12:00', minutes: 720 }
];

const EVENTOS_DISPONIVEIS = [
  { id: 'normal', label: 'Normal' },
  { id: 'at. med', label: 'Atestado Médico (at. med)' },
  { id: 'folga', label: 'Folga' },
  { id: 'falta', label: 'Falta' },
  { id: 'feriado', label: 'Feriado' },
  { id: 'dom', label: 'Domingo Trabalhado (dom)' },
  { id: 'dobra', label: 'Dobra (100%)' }
];

const GRAUS_INSTRUCAO = [
  'Ensino fundamental incompleto',
  'Ensino fundamental completo',
  'Ensino médio incompleto',
  'Ensino médio completo',
  'Ensino superior incompleto',
  'Ensino superior completo'
];

const INITIAL_EMPLOYEES = [
  { id: 1, nome: 'Colaborador Demonstração 01', funcao: 'Gerente', matricula: '001', ctps: '00000000/00001', escala: '6x1', ativo: true, cadastral: {} },
  { id: 2, nome: 'Colaborador Demonstração 02', funcao: 'Caixa', matricula: '002', ctps: '00000000/00002', escala: '6x1', ativo: true, cadastral: {} },
  { id: 3, nome: 'Colaborador Demonstração 03', funcao: 'Atendente de lanchonete', matricula: '003', ctps: '00000000/00003', escala: '6x1', ativo: true, cadastral: {} },
  { id: 4, nome: 'Colaborador Demonstração 04', funcao: 'Auxiliar de Cozinha', matricula: '004', ctps: '00000000/00004', escala: '6x1', ativo: true, cadastral: {} },
  { id: 5, nome: 'Colaborador Demonstração 05', funcao: 'Chapeiro', matricula: '005', ctps: '00000000/00005', escala: '6x1', ativo: true, cadastral: {} },
  { id: 6, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 7, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 8, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 9, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 10, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 11, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 12, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 13, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 14, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 15, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 16, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 17, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 18, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 19, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 20, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 21, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} },
  { id: 22, nome: '', funcao: '', matricula: '', ctps: '', escala: '6x1', ativo: false, cadastral: {} }
];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    INITIAL_COMPANY_DATA,
    FUNCOES_DISPONIVEIS,
    ESCALAS_DISPONIVEIS,
    EVENTOS_DISPONIVEIS,
    GRAUS_INSTRUCAO,
    INITIAL_EMPLOYEES
  };
}
