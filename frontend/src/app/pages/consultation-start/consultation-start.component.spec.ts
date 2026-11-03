import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { ConsultationStartComponent } from './consultation-start.component';
import { PatientService } from '../../services/patient.service';

@Component({ template: '' })
class TelaVazia {}

describe('ConsultationStartComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'patients/:id/consultations/new', component: ConsultationStartComponent },
          { path: 'patients/:id/consultations/record', component: TelaVazia },
          { path: 'patients/:id', component: TelaVazia },
          { path: 'agenda', component: TelaVazia }
        ]),
        { provide: PatientService, useValue: { getPatient: () => of({ id: 3, name: 'Ana Souza' }) } }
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
