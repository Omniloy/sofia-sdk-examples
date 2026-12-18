import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_PATIENT_DATA,
  EVENT_SUBSCRIPTIONS,
  TEMPLATE_CONFIG,
  TEMPLATE_EXTRAS_CONFIG,
} from './utils/config.ts';
import { LanguageCode, Omniscribe, type SdkEvent } from '@omniloy/sofia-sdk/react';
import '@omniloy/sofia-sdk/react/index.css';

const config = {
  // baseUrl is optional — Omniloy tells you whether your key needs it.
  baseUrl: import.meta.env.VITE_BASE_URL,
  apiKey: import.meta.env.VITE_API_KEY,
  // Initial ids (the dev console can change them at runtime).
  userId: import.meta.env.VITE_USER_ID,
  patientId: import.meta.env.VITE_PATIENT_ID,
  templateId: import.meta.env.VITE_TEMPLATE_ID,
  // Optional (SDK 1.0.9+) — doctor's specialty, attached to tracked events for analytics.
  userMedicalSpecialty: import.meta.env.VITE_USER_MEDICAL_SPECIALTY,
  // Optional (SDK 1.0.13+) — version of your HIS/EMR, sent as the `x-his-version` header.
  hisVersion: import.meta.env.VITE_HIS_VERSION,
};

// How many SDK events the dev console keeps on screen.
const MAX_EVENT_LOG = 50;

/** Loading state of everything the SDK needs. */
type SdkStatus = 'loading' | 'ready' | 'error';

/** An error about the credentials, so the banner can say who provides them. */
class ConfigError extends Error {}

/**
 * 1 of 3 — the configuration (API key, base URL, user and patient ids). Here
 * it comes from `.env`, so it only has to be checked; in a real EMR this is the
 * request to your own backend. Never render <Omniscribe> with an empty,
 * undefined or placeholder `apikey` / `userid` / `patientid` — the SDK cannot
 * connect with them. `VITE_BASE_URL` is optional, so it is not checked.
 */
async function loadConfig() {
  const required = {
    VITE_API_KEY: config.apiKey,
    VITE_USER_ID: config.userId,
    VITE_PATIENT_ID: config.patientId,
  };
  const names = Object.keys(required) as Array<keyof typeof required>;

  const missing = names.filter((name) => {
    const value = required[name];
    return typeof value !== 'string' || value.trim() === '';
  });
  if (missing.length > 0) {
    throw new ConfigError(`Missing required configuration: ${missing.join(', ')}. Copy .env.example to .env and add your credentials.`);
  }

  // The values `.env.example` ships with
  const placeholders = ['YOUR_API_KEY', 'YOUR_USER_ID', 'YOUR_PATIENT_ID', 'YOUR_TEMPLATE_ID'];
  const invalid: string[] = names.filter((name) => placeholders.includes(required[name]));
  if (placeholders.includes(config.templateId)) invalid.push('VITE_TEMPLATE_ID');
  if (invalid.length > 0) {
    throw new ConfigError(`Placeholder credentials detected for: ${invalid.join(', ')}. Copy .env.example to .env and replace placeholder values with your credentials.`);
  }
}

/**
 * 2 of 3 — the patient data. In a real EMR this is one or several requests for
 * the chart (history, allergies, labs…); resolve only when ALL of them have
 * finished. Here it is simulated with a delay
 * (`VITE_SIMULATED_PATIENT_DATA_DELAY_MS` in `.env`) so the loading state can
 * be seen.
 */
async function loadPatientData() {
  const delay = Number(import.meta.env.VITE_SIMULATED_PATIENT_DATA_DELAY_MS) || 0;
  await new Promise((resolve) => setTimeout(resolve, delay));
  return { ...DEFAULT_PATIENT_DATA };
}

/**
 * 3 of 3 — the template. Here it is a constant; in a real EMR that requests it,
 * await that request so the component waits for it too.
 */
async function loadTemplate() {
  return { ...TEMPLATE_CONFIG };
}

function App() {
  // Loading state of everything the SDK needs. <Omniscribe> is only rendered
  // while this is 'ready'.
  const [sdkStatus, setSdkStatus] = useState<SdkStatus>('loading');
  const [sdkError, setSdkError] = useState<{ message: string; isConfig: boolean } | null>(null);
  // The user clicked "Open" before everything was loaded: open as soon as it is.
  const [openRequested, setOpenRequested] = useState(false);
  const openRequestedRef = useRef(false);
  // Changes on every "Retry", which runs the loading effect again.
  const [loadAttempt, setLoadAttempt] = useState(0);
  // Dev console only: the template / patient data were edited by hand, so
  // "Retry" keeps them instead of replacing them with the loaded ones.
  const templateEdited = useRef(false);
  const patientDataEdited = useRef(false);

  // SDK state
  const [isOpen, setIsOpen] = useState(import.meta.env.VITE_IS_OPEN !== 'false');
  const [reports, setReports] = useState<unknown[]>([]);
  const [lastReportData, setLastReportData] = useState<unknown>(null);
  const [curatedReportData, setCuratedReportData] = useState<unknown>(null);
  const [retrievedReportData, setRetrievedReportData] = useState<unknown>(null);
  const [extrasData, setExtrasData] = useState<unknown>(null);
  const [getLastReportFn, setGetLastReportFn] = useState<(() => Promise<unknown>) | null>(null);
  const [sdkEvents, setSdkEvents] = useState<SdkEvent[]>([]);
  const [sdkEventCount, setSdkEventCount] = useState(0);

  // Configuration
  const [debug, setDebug] = useState(import.meta.env.VITE_DEBUG === 'true');
  const [template, setTemplate] = useState({ ...TEMPLATE_CONFIG });
  const [patientData, setPatientData] = useState({ ...DEFAULT_PATIENT_DATA });
  const [templateId, setTemplateId] = useState<string>(config.templateId || '');
  const [userId, setUserId] = useState<string>(config.userId || '');
  const [patientId, setPatientId] = useState<string>(config.patientId || '');

  // Template editor
  const [isEditingTemplate, setIsEditingTemplate] = useState(false);
  const [templateString, setTemplateString] = useState('');
  const [templateError, setTemplateError] = useState('');

  // Template ID editor
  const [templateIdInput, setTemplateIdInput] = useState('');

  // User ID / Patient ID editors
  const [userIdInput, setUserIdInput] = useState(userId);
  const [patientIdInput, setPatientIdInput] = useState(patientId);

  // Patient data editor
  const [isEditingPatientData, setIsEditingPatientData] = useState(false);
  const [patientDataString, setPatientDataString] = useState('');
  const [patientDataError, setPatientDataError] = useState('');

  // Load everything the SDK needs and only then render it:
  //   1. the configuration  2. the patient data  3. the template
  // If any of them fails nothing is rendered, the error is shown and the user
  // can retry.
  useEffect(() => {
    // Set when the effect is replaced (Retry, unmount): its result is ignored.
    let cancelled = false;

    (async () => {
      try {
        const [, loadedTemplate] = await Promise.all([loadConfig(), loadTemplate()]);
        const loadedPatientData = await loadPatientData();
        if (cancelled) return;

        // Dev console only: values edited by hand survive a retry
        if (!templateEdited.current) setTemplate(loadedTemplate);
        if (!patientDataEdited.current) setPatientData(loadedPatientData);

        // The user asked to open it while it was loading
        if (openRequestedRef.current) {
          openRequestedRef.current = false;
          setOpenRequested(false);
          setIsOpen(true);
        }

        // Everything is here: render <Omniscribe> with all its props
        setSdkStatus('ready');
      } catch (error) {
        if (cancelled) return;
        console.error('Error loading the Sofia SDK:', error);
        openRequestedRef.current = false;
        setOpenRequested(false);
        setSdkError({
          message: error instanceof Error ? error.message : 'Could not load the Sofia SDK.',
          isConfig: error instanceof ConfigError,
        });
        setSdkStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadAttempt]);

  // "Retry": unmount the SDK and load everything again
  const handleRetry = () => {
    setSdkStatus('loading');
    setSdkError(null);
    setGetLastReportFn(null);
    setLoadAttempt((prev) => prev + 1);
  };

  const handleToggleIsOpen = () => {
    // Clicked before the configuration and the patient data arrived: remember
    // it (the button shows a spinner) and open once everything is loaded.
    if (sdkStatus === 'loading') {
      openRequestedRef.current = true;
      setOpenRequested(true);
      return;
    }
    if (sdkStatus !== 'ready') return;
    setIsOpen((prev) => !prev);
  };

  // ===== SDK Callbacks =====

  const handleReport = useCallback((report: unknown) => {
    setLastReportData(report);
    setReports((prev) => [...prev, report]);
  }, []);

  const handleSetGetLastReport = useCallback((fn: () => Promise<unknown>) => {
    setGetLastReportFn(() => fn);
  }, []);

  // Insertion preview: receives the curated report when the doctor clicks Apply.
  // The modal only renders when the backend enables it for your API key; otherwise
  // reports arrive via handleReport (the fallback above).
  const handleReportApply = useCallback((curated: unknown) => {
    setCuratedReportData(curated);
    setReports((prev) => [...prev, curated]);
  }, []);

  // updateTemplate: hand the SDK the doctor's existing EMR content so regeneration
  // integrates it instead of producing an identical copy. Keys must match template
  // property ids (see TEMPLATE_CONFIG in ./utils/config.ts).
  const handleUpdateTemplate = useCallback(
    () => ({
      reason_for_consultation: 'Follow-up for chest pain reported last visit.',
      treatment_plan: 'Continue aspirin 100mg daily; review in 2 weeks.',
    }),
    [],
  );

  // Extras (SDK 1.0.9): fired when the user clicks a category button (defined by
  // the templateExtras schema). Items arrive exactly as the schema produced them —
  // a real EMR would map them to orders/bookings; the dev console just displays them.
  const handleExtras = useCallback((extras: Array<Record<string, unknown>>) => {
    setExtrasData(extras);
  }, []);

  // Activity stream (SDK 1.0.11+): typed, PHI-free events about what is happening
  // inside the widget, filtered by the `eventSubscriptions` prop. A real host uses
  // them to drive an inactivity timeout, e.g. keep the session alive on
  // 'recording.heartbeat' (every ~30s while audio flows) and never close the widget
  // between 'report.generation_started' and 'report.settled'. The dev console just
  // logs them.
  const handleSdkEvent = useCallback((event: SdkEvent) => {
    setSdkEventCount((prev) => prev + 1);
    setSdkEvents((prev) => [event, ...prev].slice(0, MAX_EVENT_LOG));
  }, []);

  // Get last report
  const handleGetLastReport = async () => {
    if (getLastReportFn) {
      try {
        const report = await getLastReportFn();
        setRetrievedReportData(report);
      } catch (error) {
        console.error('Error getting last report:', error);
      }
    }
  };

  // Template editor
  const handleToggleTemplateEditor = () => {
    if (!isEditingTemplate) {
      setTemplateString(JSON.stringify(template, null, 2));
      setTemplateError('');
    }
    setIsEditingTemplate((prev) => !prev);
  };

  const handleTemplateChange = (value: string) => {
    setTemplateString(value);
    if (value.trim().length === 0) {
      setTemplateError('Template cannot be empty');
    } else {
      try {
        JSON.parse(value);
        setTemplateError('');
      } catch (e) {
        setTemplateError(`Invalid JSON: ${e instanceof Error ? e.message : 'Unknown error'}`);
      }
    }
  };

  const handleApplyTemplate = () => {
    if (templateError) return;
    try {
      setTemplate(JSON.parse(templateString));
      templateEdited.current = true;
      setIsEditingTemplate(false);
    } catch (e) {
      console.error('Error applying template:', e);
    }
  };

  // Template ID
  const handleApplyTemplateId = () => {
    if (templateIdInput.trim()) {
      setTemplateId(templateIdInput.trim());
    }
  };

  // Patient data editor
  const handleTogglePatientDataEditor = () => {
    if (!isEditingPatientData) {
      setPatientDataString(JSON.stringify(patientData, null, 2));
      setPatientDataError('');
    }
    setIsEditingPatientData((prev) => !prev);
  };

  const handlePatientDataChange = (value: string) => {
    setPatientDataString(value);
    if (value.trim().length === 0) {
      setPatientDataError('Patient Data cannot be empty');
    } else {
      try {
        JSON.parse(value);
        setPatientDataError('');
      } catch (e) {
        setPatientDataError(`Invalid JSON: ${e instanceof Error ? e.message : 'Unknown error'}`);
      }
    }
  };

  const handleApplyPatientData = () => {
    if (patientDataError) return;
    try {
      setPatientData(JSON.parse(patientDataString));
      patientDataEdited.current = true;
      setIsEditingPatientData(false);
    } catch (e) {
      console.error('Error applying patient data:', e);
    }
  };

  return (
    <div className="container">
      {/* Header */}
      <header className="header">
        <div className="header-content">
          <div className="header-logo">
            <img src="/assets/logo.svg" alt="Omniloy" className="omniloy-logo" />
          </div>
          <div className="header-text">
            <h1>SofIA SDK - React</h1>
            <p>
              Live development environment with dynamic configuration, real-time debugging tools,
              and complete SDK integration patterns.{' '}
              <a href="https://omniloy.mintlify.app/en" target="_blank" rel="noopener noreferrer">
                View docs
              </a>
            </p>
          </div>
        </div>
      </header>

      {/* Loading error: nothing is rendered when the configuration, the template or the patient data fails to load */}
      {sdkStatus === 'error' && (
        <div className="sdk-error" role="alert">
          <strong>Sofia SDK could not be loaded</strong>
          <p>{sdkError?.message}</p>
          {sdkError?.isConfig && (
            <p>
              Contact <a href="mailto:enrique.alcazar@omniloy.com">enrique.alcazar@omniloy.com</a>{' '}
              to obtain credentials.
            </p>
          )}
          <button type="button" className="btn btn-outline" onClick={handleRetry}>
            Retry
          </button>
        </div>
      )}

      {/* Sofia Component — rendered declaratively via JSX, only once everything it needs has loaded */}
      <div className="sofia-wrapper">
        {sdkStatus === 'loading' && (
          <div className="sdk-loading" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" />
            <span>Loading configuration and patient data…</span>
          </div>
        )}

        {sdkStatus === 'ready' && (
          <Omniscribe
            baseurl={config.baseUrl}
            apikey={config.apiKey}
            userid={userId}
            patientid={patientId}
            templateid={templateId}
            template={template}
            templateExtras={TEMPLATE_EXTRAS_CONFIG}
            usermedicalspecialty={config.userMedicalSpecialty || undefined}
            hisversion={config.hisVersion || undefined}
            patientdata={patientData}
            isopen={isOpen}
            setIsOpen={setIsOpen}
            handleReport={handleReport}
            onReportApply={handleReportApply}
            handleExtras={handleExtras}
            updateTemplate={handleUpdateTemplate}
            insertionPreviewClassNames={{ panel: 'sofia-preview-panel' }}
            setGetLastReport={handleSetGetLastReport}
            onEvent={handleSdkEvent}
            eventSubscriptions={EVENT_SUBSCRIPTIONS}
            debug={debug}
            language={LanguageCode.es}
          />
        )}
      </div>

      {/* Debug Controls */}
      <div className="debug-section">
        <div className="section-header">
          <h2>SDK Development Console</h2>
        </div>
        <div className="debug-panel">
          {/* SDK Runtime Controls */}
          <div className="control-group">
            <h3>SDK Runtime Controls</h3>
            <div className="controls">
              {/* Clicking while it loads does not fail: the button shows a
                  spinner and the SDK opens as soon as it is ready */}
              <button
                className="btn btn-primary"
                disabled={sdkStatus === 'error' || openRequested}
                aria-busy={openRequested}
                onClick={handleToggleIsOpen}
              >
                {openRequested ? (
                  <>
                    <span className="spinner spinner-inline" aria-hidden="true" /> Opening Sofia SDK…
                  </>
                ) : sdkStatus === 'ready' && isOpen ? (
                  'Close Sofia SDK'
                ) : (
                  'Open Sofia SDK'
                )}
              </button>
              <button
                className="btn btn-secondary"
                disabled={!getLastReportFn}
                onClick={handleGetLastReport}
              >
                Get Last Report
              </button>
            </div>
          </div>

          {/* SDK State Monitor */}
          <div className="control-group">
            <h3>SDK State Monitor</h3>
            <div className="status-grid">
              <div className="status-item">
                <span className="status-label">Loading:</span>
                <span
                  className={`status-value ${
                    sdkStatus === 'ready' ? 'success' : sdkStatus === 'error' ? 'error' : 'neutral'
                  }`}
                >
                  {sdkStatus === 'ready' ? 'Ready' : sdkStatus === 'error' ? 'Error' : 'Loading…'}
                </span>
              </div>
              <div className="status-item">
                <span className="status-label">SDK State:</span>
                <span className={`status-value ${isOpen ? 'success' : 'neutral'}`}>
                  {isOpen ? 'Open' : 'Closed'}
                </span>
              </div>
              <div className="status-item">
                <span className="status-label">Report Handler:</span>
                <span className={`status-value ${getLastReportFn ? 'success' : 'error'}`}>
                  {getLastReportFn ? 'Registered' : 'Not Available'}
                </span>
              </div>
              <div className="status-item">
                <span className="status-label">Reports Received:</span>
                <span className="status-value neutral">{reports.length}</span>
              </div>
              <div className="status-item">
                <span className="status-label">SDK Events:</span>
                <span className="status-value neutral">{sdkEventCount}</span>
              </div>
            </div>
          </div>

          {/* Template Configuration */}
          <div className="control-group">
            <div className="tools-args-header">
              <h3>Template Configuration</h3>
              <div className="tools-args-controls">
                <button className="btn btn-outline" onClick={handleToggleTemplateEditor}>
                  {isEditingTemplate ? 'Cancel Edit' : 'Edit Template'}
                </button>
                {isEditingTemplate && (
                  <button
                    className="btn btn-primary"
                    disabled={!!templateError}
                    onClick={handleApplyTemplate}
                  >
                    Apply Changes
                  </button>
                )}
              </div>
            </div>

            {!isEditingTemplate && (
              <div className="tools-args-section">
                <div className="tools-args-preview">
                  <h4>Current Template:</h4>
                  <pre className="json-display">{JSON.stringify(template, null, 2)}</pre>
                </div>
              </div>
            )}

            {isEditingTemplate && (
              <div className="tools-args-editor">
                <div className="editor-header">
                  <h4>Edit Template JSON:</h4>
                </div>
                <textarea
                  className={`json-editor ${templateError ? 'error' : ''}`}
                  value={templateString}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  placeholder="Enter valid JSON for template configuration..."
                />
                {templateError && <div className="error-message">{templateError}</div>}
                <div className="editor-footer">
                  <small className="editor-hint">
                    Define the JSON Schema template for report generation (valid JSON required)
                  </small>
                </div>
              </div>
            )}
          </div>

          {/* Template ID */}
          <div className="control-group">
            <div className="tools-args-header">
              <h3>Template ID</h3>
              <div className="tools-args-controls">
                <button className="btn btn-primary" onClick={handleApplyTemplateId}>
                  Apply
                </button>
              </div>
            </div>
            <div className="templateid-section">
              <div className="templateid-preview">
                <span className="status-label">Current Template ID:</span>
                <span className="status-value neutral">{templateId || 'Not set'}</span>
              </div>
              <div className="templateid-editor">
                <input
                  type="text"
                  className="title-input"
                  value={templateIdInput}
                  onChange={(e) => setTemplateIdInput(e.target.value)}
                  placeholder="Enter template ID..."
                />
              </div>
            </div>
          </div>

          {/* User ID */}
          <div className="control-group">
            <div className="tools-args-header">
              <h3>User ID</h3>
              <div className="tools-args-controls">
                <button className="btn btn-primary" onClick={() => { if (userIdInput.trim()) setUserId(userIdInput.trim()); }}>
                  Apply
                </button>
              </div>
            </div>
            <div className="templateid-section">
              <div className="templateid-preview">
                <span className="status-label">Current User ID:</span>
                <span className="status-value neutral">{userId || 'Not set'}</span>
              </div>
              <div className="templateid-editor">
                <input
                  type="text"
                  className="title-input"
                  value={userIdInput}
                  onChange={(e) => setUserIdInput(e.target.value)}
                  placeholder="Enter user ID..."
                />
              </div>
            </div>
          </div>

          {/* Patient ID */}
          <div className="control-group">
            <div className="tools-args-header">
              <h3>Patient ID</h3>
              <div className="tools-args-controls">
                <button className="btn btn-primary" onClick={() => { if (patientIdInput.trim()) setPatientId(patientIdInput.trim()); }}>
                  Apply
                </button>
              </div>
            </div>
            <div className="templateid-section">
              <div className="templateid-preview">
                <span className="status-label">Current Patient ID:</span>
                <span className="status-value neutral">{patientId || 'Not set'}</span>
              </div>
              <div className="templateid-editor">
                <input
                  type="text"
                  className="title-input"
                  value={patientIdInput}
                  onChange={(e) => setPatientIdInput(e.target.value)}
                  placeholder="Enter patient ID..."
                />
              </div>
            </div>
          </div>

          {/* Debug Toggle */}
          <div className="control-group">
            <div className="config-header">
              <h3>Debug Mode</h3>
            </div>
            <div className="config-section">
              <div className="toggle-control">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    checked={debug}
                    onChange={() => setDebug((prev) => !prev)}
                  />
                  <span className="toggle-text">Debug Mode: {debug ? 'ON' : 'OFF'}</span>
                </label>
                <div className="toggle-description">
                  Enable debug logging in the SDK console output
                </div>
              </div>
            </div>
          </div>

          {/* Patient Data Configuration */}
          <div className="control-group">
            <div className="patient-data-header">
              <h3>Patient Data Configuration</h3>
              <div className="patient-data-controls">
                <button className="btn btn-outline" onClick={handleTogglePatientDataEditor}>
                  {isEditingPatientData ? 'Cancel Edit' : 'Edit Patient Data'}
                </button>
                {isEditingPatientData && (
                  <button
                    className="btn btn-primary"
                    disabled={!!patientDataError}
                    onClick={handleApplyPatientData}
                  >
                    Apply Changes
                  </button>
                )}
              </div>
            </div>

            {!isEditingPatientData && (
              <div className="patient-data-section">
                <div className="patient-data-preview">
                  <h4>Current Patient Data:</h4>
                  <pre className="json-display">{JSON.stringify(patientData, null, 2)}</pre>
                </div>
              </div>
            )}

            {isEditingPatientData && (
              <div className="patient-data-editor">
                <div className="editor-section">
                  <h4>Edit Patient Data JSON:</h4>
                  <textarea
                    className={`json-editor ${patientDataError ? 'error' : ''}`}
                    value={patientDataString}
                    onChange={(e) => handlePatientDataChange(e.target.value)}
                    placeholder="Enter valid JSON for patient data..."
                  />
                  {patientDataError && <div className="error-message">{patientDataError}</div>}
                  <div className="editor-footer">
                    <small className="editor-hint">
                      Define patient information for the Sofia SDK (valid JSON required)
                    </small>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SDK Events (onEvent) */}
          <div className="control-group">
            <div className="tools-args-header">
              <h3>SDK Events (onEvent)</h3>
              <div className="tools-args-controls">
                <button
                  className="btn btn-outline"
                  onClick={() => {
                    setSdkEvents([]);
                    setSdkEventCount(0);
                  }}
                >
                  Clear
                </button>
              </div>
            </div>
            <pre className="json-display">
              {sdkEvents.length
                ? sdkEvents
                    .map((e) => `${new Date(e.ts).toLocaleTimeString()}  ${e.name}  ${JSON.stringify(e.payload)}`)
                    .join('\n')
                : 'No events yet — start a recording or type in the chat.'}
            </pre>
          </div>

          {/* Report Data */}
          {(lastReportData !== null ||
            curatedReportData !== null ||
            retrievedReportData !== null ||
            extrasData !== null) && (
            <div className="control-group">
              <h3>Report Data</h3>

              {lastReportData !== null && (
                <div className="data-section">
                  <h4>Last Received Report:</h4>
                  <pre className="json-display">{JSON.stringify(lastReportData, null, 2)}</pre>
                </div>
              )}

              {curatedReportData !== null && (
                <div className="data-section">
                  <h4>Curated Report (insertion preview → onReportApply):</h4>
                  <pre className="json-display">{JSON.stringify(curatedReportData, null, 2)}</pre>
                </div>
              )}

              {retrievedReportData !== null && (
                <div className="data-section">
                  <h4>Retrieved Report:</h4>
                  <pre className="json-display">
                    {JSON.stringify(retrievedReportData, null, 2)}
                  </pre>
                </div>
              )}

              {extrasData !== null && (
                <div className="data-section">
                  <h4>Extras (handleExtras):</h4>
                  <pre className="json-display">{JSON.stringify(extrasData, null, 2)}</pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
