import { computed, Injectable, signal } from '@angular/core';
import { HisService } from '../his/his.service';
import { composeTemplate, ComposedTemplate, TemplateLayers } from './apply-adjustment';
import { DEFAULT_STORE } from './default-adjustments';
import { generateTemplate } from './generate-template';
import { clone, isObject, JsonObject } from './json';
import { hasErrors, validateTemplate } from './validate-template';

/** What the implementation team stored for one scope. */
export interface ScopeEntry {
  adjustment?: JsonObject;
  replacement?: JsonObject;
}

/** By scope key: `<reportTypeId>` (every centre) or `<reportTypeId>@<centreId>`. */
export type AdjustmentStore = Record<string, ScopeEntry>;

export type Scope = 'report' | 'centre';
export type Mode = 'adjustment' | 'replacement';

const STORAGE_KEY = 'sofia-dynamic-template:adjustments:v1';

export const scopeKey = (reportTypeId: string, centreId?: string): string =>
  centreId ? `${reportTypeId}@${centreId}` : reportTypeId;

/**
 * Builds the template of the open report: generated base + stored
 * adjustments, validated. Everything is derived, so a change in the HIS
 * (a catalog, a mandatory flag, another centre) gives a new template.
 */
@Injectable({ providedIn: 'root' })
export class TemplateService {
  /** In a real HIS this is a table in its database, not the browser storage. */
  readonly store = signal<AdjustmentStore>(this.read());

  /** The template as the HIS generates it. `null` until its metadata arrived. */
  readonly base = computed<JsonObject | null>(() => {
    const catalogs = this.his.catalogs();
    if (!catalogs) return null;
    const report = this.his.reportType();
    return generateTemplate({
      title: report.id,
      instructions: report.instructions,
      fields: this.his.formFields(),
      catalogs,
    });
  });

  readonly layers = computed<TemplateLayers>(() =>
    this.layersFrom(this.store(), this.his.reportTypeId(), this.his.centreId())
  );

  readonly composed = computed<ComposedTemplate | null>(() => {
    const base = this.base();
    return base ? composeTemplate(base, this.layers()) : null;
  });

  readonly issues = computed(() => {
    const composed = this.composed();
    return composed ? validateTemplate(composed.template) : [];
  });

  /** The template SofIA gets: built, and without errors. Otherwise `null`. */
  readonly template = computed<JsonObject | null>(() => {
    const composed = this.composed();
    return composed && !hasErrors(this.issues()) ? composed.template : null;
  });

  /** The same, as the string the `template` attribute takes. */
  readonly templateJson = computed<string | null>(() => {
    const template = this.template();
    return template ? JSON.stringify(template) : null;
  });

  constructor(private his: HisService) {}

  layersFrom(store: AdjustmentStore, reportTypeId: string, centreId: string): TemplateLayers {
    const report = store[scopeKey(reportTypeId)] ?? {};
    const centre = store[scopeKey(reportTypeId, centreId)] ?? {};
    return {
      reportAdjustment: report.adjustment,
      reportReplacement: report.replacement,
      centreAdjustment: centre.adjustment,
      centreReplacement: centre.replacement,
    };
  }

  entry(scope: Scope): ScopeEntry {
    return this.store()[this.key(scope)] ?? {};
  }

  /** Store (or with `null`, delete) what one scope has in one mode. */
  save(scope: Scope, mode: Mode, value: JsonObject | null) {
    const key = this.key(scope);
    const store = { ...this.store() };
    const entry: ScopeEntry = { ...store[key] };
    if (value) entry[mode] = clone(value);
    else delete entry[mode];
    if (entry.adjustment || entry.replacement) store[key] = entry;
    else delete store[key];
    this.store.set(store);
    this.write(store);
  }

  resetToExamples() {
    const store = clone(DEFAULT_STORE as unknown as JsonObject) as unknown as AdjustmentStore;
    this.store.set(store);
    this.write(store);
  }

  private key(scope: Scope): string {
    return scopeKey(this.his.reportTypeId(), scope === 'centre' ? this.his.centreId() : undefined);
  }

  private read(): AdjustmentStore {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (isObject(parsed)) return parsed as unknown as AdjustmentStore;
    } catch {
      // Unreadable storage: start from the examples
    }
    return clone(DEFAULT_STORE as unknown as JsonObject) as unknown as AdjustmentStore;
  }

  private write(store: AdjustmentStore) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Storage not available: the adjustments last until the page reloads
    }
  }
}
