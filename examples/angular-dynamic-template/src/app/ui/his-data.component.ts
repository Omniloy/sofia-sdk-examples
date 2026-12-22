import { Component, computed } from '@angular/core';
import { HisService } from '../his/his.service';

/**
 * Stands in for the HIS administration: change a catalog or a mandatory flag
 * here and the generated template follows, with no template file to edit.
 */
@Component({
  selector: 'app-his-data',
  standalone: true,
  template: `
    <section class="card">
      <header class="card-head">
        <div>
          <h2>Fields of “{{ his.reportType().label }}” at {{ his.centre().label }}</h2>
          <p class="muted">
            This is the metadata the generator reads. Nothing else describes the template. The
            HIS also has the id of this template:
            <code>{{ his.templateId() || 'none' }}</code>
          </p>
        </div>
      </header>
      <table class="table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Key</th>
            <th>Control</th>
            <th>Catalog</th>
            <th>Origin</th>
            <th>Mandatory</th>
          </tr>
        </thead>
        <tbody>
          @for (field of his.formFields(); track field.key) {
            <tr>
              <td>{{ field.label }}</td>
              <td><code>{{ field.key }}</code></td>
              <td>{{ field.control }}</td>
              <td>{{ field.catalog ?? '—' }}</td>
              <td>
                @if (field.inMetadata === false) {
                  <span class="tag tag-muted" title="On the screen, but not described in the metadata">
                    screen only
                  </span>
                } @else if (field.centreField) {
                  <span class="tag tag-centre">centre</span>
                } @else {
                  <span class="tag">registry</span>
                }
              </td>
              <td>
                <label class="check">
                  <input
                    type="checkbox"
                    [checked]="!!field.mandatory"
                    [disabled]="field.inMetadata === false"
                    (change)="setMandatory(field.key, $event)"
                  />
                </label>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </section>

    <section class="card">
      <header class="card-head">
        <div>
          <h2>Catalogs</h2>
          <p class="muted">
            Add or remove a value: every field that uses the catalog gets the new list in its
            <code>enum</code>, in every report.
          </p>
        </div>
      </header>
      @if (catalogList().length) {
        <div class="catalogs">
          @for (catalog of catalogList(); track catalog.id) {
            <div class="catalog">
              <h3>{{ catalog.label }} <code>{{ catalog.id }}</code></h3>
              <div class="chips">
                @for (value of catalog.values; track value) {
                  <span class="chip chip-on">
                    {{ value }}
                    <button
                      type="button"
                      class="chip-x"
                      (click)="his.removeCatalogValue(catalog.id, value)"
                      [attr.aria-label]="'Remove ' + value"
                    >
                      ×
                    </button>
                  </span>
                }
                @if (!catalog.values.length) {
                  <span class="muted">Empty: its fields become free text.</span>
                }
              </div>
              <form class="inline-form" (submit)="add(catalog.id, input, $event)">
                <input #input class="input" type="text" placeholder="New value" />
                <button type="submit" class="btn">Add</button>
              </form>
            </div>
          }
        </div>
      } @else {
        <div class="placeholder"><span class="spinner"></span> Loading the catalogs from the HIS…</div>
      }
    </section>
  `,
})
export class HisDataComponent {
  readonly catalogList = computed(() =>
    Object.entries(this.his.catalogs() ?? {}).map(([id, catalog]) => ({ id, ...catalog }))
  );

  constructor(readonly his: HisService) {}

  setMandatory(key: string, event: Event) {
    this.his.setMandatory(key, (event.target as HTMLInputElement).checked);
  }

  add(catalogId: string, input: HTMLInputElement, event: Event) {
    event.preventDefault();
    this.his.addCatalogValue(catalogId, input.value);
    input.value = '';
  }
}
