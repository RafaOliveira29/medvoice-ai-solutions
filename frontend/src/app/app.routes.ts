import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { ConsultationStartComponent } from './pages/consultation-start/consultation-start.component';
import { ConsultationRecordingComponent } from './pages/consultation-recording/consultation-recording.component';
import { ConsultationReportComponent } from './pages/consultation-report/consultation-report.component';
import { authGuard, papelGuard, publicOnlyGuard } from './guards/auth.guard';
import { perfilPacienteGuard } from './guards/perfil-paciente.guard';
import { AuthService } from './services/auth.service';

const medico = papelGuard('medico');
const paciente = papelGuard('paciente');
const administrador = papelGuard('administrador');
const cadastro = papelGuard('medico', 'recepcionista', 'administrador');
const receituario = () => import('./pages/prescription-form/prescription-form.component').then(m => m.PrescriptionFormComponent);
const adminConta = () => import('./pages/admin-conta/admin-conta.component').then(m => m.AdminContaComponent);
const fichaDoPaciente = () => import('./pages/patient-form/patient-form.component').then(m => m.PatientFormComponent);
const primeiroAcesso = () => import('./pages/primeiro-acesso/primeiro-acesso.component').then(m => m.PrimeiroAcessoComponent);

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent),
    canActivate: [publicOnlyGuard]
  },
  { path: 'acesso/:token', loadComponent: primeiroAcesso, canActivate: [publicOnlyGuard] },
  { path: 'acesso', loadComponent: primeiroAcesso, canActivate: [publicOnlyGuard] },
  {
    path: 'redefinir-senha/:token',
    loadComponent: () => import('./pages/redefinir-senha/redefinir-senha.component').then(m => m.RedefinirSenhaComponent),
    canActivate: [publicOnlyGuard]
  },
  {
    path: 'portal',
    loadComponent: () => import('./pages/portal/portal.component').then(m => m.PortalComponent),
    canActivate: [paciente]
  },
  {
    path: 'portal/exames',
    loadComponent: () => import('./pages/meus-exames/meus-exames.component').then(m => m.MeusExamesComponent),
    canActivate: [paciente]
  },
  {
    path: 'portal/meus-dados',
    loadComponent: () => import('./pages/meus-dados/meus-dados.component').then(m => m.MeusDadosComponent),
    canActivate: [paciente]
  },
  {
    path: 'agenda',
    loadComponent: () => import('./pages/agenda/agenda.component').then(m => m.AgendaComponent),
    canActivate: [papelGuard('medico', 'recepcionista', 'paciente')]
  },
  {
    path: 'agendar',
    loadComponent: () => import('./pages/agendar/agendar.component').then(m => m.AgendarComponent),
    canActivate: [papelGuard('paciente', 'recepcionista')]
  },
  {
    path: 'agenda/:id/reagendar',
    loadComponent: () => import('./pages/reagendar/reagendar.component').then(m => m.ReagendarComponent),
    canActivate: [papelGuard('recepcionista')]
  },
  {
    path: 'perfil',
    loadComponent: () => import('./pages/meu-perfil/meu-perfil.component').then(m => m.MeuPerfilComponent),
    canActivate: [papelGuard('medico', 'recepcionista')]
  },
  {
    path: 'buscar-laudos',
    loadComponent: () => import('./pages/consultation-search/consultation-search.component').then(m => m.ConsultationSearchComponent),
    canActivate: [medico]
  },
  {
    path: 'admin',
    loadComponent: () => import('./pages/admin-painel/admin-painel.component').then(m => m.AdminPainelComponent),
    canActivate: [administrador]
  },
  {
    path: 'admin/usuarios',
    loadComponent: () => import('./pages/admin-usuarios/admin-usuarios.component').then(m => m.AdminUsuariosComponent),
    canActivate: [administrador]
  },
  { path: 'admin/usuarios/novo', loadComponent: adminConta, canActivate: [administrador] },
  { path: 'admin/usuarios/:id/editar', loadComponent: adminConta, canActivate: [administrador] },
  {
    path: 'admin/usuarios/:id/horarios',
    loadComponent: () => import('./pages/admin-horarios/admin-horarios.component').then(m => m.AdminHorariosComponent),
    canActivate: [administrador]
  },
  {
    path: 'admin/especialidades',
    loadComponent: () => import('./pages/admin-especialidades/admin-especialidades.component').then(m => m.AdminEspecialidadesComponent),
    canActivate: [administrador]
  },
  {
    path: 'sem-acesso',
    loadComponent: () => import('./pages/access-denied/access-denied.component').then(m => m.AccessDeniedComponent),
    canActivate: [authGuard]
  },
  {
    path: 'patients',
    loadComponent: () => import('./pages/patient-list/patient-list.component').then(m => m.PatientListComponent),
    canActivate: [cadastro]
  },
  { path: 'patients/new', loadComponent: fichaDoPaciente, canActivate: [cadastro] },
  { path: 'patients/edit/:id', loadComponent: fichaDoPaciente, canActivate: [cadastro] },
  {
    path: 'patients/:id',
    loadComponent: () => import('./pages/patient-profile/patient-profile.component').then(m => m.PatientProfileComponent),
    canActivate: [perfilPacienteGuard]
  },
  { path: 'patients/:id/consultations/new', component: ConsultationStartComponent, canActivate: [medico] },
  { path: 'patients/:id/consultations/record', component: ConsultationRecordingComponent, canActivate: [medico] },
  {
    path: 'patients/:id/consultations/import',
    loadComponent: () => import('./pages/consultation-import/consultation-import.component').then(m => m.ConsultationImportComponent),
    canActivate: [medico]
  },
  {
    path: 'patients/:id/consultations/:consultationId/process',
    redirectTo: ({ params, queryParams }) =>
      inject(Router).createUrlTree(['/patients', params['id'], 'consultations', params['consultationId'], 'report'], { queryParams })
  },
  { path: 'patients/:id/consultations/:consultationId/report', component: ConsultationReportComponent, canActivate: [medico] },
  { path: 'patients/:id/prescriptions/new', loadComponent: receituario, canActivate: [medico] },
  { path: 'patients/:id/prescriptions/:prescriptionId/edit', loadComponent: receituario, canActivate: [medico] },
  { path: 'patients/:id/exam-requests/:requestId/edit', loadComponent: receituario, canActivate: [medico] },
  { path: '', pathMatch: 'full', redirectTo: () => inject(AuthService).rotaInicial() },
  { path: '**', loadComponent: () => import('./pages/not-found/not-found.component').then(m => m.NotFoundComponent) }
];
