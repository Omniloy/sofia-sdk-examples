/**
 * The HIS field metadata: what the HIS already knows about each field of a
 * form. The template generator reads nothing else.
 */

/** The kinds of control a HIS form can have. */
export type ControlType =
  | 'text'
  | 'longtext'
  | 'date'
  | 'time'
  | 'integer'
  | 'decimal'
  | 'checkbox'
  | 'catalog'
  | 'catalog-multi'
  | 'group'
  | 'list';

export interface HisField {
  /** Field id. It is the property key in the template and in the report. */
  key: string;
  /** What the clinician reads on the screen. */
  label: string;
  control: ControlType;
  /** Guidance for SofIA. Written once per field by the implementation team. */
  description?: string;
  mandatory?: boolean;
  /** Catalog id, for `catalog` and `catalog-multi` controls. */
  catalog?: string;
  min?: number;
  max?: number;
  /** Fields of a `group` (one object) or of a `list` (one object per row). */
  children?: HisField[];
  /**
   * `false` simulates a field that exists on the screen but that the HIS
   * metadata does not describe, so the generator cannot see it. The
   * implementation team adds it to the template with an adjustment.
   */
  inMetadata?: boolean;
  /** Set on fields a centre configured for itself. */
  centreField?: boolean;
}

export interface Catalog {
  label: string;
  values: string[];
}

export type Catalogs = Record<string, Catalog>;

export interface ReportType {
  id: string;
  label: string;
  /**
   * Id of this report's template, stored in the HIS with the report type. The
   * template of a centre gets its own id from it (see `templateIdFor`).
   */
  templateId: string;
  /** General rules of the report: the `description` of the template. */
  instructions: string;
  /** Keys of the registry fields this form has, in screen order. */
  fieldKeys: string[];
}

export interface Centre {
  id: string;
  label: string;
  /** Fields this centre added, and the report types that show them. */
  customFields: Array<{ field: HisField; reportTypeIds: string[] }>;
}

/** The professional logged in to the HIS. */
export interface Doctor {
  /** Internal id, never personal data. It is the `userid` of the component. */
  id: string;
  fullName: string;
  specialty: string;
}

export interface Patient {
  /** Internal id, never personal data. It is the `patientid` of the component. */
  id: string;
  fullName: string;
  birthDate: string;
  summary: string;
}
