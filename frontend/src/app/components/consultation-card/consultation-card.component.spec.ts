import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConsultationCardComponent } from './consultation-card.component';
import { CAUSA_NAO_REGISTRADA, Consultation, ROTULO_STATUS_CONSULTA, TEXTO_DA_CAUSA_DO_ERRO } from '../../models/consultation.model';
import { CAUSAS_DO_ERRO, CausaDoErro, STATUS_CONSULTA, StatusConsulta } from '../../models/enums';

const CINZA_NEUTRO = 'rgb(241, 245, 249)';

async function renderizar(status: StatusConsulta, erro_detalhe: CausaDoErro | null = null): Promise<HTMLElement> {
  const consulta: Consultation = { id: 1, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status, erro_detalhe };
  const fixture = TestBed.createComponent(ConsultationCardComponent);
  fixture.componentRef.setInput('consultation', consulta);
  fixture.componentRef.setInput('patientId', 3);
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('ConsultationCardComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ConsultationCardComponent],
      providers: [provideRouter([])]
    });
  });

  it.each(STATUS_CONSULTA)('o status %s aparece com o rótulo em português, nunca o valor cru', async (status) => {
    const badge = (await renderizar(status)).querySelector('.status-badge')!;

    expect(badge.textContent?.trim()).toBe(ROTULO_STATUS_CONSULTA[status]);
    expect(badge.textContent).not.toContain(status);
    expect(badge.classList).toContain(status);
  });

  it('cada um dos 4 status tem cor própria no badge e no marcador', async () => {
    const fundos: string[] = [];
    const marcadores: string[] = [];
    for (const status of STATUS_CONSULTA) {
      const card = await renderizar(status);
      fundos.push(getComputedStyle(card.querySelector('.status-badge')!).backgroundColor);
      marcadores.push(getComputedStyle(card.querySelector('.timeline-marker')!).backgroundColor);
    }

    expect(fundos).not.toContain(CINZA_NEUTRO);
    expect(new Set(fundos).size).toBe(STATUS_CONSULTA.length);
    expect(new Set(marcadores).size).toBe(STATUS_CONSULTA.length);
  });

  it.each(CAUSAS_DO_ERRO)('a falha com a causa %s mostra o motivo em português, nunca o código', async (causa) => {
    const causaNaTela = (await renderizar('erro_processamento', causa)).querySelector('.erro-causa');

    expect(causaNaTela?.textContent?.trim()).toBe(TEXTO_DA_CAUSA_DO_ERRO[causa]);
    expect(causaNaTela?.textContent?.trim()).not.toBe(causa);
  });

  it('a falha sem causa registrada diz isso', async () => {
    expect((await renderizar('erro_processamento', null)).querySelector('.erro-causa')?.textContent?.trim()).toBe(CAUSA_NAO_REGISTRADA);
  });

  it('uma causa que o front ainda não conhece também cai em "Causa não registrada"', async () => {
    const desconhecida = 'causa_futura' as CausaDoErro;

    expect((await renderizar('erro_processamento', desconhecida)).querySelector('.erro-causa')?.textContent?.trim()).toBe(CAUSA_NAO_REGISTRADA);
  });

  it.each(['pendente', 'processando', 'finalizada'] as const)('o status %s não mostra linha de causa', async (status) => {
    expect((await renderizar(status, 'laudo')).querySelector('.erro-causa')).toBeNull();
  });
});
