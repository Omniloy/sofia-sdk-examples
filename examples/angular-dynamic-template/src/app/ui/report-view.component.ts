import { Component, computed } from '@angular/core';
import { HisService } from '../his/his.service';
import { isObject } from '../template/json';
import { TemplateService } from '../template/template.service';
import { FieldControlComponent } from './field-control.component';
import { JsonHighlightPipe } from './json-highlight.pipe';

/** The clinical form of the open report: what the doctor sees in the HIS. */
@Component({
  selector: 'app-report-view',
  standalone: true,
  imports: [FieldControlComponent, JsonHighlightPipe],
  template: `
    <section class="card">
      <header class="card-head">
        <div>
          <h2>{{ his.reportType().label }}</h2>
          <p class="muted">
            {{ his.patient().fullName }} · born {{ his.patient().birthDate }} ·
            {{ his.centre().label }} · {{ his.user()?.fullName ?? '…' }}
          </p>
        </div>
        <button type="button" class="btn btn-ghost" (click)="his.clearForm()">Clear form</button>
      </header>

      @if (his.catalogs(); as catalogs) {
        <div class="form">
          @for (field of his.formFields(); track field.key) {
            <div class="form-row" [class.form-row-filled]="filled().includes(field.key)">
              <div class="form-label">
                <span class="form-label-text">
                  {{ field.label }}@if (field.mandatory) {<span class="req">*</span>}
                </span>
                <code>{{ field.key }}</code>
                <div class="tags">
                  @if (field.centreField) {
                    <span class="tag tag-centre">centre field</span>
                  }
                  @if (!templateKeys().includes(field.key)) {
                    <span class="tag tag-muted" title="SofIA is not asked for this field">
                      not in the template
                    </span>
                  }
                  @if (filled().includes(field.key)) {
                    <span class="tag tag-sofia">filled by SofIA</span>
                  }
                </div>
              </div>
              <div class="form-control">
                <app-field-control
                  [field]="field"
                  [catalogs]="catalogs"
                  [value]="his.values()[field.key]"
                  (valueChange)="his.setValue(field.key, $event)"
                />
              </div>
            </div>
          }
        </div>
      } @else {
        <div class="placeholder"><span class="spinner"></span> Loading the form from the HIS…</div>
      }
    </section>

    @if (unmappedKeys().length) {
      <section class="card card-warn">
        <header class="card-head">
          <div>
            <h2>Values without a field on this form</h2>
            <p class="muted">
              The report brought {{ unmappedKeys().join(', ') }}, but the form has no field with
              that key. A field added to the template by hand needs a place in the HIS to be stored.
            </p>
          </div>
        </header>
        <pre class="json" [innerHTML]="his.unmapped() | jsonHighlight"></pre>
      </section>
    }
  `,
})
export class ReportViewComponent {
  readonly filled = computed(() => this.his.filledBySofia());
  readonly unmappedKeys = computed(() => Object.keys(this.his.unmapped()));
  readonly templateKeys = computed(() => {
    const properties = this.templates.composed()?.template['properties'];
    return isObject(properties) ? Object.keys(properties) : [];
  });

  constructor(
    readonly his: HisService,
    private templates: TemplateService
  ) {}
}
