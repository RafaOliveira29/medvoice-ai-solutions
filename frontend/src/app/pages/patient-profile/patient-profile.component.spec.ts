import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, UrlTree, convertToParamMap, provideRouter } from '@angular/router';
import { PatientProfileComponent } from './patient-profile.component';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

describe('PatientProfileComponent — excluir', () => {
  let fixture: ComponentFixture<PatientProfileComponent>;
  let controle: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PatientProfileComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '5' }) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PatientProfileComponent);
    fixture.detectChanges();
    controle.expectOne(`${API}/patients/5`).flush({ id: 5, name: 'Maria Conceição' });
    controle.expectOne(`${API}/patients/5/consultations`).flush([]);
    controle.expectOne(`${API}/patients/5/prescriptions`).flush([]);
    fixture.detectChanges();
  });

  afterEach(() => controle.verify());

  function elemento<T extends HTMLElement>(seletor: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(seletor);
  }

  function clicar(seletor: string): void {
    elemento<HTMLButtonElement>(seletor)?.click();
    fixture.detectChanges();
  }

  function modal(): string {
    return elemento('.modal-card')?.textContent ?? '';
  }

  function excluir(): ReturnType<HttpTestingController['expectOne']> {
    clicar('.quick-actions .icon-btn.danger');
    clicar('.modal-actions .btn-primary.danger');
    const pedido = controle.expectOne(`${API}/patients/5`);
    expect(pedido.request.method).toBe('DELETE');
    return pedido;
  }

  it('o card Histórico Clínico tem a entrada da importação de laudo', () => {
    const navegar = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const botao = elemento<HTMLButtonElement>('.history-card:not(.rx-card) .card-header .btn-importar-laudo');
    expect(botao?.textContent).toContain('Importar Laudo');
    botao?.click();

    expect(router.serializeUrl(navegar.mock.calls[0][0] as UrlTree)).toBe('/patients/5/consultations/import');
  });

  it('sem histórico (204), exclui e volta para a lista', () => {
    excluir().flush(null, { status: 204, statusText: 'No Content' });

    expect(router.navigate).toHaveBeenCalledWith(['/patients']);
  });

  it('com histórico (409), o modal fica aberto com a explicação do servidor e sem o botão de excluir', () => {
    const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);

    excluir().flush({ detail: 'Paciente com histórico clínico não pode ser excluído' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(modal()).toContain('Não é possível excluir');
    expect(elemento('.modal-aviso')?.textContent).toContain('Paciente com histórico clínico não pode ser excluído');
    expect(modal()).toContain('continua guardado no prontuário');
    expect(elemento('.modal-actions .btn-primary.danger')).toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(alerta).not.toHaveBeenCalled();

    clicar('.modal-actions .btn-secondary');
    expect(elemento('.modal-card')).toBeNull();
  });

  it('sem conexão, avisa no modal e deixa tentar de novo', () => {
    excluir().error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(elemento('.modal-aviso')?.textContent).toContain('Não foi possível conectar ao servidor');
    expect(elemento('.modal-actions .btn-primary.danger')).not.toBeNull();
    expect(router.navigate).not.toHaveBeenCalled();

    clicar('.modal-actions .btn-primary.danger');
    controle.expectOne(`${API}/patients/5`).flush(null, { status: 204, statusText: 'No Content' });
    expect(router.navigate).toHaveBeenCalledWith(['/patients']);
  });

  it('abrir o modal de novo começa limpo, sem o aviso anterior', () => {
    excluir().flush({ detail: 'Paciente com histórico clínico não pode ser excluído' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    clicar('.modal-actions .btn-secondary');

    clicar('.quick-actions .icon-btn.danger');

    expect(elemento('.modal-aviso')).toBeNull();
    expect(elemento('.modal-actions .btn-primary.danger')).not.toBeNull();
  });
});
