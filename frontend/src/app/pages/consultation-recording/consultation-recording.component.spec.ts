import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, ParamMap, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ConsultationRecordingComponent } from './consultation-recording.component';
import { ConsultationService } from '../../services/consultation.service';
import { AudioRecordingService } from '../../services/audio-recording.service';
import { Consultation } from '../../models/consultation.model';
import { environment } from '../../../environments/environment';

const CONSULTA: Consultation = { id: 42, paciente_id: 3, medico_id: 7, data: '2026-10-07T10:00:00Z', status: 'processando' };

function falha(status: number) {
  return throwError(() => new HttpErrorResponse({ status, statusText: 'erro' }));
}

describe('ConsultationRecordingComponent', () => {
  let blob: Blob;
  let audio: {
    startRecording: ReturnType<typeof vi.fn>;
    setupAudioContextForVisualizer: ReturnType<typeof vi.fn>;
    stopRecording: ReturnType<typeof vi.fn>;
    cleanup: ReturnType<typeof vi.fn>;
  };
  let consultas: {
    createConsultation: ReturnType<typeof vi.fn>;
    uploadConsultationAudio: ReturnType<typeof vi.fn>;
  };
  let router: Router;
  let rota: { snapshot: { paramMap: ParamMap; queryParamMap: ParamMap } };

  beforeEach(() => {
    vi.useFakeTimers();
    rota = { snapshot: { paramMap: convertToParamMap({ id: '3' }), queryParamMap: convertToParamMap({}) } };
    blob = new Blob(['audio'], { type: 'audio/webm' });
    audio = {
      startRecording: vi.fn().mockResolvedValue(undefined),
      setupAudioContextForVisualizer: vi.fn().mockReturnValue(null),
      stopRecording: vi.fn().mockResolvedValue(blob),
      cleanup: vi.fn()
    };
    consultas = {
      createConsultation: vi.fn(() => of(CONSULTA)),
      uploadConsultationAudio: vi.fn()
    };
    TestBed.configureTestingModule({
      imports: [ConsultationRecordingComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: rota },
        { provide: AudioRecordingService, useValue: audio },
        { provide: ConsultationService, useValue: consultas }
      ]
    });
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function gravar(): Promise<ComponentFixture<ConsultationRecordingComponent>> {
    const fixture = TestBed.createComponent(ConsultationRecordingComponent);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    return fixture;
  }

  async function gravarEFinalizar(): Promise<ComponentFixture<ConsultationRecordingComponent>> {
    const fixture = await gravar();
    await fixture.componentInstance.finishRecording();
    fixture.detectChanges();
    return fixture;
  }

  it('o cronômetro anda com o relógio e para quando a gravação termina', async () => {
    consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));
    const fixture = await gravar();

    await vi.advanceTimersByTimeAsync(3000);
    expect(fixture.componentInstance.formattedTime()).toBe('00:03');

    await fixture.componentInstance.finishRecording();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fixture.componentInstance.formattedTime()).toBe('00:03');
  });

  it('401 no upload mostra a sessão expirada, guarda o áudio e não navega', async () => {
    consultas.uploadConsultationAudio.mockReturnValueOnce(falha(401));

    const fixture = await gravarEFinalizar();
    const tela = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.state()).toBe('SESSION_EXPIRED');
    expect(fixture.componentInstance.hasPendingAudio()).toBe(true);
    expect(tela.textContent).toContain('Sua sessão expirou, entre novamente para enviar.');
    expect(tela.querySelector('app-login-form')).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('reenvia o mesmo áudio para a mesma consulta, sem criar outra', async () => {
    consultas.uploadConsultationAudio.mockReturnValueOnce(falha(401)).mockReturnValueOnce(of(CONSULTA));
    const fixture = await gravarEFinalizar();

    fixture.componentInstance.sendAudio();

    expect(consultas.createConsultation).toHaveBeenCalledTimes(1);
    expect(consultas.uploadConsultationAudio).toHaveBeenCalledTimes(2);
    expect(consultas.uploadConsultationAudio).toHaveBeenNthCalledWith(2, 42, blob);
    expect(router.navigate).toHaveBeenCalledWith(['/patients', 3, 'consultations', 42, 'process']);
  });

  it('401 ao criar a consulta reenvia criando-a só depois do login', async () => {
    consultas.createConsultation.mockReturnValueOnce(falha(401));
    consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));
    const fixture = await gravarEFinalizar();

    expect(fixture.componentInstance.state()).toBe('SESSION_EXPIRED');
    fixture.componentInstance.sendAudio();

    expect(consultas.createConsultation).toHaveBeenCalledTimes(2);
    expect(consultas.uploadConsultationAudio).toHaveBeenCalledTimes(1);
  });

  it('outro erro no envio mostra "Enviar novamente" com o áudio guardado', async () => {
    consultas.uploadConsultationAudio.mockReturnValueOnce(falha(0));

    const fixture = await gravarEFinalizar();
    const tela = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.state()).toBe('ERROR');
    expect(tela.textContent).toContain('Enviar novamente');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('solta o microfone assim que a gravação termina', async () => {
    consultas.uploadConsultationAudio.mockReturnValueOnce(falha(401));

    await gravarEFinalizar();

    expect(audio.cleanup).toHaveBeenCalled();
  });

  describe('atendendo um agendamento', () => {
    beforeEach(() => {
      rota.snapshot.queryParamMap = convertToParamMap({ appointment_id: '12' });
    });

    it('cria a consulta com o appointment_id da rota', async () => {
      consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));

      await gravarEFinalizar();

      expect(consultas.createConsultation).toHaveBeenCalledWith({ paciente_id: 3, appointment_id: 12 });
    });

    it('falha no upload reenvia para a mesma consulta, sem um segundo POST', async () => {
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(500)).mockReturnValueOnce(of(CONSULTA));
      const fixture = await gravarEFinalizar();

      expect(fixture.componentInstance.state()).toBe('ERROR');
      fixture.componentInstance.sendAudio();

      expect(consultas.createConsultation).toHaveBeenCalledTimes(1);
      expect(consultas.uploadConsultationAudio).toHaveBeenNthCalledWith(2, 42, blob);
    });

    it('401 ao criar a consulta repete o POST com o mesmo appointment_id depois do login', async () => {
      consultas.createConsultation.mockReturnValueOnce(falha(401));
      consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));
      const fixture = await gravarEFinalizar();

      fixture.componentInstance.sendAudio();

      expect(consultas.createConsultation).toHaveBeenCalledTimes(2);
      expect(consultas.createConsultation).toHaveBeenNthCalledWith(2, { paciente_id: 3, appointment_id: 12 });
    });

    it('cancelar volta à agenda', async () => {
      const fixture = await gravar();

      fixture.componentInstance.cancelRecording();

      expect(router.navigate).toHaveBeenCalledWith(['/agenda']);
    });

    it('a tela de erro oferece voltar à agenda', async () => {
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(500));

      const fixture = await gravarEFinalizar();
      const tela = fixture.nativeElement as HTMLElement;

      expect(tela.textContent).toContain('Voltar à Agenda');
      expect(tela.textContent).not.toContain('Voltar ao Perfil');
    });
  });

  describe('fora da agenda', () => {
    it('cancelar segue indo ao perfil', async () => {
      const fixture = await gravar();

      fixture.componentInstance.cancelRecording();

      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3]);
    });

    it('a tela de erro segue oferecendo voltar ao perfil', async () => {
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(500));

      const fixture = await gravarEFinalizar();

      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Voltar ao Perfil');
    });

    it.each(['abc', '0', '-1', '1e3', '9007199254740993'])('appointment_id inválido (%s) grava sem vínculo', async valor => {
      rota.snapshot.queryParamMap = convertToParamMap({ appointment_id: valor });
      consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));

      await gravarEFinalizar();

      expect(consultas.createConsultation).toHaveBeenCalledWith({ paciente_id: 3 });
    });
  });
});

describe('ConsultationRecordingComponent — corpo do POST', () => {
  let controle: HttpTestingController;

  async function corpoDoPost(queryParams: Record<string, string>): Promise<unknown> {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      imports: [ConsultationRecordingComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: '3' }), queryParamMap: convertToParamMap(queryParams) } }
        },
        {
          provide: AudioRecordingService,
          useValue: {
            startRecording: vi.fn().mockResolvedValue(undefined),
            setupAudioContextForVisualizer: vi.fn().mockReturnValue(null),
            stopRecording: vi.fn().mockResolvedValue(new Blob(['audio'], { type: 'audio/webm' })),
            cleanup: vi.fn()
          }
        }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ConsultationRecordingComponent);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    await fixture.componentInstance.finishRecording();
    return controle.expectOne(`${environment.apiUrl}/consultations/`).request.body;
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fora da agenda sai sem o campo appointment_id', async () => {
    const corpo = await corpoDoPost({});

    expect(corpo).toStrictEqual({ paciente_id: 3 });
    expect(corpo).not.toHaveProperty('appointment_id');
  });

  it('do Atender sai com o appointment_id como número', async () => {
    expect(await corpoDoPost({ appointment_id: '12' })).toStrictEqual({ paciente_id: 3, appointment_id: 12 });
  });
});
