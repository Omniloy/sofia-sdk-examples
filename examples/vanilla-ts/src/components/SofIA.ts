import { DEFAULT_CONFIG, DEFAULT_PATIENT_DATA, EVENT_SUBSCRIPTIONS, TEMPLATE_CONFIG, TEMPLATE_EXTRAS_CONFIG } from "../utils/config";
import type { SdkEvent } from "../types";

// How many SDK events the dev console keeps on screen.
const MAX_EVENT_LOG = 50;

// How long to wait for the <sofia-sdk> element to be registered (main.ts)
// before reporting an error.
const SDK_ELEMENT_TIMEOUT_MS = 10000;

/** Loading state of everything the SDK needs. */
type SdkStatus = 'loading' | 'ready' | 'error';

/** An error about the credentials, so the banner can say who provides them. */
class ConfigError extends Error {}

export class SofIA {
  // Component state
  private isOpen = true;
  // The <sofia-sdk> element only exists while this is 'ready': mountComponent()
  // creates it, configures it and only then adds it to the page.
  private sdkStatus: SdkStatus = 'loading';
  private sdkError = '';
  // The user clicked "Open" before everything was loaded: open as soon as it is.
  private openRequested = false;
  // Identifies the current loadSdk() call, so one that was replaced (Retry,
  // destroy) does not mount anything when its requests finish.
  private loadRun = 0;
  // Dev console only: the template / patient data were edited by hand, so
  // "Retry" keeps them instead of replacing them with the loaded ones.
  private templateEdited = false;
  private patientDataEdited = false;
  private templateIdEdited = false;
  // Only for this example: delay of the simulated patient data request.
  private simulatedPatientDataDelayMs = 0;
  private component: HTMLElementTagNameMap['sofia-sdk'] | null = null;
  private componentInitialized = false;
  private reports: unknown[] = [];
  private getLastReportFn: (() => Promise<unknown>) | null = null;
  private lastReportData: unknown = null;
  private retrievedReportData: unknown = null;
  private lastExtrasData: unknown = null;
  private sdkEvents: SdkEvent[] = [];
  private sdkEventCount = 0;

  // Configuration state
  private debug = false;
  private config = { ...DEFAULT_CONFIG };
  private patientData = { ...DEFAULT_PATIENT_DATA };
  private template = { ...TEMPLATE_CONFIG };
  private templateExtras = { ...TEMPLATE_EXTRAS_CONFIG };

  // Editor states
  private isEditingTemplate = false;
  private templateString = '';
  private templateError = '';

  private isEditingPatientData = false;
  private patientDataString = '';
  private patientDataError = '';

  // Event listener tracking for cleanup
  private eventListenerCleanups: Array<() => void> = [];

  async init() {
    this.setupEventListeners();
    await this.loadSdk();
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
    // The next attempt mounts a new element
    this.unmountComponent();
    this.renderLoading();
    this.updateUI();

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

      // Everything is here: configure the element and add it to the page
      this.mountComponent();
      this.sdkStatus = 'ready';
    } catch (e) {
      if (run !== this.loadRun) return;
      console.error('Error loading the Sofia SDK:', e);
      this.unmountComponent();
      this.openRequested = false;
      this.sdkError = e instanceof Error ? e.message : 'Could not load the Sofia SDK.';
      this.sdkStatus = 'error';
      this.renderError(this.sdkError, e instanceof ConfigError);
    }
    this.updateUI();
  }

  /**
   * Check the configuration before mounting: no placeholder credentials and no
   * missing required value. Never mount the component with an empty or
   * undefined apikey / userid / patientid — `setAttribute('apikey', undefined)`
   * writes the text "undefined" and the SDK cannot recover from it.
   */
  private validateConfig() {
    // baseUrl is optional (auto-resolved for many keys), so it is not validated here.
    const placeholders = ['YOUR_API_KEY', 'YOUR_DEFAULT_USER_ID', 'YOUR_DEFAULT_PATIENT_ID', 'YOUR_TEMPLATE_ID'];
    const invalid = Object.entries(this.config).filter(
      ([, value]) => typeof value === 'string' && placeholders.includes(value)
    );

    if (invalid.length > 0) {
      const fields = invalid.map(([key]) => key).join(', ');
      throw new ConfigError(`Placeholder credentials detected for: ${fields}. Copy public/assets/environment.example.json to public/assets/environment.json and replace placeholder values with your credentials.`);
    }

    const missing = (['apiKey', 'userId', 'patientId'] as const).filter(
      (key) => typeof this.config[key] !== 'string' || this.config[key].trim() === ''
    );
    if (missing.length > 0) {
      throw new ConfigError(`Missing required configuration: ${missing.join(', ')}.`);
    }
  }

  destroy() {
    // Remove tracked event listeners
    this.eventListenerCleanups.forEach(cleanup => cleanup());
    this.eventListenerCleanups = [];

    // Any loadSdk() still waiting for its requests must not mount anything
    this.loadRun++;
    this.unmountComponent();
    this.reports = [];
    this.sdkEvents = [];
    this.sdkEventCount = 0;
  }

  /**
   * 1 of 4 — the <sofia-sdk> element is registered (main.ts does it).
   */
  private async waitForSdkElement() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Sofia SDK custom element not registered within ${SDK_ELEMENT_TIMEOUT_MS / 1000}s. Ensure @omniloy/sofia-sdk is installed and imported.`)),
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
   * In a real EMR this is the request to your own backend.
   */
  private async loadConfig() {
    let envData: any;
    try {
      const response = await fetch('/assets/environment.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      envData = await response.json();
    } catch {
      throw new ConfigError('Could not load /assets/environment.json. Copy public/assets/environment.example.json to public/assets/environment.json and add your credentials.');
    }

    // Update config from environment.json structure
    const sdk = envData?.sdk ?? {};
    this.config = {
      ...DEFAULT_CONFIG,
      baseUrl: sdk.baseUrl ?? DEFAULT_CONFIG.baseUrl,
      apiKey: sdk.apiKey || DEFAULT_CONFIG.apiKey,
      patientId: sdk.patientId || sdk.defaultPatientId || DEFAULT_CONFIG.patientId,
      userId: sdk.userId || sdk.defaultUserId || DEFAULT_CONFIG.userId,
      // Kept when it was changed in the dev console
      templateId: this.templateIdEdited ? this.config.templateId : sdk.templateId || DEFAULT_CONFIG.templateId,
      userMedicalSpecialty: sdk.userMedicalSpecialty || DEFAULT_CONFIG.userMedicalSpecialty,
      hisVersion: sdk.hisVersion || DEFAULT_CONFIG.hisVersion,
      language: sdk.language || DEFAULT_CONFIG.language,
      isOpen: sdk.isOpen ?? DEFAULT_CONFIG.isOpen
    };
    this.isOpen = this.config.isOpen;
    this.debug = sdk.debug ?? false;
    this.simulatedPatientDataDelayMs = Number(envData?.simulatedPatientDataDelayMs) || 0;

    this.validateConfig();
  }

  /**
   * 3 of 4 — the patient data. In a real EMR this is one or several requests
   * for the chart (history, allergies, labs…); resolve only when ALL of them
   * have finished. Here it is simulated with a delay
   * (`simulatedPatientDataDelayMs` in environment.json) so the loading state
   * can be seen.
   */
  private async loadPatientData() {
    await new Promise((resolve) => setTimeout(resolve, this.simulatedPatientDataDelayMs));
    return { ...DEFAULT_PATIENT_DATA };
  }

  /**
   * 4 of 4 — the template. Here it is a constant; in a real EMR that requests
   * it, await that request so the component waits for it too.
   */
  private async loadTemplate() {
    return { ...TEMPLATE_CONFIG };
  }

  private setupEventListeners() {
    const track = (id: string, event: string, handler: EventListener) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener(event, handler);
        this.eventListenerCleanups.push(() => el.removeEventListener(event, handler));
      }
    };

    track('toggle-open-btn', 'click', () => this.toggleIsOpen());
    track('see-report-btn', 'click', () => this.getLastReport());
    track('toggle-template-editor', 'click', () => this.toggleTemplateEditor());
    track('apply-template', 'click', () => this.applyTemplate());
    track('template-json-editor', 'input', () => this.validateTemplate());
    track('apply-templateid', 'click', () => this.applyTemplateId());
    track('toggle-patientdata-editor', 'click', () => this.togglePatientDataEditor());
    track('apply-patientdata', 'click', () => this.applyPatientData());
    track('patientdata-json-editor', 'input', () => this.validatePatientData());
    track('debug-toggle', 'change', () => this.updateDebug());
    track('clear-events-btn', 'click', () => this.clearSdkEvents());
  }

  /** Shown in the container while everything loads. */
  private renderLoading() {
    const container = document.getElementById('sofia-container');
    if (!container) return;

    const loading = document.createElement('div');
    loading.className = 'sdk-loading';
    loading.setAttribute('role', 'status');
    loading.setAttribute('aria-live', 'polite');
    const spinner = document.createElement('span');
    spinner.className = 'spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = 'Loading configuration and patient data…';
    loading.append(spinner, text);
    container.replaceChildren(loading);
  }

  /** Shown in the container when loading failed: nothing is mounted. */
  private renderError(message: string, isConfigError: boolean) {
    const container = document.getElementById('sofia-container');
    if (!container) return;

    const error = document.createElement('div');
    error.className = 'sdk-error';
    error.setAttribute('role', 'alert');
    const title = document.createElement('strong');
    title.textContent = 'Sofia SDK could not be loaded';
    const detail = document.createElement('p');
    detail.textContent = message;
    error.append(title, detail);

    if (isConfigError) {
      const contact = document.createElement('p');
      const link = document.createElement('a');
      link.href = 'mailto:enrique.alcazar@omniloy.com';
      link.textContent = 'enrique.alcazar@omniloy.com';
      contact.append('Contact ', link, ' to obtain credentials.');
      error.append(contact);
    }

    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-outline';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => this.loadSdk(), { once: true });
    error.append(retry);

    container.replaceChildren(error);
  }

  /** Remove the <sofia-sdk> element (before loading again, or after an error). */
  private unmountComponent() {
    const container = document.getElementById('sofia-container');
    if (container) container.replaceChildren();
    this.component = null;
    this.componentInitialized = false;
    this.getLastReportFn = null;
  }

  /**
   * Create the <sofia-sdk> element, configure it and only then add it to the
   * page, so the SDK never starts with missing attributes or callbacks.
   * loadSdk() calls it once everything the SDK needs has loaded.
   */
  private mountComponent() {
    const container = document.getElementById('sofia-container');
    if (!container) throw new Error('The Sofia SDK container (#sofia-container) was not found.');

    // ===== SDK INTEGRATION START =====
    // Minimal code needed to integrate the Sofia SDK web component.
    // Everything between START and END is the core integration pattern.

    const component = document.createElement('sofia-sdk');

    // 1. Set required attributes
    component.setAttribute('apikey', this.config.apiKey);
    component.setAttribute('userid', this.config.userId);
    // loadSdk() already checked that apiKey, userId and patientId have a value.
    component.setAttribute('patientid', this.config.patientId);
    if (this.config.templateId) {
      component.setAttribute('templateid', this.config.templateId);
    }
    component.setAttribute('template', JSON.stringify(this.template));

    // baseurl is optional; set it only when configured (Omniloy tells you if your key needs it).
    if (this.config.baseUrl) {
      component.setAttribute('baseurl', this.config.baseUrl);
    }

    // 2. Set optional attributes
    component.setAttribute('isopen', this.isOpen.toString());
    component.setAttribute('language', this.config.language || 'es');
    component.setAttribute('patientdata', JSON.stringify(this.patientData));
    if (this.debug) {
      component.setAttribute('debug', 'true');
    }

    // Doctor's medical specialty (SDK 1.0.9+) — optional, attached to tracked
    // events for analytics segmentation. Note: all-lowercase attribute name.
    if (this.config.userMedicalSpecialty) {
      component.setAttribute('usermedicalspecialty', this.config.userMedicalSpecialty);
    }

    // Version of your HIS/EMR (SDK 1.0.13+) — optional, sent as the `x-his-version`
    // header so Omniloy can tell which HIS version each API key runs.
    if (this.config.hisVersion) {
      component.setAttribute('hisversion', this.config.hisVersion);
    }

    // Extras (SDK 1.0.9) — one action button per category defined in the schema.
    // Requires both this attribute and a wired `handleExtras` callback (below).
    component.setAttribute('template-extras', JSON.stringify(this.templateExtras));

    // Activity stream (SDK 1.0.11+) — which events `onEvent` (below) receives: exact
    // names ('recording.started'), family wildcards ('recording.*') or '*'.
    // Without a subscription the SDK delivers nothing.
    component.setAttribute('event-subscriptions', JSON.stringify(EVENT_SUBSCRIPTIONS));

    // 3. Set required callbacks
    component.handleReport = (report: unknown) => {
      this.lastReportData = report;
      this.reports.push(report);
      this.updateUI();
      this.showReportData();
    };

    component.setIsOpen = (newState: boolean | ((prevState: boolean) => boolean)) => {
      this.isOpen = typeof newState === 'function' ? newState(this.isOpen) : newState;
      component.setAttribute('isopen', this.isOpen.toString());
      this.updateUI();
    };

    component.setGetLastReport = (fn) => {
      this.getLastReportFn = fn;
      this.updateUI();
    };

    // 4. Set optional callbacks
    // Insertion preview modal: receives the curated report when the doctor clicks Apply.
    // Requires the backend `showInsertionPreview` flag for your API key; falls back to handleReport otherwise.
    component.onReportApply = (curated: unknown) => {
      this.lastReportData = curated;
      this.reports.push(curated);
      this.updateUI();
      this.showReportData();
    };

    // EMR pre-fill: return what the doctor already wrote in your form, keyed by template property id.
    // The SDK merges it into generation so regeneration produces a revised note, not an identical copy.
    component.updateTemplate = () => ({
      reason_for_consultation: 'Follow-up for hypertension',
      treatment_plan: 'Continue current medication; recheck blood pressure in 2 weeks',
    });

    // Optional: class-name overrides for the insertion preview modal (rendered in the SDK shadow DOM).
    component.insertionPreviewClassNames = { panel: 'sofia-preview-panel' };

    // Extras (SDK 1.0.9): fired when the user clicks a category button. Items arrive
    // exactly as TEMPLATE_EXTRAS_CONFIG produced them — a real EMR would map them to
    // orders/bookings; the dev console just displays them.
    component.handleExtras = (extras: Array<Record<string, unknown>>) => {
      this.lastExtrasData = extras;
      this.updateUI();
      this.showReportData();
    };

    // Activity stream (SDK 1.0.11+): typed, PHI-free events about what is happening
    // inside the widget. A real host uses them to drive an inactivity timeout, e.g.
    // keep the session alive on 'recording.heartbeat' (every ~30s while audio flows)
    // and never close the widget between 'report.generation_started' and
    // 'report.settled'. The dev console just logs them.
    component.onEvent = (event: SdkEvent) => {
      this.sdkEventCount += 1;
      this.sdkEvents = [event, ...this.sdkEvents].slice(0, MAX_EVENT_LOG);
      this.updateUI();
    };

    // 5. Mount the component — last, so it reaches the page already configured
    container.replaceChildren(component);

    // ===== SDK INTEGRATION END =====

    this.component = component;
    this.componentInitialized = true;
  }

  private updateUI() {
    // Update loading status
    const loadingStatus = document.getElementById('loading-status');
    if (loadingStatus) {
      const labels: Record<SdkStatus, [string, string]> = {
        loading: ['Loading…', 'neutral'],
        ready: ['Ready', 'success'],
        error: ['Error', 'error'],
      };
      const [label, className] = labels[this.sdkStatus];
      loadingStatus.textContent = label;
      loadingStatus.className = `status-value ${className}`;
    }

    // Update component status
    const componentStatus = document.getElementById('component-status');
    if (componentStatus) {
      componentStatus.textContent = this.componentInitialized ? 'Yes' : 'No';
      componentStatus.className = `status-value ${this.componentInitialized ? 'success' : 'error'}`;
    }

    // Update SDK state
    const sdkStatus = document.getElementById('sdk-status');
    if (sdkStatus) {
      sdkStatus.textContent = this.isOpen ? 'Open' : 'Closed';
      sdkStatus.className = `status-value ${this.isOpen ? 'success' : 'neutral'}`;
    }

    // Update report handler status
    const reportHandlerStatus = document.getElementById('report-handler-status');
    if (reportHandlerStatus) {
      reportHandlerStatus.textContent = this.getLastReportFn ? 'Registered' : 'Not Available';
      reportHandlerStatus.className = `status-value ${this.getLastReportFn ? 'success' : 'error'}`;
    }

    // Update event count
    const eventCount = document.getElementById('event-count');
    if (eventCount) {
      eventCount.textContent = this.reports.length.toString();
    }

    // Update SDK events (onEvent) count and log
    const sdkEventCount = document.getElementById('sdk-event-count');
    if (sdkEventCount) {
      sdkEventCount.textContent = this.sdkEventCount.toString();
    }
    const sdkEventsLog = document.getElementById('sdk-events-log');
    if (sdkEventsLog) {
      sdkEventsLog.textContent = this.sdkEvents.length
        ? this.sdkEvents
            .map((e) => `${new Date(e.ts).toLocaleTimeString()}  ${e.name}  ${JSON.stringify(e.payload)}`)
            .join('\n')
        : 'No events yet — start a recording or type in the chat.';
    }

    // Update toggle button text
    // Clicking while it loads does not fail: the button shows a spinner and
    // the SDK opens as soon as it is ready.
    const toggleBtn = document.getElementById('toggle-open-btn') as HTMLButtonElement | null;
    const toggleText = document.getElementById('toggle-text');
    const toggleSpinner = document.getElementById('toggle-spinner');
    if (toggleText) {
      toggleText.textContent = this.openRequested
        ? 'Opening Sofia SDK…'
        : this.sdkStatus === 'ready' && this.isOpen ? 'Close Sofia SDK' : 'Open Sofia SDK';
    }
    if (toggleSpinner) toggleSpinner.hidden = !this.openRequested;
    if (toggleBtn) {
      toggleBtn.disabled = this.sdkStatus === 'error' || this.openRequested;
      toggleBtn.setAttribute('aria-busy', String(this.openRequested));
    }

    // Update get report button state
    const reportBtn = document.getElementById('see-report-btn') as HTMLButtonElement;
    if (reportBtn) {
      reportBtn.disabled = !this.getLastReportFn;
    }

    // Update debug toggle
    const debugToggle = document.getElementById('debug-toggle') as HTMLInputElement;
    const debugText = document.getElementById('debug-text');
    if (debugToggle) {
      debugToggle.checked = this.debug;
    }
    if (debugText) {
      debugText.textContent = this.debug ? 'Debug Mode: ON' : 'Debug Mode: OFF';
    }

    // Update Template display
    const templateDisplay = document.getElementById('template-display');
    if (templateDisplay) {
      templateDisplay.textContent = JSON.stringify(this.template, null, 2);
    }

    // Update PatientData display
    const patientDataDisplay = document.getElementById('patientdata-display');
    if (patientDataDisplay) {
      patientDataDisplay.textContent = JSON.stringify(this.patientData, null, 2);
    }

    // Update templateid display
    const templateIdDisplay = document.getElementById('templateid-display');
    if (templateIdDisplay) {
      templateIdDisplay.textContent = this.config.templateId || 'Not set';
    }
  }

  private toggleIsOpen() {
    // Clicked before the configuration and the patient data arrived: remember
    // it (the button shows a spinner) and open once everything is loaded.
    if (this.sdkStatus === 'loading') {
      this.openRequested = true;
      this.updateUI();
      return;
    }
    if (this.sdkStatus !== 'ready') return;

    this.isOpen = !this.isOpen;
    if (this.component) {
      this.component.setAttribute('isopen', this.isOpen.toString());
    }
    this.updateUI();
  }

  private async getLastReport() {
    if (this.getLastReportFn) {
      try {
        const report = await this.getLastReportFn();
        this.retrievedReportData = report;
        this.showReportData();
      } catch (error) {
        console.error("Error getting last report:", error);
      }
    } else {
      console.warn("No getLastReport function registered");
    }
  }

  private clearSdkEvents() {
    this.sdkEvents = [];
    this.sdkEventCount = 0;
    this.updateUI();
  }

  // Debug toggle
  private updateDebug() {
    const debugToggle = document.getElementById('debug-toggle') as HTMLInputElement;
    if (debugToggle) {
      this.debug = debugToggle.checked;
    }

    if (this.component) {
      if (this.debug) {
        this.component.setAttribute('debug', 'true');
      } else {
        this.component.removeAttribute('debug');
      }
    }

    this.updateUI();
  }

  // Template ID methods
  private applyTemplateId() {
    const input = document.getElementById('templateid-input') as HTMLInputElement;
    if (input && input.value.trim()) {
      this.config.templateId = input.value.trim();
      this.templateIdEdited = true;
      if (this.component) {
        this.component.setAttribute('templateid', this.config.templateId);
      }
      this.updateUI();
    }
  }

  private showReportData() {
    const reportSection = document.getElementById('report-data-section');
    if (reportSection) {
      reportSection.style.display = 'block';
    }

    if (this.lastReportData) {
      const lastReportSection = document.getElementById('last-report-section');
      const lastReportContent = document.getElementById('last-report-content');
      if (lastReportSection && lastReportContent) {
        lastReportSection.style.display = 'block';
        lastReportContent.textContent = JSON.stringify(this.lastReportData, null, 2);
      }
    }

    if (this.retrievedReportData) {
      const retrievedReportSection = document.getElementById('retrieved-report-section');
      const retrievedReportContent = document.getElementById('retrieved-report-content');
      if (retrievedReportSection && retrievedReportContent) {
        retrievedReportSection.style.display = 'block';
        retrievedReportContent.textContent = JSON.stringify(this.retrievedReportData, null, 2);
      }
    }

    if (this.lastExtrasData) {
      const extrasSection = document.getElementById('extras-section');
      const extrasContent = document.getElementById('extras-content');
      if (extrasSection && extrasContent) {
        extrasSection.style.display = 'block';
        extrasContent.textContent = JSON.stringify(this.lastExtrasData, null, 2);
      }
    }
  }


  // Template Editor Methods
  private toggleTemplateEditor() {
    this.isEditingTemplate = !this.isEditingTemplate;

    const templatePreview = document.getElementById('template-preview');
    const templateEditor = document.getElementById('template-editor');
    const toggleBtn = document.getElementById('toggle-template-editor');
    const applyBtn = document.getElementById('apply-template');

    if (this.isEditingTemplate) {
      this.templateString = JSON.stringify(this.template, null, 2);
      const templateTextarea = document.getElementById('template-json-editor') as HTMLTextAreaElement;
      if (templateTextarea) {
        templateTextarea.value = this.templateString;
      }

      if (templatePreview) templatePreview.style.display = 'none';
      if (templateEditor) templateEditor.style.display = 'block';
      if (toggleBtn) toggleBtn.textContent = 'Cancel Edit';
      if (applyBtn) applyBtn.style.display = 'inline-flex';
    } else {
      if (templatePreview) templatePreview.style.display = 'block';
      if (templateEditor) templateEditor.style.display = 'none';
      if (toggleBtn) toggleBtn.textContent = 'Edit Template';
      if (applyBtn) applyBtn.style.display = 'none';
      this.templateError = '';
      this.updateTemplateError();
    }
  }

  private validateTemplate() {
    const templateTextarea = document.getElementById('template-json-editor') as HTMLTextAreaElement;
    if (!templateTextarea) return;

    this.templateString = templateTextarea.value;
    this.templateError = '';

    if (this.templateString.trim().length === 0) {
      this.templateError = 'Template cannot be empty';
    } else {
      try {
        JSON.parse(this.templateString);
      } catch (e) {
        this.templateError = `Invalid JSON: ${e instanceof Error ? e.message : 'Unknown error'}`;
      }
    }

    this.updateTemplateError();
    this.updateTemplateApplyButtonState();
  }

  private updateTemplateError() {
    const errorElement = document.getElementById('template-error');
    const templateTextarea = document.getElementById('template-json-editor') as HTMLTextAreaElement;

    if (errorElement) {
      if (this.templateError) {
        errorElement.textContent = this.templateError;
        errorElement.style.display = 'block';
      } else {
        errorElement.style.display = 'none';
      }
    }

    if (templateTextarea) {
      templateTextarea.className = this.templateError ? 'json-editor error' : 'json-editor';
    }
  }

  private updateTemplateApplyButtonState() {
    const applyBtn = document.getElementById('apply-template') as HTMLButtonElement;
    if (applyBtn) {
      applyBtn.disabled = !!this.templateError;
    }
  }

  private applyTemplate() {
    if (this.templateError) return;

    try {
      this.template = JSON.parse(this.templateString);
      this.templateEdited = true;
      this.updateComponentTemplate();
      this.toggleTemplateEditor();
      this.updateUI();
    } catch (e) {
      console.error('Error applying template:', e);
    }
  }

  private updateComponentTemplate() {
    if (this.component) {
      this.component.setAttribute('template', JSON.stringify(this.template));
    }
  }

  // Patient Data Editor Methods
  private togglePatientDataEditor() {
    this.isEditingPatientData = !this.isEditingPatientData;

    const patientDataPreview = document.getElementById('patientdata-preview');
    const patientDataEditor = document.getElementById('patientdata-editor');
    const toggleBtn = document.getElementById('toggle-patientdata-editor');
    const applyBtn = document.getElementById('apply-patientdata');

    if (this.isEditingPatientData) {
      this.patientDataString = JSON.stringify(this.patientData, null, 2);
      const patientDataTextarea = document.getElementById('patientdata-json-editor') as HTMLTextAreaElement;
      if (patientDataTextarea) {
        patientDataTextarea.value = this.patientDataString;
      }

      if (patientDataPreview) patientDataPreview.style.display = 'none';
      if (patientDataEditor) patientDataEditor.style.display = 'block';
      if (toggleBtn) toggleBtn.textContent = 'Cancel Edit';
      if (applyBtn) applyBtn.style.display = 'inline-flex';
    } else {
      if (patientDataPreview) patientDataPreview.style.display = 'block';
      if (patientDataEditor) patientDataEditor.style.display = 'none';
      if (toggleBtn) toggleBtn.textContent = 'Edit Patient Data';
      if (applyBtn) applyBtn.style.display = 'none';
      this.patientDataError = '';
      this.updatePatientDataError();
    }
  }

  private validatePatientData() {
    const patientDataTextarea = document.getElementById('patientdata-json-editor') as HTMLTextAreaElement;
    if (!patientDataTextarea) return;

    this.patientDataString = patientDataTextarea.value;
    this.patientDataError = '';

    if (this.patientDataString.trim().length === 0) {
      this.patientDataError = 'Patient Data cannot be empty';
    } else {
      try {
        JSON.parse(this.patientDataString);
      } catch (e) {
        this.patientDataError = `Invalid JSON: ${e instanceof Error ? e.message : 'Unknown error'}`;
      }
    }

    this.updatePatientDataError();
    this.updatePatientDataApplyButtonState();
  }

  private updatePatientDataError() {
    const errorElement = document.getElementById('patientdata-error');
    const patientDataTextarea = document.getElementById('patientdata-json-editor') as HTMLTextAreaElement;

    if (errorElement) {
      if (this.patientDataError) {
        errorElement.textContent = this.patientDataError;
        errorElement.style.display = 'block';
      } else {
        errorElement.style.display = 'none';
      }
    }

    if (patientDataTextarea) {
      patientDataTextarea.className = this.patientDataError ? 'json-editor error' : 'json-editor';
    }
  }

  private updatePatientDataApplyButtonState() {
    const applyBtn = document.getElementById('apply-patientdata') as HTMLButtonElement;
    if (applyBtn) {
      applyBtn.disabled = !!this.patientDataError;
    }
  }

  private applyPatientData() {
    if (this.patientDataError) return;

    try {
      this.patientData = JSON.parse(this.patientDataString);
      this.patientDataEdited = true;
      this.updateComponentPatientData();
      this.togglePatientDataEditor();
      this.updateUI();
    } catch (e) {
      console.error('Error applying Patient Data:', e);
    }
  }

  private updateComponentPatientData() {
    if (this.component) {
      this.component.setAttribute('patientdata', JSON.stringify(this.patientData));
    }
  }

  // Public getters for debugging
  public getLastReportData(): unknown {
    return this.lastReportData;
  }

  public getReports(): unknown[] {
    return this.reports;
  }

  public getComponentState() {
    return {
      isOpen: this.isOpen,
      sdkStatus: this.sdkStatus,
      sdkError: this.sdkError,
      componentInitialized: this.componentInitialized,
      hasReportHandler: !!this.getLastReportFn,
      reportCount: this.reports.length,
      sdkEventCount: this.sdkEventCount,
      debug: this.debug
    };
  }
}
