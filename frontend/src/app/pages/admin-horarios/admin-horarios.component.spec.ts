import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AdminHorariosComponent, listaDeDias, marcacaoPadrao, proximoTurno, turnoCurto } from './admin-horarios.component';
import { authInterceptor } from '../../interceptors/auth.interceptor';
import { AdminUser, HorariosDoMedico } from '../../models/admin.model';
import { UsuarioSessao } from '../../models/auth.model';
import { environment } from '../../../environments/environment';

const API = environment.apiUrl;
const HORARIOS = `${API}/admin/users/6/horarios`;

const ADMINISTRADOR: UsuarioSessao = { id: 9, name: 'Ana Gestora', email: 'gestora@medvoice.local', role: 'administrador', specialty: null, patient_id: null };

function conta(alteracoes: Partial<AdminUser> = {}): AdminUser {
  return {
    id: 6, name: 'Dra. Fernanda Castro', email: 'fernanda@exemplo.test', role: 'medico', specialty: 'pediatria', specialty_nome: 'Pediatria', crm: '345678-SP',
    duracao_consulta_min: 30, is_active: true, tem_senha: true, sem_horario: false, created_at: '2026-11-10T12:00:00Z', ...alteracoes
  };
}

const GRADE: HorariosDoMedico = {
  duracao_consulta_min: 30,
  janelas: [
    { dia_semana: 0, hora_inicio: '08:00:00', hora_fim: '12:00:00' },
    { dia_semana: 0, hora_inicio: '13:00:00', hora_fim: '17:00:00' },
    { dia_semana: 1, hora_inicio: '08:00:00', hora_fim: '12:00:00' },
    { dia_semana: 1, hora_inicio: '14:00:00', hora_fim: '18:30:00' }
  ]
};

describe('proximoTurno', () => {
  it.each([
    [[], { inicio: '08:00', fim: '12:00' }],
    [[{ inicio: '08:00', fim: '12:00' }], { inicio: '12:00', fim: '16:00' }],
    [[{ inicio: '13:00', fim: '17:00' }, { inicio: '08:00', fim: '12:00' }], { inicio: '17:00', fim: '21:00' }],
    [[{ inicio: '21:00', fim: '22:00' }], { inicio: '22:00', fim: '23:59' }],
    [[{ inicio: '20:00', fim: '23:58' }], { inicio: '23:58', fim: '23:59' }]
  ])('depois de %j vem %j', (turnos, esperado) => {
    expect(proximoTurno(turnos)).toEqual(esperado);
  });

  it.each([
    [[{ inicio: '20:00', fim: '23:59' }]],
    [[{ inicio: '08:00', fim: '' }]],
    [[{ inicio: '08:00', fim: '12:00' }, { inicio: '13:00', fim: '' }]]
  ])('depois de %j não há turno novo', turnos => {
    expect(proximoTurno(turnos)).toBeNull();
  });
});

describe('turnoCurto', () => {
  it.each([
    [{ inicio: '08:00', fim: '08:29' }, 30, true],
    [{ inicio: '08:00', fim: '08:30' }, 30, false],
    [{ inicio: '08:00', fim: '12:00' }, 240, false],
    [{ inicio: '08:00', fim: '11:59' }, 240, true],
    [{ inicio: '12:00', fim: '08:00' }, 30, false],
    [{ inicio: '08:00', fim: '08:00' }, 30, false],
    [{ inicio: '', fim: '08:10' }, 30, false]
  ])('%j com consulta de %i min: %s', (turno, duracao, esperado) => {
    expect(turnoCurto(turno, duracao)).toBe(esperado);
  });
});

describe('listaDeDias', () => {
  it.each([
    [[1], 'terça'],
    [[1, 2], 'terça e quarta'],
    [[1, 2, 3], 'terça, quarta e quinta'],
    [[1, 2, 3, 4], 'terça, quarta, quinta e sexta'],
    [[5, 1], 'terça e sábado'],
    [[6, 3, 0], 'segunda, quinta e domingo']
  ])('%j vira "%s", na ordem da semana', (dias, esperado) => {
    expect(listaDeDias(dias)).toBe(esperado);
  });
});

describe('marcacaoPadrao', () => {
  it.each([
    [0, [false, true, true, true, true, false, false]],
    [2, [true, true, false, true, true, false, false]],
    [4, [true, true, true, true, false, false, false]],
    [5, [true, true, true, true, true, false, false]],
    [6, [true, true, true, true, true, false, false]]
  ])('origem %i marca os dias úteis menos ela, e nunca o fim de semana', (origem, esperado) => {
    expect(marcacaoPadrao(origem)).toEqual(esperado);
  });
});

describe('AdminHorariosComponent', () => {
  let harness: RouterTestingHarness;
  let controle: HttpTestingController;

  async function abrir(): Promise<void> {
    sessionStorage.setItem('medvoice-sessao', JSON.stringify({ access_token: crypto.randomUUID(), usuario: ADMINISTRADOR }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/usuarios/:id/horarios', component: AdminHorariosComponent }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });
    controle = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin/usuarios/6/horarios');
  }

  async function abrirCom(grade: HorariosDoMedico = GRADE, dono: AdminUser = conta()): Promise<void> {
    await abrir();
    controle.expectOne(`${API}/admin/users/6`).flush(dono);
    controle.expectOne(req => req.method === 'GET' && req.url === HORARIOS).flush(grade);
    await harness.fixture.whenStable();
  }

  afterEach(() => {
    controle.verify();
    sessionStorage.clear();
  });

  function tela(): HTMLElement {
    return harness.routeNativeElement as HTMLElement;
  }

  function dia(indice: number): HTMLFieldSetElement {
    return tela().querySelectorAll<HTMLFieldSetElement>('.horarios__dia')[indice];
  }

  function horasDo(indice: number): string[][] {
    return Array.from(dia(indice).querySelectorAll('.horarios__turno')).map(linha => Array.from(linha.querySelectorAll<HTMLInputElement>('input[type="time"]')).map(campo => campo.value));
  }

  function campoDoTurno(indice: number, turno: number, lado: 'inicio' | 'fim'): HTMLInputElement {
    return dia(indice).querySelectorAll('.horarios__turno')[turno].querySelectorAll<HTMLInputElement>('input[type="time"]')[lado === 'inicio' ? 0 : 1];
  }

  async function digitar(campo: HTMLInputElement, valor: string): Promise<void> {
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
  }

  function duracao(): HTMLInputElement {
    return tela().querySelector<HTMLInputElement>('#horarios-duracao')!;
  }

  function adicionar(indice: number): HTMLButtonElement {
    return dia(indice).querySelector<HTMLButtonElement>('.horarios__adicionar')!;
  }

  async function clicar(botao: HTMLButtonElement): Promise<void> {
    botao.click();
    await harness.fixture.whenStable();
  }

  function salvarBotao(): HTMLButtonElement {
    return tela().querySelector<HTMLButtonElement>('.horarios__salvar')!;
  }

  function pedidoDeSalvar(): TestRequest {
    return controle.expectOne(req => req.method === 'PUT' && req.url === HORARIOS);
  }

  function texto(seletor: string): string | undefined {
    return tela().querySelector(seletor)?.textContent?.trim();
  }

  describe('carregar', () => {
    it('mostra o médico, a duração e os 7 dias com os turnos em HH:MM, sem os segundos do servidor', async () => {
      await abrirCom();

      expect(texto('.horarios__medico')).toBe('Dra. Fernanda Castro');
      expect(duracao().value).toBe('30');
      expect(Array.from(tela().querySelectorAll('.horarios__nome-do-dia')).map(l => l.textContent?.trim())).toEqual(['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']);
      expect(horasDo(0)).toEqual([['08:00', '12:00'], ['13:00', '17:00']]);
      expect(horasDo(1)).toEqual([['08:00', '12:00'], ['14:00', '18:30']]);
      expect(horasDo(2)).toEqual([]);
      expect(dia(2).querySelector('.horarios__sem-turno')?.textContent?.trim()).toBe('Sem atendimento.');
      expect(dia(0).querySelector('.horarios__sem-turno')).toBeNull();
    });

    it('cada campo e cada Remover têm um nome único para o leitor de tela', async () => {
      await abrirCom();
      const segundoDeTerca = dia(1).querySelectorAll('.horarios__turno')[1];
      const rotulos = Array.from(segundoDeTerca.querySelectorAll('label')).map(l => l.textContent?.trim());

      expect(rotulos).toEqual(['Início do turno 2 de terça', 'Fim do turno 2 de terça']);
      expect(segundoDeTerca.querySelector('.horarios__remover')?.textContent?.trim()).toBe('Remover turno 2 de terça');
      const campos = Array.from(tela().querySelectorAll<HTMLInputElement>('input[type="time"]'));
      expect(new Set(campos.map(c => c.id)).size).toBe(campos.length);
      expect(campos.every(c => tela().querySelector(`label[for="${c.id}"]`) !== null)).toBe(true);
    });

    it('conta que não é de médico não abre a grade nem pede os horários', async () => {
      await abrir();
      controle.expectOne(`${API}/admin/users/6`).flush(conta({ role: 'recepcionista', crm: null, specialty: null }));
      await harness.fixture.whenStable();

      controle.expectNone(HORARIOS);
      expect(texto('.horarios__fora')).toBe('Só a conta de médico tem horários de atendimento.');
      expect(tela().querySelector('form')).toBeNull();
    });

    it('409 do servidor nos horários também mostra que só médico tem grade', async () => {
      await abrir();
      controle.expectOne(`${API}/admin/users/6`).flush(conta());
      controle.expectOne(HORARIOS).flush({ detail: 'Só a conta de médico tem horários de atendimento.' }, { status: 409, statusText: 'Conflict' });
      await harness.fixture.whenStable();

      expect(texto('.horarios__fora')).toBe('Só a conta de médico tem horários de atendimento.');
    });

    it('conta inexistente diz que não foi encontrada, e Tentar novamente pede de novo', async () => {
      await abrir();
      controle.expectOne(`${API}/admin/users/6`).flush({ detail: 'Usuário não encontrado.' }, { status: 404, statusText: 'Not Found' });
      await harness.fixture.whenStable();

      expect(texto('.mv-estado h3')).toBe('Conta não encontrada.');
      await clicar(tela().querySelector<HTMLButtonElement>('.mv-estado button')!);
      controle.expectOne(`${API}/admin/users/6`).flush(conta());
      controle.expectOne(HORARIOS).flush(GRADE);
      await harness.fixture.whenStable();
      expect(horasDo(0).length).toBe(2);
    });

    it('outra falha ao carregar dá a mensagem genérica', async () => {
      await abrir();
      controle.expectOne(`${API}/admin/users/6`).flush(conta());
      controle.expectOne(HORARIOS).flush(null, { status: 500, statusText: 'Server Error' });
      await harness.fixture.whenStable();

      expect(texto('.mv-estado h3')).toBe('Não foi possível carregar os horários.');
    });
  });

  describe('turnos', () => {
    it('Adicionar turno num dia vazio põe 08:00–12:00, e o seguinte começa no fim do último, com 4 h', async () => {
      await abrirCom();
      await clicar(adicionar(2));
      await clicar(adicionar(2));

      expect(horasDo(2)).toEqual([['08:00', '12:00'], ['12:00', '16:00']]);
      expect(dia(2).querySelector('.horarios__sem-turno')).toBeNull();
    });

    it('o turno novo para em 23:59, e o dia que já termina em 23:59 não aceita outro', async () => {
      await abrirCom({ duracao_consulta_min: 30, janelas: [{ dia_semana: 4, hora_inicio: '21:00:00', hora_fim: '22:00:00' }] });
      await clicar(adicionar(4));

      expect(horasDo(4)).toEqual([['21:00', '22:00'], ['22:00', '23:59']]);
      expect(adicionar(4).disabled).toBe(true);
      await clicar(adicionar(4));
      expect(horasDo(4).length).toBe(2);
      expect(adicionar(3).disabled).toBe(false);
    });

    it('com o fim do último turno apagado, não há como sugerir o próximo', async () => {
      await abrirCom();
      await digitar(campoDoTurno(0, 1, 'fim'), '');

      expect(adicionar(0).disabled).toBe(true);
    });

    it('Remover tira só aquele turno', async () => {
      await abrirCom();
      await clicar(dia(0).querySelectorAll<HTMLButtonElement>('.horarios__remover')[0]);

      expect(horasDo(0)).toEqual([['13:00', '17:00']]);
      expect(horasDo(1).length).toBe(2);
    });

    it('turno menor que a duração ganha o aviso, ligado aos dois campos, e o resumo conta', async () => {
      await abrirCom();
      await digitar(campoDoTurno(0, 0, 'fim'), '08:29');

      const aviso = dia(0).querySelector('.horarios__aviso-turno');
      expect(aviso?.textContent?.trim()).toBe('Este turno é menor que a duração da consulta e não gera nenhum horário.');
      expect(campoDoTurno(0, 0, 'inicio').getAttribute('aria-describedby')).toBe(aviso?.id);
      expect(campoDoTurno(0, 0, 'fim').getAttribute('aria-describedby')).toBe(aviso?.id);
      expect(campoDoTurno(0, 1, 'fim').getAttribute('aria-describedby')).toBeNull();
      expect(texto('.horarios__resumo-curtos')).toBe('Um turno é menor que a duração da consulta e não gera horário.');
    });

    it('turno do tamanho exato da duração gera um horário e não tem aviso', async () => {
      await abrirCom();
      await digitar(campoDoTurno(0, 0, 'fim'), '08:30');

      expect(tela().querySelector('.horarios__aviso-turno')).toBeNull();
      expect(tela().querySelector('.horarios__resumo-curtos')).toBeNull();
    });

    it('o aviso segue a duração: conta no plural e some enquanto a duração é inválida', async () => {
      await abrirCom();
      await digitar(duracao(), '200');
      expect(tela().querySelectorAll('.horarios__aviso-turno').length).toBe(0);

      await digitar(campoDoTurno(0, 0, 'fim'), '11:00');
      await digitar(campoDoTurno(0, 1, 'fim'), '16:00');
      expect(tela().querySelectorAll('.horarios__aviso-turno').length).toBe(2);
      expect(texto('.horarios__resumo-curtos')).toBe('2 turnos são menores que a duração da consulta e não geram horário.');

      await digitar(duracao(), '241');
      expect(tela().querySelectorAll('.horarios__aviso-turno').length).toBe(0);
    });
  });

  describe('salvar', () => {
    it('manda a grade inteira em HH:MM, com o dia de cada turno, e mostra a resposta', async () => {
      await abrirCom();
      await digitar(duracao(), '45');
      await clicar(adicionar(5));
      await clicar(salvarBotao());
      const pedido = pedidoDeSalvar();

      expect(pedido.request.body).toEqual({
        duracao_consulta_min: 45,
        janelas: [
          { dia_semana: 0, hora_inicio: '08:00', hora_fim: '12:00' },
          { dia_semana: 0, hora_inicio: '13:00', hora_fim: '17:00' },
          { dia_semana: 1, hora_inicio: '08:00', hora_fim: '12:00' },
          { dia_semana: 1, hora_inicio: '14:00', hora_fim: '18:30' },
          { dia_semana: 5, hora_inicio: '08:00', hora_fim: '12:00' }
        ]
      });
      pedido.flush({ duracao_consulta_min: 45, janelas: [{ dia_semana: 5, hora_inicio: '08:00:00', hora_fim: '12:00:00' }] });
      await harness.fixture.whenStable();

      expect(texto('.horarios__salvo')).toBe('Horários salvos.');
      expect(horasDo(0)).toEqual([]);
      expect(horasDo(5)).toEqual([['08:00', '12:00']]);
    });

    it('a grade vazia vale: avisa que o médico fica sem horário e salva a lista vazia', async () => {
      await abrirCom({ duracao_consulta_min: 30, janelas: [{ dia_semana: 2, hora_inicio: '08:00:00', hora_fim: '12:00:00' }] });
      expect(tela().querySelector('.horarios__vazia')).toBeNull();

      await clicar(dia(2).querySelector<HTMLButtonElement>('.horarios__remover')!);
      expect(texto('.horarios__vazia')).toBe('Sem nenhum turno, o médico fica sem horário livre na agenda.');
      await clicar(salvarBotao());
      const pedido = pedidoDeSalvar();

      expect(pedido.request.body).toEqual({ duracao_consulta_min: 30, janelas: [] });
      pedido.flush({ duracao_consulta_min: 30, janelas: [] });
    });

    it('mexer depois de salvar tira o "Horários salvos."', async () => {
      await abrirCom();
      await clicar(salvarBotao());
      pedidoDeSalvar().flush(GRADE);
      await harness.fixture.whenStable();
      expect(texto('.horarios__salvo')).toBe('Horários salvos.');

      await digitar(campoDoTurno(0, 0, 'inicio'), '07:00');
      expect(tela().querySelector('.horarios__salvo')).toBeNull();
    });

    it.each(['9', '241', '30.5', ''])('duração "%s" marca o campo e não envia', async valor => {
      await abrirCom();
      await digitar(duracao(), valor);
      await clicar(salvarBotao());

      controle.expectNone(HORARIOS);
      expect(duracao().classList).toContain('is-invalid');
      expect(duracao().getAttribute('aria-invalid')).toBe('true');
    });

    it.each(['10', '240'])('duração %s é aceita', async valor => {
      await abrirCom();
      await digitar(duracao(), valor);

      expect(duracao().classList).not.toContain('is-invalid');
      await clicar(salvarBotao());
      expect(pedidoDeSalvar().request.body.duracao_consulta_min).toBe(Number(valor));
    });

    it('turno sem hora não envia e pede para preencher', async () => {
      await abrirCom();
      await digitar(campoDoTurno(1, 0, 'inicio'), '');
      expect(tela().querySelector('.horarios__turno-incompleto')).toBeNull();

      await clicar(salvarBotao());

      controle.expectNone(HORARIOS);
      expect(dia(1).querySelector('.horarios__turno-incompleto')?.textContent?.trim()).toBe('Preencha o início e o fim do turno.');
      expect(campoDoTurno(1, 0, 'inicio').classList).toContain('is-invalid');
      expect(campoDoTurno(1, 0, 'fim').classList).not.toContain('is-invalid');
    });

    it('enquanto salva, o botão diz Salvando..., os dias travam e um segundo envio não sai', async () => {
      await abrirCom();
      await clicar(salvarBotao());

      expect(salvarBotao().textContent?.trim()).toBe('Salvando...');
      expect(salvarBotao().disabled).toBe(true);
      expect(dia(0).disabled).toBe(true);
      expect(duracao().disabled).toBe(true);
      tela().querySelector('form')!.dispatchEvent(new Event('submit'));
      pedidoDeSalvar().flush(GRADE);
      await harness.fixture.whenStable();
      expect(salvarBotao().textContent?.trim()).toBe('Salvar horários');
    });

    it.each([
      [400, { detail: 'Os horários de segunda se sobrepõem.' }, 'Os horários de segunda se sobrepõem.'],
      [409, { detail: 'Só a conta de médico tem horários de atendimento.' }, 'Só a conta de médico tem horários de atendimento.'],
      [422, { detail: [{ loc: ['body', 'duracao_consulta_min'], msg: 'x', type: 'less_than_equal' }] }, 'O servidor não aceitou a duração da consulta (10 a 240 minutos). Confira e tente de novo.'],
      [422, { detail: [{ loc: ['body', 'janelas', 0, 'hora_inicio'], msg: 'x', type: 'time_parsing' }] }, 'Algum dado não foi aceito pelo servidor. Confira os horários e tente de novo.'],
      [404, { detail: 'Usuário não encontrado.' }, 'Esta conta não existe mais.'],
      [500, null, 'Não foi possível salvar os horários agora. Tente novamente.']
    ])('%i do servidor mostra "%s"', async (status, corpo, mensagem) => {
      await abrirCom();
      await clicar(salvarBotao());
      pedidoDeSalvar().flush(corpo, { status, statusText: 'Erro' });
      await harness.fixture.whenStable();

      expect(texto('.horarios__erro[role="alert"]')).toBe(mensagem);
      expect(salvarBotao().disabled).toBe(false);
      expect(horasDo(0).length).toBe(2);
    });

    it('sem conexão mostra a mensagem de rede', async () => {
      await abrirCom();
      await clicar(salvarBotao());
      pedidoDeSalvar().error(new ProgressEvent('error'), { status: 0, statusText: '' });
      await harness.fixture.whenStable();

      expect(texto('.horarios__erro')).toBe('Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.');
    });
  });

  describe('replicar', () => {
    const SEGUNDA = [['08:00', '12:00'], ['13:00', '17:00']];
    const TERCA = [['08:00', '12:00'], ['14:00', '18:30']];

    function replicar(indice: number): HTMLButtonElement {
      return dia(indice).querySelector<HTMLButtonElement>('.horarios__replicar')!;
    }

    function grupo(): HTMLElement | null {
      return tela().querySelector<HTMLElement>('.horarios__copia');
    }

    function caixas(): [string, boolean][] {
      return Array.from(grupo()!.querySelectorAll('label')).map(rotulo => [rotulo.textContent!.trim(), rotulo.querySelector<HTMLInputElement>('input')!.checked]);
    }

    function caixa(nome: string): HTMLInputElement {
      return Array.from(grupo()!.querySelectorAll('label')).find(rotulo => rotulo.textContent!.trim() === nome)!.querySelector<HTMLInputElement>('input')!;
    }

    async function alternar(nome: string): Promise<void> {
      caixa(nome).click();
      await harness.fixture.whenStable();
    }

    function aplicarBotao(): HTMLButtonElement {
      return grupo()!.querySelector<HTMLButtonElement>('.horarios__copia-aplicar')!;
    }

    function cancelarBotao(): HTMLButtonElement {
      return grupo()!.querySelector<HTMLButtonElement>('.horarios__copia-cancelar')!;
    }

    function aviso(): HTMLElement | null {
      return tela().querySelector<HTMLElement>('.horarios__copiados');
    }

    it('Replicar tem nome próprio e abre no cartão o grupo dos outros 6 dias, com os dias úteis marcados', async () => {
      await abrirCom();
      expect(replicar(0).textContent?.trim()).toBe('Replicar os turnos de segunda');
      expect(replicar(0).getAttribute('aria-expanded')).toBe('false');

      await clicar(replicar(0));

      expect(dia(0).contains(grupo())).toBe(true);
      expect(grupo()!.getAttribute('role')).toBe('group');
      expect(tela().querySelector(`#${grupo()!.getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe('Copiar os turnos de segunda para:');
      expect(replicar(0).getAttribute('aria-expanded')).toBe('true');
      expect(replicar(0).getAttribute('aria-controls')).toBe(grupo()!.id);
      expect(caixas()).toEqual([['Terça', true], ['Quarta', true], ['Quinta', true], ['Sexta', true], ['Sábado', false], ['Domingo', false]]);
      expect(aplicarBotao().textContent?.trim()).toBe('Aplicar');
      expect(cancelarBotao().textContent?.trim()).toBe('Cancelar');
    });

    it('com a origem na terça, a segunda vem marcada e a terça fica fora da lista', async () => {
      await abrirCom();
      await clicar(replicar(1));

      expect(caixas()).toEqual([['Segunda', true], ['Quarta', true], ['Quinta', true], ['Sexta', true], ['Sábado', false], ['Domingo', false]]);
    });

    it('com a origem no sábado, os 5 dias úteis vêm marcados e o domingo não', async () => {
      await abrirCom({ duracao_consulta_min: 30, janelas: [{ dia_semana: 5, hora_inicio: '08:00:00', hora_fim: '12:00:00' }] });
      await clicar(replicar(5));

      expect(caixas()).toEqual([['Segunda', true], ['Terça', true], ['Quarta', true], ['Quinta', true], ['Sexta', true], ['Domingo', false]]);
    });

    it('só uma lista fica aberta: abrir outro dia fecha a anterior e refaz a marcação', async () => {
      await abrirCom();
      await clicar(replicar(0));
      await alternar('Quarta');
      await clicar(replicar(1));

      expect(tela().querySelectorAll('.horarios__copia').length).toBe(1);
      expect(dia(1).contains(grupo())).toBe(true);
      expect(replicar(0).getAttribute('aria-expanded')).toBe('false');
      expect(caixa('Quarta').checked).toBe(true);
    });

    it('Aplicar troca os turnos dos dias marcados pela cópia da origem, sem somar, e deixa o resto igual', async () => {
      await abrirCom();
      await clicar(replicar(0));
      await clicar(aplicarBotao());

      expect(horasDo(0)).toEqual(SEGUNDA);
      expect(horasDo(1)).toEqual(SEGUNDA);
      expect(horasDo(2)).toEqual(SEGUNDA);
      expect(horasDo(3)).toEqual(SEGUNDA);
      expect(horasDo(4)).toEqual(SEGUNDA);
      expect(horasDo(5)).toEqual([]);
      expect(horasDo(6)).toEqual([]);
      expect(grupo()).toBeNull();
      expect(replicar(0).getAttribute('aria-expanded')).toBe('false');
    });

    it('a cópia tem ids novos: editar uma cópia não muda a origem nem as outras cópias', async () => {
      await abrirCom();
      await clicar(replicar(0));
      await clicar(aplicarBotao());
      const campos = Array.from(tela().querySelectorAll<HTMLInputElement>('input[type="time"]'));
      expect(new Set(campos.map(c => c.id)).size).toBe(campos.length);

      await digitar(campoDoTurno(2, 0, 'fim'), '11:00');
      await digitar(campoDoTurno(1, 1, 'inicio'), '13:30');

      expect(horasDo(0)).toEqual(SEGUNDA);
      expect(horasDo(1)).toEqual([['08:00', '12:00'], ['13:30', '17:00']]);
      expect(horasDo(2)).toEqual([['08:00', '11:00'], ['13:00', '17:00']]);
      expect(horasDo(3)).toEqual(SEGUNDA);
    });

    it('os dias desmarcados não mudam, e um fim de semana marcado recebe a cópia', async () => {
      await abrirCom();
      await clicar(replicar(0));
      await alternar('Terça');
      await alternar('Quarta');
      await alternar('Sexta');
      await alternar('Sábado');
      await clicar(aplicarBotao());

      expect(horasDo(1)).toEqual(TERCA);
      expect(horasDo(2)).toEqual([]);
      expect(horasDo(3)).toEqual(SEGUNDA);
      expect(horasDo(4)).toEqual([]);
      expect(horasDo(5)).toEqual(SEGUNDA);
      expect(horasDo(6)).toEqual([]);
    });

    it.each([
      [['Quarta', 'Quinta', 'Sexta'], 'Turnos de segunda copiados para terça. Salve para gravar.'],
      [['Quinta', 'Sexta', 'Sábado'], 'Turnos de segunda copiados para terça, quarta e sábado. Salve para gravar.'],
      [['Terça', 'Quinta', 'Sexta'], 'Turnos de segunda copiados para quarta. Salve para gravar.'],
      [['Quarta', 'Quinta', 'Domingo'], 'Turnos de segunda copiados para terça, sexta e domingo. Salve para gravar.'],
      [['Quinta', 'Sexta'], 'Turnos de segunda copiados para terça e quarta. Salve para gravar.'],
      [[], 'Turnos de segunda copiados para terça, quarta, quinta e sexta. Salve para gravar.']
    ])('alternando %j, o aviso diz "%s"', async (alternados, esperado) => {
      await abrirCom();
      await clicar(replicar(0));
      for (const nome of alternados) await alternar(nome);
      await clicar(aplicarBotao());

      expect(aviso()?.textContent?.trim()).toBe(esperado);
      expect(aviso()?.getAttribute('role')).toBe('status');
      expect(dia(0).contains(aviso())).toBe(true);
      controle.expectNone(HORARIOS);
    });

    it('o aviso some na próxima mudança, e o aplicar tira o "Horários salvos."', async () => {
      await abrirCom();
      await clicar(salvarBotao());
      pedidoDeSalvar().flush(GRADE);
      await harness.fixture.whenStable();
      expect(texto('.horarios__salvo')).toBe('Horários salvos.');

      await clicar(replicar(0));
      await clicar(aplicarBotao());
      expect(tela().querySelector('.horarios__salvo')).toBeNull();
      expect(aviso()).not.toBeNull();

      await digitar(campoDoTurno(3, 0, 'inicio'), '07:00');
      expect(aviso()).toBeNull();

      await clicar(replicar(0));
      await clicar(aplicarBotao());
      await digitar(duracao(), '40');
      expect(aviso()).toBeNull();
    });

    it('Replicar fica desabilitado no dia sem turno e no dia com hora vazia, e não abre', async () => {
      await abrirCom();
      expect(replicar(2).disabled).toBe(true);
      expect(replicar(0).disabled).toBe(false);

      await digitar(campoDoTurno(1, 1, 'fim'), '');
      expect(replicar(1).disabled).toBe(true);
      await clicar(replicar(1));
      await clicar(replicar(2));
      expect(grupo()).toBeNull();

      await digitar(campoDoTurno(1, 1, 'fim'), '18:30');
      expect(replicar(1).disabled).toBe(false);
    });

    it('Replicar fica desabilitado durante o envio', async () => {
      await abrirCom();
      await clicar(salvarBotao());

      expect(replicar(0).disabled).toBe(true);
      pedidoDeSalvar().flush(GRADE);
      await harness.fixture.whenStable();
      expect(replicar(0).disabled).toBe(false);
    });

    it('Aplicar fica desabilitado sem nenhum dia marcado e não muda nada', async () => {
      await abrirCom();
      await clicar(replicar(0));
      for (const nome of ['Terça', 'Quarta', 'Quinta', 'Sexta']) await alternar(nome);

      expect(aplicarBotao().disabled).toBe(true);
      await clicar(aplicarBotao());
      expect(grupo()).not.toBeNull();
      expect(horasDo(1)).toEqual(TERCA);

      await alternar('Domingo');
      expect(aplicarBotao().disabled).toBe(false);
    });

    it('Aplicar fica desabilitado quando a origem deixa de valer com a lista aberta', async () => {
      await abrirCom();
      await clicar(replicar(0));
      await digitar(campoDoTurno(0, 0, 'inicio'), '');

      expect(aplicarBotao().disabled).toBe(true);
      await clicar(aplicarBotao());
      expect(horasDo(1)).toEqual(TERCA);

      await digitar(campoDoTurno(0, 0, 'inicio'), '08:00');
      expect(aplicarBotao().disabled).toBe(false);
      await clicar(dia(0).querySelectorAll<HTMLButtonElement>('.horarios__remover')[0]);
      await clicar(dia(0).querySelectorAll<HTMLButtonElement>('.horarios__remover')[0]);
      expect(aplicarBotao().disabled).toBe(true);
    });

    it('o foco vai ao grupo ao abrir e volta ao Replicar ao aplicar', async () => {
      await abrirCom();
      await clicar(replicar(0));
      expect(document.activeElement).toBe(grupo());

      await clicar(aplicarBotao());
      expect(document.activeElement).toBe(replicar(0));
    });

    it('Cancelar fecha sem mudar nada e devolve o foco ao Replicar', async () => {
      await abrirCom();
      await clicar(replicar(0));
      await alternar('Sábado');
      await clicar(cancelarBotao());

      expect(grupo()).toBeNull();
      expect(document.activeElement).toBe(replicar(0));
      expect(horasDo(1)).toEqual(TERCA);
      expect(horasDo(5)).toEqual([]);
      expect(aviso()).toBeNull();
    });

    it('Esc dentro do grupo cancela e devolve o foco ao Replicar', async () => {
      await abrirCom();
      await clicar(replicar(0));
      caixa('Quarta').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await harness.fixture.whenStable();

      expect(grupo()).toBeNull();
      expect(document.activeElement).toBe(replicar(0));
      expect(horasDo(2)).toEqual([]);
    });

    it('o salvar depois do replicar manda as janelas de todos os dias', async () => {
      await abrirCom();
      await clicar(replicar(0));
      await alternar('Sábado');
      await clicar(aplicarBotao());
      await digitar(campoDoTurno(4, 1, 'fim'), '16:00');
      await clicar(salvarBotao());
      const pedido = pedidoDeSalvar();

      const janela = (dia: number, inicio: string, fim: string) => ({ dia_semana: dia, hora_inicio: inicio, hora_fim: fim });
      expect(pedido.request.body).toEqual({
        duracao_consulta_min: 30,
        janelas: [
          ...[0, 1, 2, 3].flatMap(d => [janela(d, '08:00', '12:00'), janela(d, '13:00', '17:00')]),
          janela(4, '08:00', '12:00'), janela(4, '13:00', '16:00'),
          janela(5, '08:00', '12:00'), janela(5, '13:00', '17:00')
        ]
      });
      expect(aviso()).toBeNull();
      pedido.flush(GRADE);
      await harness.fixture.whenStable();
    });
  });
});
