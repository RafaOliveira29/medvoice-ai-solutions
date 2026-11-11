import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { LoginFormComponent } from '../../components/login-form/login-form.component';
import { AuthService } from '../../services/auth.service';
import { MarcaComponent } from '../../components/marca/marca.component';

interface PassoDoFluxo {
  titulo: string;
  texto: string;
  icone: string;
}

const PASSOS: readonly PassoDoFluxo[] = [
  {
    titulo: 'Grava a consulta',
    texto: 'Um toque para começar e outro para terminar.',
    icone: 'M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z'
  },
  {
    titulo: 'Transcreve no próprio computador',
    texto: 'O áudio vira texto na máquina da clínica, sem ir para a internet.',
    icone: 'M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z'
  },
  {
    titulo: 'Laudo em 4 seções para a sua revisão',
    texto: 'Identificação, queixa, história e conduta, que o médico confere e edita.',
    icone: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4'
  }
];

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [LoginFormComponent, MarcaComponent],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LoginComponent {
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private auth = inject(AuthService);

  readonly passos = PASSOS;

  entrar(): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    this.router.navigateByUrl(enderecoInterno(returnUrl) ? returnUrl : this.auth.rotaInicial());
  }
}

function enderecoInterno(returnUrl: string | null): returnUrl is string {
  return returnUrl !== null && /^\/(?![/\\])/.test(returnUrl);
}
