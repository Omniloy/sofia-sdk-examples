/**
 * The adjustments the example starts with, so the "Template configuration"
 * tab is not empty. Edit them there; "Reset to examples" brings these back.
 */
import { AdjustmentStore } from './template.service';

export const DEFAULT_STORE: AdjustmentStore = {
  // Outpatient visit, at every centre
  outpatient_visit: {
    adjustment: {
      properties: {
        // Only the description changes: type, displayName… stay as generated
        present_illness: {
          description:
            'Onset, course, associated symptoms, previous treatments and response. Chronological narrative, in the past tense, without abbreviations.',
        },
        // A field of the form that the HIS metadata does not describe
        social_context: {
          type: 'string',
          displayName: 'Social context',
          description:
            'Living situation, occupation and support at home, only what is mentioned.',
        },
      },
    },
  },
  // Outpatient visit, at the Rehabilitation Centre only
  'outpatient_visit@rehabilitation_centre': {
    adjustment: {
      properties: {
        // The centre configured this field without guidance for SofIA
        physiotherapy_notes: {
          description: 'Exercises done in the session, tolerance and progress since the last one.',
        },
        // This centre does not prescribe in outpatient visits
        medications: null,
      },
    },
  },
};
