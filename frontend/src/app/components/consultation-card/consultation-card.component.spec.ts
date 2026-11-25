import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConsultationCardComponent } from './consultation-card.component';
import { CAUSA_NAO_REGISTRADA, Consultation, ROTULO_STATUS_CONSULTA, TEXTO_DA_CAUSA_DO_ERRO } from '../../models/consultation.model';
import { CAUSAS_DO_ERRO, CausaDoErro, STATUS_CONSULTA, StatusConsulta } from '../../models/enums';

const CINZA_NEUTRO = 'rgb(241, 245, 249)';

async function renderizar(status: StatusConsulta, erro_detalhe: CausaDoErro | null = null): Promise<HTMLElement> {
  const consulta: Consultation = { id: 1, paciente_id: 3, medico_id: 7, data: '2026-10-15T10:00:00Z', status, erro_detalhe, origem: 'ia_local' };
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

  describe('por origem do laudo', () => {
    const LAUDO_DE_IA: Consultation = {
      id: 1, paciente_id: 3, medico_id: 7, data: '2026-10-15T13:30:00Z', status: 'finalizada',
      origem: 'ia_local', transcricao: 'Paciente relata dor de cabeça.', laudo: '### Queixa principal\nDor de cabeça\n'
    };
    const LAUDO_IMPORTADO: Consultation = {
      id: 2, paciente_id: 3, medico_id: 7, data: '2019-05-20T15:00:00Z', status: 'finalizada', origem: 'importado',
      titulo: 'Avaliação cardiológica', clinica_origem: 'Clínica São Lucas', medico_externo: null, data_documento: '2019-05-20',
      laudo: 'Paciente com dor torácica atípica. Conduta: repouso.'
    };

    async function card(consulta: Consultation): Promise<HTMLElement> {
      const fixture = TestBed.createComponent(ConsultationCardComponent);
      fixture.componentRef.setInput('consultation', consulta);
      fixture.componentRef.setInput('patientId', 3);
      await fixture.whenStable();
      return fixture.nativeElement as HTMLElement;
    }

    it('o importado tem o badge âmbar, a clínica e o título, sem nada que diga que veio da IA', async () => {
      const tela = await card(LAUDO_IMPORTADO);
      const badge = tela.querySelector('.badge-importado')!;

      expect(badge.textContent?.trim()).toBe('IMPORTADO');
      expect(getComputedStyle(badge).backgroundColor).toBe('var(--mv-cor-alerta-suave)');
      expect(tela.querySelector('.clinica-origem')?.textContent?.trim()).toBe('Clínica São Lucas');
      expect(tela.querySelector('.titulo-externo')?.textContent?.trim()).toBe('Avaliação cardiológica');
      expect(tela.querySelector('.laudo-preview')).toBeNull();
      expect(tela.textContent).not.toContain('Nenhum dado capturado');
    });

    it('o importado mostra a data do documento, sem a hora que o sistema preencheu e sem recuar um dia', async () => {
      expect((await card(LAUDO_IMPORTADO)).querySelector('.date')?.textContent?.trim()).toBe('20/05/2019');
    });

    it('o importado abre o laudo pelo mesmo botão', async () => {
      expect((await card(LAUDO_IMPORTADO)).querySelector('.content-actions button')?.textContent).toContain('Abrir Detalhes do Laudo');
    });

    it('o laudo de IA leva o selo na cor primária, sem roxo, com o resumo, a data e a hora, e sem o badge', async () => {
      const tela = await card(LAUDO_DE_IA);
      const selo = tela.querySelector('.laudo-preview')!;

      expect(selo.textContent).toContain('Laudo Estruturado por IA Disponível');
      expect(getComputedStyle(selo).color).toBe('var(--mv-cor-primaria)');
      expect(tela.querySelector('.summary')?.textContent).toContain('Paciente relata dor de cabeça.');
      expect(tela.querySelector('.date')?.textContent?.trim()).toMatch(/^15\/10\/2026 \d{2}:\d{2}$/);
      expect(tela.querySelector('.badge-importado')).toBeNull();
    });

    it('o laudo de IA mostra o título que veio do servidor, em texto', async () => {
      const tela = await card({ ...LAUDO_DE_IA, titulo: '<b>Retorno</b> de cefaleia' });

      expect(tela.querySelector('.titulo-do-laudo')?.textContent?.trim()).toBe('<b>Retorno</b> de cefaleia');
      expect(tela.querySelector('.titulo-do-laudo b')).toBeNull();
    });

    it('o laudo de IA sem título não mostra a linha do título', async () => {
      const tela = await card({ ...LAUDO_DE_IA, titulo: null });

      expect(tela.querySelector('.titulo-do-laudo')).toBeNull();
    });

    it('o importado não repete o título na linha da IA', async () => {
      const tela = await card({ ...LAUDO_DE_IA, origem: 'importado', titulo: 'Avaliação cardiológica', clinica_origem: 'Clínica São Lucas', data_documento: '2019-05-20' });

      expect(tela.querySelector('.titulo-do-laudo')).toBeNull();
      expect(tela.querySelector('.titulo-externo')?.textContent?.trim()).toBe('Avaliação cardiológica');
    });

    it('o laudo escrito à mão diz isso, sem o selo de IA', async () => {
      const tela = await card({ ...LAUDO_DE_IA, laudo_a_mao: true, titulo: 'Laudo Médico' });
      const selo = tela.querySelector('.laudo-preview--medico')!;

      expect(selo.textContent?.trim()).toBe('Escrito pelo médico');
      expect(getComputedStyle(selo).color).toBe('var(--mv-cor-info)');
      expect(tela.querySelectorAll('.laudo-preview')).toHaveLength(1);
      expect(tela.textContent).not.toContain('IA');
    });

    it('o laudo da IA, com laudo_a_mao falso, segue com o selo de IA e sem a marca do médico', async () => {
      const tela = await card({ ...LAUDO_DE_IA, laudo_a_mao: false });

      expect(tela.querySelector('.laudo-preview')?.textContent).toContain('Laudo Estruturado por IA Disponível');
      expect(tela.querySelector('.laudo-preview--medico')).toBeNull();
    });

    it('sem laudo, nem a consulta à mão mostra selo', async () => {
      const tela = await card({ ...LAUDO_DE_IA, laudo_a_mao: true, laudo: null });

      expect(tela.querySelector('.laudo-preview')).toBeNull();
    });

    it('a consulta de IA sem transcrição segue dizendo que nada foi capturado', async () => {
      const tela = await card({ ...LAUDO_DE_IA, transcricao: undefined, laudo: undefined });

      expect(tela.textContent).toContain('Nenhum dado capturado nesta sessão.');
    });
  });
});
