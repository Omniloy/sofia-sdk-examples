import {
  Component,
  effect,
  ElementRef,
  OnDestroy,
  OnInit,
  signal,
  untracked,
  ViewChild,
} from '@angular/core';
import { environment } from '../../../environment';
import { fetchPatientData } from '../his/his-api';
import { HisService } from '../his/his.service';
import { isObject, JsonObject } from '../template/json';
import { sampleReport } from '../template/sample-report';
import { TemplateService } from '../template/template.service';

/** Callback properties the `<sofia-sdk>` element accepts (the ones used here). */
interface SofiaElement extends HTMLElement {
  handleReport?: (report: unknown) => void;
  setIsOpen?: (valueOrFn: boolean | ((prev: boolean) => boolean)) => void;
  setGetLastReport?: (fn: () => Promise<unknown>) => void;
  onReportApply?: (curated: Record<string, unknown>) => void;
  updateTemplate?: () => Record<string, unknown> | null | undefined;
}

/**
 * - `loading`: waiting for something the component needs
 * - `ready`: mounted
 * - `blocked`: everything loaded, but the template has errors: not mounted
 * - `error`: something failed to load: not mounted
 */
type Status = 'loading' | 'ready' | 'blocked' | 'error';

/** What the mounted element was given. It never changes while it is mounted. */
interface Mounted {
  element: SofiaElement;
  template: string;
  templateId: string;
  userId: string;
  patientId: string;
  templateKeys: string[];
}

/**
 * The credentials and options of environment.ts. The user id, the patient id
 * and the template id are not among them: they come from the HIS.
 */
interface SdkConfig {
  baseUrl?: string;
  apiKey?: string;
  hisVersion?: string;
  language?: string;
  isOpen?: boolean;
  debug?: boolean;
}

// How long to wait for the <sofia-sdk> element to be registered (main.ts).
const SDK_ELEMENT_TIMEOUT_MS = 10000;

/** An error about the credentials, so the banner can say who provides them. */
class ConfigError extends Error {}

/**
 * Mounts `<sofia-sdk>` — and only when the template is built and the patient
 * data has arrived.
 *
 * The element is created in code, given its final `template`, `patientdata`
 * and callbacks, and only then added to the page: it never exists with an
 * empty, partial or outdated template. (With `[attr.*]` bindings behind an
 * `@if`, Angular adds the element to the page first and sets its attributes
 * afterwards.) When the template changes (another report, another centre, a
 * saved adjustment, a catalog changed in the HIS) the element is removed,
 * everything is loaded again and a new element is mounted.
 */
@Component({
  selector: 'app-sofia-host',
  standalone: true,
  template: `
    <div class="sofia-bar" [attr.data-status]="status()">
      <div class="sofia-bar-state" role="status" aria-live="polite">
        @switch (status()) {
          @case ('loading') {
            <span class="spinner" aria-hidden="true"></span>
            <div>
              <strong>Preparing SofIA</strong>
              <span>Waiting for the HIS metadata, the template and the patient data…</span>
            </div>
          }
          @case ('ready') {
            <span class="dot dot-ok" aria-hidden="true"></span>
            <div>
              <strong>SofIA is mounted</strong>
              <span>
                Template of {{ mounted()?.templateKeys?.length }} fields for
                “{{ his.reportType().label }}” at {{ his.centre().label }}.
                <code>templateid {{ mounted()?.templateId }}</code>
                <code>userid {{ mounted()?.userId }}</code>
                <code>patientid {{ mounted()?.patientId }}</code>
              </span>
            </div>
          }
          @case ('blocked') {
            <span class="dot dot-error" aria-hidden="true"></span>
            <div>
              <strong>SofIA is not mounted: the template has errors</strong>
              <span>Fix them in “Template configuration”. It mounts by itself when they are gone.</span>
            </div>
          }
          @case ('error') {
            <span class="dot dot-error" aria-hidden="true"></span>
            <div>
              <strong>SofIA could not be loaded</strong>
              <span>{{ error() }}</span>
              @if (errorIsConfig()) {
                <span>
                  Contact
                  <a href="mailto:enrique.alcazar@omniloy.com">enrique.alcazar&#64;omniloy.com</a>
                  to obtain credentials. Everything else in this example works without them.
                </span>
              }
            </div>
          }
        }
      </div>
      <div class="sofia-bar-actions">
        @if (status() === 'error') {
          <button type="button" class="btn" (click)="load()">Retry</button>
        }
        @if (status() === 'ready') {
          <button type="button" class="btn" (click)="isOpen.set(!isOpen())">
            {{ isOpen() ? 'Collapse SofIA' : 'Open SofIA' }}
          </button>
        }
        <button
          type="button"
          class="btn"
          [disabled]="!templates.template()"
          (click)="simulateReport()"
          title="Fills the form with made-up values shaped like the template. SofIA is not called."
        >
          Simulate a report
        </button>
      </div>
    </div>

    <!-- <sofia-sdk> is created in mount() and appended here, already configured. -->
    <div #mountPoint></div>
  `,
})
export class SofiaHostComponent implements OnInit, OnDestroy {
  @ViewChild('mountPoint', { static: true }) private mountPoint!: ElementRef<HTMLElement>;

  /** Credentials and options. A property so a test can replace it. */
  sdk: SdkConfig = environment.sdk;
  readonly status = signal<Status>('loading');
  readonly mounted = signal<Mounted | null>(null);
  readonly error = signal('');
  readonly errorIsConfig = signal(false);
  readonly isOpen = signal<boolean>((environment.sdk as SdkConfig).isOpen ?? true);

  // Identifies the current load() call, so one that was replaced does not
  // mount anything when its requests finish.
  private loadRun = 0;
  // What the last finished load() worked with, whatever its outcome.
  private loadedKey = '';

  constructor(
    readonly his: HisService,
    readonly templates: TemplateService
  ) {
    // The template, its id, the user or the patient changed since the last
    // load: what is mounted (if anything) is outdated. Load again.
    effect(() => {
      const key = this.loadKey();
      untracked(() => {
        // A load in progress reads both when its requests finish.
        if (this.status() === 'loading') return;
        if (key !== this.loadedKey) void this.load();
      });
    });

    // The only attribute that changes while the element is mounted.
    effect(() => {
      const open = this.isOpen();
      this.mounted()?.element.setAttribute('isopen', open ? 'true' : 'false');
    });
  }

  ngOnInit() {
    void this.load();
  }

  ngOnDestroy() {
    this.loadRun++;
    this.unmount();
  }

  /**
   * Load everything the SDK needs and only then mount it:
   *   1. the <sofia-sdk> element    2. the configuration
   *   3. the HIS metadata           4. the patient data
   *   5. the ids the HIS provides: the logged-in user, the open patient and
   *      the template id of the open report
   *   6. the template, built from 3 plus the stored adjustments, and valid
   * If any of them is missing, nothing is mounted.
   */
  async load() {
    const run = ++this.loadRun;
    // Remove the element first: it must not keep running with the old template.
    this.unmount();
    this.status.set('loading');
    this.error.set('');
    this.errorIsConfig.set(false);

    // The chart that is open now. If another one is opened meanwhile, what
    // this call requested is of no use.
    const patient = this.his.patient();

    try {
      const [, , , patientData] = await Promise.all([
        this.waitForSdkElement(),
        this.loadConfig(),
        this.his.loadMetadata(),
        fetchPatientData(patient, this.his.delayMs),
      ]);
      if (run !== this.loadRun) return;
      if (patient.id !== this.his.patientId()) return void this.load();
      this.loadedKey = this.loadKey();

      // 5 — the ids come from the HIS: who is logged in, which patient is
      // open, and the template id stored with the report type.
      const user = this.his.user();
      if (!user?.id || !patient.id) {
        throw new Error('The HIS did not provide the logged-in user or the open patient.');
      }
      const templateId = this.his.templateId();
      if (!templateId) {
        // Without `templateid` the SDK works as chat only and ignores the template.
        throw new Error(
          `The HIS has no template id for "${this.his.reportTypeId()}" at "${this.his.centreId()}".`
        );
      }

      // 6 — only now can the template be built. `null` means it has errors.
      const template = this.templates.template();
      if (!template) {
        this.status.set('blocked');
        return;
      }

      this.mount(template, { templateId, userId: user.id, patientId: patient.id }, user.specialty, patientData);
      this.status.set('ready');
    } catch (error) {
      if (run !== this.loadRun) return;
      console.error('Error loading the Sofia SDK:', error);
      this.loadedKey = this.loadKey();
      this.unmount();
      this.errorIsConfig.set(error instanceof ConfigError);
      this.error.set(error instanceof Error ? error.message : 'Could not load the Sofia SDK.');
      this.status.set('error');
    }
  }

  /** Everything a mounted element depends on, as one value to compare. */
  private loadKey(): string {
    return [
      this.his.user()?.id,
      this.his.patientId(),
      this.his.templateId(),
      this.templates.templateJson(),
    ].join('|');
  }

  /** Example only: what the HIS does with a report, without calling SofIA. */
  simulateReport() {
    const template = this.templates.template();
    if (template) this.his.applyReport(sampleReport(template));
  }

  /** Create the element, configure it completely, and only then add it to the page. */
  private mount(
    template: JsonObject,
    ids: { templateId: string; userId: string; patientId: string },
    specialty: string,
    patientData: JsonObject
  ) {
    // ===== SDK INTEGRATION START =====
    const element = document.createElement('sofia-sdk') as SofiaElement;
    const templateJson = JSON.stringify(template);

    // 1. Attributes (lowercase). `template` and `patientdata` are complete here.
    const attributes: Record<string, string | null> = {
      baseurl: this.sdk.baseUrl || null,
      apikey: this.sdk.apiKey ?? null,
      // From the HIS, never fixed values of the integration: the logged-in
      // user, the open patient, and the template id of the open report type
      userid: ids.userId,
      patientid: ids.patientId,
      templateid: ids.templateId,
      usermedicalspecialty: specialty || null,
      template: templateJson,
      patientdata: JSON.stringify(patientData),
      hisversion: this.sdk.hisVersion || null,
      language: this.sdk.language || 'en_US',
      isopen: this.isOpen() ? 'true' : 'false',
      debug: this.sdk.debug ? 'true' : null,
    };
    for (const [name, value] of Object.entries(attributes)) {
      if (value !== null) element.setAttribute(name, value);
    }

    // 2. Callbacks, as JS properties (the SDK does not emit DOM events for
    //    them). It calls them back inside Angular's zone.
    const templateKeys = Object.keys(isObject(template['properties']) ? template['properties'] : {});

    // The report is keyed by the template property ids, which are the HIS
    // field keys: it goes straight into the form.
    element.handleReport = (report) => this.his.applyReport(report);

    // The curated report, when the insertion preview is enabled for the API key.
    element.onReportApply = (curated) => this.his.applyReport(curated);

    element.setIsOpen = (valueOrFn) => {
      this.isOpen.set(typeof valueOrFn === 'function' ? !!valueOrFn(this.isOpen()) : !!valueOrFn);
    };

    // What the doctor already typed in the form, for regeneration. Same keys.
    element.updateTemplate = () => this.his.currentContent(templateKeys) as Record<string, unknown>;

    // 3. Only now does the element reach the page.
    this.mountPoint.nativeElement.appendChild(element);
    // ===== SDK INTEGRATION END =====

    this.mounted.set({ element, template: templateJson, ...ids, templateKeys });
  }

  private unmount() {
    this.mounted()?.element.remove();
    this.mounted.set(null);
  }

  /** 1 — the <sofia-sdk> element is registered (main.ts does it). */
  private async waitForSdkElement() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              `Sofia SDK custom element not registered within ${SDK_ELEMENT_TIMEOUT_MS / 1000}s. Ensure @omniloy/sofia-sdk is installed and registered in main.ts.`
            )
          ),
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
   * 2 — the configuration. Never mount the component with a placeholder, an
   * empty or an undefined apikey.
   */
  private async loadConfig() {
    const placeholders = ['YOUR_API_KEY'];
    const sdk: Record<string, unknown> = { ...this.sdk };
    const invalid = Object.entries(sdk).filter(
      ([, value]) => typeof value === 'string' && placeholders.includes(value)
    );
    if (invalid.length > 0) {
      throw new ConfigError(
        `Placeholder credentials detected for: ${invalid.map(([key]) => key).join(', ')}. Copy environment.example.ts to environment.ts and replace the placeholder values.`
      );
    }
    const missing = ['apiKey'].filter((key) => {
      const value = sdk[key];
      return typeof value !== 'string' || value.trim() === '';
    });
    if (missing.length > 0) {
      throw new ConfigError(`Missing required configuration: ${missing.join(', ')}.`);
    }
  }
}

