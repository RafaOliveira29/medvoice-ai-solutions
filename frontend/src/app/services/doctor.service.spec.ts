import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DoctorService } from './doctor.service';
import { Medico } from '../models/doctor.model';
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
      { id: 3, name: 'Dra. Helena Martins', specialty: 'clinica_geral' },
      { id: 4, name: 'Dr. Paulo Lima', specialty: 'cardiologia' }
    ];
    let recebidos: Medico[] | undefined;

    service.listar().subscribe(lista => (recebidos = lista));
    const pedido = controle.expectOne(`${environment.apiUrl}/doctors`);
    pedido.flush(medicos);

    expect(pedido.request.method).toBe('GET');
    expect(recebidos).toEqual(medicos);
  });
});
