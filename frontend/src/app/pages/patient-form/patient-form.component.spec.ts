import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideEnvironmentNgxMask } from 'ngx-mask';
import { PatientFormComponent } from './patient-form.component';
import { Patient } from '../../models/patient.model';
import { Papel } from '../../models/enums';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const MARIA: Patient = { id: 42, name: 'Maria Conceição', email: 'maria@exemplo.test', phone: '19988887777' };

describe('PatientFormComponent', () => {
  let fixture: ComponentFixture<PatientFormComponent>;
  let controle: HttpTestingController;
  let router: Router;

  function abrir(id: string | null): void {
    TestBed.configureTestingModule({
      imports: [PatientFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideEnvironmentNgxMask(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(id === null ? {} : { id }) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PatientFormComponent);
    fixture.detectChanges();
  }

  function carregar(paciente: Patient): void {
    controle.expectOne(`${API}/patients/${paciente.id}`).flush(paciente);
    fixture.detectChanges();
  }

  function elemento<T extends HTMLElement>(seletor: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(seletor);
  }

  function tela(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  afterEach(() => {
    controle.verify();
    vi.useRealTimers();
  });

  it('cadastrar com nome, e-mail e telefone leva à edição do paciente novo', () => {
    vi.useFakeTimers();
    abrir(null);
    fixture.componentInstance.patientForm.patchValue({ name: MARIA.name, email: MARIA.email, phone: MARIA.phone });
    fixture.detectChanges();

    elemento<HTMLButtonElement>('button[type=submit]')?.click();
    const pedido = controle.expectOne(`${API}/patients`);
    expect(pedido.request.method).toBe('POST');
    expect(pedido.request.body).toEqual(expect.objectContaining({ name: MARIA.name, email: MARIA.email, phone: MARIA.phone }));
    pedido.flush(MARIA);
    vi.advanceTimersByTime(1500);

    expect(router.navigate).toHaveBeenCalledWith(['/patients/edit', 42]);
  });

  it('salvar uma edição continua voltando para a lista', () => {
    vi.useFakeTimers();
    abrir('42');
    carregar(MARIA);

    elemento<HTMLButtonElement>('button[type=submit]')?.click();
    controle.expectOne(`${API}/patients/42`).flush(MARIA);
    vi.advanceTimersByTime(1500);

    expect(router.navigate).toHaveBeenCalledWith(['/patients']);
  });

  it('sem ser administrador, a edição não mostra o Excluir ficha', () => {
    abrir('42');
    carregar(MARIA);

    expect(elemento('.excluir-ficha')).toBeNull();
    expect(elemento('.gerar-acesso')).toBeTruthy();
  });

  it('o cadastro novo não mostra o Gerar acesso', () => {
    abrir(null);

    expect(elemento('.gerar-acesso')).toBeNull();
  });

  it('paciente sem e-mail salvo: Gerar acesso desabilitado com a dica', () => {
    abrir('42');
    carregar({ ...MARIA, email: undefined });

    expect(elemento<HTMLButtonElement>('.gerar-acesso')?.disabled).toBe(true);
    expect(tela()).toContain('Cadastre e salve o e-mail para gerar o acesso');
  });

  it('paciente que já criou a senha: Acesso ativo com ícone e texto, sem o Gerar acesso', () => {
    abrir('42');
    carregar({ ...MARIA, acesso_ativo: true });

    const selo = elemento('.selo-acesso-ativo');
    expect(selo?.textContent?.trim()).toBe('Acesso ativo');
    expect(selo?.querySelector('svg')).not.toBeNull();
    expect(tela()).toContain('O paciente já criou a senha e entra pelo login.');
    expect(elemento('.gerar-acesso')).toBeNull();
    expect(tela()).not.toContain('Gerar acesso');
  });

  it('paciente com link pendente ou sem conta: Gerar acesso segue valendo, sem o selo', () => {
    abrir('42');
    carregar({ ...MARIA, acesso_ativo: false });

    expect(elemento<HTMLButtonElement>('.gerar-acesso')?.disabled).toBe(false);
    expect(elemento('.selo-acesso-ativo')).toBeNull();
    expect(tela()).not.toContain('Acesso ativo');
  });

  it('Gerar acesso abre o modal, que gera o link do paciente; Fechar o tira da tela', () => {
    abrir('42');
    carregar(MARIA);

    elemento<HTMLButtonElement>('.gerar-acesso')?.click();
    fixture.detectChanges();

    expect(elemento('app-access-link-modal')).not.toBeNull();
    expect(tela()).toContain('Acesso de Maria Conceição');
    controle.expectOne(`${API}/patients/42/access-link`).flush(
      { email_mascarado: 'm***@exemplo.test', expira_em: '2026-10-18T12:00:00Z', link: null, envio: 'enviado' },
      { status: 201, statusText: 'Created' }
    );

    elemento<HTMLButtonElement>('app-access-link-modal .btn-secondary')?.click();
    fixture.detectChanges();

    expect(elemento('app-access-link-modal')).toBeNull();
  });
});

describe('PatientFormComponent como administrador', () => {
  let fixture: ComponentFixture<PatientFormComponent>;
  let controle: HttpTestingController;
  let router: Router;

  async function abrir(id: string | null, paciente: Patient = MARIA): Promise<void> {
    const usuario = { id: 9, name: 'Ana Gestora', email: 'gestora@medvoice.local', role: 'administrador', specialty: null, patient_id: null };
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario }));
    TestBed.configureTestingModule({
      imports: [PatientFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideEnvironmentNgxMask(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(id === null ? {} : { id }) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PatientFormComponent);
    await fixture.whenStable();
    if (id !== null) {
      controle.expectOne(`${API}/patients/${id}`).flush(paciente);
      await fixture.whenStable();
    }
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function elemento<T extends HTMLElement>(seletor: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(seletor);
  }

  function botaoDoModal(texto: string): HTMLButtonElement | undefined {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.modal-actions button')).find(b => b.textContent?.trim() === texto);
  }

  async function confirmarExclusao(): Promise<void> {
    elemento<HTMLButtonElement>('.excluir-ficha')!.click();
    await fixture.whenStable();
    botaoDoModal('Excluir ficha')!.click();
    await fixture.whenStable();
  }

  it('sem acesso ao portal: mostra a situação em texto e nunca o Gerar acesso', async () => {
    await abrir('42', { ...MARIA, acesso_ativo: false });

    expect(elemento('.gerar-acesso')).toBeNull();
    expect(elemento('.selo-sem-acesso')?.textContent?.trim()).toBe('Sem acesso ao portal');
  });

  it('com acesso ativo: mostra o selo, sem o Gerar acesso', async () => {
    await abrir('42', { ...MARIA, acesso_ativo: true });

    expect(elemento('.gerar-acesso')).toBeNull();
    expect(elemento('.selo-acesso-ativo')?.textContent?.trim()).toBe('Acesso ativo');
  });

  it('o cadastro novo não tem Excluir ficha', async () => {
    await abrir(null);

    expect(elemento('.excluir-ficha')).toBeNull();
  });

  it('Excluir ficha pede confirmação e só exclui no segundo clique; 204 volta para a lista', async () => {
    await abrir('42');
    elemento<HTMLButtonElement>('.excluir-ficha')!.click();
    await fixture.whenStable();

    expect(elemento('#excluir-ficha-titulo')?.textContent).toBe('Excluir a ficha de Maria Conceição?');
    controle.expectNone(req => req.method === 'DELETE');
    botaoDoModal('Excluir ficha')!.click();
    const pedido = controle.expectOne(req => req.method === 'DELETE' && req.url === `${API}/patients/42`);
    pedido.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(router.navigate).toHaveBeenCalledWith(['/patients']);
  });

  it('Cancelar fecha a confirmação sem pedido', async () => {
    await abrir('42');
    elemento<HTMLButtonElement>('.excluir-ficha')!.click();
    await fixture.whenStable();
    botaoDoModal('Cancelar')!.click();
    await fixture.whenStable();

    expect(elemento('.modal-overlay')).toBeNull();
    controle.expectNone(req => req.method === 'DELETE');
  });

  it('409 (ficha com histórico) mostra o motivo no modal, tira o Excluir e não sai da tela', async () => {
    await abrir('42');
    await confirmarExclusao();
    controle.expectOne(req => req.method === 'DELETE').flush({ detail: 'Paciente com histórico clínico não pode ser excluído.' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(elemento('#excluir-ficha-titulo')?.textContent).toBe('Não é possível excluir');
    expect(elemento('.modal-aviso[role="alert"]')?.textContent).toBe('Paciente com histórico clínico não pode ser excluído.');
    expect(botaoDoModal('Excluir ficha')).toBeUndefined();
    expect(botaoDoModal('Entendi')).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('sem conexão mostra a mensagem de rede e deixa tentar de novo', async () => {
    await abrir('42');
    await confirmarExclusao();
    controle.expectOne(req => req.method === 'DELETE').error(new ProgressEvent('error'), { status: 0 });
    await fixture.whenStable();

    expect(elemento('.modal-aviso')?.textContent).toContain('Não foi possível conectar ao servidor');
    expect(botaoDoModal('Excluir ficha')?.disabled).toBe(false);
  });
});

describe('PatientFormComponent — contadores da agenda por papel', () => {
  let fixture: ComponentFixture<PatientFormComponent>;
  let controle: HttpTestingController;
  const URL_DO_RESUMO = `${API}/appointments/resumo`;
  const RESUMO = { agendado: 2, confirmado: 1, realizado: 6, faltou: 3, cancelado: 4 };

  async function abrir(papel: Papel, id: string | null): Promise<void> {
    const usuario = { id: 3, name: 'Conta de teste', email: `${papel}@medvoice.local`, role: papel, specialty: null, patient_id: null };
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario }));
    TestBed.configureTestingModule({
      imports: [PatientFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideEnvironmentNgxMask(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(id === null ? {} : { id }) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PatientFormComponent);
    await fixture.whenStable();
  }

  function resumoNaTela(): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('app-resumo-da-agenda');
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  it('a recepção, na edição, vê os contadores do paciente depois que a ficha chega, com os links para a agenda filtrada', async () => {
    await abrir('recepcionista', '42');
    controle.expectNone(req => req.url === URL_DO_RESUMO);

    controle.expectOne(`${API}/patients/42`).flush(MARIA);
    await fixture.whenStable();
    const pedido = controle.expectOne(req => req.url === URL_DO_RESUMO);
    expect(pedido.request.params.get('paciente_id')).toBe('42');
    pedido.flush(RESUMO);
    await fixture.whenStable();

    const links = Array.from(resumoNaTela()?.querySelectorAll<HTMLAnchorElement>('a.resumo__contador') ?? []);
    expect(resumoNaTela()?.querySelector('h2')?.textContent?.trim()).toBe('Consultas na agenda');
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/agenda?paciente=42&status=realizado',
      '/agenda?paciente=42&status=faltou',
      '/agenda?paciente=42&status=agendado',
      '/agenda?paciente=42&status=confirmado',
      '/agenda?paciente=42&status=cancelado'
    ]);
  });

  it('a recepção não pede o resumo de uma ficha que não existe', async () => {
    await abrir('recepcionista', '99');
    controle.expectOne(`${API}/patients/99`).flush({ detail: 'Paciente não encontrado' }, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    controle.expectNone(req => req.url === URL_DO_RESUMO);
    expect(resumoNaTela()).toBeNull();
  });

  it('a recepção, no cadastro novo, não tem contadores', async () => {
    await abrir('recepcionista', null);

    controle.expectNone(req => req.url === URL_DO_RESUMO);
    expect(resumoNaTela()).toBeNull();
  });

  it.each(['administrador', 'medico'] as const)('%s, na edição, não vê os contadores e não faz nenhum GET do resumo', async papel => {
    await abrir(papel, '42');
    controle.expectOne(`${API}/patients/42`).flush(MARIA);
    await fixture.whenStable();

    controle.expectNone(req => req.url === URL_DO_RESUMO);
    expect(resumoNaTela()).toBeNull();
  });
});
