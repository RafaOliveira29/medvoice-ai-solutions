import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PerfilService } from './perfil.service';
import { AtualizacaoDoPerfil, Perfil } from '../models/perfil.model';
import { environment } from '../../environments/environment';

const API = environment.apiUrl;

const PERFIL: Perfil = { id: 3, name: 'Carla Souza', email: 'carla@exemplo.test', phone: null, role: 'recepcionista', specialty: null, specialty_nome: null, crm: null };

describe('PerfilService', () => {
  let service: PerfilService;
  let controle: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(PerfilService);
    controle = TestBed.inject(HttpTestingController);
  });

  afterEach(() => controle.verify());

  it('lê o perfil da sessão sem id na URL', () => {
    let lido: Perfil | undefined;
    service.meuPerfil().subscribe(perfil => (lido = perfil));

    const pedido = controle.expectOne(`${API}/perfil`);
    expect(pedido.request.method).toBe('GET');
    pedido.flush(PERFIL);

    expect(lido).toEqual(PERFIL);
  });

  it('grava o perfil com PUT e o corpo como veio', () => {
    const dados: AtualizacaoDoPerfil = { name: 'Carla Souza Lima', email: 'carla@exemplo.test', phone: '19988887777' };
    service.atualizar(dados).subscribe();

    const pedido = controle.expectOne(`${API}/perfil`);
    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual(dados);
    pedido.flush({ ...PERFIL, name: 'Carla Souza Lima', phone: '19988887777' });
  });
});
