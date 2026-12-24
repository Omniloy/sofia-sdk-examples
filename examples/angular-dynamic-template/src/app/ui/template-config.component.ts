import { Component, computed, effect, signal, untracked } from '@angular/core';
import { HisService } from '../his/his.service';
import { adjustmentWarnings, applyAdjustment, composeTemplate } from '../template/apply-adjustment';
import { byteSize, isObject, Json, JsonObject } from '../template/json';
import { Mode, Scope, scopeKey, TemplateService } from '../template/template.service';
import { summarizeFields } from '../template/template-summary';
import { hasErrors, validateTemplate } from '../template/validate-template';
import { JsonHighlightPipe } from './json-highlight.pipe';

type Example = 'description' | 'add' | 'remove' | 'enum';

/** Deep merge that keeps `null` (unlike a merge patch), to edit a draft. */
function assignDeep(target: JsonObject, source: JsonObject): JsonObject {
  const result: JsonObject = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const current = result[key];
    result[key] = isObject(value) && isObject(current) ? assignDeep(current, value) : value;
  }
  return result;
}

/** Path to the first field with an `enum`, as nested keys of an adjustment. */
function firstEnumPath(node: Json | undefined, path: string[] = []): string[] | null {
  if (!isObject(node)) return null;
  if (Array.isArray(node['enum'])) return path;
  const properties = node['properties'];
  if (isObject(properties)) {
    for (const [key, child] of Object.entries(properties)) {
      const found = firstEnumPath(child, [...path, 'properties', key]);
      if (found) return found;
    }
  }
  return firstEnumPath(node['items'], [...path, 'items']);
}

const at = (node: Json | undefined, path: string[]): Json | undefined =>
  path.reduce<Json | undefined>((current, key) => (isObject(current) ? current[key] : undefined), node);

const nest = (path: string[], value: Json): JsonObject =>
  path.reduceRight<Json>((inner, key) => ({ [key]: inner }), value) as JsonObject;

/**
 * The implementation team's screen: what the HIS generated, what they change
 * on top of it, and the template that results, validated before it is saved.
 */
@Component({
  selector: 'app-template-config',
  standalone: true,
  imports: [JsonHighlightPipe],
  template: `
    @if (templates.base(); as base) {
      <ol class="pipeline">
        <li>
          <span class="step">1</span>
          <div>
            <strong>HIS metadata</strong>
            <span>{{ his.formFields().length }} fields on the form</span>
          </div>
        </li>
        <li>
          <span class="step">2</span>
          <div>
            <strong>Generated base</strong>
            <span>{{ count(base) }} fields · {{ kb(base) }} KB</span>
          </div>
        </li>
        <li [class.pipeline-off]="preview().source !== 'generated'">
          <span class="step">3</span>
          <div>
            <strong>Adjustments</strong>
            <span>{{ adjustmentCount() }} stored for this report</span>
          </div>
        </li>
        <li>
          <span class="step">4</span>
          <div>
            <strong>Template sent to SofIA</strong>
            <span>{{ count(preview().template) }} fields · {{ kb(preview().template) }} KB</span>
          </div>
        </li>
      </ol>

      <div class="config-grid">
        <!-- ===== Editor ===== -->
        <section class="card">
          <header class="card-head">
            <div>
              <h2>What the implementation team changes</h2>
              <p class="muted">
                Stored apart from the generated base and applied on top of it every time.
              </p>
            </div>
          </header>

          <div class="segments">
            <div class="segment" role="group" aria-label="Scope">
              <button type="button" [class.on]="scope() === 'report'" (click)="scope.set('report')">
                Every centre
              </button>
              <button type="button" [class.on]="scope() === 'centre'" (click)="scope.set('centre')">
                Only {{ his.centre().label }}
              </button>
            </div>
            <div class="segment" role="group" aria-label="Mode">
              <button
                type="button"
                [class.on]="mode() === 'adjustment'"
                (click)="mode.set('adjustment')"
              >
                Adjustment
              </button>
              <button
                type="button"
                [class.on]="mode() === 'replacement'"
                (click)="mode.set('replacement')"
              >
                Full replacement
              </button>
            </div>
          </div>

          @if (mode() === 'adjustment') {
            <p class="hint">
              Same shape as a template, with <strong>only what changes</strong>. A key that exists
              is overridden, a new key is added, a key set to <code>null</code> is removed. Lists
              such as an <code>enum</code> are replaced as a whole.
            </p>
            <div class="examples">
              <span class="muted">Insert an example:</span>
              <button type="button" class="btn btn-ghost" (click)="insert('description')">
                Change a description
              </button>
              <button type="button" class="btn btn-ghost" (click)="insert('add')">Add a field</button>
              <button type="button" class="btn btn-ghost" (click)="insert('remove')">
                Remove a field
              </button>
              <button type="button" class="btn btn-ghost" (click)="insert('enum')">
                Replace a list of values
              </button>
            </div>
          } @else {
            <p class="hint">
              A whole template, used <strong>instead of</strong> the generated one: the base and the
              adjustments are ignored and changes in the HIS no longer reach it.
            </p>
            <div class="examples">
              <button type="button" class="btn btn-ghost" (click)="startFromResult()">
                Start from the current result
              </button>
            </div>
          }

          <textarea
            class="editor"
            spellcheck="false"
            rows="18"
            [value]="draft()"
            (input)="draft.set($any($event.target).value)"
            [attr.aria-invalid]="!!parsed().error"
            [placeholder]="mode() === 'adjustment' ? '{ &quot;properties&quot;: { … } }' : 'A complete template'"
          ></textarea>
          @if (parsed().error) {
            <p class="issue issue-error">{{ parsed().error }}</p>
          }
          @for (warning of draftWarnings(); track warning) {
            <p class="issue"><strong>check</strong>{{ warning }}</p>
          }

          <div class="actions">
            <button type="button" class="btn btn-primary" [disabled]="!canSave()" (click)="save()">
              Save
            </button>
            <button type="button" class="btn" [disabled]="!dirty()" (click)="draft.set(savedText())">
              Discard changes
            </button>
            <button type="button" class="btn" [disabled]="!savedText()" (click)="remove()">
              Delete
            </button>
            <span class="spacer"></span>
            @if (dirty()) {
              <span class="tag tag-warn">not saved: the result is a preview</span>
            }
          </div>
          @if (dirty() && !parsed().error && previewHasErrors()) {
            <p class="issue issue-error">
              It can be saved, but SofIA will not be mounted while the template has errors.
            </p>
          }
        </section>

        <!-- ===== Result ===== -->
        <section class="card">
          <header class="card-head">
            <div>
              <h2>Result</h2>
              <p class="muted">
                @switch (preview().source) {
                  @case ('generated') {
                    Generated base with the adjustments applied.
                  }
                  @case ('report-replacement') {
                    A full replacement for every centre is in use. The base is ignored.
                  }
                  @case ('centre-replacement') {
                    A full replacement for {{ his.centre().label }} is in use. The base is ignored.
                  }
                }
              </p>
            </div>
            <span class="tag" [class.tag-ok]="!previewHasErrors()" [class.tag-error]="previewHasErrors()">
              {{ previewHasErrors() ? 'has errors' : 'valid' }}
            </span>
          </header>

          @if (issues().length) {
            <ul class="issues">
              @for (issue of issues(); track $index) {
                <li class="issue" [class.issue-error]="issue.level === 'error'">
                  <strong>{{ issue.level }}</strong>
                  @if (issue.path) {
                    <code>{{ issue.path }}</code>
                  }
                  {{ issue.message }}
                </li>
              }
            </ul>
          }

          <table class="table">
            <thead>
              <tr>
                <th>Field</th>
                <th>Key</th>
                <th>Data type</th>
                <th>Origin</th>
              </tr>
            </thead>
            <tbody>
              @for (field of summary(); track field.key) {
                <tr [class.row-removed]="field.status === 'removed'">
                  <td>{{ field.label }}</td>
                  <td><code>{{ field.key }}</code></td>
                  <td>{{ field.type }}</td>
                  <td><span class="tag" [attr.data-status]="field.status">{{ field.status }}</span></td>
                </tr>
              }
            </tbody>
          </table>

          <details class="details" open>
            <summary>Template sent to SofIA</summary>
            <pre class="json" [innerHTML]="preview().template | jsonHighlight"></pre>
          </details>
          <details class="details">
            <summary>Generated base, before the adjustments</summary>
            <pre class="json" [innerHTML]="base | jsonHighlight"></pre>
          </details>
        </section>
      </div>

      <p class="footnote">
        Adjustments are kept in the browser storage in this example; in a HIS they are a table of
        its database.
        <button type="button" class="link" (click)="templates.resetToExamples()">
          Reset to the examples
        </button>
      </p>
    } @else {
      <div class="card placeholder"><span class="spinner"></span> Loading the HIS metadata…</div>
    }
  `,
})
export class TemplateConfigComponent {
  readonly scope = signal<Scope>('report');
  readonly mode = signal<Mode>('adjustment');
  readonly draft = signal('');

  /** What is stored for the selected scope and mode, as text. */
  readonly savedText = computed(() => {
    const value = this.templates.entry(this.scope())[this.mode()];
    return value ? JSON.stringify(value, null, 2) : '';
  });
  /** Where Save writes the draft: report (and centre, in the centre scope) + mode. */
  readonly draftTarget = computed(() => {
    const centreId = this.scope() === 'centre' ? this.his.centreId() : undefined;
    return `${scopeKey(this.his.reportTypeId(), centreId)}#${this.mode()}`;
  });
  readonly dirty = computed(() => this.draft().trim() !== this.savedText().trim());

  /** The draft as JSON. An empty draft means "nothing for this scope". */
  readonly parsed = computed<{ value?: JsonObject; error?: string }>(() => {
    const text = this.draft().trim();
    if (!text) return {};
    try {
      const value: unknown = JSON.parse(text);
      if (!isObject(value)) return { error: 'It must be a JSON object: { … }' };
      return { value };
    } catch (error) {
      return { error: `Not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
    }
  });
  readonly canSave = computed(() => this.dirty() && !this.parsed().error);

  /** The result with the draft in place of what is stored, before saving. */
  readonly preview = computed(() => {
    const reportTypeId = this.his.reportTypeId();
    const centreId = this.his.centreId();
    const store = { ...this.templates.store() };
    const parsed = this.parsed();
    if (!parsed.error) {
      const key = scopeKey(reportTypeId, this.scope() === 'centre' ? centreId : undefined);
      const entry = { ...store[key] };
      if (parsed.value) entry[this.mode()] = parsed.value;
      else delete entry[this.mode()];
      store[key] = entry;
    }
    // `base()` is not null here: the template renders this only when it exists
    return composeTemplate(
      this.templates.base() ?? {},
      this.templates.layersFrom(store, reportTypeId, centreId)
    );
  });
  /**
   * Keys of the draft that change nothing. Checked against what the draft is
   * applied to: the base, with the report adjustment on top for a centre one.
   */
  readonly draftWarnings = computed(() => {
    const draft = this.parsed().value;
    let target = this.templates.base();
    if (!draft || !target || this.mode() !== 'adjustment') return [];
    const reportAdjustment = this.templates.layers().reportAdjustment;
    if (this.scope() === 'centre' && reportAdjustment) {
      target = applyAdjustment(target, reportAdjustment);
    }
    return adjustmentWarnings(target, draft);
  });
  readonly issues = computed(() => validateTemplate(this.preview().template));
  readonly previewHasErrors = computed(() => hasErrors(this.issues()));
  readonly summary = computed(() =>
    summarizeFields(this.templates.base() ?? {}, this.preview().template)
  );
  readonly adjustmentCount = computed(() => {
    const layers = this.templates.layers();
    return [layers.reportAdjustment, layers.centreAdjustment].filter(Boolean).length;
  });

  constructor(
    readonly his: HisService,
    readonly templates: TemplateService
  ) {
    // Another scope, mode, report or centre — or a save: show what is stored.
    // The place the draft would be saved to is tracked on its own: two places
    // with the same stored text (both empty, say) must not share a draft.
    effect(() => {
      this.draftTarget();
      const saved = this.savedText();
      untracked(() => this.draft.set(saved));
    });
  }

  count(template: JsonObject): number {
    const properties = template['properties'];
    return isObject(properties) ? Object.keys(properties).length : 0;
  }

  kb(template: JsonObject): string {
    return (byteSize(template) / 1024).toFixed(1);
  }

  save() {
    if (!this.canSave()) return;
    this.templates.save(this.scope(), this.mode(), this.parsed().value ?? null);
  }

  remove() {
    this.templates.save(this.scope(), this.mode(), null);
  }

  startFromResult() {
    this.draft.set(JSON.stringify(this.preview().template, null, 2));
  }

  /** Add a ready-made change to the draft, built from the current template. */
  insert(example: Example) {
    const base = this.templates.base();
    const current = this.parsed();
    if (!base || current.error) return;
    const properties = isObject(base['properties']) ? base['properties'] : {};
    // Prefer a field the draft does not mention yet, so nothing in it is overwritten
    const drafted = current.value?.['properties'];
    const untouched = Object.keys(properties).filter((key) => !(isObject(drafted) && key in drafted));
    const keys = untouched.length ? untouched : Object.keys(properties);
    let change: JsonObject | null = null;

    if (example === 'description' && keys.length) {
      change = { properties: { [keys[0]]: { description: 'Write the new guidance for SofIA here.' } } };
    } else if (example === 'add') {
      change = {
        properties: {
          additional_notes: {
            type: 'string',
            displayName: 'Additional notes',
            description: 'Anything relevant that does not fit in another field.',
          },
        },
      };
    } else if (example === 'remove' && keys.length) {
      change = { properties: { [keys[keys.length - 1]]: null } };
    } else if (example === 'enum') {
      const path = firstEnumPath(base);
      const values = path ? at(base, [...path, 'enum']) : undefined;
      // The whole list is written, without its last value
      if (path && Array.isArray(values)) change = nest([...path, 'enum'], values.slice(0, -1));
    }
    if (change) this.draft.set(JSON.stringify(assignDeep(current.value ?? {}, change), null, 2));
  }
}
