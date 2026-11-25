import { DOCUMENT, Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export const TEMPO_ATE_REVOGAR_MS = 60_000;

@Injectable({
  providedIn: 'root'
})
export class AbrirPdfService {
  private readonly documento = inject(DOCUMENT);

  // A janela abre no clique, antes do download: aberta depois da resposta, o navegador a trataria como pop-up e a bloquearia.
  abrir(arquivo: Observable<Blob>, nomeDoArquivo: string): Observable<void> {
    return new Observable<void>(assinante => {
      const janela = this.abrirJanela();
      let terminou = false;
      const inscricao = arquivo.subscribe({
        next: blob => {
          terminou = true;
          const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
          if (janela && !janela.closed) {
            janela.location.href = url;
          } else {
            this.baixarEndereco(url, nomeDoArquivo);
          }
          setTimeout(() => URL.revokeObjectURL(url), TEMPO_ATE_REVOGAR_MS);
          assinante.next();
          assinante.complete();
        },
        error: (err: unknown) => {
          terminou = true;
          janela?.close();
          assinante.error(err);
        }
      });
      return () => {
        inscricao.unsubscribe();
        if (!terminou) janela?.close();
      };
    });
  }

  baixar(arquivo: Observable<Blob>, nomeDoArquivo: string): Observable<void> {
    return new Observable<void>(assinante => {
      const inscricao = arquivo.subscribe({
        next: blob => {
          const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
          this.baixarEndereco(url, nomeDoArquivo);
          setTimeout(() => URL.revokeObjectURL(url), TEMPO_ATE_REVOGAR_MS);
          assinante.next();
          assinante.complete();
        },
        error: (err: unknown) => assinante.error(err)
      });
      return () => inscricao.unsubscribe();
    });
  }

  private abrirJanela(): Window | null {
    const janela = this.documento.defaultView?.open('', '_blank') ?? null;
    if (!janela) return null;
    janela.opener = null;
    janela.document.title = 'Resultado de exame';
    janela.document.body.textContent = 'Carregando o PDF...';
    return janela;
  }

  private baixarEndereco(url: string, nomeDoArquivo: string): void {
    const link = this.documento.createElement('a');
    link.href = url;
    link.download = nomeDoArquivo;
    link.rel = 'noopener';
    this.documento.body.appendChild(link);
    link.click();
    link.remove();
  }
}
