import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ConsultationStartComponent, FALHA_AO_CRIAR, RECUSA_DO_AGENDAMENTO } from './consultation-start.component';
import { PatientService } from '../../services/patient.service';
import { ConsultationService } from '../../services/consultation.service';
import { SessionExpiredComponent } from '../../components/session-expired/session-expired.component';
import { Consultation, NovaConsulta } from '../../models/consultation.model';
import { UsuarioSessao } from '../../models/auth.model';

@Component({ template: '' })
class TelaVazia {}

function consultaCriada(): Consultation {
  return { id: 41, paciente_id: 3, medico_id: 7, data: '2026-11-25T10:00:00Z', status: 'pendente', origem: 'ia_local', audio_path: undefined };
}

function recusa(status: number, detail?: string): Observable<Consultation> {
  return throwError(() => new HttpErrorResponse({ status, statusText: 'erro', error: detail === undefined ? null : { detail } }));
}

describe('ConsultationStartComponent', () => {
  let createConsultation: ReturnType<typeof vi.fn<(nova: NovaConsulta) => Observable<Consultation>>>;

  beforeEach(() => {
    createConsultation = vi.fn<(nova: NovaConsulta) => Observable<Consultation>>(() => of(consultaCriada()));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'patients/:id/consultations/new', component: ConsultationStartComponent },
          { path: 'patients/:id/consultations/record', component: TelaVazia },
          { path: 'patients/:id/consultations/:consultationId/report', component: TelaVazia },
          { path: 'patients/:id', component: TelaVazia },
          { path: 'agenda', component: TelaVazia }
        ]),
        { provide: PatientService, useValue: { getPatient: () => of({ id: 3, name: 'Ana Souza' }) } },
        { provide: ConsultationService, useValue: { createConsultation: (nova: NovaConsulta) => createConsultation(nova) } }
      ]
    });
  });

  async function abrir(url: string): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create(url);
    harness.detectChanges();
    return harness;
  }

  function linkDeCancelar(harness: RouterTestingHarness): Element {
    return harness.routeNativeElement!.querySelector('.back-link')!;
  }

  async function iniciarGravacao(url: string): Promise<string> {
    const harness = await abrir(url);
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('.btn-giant')!.click();
    await harness.fixture.whenStable();
    return TestBed.inject(Router).url;
  }

  it('fora da agenda vai à gravação sem nenhum parâmetro', async () => {
    expect(await iniciarGravacao('/patients/3/consultations/new')).toBe('/patients/3/consultations/record');
  });

  it('do Atender repassa o appointment_id à gravação', async () => {
    expect(await iniciarGravacao('/patients/3/consultations/new?appointment_id=12')).toBe(
      '/patients/3/consultations/record?appointment_id=12'
    );
  });

  it.each(['abc', '0', '-1', '1.5', '1e3', '9007199254740993'])('ignora o appointment_id inválido %s', async valor => {
    expect(await iniciarGravacao(`/patients/3/consultations/new?appointment_id=${valor}`)).toBe('/patients/3/consultations/record');
  });

  it('fora da agenda o cancelar segue indo ao perfil', async () => {
    const link = linkDeCancelar(await abrir('/patients/3/consultations/new'));

    expect(link.textContent).toContain('Cancelar e Voltar ao Perfil');
    expect(link.getAttribute('href')).toBe('/patients/3');
  });

  it('do Atender o cancelar volta à agenda', async () => {
    const link = linkDeCancelar(await abrir('/patients/3/consultations/new?appointment_id=12'));

    expect(link.textContent).toContain('Cancelar e Voltar à Agenda');
    expect(link.getAttribute('href')).toBe('/agenda');
  });
});

describe('ConsultationStartComponent — escrever o laudo sem gravar', () => {
  let createConsultation: ReturnType<typeof vi.fn<(nova: NovaConsulta) => Observable<Consultation>>>;

  beforeEach(() => {
    createConsultation = vi.fn<(nova: NovaConsulta) => Observable<Consultation>>(() => of(consultaCriada()));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'patients/:id/consultations/new', component: ConsultationStartComponent },
          { path: 'patients/:id/consultations/record', component: TelaVazia },
          { path: 'patients/:id/consultations/:consultationId/report', component: TelaVazia },
          { path: 'patients/:id', component: TelaVazia },
          { path: 'agenda', component: TelaVazia }
        ]),
        { provide: PatientService, useValue: { getPatient: () => of({ id: 3, name: 'Ana Souza' }) } },
        { provide: ConsultationService, useValue: { createConsultation: (nova: NovaConsulta) => createConsultation(nova) } }
      ]
    });
  });

  async function abrir(url: string): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create(url);
    harness.detectChanges();
    return harness;
  }

  function tela(harness: RouterTestingHarness): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function botaoSemGravar(harness: RouterTestingHarness): HTMLButtonElement {
    return tela(harness).querySelector<HTMLButtonElement>('.sem-gravar__botao')!;
  }

  async function escreverSemGravar(harness: RouterTestingHarness): Promise<void> {
    botaoSemGravar(harness).click();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  it('a gravação continua sendo o caminho principal, e o escrever sem gravar vem depois, como opção', async () => {
    const harness = await abrir('/patients/3/consultations/new');
    const botoes = Array.from(tela(harness).querySelectorAll('.action-card button')).map(b => b.textContent?.trim());

    expect(botoes).toEqual(['Iniciar Gravação', 'Escrever o laudo sem gravar']);
    expect(createConsultation).not.toHaveBeenCalled();
  });

  it('fora da agenda cria a consulta só com o paciente e abre o laudo pedindo o editor', async () => {
    const harness = await abrir('/patients/3/consultations/new');

    await escreverSemGravar(harness);

    expect(createConsultation).toHaveBeenCalledTimes(1);
    expect(createConsultation).toHaveBeenCalledWith({ paciente_id: 3 });
    expect(TestBed.inject(Router).url).toBe('/patients/3/consultations/41/report?escrever=a-mao');
  });

  it('do Atender manda o appointment_id e o laudo volta à agenda', async () => {
    const harness = await abrir('/patients/3/consultations/new?appointment_id=12');

    await escreverSemGravar(harness);

    expect(createConsultation).toHaveBeenCalledWith({ paciente_id: 3, appointment_id: 12 });
    expect(TestBed.inject(Router).url).toBe('/patients/3/consultations/41/report?escrever=a-mao&origem=agenda');
  });

  it('enquanto cria, os dois botões ficam desabilitados e um segundo clique não cria outra consulta', async () => {
    const pendente = new Subject<Consultation>();
    createConsultation.mockReturnValue(pendente);
    const harness = await abrir('/patients/3/consultations/new');

    await escreverSemGravar(harness);
    botaoSemGravar(harness).click();

    expect(botaoSemGravar(harness).textContent?.trim()).toBe('Abrindo o editor...');
    expect(botaoSemGravar(harness).disabled).toBe(true);
    expect(tela(harness).querySelector<HTMLButtonElement>('.btn-giant')!.disabled).toBe(true);
    expect(createConsultation).toHaveBeenCalledTimes(1);
    pendente.complete();
  });

  it('a recusa do agendamento mostra o motivo do servidor e devolve os botões', async () => {
    createConsultation.mockReturnValue(recusa(409, 'Esse agendamento já tem uma consulta registrada.'));
    const harness = await abrir('/patients/3/consultations/new?appointment_id=12');

    await escreverSemGravar(harness);

    const erro = tela(harness).querySelector('.sem-gravar__erro')!;
    expect(erro.textContent?.trim()).toBe('Esse agendamento já tem uma consulta registrada.');
    expect(erro.getAttribute('role')).toBe('alert');
    expect(botaoSemGravar(harness).disabled).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/patients/3/consultations/new?appointment_id=12');
  });

  it('tentar de novo depois de uma falha tira a mensagem enquanto cria', async () => {
    createConsultation.mockReturnValueOnce(recusa(500));
    const harness = await abrir('/patients/3/consultations/new');
    await escreverSemGravar(harness);
    expect(tela(harness).querySelector('.sem-gravar__erro')).toBeTruthy();

    const pendente = new Subject<Consultation>();
    createConsultation.mockReturnValueOnce(pendente);
    await escreverSemGravar(harness);

    expect(tela(harness).querySelector('.sem-gravar__erro')).toBeNull();
    pendente.complete();
  });

  it('o 404 do agendamento sem motivo usa a frase da tela', async () => {
    createConsultation.mockReturnValue(recusa(404));
    const harness = await abrir('/patients/3/consultations/new?appointment_id=12');

    await escreverSemGravar(harness);

    expect(tela(harness).querySelector('.sem-gravar__erro')?.textContent?.trim()).toBe(RECUSA_DO_AGENDAMENTO);
  });

  it.each([
    ['500 do servidor', '/patients/3/consultations/new', 500],
    ['409 fora da agenda', '/patients/3/consultations/new', 409]
  ])('%s mostra a falha genérica, sem repetir o detalhe', async (_caso, url, status) => {
    createConsultation.mockReturnValue(recusa(status, 'detalhe interno'));
    const harness = await abrir(url);

    await escreverSemGravar(harness);

    expect(tela(harness).querySelector('.sem-gravar__erro')?.textContent?.trim()).toBe(FALHA_AO_CRIAR);
  });

  it('com a sessão vencida, pede o login ali e, depois de entrar, cria a consulta e abre o editor', async () => {
    createConsultation.mockReturnValueOnce(recusa(401));
    const harness = await abrir('/patients/3/consultations/new');

    await escreverSemGravar(harness);
    expect(tela(harness).textContent).toContain('Sua sessão expirou, entre novamente para continuar.');
    expect(tela(harness).querySelector('.sem-gravar__erro')).toBeNull();

    const aviso = harness.fixture.debugElement.query(By.directive(SessionExpiredComponent)).componentInstance as SessionExpiredComponent;
    aviso.autenticado.emit({ id: 7, name: 'Dra. Helena', email: 'helena@exemplo.test', role: 'medico', specialty: 'clinica_geral', patient_id: null } as UsuarioSessao);
    await harness.fixture.whenStable();

    expect(createConsultation).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(Router).url).toBe('/patients/3/consultations/41/report?escrever=a-mao');
  });
});
