# SofIA SDK - React

This project demonstrates how to integrate the **SofIA SDK** into a **React 19** application using the `<Omniscribe>` React component, **TypeScript**, and **Vite**.

## What this example shows

- SofIA SDK integration using the `<Omniscribe>` React component
- Dynamic configuration with real-time debugging tools
- Complete development environment with SDK controls
- Event handling and state management with React hooks
- Running with Vite + React 19 + TypeScript 5.8

## Setup

### Prerequisites

- Node.js >= 22.12 (required by Vite 7)
- npm >= 8.x

### Configuration

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

```env
# VITE_BASE_URL is optional — Omniloy tells you whether your key needs it.
VITE_API_KEY='your-api-key'
VITE_BASE_URL='https://api.example.com/v1'
VITE_USER_ID='your-user-id'
VITE_PATIENT_ID='your-patient-id'
VITE_TEMPLATE_ID='your-template-id'
VITE_DEBUG=true
VITE_IS_OPEN=true
VITE_SIMULATED_PATIENT_DATA_DELAY_MS=1500
```

> **`VITE_USER_ID`, `VITE_PATIENT_ID` and `VITE_TEMPLATE_ID`** are the initial values of `userid`, `patientid` and `templateid`; the dev console can change them at runtime. `VITE_API_KEY`, `VITE_USER_ID` and `VITE_PATIENT_ID` are required: if one is missing or still a placeholder, the example shows an error instead of mounting the SDK. Without `VITE_TEMPLATE_ID` the SDK runs in chat-only mode.
>
> **`VITE_IS_OPEN`**: the widget starts open unless this is set to `false`.

> **`VITE_SIMULATED_PATIENT_DATA_DELAY_MS`** only exists in this example: it delays the (simulated) patient data request so you can see the loading state described in [Wait before mounting](#wait-before-mounting-loading-state). Set it to `0` to load immediately.
>
> **Important**: Replace placeholder values with actual credentials provided by Omniloy. The `wssurl` prop is no longer used — the transcription WebSocket URL is provided automatically by the settings API (deprecated and ignored since SDK 1.0.7).

### Installation & Run

```bash
npm install
npm run dev
```

Then open: http://localhost:5174

## Minimal Integration

Import `Omniscribe` from `@omniloy/sofia-sdk/react` and pass props directly — no refs, no imperative DOM:

```tsx
import { useState } from 'react';
import { Omniscribe, LanguageCode, type SdkEventSubscription } from '@omniloy/sofia-sdk/react';
import '@omniloy/sofia-sdk/react/index.css';

function MyComponent() {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <Omniscribe
      apikey="your-api-key"
      userid="user-123"
      patientid="patient-456"
      templateid="tpl-789"
      template={myTemplate}
      patientdata={myPatientData}
      isopen={isOpen}
      setIsOpen={setIsOpen}
      handleReport={(report) => console.log('Report:', report)}
      setGetLastReport={(fn) => { /* store fn; call it later to retrieve the last report */ }}
      onReportApply={(curated) => console.log('Curated report:', curated)}
      updateTemplate={() => ({ reason_for_consultation: 'From my EMR form' })}
      templateExtras={myTemplateExtras}
      handleExtras={(extras) => console.log('Extras:', extras)}
      eventSubscriptions={EVENT_SUBSCRIPTIONS}
      onEvent={(event) => console.log('SDK event:', event.name, event.payload)}
      language={LanguageCode.es}
    />
  );
}

// Module-level constant so the prop keeps a stable identity across renders
const EVENT_SUBSCRIPTIONS: SdkEventSubscription[] = ['recording.*', 'report.*']; // or ['*']
```

Types such as `SdkEvent`, `SdkEventSubscription` and `OmniscribeProps` are exported from `@omniloy/sofia-sdk/react`.

> If Omniloy tells you your key needs a base URL, add `baseurl="https://api.example.com/v1"`.

## How it works

1. **Import the React component and styles**:

```typescript
import { Omniscribe, LanguageCode } from '@omniloy/sofia-sdk/react';
import '@omniloy/sofia-sdk/react/index.css';
```

2. **Render `<Omniscribe>` with props**:

```tsx
<Omniscribe
  baseurl={config.baseUrl}
  apikey={config.apiKey}
  userid={userId}
  patientid={patientId}
  templateid={templateId}
  template={template}
  patientdata={patientData}
  isopen={isOpen}
  setIsOpen={setIsOpen}
  handleReport={handleReport}
  onReportApply={handleReportApply}
  updateTemplate={handleUpdateTemplate}
  insertionPreviewClassNames={{ panel: 'sofia-preview-panel' }}
  setGetLastReport={handleSetGetLastReport}
  onEvent={handleSdkEvent}
  eventSubscriptions={EVENT_SUBSCRIPTIONS}
  language={LanguageCode.es}
  debug={debug}
/>
```

3. **Handle callbacks with React state**:

```typescript
const handleReport = useCallback((report: unknown) => {
  console.log('Report received:', report);
}, []);

const handleSetGetLastReport = useCallback((fn: () => Promise<unknown>) => {
  // Store fn — call `await fn()` to retrieve the last report
}, []);
```

## Wait before mounting (loading state)

In a real EMR the values the SDK needs arrive from requests that finish at different times. Mount the component only when **all** of them have finished:

| Wait for | Why |
|----------|-----|
| The configuration: `apikey`, `userid`, `patientid` (and `baseurl` if your key needs it) | With an empty or `undefined` value the SDK cannot connect |
| The patient data, from every request that builds it | A component mounted before it sends messages and notes with no patient context |
| The template, if you load it with a request | Notes would be generated without it |

The loading effect in `src/App.tsx` does this:

```tsx
const [sdkStatus, setSdkStatus] = useState<'loading' | 'ready' | 'error'>('loading');

useEffect(() => {
  let cancelled = false;
  (async () => {
    try {
      const [, loadedTemplate] = await Promise.all([loadConfig(), loadTemplate()]);
      const loadedPatientData = await loadPatientData();
      if (cancelled) return;
      setTemplate(loadedTemplate);
      setPatientData(loadedPatientData);
      setSdkStatus('ready');          // <Omniscribe> is rendered now, with all its props
    } catch (error) {
      if (cancelled) return;
      setSdkError(error.message);
      setSdkStatus('error');          // nothing is rendered; "Retry" runs the effect again
    }
  })();
  return () => { cancelled = true; };
}, [loadAttempt]);
```

```tsx
{sdkStatus === 'loading' && <div role="status"><span className="spinner" /> Loading…</div>}
{sdkStatus === 'error' && <div role="alert">{sdkError} <button onClick={handleRetry}>Retry</button></div>}
{sdkStatus === 'ready' && <Omniscribe apikey={config.apiKey} patientdata={patientData} /* … */ />}
```

Rules the example follows:

- **Do not wait by time.** A delay does not tell you the data arrived. Wait for the promises of your requests.
- **Never pass a value that is missing.** Validate the configuration first; if something is missing, show an error instead of mounting.
- **A click before it is ready must not fail.** The "Open Sofia SDK" button remembers the click, shows a spinner and opens the widget when loading ends.
- **If loading fails, nothing stays mounted.** "Retry" loads everything again and mounts a new component.
- **Patient data is not a one-time value.** Send it again whenever it changes; the SDK uses the latest value for the next message or note.

## Props

### Required

| Prop         | Type     | Description                                                          |
|--------------|----------|----------------------------------------------------------------------|
| `apikey`     | string   | Authentication key                                                   |
| `userid`     | string   | Application user identifier                                         |
| `patientid`  | string   | Patient context                                                      |
| `template`   | object   | Template object for report generation                                |
| `templateid` | string   | Template identifier (both `template` and `templateid` needed for reports) |

### Optional

| Prop          | Type         | Description                                  |
|----------------------------|--------------|-------------------------------------------------------------------|
| `baseurl`                  | string       | SofIA API endpoint. Optional for some keys; Omniloy tells you if yours needs it |
| `isopen`                   | boolean      | Show/hide component                                               |
| `language`                 | LanguageCode | Interface language (e.g., `LanguageCode.es`, `LanguageCode.en_US`) |
| `debug`                    | boolean      | Enable debug logging                                              |
| `patientdata`              | object       | Patient information (see below)                                   |
| `insertionPreviewClassNames` | object     | Class-name overrides for the insertion preview modal (keys: `backdrop`, `panel`, `header`, `body`, `footer`, `group`, `row`, `gapRow`, `applyButton`, `cancelButton`) |
| `usermedicalspecialty`     | string       | (1.0.9+) Doctor's specialty, attached to tracked events for analytics. **All-lowercase** — the camelCase `userMedicalSpecialty` from 1.0.8 was renamed and is silently ignored |
| `templateExtras`           | object       | (1.0.9+) JSON Schema whose top-level properties define per-category extras action buttons (requires `handleExtras`) |
| `eventSubscriptions`       | `SdkEventSubscription[]` | (1.0.11+) Which events `onEvent` receives: exact names (`'recording.started'`), family wildcards (`'recording.*'`) or `'*'`. Without it no events are delivered |
| `hisversion`               | string       | (1.0.13+) Version of your HIS/EMR, sent as the `x-his-version` header. Printable ASCII, max 64 characters |

> **`wssurl` is deprecated and ignored** since SDK 1.0.7 — the transcription WebSocket URL is provided by the settings API. Don't pass it.

### Callbacks

| Prop                | Signature                                                  | Description                          |
|---------------------|------------------------------------------------------------|--------------------------------------|
| `handleReport`      | `(report: unknown) => void`                                | Receives generated reports (fallback when the insertion preview modal is disabled) |
| `onReportApply`     | `(curated: unknown) => void`                               | Receives the curated report when the doctor clicks **Apply** in the [insertion preview modal](https://omniloy.mintlify.app/sofia/en/sdk/insertion-preview). The modal is opt-in per API key on the backend |
| `updateTemplate`    | `() => Record<string, unknown> \| null \| Promise<…>`      | Returns the doctor's existing EMR content (keyed by template property id) so generation integrates it. See [Pre-fill from your EMR](https://omniloy.mintlify.app/sofia/en/sdk/update-template) |
| `setIsOpen`         | `(value: boolean \| (prev: boolean) => boolean) => void`   | Controls widget visibility           |
| `setGetLastReport`  | `(fn: () => Promise<unknown>) => void`                     | Exposes async function for last report |
| `handleExtras`      | `(extras: Array<Record<string, unknown>>) => void`         | (1.0.9+) Receives the extracted items when the user clicks an extras category button. Items arrive exactly as the `templateExtras` schema produced them — no field remapping |

| `onEvent`           | `(event: SdkEvent) => void`                                | (1.0.11+) Activity stream filtered by `eventSubscriptions`. Event families: `recording` (`started`, `stopped`, `audio_lost`, `microphone_disconnected`, `heartbeat`), `activity` (`interaction`, `typing`), `report` (`generation_started`, `settled`) and `lifecycle` (`ready`, `closed`). Each event carries `{ name, family, level, ts, seq, sdkVersion, sessionId, payload }`; payloads hold only enums, booleans and numbers — never clinical text or identifiers. |

> **Inactivity timeouts:** keep your session alive on `recording.heartbeat` (emitted every ~30s while audio is actually flowing), and never close the widget between `report.generation_started` and `report.settled`.

## Patient Data Structure

The `patientdata` prop accepts the following structure:

```typescript
type TPatientData = {
  fullName: string | undefined;
  birthDate: string | undefined;
  phone: string | undefined;
  address: string | undefined;
  extraData: Record<string, unknown> | undefined;
  // `aiUse` (SDK 1.0.10+): only 'refused' blocks recording and report generation
  signedConsent?: { signed: boolean; date: string; aiUse?: 'accepted' | 'refused' | 'pending' };
};
```

`birthDate` also drives the under-age rule and `signedConsent` the consent indicator — see [Consent, Minors and the Note Confirmation Pop-up](#consent-minors-and-the-note-confirmation-pop-up).

### `extraData` fields

| Field                   | Description                                                                                                        |
|-------------------------|--------------------------------------------------------------------------------------------------------------------|
| `medical_practice`      | The doctor's specialty (e.g., `"Cardiology"`, `"Pediatrics"`). Helps SofIA tailor responses to the clinical context |
| `patient_medical_notes` | Previous consultation notes. Include `url` fields if you want SofIA to cite the source                             |
| *(custom fields)*       | Any additional patient data relevant to the consultation (e.g., `allergies`, `medications`)                        |

### Example

```typescript
const patientData = {
  fullName: 'John Doe',
  birthDate: '01/15/1980',
  phone: '+1 555-123-4567',
  address: '123 Main St, Example City, USA',
  extraData: {
    medical_practice: 'Cardiology',
    patient_medical_notes: [
      {
        date: '2024-11-20',
        note: 'Patient presents with chest pain. ECG normal. Prescribed aspirin.',
        url: 'https://ehr.example.com/notes/12345',
      },
      {
        date: '2025-01-10',
        note: 'Follow-up visit. Chest pain resolved. Blood pressure 130/85.',
      },
    ],
    allergies: 'pollen, penicillin',
    medications: 'metformin, insulin, aspirin',
  },
  signedConsent: {
    signed: true,
    date: '2025-03-01',
  },
};
```

## Consent, Minors and the Note Confirmation Pop-up

Three behaviours are enabled per API key by Omniloy and driven by `patientdata` — no extra props:

- **Consent indicator** — `patientdata.signedConsent` (`{ signed, date, aiUse? }`) shows a *Signed / Unsigned consent* badge in the SDK header; `aiUse: 'refused'` blocks recording and report generation.
- **Under-age patients** — the SDK computes the age from `patientdata.birthDate` (prefer ISO `YYYY-MM-DD`) and, depending on the policy configured for your key, shows a **warning**, asks the doctor to **confirm**, or **blocks** recording and report generation.
- **Note confirmation pop-up (insertion preview)** — the doctor reviews and curates the generated note before it reaches your app; the result arrives via `onReportApply` instead of `handleReport`.

Full details in the [root README](../../README.md#compliance-features-driven-by-patient-data). The sample patient data in this example includes `signedConsent` so you can see the indicator once it is enabled for your key.

## Development Features

- **Runtime Controls**: Open/Close SDK, get reports
- **Loading State**: Spinner while the configuration, the template and the patient data load; error with retry if any of them fails
- **State Monitor**: Loading status, real-time SDK state, reports received and SDK event count
- **SDK Events**: Live log of the activity events delivered to `onEvent`
- **Template Editor**: Live JSON editing with validation
- **Template ID Input**: Set the template identifier
- **User ID / Patient ID Inputs**: Change session identifiers at runtime
- **Debug Toggle**: Enable/disable SDK debug mode
- **Patient Data Editor**: Edit patient context in real-time
- **Insertion Preview**: `onReportApply` receives the curated report (shown in *Report Data* → *Curated Report*) when the doctor clicks **Apply** in the preview modal. The modal is opt-in per API key on the backend; otherwise reports arrive via `handleReport`
- **EMR Pre-fill**: `updateTemplate` returns demo "existing EMR content" (keyed by real template property ids) so regeneration integrates it instead of producing an identical copy

## Key Files

- `src/main.tsx` - Entry point
- `src/App.tsx` - Complete integration with `<Omniscribe>` component & dev console
- `src/utils/config.ts` - Default patient data and template configuration
- `.env` - Environment configuration (gitignored)

## Tech Stack

- **Vite** 7
- **React** 19
- **TypeScript** 5.8
- **SofIA SDK**: `@omniloy/sofia-sdk/react`

## Troubleshooting

- **Component not loading**: Ensure SofIA SDK is installed: `npm install @omniloy/sofia-sdk`
- **Missing CSS**: Import `@omniloy/sofia-sdk/react/index.css` in your entry point
- **No generate button**: Both `template` AND `templateid` must be set for report generation
- **Session not updating**: Changing `userid` or `patientid` props triggers an automatic SDK remount

## Resources

- [SofIA SDK Documentation](https://omniloy.mintlify.app/en)
- [Report Issues](https://github.com/omniloy/sofia-sdk-examples/issues)
