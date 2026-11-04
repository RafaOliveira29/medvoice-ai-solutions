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

const CONSULTA: Consultation = { id: 42, paciente_id: 3, medico_id: 7, data: '2026-10-07T10:00:00Z', status: 'processando', origem: 'ia_local' };

function falha(status: number, detail?: string) {
  return throwError(() => new HttpErrorResponse({ status, statusText: 'erro', error: detail ? { detail } : null }));
}

const JA_VINCULADO = 'Esse agendamento já tem uma consulta registrada.';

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

  describe('áudio acima do limite (413)', () => {
    const LIMITE = 'O áudio passa do limite de 100 MB e não foi gravado.';

    function botoes(tela: HTMLElement): string[] {
      return Array.from(tela.querySelectorAll('.error-actions button')).map(botao => botao.textContent?.trim() ?? '');
    }

    it('mostra o motivo do servidor e o que ficou no sistema, sem "Enviar novamente"', async () => {
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(413, LIMITE));

      const fixture = await gravarEFinalizar();
      const tela = fixture.nativeElement as HTMLElement;

      expect(fixture.componentInstance.state()).toBe('ERROR');
      expect(tela.querySelector('.recusa-do-tamanho h2')?.textContent).toContain('A gravação não foi enviada');
      expect(tela.textContent).toContain(LIMITE);
      expect(tela.textContent).toContain('A consulta ficou no prontuário como pendente, sem áudio.');
      expect(tela.textContent).toContain('ao sair, ela é descartada');
      expect(tela.textContent).not.toContain('O agendamento ficou como realizado.');
      expect(tela.textContent).not.toContain('Enviar novamente');
      expect(botoes(tela)).toEqual(['Voltar ao Perfil']);
      expect(consultas.uploadConsultationAudio).toHaveBeenCalledTimes(1);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('sem detail do servidor, explica o limite com o texto padrão', async () => {
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(413));

      const fixture = await gravarEFinalizar();
      const tela = fixture.nativeElement as HTMLElement;

      expect(tela.textContent).toContain('O áudio passa do limite de tamanho e não foi gravado.');
      expect(tela.textContent).not.toContain('Enviar novamente');
    });

    it('vindo da agenda, avisa que o agendamento ficou como realizado e volta à agenda', async () => {
      rota.snapshot.queryParamMap = convertToParamMap({ appointment_id: '12' });
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(413, LIMITE));

      const fixture = await gravarEFinalizar();
      const tela = fixture.nativeElement as HTMLElement;

      expect(tela.textContent).toContain('O agendamento ficou como realizado.');
      expect(botoes(tela)).toEqual(['Voltar à Agenda']);

      tela.querySelector<HTMLButtonElement>('.error-actions button')!.click();
      expect(router.navigate).toHaveBeenCalledWith(['/agenda']);
    });

    it('depois de salvar sem ligar à agenda, não fala do agendamento e volta ao perfil', async () => {
      rota.snapshot.queryParamMap = convertToParamMap({ appointment_id: '12' });
      consultas.createConsultation.mockReturnValueOnce(falha(409, JA_VINCULADO));
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(413, LIMITE));
      const fixture = await gravarEFinalizar();

      fixture.componentInstance.salvarSemVinculo();
      fixture.detectChanges();
      const tela = fixture.nativeElement as HTMLElement;

      expect(tela.querySelector('.recusa-do-agendamento')).toBeNull();
      expect(tela.textContent).toContain(LIMITE);
      expect(tela.textContent).not.toContain('O agendamento ficou como realizado.');
      expect(botoes(tela)).toEqual(['Voltar ao Perfil']);
    });

    it('a sessão vencida antes do 413 chega à mesma recusa depois do login', async () => {
      consultas.uploadConsultationAudio.mockReturnValueOnce(falha(401)).mockReturnValueOnce(falha(413, LIMITE));
      const fixture = await gravarEFinalizar();

      fixture.componentInstance.sendAudio();
      fixture.detectChanges();
      const tela = fixture.nativeElement as HTMLElement;

      expect(tela.querySelector('.recusa-do-tamanho')).not.toBeNull();
      expect(tela.querySelector('app-login-form')).toBeNull();
      expect(consultas.createConsultation).toHaveBeenCalledTimes(1);
    });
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

    it('segue ao processamento marcando que veio da agenda', async () => {
      consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));

      await gravarEFinalizar();

      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3, 'consultations', 42, 'process'], { queryParams: { origem: 'agenda' } });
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

    describe('recusa do agendamento', () => {
      function recusa(fixture: ComponentFixture<ConsultationRecordingComponent>): HTMLElement | null {
        return (fixture.nativeElement as HTMLElement).querySelector('.recusa-do-agendamento');
      }

      function botao(fixture: ComponentFixture<ConsultationRecordingComponent>, rotulo: string): HTMLButtonElement {
        const botoes = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
        return botoes.find(item => item.textContent?.includes(rotulo))!;
      }

      it.each([
        [404, 'Agendamento não encontrado'],
        [409, 'Esse agendamento é de outro paciente.'],
        [409, 'Essa mudança de status não é permitida.']
      ])('%i "%s" mostra o motivo e a consequência, com o áudio guardado', async (status, detalhe) => {
        consultas.createConsultation.mockReturnValueOnce(falha(status, detalhe));

        const fixture = await gravarEFinalizar();
        const tela = recusa(fixture)!;

        expect(tela.textContent).toContain('A gravação não foi ligada ao agendamento');
        expect(tela.textContent).toContain(detalhe);
        expect(tela.textContent).toContain('A gravação de 00:00 continua guardada nesta tela.');
        expect(tela.textContent).toContain('a consulta fica só no prontuário do paciente e o agendamento não muda.');
        expect(tela.textContent).not.toContain('Ela será separada');
        expect(tela.textContent).not.toContain('Enviar novamente');
        expect(fixture.componentInstance.hasPendingAudio()).toBe(true);
        expect(consultas.uploadConsultationAudio).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
      });

      it('"já vinculado" avisa antes do clique que a consulta será separada', async () => {
        consultas.createConsultation.mockReturnValueOnce(falha(409, JA_VINCULADO));

        const fixture = await gravarEFinalizar();

        expect(recusa(fixture)!.textContent).toContain(JA_VINCULADO);
        expect(recusa(fixture)!.textContent).toContain('Ela será separada da consulta já registrada neste agendamento.');
      });

      it('sem o motivo no corpo, mostra um texto próprio', async () => {
        consultas.createConsultation.mockReturnValueOnce(falha(409));

        const fixture = await gravarEFinalizar();

        expect(recusa(fixture)!.textContent).toContain('Não foi possível ligar a gravação a este agendamento.');
      });

      it('"Salvar sem ligar" reenvia o mesmo áudio com o POST sem o campo e segue ao processamento', async () => {
        consultas.createConsultation.mockReturnValueOnce(falha(409, JA_VINCULADO));
        consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));
        const fixture = await gravarEFinalizar();

        botao(fixture, 'Salvar sem ligar à agenda').click();

        expect(consultas.createConsultation.mock.calls[1][0]).toStrictEqual({ paciente_id: 3 });
        expect(consultas.uploadConsultationAudio).toHaveBeenCalledExactlyOnceWith(42, blob);
        expect(router.navigate).toHaveBeenCalledWith(['/patients', 3, 'consultations', 42, 'process']);
      });

      it('falha depois de "Salvar sem ligar" cai no erro genérico, sem repetir a recusa', async () => {
        consultas.createConsultation.mockReturnValueOnce(falha(409, JA_VINCULADO)).mockReturnValueOnce(falha(409, 'Outro conflito'));
        const fixture = await gravarEFinalizar();

        botao(fixture, 'Salvar sem ligar à agenda').click();
        fixture.detectChanges();

        const tela = fixture.nativeElement as HTMLElement;
        expect(recusa(fixture)).toBeNull();
        expect(tela.textContent).toContain('Enviar novamente');
        expect(tela.textContent).toContain('Voltar ao Perfil');
      });

      it('"Descartar" volta à agenda sem criar consulta', async () => {
        consultas.createConsultation.mockReturnValueOnce(falha(404, 'Agendamento não encontrado'));
        const fixture = await gravarEFinalizar();

        botao(fixture, 'Descartar e voltar à agenda').click();

        expect(consultas.createConsultation).toHaveBeenCalledTimes(1);
        expect(router.navigate).toHaveBeenCalledWith(['/agenda']);
      });

      it.each([404, 409])('%i no upload, com a consulta já criada, é erro genérico com reenvio', async status => {
        consultas.uploadConsultationAudio.mockReturnValueOnce(falha(status, 'Recusado'));

        const fixture = await gravarEFinalizar();

        expect(recusa(fixture)).toBeNull();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('Enviar novamente');
      });

      it.each([0, 500])('%i no POST é transitório: erro genérico, e o reenvio repete o mesmo vínculo', async status => {
        consultas.createConsultation.mockReturnValueOnce(falha(status));
        consultas.uploadConsultationAudio.mockReturnValue(of(CONSULTA));
        const fixture = await gravarEFinalizar();

        expect(recusa(fixture)).toBeNull();
        botao(fixture, 'Enviar novamente').click();

        expect(consultas.createConsultation).toHaveBeenNthCalledWith(2, { paciente_id: 3, appointment_id: 12 });
      });

      it('401 no POST segue na sessão expirada, não na recusa', async () => {
        consultas.createConsultation.mockReturnValueOnce(falha(401));

        const fixture = await gravarEFinalizar();

        expect(fixture.componentInstance.state()).toBe('SESSION_EXPIRED');
        expect(recusa(fixture)).toBeNull();
      });
    });
  });

  describe('fora da agenda', () => {
    it.each([404, 409])('POST com %i segue no erro genérico, sem a tela de recusa', async status => {
      consultas.createConsultation.mockReturnValueOnce(falha(status, 'Recusado'));

      const fixture = await gravarEFinalizar();
      const tela = fixture.nativeElement as HTMLElement;

      expect(tela.querySelector('.recusa-do-agendamento')).toBeNull();
      expect(tela.textContent).toContain('Erro no upload do áudio ou criação da consulta.');
      expect(tela.textContent).toContain('Enviar novamente');
    });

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
