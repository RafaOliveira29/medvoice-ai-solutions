import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseService } from './base.service';
import { AdminUser, AlteracaoDeConta, FiltroDeContas, HorariosDoMedico, LinkDeSenha, NovaConta, Painel } from '../models/admin.model';
import { EspecialidadeCadastrada, NomeDaEspecialidade } from '../models/specialty.model';

@Injectable({
  providedIn: 'root'
})
export class AdminService extends BaseService {
  constructor(http: HttpClient) {
    super(http);
  }

  painel(): Observable<Painel> {
    return this.http.get<Painel>(`${this.apiUrl}/admin/painel`);
  }

  listarContas(filtro: FiltroDeContas): Observable<AdminUser[]> {
    let params = new HttpParams();
    if (filtro.role !== null) params = params.set('role', filtro.role);
    if (filtro.ativo !== null) params = params.set('ativo', String(filtro.ativo));
    return this.http.get<AdminUser[]>(`${this.apiUrl}/admin/users`, { params });
  }

  verConta(id: number): Observable<AdminUser> {
    return this.http.get<AdminUser>(`${this.apiUrl}/admin/users/${id}`);
  }

  criarConta(conta: NovaConta): Observable<AdminUser> {
    return this.http.post<AdminUser>(`${this.apiUrl}/admin/users`, conta);
  }

  editarConta(id: number, alteracao: AlteracaoDeConta): Observable<AdminUser> {
    return this.http.put<AdminUser>(`${this.apiUrl}/admin/users/${id}`, alteracao);
  }

  inativar(id: number): Observable<AdminUser> {
    return this.http.post<AdminUser>(`${this.apiUrl}/admin/users/${id}/inativar`, {});
  }

  ativar(id: number): Observable<AdminUser> {
    return this.http.post<AdminUser>(`${this.apiUrl}/admin/users/${id}/ativar`, {});
  }

  excluir(id: number, confirmacao: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/users/${id}`, { params: new HttpParams().set('confirmacao', confirmacao) });
  }

  gerarLinkDeSenha(id: number): Observable<LinkDeSenha> {
    return this.http.post<LinkDeSenha>(`${this.apiUrl}/admin/users/${id}/link-de-senha`, {});
  }

  verHorarios(id: number): Observable<HorariosDoMedico> {
    return this.http.get<HorariosDoMedico>(`${this.apiUrl}/admin/users/${id}/horarios`);
  }

  // o GET devolve as horas com segundos, e o PUT recusa segundos
  definirHorarios(id: number, horarios: HorariosDoMedico): Observable<HorariosDoMedico> {
    const janelas = horarios.janelas.map(janela => ({ ...janela, hora_inicio: janela.hora_inicio.slice(0, 5), hora_fim: janela.hora_fim.slice(0, 5) }));
    return this.http.put<HorariosDoMedico>(`${this.apiUrl}/admin/users/${id}/horarios`, { ...horarios, janelas });
  }

  listarEspecialidades(): Observable<EspecialidadeCadastrada[]> {
    return this.http.get<EspecialidadeCadastrada[]>(`${this.apiUrl}/admin/especialidades`);
  }

  criarEspecialidade(nome: NomeDaEspecialidade): Observable<EspecialidadeCadastrada> {
    return this.http.post<EspecialidadeCadastrada>(`${this.apiUrl}/admin/especialidades`, nome);
  }

  renomearEspecialidade(code: string, nome: NomeDaEspecialidade): Observable<EspecialidadeCadastrada> {
    return this.http.put<EspecialidadeCadastrada>(`${this.apiUrl}/admin/especialidades/${encodeURIComponent(code)}`, nome);
  }

  inativarEspecialidade(code: string): Observable<EspecialidadeCadastrada> {
    return this.http.post<EspecialidadeCadastrada>(`${this.apiUrl}/admin/especialidades/${encodeURIComponent(code)}/inativar`, {});
  }

  ativarEspecialidade(code: string): Observable<EspecialidadeCadastrada> {
    return this.http.post<EspecialidadeCadastrada>(`${this.apiUrl}/admin/especialidades/${encodeURIComponent(code)}/ativar`, {});
  }

  excluirEspecialidade(code: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/admin/especialidades/${encodeURIComponent(code)}`);
  }
}
