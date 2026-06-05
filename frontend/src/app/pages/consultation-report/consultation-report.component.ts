import { Component, OnInit, signal, ChangeDetectionStrategy, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule, Router } from '@angular/router';
import { ConsultationService } from '../../services/consultation.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-consultation-report',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule],
  templateUrl: './consultation-report.component.html',
  styleUrls: ['./consultation-report.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConsultationReportComponent implements OnInit {
  patientId!: number;
  consultationId!: number;
  today = new Date();

  isEditing = signal<boolean>(false);
  isSaving = signal<boolean>(false);
  showSuccess = signal<boolean>(false);

  report = signal({
    identificacao: '',
    queixa_principal: '',
    historia: '',
    conduta: ''
  });

  hasLaudo = signal<boolean>(false);

  editBuffer = {
    identificacao: '',
    queixa_principal: '',
    historia: '',
    conduta: ''
  };

  private destroyRef = inject(DestroyRef);

  constructor(private route: ActivatedRoute, private router: Router, private consultationService: ConsultationService) {}

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id');
    const consParam = this.route.snapshot.paramMap.get('consultationId');
    if (idParam) this.patientId = +idParam;
    if (consParam) this.consultationId = +consParam;

    if (this.consultationId) {
      this.consultationService.getConsultation(this.consultationId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (consultation) => {
          if (consultation.laudo) {
            this.parseReportString(consultation.laudo);
            this.hasLaudo.set(true);
          } else {
            this.hasLaudo.set(false);
          }
        },
        error: (err) => {
          console.error(err);
          this.hasLaudo.set(false);
        }
      });
    }
  }

  parseReportString(reportString: string) {
    const reportObj = {
      identificacao: '',
      queixa_principal: '',
      historia: '',
      conduta: ''
    };

    const sections = reportString.split('### ');
    sections.forEach(section => {
      if (section.trim() === '') return;
      const lines = section.split('\n');
      const title = lines[0].trim().toLowerCase();
      const content = lines.slice(1).join('\n').trim();

      if (title.includes('identifica')) {
        reportObj.identificacao = content;
      } else if (title.includes('queixa')) {
        reportObj.queixa_principal = content;
      } else if (title.includes('história') || title.includes('historia')) {
        reportObj.historia = content;
      } else if (title.includes('conduta')) {
        reportObj.conduta = content;
      }
    });

    this.report.set(reportObj);
  }

  toggleEdit() {
    if (!this.isEditing()) {
      this.editBuffer = { ...this.report() };
      this.isEditing.set(true);
    } else {
      this.isEditing.set(false);
    }
  }

  saveReport() {
    this.isSaving.set(true);

    const reportStr = `### Identificação\n${this.editBuffer.identificacao}\n\n### Queixa principal\n${this.editBuffer.queixa_principal}\n\n### História\n${this.editBuffer.historia}\n\n### Conduta\n${this.editBuffer.conduta}\n`;

    this.consultationService.updateConsultation(this.consultationId, { laudo: reportStr })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
        this.report.set({ ...this.editBuffer });
        this.hasLaudo.set(true);
        this.isSaving.set(false);
        this.isEditing.set(false);

        this.showSuccess.set(true);
        setTimeout(() => this.showSuccess.set(false), 3000);
      },
      error: (err) => {
        console.error(err);
        this.isSaving.set(false);
      }
    });
  }

  goBack() {
    this.router.navigate(['/patients', this.patientId]);
  }
}
