import { Component, computed, input, output } from '@angular/core';
import { Catalogs, HisField } from '../his/field-model';
import { isObject, Json, JsonObject } from '../template/json';

/**
 * One control of the HIS form, chosen by the field's control type. Groups and
 * lists render their children with this same component.
 *
 * The form is drawn from the same field definitions the template is generated
 * from: that is what keeps the two aligned.
 */
@Component({
  selector: 'app-field-control',
  standalone: true,
  template: `
    @switch (field().control) {
      @case ('text') {
        <input class="input" type="text" [value]="text()" (input)="emitText($event)" />
      }
      @case ('longtext') {
        <textarea class="input" rows="3" [value]="text()" (input)="emitText($event)"></textarea>
      }
      @case ('date') {
        <input class="input input-short" type="date" [value]="text()" (input)="emitText($event)" />
      }
      @case ('time') {
        <input class="input input-short" type="time" [value]="text()" (input)="emitText($event)" />
      }
      @case ('integer') {
        <input
          class="input input-short"
          type="number"
          step="1"
          [attr.min]="field().min ?? null"
          [attr.max]="field().max ?? null"
          [value]="text()"
          (input)="emitNumber($event)"
        />
      }
      @case ('decimal') {
        <input
          class="input input-short"
          type="number"
          step="any"
          [attr.min]="field().min ?? null"
          [attr.max]="field().max ?? null"
          [value]="text()"
          (input)="emitNumber($event)"
        />
      }
      @case ('checkbox') {
        <label class="check">
          <input type="checkbox" [checked]="value() === true" (change)="emitChecked($event)" />
          <span>{{ value() === true ? 'Yes' : 'No' }}</span>
        </label>
      }
      @case ('catalog') {
        <!-- An empty catalog is free text in the template, so it is free text here too -->
        @if (options().length === 0) {
          <input class="input" type="text" [value]="text()" (input)="emitText($event)" />
        } @else {
        <select class="input" (change)="emitText($event)">
          <option value="" [selected]="text() === ''">—</option>
          <!-- A value the catalog does not have is shown, not silently dropped -->
          @if (text() !== '' && !options().includes(text())) {
            <option [value]="text()" selected>{{ text() }} (not in the catalog)</option>
          }
          @for (option of options(); track option) {
            <option [value]="option" [selected]="option === text()">{{ option }}</option>
          }
        </select>
        }
      }
      @case ('catalog-multi') {
        <div class="chips">
          @for (option of options(); track option) {
            <label class="chip" [class.chip-on]="selected().includes(option)">
              <input
                type="checkbox"
                [checked]="selected().includes(option)"
                (change)="toggleOption(option)"
              />
              {{ option }}
            </label>
          }
          @for (extra of offCatalog(); track extra) {
            <label
              class="chip chip-on"
              [class.chip-warn]="options().length > 0"
              [title]="options().length > 0 ? 'Not in the catalog' : 'Click to remove'"
            >
              <input type="checkbox" checked (change)="toggleOption(extra)" />
              {{ extra }}
            </label>
          }
          <!-- An empty catalog is a list of free text in the template -->
          @if (options().length === 0) {
            <input
              class="input input-short"
              type="text"
              placeholder="Type a value, press Enter"
              (keydown.enter)="addFreeValue($event)"
            />
          }
        </div>
      }
      @case ('group') {
        <div class="subgrid">
          @for (child of children(); track child.key) {
            <div class="subfield">
              <span class="sublabel">{{ child.label }}</span>
              <app-field-control
                [field]="child"
                [catalogs]="catalogs()"
                [value]="group()[child.key]"
                (valueChange)="setInGroup(child.key, $event)"
              />
            </div>
          }
        </div>
      }
      @case ('list') {
        <div class="rows">
          @for (row of rows(); track $index; let i = $index) {
            <div class="row-card">
              <div class="subgrid">
                @for (child of children(); track child.key) {
                  <div class="subfield" [class.subfield-wide]="child.control === 'text'">
                    <span class="sublabel">
                      {{ child.label }}@if (child.mandatory) {<span class="req">*</span>}
                    </span>
                    <app-field-control
                      [field]="child"
                      [catalogs]="catalogs()"
                      [value]="row[child.key]"
                      (valueChange)="setInRow(i, child.key, $event)"
                    />
                  </div>
                }
              </div>
              <button type="button" class="icon-btn" (click)="removeRow(i)" aria-label="Remove row">
                ×
              </button>
            </div>
          }
          <button type="button" class="btn btn-ghost" (click)="addRow()">+ Add</button>
        </div>
      }
    }
  `,
})
export class FieldControlComponent {
  readonly field = input.required<HisField>();
  readonly catalogs = input.required<Catalogs>();
  readonly value = input<Json | undefined>(undefined);
  readonly valueChange = output<Json>();

  readonly children = computed(() => this.field().children ?? []);
  readonly options = computed(() => {
    const id = this.field().catalog;
    return (id && this.catalogs()[id]?.values) || [];
  });

  /** The value as the text of an input. */
  readonly text = computed(() => {
    const value = this.value();
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  });
  readonly selected = computed<string[]>(() => {
    const value = this.value();
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  });
  readonly offCatalog = computed(() => this.selected().filter((v) => !this.options().includes(v)));
  readonly group = computed<JsonObject>(() => {
    const value = this.value();
    return isObject(value) ? value : {};
  });
  readonly rows = computed<JsonObject[]>(() => {
    const value = this.value();
    return Array.isArray(value) ? value.filter(isObject) : [];
  });

  emitText(event: Event) {
    this.valueChange.emit((event.target as HTMLInputElement).value);
  }

  emitNumber(event: Event) {
    const raw = (event.target as HTMLInputElement).value;
    this.valueChange.emit(raw === '' ? null : Number(raw));
  }

  emitChecked(event: Event) {
    this.valueChange.emit((event.target as HTMLInputElement).checked);
  }

  toggleOption(option: string) {
    const selected = this.selected();
    this.valueChange.emit(
      selected.includes(option) ? selected.filter((v) => v !== option) : [...selected, option]
    );
  }

  addFreeValue(event: Event) {
    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const value = input.value.trim();
    input.value = '';
    if (value && !this.selected().includes(value)) this.valueChange.emit([...this.selected(), value]);
  }

  setInGroup(key: string, value: Json) {
    this.valueChange.emit({ ...this.group(), [key]: value });
  }

  setInRow(index: number, key: string, value: Json) {
    this.valueChange.emit(
      this.rows().map((row, i) => (i === index ? { ...row, [key]: value } : row))
    );
  }

  addRow() {
    this.valueChange.emit([...this.rows(), {}]);
  }

  removeRow(index: number) {
    this.valueChange.emit(this.rows().filter((_, i) => i !== index));
  }
}
