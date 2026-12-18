import {
  ChangeDetectorRef,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild
} from '@angular/core';
import { JsonPipe, NgIf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { environment } from '../../environment';
import { EventSubscriptions, Template, TemplateExtras } from './template/Template';

/**
 * Activity event delivered to `onEvent` (SDK 1.0.11+). Payloads are PHI-free:
 * only enums, booleans and numbers — never clinical text or identifiers.
 */
interface SdkEvent {
  /** e.g. 'recording.started', 'report.settled', 'activity.typing' */
  name: string;
  family: 'recording' | 'activity' | 'report' | 'lifecycle';
  level: 'info' | 'warn' | 'error';
  /** ISO-8601 timestamp */
  ts: string;
  /** Monotonic per page load */
  seq: number;
  sdkVersion: string;
  sessionId: string | null;
  payload: Record<string, unknown>;
}

/** Callback properties the `<sofia-sdk>` element accepts. */
interface SofiaElement extends HTMLElement {
  handleReport?: (report: unknown) => void;
  setIsOpen?: (valueOrFn: boolean | ((prev: boolean) => boolean)) => void;
  setGetLastReport?: (fn: () => Promise<unknown>) => void;
  // v1.0.8 — insertion preview + EMR pre-fill
  onReportApply?: (curated: Record<string, unknown>) => void;
  updateTemplate?: () => Record<string, unknown> | null | undefined | Promise<Record<string, unknown> | null | undefined>;
  insertionPreviewClassNames?: Record<string, string>;
  // v1.0.9 — extras: per-category action buttons
  handleExtras?: (extras: Array<Record<string, unknown>>) => void;
  // v1.0.11 — activity stream
  onEvent?: (event: SdkEvent) => void;
}

// How many SDK events the dev console keeps on screen.
const MAX_EVENT_LOG = 50;

// How long to wait for the <sofia-sdk> element to be registered (main.ts)
// before reporting an error.
const SDK_ELEMENT_TIMEOUT_MS = 10000;

/** Loading state of everything the SDK needs. */
type SdkStatus = 'loading' | 'ready' | 'error';

/** An error about the credentials, so the banner can say who provides them. */
class ConfigError extends Error {}

const DEFAULT_PATIENT_DATA = {
  extraData: {
    clinical_notes: 'Patient has celiac disease and diabetes',
    allergies: 'pollen',
    medications: 'metformin, insulin'
  },
  fullName: 'John Doe',
  birthDate: '01/15/1980',
  phone: '+1 555-123-4567',
  address: '123 Main St, Example City, USA',
  // Drives the consent indicator in the SDK header (enabled per API key by Omniloy)
  signedConsent: {
    signed: true,
    date: '2025-03-01'
  }
};

@Component({
  selector: 'sofia-demo',
  template: `
    <div class="container">
      <!-- Header -->
      <header class="header">
        <div class="header-content">
          <div class="header-logo">
            <img src="/logo.svg" alt="Omniloy" class="omniloy-logo" />
          </div>
          <div class="header-text">
            <h1>SofIA SDK - Angular</h1>
            <p>Live development environment with dynamic configuration, real-time debugging tools, and complete SDK integration patterns. See the <a href="https://omniloy.mintlify.app/en" target="_blank" rel="noopener noreferrer">documentation</a> for more details.</p>
          </div>
        </div>
      </header>

      <!-- Loading error: nothing is mounted when the element, the configuration, the template or the patient data fails to load -->
      <div *ngIf="sdkStatus === 'error'" class="sdk-error" role="alert">
        <strong>Sofia SDK could not be loaded</strong>
        <p>{{ sdkError }}</p>
        <p *ngIf="sdkErrorIsConfig">Contact <a href="mailto:enrique.alcazar@omniloy.com">enrique.alcazar&#64;omniloy.com</a> to obtain credentials.</p>
        <button type="button" (click)="loadSdk()" class="btn btn-outline">Retry</button>
      </div>

      <div class="sofia-wrapper">
        <!-- While the configuration, the template and the patient data load -->
        <div *ngIf="sdkStatus === 'loading'" class="sdk-loading" role="status" aria-live="polite">
          <span class="spinner" aria-hidden="true"></span>
          <span>Loading configuration and patient data…</span>
        </div>

        <!-- ===== SDK INTEGRATION START ===== -->
        <!-- Minimal template needed to integrate the Sofia SDK web component.
             *ngIf: the element only exists once everything it needs has loaded. -->
        <sofia-sdk
          #sofia
          *ngIf="sdkStatus === 'ready'"
          [attr.baseurl]="environment.sdk.baseUrl || null"
          [attr.apikey]="environment.sdk.apiKey"
          [attr.userid]="environment.sdk.userId"
          [attr.patientid]="environment.sdk.patientId"
          [attr.templateid]="templateId || null"
          [attr.template]="templateStringValue"
          [attr.template-extras]="templateExtrasString"
          [attr.usermedicalspecialty]="userMedicalSpecialty || null"
          [attr.hisversion]="hisVersion || null"
          [attr.event-subscriptions]="eventSubscriptionsString"
          [attr.patientdata]="patientDataString"
          [attr.language]="environment.sdk.language || 'es'"
          [attr.isopen]="isOpen ? 'true' : 'false'"
          [attr.debug]="debug ? 'true' : null"
        >
        </sofia-sdk>
        <!-- ===== SDK INTEGRATION END ===== -->
      </div>

      <!-- Debug Controls -->
      <div class="debug-section">
        <div class="section-header">
          <h2>SDK Development Console</h2>
        </div>
        <div class="debug-panel">
          <!-- Component Controls -->
          <div class="control-group">
            <h3>SDK Runtime Controls</h3>
            <div class="controls">
              <!-- Clicking while it loads does not fail: the button shows a
                   spinner and the SDK opens as soon as it is ready -->
              <button
                (click)="toggleIsOpen()"
                [disabled]="sdkStatus === 'error' || openRequested"
                [attr.aria-busy]="openRequested"
                class="btn btn-primary">
                <ng-container *ngIf="openRequested; else toggleLabel">
                  <span class="spinner spinner-inline" aria-hidden="true"></span> Opening Sofia SDK…
                </ng-container>
                <ng-template #toggleLabel>
                  {{ sdkStatus === 'ready' && isOpen ? 'Close' : 'Open' }} Sofia SDK
                </ng-template>
              </button>
              <button (click)="getLastReport()" [disabled]="!getLastReportFn" class="btn btn-secondary">
                Get Last Report
              </button>
            </div>
          </div>

          <!-- Status Information -->
          <div class="control-group">
            <h3>SDK State Monitor</h3>
            <div class="status-grid">
              <div class="status-item">
                <span class="status-label">Loading:</span>
                <span class="status-value" [class]="sdkStatus === 'ready' ? 'success' : sdkStatus === 'error' ? 'error' : 'neutral'">
                  {{ sdkStatus === 'ready' ? 'Ready' : sdkStatus === 'error' ? 'Error' : 'Loading…' }}
                </span>
              </div>
              <div class="status-item">
                <span class="status-label">Component Mounted:</span>
                <span class="status-value" [class]="componentInitialized ? 'success' : 'error'">
                  {{ componentInitialized ? 'Yes' : 'No' }}
                </span>
              </div>
              <div class="status-item">
                <span class="status-label">SDK State:</span>
                <span class="status-value" [class]="isOpen ? 'success' : 'neutral'">
                  {{ isOpen ? 'Open' : 'Closed' }}
                </span>
              </div>
              <div class="status-item">
                <span class="status-label">Report Handler:</span>
                <span class="status-value" [class]="getLastReportFn ? 'success' : 'error'">
                  {{ getLastReportFn ? 'Registered' : 'Not Available' }}
                </span>
              </div>
              <div class="status-item">
                <span class="status-label">Reports Received:</span>
                <span class="status-value neutral">{{ reports.length }}</span>
              </div>
              <div class="status-item">
                <span class="status-label">SDK Events:</span>
                <span class="status-value neutral">{{ sdkEventCount }}</span>
              </div>
            </div>
          </div>

          <!-- Template Configuration -->
          <div class="control-group">
            <div class="tools-args-header">
              <h3>Template Configuration</h3>
              <div class="tools-args-controls">
                <button
                  (click)="toggleTemplateEditor()"
                  class="btn btn-outline">
                  {{ isEditingTemplate ? 'Cancel Edit' : 'Edit Template' }}
                </button>
                <button
                  *ngIf="isEditingTemplate"
                  (click)="applyTemplate()"
                  class="btn btn-primary"
                  [disabled]="!!templateError">
                  Apply Changes
                </button>
              </div>
            </div>

            <div class="tools-args-section" *ngIf="!isEditingTemplate">
              <div class="tools-args-preview">
                <h4>Current Template:</h4>
                <pre class="json-display">{{ template | json }}</pre>
              </div>

            </div>

            <!-- Template Editor -->
            <div class="tools-args-editor" *ngIf="isEditingTemplate">
              <div class="editor-header">
                <h4>Edit Template JSON:</h4>
                <div class="editor-info" *ngIf="templateError">
                  <span class="error-message">{{ templateError }}</span>
                </div>
              </div>

              <textarea
                [(ngModel)]="templateJsonString"
                (input)="validateTemplateJson()"
                class="json-editor"
                placeholder="Enter valid JSON for template..."
                rows="15">
              </textarea>

              <div class="editor-footer">
                <small class="editor-hint">
                  Real-time JSON editor: Modify template schema and apply changes to update SDK component attributes
                </small>
              </div>
            </div>
          </div>

          <!-- Template ID -->
          <div class="control-group">
            <div class="tools-args-header">
              <h3>Template ID</h3>
              <div class="tools-args-controls">
                <button
                  (click)="applyTemplateId()"
                  class="btn btn-primary">
                  Apply
                </button>
              </div>
            </div>
            <div class="templateid-section">
              <div class="templateid-preview">
                <span class="status-label">Current Template ID:</span>
                <span class="status-value neutral">{{ templateId || 'Not set' }}</span>
              </div>
              <div class="templateid-editor">
                <input
                  type="text"
                  [(ngModel)]="templateIdInput"
                  class="title-input"
                  placeholder="Enter template ID..." />
              </div>
            </div>
          </div>

          <!-- Debug Mode -->
          <div class="control-group">
            <div class="config-header">
              <h3>Debug Mode</h3>
            </div>
            <div class="config-section">
              <div class="toggle-control">
                <label class="toggle-label">
                  <input
                    type="checkbox"
                    [(ngModel)]="debug"
                    class="toggle-checkbox" />
                  <span class="toggle-text">{{ debug ? 'Debug Mode: ON' : 'Debug Mode: OFF' }}</span>
                </label>
                <div class="toggle-description">
                  Enable debug logging in the SDK console output
                </div>
              </div>
            </div>
          </div>

          <!-- Patient Data Configuration -->
          <div class="control-group">
            <div class="patient-data-header">
              <h3>Patient Data Configuration</h3>
              <div class="patient-data-controls">
                <button
                  (click)="togglePatientDataEditor()"
                  class="btn btn-outline">
                  {{ isEditingPatientData ? 'Cancel Edit' : 'Edit Patient Data' }}
                </button>
                <button
                  *ngIf="isEditingPatientData"
                  (click)="applyPatientData()"
                  class="btn btn-primary"
                  [disabled]="!!patientDataError">
                  Apply Changes
                </button>
              </div>
            </div>

            <div class="patient-data-section" *ngIf="!isEditingPatientData">
              <div class="patient-data-preview">
                <h4>Current Patient Data:</h4>
                <pre class="json-display">{{ patientData | json }}</pre>
              </div>
            </div>

            <!-- PatientData Editor -->
            <div class="patient-data-editor" *ngIf="isEditingPatientData">
              <div class="editor-header">
                <h4>Edit Patient Data JSON:</h4>
                <div class="editor-info" *ngIf="patientDataError">
                  <span class="error-message">{{ patientDataError }}</span>
                </div>
              </div>

              <textarea
                [(ngModel)]="patientDataJsonString"
                (input)="validatePatientDataJson()"
                class="json-editor"
                placeholder="Enter valid JSON for patient data..."
                rows="15">
              </textarea>

              <div class="editor-footer">
                <small class="editor-hint">
                  Dynamic patient context: Edit JSON payload and sync with SDK component patientdata attribute
                </small>
              </div>
            </div>
          </div>

          <!-- SDK Events (onEvent) -->
          <div class="control-group">
            <div class="tools-args-header">
              <h3>SDK Events (onEvent)</h3>
              <div class="tools-args-controls">
                <button (click)="clearSdkEvents()" class="btn btn-outline">
                  Clear
                </button>
              </div>
            </div>
            <pre class="json-display">{{ sdkEventsLog }}</pre>
          </div>

          <!-- Report Data -->
          <div class="control-group" *ngIf="lastReportData || retrievedReportData || curatedReportData || lastExtrasData">
            <h3>Report Data</h3>

            <div *ngIf="lastReportData" class="data-section">
              <h4>Last Received Report:</h4>
              <pre class="json-display">{{ lastReportData | json }}</pre>
            </div>

            <div *ngIf="curatedReportData" class="data-section">
              <h4>Curated Report (onReportApply):</h4>
              <pre class="json-display">{{ curatedReportData | json }}</pre>
            </div>

            <div *ngIf="retrievedReportData" class="data-section">
              <h4>Retrieved Report:</h4>
              <pre class="json-display">{{ retrievedReportData | json }}</pre>
            </div>

            <div *ngIf="lastExtrasData" class="data-section">
              <h4>Extras (handleExtras):</h4>
              <pre class="json-display">{{ lastExtrasData | json }}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  styleUrls: ['./sofia.component.css'],
  standalone: true,
  imports: [NgIf, JsonPipe, FormsModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class OmniscribeDemoComponent implements OnInit, OnDestroy {
  // Only exists while sdkStatus is 'ready' (*ngIf in the template)
  @ViewChild('sofia') private sofia?: ElementRef<SofiaElement>;

  environment = environment;
  template: any = Template;
  templateExtras: any = TemplateExtras;
  patientData: any = DEFAULT_PATIENT_DATA;

  // Loading state of everything the SDK needs. The <sofia-sdk> element only
  // exists while this is 'ready'.
  sdkStatus: SdkStatus = 'loading';
  sdkError = '';
  /** The error is about the credentials (shows who to contact for them). */
  sdkErrorIsConfig = false;
  /** The user clicked "Open" before everything was loaded: open as soon as it is. */
  openRequested = false;
  // Identifies the current loadSdk() call, so one that was replaced (Retry,
  // destroy) does not mount anything when its requests finish.
  private loadRun = 0;
  // Dev console only: the template / patient data were edited by hand, so
  // "Retry" keeps them instead of replacing them with the loaded ones.
  private templateEdited = false;
  private patientDataEdited = false;

  // Component state
  isOpen = true;
  debug: boolean = environment.sdk.debug ?? false;
  templateId: string = environment.sdk.templateId;
  componentInitialized = false;
  getLastReportFn: (() => Promise<unknown>) | null = null;
  reports: unknown[] = [];
  lastReportData: unknown = null;
  retrievedReportData: unknown = null;
  curatedReportData: unknown = null;
  lastExtrasData: unknown = null;
  sdkEvents: SdkEvent[] = [];
  sdkEventCount = 0;

  // Template editing
  isEditingTemplate = false;
  templateJsonString = '';
  templateError = '';
  templateIdInput: string = environment.sdk.templateId;

  // PatientData editing
  isEditingPatientData = false;
  patientDataJsonString = '';
  patientDataError = '';

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit() {
    this.loadSdk();
  }

  ngOnDestroy() {
    // Any loadSdk() still waiting for its requests must not mount anything
    this.loadRun++;
  }

  /**
   * Load everything the SDK needs and only then mount it:
   *   1. the <sofia-sdk> element  2. the configuration  3. the patient data  4. the template
   * If any of them fails nothing is mounted, the error is shown and the user
   * can retry. Also bound to the "Retry" button.
   */
  async loadSdk() {
    const run = ++this.loadRun;
    this.sdkStatus = 'loading';
    this.sdkError = '';
    this.sdkErrorIsConfig = false;
    // *ngIf removes the element while loading: the next one is a new element
    this.componentInitialized = false;
    this.getLastReportFn = null;

    try {
      const [, , template] = await Promise.all([
        this.waitForSdkElement(),
        this.loadConfig(),
        this.loadTemplate(),
      ]);
      const patientData = await this.loadPatientData();
      if (run !== this.loadRun) return;

      // Dev console only: values edited by hand survive a retry
      if (!this.templateEdited) this.template = template;
      if (!this.patientDataEdited) this.patientData = patientData;

      // The user asked to open it while it was loading
      if (this.openRequested) {
        this.isOpen = true;
        this.openRequested = false;
      }

      // Everything is here: render the element with its attributes, then
      // assign its callbacks, all in the same turn.
      this.sdkStatus = 'ready';
      this.cdr.detectChanges();
      if (!this.sofia) throw new Error('The Sofia SDK element was not rendered.');
      this.setupCallbacks(this.sofia.nativeElement);
      this.componentInitialized = true;
    } catch (error) {
      if (run !== this.loadRun) return;
      console.error('Error loading the Sofia SDK:', error);
      this.openRequested = false;
      this.componentInitialized = false;
      this.sdkErrorIsConfig = error instanceof ConfigError;
      this.sdkError = error instanceof Error ? error.message : 'Could not load the Sofia SDK.';
      this.sdkStatus = 'error';
    }
    this.cdr.detectChanges();
  }

  /** 1 of 4 — the <sofia-sdk> element is registered (main.ts does it). */
  private async waitForSdkElement() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Sofia SDK custom element not registered within ${SDK_ELEMENT_TIMEOUT_MS / 1000}s. Ensure @omniloy/sofia-sdk is installed and registered in main.ts.`)),
        SDK_ELEMENT_TIMEOUT_MS
      );
    });
    try {
      await Promise.race([customElements.whenDefined('sofia-sdk'), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 2 of 4 — the configuration (API key, base URL, user and patient ids).
   * Here it is the imported environment.ts, so it only has to be checked; in a
   * real EMR this is the request to your own backend.
   */
  private async loadConfig() {
    this.validateConfig();
  }

  /**
   * 3 of 4 — the patient data. In a real EMR this is one or several requests
   * for the chart (history, allergies, labs…); resolve only when ALL of them
   * have finished. Here it is simulated with a delay
   * (`simulatedPatientDataDelayMs` in environment.ts) so the loading state can
   * be seen.
   */
  private async loadPatientData() {
    // The cast keeps compilation working with environment.ts files that predate it.
    const delay = Number((this.environment as { simulatedPatientDataDelayMs?: number }).simulatedPatientDataDelayMs) || 0;
    await new Promise((resolve) => setTimeout(resolve, delay));
    return { ...DEFAULT_PATIENT_DATA };
  }

  /**
   * 4 of 4 — the template. Here it is a constant; in a real EMR that requests
   * it, await that request so the component waits for it too.
   */
  private async loadTemplate() {
    return Template;
  }

  /** Assigns the callbacks on the <sofia-sdk> element that *ngIf just rendered. */
  private setupCallbacks(component: SofiaElement) {
    // ===== SDK INTEGRATION START =====
    // Angular templates cannot bind `on*` properties on custom elements, and the
    // SDK does not emit DOM events for its callbacks, so assign them as JS
    // properties on the element. The SDK calls them back inside Angular's zone,
    // so the view updates without NgZone.run().

    // 1. handleReport — receives generated reports (fallback delivery when the
    //    insertion preview modal is off)
    component.handleReport = (report) => {
      this.lastReportData = report;
      this.reports.push(report);
    };

    // 2. setIsOpen — the SDK asks to open/collapse the widget; receives a
    //    boolean or an updater function. The [attr.isopen] binding reflects it.
    component.setIsOpen = (valueOrFn) => {
      this.isOpen = typeof valueOrFn === 'function' ? !!valueOrFn(this.isOpen) : !!valueOrFn;
    };

    // 3. setGetLastReport — exposes an async function to retrieve the last report
    component.setGetLastReport = (fn) => {
      this.getLastReportFn = fn;
    };

    // 4. onReportApply (v1.0.8) — receives the curated report when the doctor
    //    clicks Apply in the insertion preview modal. The modal only renders
    //    when it is enabled for your API key on the backend; otherwise reports
    //    arrive via handleReport above.
    component.onReportApply = (curated) => {
      this.curatedReportData = curated;
      this.reports.push(curated);
    };

    // 5. updateTemplate (v1.0.8) — hand SofIA whatever the doctor already typed
    //    in your EMR form so regeneration integrates it (keys must match the
    //    template property ids). Empty/unknown keys are skipped by the SDK.
    component.updateTemplate = () => ({
      reason_for_consultation: 'Follow-up for hypertension; patient reports occasional headaches.',
      treatment_plan: 'Continue current antihypertensive; review blood pressure log in 2 weeks.',
    });

    // 6. insertionPreviewClassNames (v1.0.8) — optional host-side styling for the
    //    insertion preview modal (it renders inside the SDK shadow DOM).
    component.insertionPreviewClassNames = { panel: 'sofia-preview-panel' };

    // 7. handleExtras (v1.0.9) — fired when the user clicks an extras category
    //    button (defined by the template-extras attribute). Items arrive exactly
    //    as the schema produced them — a real EMR would map them to
    //    orders/bookings; the dev console just displays them.
    component.handleExtras = (extras) => {
      this.lastExtrasData = extras;
    };

    // 8. onEvent (v1.0.11) — typed, PHI-free activity events, filtered by the
    //    event-subscriptions attribute. A real host uses them to drive an
    //    inactivity timeout, e.g. keep the session alive on 'recording.heartbeat'
    //    (every ~30s while audio flows) and never close the widget between
    //    'report.generation_started' and 'report.settled'. The dev console just
    //    logs them.
    component.onEvent = (event) => {
      this.sdkEventCount += 1;
      this.sdkEvents = [event, ...this.sdkEvents].slice(0, MAX_EVENT_LOG);
    };
    // ===== SDK INTEGRATION END =====
  }

  /**
   * Check the configuration before mounting: no placeholder credentials and no
   * missing required value. Never mount the component with an empty or
   * undefined apikey / userid / patientid — the SDK cannot connect with them.
   */
  private validateConfig() {
    // baseUrl is optional (auto-resolved for many keys), so it is not validated here.
    const placeholders = ['YOUR_API_KEY', 'YOUR_DEFAULT_USER_ID', 'YOUR_DEFAULT_PATIENT_ID', 'YOUR_TEMPLATE_ID'];
    const sdk: Record<string, unknown> = this.environment.sdk;
    const invalid = Object.entries(sdk).filter(
      ([, value]) => typeof value === 'string' && placeholders.includes(value)
    );

    if (invalid.length > 0) {
      const fields = invalid.map(([key]) => key).join(', ');
      throw new ConfigError(`Placeholder credentials detected for: ${fields}. Copy environment.example.ts to environment.ts and replace placeholder values with your credentials.`);
    }

    const missing = ['apiKey', 'userId', 'patientId'].filter((key) => {
      const value = sdk[key];
      return typeof value !== 'string' || value.trim() === '';
    });
    if (missing.length > 0) {
      throw new ConfigError(`Missing required configuration: ${missing.join(', ')}.`);
    }
  }

  // ===== Dev console actions =====

  toggleIsOpen() {
    // Clicked before the configuration and the patient data arrived: remember
    // it (the button shows a spinner) and open once everything is loaded.
    if (this.sdkStatus === 'loading') {
      this.openRequested = true;
      return;
    }
    if (this.sdkStatus !== 'ready') return;

    this.isOpen = !this.isOpen;
  }

  async getLastReport() {
    if (!this.getLastReportFn) return;
    try {
      this.retrievedReportData = await this.getLastReportFn();
    } catch (error) {
      console.error('Error getting last report:', error);
      this.retrievedReportData = {
        error: 'Error getting report',
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }

  clearSdkEvents() {
    this.sdkEvents = [];
    this.sdkEventCount = 0;
  }

  toggleTemplateEditor() {
    this.isEditingTemplate = !this.isEditingTemplate;
    if (this.isEditingTemplate) {
      this.templateJsonString = JSON.stringify(this.template, null, 2);
      this.templateError = '';
    }
  }

  validateTemplateJson() {
    try {
      JSON.parse(this.templateJsonString);
      this.templateError = '';
    } catch (error) {
      this.templateError = error instanceof Error ? error.message : 'Invalid JSON';
    }
  }

  /** Applies the edited template; the [attr.template] binding pushes it to the SDK. */
  applyTemplate() {
    try {
      this.template = JSON.parse(this.templateJsonString);
      this.templateEdited = true;
      this.isEditingTemplate = false;
      this.templateError = '';
    } catch (error) {
      this.templateError = error instanceof Error ? error.message : 'Failed to apply template';
    }
  }

  applyTemplateId() {
    const next = this.templateIdInput.trim();
    if (next) this.templateId = next;
  }

  togglePatientDataEditor() {
    this.isEditingPatientData = !this.isEditingPatientData;
    if (this.isEditingPatientData) {
      this.patientDataJsonString = JSON.stringify(this.patientData, null, 2);
      this.patientDataError = '';
    }
  }

  validatePatientDataJson() {
    try {
      JSON.parse(this.patientDataJsonString);
      this.patientDataError = '';
    } catch (error) {
      this.patientDataError = error instanceof Error ? error.message : 'Invalid JSON';
    }
  }

  /** Applies the edited patient data; the [attr.patientdata] binding pushes it to the SDK. */
  applyPatientData() {
    try {
      this.patientData = JSON.parse(this.patientDataJsonString);
      this.patientDataEdited = true;
      this.isEditingPatientData = false;
      this.patientDataError = '';
    } catch (error) {
      this.patientDataError = error instanceof Error ? error.message : 'Failed to apply patient data';
    }
  }

  // ===== Values bound to <sofia-sdk> attributes =====
  // JSON props travel as JSON text when set through attributes.

  get templateStringValue(): string {
    return JSON.stringify(this.template);
  }

  get templateExtrasString(): string {
    return JSON.stringify(this.templateExtras);
  }

  get patientDataString(): string {
    return JSON.stringify(this.patientData);
  }

  // Which events onEvent receives (v1.0.11): exact names, family wildcards
  // ('recording.*') or '*'. Without a subscription the SDK delivers nothing.
  readonly eventSubscriptionsString = JSON.stringify(EventSubscriptions);

  // Optional fields. The cast keeps compilation working with environment.ts
  // files that predate them.
  private get optionalSdkEnv(): { userMedicalSpecialty?: string; hisVersion?: string } {
    return this.environment.sdk as { userMedicalSpecialty?: string; hisVersion?: string };
  }

  /** Optional (v1.0.9) — attached to tracked events for analytics. */
  get userMedicalSpecialty(): string {
    return this.optionalSdkEnv.userMedicalSpecialty ?? '';
  }

  /** Optional (v1.0.13) — version of your HIS/EMR, sent as the x-his-version header. */
  get hisVersion(): string {
    return this.optionalSdkEnv.hisVersion ?? '';
  }

  get sdkEventsLog(): string {
    return this.sdkEvents.length
      ? this.sdkEvents
          .map((e) => `${new Date(e.ts).toLocaleTimeString()}  ${e.name}  ${JSON.stringify(e.payload)}`)
          .join('\n')
      : 'No events yet — start a recording or type in the chat.';
  }
}
