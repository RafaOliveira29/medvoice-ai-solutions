import { Component, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './sidebar.component.html',
  styleUrls: ['./sidebar.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-collapsed]': 'collapsed()' }
})
export class SidebarComponent {
  private static readonly STORAGE_KEY = 'medvoice-sidebar-collapsed';

  collapsed = signal<boolean>(this.readInitialState());

  toggle(): void {
    const next = !this.collapsed();
    this.collapsed.set(next);
    try {
      localStorage.setItem(SidebarComponent.STORAGE_KEY, next ? '1' : '0');
    } catch {
    }
  }

  private readInitialState(): boolean {
    try {
      return localStorage.getItem(SidebarComponent.STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
}
