/**
 * The content of the example HIS: catalogs, field registry, report types,
 * centres and one patient. In a real HIS all of this lives in its database;
 * it is here so the example runs on its own.
 */
import { Catalogs, Centre, Doctor, HisField, Patient, ReportType } from './field-model';

export const DEFAULT_CATALOGS: Catalogs = {
  chief_complaint: {
    label: 'Chief complaints',
    values: [
      'Abdominal pain',
      'Chest pain',
      'Cough',
      'Dizziness',
      'Fever',
      'Headache',
      'Low back pain',
      'Shortness of breath',
    ],
  },
  severity: {
    label: 'Severity',
    values: ['Mild', 'Moderate', 'Severe', 'Life-threatening'],
  },
  confirmation: {
    label: 'Diagnosis confirmation',
    values: ['Provisional', 'Confirmed'],
  },
  dose_unit: {
    label: 'Dose units',
    values: ['mg', 'g', 'mcg', 'ml', 'IU', 'puffs'],
  },
  frequency: {
    label: 'Medication frequency',
    values: [
      'Once a day',
      'Every 12 hours',
      'Every 8 hours',
      'Every 6 hours',
      'Once a week',
      'When needed',
    ],
  },
  allergen: {
    label: 'Allergens',
    values: ['Penicillin', 'NSAIDs', 'Latex', 'Iodinated contrast', 'Pollen'],
  },
  discharge_destination: {
    label: 'Discharge destinations',
    values: ['Home', 'Nursing home', 'Another hospital', 'Rehabilitation centre'],
  },
  mobility_level: {
    label: 'Mobility levels (Rehabilitation Centre)',
    values: ['Independent', 'Walks with aid', 'Wheelchair', 'Bedbound'],
  },
};

// ---- Fields defined once and reused -----------------------------------
// `comments` and `severity` appear in several lists. Each one is a single
// definition: change it here and every report that uses it changes.

const COMMENTS: HisField = {
  key: 'comments',
  label: 'Comments',
  control: 'text',
  description: 'Nuances in one sentence. Leave it out if there are none.',
};

const SEVERITY: HisField = {
  key: 'severity',
  label: 'Severity',
  control: 'catalog',
  catalog: 'severity',
  description:
    'Severity of THIS item, only if it is stated about it. Do not copy the severity of another item.',
};

const ICD10_CODE: HisField = {
  key: 'icd10_code',
  label: 'ICD-10 code',
  control: 'text',
  description:
    'ICD-10 code. If the doctor dictates a code, use exactly that one; otherwise deduce it from the name.',
};

/** Every field the HIS has, by key. A report type lists the ones it shows. */
export const FIELD_REGISTRY: Record<string, HisField> = {
  chief_complaints: {
    key: 'chief_complaints',
    label: 'Chief complaints',
    control: 'list',
    mandatory: true,
    description:
      'Reasons for the visit that match the HIS catalog, one per entry. Add an entry only when it clearly matches a catalog value.',
    children: [
      {
        key: 'name',
        label: 'Complaint',
        control: 'catalog',
        catalog: 'chief_complaint',
        mandatory: true,
        description: 'Catalog value, copied literally.',
      },
      SEVERITY,
      {
        key: 'duration',
        label: 'Duration',
        control: 'text',
        description: 'How long THIS complaint has lasted, as short text: "3 days", "2 weeks".',
      },
      COMMENTS,
    ],
  },
  present_illness: {
    key: 'present_illness',
    label: 'History of present illness',
    control: 'longtext',
    mandatory: true,
    description:
      'Onset, course, associated symptoms, previous treatments and response. Chronological narrative.',
  },
  past_medical_history: {
    key: 'past_medical_history',
    label: 'Past medical history',
    control: 'list',
    description: 'Previous diagnoses that can be coded, one per entry.',
    children: [
      {
        key: 'name',
        label: 'Diagnosis',
        control: 'text',
        mandatory: true,
        description: 'Name of the diagnosis as it appears in ICD-10.',
      },
      ICD10_CODE,
      {
        key: 'event_date',
        label: 'Date',
        control: 'date',
        description: 'Only if a date, a month and year or a year is given. Never later than today.',
      },
      COMMENTS,
    ],
  },
  allergies: {
    key: 'allergies',
    label: 'Allergies',
    control: 'catalog-multi',
    catalog: 'allergen',
    description: 'Known allergies that match the catalog. Empty list if none is mentioned.',
  },
  physical_examination: {
    key: 'physical_examination',
    label: 'Physical examination',
    control: 'longtext',
    description: 'Findings by system, only the ones the doctor said.',
  },
  vital_signs: {
    key: 'vital_signs',
    label: 'Vital signs',
    control: 'group',
    description: 'Vital signs measured in this visit. Include a value only if it is stated.',
    children: [
      { key: 'systolic', label: 'Systolic (mmHg)', control: 'integer', min: 50, max: 260,
        description: 'Systolic blood pressure in mmHg.',
      },
      { key: 'diastolic', label: 'Diastolic (mmHg)', control: 'integer', min: 30, max: 160,
        description: 'Diastolic blood pressure in mmHg.',
      },
      { key: 'heart_rate', label: 'Heart rate (bpm)', control: 'integer', min: 20, max: 250,
        description: 'Heart rate in beats per minute.',
      },
      { key: 'temperature', label: 'Temperature (°C)', control: 'decimal', min: 30, max: 45,
        description: 'Body temperature in degrees Celsius.',
      },
    ],
  },
  diagnoses: {
    key: 'diagnoses',
    label: 'Diagnoses',
    control: 'list',
    mandatory: true,
    description: 'Diagnoses of this episode, one per entry. At most one with is_primary true.',
    children: [
      {
        key: 'name',
        label: 'Diagnosis',
        control: 'text',
        mandatory: true,
        description: 'Name of the diagnosis as it appears in ICD-10.',
      },
      ICD10_CODE,
      {
        key: 'is_primary',
        label: 'Primary',
        control: 'checkbox',
        description: 'true only for the main diagnosis of the episode.',
      },
      {
        key: 'confirmation',
        label: 'Confirmation',
        control: 'catalog',
        catalog: 'confirmation',
        description: '"Provisional" for a suspicion still to be confirmed; "Confirmed" otherwise.',
      },
      SEVERITY,
      COMMENTS,
    ],
  },
  medications: {
    key: 'medications',
    label: 'Medication',
    control: 'list',
    description: 'Medication prescribed or adjusted in this visit, one drug per entry.',
    children: [
      {
        key: 'name',
        label: 'Drug',
        control: 'text',
        mandatory: true,
        description: 'Active ingredient and strength, not the brand name.',
      },
      { key: 'dose', label: 'Dose', control: 'decimal', min: 0, description: 'Dose per intake.' },
      {
        key: 'dose_unit',
        label: 'Unit',
        control: 'catalog',
        catalog: 'dose_unit',
        description: 'Unit of the dose.',
      },
      {
        key: 'frequency',
        label: 'Frequency',
        control: 'catalog',
        catalog: 'frequency',
        description: 'Chosen from the list and copied literally. For "twice a day" use "Every 12 hours".',
      },
      {
        key: 'long_term',
        label: 'Long term',
        control: 'checkbox',
        description: 'true for a chronic or long-term treatment.',
      },
      COMMENTS,
    ],
  },
  plan: {
    key: 'plan',
    label: 'Plan',
    control: 'longtext',
    description: 'Treatment, tests requested, care and instructions for the patient.',
  },
  follow_up_date: {
    key: 'follow_up_date',
    label: 'Follow-up date',
    control: 'date',
    description: 'Date of the next visit, only if the doctor gives a specific or computable date.',
  },
  follow_up_time: {
    key: 'follow_up_time',
    label: 'Follow-up time',
    control: 'time',
    description: 'Time of the next visit, only if it is mentioned.',
  },
  discharge_summary: {
    key: 'discharge_summary',
    label: 'Discharge summary',
    control: 'longtext',
    mandatory: true,
    description: 'Course during the stay, condition at discharge and pending issues.',
  },
  discharge_destination: {
    key: 'discharge_destination',
    label: 'Discharge destination',
    control: 'catalog',
    catalog: 'discharge_destination',
    description: 'Where the patient goes after discharge, only if it is stated.',
  },
  // On the screen, but missing from the metadata: the generator cannot see it.
  social_context: {
    key: 'social_context',
    label: 'Social context',
    control: 'longtext',
    inMetadata: false,
  },
};

export const REPORT_TYPES: ReportType[] = [
  {
    id: 'outpatient_visit',
    templateId: 'angular-dynamic-outpatient-visit',
    label: 'Outpatient visit',
    instructions:
      'Extract the sections of an outpatient visit note from the consultation. Write in a concise clinical style. Never invent: if a section is not mentioned, leave it empty.',
    fieldKeys: [
      'chief_complaints',
      'present_illness',
      'allergies',
      'physical_examination',
      'vital_signs',
      'diagnoses',
      'medications',
      'plan',
      'follow_up_date',
      'social_context',
    ],
  },
  {
    id: 'inpatient_assessment',
    templateId: 'angular-dynamic-inpatient-assessment',
    label: 'Inpatient assessment',
    instructions:
      'Extract the sections of the admission assessment from the consultation. Write in a concise clinical style. Never invent: if a section is not mentioned, leave it empty.',
    fieldKeys: [
      'chief_complaints',
      'present_illness',
      'past_medical_history',
      'allergies',
      'physical_examination',
      'vital_signs',
      'diagnoses',
      'plan',
    ],
  },
  {
    id: 'discharge_report',
    templateId: 'angular-dynamic-discharge-report',
    label: 'Discharge report',
    instructions:
      'Extract the sections of the discharge report from the consultation. Write in a concise clinical style. Never invent: if a section is not mentioned, leave it empty.',
    fieldKeys: [
      'diagnoses',
      'discharge_summary',
      'medications',
      'discharge_destination',
      'follow_up_date',
      'follow_up_time',
    ],
  },
];

/**
 * The `templateid` of a report type at a centre. A template id must be unique
 * per template within an API key. Each centre has a different template for
 * the same report (its own fields and adjustments), and in this example all
 * the centres share one API key, so the id carries the centre too. A HIS where
 * every centre has its own API key could use the report's id alone.
 */
export const templateIdFor = (report: ReportType, centre: Centre): string =>
  `${report.templateId}--${centre.id.replace(/_/g, '-')}`;

export const CENTRES: Centre[] = [
  { id: 'general_hospital', label: 'General Hospital', customFields: [] },
  {
    id: 'childrens_clinic',
    label: "Children's Clinic",
    customFields: [
      {
        reportTypeIds: ['outpatient_visit', 'inpatient_assessment'],
        field: {
          key: 'weight_kg',
          label: 'Weight (kg)',
          control: 'decimal',
          min: 0,
          max: 150,
          centreField: true,
          description: 'Weight of the child in kilograms, only if it is measured or stated.',
        },
      },
      {
        reportTypeIds: ['outpatient_visit', 'inpatient_assessment'],
        field: {
          key: 'guardian_present',
          label: 'Guardian present',
          control: 'checkbox',
          centreField: true,
          description: 'true if a parent or legal guardian is present in the consultation.',
        },
      },
    ],
  },
  {
    id: 'rehabilitation_centre',
    label: 'Rehabilitation Centre',
    customFields: [
      {
        reportTypeIds: ['outpatient_visit', 'inpatient_assessment', 'discharge_report'],
        field: {
          key: 'mobility_level',
          label: 'Mobility level',
          control: 'catalog',
          catalog: 'mobility_level',
          centreField: true,
          description: 'Current mobility of the patient, chosen from the list.',
        },
      },
      {
        reportTypeIds: ['outpatient_visit', 'inpatient_assessment'],
        // Configured by the centre without guidance for SofIA: the validation
        // warns about it and an adjustment can add the description.
        field: {
          key: 'physiotherapy_notes',
          label: 'Physiotherapy notes',
          control: 'longtext',
          centreField: true,
        },
      },
    ],
  },
];

/** Who is logged in. Its id is the `userid` of the SofIA component. */
export const LOGGED_IN_DOCTOR: Doctor = {
  id: 'angular-dynamic-doctor-0001',
  fullName: 'Dr. Alex Rivera',
  specialty: 'internal_medicine',
};

/** The patients of the example. The id of the open one is the `patientid`. */
export const PATIENTS: Patient[] = [
  {
    id: 'angular-dynamic-patient-0001',
    fullName: 'Jane Doe',
    birthDate: '1980-01-15',
    summary: 'Hypertension, type 2 diabetes. Allergic to penicillin.',
  },
  {
    id: 'angular-dynamic-patient-0002',
    fullName: 'John Smith',
    birthDate: '1957-06-02',
    summary: 'COPD, former smoker. Total hip replacement in 2019.',
  },
];
