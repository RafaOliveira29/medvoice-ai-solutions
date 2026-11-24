import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DoctorService } from './doctor.service';
import { HorarioLivre, Medico } from '../models/doctor.model';
import { environment } from '../../environments/environment';

describe('DoctorService', () => {
  let controle: HttpTestingController;
  let service: DoctorService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    controle = TestBed.inject(HttpTestingController);
    service = TestBed.inject(DoctorService);
  });

  afterEach(() => controle.verify());

  it('lista os médicos em /doctors com os nomes da tabela de usuários', () => {
    const medicos: Medico[] = [
      { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral', specialty_nome: 'Clínica Geral' },
      { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia', specialty_nome: 'Cardiologia' }
    ];
    let recebidos: Medico[] | undefined;

    service.listar().subscribe(lista => (recebidos = lista));
    const pedido = controle.expectOne(`${environment.apiUrl}/doctors`);
    pedido.flush(medicos);

    expect(pedido.request.method).toBe('GET');
    expect(recebidos).toEqual(medicos);
  });

  it('lê os horários livres de um médico num dia em /doctors/{id}/free-slots', () => {
    const horarios: HorarioLivre[] = [{ inicio: '2026-11-06T17:30:00+00:00', fim: '2026-11-06T18:00:00+00:00' }];
    let recebidos: HorarioLivre[] | undefined;

    service.horariosLivres(3, '2026-11-06').subscribe(lista => (recebidos = lista));
    const pedido = controle.expectOne(req => req.url === `${environment.apiUrl}/doctors/3/free-slots`);
    pedido.flush(horarios);

    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.params.get('data')).toBe('2026-11-06');
    expect(recebidos).toEqual(horarios);
  });
});
