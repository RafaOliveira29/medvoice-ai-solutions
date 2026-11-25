import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { PrescriptionFormComponent } from './prescription-form.component';
import { LoginFormComponent } from '../../components/login-form/login-form.component';
import { ConsultationService } from '../../services/consultation.service';
import { PatientService } from '../../services/patient.service';
import { PrescriptionService } from '../../services/prescription.service';
import { AuthService } from '../../services/auth.service';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { Consultation, ROTULO_STATUS_CONSULTA } from '../../models/consultation.model';
import { Prescription } from '../../models/prescription.model';
import { ExamRequest } from '../../models/exam.model';
import { UsuarioSessao } from '../../models/auth.model';
import { STATUS_CONSULTA } from '../../models/enums';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;

const CONSULTAS: Consultation[] = STATUS_CONSULTA.map((status, i) => ({
  id: i + 1,
  paciente_id: 3,
  medico_id: 7,
  data: '2026-10-15T10:00:00Z',
  status,
  origem: 'ia_local'
}));

const MEDICA: UsuarioSessao = { id: 7, name: 'Dra. Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null };
const OUTRO_MEDICO: UsuarioSessao = { ...MEDICA, id: 8, name: 'Dr. Paulo Lima', email: 'paulo@medvoice.local' };

function receita(campos: Partial<Prescription> = {}): Prescription {
  return {
    id: 5, paciente_id: 3, medico_id: 7, medico_nome: 'Dra. Helena Martins', medico_crm: '123456-SP',
    data: '2026-11-03T13:00:00Z', titulo: 'Dipirona', conteudo: null, itens: [], consultas: [], ...campos
  };
}

function pedido(campos: Partial<ExamRequest> = {}): ExamRequest {
  return {
    id: 20, paciente_id: 3, medico_id: 7, medico_nome: 'Dra. Helena Martins', medico_crm: '123456-SP', consultation_id: null,
    data: '2026-11-03T13:00:00Z', indicacao_clinica: 'Anemia', exames: [{ id: 201, descricao: 'Hemograma' }, { id: 202, descricao: 'Ferritina' }], ...campos
  };
}

describe('PrescriptionFormComponent — laudos vinculados', () => {
  async function renderizar(consultas: Consultation[] = CONSULTAS): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [PrescriptionFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '3' }) } } },
        { provide: ConsultationService, useValue: { getPatientConsultations: () => of(consultas) } },
        { provide: PatientService, useValue: { getPatient: () => of({ id: 3, name: 'Maria Conceição' }) } },
        { provide: PrescriptionService, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(PrescriptionFormComponent);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('lista os laudos vinculáveis com o rótulo do status, sem a consulta que falhou', async () => {
    const badges = Array.from((await renderizar()).querySelectorAll('.link-status'));

    expect(badges.map(b => b.textContent?.trim())).toEqual([
      ROTULO_STATUS_CONSULTA.pendente,
      ROTULO_STATUS_CONSULTA.processando,
      ROTULO_STATUS_CONSULTA.finalizada
    ]);
    expect(badges.map(b => b.textContent).join(' ')).not.toContain('_');
  });

  // As cores agora são tokens (var(--mv-*)), que o jsdom não resolve: a prova é a classe do status em cada selo.
  it('cada status listado leva a classe da própria cor', async () => {
    const classes = Array.from((await renderizar()).querySelectorAll('.link-status')).map(b => b.className.replace('link-status', '').trim());

    expect(classes).toEqual(['pendente', 'processando', 'finalizada']);
  });

  it('o laudo importado aparece com o título, a clínica e a data do documento, sem a hora que o sistema preencheu', async () => {
    const tela = await renderizar([{
      id: 11, paciente_id: 3, medico_id: 7, data: '2019-05-20T15:00:00Z', status: 'finalizada', origem: 'importado',
      titulo: 'Avaliação cardiológica', clinica_origem: 'Clínica São Lucas', data_documento: '2019-05-20',
      laudo: 'Paciente com dor torácica atípica. Queixa de cansaço.'
    }]);

    expect(tela.querySelector('.link-title')?.textContent?.trim()).toBe('Avaliação cardiológica');
    expect(tela.querySelector('.link-date')?.textContent?.trim()).toBe('Importado de Clínica São Lucas · 20/05/2019');
  });

  it('o laudo de IA segue com a queixa, o número da consulta, a data e a hora', async () => {
    const tela = await renderizar([{
      id: 12, paciente_id: 3, medico_id: 7, data: '2026-10-15T13:30:00Z', status: 'finalizada', origem: 'ia_local',
      laudo: '### Queixa principal\nDor de cabeça forte há dias\n'
    }]);

    expect(tela.querySelector('.link-title')?.textContent?.trim()).toBe('Dor de cabeça…');
    expect(tela.querySelector('.link-date')?.textContent?.trim()).toMatch(/^Consulta #12 · 15\/10\/2026 \d{2}:\d{2}$/);
  });
});

describe('PrescriptionFormComponent — receituário', () => {
  let fixture: ComponentFixture<PrescriptionFormComponent>;
  let controle: HttpTestingController;
  let router: Router;

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  interface Abertura {
    usuario?: UsuarioSessao;
    consultas?: Consultation[];
    receita?: Prescription;
    pedido?: ExamRequest;
  }

  async function abrir(parametros: Record<string, string>, abertura: Abertura = {}): Promise<void> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: abertura.usuario ?? MEDICA }));
    TestBed.configureTestingModule({
      imports: [PrescriptionFormComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(parametros) } } }
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(PrescriptionFormComponent);
    await fixture.whenStable();
    controle.expectOne(`${API}/patients/3/consultations`).flush(abertura.consultas ?? []);
    controle.expectOne(`${API}/patients/3`).flush({ id: 3, name: 'Maria Conceição' });
    if (parametros['prescriptionId']) controle.expectOne(`${API}/prescriptions/${parametros['prescriptionId']}`).flush(abertura.receita ?? receita());
    if (parametros['requestId']) controle.expectOne(`${API}/exam-requests/${parametros['requestId']}`).flush(abertura.pedido ?? pedido());
    await fixture.whenStable();
  }

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function todos<T extends HTMLElement>(seletor: string): T[] {
    return Array.from(tela().querySelectorAll<T>(seletor));
  }

  function botao(texto: string): HTMLButtonElement | undefined {
    return todos<HTMLButtonElement>('button').find(b => b.textContent?.trim() === texto);
  }

  async function clicar(texto: string): Promise<void> {
    const alvo = botao(texto);
    if (!alvo) throw new Error(`botão "${texto}" não encontrado`);
    alvo.click();
    await fixture.whenStable();
  }

  function campo(rotulo: string, indice = 0): HTMLInputElement | HTMLTextAreaElement {
    const rotulos = todos<HTMLLabelElement>('label.campo').filter(l => l.querySelector('span')?.textContent?.trim() === rotulo);
    const achado = rotulos[indice]?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    if (!achado) throw new Error(`campo "${rotulo}" não encontrado`);
    return achado;
  }

  async function escrever(rotulo: string, valor: string): Promise<void> {
    const alvo = campo(rotulo);
    alvo.value = valor;
    alvo.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function marcarConsulta(indice: number): Promise<void> {
    todos<HTMLInputElement>('.link-item input')[indice].click();
    await fixture.whenStable();
  }

  function pedidoHttp(metodo: string, caminho: string): TestRequest {
    return controle.expectOne(req => req.method === metodo && req.url === `${API}${caminho}`);
  }

  function aviso(): string {
    return tela().querySelector('.receituario__aviso')?.textContent ?? '';
  }

  describe('novo', () => {
    it('medicamentos e pedido de exame lado a lado, cada um com uma linha, e sem Imprimir antes de salvar', async () => {
      await abrir({ id: '3' });

      expect(todos('.bloco h2').map(h => h.textContent)).toEqual(['Medicamentos', 'Pedido de exame']);
      expect(tela().querySelector('.receituario__colunas--duas')).not.toBeNull();
      expect(todos('.linha--medicamento')).toHaveLength(1);
      expect(todos('.linha--exame')).toHaveLength(1);
      expect(tela().querySelector('h1')?.textContent).toBe('Novo receituário');
      expect(botao('Imprimir')).toBeUndefined();
    });

    it('salva a receita e depois o pedido; título vazio vira o primeiro medicamento e o pedido leva a única consulta marcada', async () => {
      await abrir({ id: '3' }, { consultas: [CONSULTAS[2]] });
      await escrever('Medicamento 1', 'Sulfato ferroso 40 mg');
      await escrever('Posologia', '1 comprimido ao dia');
      await escrever('Observações (opcional)', 'Tomar longe das refeições');
      await escrever('Exame 1', 'Hemograma');
      await clicar('+ Adicionar exame');
      await escrever('Exame 2', 'Ferritina');
      await escrever('Indicação clínica (opcional)', 'Anemia');
      await marcarConsulta(0);

      await clicar('Salvar');

      const criarReceita = pedidoHttp('POST', '/prescriptions/');
      expect(criarReceita.request.body).toEqual({
        paciente_id: 3,
        titulo: 'Sulfato ferroso 40 mg',
        conteudo: 'Tomar longe das refeições',
        itens: [{ medicamento: 'Sulfato ferroso 40 mg', posologia: '1 comprimido ao dia' }],
        consultation_ids: [3]
      });
      controle.expectNone(req => req.url === `${API}/exam-requests`);
      criarReceita.flush(receita({ id: 11 }));
      await fixture.whenStable();

      const criarPedido = pedidoHttp('POST', '/exam-requests');
      expect(criarPedido.request.body).toEqual({
        paciente_id: 3,
        consultation_id: 3,
        indicacao_clinica: 'Anemia',
        exames: [{ descricao: 'Hemograma' }, { descricao: 'Ferritina' }]
      });
      criarPedido.flush(pedido({ id: 21 }));
      await fixture.whenStable();

      expect(tela().querySelector('.receituario__salvo')?.textContent).toContain('Receita e pedido de exame salvos.');
      expect(todos('input, textarea')).toHaveLength(0);
      expect(todos('.leitura .bloco h2').map(h => h.textContent)).toEqual(['Medicamentos', 'Pedido de exame']);
      expect(botao('Salvar')).toBeUndefined();
      expect(botao('Editar')).toBeUndefined();
      expect(botao('Cancelar')).toBeUndefined();
      expect(botao('Imprimir')).toBeDefined();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('com duas consultas marcadas, a receita leva as duas e o pedido nenhuma', async () => {
      await abrir({ id: '3' }, { consultas: [CONSULTAS[0], CONSULTAS[2]] });
      await escrever('Medicamento 1', 'Dipirona');
      await escrever('Posologia', '6/6 h');
      await escrever('Exame 1', 'TSH');
      await marcarConsulta(0);
      await marcarConsulta(1);

      await clicar('Salvar');
      const criarReceita = pedidoHttp('POST', '/prescriptions/');
      expect(criarReceita.request.body.consultation_ids).toEqual([1, 3]);
      criarReceita.flush(receita({ id: 11 }));
      await fixture.whenStable();

      const criarPedido = pedidoHttp('POST', '/exam-requests');
      expect(criarPedido.request.body.consultation_id).toBeNull();
      expect(criarPedido.request.body.indicacao_clinica).toBeNull();
      criarPedido.flush(pedido());
      await fixture.whenStable();
    });

    it('só com exame, cria só o pedido', async () => {
      await abrir({ id: '3' });
      await escrever('Exame 1', 'Glicemia de jejum');

      await clicar('Salvar');

      controle.expectNone(req => req.url === `${API}/prescriptions/`);
      pedidoHttp('POST', '/exam-requests').flush(pedido({ exames: [{ id: 1, descricao: 'Glicemia de jejum' }] }));
      await fixture.whenStable();
      expect(tela().querySelector('.receituario__salvo')?.textContent).toContain('Pedido de exame salvo.');
      expect(todos('.leitura .bloco h2').map(h => h.textContent)).toEqual(['Pedido de exame']);
      expect(todos('.leitura__lista li').map(li => li.textContent)).toEqual(['Glicemia de jejum']);
    });

    it('só com observações, a receita recebe o título "Receita" e a data', async () => {
      await abrir({ id: '3' });
      await escrever('Observações (opcional)', 'Repouso por 3 dias');

      await clicar('Salvar');

      const criarReceita = pedidoHttp('POST', '/prescriptions/');
      expect(criarReceita.request.body.titulo).toMatch(/^Receita \d{2}\/\d{2}\/\d{4}$/);
      expect(criarReceita.request.body.itens).toEqual([]);
      criarReceita.flush(receita());
      await fixture.whenStable();
      expect(tela().querySelector('.receituario__salvo')?.textContent).toContain('Receita salva.');
    });

    it('nada preenchido ou linha pela metade: avisa e não chama o servidor', async () => {
      await abrir({ id: '3' });

      await clicar('Salvar');
      expect(aviso()).toContain('Preencha ao menos um medicamento, as observações ou um exame.');

      await escrever('Medicamento 1', 'Dipirona');
      await clicar('Salvar');
      expect(aviso()).toContain('Complete o medicamento e a posologia da linha 1');
      controle.expectNone(() => true);
    });

    it('se o pedido falha depois da receita, avisa e o Tentar de novo manda só o pedido', async () => {
      await abrir({ id: '3' });
      await escrever('Medicamento 1', 'Dipirona');
      await escrever('Posologia', '6/6 h');
      await escrever('Exame 1', 'Hemograma');

      await clicar('Salvar');
      pedidoHttp('POST', '/prescriptions/').flush(receita({ id: 11 }));
      await fixture.whenStable();
      pedidoHttp('POST', '/exam-requests').flush({ detail: 'Consulta de outro paciente' }, { status: 400, statusText: 'Bad Request' });
      await fixture.whenStable();

      expect(aviso()).toContain('A receita foi salva, mas o pedido de exame não. Consulta de outro paciente');
      await clicar('Tentar de novo');

      controle.expectNone(req => req.url.includes('/prescriptions'));
      pedidoHttp('POST', '/exam-requests').flush(pedido());
      await fixture.whenStable();
      expect(tela().querySelector('.receituario__salvo')).not.toBeNull();
    });

    it('Salvar de novo depois da falha do pedido edita a receita já criada, sem criar outra', async () => {
      await abrir({ id: '3' });
      await escrever('Medicamento 1', 'Dipirona');
      await escrever('Posologia', '6/6 h');
      await escrever('Exame 1', 'Hemograma');
      await clicar('Salvar');
      pedidoHttp('POST', '/prescriptions/').flush(receita({ id: 11 }));
      await fixture.whenStable();
      pedidoHttp('POST', '/exam-requests').error(new ProgressEvent('error'));
      await fixture.whenStable();

      await clicar('Salvar');

      const edicao = pedidoHttp('PUT', '/prescriptions/11');
      expect(edicao.request.body).not.toHaveProperty('paciente_id');
      edicao.flush(receita({ id: 11 }));
      await fixture.whenStable();
      pedidoHttp('POST', '/exam-requests').flush(pedido());
      await fixture.whenStable();
    });

    it('remover a única linha deixa uma vazia; o limite de 20 exames desliga o adicionar', async () => {
      await abrir({ id: '3' });
      await escrever('Exame 1', 'Hemograma');

      todos<HTMLButtonElement>('.linha--exame .botao--remover')[0].click();
      await fixture.whenStable();
      expect(todos('.linha--exame')).toHaveLength(1);
      expect(campo('Exame 1').value).toBe('');

      for (let i = 1; i < 20; i++) await clicar('+ Adicionar exame');
      expect(todos('.linha--exame')).toHaveLength(20);
      expect(botao('+ Adicionar exame')?.disabled).toBe(true);
    });

    it('imprime a receita e o pedido em folhas separadas, com médico, CRM, paciente e data', async () => {
      const imprimir = vi.spyOn(window, 'print').mockImplementation(() => undefined);
      await abrir({ id: '3' });
      await escrever('Medicamento 1', 'Dipirona');
      await escrever('Posologia', '6/6 h');
      await escrever('Exame 1', 'Hemograma');
      await clicar('Salvar');
      pedidoHttp('POST', '/prescriptions/').flush(receita({ id: 11 }));
      await fixture.whenStable();
      pedidoHttp('POST', '/exam-requests').flush(pedido({ exames: [{ id: 1, descricao: 'Hemograma' }] }));
      await fixture.whenStable();

      await clicar('Imprimir');

      expect(imprimir).toHaveBeenCalled();
      const folhas = todos('.impressao .folha');
      expect(folhas).toHaveLength(2);
      expect(folhas[0].textContent).toContain('Dra. Helena Martins · CRM 123456-SP');
      expect(folhas[0].textContent).toContain('Paciente: Maria Conceição');
      expect(folhas[0].textContent).toContain('Data: 03/11/2026');
      expect(folhas[0].textContent).toContain('Dipirona — 6/6 h');
      expect(folhas[1].classList).toContain('folha--nova-pagina');
      expect(folhas[1].textContent).toContain('Pedido de exame');
      expect(folhas[1].textContent).toContain('Hemograma');
    });
  });

  describe('edição da receita', () => {
    it('abre em leitura: o texto no lugar dos campos, com Imprimir e Editar para o médico que fez', async () => {
      await abrir({ id: '3', prescriptionId: '5' }, {
        consultas: CONSULTAS,
        receita: receita({ titulo: 'Tratamento', conteudo: 'Beber água', itens: [{ id: 1, medicamento: 'Dipirona', posologia: '6/6 h' }], consultas: [CONSULTAS[0]] })
      });

      expect(tela().querySelector('h1')?.textContent).toBe('Receita');
      expect(todos('input, textarea')).toHaveLength(0);
      expect(tela().querySelector('.leitura__titulo')?.textContent).toBe('Tratamento');
      expect(todos('.leitura__lista li').map(li => li.textContent)).toEqual(['Dipirona — 6/6 h']);
      expect(tela().querySelector('.leitura__texto')?.textContent).toContain('Observações: Beber água');
      expect(todos('.link-item--leitura .link-title')).toHaveLength(1);
      expect(botao('Imprimir')).toBeDefined();
      expect(botao('Editar')).toBeDefined();
      expect(botao('Salvar')).toBeUndefined();
      expect(tela().querySelector('.receituario__leitura')).toBeNull();
    });

    it('receita antiga só com texto: Editar abre o texto nas observações e salvar volta à leitura com a resposta', async () => {
      await abrir({ id: '3', prescriptionId: '5' }, { receita: receita({ titulo: 'Dipirona 500mg', conteudo: '1 comprimido de 6/6h' }) });
      expect(tela().querySelector('.leitura__vazio')?.textContent).toContain('Nenhum medicamento listado.');

      await clicar('Editar');
      expect(tela().querySelector('h1')?.textContent).toBe('Editar receita');
      expect(todos('.bloco h2').map(h => h.textContent)).toEqual(['Medicamentos']);
      expect(campo('Observações (opcional)').value).toBe('1 comprimido de 6/6h');
      expect(campo('Título da receita (opcional)').value).toBe('Dipirona 500mg');
      expect(botao('Imprimir')).toBeUndefined();
      expect(botao('Editar')).toBeUndefined();

      await clicar('Salvar');
      const edicao = pedidoHttp('PUT', '/prescriptions/5');
      expect(edicao.request.body).toEqual({ titulo: 'Dipirona 500mg', conteudo: '1 comprimido de 6/6h', itens: [], consultation_ids: [] });
      edicao.flush(receita({ titulo: 'Dipirona 500mg', conteudo: 'Texto do servidor' }));
      await fixture.whenStable();

      expect(router.navigate).not.toHaveBeenCalled();
      expect(tela().querySelector('h1')?.textContent).toBe('Receita');
      expect(tela().querySelector('.receituario__salvo')?.textContent).toContain('Receita atualizada.');
      expect(tela().querySelector('.leitura__texto')?.textContent).toContain('Texto do servidor');
      expect(botao('Imprimir')).toBeDefined();

      await clicar('Editar');
      expect(tela().querySelector('.receituario__salvo')).toBeNull();
    });

    it('Cancelar descarta o que foi digitado e volta à leitura com o texto salvo, sem chamar o servidor', async () => {
      await abrir({ id: '3', prescriptionId: '5' }, { receita: receita({ conteudo: 'Obs', itens: [{ id: 1, medicamento: 'Dipirona', posologia: '6/6 h' }] }) });

      await clicar('Editar');
      await escrever('Observações (opcional)', 'Mudança que não vale');
      await escrever('Medicamento 1', 'Outro remédio');
      await clicar('Cancelar');

      expect(tela().querySelector('h1')?.textContent).toBe('Receita');
      expect(tela().querySelector('.leitura__texto')?.textContent).toContain('Observações: Obs');
      expect(todos('.leitura__lista li').map(li => li.textContent)).toEqual(['Dipirona — 6/6 h']);
      expect(todos('.impressao .folha')[0].textContent).not.toContain('Outro remédio');

      await clicar('Editar');
      expect(campo('Observações (opcional)').value).toBe('Obs');
      expect(campo('Medicamento 1').value).toBe('Dipirona');
    });

    it('receita com itens abre as linhas, e apagar as observações manda nulo', async () => {
      await abrir({ id: '3', prescriptionId: '5' }, {
        receita: receita({ conteudo: 'Obs', itens: [{ id: 1, medicamento: 'Dipirona', posologia: '6/6 h' }, { id: 2, medicamento: 'Omeprazol', posologia: 'jejum' }] })
      });

      await clicar('Editar');
      expect(todos('.linha--medicamento')).toHaveLength(2);
      expect(campo('Medicamento 2').value).toBe('Omeprazol');
      await escrever('Observações (opcional)', '  ');
      await clicar('Salvar');

      const edicao = pedidoHttp('PUT', '/prescriptions/5');
      expect(edicao.request.body.conteudo).toBeNull();
      expect(edicao.request.body.itens).toEqual([{ medicamento: 'Dipirona', posologia: '6/6 h' }, { medicamento: 'Omeprazol', posologia: 'jejum' }]);
      edicao.flush(receita());
      await fixture.whenStable();
    });

    it('receita de outro médico fica só para leitura e impressão', async () => {
      await abrir({ id: '3', prescriptionId: '5' }, { usuario: OUTRO_MEDICO, receita: receita({ conteudo: 'Obs' }) });

      expect(tela().querySelector('.receituario__leitura')?.textContent).toContain('Só o médico que fez este documento pode alterá-lo');
      expect(tela().querySelector('h1')?.textContent).toBe('Receita');
      expect(botao('Salvar')).toBeUndefined();
      expect(botao('Editar')).toBeUndefined();
      expect(botao('Imprimir')).toBeDefined();
      expect(tela().querySelector('.leitura__texto')?.textContent).toContain('Observações: Obs');
      expect(todos('input, textarea')).toHaveLength(0);
      expect(todos('.botao--remover')).toHaveLength(0);
    });
  });

  describe('edição do pedido', () => {
    it('abre em leitura com os exames, a indicação e só o laudo vinculado; Editar abre a coluna de exames e o PUT mantém os ids', async () => {
      await abrir({ id: '3', requestId: '20' }, { consultas: [CONSULTAS[0], CONSULTAS[2]], pedido: pedido({ consultation_id: 3 }) });

      expect(tela().querySelector('h1')?.textContent).toBe('Pedido de exame');
      expect(todos('.leitura__lista li').map(li => li.textContent)).toEqual(['Hemograma', 'Ferritina']);
      expect(tela().querySelector('.leitura__texto')?.textContent).toContain('Indicação clínica: Anemia');
      expect(todos('.link-item--leitura .link-date').map(d => d.textContent)).toEqual([expect.stringContaining('Consulta #3')]);
      expect(botao('Excluir pedido')).toBeDefined();
      expect(todos('input, textarea')).toHaveLength(0);

      await clicar('Editar');
      expect(botao('Excluir pedido')).toBeUndefined();
      expect(botao('Imprimir')).toBeUndefined();
      expect(todos('.bloco h2').map(h => h.textContent)).toEqual(['Pedido de exame']);
      expect(tela().querySelector('h1')?.textContent).toBe('Editar pedido de exame');
      expect(todos<HTMLInputElement>('.link-item input').map(c => c.checked)).toEqual([false, true]);
      expect(campo('Indicação clínica (opcional)').value).toBe('Anemia');

      todos<HTMLButtonElement>('.linha--exame .botao--remover')[0].click();
      await fixture.whenStable();
      await clicar('+ Adicionar exame');
      await escrever('Exame 2', 'TSH');
      await clicar('Salvar');

      const edicao = pedidoHttp('PUT', '/exam-requests/20');
      expect(edicao.request.body).toEqual({ consultation_id: 3, indicacao_clinica: 'Anemia', exames: [{ id: 202, descricao: 'Ferritina' }, { descricao: 'TSH' }] });
      edicao.flush(pedido({ consultation_id: 3, exames: [{ id: 202, descricao: 'Ferritina' }, { id: 203, descricao: 'TSH' }] }));
      await fixture.whenStable();
      expect(router.navigate).not.toHaveBeenCalled();
      expect(tela().querySelector('h1')?.textContent).toBe('Pedido de exame');
      expect(tela().querySelector('.receituario__salvo')?.textContent).toContain('Pedido de exame atualizado.');
      expect(todos('.leitura__lista li').map(li => li.textContent)).toEqual(['Ferritina', 'TSH']);
      expect(todos('.impressao .folha li').map(li => li.textContent)).toEqual(['Ferritina', 'TSH']);

      await clicar('Excluir pedido');
      expect(tela().querySelector('.receituario__salvo')).toBeNull();
    });

    it('o 409 do servidor aparece no aviso e a tela fica', async () => {
      await abrir({ id: '3', requestId: '20' });
      await clicar('Editar');
      todos<HTMLButtonElement>('.linha--exame .botao--remover')[0].click();
      await fixture.whenStable();

      await clicar('Salvar');
      pedidoHttp('PUT', '/exam-requests/20').flush({ detail: 'O exame Hemograma já tem resultado e não pode sair do pedido' }, { status: 409, statusText: 'Conflict' });
      await fixture.whenStable();

      expect(aviso()).toContain('Não foi possível salvar o pedido de exame. O exame Hemograma já tem resultado');
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('excluir pede confirmação; o 409 aparece no modal e o 204 volta à aba Exames', async () => {
      await abrir({ id: '3', requestId: '20' });

      await clicar('Excluir pedido');
      await clicar('Excluir');
      pedidoHttp('DELETE', '/exam-requests/20').flush({ detail: 'Pedido com resultado anexado não pode ser excluído' }, { status: 409, statusText: 'Conflict' });
      await fixture.whenStable();
      expect(tela().querySelector('[role="alertdialog"] .modal-aviso')?.textContent).toContain('Pedido com resultado anexado não pode ser excluído');

      await clicar('Excluir');
      pedidoHttp('DELETE', '/exam-requests/20').flush(null, { status: 204, statusText: 'No Content' });
      await fixture.whenStable();
      expect(router.navigate).toHaveBeenCalledWith(['/patients', 3], { queryParams: { aba: 'exames' } });
    });

    it('pedido de outro médico: sem Salvar nem Excluir, com Imprimir', async () => {
      await abrir({ id: '3', requestId: '20' }, { usuario: OUTRO_MEDICO });

      expect(tela().querySelector('h1')?.textContent).toBe('Pedido de exame');
      expect(botao('Salvar')).toBeUndefined();
      expect(botao('Editar')).toBeUndefined();
      expect(botao('Excluir pedido')).toBeUndefined();
      expect(botao('Imprimir')).toBeDefined();
      expect(todos('.impressao .folha')).toHaveLength(1);
    });
  });

  describe('sessão expirada ao salvar', () => {
    async function entrarDeNovo(usuario: UsuarioSessao): Promise<void> {
      const formulario = fixture.debugElement.query(By.directive(LoginFormComponent)).componentInstance as LoginFormComponent;
      formulario.loginForm.setValue({ email: usuario.email, password: crypto.randomUUID() });
      formulario.onSubmit();
      controle.expectOne(`${API}/auth/login`).flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario });
      await fixture.whenStable();
    }

    async function preencherReceita(): Promise<void> {
      await escrever('Medicamento 1', 'Amoxicilina 500mg');
      await escrever('Posologia', '1 cápsula de 8/8h por 7 dias');
    }

    it('criar: o 401 mantém o receituário com o login; a mesma conta salva num único POST', async () => {
      await abrir({ id: '3' });
      await preencherReceita();

      await clicar('Salvar');
      pedidoHttp('POST', '/prescriptions/').flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' });
      await fixture.whenStable();

      expect(tela().textContent).toContain('Sua sessão expirou, entre novamente para salvar.');
      expect(tela().querySelector('app-login-form')).toBeTruthy();
      expect(campo('Medicamento 1').value).toBe('Amoxicilina 500mg');
      expect(TestBed.inject(AuthService).logado()).toBe(false);
      expect(router.navigate).not.toHaveBeenCalled();

      await entrarDeNovo(MEDICA);
      const criar = pedidoHttp('POST', '/prescriptions/');
      expect(criar.request.body.itens).toEqual([{ medicamento: 'Amoxicilina 500mg', posologia: '1 cápsula de 8/8h por 7 dias' }]);
      criar.flush(receita({ id: 11 }));
      await fixture.whenStable();

      expect(tela().querySelector('.receituario__salvo')).not.toBeNull();
    });

    it('editar: o 401 mantém a edição; a mesma conta salva num único PUT', async () => {
      await abrir({ id: '3', prescriptionId: '5' }, { receita: receita({ titulo: 'Dipirona 500mg', conteudo: '1 comprimido de 6/6h' }) });
      await clicar('Editar');
      await escrever('Título da receita (opcional)', 'Dipirona 1g');

      await clicar('Salvar');
      pedidoHttp('PUT', '/prescriptions/5').flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' });
      await fixture.whenStable();
      expect(campo('Título da receita (opcional)').value).toBe('Dipirona 1g');

      await entrarDeNovo(MEDICA);
      const edicao = pedidoHttp('PUT', '/prescriptions/5');
      expect(edicao.request.body.titulo).toBe('Dipirona 1g');
      edicao.flush(receita({ titulo: 'Dipirona 1g', conteudo: '1 comprimido de 6/6h' }));
      await fixture.whenStable();

      expect(router.navigate).not.toHaveBeenCalled();
      expect(tela().querySelector('.leitura__titulo')?.textContent).toBe('Dipirona 1g');
      expect(tela().querySelector('.receituario__salvo')?.textContent).toContain('Receita atualizada.');
    });

    it('entrando com outra conta, não salva sozinho: o texto fica e o Salvar volta a valer', async () => {
      await abrir({ id: '3' });
      await preencherReceita();
      await clicar('Salvar');
      pedidoHttp('POST', '/prescriptions/').flush({ detail: 'Sessão inválida ou expirada. Entre novamente.' }, { status: 401, statusText: 'Unauthorized' });
      await fixture.whenStable();

      await entrarDeNovo(OUTRO_MEDICO);

      controle.expectNone(req => req.method === 'POST' && req.url === `${API}/prescriptions/`);
      expect(tela().querySelector('app-session-expired')).toBeNull();
      expect(tela().querySelector('.save-notice')?.textContent).toContain('Você entrou com outra conta');
      expect(campo('Medicamento 1').value).toBe('Amoxicilina 500mg');
      expect(botao('Salvar')?.disabled).toBe(false);
    });
  });
});
