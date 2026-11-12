import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { AbrirPdfService, TEMPO_ATE_REVOGAR_MS } from './abrir-pdf.service';

interface JanelaFalsa {
  opener: unknown;
  closed: boolean;
  location: { href: string };
  document: Document;
  close: ReturnType<typeof vi.fn>;
}

function janelaFalsa(): JanelaFalsa {
  return {
    opener: window,
    closed: false,
    location: { href: '' },
    document: document.implementation.createHTMLDocument(''),
    close: vi.fn()
  };
}

describe('AbrirPdfService', () => {
  let servico: AbrirPdfService;
  let criar: ReturnType<typeof vi.fn>;
  let revogar: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    criar = vi.fn(() => 'blob:resultado');
    revogar = vi.fn();
    Object.assign(URL, { createObjectURL: criar, revokeObjectURL: revogar });
    servico = TestBed.inject(AbrirPdfService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('abre a janela no clique, antes da resposta, e a leva ao PDF quando ele chega', () => {
    const janela = janelaFalsa();
    const abrir = vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window);
    const resposta = new Subject<Blob>();

    servico.abrir(resposta, 'resultado-exame-3.pdf').subscribe();

    expect(abrir).toHaveBeenCalledWith('', '_blank');
    expect(janela.opener).toBeNull();
    expect(janela.document.body.textContent).toContain('Carregando o PDF');

    resposta.next(new Blob(['%PDF-1.4']));

    const blob = criar.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('application/pdf');
    expect(janela.location.href).toBe('blob:resultado');
    expect(revogar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(TEMPO_ATE_REVOGAR_MS);
    expect(revogar).toHaveBeenCalledWith('blob:resultado');
  });

  it('baixar não abre janela: salva o arquivo com o nome dado e revoga o endereço depois', () => {
    const abrir = vi.spyOn(window, 'open');
    const cliques: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      cliques.push(`${this.download}|${this.getAttribute('href')}`);
    });
    const resposta = new Subject<Blob>();
    let concluiu = false;

    servico.baixar(resposta, 'laudo-importado-4.pdf').subscribe({ complete: () => (concluiu = true) });
    resposta.next(new Blob(['%PDF-1.4']));

    expect(abrir).not.toHaveBeenCalled();
    expect((criar.mock.calls[0][0] as Blob).type).toBe('application/pdf');
    expect(cliques).toEqual(['laudo-importado-4.pdf|blob:resultado']);
    expect(concluiu).toBe(true);
    vi.advanceTimersByTime(TEMPO_ATE_REVOGAR_MS);
    expect(revogar).toHaveBeenCalledWith('blob:resultado');
  });

  it('baixar repassa o erro do download sem criar endereço', () => {
    const resposta = new Subject<Blob>();
    const erros: unknown[] = [];

    servico.baixar(resposta, 'laudo-importado-4.pdf').subscribe({ error: err => erros.push(err) });
    resposta.error(new Error('404'));

    expect(erros).toHaveLength(1);
    expect(criar).not.toHaveBeenCalled();
  });

  it('com a janela bloqueada, baixa o arquivo com o nome do resultado', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const cliques: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      cliques.push(`${this.download}|${this.getAttribute('href')}`);
    });

    const resposta = new Subject<Blob>();
    servico.abrir(resposta, 'resultado-exame-9.pdf').subscribe();
    resposta.next(new Blob(['%PDF-1.4']));

    expect(cliques).toEqual(['resultado-exame-9.pdf|blob:resultado']);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('se o download falha, fecha a janela e repassa o erro', () => {
    const janela = janelaFalsa();
    vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window);
    const resposta = new Subject<Blob>();
    const erros: unknown[] = [];

    servico.abrir(resposta, 'a.pdf').subscribe({ error: (err: unknown) => erros.push(err) });
    resposta.error('falhou');

    expect(janela.close).toHaveBeenCalled();
    expect(erros).toEqual(['falhou']);
    expect(criar).not.toHaveBeenCalled();
  });

  it('cancelado antes da resposta, fecha a janela em branco', () => {
    const janela = janelaFalsa();
    vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window);

    servico.abrir(new Subject<Blob>(), 'a.pdf').subscribe().unsubscribe();

    expect(janela.close).toHaveBeenCalled();
  });
});
