import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ResumoDaAgendaComponent } from './resumo-da-agenda.component';
import { ResumoDaAgenda } from '../../models/appointment.model';
import { environment } from '../../../environments/environment';

const URL_DO_RESUMO = `${environment.apiUrl}/appointments/resumo`;
const RESUMO: ResumoDaAgenda = { agendado: 2, confirmado: 4, realizado: 7, faltou: 3, cancelado: 5 };

describe('ResumoDaAgendaComponent', () => {
  let fixture: ComponentFixture<ResumoDaAgendaComponent>;
  let controle: HttpTestingController;

  function montar(pacienteId = 5): void {
    TestBed.configureTestingModule({
      imports: [ResumoDaAgendaComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ResumoDaAgendaComponent);
    fixture.componentRef.setInput('pacienteId', pacienteId);
    fixture.detectChanges();
  }

  function responder(resumo: ResumoDaAgenda = RESUMO): void {
    controle.expectOne(req => req.url === URL_DO_RESUMO).flush(resumo);
    fixture.detectChanges();
  }

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function contadores(): HTMLAnchorElement[] {
    return Array.from(tela().querySelectorAll<HTMLAnchorElement>('a.resumo__contador'));
  }

  function destino(link: HTMLAnchorElement): { caminho: string; parametros: Record<string, string> } {
    const url = new URL(link.getAttribute('href') ?? '', 'http://x');
    return { caminho: url.pathname, parametros: Object.fromEntries(url.searchParams.entries()) };
  }

  afterEach(() => controle.verify());

  it('pede o resumo do paciente da tela, com o título e o carregando enquanto espera', () => {
    montar(42);

    const pedido = controle.expectOne(req => req.url === URL_DO_RESUMO);
    expect(pedido.request.params.get('paciente_id')).toBe('42');
    expect(tela().querySelector('h2')?.textContent?.trim()).toBe('Consultas na agenda');
    expect(tela().querySelector('[role="status"]')?.textContent?.trim()).toBe('Carregando os números...');
    expect(contadores()).toHaveLength(0);
    pedido.flush(RESUMO);
  });

  it('mostra os cinco contadores na ordem Realizadas, Faltantes, Agendadas, Confirmadas e Canceladas, com o número de cada', () => {
    montar();
    responder();

    const lidos = contadores().map(link => [
      link.querySelector('.resumo__rotulo')?.textContent?.trim(),
      link.querySelector('.resumo__numero')?.textContent?.trim()
    ]);
    expect(lidos).toEqual([
      ['Realizadas', '7'],
      ['Faltantes', '3'],
      ['Agendadas', '2'],
      ['Confirmadas', '4'],
      ['Canceladas', '5']
    ]);
  });

  it('cada contador abre a agenda com o paciente e a própria situação, e nada mais', () => {
    montar(5);
    responder();

    expect(contadores().map(destino)).toEqual([
      { caminho: '/agenda', parametros: { paciente: '5', status: 'realizado' } },
      { caminho: '/agenda', parametros: { paciente: '5', status: 'faltou' } },
      { caminho: '/agenda', parametros: { paciente: '5', status: 'agendado' } },
      { caminho: '/agenda', parametros: { paciente: '5', status: 'confirmado' } },
      { caminho: '/agenda', parametros: { paciente: '5', status: 'cancelado' } }
    ]);
  });

  it('o nome acessível diz o número, a situação e para onde leva, no singular e no plural', () => {
    montar();
    responder({ agendado: 1, confirmado: 0, realizado: 12, faltou: 1, cancelado: 2 });

    expect(contadores().map(link => link.getAttribute('aria-label'))).toEqual([
      '12 consultas realizadas: abrir na agenda',
      '1 falta: abrir na agenda',
      '1 consulta agendada: abrir na agenda',
      '0 consultas confirmadas: abrir na agenda',
      '2 consultas canceladas: abrir na agenda'
    ]);
  });

  it('o zero continua sendo link para a agenda filtrada', () => {
    montar(8);
    responder({ agendado: 0, confirmado: 0, realizado: 0, faltou: 0, cancelado: 0 });

    expect(contadores()).toHaveLength(5);
    expect(contadores().every(link => link.querySelector('.resumo__numero')?.textContent?.trim() === '0')).toBe(true);
    expect(destino(contadores()[4])).toEqual({ caminho: '/agenda', parametros: { paciente: '8', status: 'cancelado' } });
  });

  it('a cor do ícone segue a situação de cada contador', () => {
    montar();
    responder();

    expect(contadores().map(link => link.classList.contains(`is-${destino(link).parametros['status']}`))).toEqual([true, true, true, true, true]);
  });

  it('na falha, avisa e o Tentar novamente pede de novo e mostra os números', () => {
    montar();
    controle.expectOne(req => req.url === URL_DO_RESUMO).flush({ detail: 'erro' }, { status: 500, statusText: 'Erro' });
    fixture.detectChanges();

    expect(tela().querySelector('[role="alert"] p')?.textContent?.trim()).toBe('Não foi possível carregar os números.');
    expect(contadores()).toHaveLength(0);

    tela().querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    fixture.detectChanges();
    expect(tela().querySelector('[role="status"]')).not.toBeNull();
    responder();

    expect(tela().querySelector('[role="alert"]')).toBeNull();
    expect(contadores()).toHaveLength(5);
  });
});
