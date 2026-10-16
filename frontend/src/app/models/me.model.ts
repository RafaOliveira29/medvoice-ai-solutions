export interface MeuCadastro {
  name: string | null;
  email: string | null;
  age: number | null;
  gender: string | null;
  phone: string | null;
  observations: string | null;
}

export type AtualizacaoDoCadastro = Partial<Pick<MeuCadastro, 'age' | 'gender' | 'phone' | 'observations'>>;

export interface MinhaConsulta {
  id: number;
  data: string | null;
  liberado_em: string;
  laudo: string | null;
  medico_nome: string;
}
