import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { PrescriptionFormComponent } from './prescription-form.component';
import { ConsultationService } from '../../services/consultation.service';
import { PrescriptionService } from '../../services/prescription.service';
import { Consultation, ROTULO_STATUS_CONSULTA } from '../../models/consultation.model';
import { STATUS_CONSULTA } from '../../models/enums';

const CINZA_NEUTRO = 'rgb(241, 245, 249)';

const CONSULTAS: Consultation[] = STATUS_CONSULTA.map((status, i) => ({
  id: i + 1,
  paciente_id: 3,
  data: '2026-10-15T10:00:00Z',
  status
}));

describe('PrescriptionFormComponent', () => {
  async function renderizar(): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [PrescriptionFormComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '3' }) } } },
        { provide: ConsultationService, useValue: { getPatientConsultations: () => of(CONSULTAS) } },
        { provide: PrescriptionService, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(PrescriptionFormComponent);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('lista os laudos vinculáveis com o rótulo do status, sem a consulta que falhou', async () => {
    const badges = Array.from((await renderizar()).querySelectorAll('.link-status'));

    expect(badges.map(b => b.textContent?.trim())).toEqual([
      ROTULO_STATUS_CONSULTA.pendente,
      ROTULO_STATUS_CONSULTA.processando,
      ROTULO_STATUS_CONSULTA.finalizada
    ]);
    expect(badges.map(b => b.textContent).join(' ')).not.toContain('_');
  });

  it('cada status listado tem cor própria', async () => {
    const fundos = Array.from((await renderizar()).querySelectorAll('.link-status'))
      .map(b => getComputedStyle(b).backgroundColor);

    expect(fundos).not.toContain(CINZA_NEUTRO);
    expect(new Set(fundos).size).toBe(fundos.length);
  });
});
