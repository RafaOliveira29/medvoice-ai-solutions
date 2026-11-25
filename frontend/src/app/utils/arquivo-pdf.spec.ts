import { HttpErrorResponse } from '@angular/common/http';
import {
  MENSAGEM_NAO_E_PDF,
  MENSAGEM_PDF_GRANDE,
  TAMANHO_MAXIMO_PDF,
  formularioDoLaudoImportado,
  formularioDoResultado,
  mensagemDoEnvio,
  tamanhoLegivel,
  validarArquivoPdf
} from './arquivo-pdf';

function arquivo(nome: string, tipo: string, tamanho = 10): File {
  const pdf = new File(['%PDF-1.4'], nome, { type: tipo });
  Object.defineProperty(pdf, 'size', { value: tamanho });
  return pdf;
}

describe('arquivo-pdf', () => {
  it('aceita pelo tipo ou pela extensão', () => {
    expect(validarArquivoPdf(arquivo('exame.pdf', 'application/pdf'))).toBeNull();
    expect(validarArquivoPdf(arquivo('EXAME.PDF', ''))).toBeNull();
    expect(validarArquivoPdf(arquivo('laudo', 'application/pdf'))).toBeNull();
  });

  it('recusa o que não parece PDF', () => {
    expect(validarArquivoPdf(arquivo('foto.png', 'image/png'))).toBe(MENSAGEM_NAO_E_PDF);
  });

  it('recusa acima de 10 MB e aceita exatamente 10 MB', () => {
    expect(validarArquivoPdf(arquivo('a.pdf', 'application/pdf', TAMANHO_MAXIMO_PDF))).toBeNull();
    expect(validarArquivoPdf(arquivo('a.pdf', 'application/pdf', TAMANHO_MAXIMO_PDF + 1))).toBe(MENSAGEM_PDF_GRANDE);
  });

  it('monta o multipart com file, titulo aparado e o exame do pedido', () => {
    const pdf = arquivo('hemograma.pdf', 'application/pdf');
    const formulario = formularioDoResultado({ arquivo: pdf, titulo: '  Hemograma  ', examRequestItemId: 7 });

    expect((formulario.get('file') as File).name).toBe('hemograma.pdf');
    expect(formulario.get('titulo')).toBe('Hemograma');
    expect(formulario.get('exam_request_item_id')).toBe('7');
  });

  it('sem título e sem exame, manda só o arquivo', () => {
    const formulario = formularioDoResultado({ arquivo: arquivo('a.pdf', 'application/pdf'), titulo: '   ', examRequestItemId: null });

    expect(formulario.has('titulo')).toBe(false);
    expect(formulario.has('exam_request_item_id')).toBe(false);
  });

  it('monta o multipart do laudo importado com o PDF e os campos, sem o médico externo vazio', () => {
    const pdf = arquivo('eco.pdf', 'application/pdf');
    const completo = formularioDoLaudoImportado({
      titulo: 'Eco', clinica_origem: 'Clínica X', medico_externo: 'Dr. Y', data_documento: '2019-03-15', arquivo: pdf
    });
    const semMedico = formularioDoLaudoImportado({ titulo: 'Eco', clinica_origem: 'Clínica X', data_documento: '2019-03-15', arquivo: pdf });

    expect((completo.get('file') as File).name).toBe('eco.pdf');
    expect([completo.get('titulo'), completo.get('clinica_origem'), completo.get('medico_externo'), completo.get('data_documento')])
      .toEqual(['Eco', 'Clínica X', 'Dr. Y', '2019-03-15']);
    expect(semMedico.has('medico_externo')).toBe(false);
    expect(completo.has('laudo')).toBe(false);
  });

  it('mostra o detail do 400 e do 413 e tem texto próprio para a falta de conexão', () => {
    const erro = (status: number, corpo: unknown = null) => new HttpErrorResponse({ status, error: corpo });

    expect(mensagemDoEnvio(erro(400, { detail: 'O arquivo não é um PDF válido' }))).toBe('O arquivo não é um PDF válido');
    expect(mensagemDoEnvio(erro(413))).toBe(MENSAGEM_PDF_GRANDE);
    expect(mensagemDoEnvio(erro(0))).toContain('Não foi possível conectar');
    expect(mensagemDoEnvio(erro(500))).toContain('Tente novamente');
  });

  it('escreve o tamanho em KB ou MB', () => {
    expect(tamanhoLegivel(200)).toBe('1 KB');
    expect(tamanhoLegivel(150 * 1024)).toBe('150 KB');
    expect(tamanhoLegivel(2.5 * 1024 * 1024)).toBe('2,5 MB');
  });
});
