import { computed, Injectable, signal } from '@angular/core';
import { environment } from '../../../environment';
import { isObject, Json, JsonObject } from '../template/json';
import { Catalogs, Centre, Doctor, HisField, Patient, ReportType } from './field-model';
import { fetchMetadata } from './his-api';
import { CENTRES, FIELD_REGISTRY, PATIENTS, REPORT_TYPES } from './his-data';


/** The state of the example HIS: what is open and what the form contains. */
@Injectable({ providedIn: 'root' })
export class HisService {
  readonly centres: Centre[] = CENTRES;
  readonly reportTypes: ReportType[] = REPORT_TYPES;
  readonly patients: Patient[] = PATIENTS;
  /** Example only: the delay of the simulated HIS requests. */
  delayMs = Number((environment as { simulatedHisDelayMs?: number }).simulatedHisDelayMs) || 0;

  readonly centreId = signal(CENTRES[0].id);
  readonly reportTypeId = signal(REPORT_TYPES[0].id);
  /** The patient whose chart is open. */
  readonly patientId = signal(PATIENTS[0].id);
  /** Who is logged in. `null` until the HIS has answered. */
  readonly user = signal<Doctor | null>(null);

  /** `null` until the HIS has answered. No template can be built before. */
  readonly catalogs = signal<Catalogs | null>(null);
  /** The `templateid` of each template, by `<reportTypeId>@<centreId>`. `null` until the HIS has answered. */
  readonly templateIds = signal<Record<string, string> | null>(null);
  /** Mandatory flags changed in the "HIS data" tab, by field key. */
  readonly mandatoryOverrides = signal<Record<string, boolean>>({});

  /** What the form contains, by field key. */
  readonly values = signal<JsonObject>({});
  /** Keys the last report filled, to highlight them. */
  readonly filledBySofia = signal<string[]>([]);
  /** Keys of the last report that have no field on this form. */
  readonly unmapped = signal<JsonObject>({});

  readonly centre = computed(
    () => this.centres.find((c) => c.id === this.centreId()) ?? this.centres[0]
  );
  readonly patient = computed(
    () => this.patients.find((p) => p.id === this.patientId()) ?? this.patients[0]
  );
  readonly reportType = computed(
    () => this.reportTypes.find((r) => r.id === this.reportTypeId()) ?? this.reportTypes[0]
  );

  /** The `templateid` of the open report at this centre. Empty if the HIS has none. */
  readonly templateId = computed(
    () => this.templateIds()?.[`${this.reportTypeId()}@${this.centreId()}`]?.trim() ?? ''
  );

  /** Every field of the open form: the report's own and the centre's. */
  readonly formFields = computed<HisField[]>(() => {
    const report = this.reportType();
    const overrides = this.mandatoryOverrides();
    const fields = [
      ...report.fieldKeys.map((key) => FIELD_REGISTRY[key]).filter(Boolean),
      ...this.centre()
        .customFields.filter((custom) => custom.reportTypeIds.includes(report.id))
        .map((custom) => custom.field),
    ];
    return fields.map((field) =>
      field.key in overrides ? { ...field, mandatory: overrides[field.key] } : field
    );
  });

  private metadataRequest?: Promise<void>;

  /** Ask the HIS for its metadata once; every caller waits for the same request. */
  loadMetadata(): Promise<void> {
    this.metadataRequest ??= fetchMetadata(this.delayMs).then(
      (metadata) => {
        this.user.set(metadata.user);
        this.templateIds.set(metadata.templateIds);
        this.catalogs.set(metadata.catalogs);
      }
    );
    return this.metadataRequest;
  }

  /** Another patient: another chart, so the form starts empty. */
  openPatient(patientId: string) {
    if (patientId === this.patientId()) return;
    this.clearForm();
    this.patientId.set(patientId);
  }

  setValue(key: string, value: Json) {
    this.values.update((values) => ({ ...values, [key]: value }));
  }

  clearForm() {
    this.values.set({});
    this.filledBySofia.set([]);
    this.unmapped.set({});
  }

  /**
   * A report arrives keyed by the template property ids. A key that is a field
   * of the form goes into it; a key that is not has nowhere to be stored.
   */
  applyReport(report: unknown) {
    if (!isObject(report)) return;
    const keys = new Set(this.formFields().map((field) => field.key));
    const next = { ...this.values() };
    const filled: string[] = [];
    const unmapped: JsonObject = {};
    for (const [key, value] of Object.entries(report)) {
      if (keys.has(key)) {
        next[key] = value;
        filled.push(key);
      } else {
        unmapped[key] = value;
      }
    }
    this.values.set(next);
    this.filledBySofia.set(filled);
    this.unmapped.set(unmapped);
  }

  /** What the doctor already typed, for the SDK `updateTemplate` callback. */
  currentContent(templateKeys: string[]): JsonObject {
    const values = this.values();
    const content: JsonObject = {};
    for (const key of templateKeys) {
      const value = values[key];
      const empty =
        value === undefined ||
        value === null ||
        value === '' ||
        (Array.isArray(value) && value.length === 0);
      if (!empty) content[key] = value;
    }
    return content;
  }

  // ---- "HIS data" tab: simulate changes made in the HIS ----

  addCatalogValue(catalogId: string, value: string) {
    const text = value.trim();
    this.catalogs.update((catalogs) => {
      const catalog = catalogs?.[catalogId];
      if (!catalogs || !catalog || !text || catalog.values.includes(text)) return catalogs;
      return { ...catalogs, [catalogId]: { ...catalog, values: [...catalog.values, text] } };
    });
  }

  removeCatalogValue(catalogId: string, value: string) {
    this.catalogs.update((catalogs) => {
      const catalog = catalogs?.[catalogId];
      if (!catalogs || !catalog) return catalogs;
      return {
        ...catalogs,
        [catalogId]: { ...catalog, values: catalog.values.filter((v) => v !== value) },
      };
    });
  }

  setMandatory(key: string, mandatory: boolean) {
    this.mandatoryOverrides.update((overrides) => ({ ...overrides, [key]: mandatory }));
  }
}
