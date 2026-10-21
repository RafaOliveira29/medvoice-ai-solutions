import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AccessLinkModalComponent } from './access-link-modal.component';
import { LinkDeAcesso } from '../../models/access-link.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const URL_DO_PEDIDO = `${API}/patients/5/access-link`;

describe('AccessLinkModalComponent', () => {
  let fixture: ComponentFixture<AccessLinkModalComponent>;
  let controle: HttpTestingController;
  let link: string;

  beforeEach(() => {
    link = `http://localhost:4200/acesso/${crypto.randomUUID()}`;
    TestBed.configureTestingModule({
      imports: [AccessLinkModalComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AccessLinkModalComponent);
    fixture.componentRef.setInput('pacienteId', 5);
    fixture.componentRef.setInput('nomeDoPaciente', 'Maria Conceição');
    fixture.detectChanges();
  });

  afterEach(() => {
    controle.verify();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  function responder(acesso: Partial<LinkDeAcesso>): void {
    const pedido = controle.expectOne(URL_DO_PEDIDO);
    expect(pedido.request.method).toBe('POST');
    pedido.flush({ email_mascarado: 'm***@exemplo.test', expira_em: '2026-10-18T12:00:00Z', link, envio: 'enviado', ...acesso }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
  }

  function falhar(status: number, detail: string): void {
    controle.expectOne(URL_DO_PEDIDO).flush({ detail }, { status, statusText: 'erro' });
    fixture.detectChanges();
  }

  function tela(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function elemento<T extends HTMLElement>(seletor: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(seletor);
  }

  function usarClipboard(writeText: (texto: string) => Promise<void>): void {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  }

  it('gera ao abrir e mostra o link, a validade e o envio confirmado', () => {
    expect(tela()).toContain('Gerando o link de acesso');

    responder({});

    expect(tela()).toContain('Acesso de Maria Conceição');
    expect(tela()).toContain('Enviado por e-mail para m***@exemplo.test');
    expect(tela()).toContain('só pode ser usado uma vez');
    expect(elemento<HTMLInputElement>('#acesso-link')?.value).toBe(link);
    expect(elemento<HTMLInputElement>('#acesso-link')?.readOnly).toBe(true);
  });

  it('Copiar põe o link na área de transferência', async () => {
    const writeText = vi.fn((_texto: string) => Promise.resolve());
    usarClipboard(writeText);
    responder({});

    expect(elemento('.modal-actions .btn-primary')?.textContent).toContain('Copiar link');
    await fixture.componentInstance.copiar();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledExactlyOnceWith(link);
    expect(tela()).toContain('Link copiado');
  });

  it('sem a área de transferência, seleciona o link e pede o Ctrl+C', async () => {
    usarClipboard(() => Promise.reject(new Error('NotAllowedError')));
    responder({});

    await fixture.componentInstance.copiar();
    fixture.detectChanges();

    const campo = elemento<HTMLInputElement>('#acesso-link');
    expect(campo?.selectionStart).toBe(0);
    expect(campo?.selectionEnd).toBe(link.length);
    expect(tela()).toContain('pressione Ctrl+C');
  });

  it('e-mail que não saiu mostra o aviso de falha e mantém o link utilizável', () => {
    responder({ envio: 'falhou' });

    expect(tela()).toContain('Não foi possível enviar o e-mail para m***@exemplo.test — use o link abaixo');
    expect(elemento<HTMLInputElement>('#acesso-link')?.value).toBe(link);
    expect(elemento('.modal-actions .btn-primary')?.textContent).toContain('Copiar link');
  });

  it('sem o link na resposta, mostra só o envio e a validade, sem Copiar', () => {
    responder({ link: null });

    expect(tela()).toContain('Enviado por e-mail para m***@exemplo.test');
    expect(tela()).toContain('O link vale até');
    expect(elemento('#acesso-link')).toBeNull();
    expect(elemento('.modal-actions .btn-primary')).toBeNull();
  });

  it('sem o link e com o e-mail que não saiu, orienta gerar de novo mais tarde', () => {
    responder({ link: null, envio: 'falhou' });

    expect(tela()).toContain('Gere o acesso de novo em alguns minutos');
    expect(elemento('#acesso-link')).toBeNull();
  });

  it('no modo de demonstração (console) com o link, avisa que o e-mail não saiu e mantém o link para copiar', () => {
    responder({ envio: 'console' });

    expect(tela()).toContain('Modo de demonstração: o e-mail não saiu desta máquina. Use o link abaixo.');
    expect(tela()).not.toContain('Enviado por e-mail');
    expect(tela()).not.toContain('Não foi possível enviar');
    expect(elemento<HTMLInputElement>('#acesso-link')?.value).toBe(link);
    expect(elemento('.modal-actions .btn-primary')?.textContent).toContain('Copiar link');
  });

  it('no modo de demonstração (console) sem o link, aponta o terminal do servidor', () => {
    responder({ envio: 'console', link: null });

    expect(tela()).toContain('O link está no terminal do servidor.');
    expect(tela()).not.toContain('Enviado por e-mail');
    expect(elemento('#acesso-link')).toBeNull();
    expect(elemento('.modal-actions .btn-primary')).toBeNull();
  });

  it.each([
    [400, 'O paciente precisa de e-mail cadastrado para receber o link'],
    [409, 'Este paciente já criou a senha e entra pela tela de login com o e-mail e a senha dele.']
  ])('erro %i mostra a explicação do servidor no modal', (status, detail) => {
    falhar(status, detail);

    expect(tela()).toContain(detail);
    expect(elemento('#acesso-link')).toBeNull();
    expect(elemento('.modal-actions .btn-primary')).toBeNull();
  });

  it('Fechar avisa a tela que abriu o modal', () => {
    const fechou = vi.fn();
    fixture.componentInstance.fechar.subscribe(fechou);
    responder({});

    elemento<HTMLButtonElement>('.modal-actions .btn-secondary')?.click();

    expect(fechou).toHaveBeenCalledTimes(1);
  });
});
