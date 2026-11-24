import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, ParamMap, Router, convertToParamMap, provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { ConsultationProcessingComponent } from './consultation-processing.component';
import { ConsultationService } from '../../services/consultation.service';
import { Consultation } from '../../models/consultation.model';
import { StatusConsulta } from '../../models/enums';

const INTERVALO_MS = 2000;
const TENTATIVAS = 90;

function consulta(status: StatusConsulta): Observable<Consultation> {
  return of({ id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-07T10:00:00Z', status, origem: 'ia_local' });
}

function falha(status: number): Observable<Consultation> {
  return throwError(() => new HttpErrorResponse({ status, statusText: 'erro' }));
}

describe('ConsultationProcessingComponent', () => {
  let acompanharProcessamento: ReturnType<typeof vi.fn>;
  let router: Router;
  let rota: { snapshot: { paramMap: ParamMap; queryParamMap: ParamMap } };

  beforeEach(() => {
    vi.useFakeTimers();
    acompanharProcessamento = vi.fn(() => consulta('processando'));
    rota = { snapshot: { paramMap: convertToParamMap({ id: '3', consultationId: '9' }), queryParamMap: convertToParamMap({}) } };
    TestBed.configureTestingModule({
      imports: [ConsultationProcessingComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: rota },
        { provide: ConsultationService, useValue: { acompanharProcessamento } }
      ]
    });
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function iniciar(): ComponentFixture<ConsultationProcessingComponent> {
    const fixture = TestBed.createComponent(ConsultationProcessingComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('desiste depois de 90 consultas (3 minutos) com a mensagem própria', () => {
    const fixture = iniciar();

    vi.advanceTimersByTime(INTERVALO_MS * TENTATIVAS);
    expect(acompanharProcessamento).toHaveBeenCalledTimes(TENTATIVAS);
    expect(fixture.componentInstance.error()).toBeNull();

    vi.advanceTimersByTime(INTERVALO_MS);
    expect(fixture.componentInstance.error()).toBe('TIMED_OUT');

    vi.advanceTimersByTime(INTERVALO_MS * 10);
    expect(acompanharProcessamento).toHaveBeenCalledTimes(TENTATIVAS);
  });

  it('"Continuar aguardando" recomeça a contagem', () => {
    const fixture = iniciar();
    vi.advanceTimersByTime(INTERVALO_MS * (TENTATIVAS + 1));

    fixture.componentInstance.retry();
    vi.advanceTimersByTime(INTERVALO_MS);

    expect(fixture.componentInstance.error()).toBeNull();
    expect(acompanharProcessamento).toHaveBeenCalledTimes(TENTATIVAS + 1);
  });

  it('401 para o polling sem mostrar falha do laudo', () => {
    acompanharProcessamento.mockReturnValue(falha(401));
    const fixture = iniciar();

    vi.advanceTimersByTime(INTERVALO_MS * 5);

    expect(acompanharProcessamento).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.error()).toBeNull();
  });

  it('erro de conexão mostra a mensagem de conexão, não a de falha do laudo', () => {
    acompanharProcessamento.mockReturnValue(falha(0));
    const fixture = iniciar();

    vi.advanceTimersByTime(INTERVALO_MS);

    expect(fixture.componentInstance.error()).toBe('CONNECTION');
  });

  it.each([
    ['laudo_cota', 'Cota do Gemini esgotada. Tente mais tarde.'],
    ['audio_ilegivel', 'O áudio não pôde ser lido. Grave novamente.'],
    [null, 'Causa não registrada']
  ] as const)('status erro_processamento com a causa %s mostra a falha e o motivo', (causa, texto) => {
    acompanharProcessamento.mockReturnValue(of({ id: 9, paciente_id: 3, medico_id: 7, data: '2026-10-07T10:00:00Z', status: 'erro_processamento', erro_detalhe: causa }));
    const fixture = iniciar();

    vi.advanceTimersByTime(INTERVALO_MS);
    fixture.detectChanges();

    expect(fixture.componentInstance.error()).toBe('REPORT_FAILED');
    expect((fixture.nativeElement as HTMLElement).querySelector('.erro-causa')?.textContent?.trim()).toBe(texto);
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('erro_processamento');
  });

  it('status finalizada leva ao laudo', () => {
    acompanharProcessamento.mockReturnValue(consulta('finalizada'));
    iniciar();

    vi.advanceTimersByTime(INTERVALO_MS + 800);

    expect(router.navigate).toHaveBeenCalledWith(['/patients', 3, 'consultations', 9, 'report']);
  });

  it('vindo da agenda, leva ao laudo mantendo a origem', () => {
    rota.snapshot.queryParamMap = convertToParamMap({ origem: 'agenda' });
    acompanharProcessamento.mockReturnValue(consulta('finalizada'));
    iniciar();

    vi.advanceTimersByTime(INTERVALO_MS + 800);

    expect(router.navigate).toHaveBeenCalledWith(['/patients', 3, 'consultations', 9, 'report'], { queryParams: { origem: 'agenda' } });
  });

  it.each([
    [{ origem: 'agenda' }, 'Voltar à agenda', ['/agenda']],
    [{}, 'Voltar ao perfil', ['/patients', 3]],
    [{ origem: '/qualquer-lugar' }, 'Voltar ao perfil', ['/patients', 3]]
  ])('no tempo esgotado com %j, o botão é "%s"', (query, rotulo, destino) => {
    rota.snapshot.queryParamMap = convertToParamMap(query);
    const fixture = iniciar();
    vi.advanceTimersByTime(INTERVALO_MS * (TENTATIVAS + 1));
    fixture.detectChanges();

    const botao = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.processamento-voltar')!;
    expect(botao.textContent?.trim()).toBe(rotulo);
    botao.click();

    expect(router.navigate).toHaveBeenCalledWith(destino);
  });
});
