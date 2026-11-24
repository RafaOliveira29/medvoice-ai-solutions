import { Papel } from '../../models/enums';

export interface ItemMenu {
  rotulo: string;
  icone: string;
  rota: string;
}

const ICONE = {
  agenda: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z',
  pacientes: 'M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4 4 4 0 004 4zm6 0a4 4 0 10-3.87-3',
  buscar: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
  novoPaciente: 'M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z',
  inicio: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  exames: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
  dados: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
  especialidades: 'M4 6h16M4 12h16M4 18h7m5 0l2 2 4-4',
  usuarios: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z',
  painel: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z'
};

export const MENU_POR_PAPEL: Record<Papel, readonly ItemMenu[]> = {
  medico: [
    { rotulo: 'Agenda', icone: ICONE.agenda, rota: '/agenda' },
    { rotulo: 'Pacientes', icone: ICONE.pacientes, rota: '/patients' },
    { rotulo: 'Buscar laudos e exames', icone: ICONE.buscar, rota: '/buscar-laudos' },
    { rotulo: 'Meu perfil', icone: ICONE.dados, rota: '/perfil' }
  ],
  recepcionista: [
    { rotulo: 'Agenda geral', icone: ICONE.agenda, rota: '/agenda' },
    { rotulo: 'Pacientes', icone: ICONE.pacientes, rota: '/patients' },
    { rotulo: 'Novo paciente', icone: ICONE.novoPaciente, rota: '/patients/new' },
    { rotulo: 'Meu perfil', icone: ICONE.dados, rota: '/perfil' }
  ],
  paciente: [
    { rotulo: 'Início', icone: ICONE.inicio, rota: '/portal' },
    { rotulo: 'Meus agendamentos', icone: ICONE.agenda, rota: '/agenda' },
    { rotulo: 'Meus exames', icone: ICONE.exames, rota: '/portal/exames' },
    { rotulo: 'Meus dados', icone: ICONE.dados, rota: '/portal/meus-dados' }
  ],
  administrador: [
    { rotulo: 'Painel', icone: ICONE.painel, rota: '/admin' },
    { rotulo: 'Usuários', icone: ICONE.usuarios, rota: '/admin/usuarios' },
    { rotulo: 'Especialidades', icone: ICONE.especialidades, rota: '/admin/especialidades' },
    { rotulo: 'Pacientes', icone: ICONE.pacientes, rota: '/patients' }
  ]
};

export const ROTULO_PAPEL: Record<Papel, string> = {
  medico: 'Médico(a)',
  recepcionista: 'Recepcionista',
  paciente: 'Paciente',
  administrador: 'Administrador(a)'
};
