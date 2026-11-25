import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LinkDeSenhaModalComponent } from './link-de-senha-modal.component';
import { LinkDeSenha } from '../../models/admin.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const URL_DO_PEDIDO = `${API}/admin/users/6/link-de-senha`;

describe('LinkDeSenhaModalComponent', () => {
  let fixture: ComponentFixture<LinkDeSenhaModalComponent>;
  let controle: HttpTestingController;
  let link: string;

  beforeEach(async () => {
    link = `http://localhost:4200/redefinir-senha/${crypto.randomUUID()}`;
    TestBed.configureTestingModule({
      imports: [LinkDeSenhaModalComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LinkDeSenhaModalComponent);
    fixture.componentRef.setInput('contaId', 6);
    fixture.componentRef.setInput('nome', 'Dra. Fernanda Castro');
    await fixture.whenStable();
  });

  afterEach(() => {
    controle.verify();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  async function responder(envio: Partial<LinkDeSenha>): Promise<void> {
    const pedido = controle.expectOne(URL_DO_PEDIDO);
    expect(pedido.request.method).toBe('POST');
    pedido.flush({ email_mascarado: 'fe***@exemplo.test', expira_em: '2026-11-12T15:30:00Z', link, envio: 'enviado', ...envio }, { status: 201, statusText: 'Created' });
    await fixture.whenStable();
  }

  async function falhar(status: number, detail: string): Promise<void> {
    controle.expectOne(URL_DO_PEDIDO).flush({ detail }, { status, statusText: 'erro' });
    await fixture.whenStable();
  }

  function tela(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function elemento<T extends HTMLElement>(seletor: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(seletor);
  }

  function botoes(): string[] {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.modal-actions button')).map(b => b.textContent?.trim() ?? '');
  }

  it('gera ao abrir, com o nome da conta no título', async () => {
    expect(elemento('h3')?.textContent).toBe('Link de senha de Dra. Fernanda Castro');
    expect(tela()).toContain('Gerando o link de senha');
    await responder({});
  });

  it('enviado por e-mail: mostra o e-mail mascarado e a validade, sem link nem Copiar', async () => {
    await responder({ link: null });

    expect(tela()).toContain('Enviado por e-mail para fe***@exemplo.test');
    expect(elemento('.link-senha__validade')?.textContent).toContain('O link vale até 12/11/2026');
    expect(elemento('#link-senha-campo')).toBeNull();
    expect(botoes()).toEqual(['Fechar']);
  });

  it('modo de demonstração com link: mostra o link e o Copiar', async () => {
    await responder({ envio: 'console' });

    expect(tela()).toContain('Modo de demonstração');
    expect(elemento<HTMLInputElement>('#link-senha-campo')?.value).toBe(link);
    expect(botoes()).toEqual(['Fechar', 'Copiar link']);
  });

  it('modo de demonstração sem link: aponta para o terminal do servidor', async () => {
    await responder({ envio: 'console', link: null });

    expect(tela()).toContain('O link está no terminal do servidor');
    expect(botoes()).toEqual(['Fechar']);
  });

  it('falha no envio sem link: pede para gerar de novo mais tarde', async () => {
    await responder({ envio: 'falhou', link: null });

    expect(elemento('[role="alert"]')?.textContent).toContain('Gere o link de novo em alguns minutos');
  });

  it('Copiar link usa a área de transferência', async () => {
    const copiados: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (texto: string) => { copiados.push(texto); } }, configurable: true });
    await responder({ envio: 'console' });

    await fixture.componentInstance.copiar();
    await fixture.whenStable();

    expect(copiados).toEqual([link]);
    expect(tela()).toContain('Link copiado');
  });

  it('sem área de transferência, deixa o link selecionado para o Ctrl+C', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('negado')) }, configurable: true });
    await responder({ envio: 'console' });

    await fixture.componentInstance.copiar();
    await fixture.whenStable();

    expect(tela()).toContain('pressione Ctrl+C');
  });

  it.each([
    [409, 'Esta conta já criou a senha. Se ela foi esquecida, use o "Esqueci a senha" no login.'],
    [409, 'A conta está inativa. Ative a conta antes de enviar o link.'],
    [409, 'Muitos links enviados para esta conta na última hora. Tente mais tarde.'],
    [400, 'Contas de paciente só são ativadas ou inativadas por aqui.']
  ])('%i mostra o motivo do back no modal', async (status, detail) => {
    await falhar(status, detail);

    expect(elemento('[role="alert"]')?.textContent).toBe(detail);
    expect(botoes()).toEqual(['Fechar']);
  });

  it('erro sem detalhe mostra a mensagem genérica', async () => {
    await falhar(500, 'erro');

    expect(elemento('[role="alert"]')?.textContent).toBe('Não foi possível gerar o link agora. Tente novamente.');
  });
});
