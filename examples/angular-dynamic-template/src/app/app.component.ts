import { Component, OnInit, signal } from '@angular/core';
import { HisService } from './his/his.service';
import { HisDataComponent } from './ui/his-data.component';
import { ReportViewComponent } from './ui/report-view.component';
import { SofiaHostComponent } from './ui/sofia-host.component';
import { TemplateConfigComponent } from './ui/template-config.component';
// <sofia-sdk> is registered in main.ts (see the note there about sideEffects).

type Tab = 'report' | 'template' | 'his';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [SofiaHostComponent, ReportViewComponent, TemplateConfigComponent, HisDataComponent],
  template: `
    <header class="topbar">
      <div class="brand">
        <img src="/logo.svg" alt="Omniloy" />
        <div>
          <h1>SofIA SDK - Angular · Dynamic template</h1>
          <p>
            A HIS that builds the SofIA template from its own field definitions. See the
            <a href="https://omniloy.mintlify.app/sofia/en/sdk/templates" target="_blank" rel="noopener noreferrer">template documentation</a>.
          </p>
        </div>
      </div>
      <div class="context">
        <label>
          <span>Centre</span>
          <select class="input" (change)="his.centreId.set($any($event.target).value)">
            @for (centre of his.centres; track centre.id) {
              <option [value]="centre.id" [selected]="centre.id === his.centreId()">
                {{ centre.label }}
              </option>
            }
          </select>
        </label>
        <label>
          <span>Patient</span>
          <select class="input" (change)="his.openPatient($any($event.target).value)">
            @for (patient of his.patients; track patient.id) {
              <option [value]="patient.id" [selected]="patient.id === his.patientId()">
                {{ patient.fullName }}
              </option>
            }
          </select>
        </label>
        <label>
          <span>Report type</span>
          <select class="input" (change)="his.reportTypeId.set($any($event.target).value)">
            @for (report of his.reportTypes; track report.id) {
              <option [value]="report.id" [selected]="report.id === his.reportTypeId()">
                {{ report.label }}
              </option>
            }
          </select>
        </label>
      </div>
    </header>

    <nav class="tabs" aria-label="Sections">
      <button type="button" [class.on]="tab() === 'report'" (click)="tab.set('report')">
        Clinical report
      </button>
      <button type="button" [class.on]="tab() === 'template'" (click)="tab.set('template')">
        Template configuration
      </button>
      <button type="button" [class.on]="tab() === 'his'" (click)="tab.set('his')">HIS data</button>
    </nav>

    <main class="main">
      <!-- Outside the tabs: the SofIA component must not be unmounted by navigation -->
      <app-sofia-host />

      @switch (tab()) {
        @case ('report') {
          <app-report-view />
        }
        @case ('template') {
          <app-template-config />
        }
        @case ('his') {
          <app-his-data />
        }
      }
    </main>
  `,
})
export class AppComponent implements OnInit {
  readonly tab = signal<Tab>('report');

  constructor(readonly his: HisService) {}

  ngOnInit() {
    void this.his.loadMetadata();
  }
}
