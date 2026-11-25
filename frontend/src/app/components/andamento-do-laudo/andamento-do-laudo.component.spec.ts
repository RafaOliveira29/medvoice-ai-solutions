import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { AndamentoDoLaudoComponent, INTERVALO_DO_ANDAMENTO_MS, MAXIMO_DE_CONSULTAS_DO_ANDAMENTO } from './andamento-do-laudo.component';
import { ConsultationService } from '../../services/consultation.service';
import { Consultation } from '../../models/consultation.model';
import { StatusConsulta } from '../../models/enums';

function consulta(status: StatusConsulta, mudancas: Partial<Consultation> = {}): Consultation {
  return { id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-07T10:00:00Z', status, origem: 'ia_local', ...mudancas };
}

function resposta(status: StatusConsulta, mudancas: Partial<Consultation> = {}): Observable<Consultation> {
  return of(consulta(status, mudancas));
}

function falha(status: number): Observable<Consultation> {
  return throwError(() => new HttpErrorResponse({ status, statusText: 'erro' }));
}

describe('AndamentoDoLaudoComponent', () => {
  let acompanharProcessamento: ReturnType<typeof vi.fn>;
  let router: Router;
  let fixture: ComponentFixture<AndamentoDoLaudoComponent>;
  let prontos: Consultation[];

  beforeEach(() => {
    vi.useFakeTimers();
    acompanharProcessamento = vi.fn(() => resposta('processando'));
    TestBed.configureTestingModule({
      imports: [AndamentoDoLaudoComponent],
      providers: [provideRouter([]), { provide: ConsultationService, useValue: { acompanharProcessamento } }]
    });
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function iniciar(inicial: Consultation = consulta('processando'), voltaParaAgenda = false): HTMLElement {
    fixture = TestBed.createComponent(AndamentoDoLaudoComponent);
    fixture.componentRef.setInput('consulta', inicial);
    fixture.componentRef.setInput('consultaId', 9);
    fixture.componentRef.setInput('patientId', 3);
    fixture.componentRef.setInput('voltaParaAgenda', voltaParaAgenda);
    prontos = [];
    fixture.componentInstance.pronto.subscribe(pronta => prontos.push(pronta));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function passar(vezes = 1): void {
    vi.advanceTimersByTime(INTERVALO_DO_ANDAMENTO_MS * vezes);
    fixture.detectChanges();
  }

  function etapas(tela: HTMLElement): string[] {
    return Array.from(tela.querySelectorAll('.andamento__etapa')).map(etapa => etapa.textContent?.replace(/\s+/g, ' ').trim() ?? '');
  }

  it('mostra as duas etapas e o esqueleto das quatro seções, com a transcrição em andamento', () => {
    const tela = iniciar();

    expect(etapas(tela)).toEqual(['Transcrevendo o áudio: em andamento', 'Gerando o laudo: a seguir']);
    expect(tela.querySelector('.andamento__lista')?.getAttribute('role')).toBe('status');
    expect(Array.from(tela.querySelectorAll('.andamento__secao h3')).map(titulo => titulo.textContent)).toEqual([
      'Identificação',
      'Queixa Principal',
      'História da Moléstia Atual (HMA)',
      'Conduta Clínica'
    ]);
    expect(tela.querySelector('.andamento__esqueleto')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('a etapa do laudo só fica ativa quando a resposta já traz a transcrição', () => {
    const tela = iniciar();

    passar();
    expect(tela.querySelector('.andamento__etapa--ativa')?.textContent).toContain('Transcrevendo o áudio');

    acompanharProcessamento.mockReturnValue(resposta('processando', { transcricao: 'Paciente relata dor de cabeça.' }));
    passar();
    expect(etapas(tela)).toEqual(['Transcrevendo o áudio: concluída', 'Gerando o laudo: em andamento']);
  });

  it('sem a transcrição no meio, fica em Transcrevendo o áudio até avisar o laudo pronto, e para de perguntar', () => {
    const tela = iniciar();
    passar(3);
    expect(tela.querySelector('.andamento__etapa--ativa')?.textContent).toContain('Transcrevendo o áudio');

    const pronta = consulta('finalizada', { laudo: '### Identificação\nAdulto' });
    acompanharProcessamento.mockReturnValue(of(pronta));
    passar();

    expect(prontos).toEqual([pronta]);
    passar(5);
    expect(acompanharProcessamento).toHaveBeenCalledTimes(4);
  });

  it('a consulta que já chega finalizada avisa na hora, sem abrir o intervalo', () => {
    const pronta = consulta('finalizada', { laudo: '### Conduta\nRepouso' });
    iniciar(pronta);

    expect(prontos).toEqual([pronta]);
    passar(5);
    expect(acompanharProcessamento).not.toHaveBeenCalled();
  });

  it('para de perguntar quando sai da tela', () => {
    iniciar();
    passar(2);

    fixture.destroy();
    vi.advanceTimersByTime(INTERVALO_DO_ANDAMENTO_MS * 5);

    expect(acompanharProcessamento).toHaveBeenCalledTimes(2);
  });

  it('desiste depois de 90 consultas (3 minutos) e "Continuar aguardando" recomeça a contagem', () => {
    const tela = iniciar();

    passar(MAXIMO_DE_CONSULTAS_DO_ANDAMENTO);
    expect(acompanharProcessamento).toHaveBeenCalledTimes(MAXIMO_DE_CONSULTAS_DO_ANDAMENTO);
    expect(tela.querySelector('[role="alert"]')).toBeNull();

    passar();
    expect(tela.querySelector('[role="alert"] h2')?.textContent).toBe('O laudo está demorando mais que o esperado');
    passar(10);
    expect(acompanharProcessamento).toHaveBeenCalledTimes(MAXIMO_DE_CONSULTAS_DO_ANDAMENTO);

    Array.from(tela.querySelectorAll<HTMLButtonElement>('button')).find(botao => botao.textContent?.trim() === 'Continuar aguardando')!.click();
    passar();
    expect(tela.querySelector('[role="alert"]')).toBeNull();
    expect(acompanharProcessamento).toHaveBeenCalledTimes(MAXIMO_DE_CONSULTAS_DO_ANDAMENTO + 1);
  });

  it.each([
    [true, 'Voltar à agenda', ['/agenda']],
    [false, 'Voltar ao perfil', ['/patients', 3]]
  ])('no tempo esgotado, vindo da agenda = %s, o botão é "%s"', (daAgenda, rotulo, destino) => {
    const tela = iniciar(consulta('processando'), daAgenda);
    passar(MAXIMO_DE_CONSULTAS_DO_ANDAMENTO + 1);

    const botao = tela.querySelector<HTMLButtonElement>('.processamento-voltar')!;
    expect(botao.textContent?.trim()).toBe(rotulo);
    botao.click();

    expect(router.navigate).toHaveBeenCalledWith(destino);
  });

  it('401 para de perguntar sem mostrar falha do laudo', () => {
    acompanharProcessamento.mockReturnValue(falha(401));
    const tela = iniciar();

    passar(5);

    expect(acompanharProcessamento).toHaveBeenCalledTimes(1);
    expect(tela.querySelector('[role="alert"]')).toBeNull();
  });

  it('erro de conexão mostra a mensagem de conexão, e Tentar Novamente volta a perguntar', () => {
    acompanharProcessamento.mockReturnValue(falha(0));
    const tela = iniciar();

    passar();
    expect(tela.querySelector('[role="alert"] h2')?.textContent).toBe('Sem conexão com o servidor');
    expect(tela.querySelector('.andamento__esqueleto')).toBeNull();

    acompanharProcessamento.mockReturnValue(resposta('processando'));
    tela.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    passar();
    expect(tela.querySelector('[role="alert"]')).toBeNull();
    expect(acompanharProcessamento).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['laudo_cota', 'Cota do Gemini esgotada. Tente mais tarde.'],
    ['audio_ilegivel', 'O áudio não pôde ser lido. Grave novamente.'],
    [null, 'Causa não registrada']
  ] as const)('erro_processamento com a causa %s mostra a falha e o motivo', (causa, texto) => {
    acompanharProcessamento.mockReturnValue(resposta('erro_processamento', { erro_detalhe: causa }));
    const tela = iniciar();

    passar();

    expect(tela.querySelector('[role="alert"] h2')?.textContent).toBe('Falha no Processamento');
    expect(tela.querySelector('.erro-causa')?.textContent?.trim()).toBe(texto);
    expect(tela.textContent).not.toContain('erro_processamento');
    passar(5);
    expect(acompanharProcessamento).toHaveBeenCalledTimes(1);
  });

  it('a consulta que já chega com falha mostra o cartão sem perguntar, e Tentar Novamente pergunta de novo', () => {
    const tela = iniciar(consulta('erro_processamento', { erro_detalhe: 'laudo_cota' }));

    expect(tela.querySelector('.erro-causa')?.textContent?.trim()).toBe('Cota do Gemini esgotada. Tente mais tarde.');
    passar(3);
    expect(acompanharProcessamento).not.toHaveBeenCalled();

    tela.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    passar();
    expect(acompanharProcessamento).toHaveBeenCalledTimes(1);
    expect(tela.querySelector('.andamento__etapa--ativa')?.textContent).toContain('Transcrevendo o áudio');
  });

  it('o cartão da falha oferece escrever à mão e avisa a tela, sem perguntar de novo', () => {
    const tela = iniciar(consulta('erro_processamento', { erro_detalhe: 'laudo' }));
    let pedidos = 0;
    fixture.componentInstance.escreverAMao.subscribe(() => pedidos++);

    const botao = tela.querySelector<HTMLButtonElement>('.andamento__a-mao')!;
    expect(botao.textContent?.trim()).toBe('Escrever o laudo à mão');
    botao.click();
    passar(3);

    expect(pedidos).toBe(1);
    expect(acompanharProcessamento).not.toHaveBeenCalled();
  });

  it('só a falha do laudo oferece escrever à mão: a demora e a conexão não', () => {
    acompanharProcessamento.mockReturnValue(falha(0));
    const tela = iniciar();

    passar();

    expect(tela.querySelector('[role="alert"] h2')?.textContent).toBe('Sem conexão com o servidor');
    expect(tela.querySelector('.andamento__a-mao')).toBeNull();
  });
});
