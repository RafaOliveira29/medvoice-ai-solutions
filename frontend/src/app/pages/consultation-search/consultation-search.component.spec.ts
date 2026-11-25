import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { ConsultationSearchComponent } from './consultation-search.component';
import { RespostaDaBusca, RespostaDaBuscaDeExames, ResultadoDaBusca, ResultadoDeExameDaBusca } from '../../models/busca-laudo.model';
import { UsuarioSessao } from '../../models/auth.model';
import { AuthService } from '../../services/auth.service';
import { environment } from '../../../environments/environment';

const URL_DA_BUSCA = `${environment.apiUrl}/consultations/busca`;
const URL_DA_BUSCA_DE_EXAMES = `${environment.apiUrl}/exam-results/busca`;
const MEDICA: UsuarioSessao = { id: 7, name: 'Dra. Helena Martins', email: 'medica@medvoice.local', role: 'medico', specialty: 'clinica_geral', patient_id: null };
const OUTRO_MEDICO: UsuarioSessao = { ...MEDICA, id: 8, name: 'Dr. Paulo Lima', email: 'paulo@medvoice.local' };

const DE_IA: ResultadoDaBusca = {
  consultation_id: 9, paciente_id: 3, paciente_nome: 'Ana Souza', data: '2026-10-20T13:30:00Z', origem: 'ia_local', titulo: 'Retorno de cefaleia', clinica_origem: null,
  trecho: 'relata [[História]], de dois dias'
};
const IMPORTADO: ResultadoDaBusca = {
  consultation_id: 11, paciente_id: 3, paciente_nome: 'Ana Souza', data: '2019-05-20T15:00:00Z', origem: 'importado', titulo: null, clinica_origem: 'Clínica São Lucas',
  trecho: '[[historia]] familiar'
};

function resposta(resultados: ResultadoDaBusca[], total = resultados.length): RespostaDaBusca {
  return { total, resultados };
}

const FERRITINA: ResultadoDeExameDaBusca = {
  exam_result_id: 30, paciente_id: 3, paciente_nome: 'Ana Souza', data: '2026-11-06T13:00:00Z', titulo: null,
  exame_descricao: 'Ferritina sérica', enviado_pelo_paciente: true, trecho: 'valor de [[ferritina]] baixo'
};
const SEM_NOME: ResultadoDeExameDaBusca = {
  ...FERRITINA, exam_result_id: 31, paciente_id: 5, paciente_nome: 'Bruno Lima', exame_descricao: null, enviado_pelo_paciente: false, trecho: '[[ferritina]] normal'
};

function respostaDeExames(resultados: ResultadoDeExameDaBusca[], total = resultados.length): RespostaDaBuscaDeExames {
  return { total, resultados };
}

describe('ConsultationSearchComponent', () => {
  let fixture: ComponentFixture<ConsultationSearchComponent>;
  let controle: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: MEDICA }));
    TestBed.configureTestingModule({
      imports: [ConsultationSearchComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    controle = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ConsultationSearchComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
    vi.useRealTimers();
  });

  function tela(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function digitar(texto: string): void {
    const campo = tela().querySelector<HTMLInputElement>('input')!;
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
  }

  function digitarEEsperar(texto: string): void {
    digitar(texto);
    vi.advanceTimersByTime(400);
    fixture.detectChanges();
  }

  function pedido(termo?: string): TestRequest {
    return controle.expectOne(requisicao => requisicao.url === URL_DA_BUSCA && (termo === undefined || requisicao.params.get('termo') === termo));
  }

  function responder(requisicao: TestRequest, corpo: RespostaDaBusca): void {
    requisicao.flush(corpo);
    fixture.detectChanges();
  }

  function buscarComResultado(resultados: ResultadoDaBusca[], total = resultados.length): void {
    digitarEEsperar('historia');
    responder(pedido('historia'), resposta(resultados, total));
  }

  describe('os cinco estados', () => {
    it('começa pedindo 3 letras, sem chamar o servidor', () => {
      expect(tela().querySelector('.busca__aviso--inicial')?.textContent).toContain('Digite ao menos 3 letras');
      controle.expectNone(URL_DA_BUSCA);
    });

    it('com menos de 3 letras, continua no inicial e não chama o servidor', () => {
      digitarEEsperar('hi');

      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
      controle.expectNone(URL_DA_BUSCA);
    });

    it('espaços nas bordas não contam: "  hi  " segue no inicial', () => {
      digitarEEsperar('  hi  ');

      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
      controle.expectNone(URL_DA_BUSCA);
    });

    it('enquanto espera a resposta, mostra que está buscando', () => {
      digitarEEsperar('historia');

      expect(tela().textContent).toContain('Buscando nos seus laudos');
      pedido().flush(resposta([]));
    });

    it('sem resultado, cita o termo, e isso é diferente do inicial', () => {
      digitarEEsperar('xilofone');
      responder(pedido(), resposta([]));

      expect(tela().querySelector('.busca__aviso--vazio')?.textContent).toContain('Nenhum dos seus laudos menciona "xilofone"');
      expect(tela().querySelector('.busca__aviso--inicial')).toBeNull();
    });

    it('com falha, avisa e "Tentar novamente" repete o mesmo termo', () => {
      digitarEEsperar('historia');
      pedido('historia').flush({ detail: 'Erro' }, { status: 500, statusText: 'Erro' });
      fixture.detectChanges();

      expect(tela().querySelector('.busca__aviso--erro')?.textContent).toContain('Não foi possível buscar agora');

      tela().querySelector<HTMLButtonElement>('.busca__aviso--erro button')!.click();
      fixture.detectChanges();
      responder(pedido('historia'), resposta([DE_IA]));

      expect(tela().querySelectorAll('.resultado').length).toBe(1);
    });

    it('a busca segue funcionando depois de uma falha', () => {
      digitarEEsperar('historia');
      pedido().error(new ProgressEvent('error'));

      digitarEEsperar('febre');
      responder(pedido('febre'), resposta([DE_IA]));

      expect(tela().querySelectorAll('.resultado').length).toBe(1);
    });

    it('apagar até menos de 3 letras volta ao inicial, sem os resultados antigos', () => {
      buscarComResultado([DE_IA]);

      digitarEEsperar('hi');

      expect(tela().querySelector('.resultado')).toBeNull();
      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
    });
  });

  describe('envio', () => {
    it('o campo para em 200 caracteres, o limite do servidor, e o termo no limite sai inteiro', () => {
      const termo = 'a'.repeat(200);
      expect(tela().querySelector<HTMLInputElement>('input')!.maxLength).toBe(200);

      digitarEEsperar(termo);

      pedido(termo).flush(resposta([]));
    });

    it('manda o termo sem as bordas, com limite 20 e deslocamento 0, sem filtrar paciente', () => {
      digitarEEsperar('  historia  ');

      const requisicao = pedido();
      expect(requisicao.request.method).toBe('GET');
      expect(requisicao.request.params.get('termo')).toBe('historia');
      expect(requisicao.request.params.get('limit')).toBe('20');
      expect(requisicao.request.params.get('offset')).toBe('0');
      expect(requisicao.request.params.has('paciente_id')).toBe(false);
      requisicao.flush(resposta([]));
    });

    it('caracteres especiais do termo chegam codificados na URL', () => {
      digitarEEsperar('a&b+c');

      const requisicao = pedido('a&b+c');
      expect(requisicao.request.urlWithParams).toContain('termo=a%26b%2Bc');
      requisicao.flush(resposta([]));
    });

    it('o termo vai como foi digitado, com ou sem acento', () => {
      digitarEEsperar('História');

      pedido('História').flush(resposta([]));
    });

    it('várias teclas em seguida fazem um pedido só, 400 ms depois da última', () => {
      digitar('his');
      vi.advanceTimersByTime(300);
      digitar('hist');
      vi.advanceTimersByTime(300);
      digitar('histo');
      vi.advanceTimersByTime(399);
      controle.expectNone(URL_DA_BUSCA);

      vi.advanceTimersByTime(1);
      pedido('histo').flush(resposta([]));
    });

    it('o mesmo termo de novo não repete o pedido', () => {
      digitarEEsperar('historia');
      pedido().flush(resposta([]));

      digitarEEsperar('historia ');

      controle.expectNone(URL_DA_BUSCA);
    });

    it('um termo novo cancela o pedido antigo, e a resposta atrasada não aparece', () => {
      digitarEEsperar('historia');
      const antigo = pedido('historia');

      digitarEEsperar('febre');

      expect(antigo.cancelled).toBe(true);
      responder(pedido('febre'), resposta([IMPORTADO]));
      expect(tela().querySelector('.resultado__clinica')?.textContent).toContain('Clínica São Lucas');
    });

    it('apagar o termo cancela o pedido em andamento', () => {
      digitarEEsperar('historia');
      const antigo = pedido('historia');

      digitarEEsperar('');

      expect(antigo.cancelled).toBe(true);
      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
    });
  });

  describe('resultados', () => {
    it('mostra paciente, data sem hora e o selo de origem de cada tipo', () => {
      buscarComResultado([DE_IA, IMPORTADO]);
      const [ia, importado] = Array.from(tela().querySelectorAll('.resultado'));

      expect(ia.querySelector('.resultado__paciente')?.textContent).toBe('Ana Souza');
      expect(ia.querySelector('.resultado__data')?.textContent).toBe('20/10/2026');
      expect(ia.querySelector('.selo--ia')?.textContent).toBe('IA');
      expect(ia.querySelector('.selo--importado')).toBeNull();
      expect(importado.querySelector('.resultado__data')?.textContent).toBe('20/05/2019');
      expect(importado.querySelector('.selo--importado')?.textContent).toBe('IMPORTADO');
      expect(importado.querySelector('.resultado__clinica')?.textContent).toBe('Clínica São Lucas');
      expect(importado.querySelector('.selo--ia')).toBeNull();
    });

    it('o laudo escrito à mão leva o selo do médico no lugar do de IA', () => {
      buscarComResultado([{ ...DE_IA, laudo_a_mao: true }, { ...DE_IA, consultation_id: 99, laudo_a_mao: false }]);
      const [aMao, ia] = Array.from(tela().querySelectorAll('.resultado'));

      expect(aMao.querySelector('.selo--medico')?.textContent).toBe('ESCRITO PELO MÉDICO');
      expect(aMao.querySelector('.selo--ia')).toBeNull();
      expect(ia.querySelector('.selo--ia')?.textContent).toBe('IA');
      expect(ia.querySelector('.selo--medico')).toBeNull();
    });

    it('destaca só o trecho marcado, sem mostrar os marcadores e sem alterar os espaços', () => {
      buscarComResultado([DE_IA]);
      const trecho = tela().querySelector('.resultado__trecho')!;

      expect(Array.from(trecho.querySelectorAll('mark')).map(marca => marca.textContent)).toEqual(['História']);
      expect(trecho.textContent).toBe('relata História, de dois dias');
    });

    it('marcação no laudo aparece como texto: não cria elemento nem executa', () => {
      const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
      const perigoso = '<script>alert(1)</script> <img src=x onerror=alert(2)> [[<b>termo</b>]]';

      buscarComResultado([{ ...DE_IA, trecho: perigoso }]);
      const trecho = tela().querySelector('.resultado__trecho')!;

      expect(trecho.querySelector('script, img, b')).toBeNull();
      expect(trecho.textContent).toContain('<script>alert(1)</script>');
      expect(trecho.querySelector('mark')?.textContent).toBe('<b>termo</b>');
      expect(alerta).not.toHaveBeenCalled();
    });

    it('mostra o título do laudo cru, acima do trecho, sem destaque; sem título, a linha não aparece', () => {
      buscarComResultado([{ ...DE_IA, titulo: 'História de [[cefaleia]] <b>crônica</b>' }, IMPORTADO]);
      const [ia, importado] = Array.from(tela().querySelectorAll('.resultado'));
      const titulo = ia.querySelector('.resultado__titulo')!;

      expect(titulo.textContent).toBe('História de [[cefaleia]] <b>crônica</b>');
      expect(titulo.querySelector('mark, b')).toBeNull();
      expect(titulo.nextElementSibling?.classList.contains('resultado__trecho')).toBe(true);
      expect(importado.querySelector('.resultado__titulo')).toBeNull();
    });

    it('nome do paciente e clínica também saem como texto', () => {
      buscarComResultado([{ ...IMPORTADO, paciente_nome: '<b>Ana</b>', clinica_origem: '<i>Clínica</i>' }]);

      expect(tela().querySelector('.resultado b, .resultado i')).toBeNull();
      expect(tela().querySelector('.resultado__paciente')?.textContent).toBe('<b>Ana</b>');
    });

    it('cada resultado é um link para o laudo do paciente certo', () => {
      const router = TestBed.inject(Router);
      const navegar = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      buscarComResultado([{ ...IMPORTADO, paciente_id: 42, consultation_id: 77 }]);

      tela().querySelector<HTMLAnchorElement>('a.resultado')!.click();

      expect(router.serializeUrl(navegar.mock.calls[0][0] as UrlTree)).toBe('/patients/42/consultations/77/report?origem=busca');
    });

    it.each([
      [1, '1 laudo encontrado'],
      [2, '2 laudos encontrados']
    ])('com %i resultado(s), diz "%s"', (quantos, texto) => {
      buscarComResultado(Array.from({ length: quantos }, (_, i) => ({ ...DE_IA, consultation_id: i + 1 })));

      expect(tela().querySelector('.busca__contagem')?.textContent?.trim()).toBe(texto);
    });

    it('com mais que o limite, diz quantos mostra e pede para refinar', () => {
      buscarComResultado(Array.from({ length: 20 }, (_, i) => ({ ...DE_IA, consultation_id: i + 1 })), 57);

      expect(tela().querySelector('.busca__contagem')?.textContent).toContain('Mostrando 20 de 57. Refine a busca para ver os outros.');
    });
  });

  describe('o texto da tela', () => {
    it('diz que a busca é só nos laudos do próprio médico', () => {
      expect(tela().querySelector('.busca__nota')?.textContent).toContain('Só aparecem laudos registrados por você.');
    });

    it('não sugere que varre a clínica inteira', () => {
      expect(tela().textContent?.toLowerCase()).not.toContain('todos os laudos');
      expect(tela().textContent?.toLowerCase()).not.toContain('da clínica');
    });
  });

  describe('voltar à busca', () => {
    // Volta pelo caminho do critério: abre um resultado (sem navegar de verdade) e depois retorna à tela.
    function abrirDeNovo(): void {
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      tela().querySelector<HTMLAnchorElement>('a.resultado')?.click();
      fixture.destroy();
      fixture = TestBed.createComponent(ConsultationSearchComponent);
      fixture.detectChanges();
    }

    it('o termo não vai para a URL da tela', () => {
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigate');
      const navegarPorUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

      buscarComResultado([DE_IA]);

      expect(navegar).not.toHaveBeenCalled();
      expect(navegarPorUrl).not.toHaveBeenCalled();
    });

    it('a mesma conta volta com o termo e os resultados refeitos', () => {
      buscarComResultado([DE_IA]);

      abrirDeNovo();

      expect(tela().querySelector<HTMLInputElement>('input')?.value).toBe('historia');
      responder(pedido('historia'), resposta([DE_IA]));
      expect(tela().querySelectorAll('.resultado').length).toBe(1);
    });

    it('voltar não dispara um segundo pedido quando o médico não mudou o termo', () => {
      buscarComResultado([DE_IA]);

      abrirDeNovo();
      pedido('historia').flush(resposta([DE_IA]));
      digitarEEsperar('historia');

      controle.expectNone(URL_DA_BUSCA);
    });

    it('outra conta começa vazia e sem chamar o servidor', () => {
      buscarComResultado([DE_IA]);

      TestBed.inject(AuthService).login(OUTRO_MEDICO.email, crypto.randomUUID()).subscribe();
      controle.expectOne(`${environment.apiUrl}/auth/login`).flush({ access_token: crypto.randomUUID(), token_type: 'bearer', usuario: OUTRO_MEDICO });
      abrirDeNovo();

      expect(tela().querySelector<HTMLInputElement>('input')?.value).toBe('');
      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
      controle.expectNone(URL_DA_BUSCA);
    });

    it('sair sem abrir um resultado (pelo menu, por exemplo) faz a volta começar vazia', () => {
      buscarComResultado([DE_IA]);

      fixture.destroy();
      fixture = TestBed.createComponent(ConsultationSearchComponent);
      fixture.detectChanges();

      expect(tela().querySelector<HTMLInputElement>('input')?.value).toBe('');
      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
      controle.expectNone(URL_DA_BUSCA);
    });

    it('o topo diz que a busca procura em laudos e em resultados de exame', () => {
      expect(tela().querySelector('h1')?.textContent?.trim()).toBe('Buscar em laudos e exames');
      expect(tela().querySelector('.busca__onde')?.textContent?.trim()).toBe(
        'Procure uma palavra nos seus laudos ou no texto dos resultados de exame em PDF.'
      );
    });

    it('o cabeçalho é o padrão, sem ação, e a nota da aba fica abaixo das abas, antes do campo', () => {
      const cabecalho = tela().querySelector('.mv-cabecalho-pagina');
      const nota = tela().querySelector('.busca__nota');

      expect(cabecalho?.querySelector('h1')?.textContent?.trim()).toBe('Buscar em laudos e exames');
      expect(cabecalho?.querySelector('a, button, .busca__nota')).toBeNull();
      expect(nota?.closest('[role="tabpanel"]')).not.toBeNull();
      expect(seguido(tela().querySelector('[role="tablist"]'), nota)).toBe(true);
      expect(seguido(nota, tela().querySelector('.busca__campo'))).toBe(true);
    });

    it('apagar o termo faz a volta começar vazia', () => {
      buscarComResultado([DE_IA]);
      digitarEEsperar('');

      abrirDeNovo();

      expect(tela().querySelector<HTMLInputElement>('input')?.value).toBe('');
      controle.expectNone(URL_DA_BUSCA);
    });
  });

  describe('resultados de exame', () => {
    function abas(): HTMLButtonElement[] {
      return Array.from(tela().querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    }

    function trocarPara(indice: number): void {
      abas()[indice].click();
      fixture.detectChanges();
    }

    function pedidoDeExames(termo?: string): TestRequest {
      return controle.expectOne(r => r.url === URL_DA_BUSCA_DE_EXAMES && (termo === undefined || r.params.get('termo') === termo));
    }

    function buscarExames(resultados: ResultadoDeExameDaBusca[], total = resultados.length): void {
      trocarPara(1);
      digitarEEsperar('ferritina');
      pedidoDeExames('ferritina').flush(respostaDeExames(resultados, total));
      fixture.detectChanges();
    }

    it('alterna Laudos | Resultados de exame em abas acessíveis, começando em Laudos', () => {
      expect(tela().querySelector('[role="tablist"]')?.classList).toContain('mv-abas');
      expect(abas().map(a => a.textContent?.trim())).toEqual(['Laudos', 'Resultados de exame']);
      expect(abas().map(a => a.getAttribute('aria-selected'))).toEqual(['true', 'false']);
      expect(abas().map(a => a.tabIndex)).toEqual([0, -1]);
      expect(tela().querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('aba-laudos');
    });

    it('trocar de aba com um termo busca o mesmo termo nos resultados de exame, com limite 20 e sem filtrar paciente', () => {
      buscarComResultado([DE_IA]);

      trocarPara(1);
      const requisicao = pedidoDeExames('historia');

      expect(requisicao.request.params.get('limit')).toBe('20');
      expect(requisicao.request.params.get('offset')).toBe('0');
      expect(requisicao.request.params.has('paciente_id')).toBe(false);
      expect(abas()[1].getAttribute('aria-selected')).toBe('true');
      requisicao.flush(respostaDeExames([]));
      controle.expectNone(URL_DA_BUSCA);
    });

    it('trocar de aba com menos de 3 letras não chama o servidor', () => {
      trocarPara(1);

      controle.expectNone(URL_DA_BUSCA_DE_EXAMES);
      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
    });

    it('trocar de aba usa o que está digitado agora, não a busca anterior', () => {
      buscarComResultado([DE_IA]);
      digitarEEsperar('hi');

      trocarPara(1);

      controle.expectNone(URL_DA_BUSCA_DE_EXAMES);
      expect(tela().querySelector('.busca__aviso--inicial')).not.toBeNull();
    });

    it('o texto do topo diz o escopo de cada busca', () => {
      trocarPara(1);

      const topo = tela().querySelector('.busca__nota')?.textContent ?? '';
      expect(topo).toContain('PDFs de resultado de exame');
      expect(topo).toContain('consulta ou pedido de exame seu');
      expect(topo).toContain('PDF sem texto');
      expect(tela().querySelector('input')?.getAttribute('aria-label')).toBe('Palavra a buscar nos resultados de exame');
    });

    it('mostra paciente, data, o exame (título, descrição ou genérico), quem enviou e o trecho destacado', () => {
      buscarExames([{ ...FERRITINA, exam_result_id: 29, titulo: 'Exames de novembro' }, FERRITINA, SEM_NOME]);

      const itens = Array.from(tela().querySelectorAll<HTMLElement>('.resultado--exame'));
      expect(itens.map(i => i.querySelector('.resultado__clinica')?.textContent)).toEqual(['Exames de novembro', 'Ferritina sérica', 'Resultado de exame']);
      expect(itens[1].querySelector('.resultado__paciente')?.textContent).toBe('Ana Souza');
      expect(itens[1].querySelector('.resultado__data')?.textContent).toBe('06/11/2026');
      expect(itens[1].querySelector('.resultado__enviado')?.textContent).toBe('Enviado pelo paciente');
      expect(itens[2].querySelector('.resultado__enviado')).toBeNull();
      expect(itens[1].querySelector('mark')?.textContent).toBe('ferritina');
      expect(itens[1].querySelector('.resultado__trecho')?.textContent).toBe('valor de ferritina baixo');
      expect(tela().querySelector('.busca__contagem')?.textContent?.trim()).toBe('3 resultados de exame encontrados');
    });

    it('cada resultado leva ao perfil do paciente certo, já na aba Exames', () => {
      buscarExames([FERRITINA, SEM_NOME]);

      const links = Array.from(tela().querySelectorAll<HTMLAnchorElement>('.resultado--exame')).map(a => a.getAttribute('href'));
      expect(links).toEqual(['/patients/3?aba=exames', '/patients/5?aba=exames']);
    });

    it('sem resultado, cita o termo; com mais que o limite, pede para refinar', () => {
      buscarExames([]);
      expect(tela().querySelector('.busca__aviso--vazio h2')?.textContent).toBe('Nenhum resultado de exame menciona "ferritina"');

      digitarEEsperar('ferritina baixa');
      pedidoDeExames('ferritina baixa').flush(respostaDeExames([FERRITINA], 45));
      fixture.detectChanges();
      expect(tela().querySelector('.busca__contagem')?.textContent).toContain('Mostrando 1 de 45');
    });

    it('com falha, Tentar novamente repete nos resultados de exame', () => {
      trocarPara(1);
      digitarEEsperar('ferritina');
      pedidoDeExames('ferritina').flush(null, { status: 500, statusText: 'erro' });
      fixture.detectChanges();

      tela().querySelector<HTMLButtonElement>('.busca__aviso--erro button')!.click();
      pedidoDeExames('ferritina').flush(respostaDeExames([FERRITINA]));
      fixture.detectChanges();

      expect(tela().querySelectorAll('.resultado--exame').length).toBe(1);
    });

    it('voltar para Laudos busca o termo nos laudos e some com os resultados de exame', () => {
      buscarExames([FERRITINA]);

      trocarPara(0);
      responder(pedido('ferritina'), resposta([DE_IA]));

      expect(tela().querySelectorAll('.resultado--exame').length).toBe(0);
      expect(tela().querySelectorAll('.resultado').length).toBe(1);
    });

    it('setas, Home e End trocam de aba e levam o foco', () => {
      const lista = tela().querySelector<HTMLElement>('[role="tablist"]')!;

      lista.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      fixture.detectChanges();
      expect(abas()[1].getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(abas()[1]);

      lista.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      fixture.detectChanges();
      expect(abas()[0].getAttribute('aria-selected')).toBe('true');

      lista.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      fixture.detectChanges();
      expect(abas()[1].getAttribute('aria-selected')).toBe('true');
    });

    it('voltar à tela reabre na mesma aba, com o termo e a busca refeita nos resultados de exame', () => {
      buscarExames([FERRITINA]);
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      tela().querySelector<HTMLAnchorElement>('a.resultado--exame')!.click();

      fixture.destroy();
      fixture = TestBed.createComponent(ConsultationSearchComponent);
      fixture.detectChanges();

      expect(abas()[1].getAttribute('aria-selected')).toBe('true');
      expect(tela().querySelector<HTMLInputElement>('input')?.value).toBe('ferritina');
      pedidoDeExames('ferritina').flush(respostaDeExames([FERRITINA]));
      fixture.detectChanges();
      expect(tela().querySelectorAll('.resultado--exame').length).toBe(1);
      controle.expectNone(URL_DA_BUSCA);
    });
  });
});

function seguido(antes: Element | null, depois: Element | null): boolean {
  return !!antes && !!depois && (antes.compareDocumentPosition(depois) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}
