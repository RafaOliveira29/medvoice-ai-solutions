import { Component, ChangeDetectionStrategy, EventEmitter, Input, Output } from '@angular/core';
import { LoginFormComponent } from '../login-form/login-form.component';
import { UsuarioSessao } from '../../models/auth.model';

@Component({
  selector: 'app-session-expired',
  standalone: true,
  imports: [LoginFormComponent],
  templateUrl: './session-expired.component.html',
  styleUrls: ['./session-expired.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SessionExpiredComponent {
  @Input({ required: true }) titulo!: string;
  @Input({ required: true }) mensagem!: string;
  @Output() autenticado = new EventEmitter<UsuarioSessao>();
}
