import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { LoginFormComponent } from '../../components/login-form/login-form.component';
import { AuthService } from '../../services/auth.service';
import { MarcaComponent } from '../../components/marca/marca.component';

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

  entrar(): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    this.router.navigateByUrl(enderecoInterno(returnUrl) ? returnUrl : this.auth.rotaInicial());
  }
}

function enderecoInterno(returnUrl: string | null): returnUrl is string {
  return returnUrl !== null && /^\/(?![/\\])/.test(returnUrl);
}
