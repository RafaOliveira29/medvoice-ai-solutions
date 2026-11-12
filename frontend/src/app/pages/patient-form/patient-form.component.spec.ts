import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideEnvironmentNgxMask } from 'ngx-mask';
import { PatientFormComponent } from './patient-form.component';
import { Patient } from '../../models/patient.model';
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
