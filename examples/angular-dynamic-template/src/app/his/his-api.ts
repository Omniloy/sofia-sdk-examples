/**
 * The requests a real HIS front end makes to its own backend, simulated with
 * a delay so the loading state can be seen. Replace each function with your
 * own request; keep them asynchronous so the SofIA component waits for them.
 */
import { clone, JsonObject } from '../template/json';
import { Catalogs, Doctor, Patient } from './field-model';
import {
  CENTRES,
  DEFAULT_CATALOGS,
  LOGGED_IN_DOCTOR,
  REPORT_TYPES,
  templateIdFor,
} from './his-data';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What the HIS knows and the template needs, apart from the fields. */
export interface HisMetadata {
  /** The catalogs as they are right now in the HIS. */
  catalogs: Catalogs;
  /** The `templateid` of each template, by `<reportTypeId>@<centreId>`. */
  templateIds: Record<string, string>;
  /** Who is logged in: the HIS session. */
  user: Doctor;
}

/**
 * The catalogs, the template ids and the logged-in user. The ids the SofIA
 * component needs are HIS data like any other: the HIS knows who is logged in,
 * and every template (a report type at a centre) has its own id.
 */
export async function fetchMetadata(delayMs: number): Promise<HisMetadata> {
  await wait(delayMs);
  const templateIds: Record<string, string> = {};
  for (const report of REPORT_TYPES) {
    for (const centre of CENTRES) {
      templateIds[`${report.id}@${centre.id}`] = templateIdFor(report, centre);
    }
  }
  return {
    catalogs: clone(DEFAULT_CATALOGS as unknown as JsonObject) as unknown as Catalogs,
    templateIds,
    user: { ...LOGGED_IN_DOCTOR },
  };
}

/**
 * The `patientdata` of the SofIA component. In a real HIS this is one or
 * several requests for the chart; resolve only when ALL of them have finished.
 */
export async function fetchPatientData(patient: Patient, delayMs: number): Promise<JsonObject> {
  await wait(delayMs);
  return {
    fullName: patient.fullName,
    birthDate: patient.birthDate,
    extraData: { clinical_notes: patient.summary },
    // Drives the consent indicator in the SDK header (enabled per API key by Omniloy)
    signedConsent: { signed: true, date: '2026-03-01' },
  };
}
