import { Component, ChangeDetectionStrategy, DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SessionExpiredComponent } from '../../components/session-expired/session-expired.component';
import { UsuarioSessao } from '../../models/auth.model';
import { NovoLaudoImportado } from '../../models/consultation.model';
import { AuthService } from '../../services/auth.service';
import { ConsultationService } from '../../services/consultation.service';
import { detalheDoErro, tamanhoLegivel, validarArquivoPdf } from '../../utils/arquivo-pdf';
import { dataLocal, ehDiaValido } from '../../utils/data-local';

type CampoDoLaudo = 'titulo' | 'clinica_origem' | 'medico_externo' | 'data_documento';

export const MENSAGEM_SEM_ARQUIVO = 'Escolha o PDF do laudo.';

@Component({
  selector: 'app-consultation-import',
  standalone: true,
  imports: [RouterModule, ReactiveFormsModule, SessionExpiredComponent],
  templateUrl: './consultation-import.component.html',
  styleUrls: ['./consultation-import.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsultationImportComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private consultationService = inject(ConsultationService);
  private auth = inject(AuthService);
  private fb = inject(NonNullableFormBuilder);
  private destroyRef = inject(DestroyRef);
  private contaDoEnvio: number | null = null;

  readonly patientId = Number(this.route.snapshot.paramMap.get('id'));
  readonly hoje = dataLocal(new Date());
  readonly tamanhoLegivel = tamanhoLegivel;

  readonly form = this.fb.group({
    titulo: ['', [tamanhoSemBordas(2, 120)]],
    clinica_origem: ['', [tamanhoSemBordas(2, 120)]],
    medico_externo: ['', [tamanhoSemBordas(0, 120)]],
    data_documento: ['', [Validators.required, diaAteHoje]]
  });

  readonly arquivo = signal<File | null>(null);
  readonly erroDoArquivo = signal<string | null>(null);
  isSaving = signal<boolean>(false);
  sessionExpired = signal<boolean>(false);
  aviso = signal<string | null>(null);

  campoInvalido(campo: CampoDoLaudo): boolean {
    const controle = this.form.controls[campo];
    return controle.invalid && (controle.dirty || controle.touched);
  }

  escolherArquivo(evento: Event): void {
    const escolhido = (evento.target as HTMLInputElement).files?.item(0) ?? null;
    this.arquivo.set(escolhido);
    this.erroDoArquivo.set(escolhido ? validarArquivoPdf(escolhido) : MENSAGEM_SEM_ARQUIVO);
  }

  importar(): void {
    if (this.isSaving() || this.sessionExpired()) return;
    const arquivo = this.arquivo();
    const problemaDoArquivo = arquivo ? validarArquivoPdf(arquivo) : MENSAGEM_SEM_ARQUIVO;
    this.erroDoArquivo.set(problemaDoArquivo);
    if (this.form.invalid || problemaDoArquivo || !arquivo) {
      this.form.markAllAsTouched();
      return;
    }

    this.isSaving.set(true);
    this.aviso.set(null);
    this.contaDoEnvio = this.auth.usuario()?.id ?? null;

    this.consultationService.importarLaudo(this.patientId, this.dadosDoEnvio(arquivo))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.router.navigate(['/patients', this.patientId]);
        },
        error: (err: unknown) => {
          console.error(err);
          this.isSaving.set(false);
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.sessionExpired.set(true);
            return;
          }
          if (err instanceof HttpErrorResponse && (err.status === 400 || err.status === 413)) {
            this.erroDoArquivo.set(detalheDoErro(err) ?? 'O servidor recusou o arquivo. Escolha outro PDF.');
            return;
          }
          this.aviso.set(mensagemDaImportacao(err));
        }
      });
  }

  // Só a mesma conta reenvia sozinha: o laudo é registrado em nome do médico da sessão.
  resumeAfterLogin(usuario: UsuarioSessao): void {
    this.sessionExpired.set(false);
    if (usuario.id === this.contaDoEnvio) {
      this.importar();
      return;
    }
    this.aviso.set('Você entrou com outra conta. O PDF e os dados continuam na tela: confira e clique em "Importar Laudo".');
  }

  private dadosDoEnvio(arquivo: File): NovoLaudoImportado {
    const { titulo, clinica_origem, medico_externo, data_documento } = this.form.getRawValue();
    const medico = medico_externo.trim();
    return {
      titulo: titulo.trim(),
      clinica_origem: clinica_origem.trim(),
      ...(medico ? { medico_externo: medico } : {}),
      data_documento,
      arquivo
    };
  }
}

function tamanhoSemBordas(minimo: number, maximo = Number.POSITIVE_INFINITY): ValidatorFn {
  return (controle: AbstractControl<string>): ValidationErrors | null => {
    const tamanho = controle.value.trim().length;
    return tamanho >= minimo && tamanho <= maximo ? null : { tamanho: true };
  };
}

function diaAteHoje(controle: AbstractControl<string>): ValidationErrors | null {
  const dia = controle.value;
  return !dia || (ehDiaValido(dia) && dia <= dataLocal(new Date())) ? null : { dia: true };
}

function mensagemDaImportacao(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 422) return 'O servidor recusou os dados. Confira os campos e a data do documento, que não pode ser futura.';
    if (err.status === 404) return 'Paciente não encontrado. O laudo não foi importado.';
    if (err.status === 403) return 'Esta conta não pode importar laudos. Os dados continuam na tela.';
    if (err.status === 0) return 'Não foi possível conectar ao servidor. Os dados continuam na tela: tente novamente.';
  }
  return 'Não foi possível importar o laudo agora. Os dados continuam na tela: tente novamente.';
}
