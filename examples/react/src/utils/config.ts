import type { SdkEventSubscription } from '@omniloy/sofia-sdk/react';

export const DEFAULT_PATIENT_DATA = {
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

export const TEMPLATE_CONFIG = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'create_clinical_notes',
  description:
    "Generates clinical notes, possible diagnosis, treatments, reason for consultation, current illness, physical examination, comments and observations, treatment plan mentioned in the consultation transcript.",
  type: 'object',
  properties: {
    current_day: {
      type: 'string',
      description:
        'Returns date, including hours and minutes of the current date',
      required: ['current_day'],
    },
    next_date: {
      type: 'string',
      description:
        "Returns the date, including hours and minutes, of the next appointment discussed with the doctor. If it is mentioned, don't make it up.",
    },
    reason_for_consultation: {
      type: 'string',
      description:
        'Reason for consultation mentioned during the visit.',
    },
    summary: {
      type: 'string',
      description:
        'Summary of the consultation.',
    },
    present_illness: {
      type: 'string',
      description:
        'Current illness or condition discussed during the visit.',
    },
    comments_observations: {
      type: 'string',
      description:
        'Comments and observations from the consultation.',
    },
    treatment_plan: {
      type: 'string',
      description:
        'Treatment plan discussed during the consultation.',
    },
    vital_signs: {
      type: 'array',
      description:
        "A list of vital signs, each including a predefined name and its corresponding value. If reading the blood pressure is mentioned as '120 80,' do not interpret it as a decimal number (120.80). Always treat it as two separate values: the systolic (first number) and diastolic (second number).",
      items: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'The name of the vital sign.',
            enum: [
              'Systolic Blood Pressure (mmHg)',
              'Diastolic Blood Pressure (mmHg)',
              'Pulse (bpm)',
              'O2 Saturation (%)',
              'Temperature (C)',
              'Pain (scale)',
              'Respiratory Rate (rpm)',
              'Weight (Kg)',
              'Height (cm)',
              'Blood Glucose (mg/dl)',
            ],
          },
          value: {
            type: 'string',
            description: 'The value of the vital sign.',
          },
        },
      },
    },
    allergies: {
      type: 'object',
      properties: {
        allergies: {
          type: 'array',
          description: 'List of patient allergies.',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                description: 'Type of allergy.',
              },
              specific_type: {
                type: 'string',
                description: 'Specific allergy type.',
              },
              subtype: {
                type: 'string',
                description: 'Allergy subtype.',
              },
              observations: {
                type: 'string',
                description: 'Observations about the allergy.',
              },
            },
          },
        },
        intolerances: {
          type: 'array',
          description: 'List of patient intolerances.',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                description: 'Type of intolerance.',
              },
              observations: {
                type: 'string',
                description: 'Observations about the intolerance.',
              },
            },
          },
        },
      },
    },
    personal_history: {
      type: 'object',
      properties: {
        diseases: {
          type: 'array',
          description:
            'List of diseases mentioned by the user and their observations.',
          items: {
            type: 'object',
            properties: {
              name: {
                type: 'string',
                description: 'Name of the disease using the ICD-10.',
              },
              observations: {
                type: 'string',
                description:
                  'Additional observations about the mentioned disease.',
              },
            },
          },
        },
      },
    },
    family_history: {
      type: 'object',
      properties: {
        family_diseases: {
          type: 'array',
          description: 'Family disease history.',
          items: {
            type: 'object',
            properties: {
              relationship: {
                type: 'string',
                enum: [
                  'Mother',
                  'Father',
                  'Brother',
                  'Sister',
                  'Grandmother',
                  'Grandfather',
                  'Great-grandmother',
                  'Great-grandfather',
                  'Aunt',
                  'Uncle',
                  'Granddaughter',
                  'Grandson',
                  'Niece',
                  'Nephew',
                  'Other',
                ],
              },
              name: {
                type: 'string',
                description: 'Name of the disease using the ICD-10.',
              },
            },
          },
        },
      },
    },
    diagnosis: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          code: {
            type: 'string',
            description:
              'Diagnosis code using ICD-10, being as specific as possible with the information provided.',
          },
          name: {
            type: 'string',
            description: 'Name of the disease using the ICD-10.',
          },
          description: {
            type: 'string',
            description: 'Justification or description of the diagnosis.',
          },
        },
        required: ['code', 'name', 'description'],
      },
      description:
        'List the diagnosis(es) determined during this medical consultation, including name, description (justification) and ICD-10 code, if applicable. If no diagnosis is specified, suggest the most likely possibilities based on the conversation. Do not include previous diagnoses recorded in the personal history.',
      model: 'diagnostico',
    },
    clinical_notes: {
      type: 'string',
      description:
        'Clinical notes from the consultation.',
    },
  },
};

// Which SDK activity events `onEvent` receives (SDK 1.0.11+): exact names
// ('recording.started'), family wildcards ('recording.*') or '*' for everything.
// Families: recording, activity, report, lifecycle. Keep this a module-level
// constant so the prop keeps a stable identity across renders.
export const EVENT_SUBSCRIPTIONS: SdkEventSubscription[] = ['*'];

// Extras schema (SDK 1.0.9) — each top-level property under `properties` becomes
// one action button in the SDK chat footer (first two inline, the rest behind an
// overflow menu). Clicking a button extracts only that category from the
// transcript and delivers the items to `handleExtras` exactly as produced —
// the SDK does no field remapping, so the item shape is whatever you define here.
export const TEMPLATE_EXTRAS_CONFIG = {
  title: 'consultation_extras',
  description:
    'Extract the follow-up actions the doctor explicitly mentioned during the consultation, grouped by category. Only include actions the doctor explicitly requested. Return an empty array for any category not mentioned.',
  type: 'object',
  additionalProperties: false,
  required: ['appointments', 'tests', 'referrals'],
  properties: {
    appointments: {
      type: 'array',
      description: 'Follow-up appointments or check-ups the doctor asked to schedule.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'description'],
        properties: {
          type: {
            type: 'string',
            description: "Appointment type. E.g. 'follow_up', 'check_up'.",
          },
          description: {
            type: 'string',
            description: "Readable description. E.g. 'Follow-up visit in one month to assess progress'.",
          },
        },
      },
    },
    tests: {
      type: 'array',
      description: 'Diagnostic tests (laboratory, imaging) the doctor ordered.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'description'],
        properties: {
          type: {
            type: 'string',
            description: "Test type. E.g. 'laboratory', 'imaging'.",
          },
          description: {
            type: 'string',
            description: "Readable description. E.g. 'Complete blood panel with lipid profile'.",
          },
        },
      },
    },
    referrals: {
      type: 'array',
      description: 'Referrals to other specialties the doctor indicated.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'description'],
        properties: {
          type: {
            type: 'string',
            description: "Target specialty. E.g. 'cardiology'.",
          },
          description: {
            type: 'string',
            description: "Readable description. E.g. 'Refer to cardiology for new-onset murmur'.",
          },
        },
      },
    },
  },
};
