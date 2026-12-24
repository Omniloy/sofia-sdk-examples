/**
 * Step 1 — the base template, built in code from the HIS field metadata.
 *
 * Nothing here is specific to one report: the same function builds the
 * template of every report type and of every centre.
 */
import { Catalogs, HisField } from '../his/field-model';
import { JsonObject } from './json';

export interface GenerateInput {
  /** Template title, e.g. the report type id. */
  title: string;
  /** General rules of the report. */
  instructions: string;
  /** The fields of the form, in screen order. */
  fields: HisField[];
  /** The catalogs as they are in the HIS at this moment. */
  catalogs: Catalogs;
}

const TIME_PATTERN = '^([01]\\d|2[0-3]):[0-5]\\d$';

export function generateTemplate(input: GenerateInput): JsonObject {
  const { properties, required } = objectParts(input.fields, input.catalogs);
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: input.title,
    description: input.instructions,
    type: 'object',
    properties,
    required,
  };
}

/** `properties` and `required` of an object, from the fields it contains. */
function objectParts(fields: HisField[], catalogs: Catalogs) {
  const properties: JsonObject = {};
  const required: string[] = [];
  for (const field of fields) {
    // A field the metadata does not describe cannot be generated.
    if (field.inMetadata === false) continue;
    properties[field.key] = fieldSchema(field, catalogs);
    if (field.mandatory) required.push(field.key);
  }
  return { properties, required };
}

/** One HIS field as a JSON Schema property. */
function fieldSchema(field: HisField, catalogs: Catalogs): JsonObject {
  const schema: JsonObject = { ...typeSchema(field, catalogs), displayName: field.label };
  if (field.description) schema['description'] = field.description;
  return schema;
}

/** The control type decides the data type. This is the whole mapping. */
function typeSchema(field: HisField, catalogs: Catalogs): JsonObject {
  switch (field.control) {
    case 'text':
    case 'longtext':
      return { type: 'string' };
    case 'date':
      return { type: 'string', format: 'date' };
    case 'time':
      return { type: 'string', pattern: TIME_PATTERN };
    case 'integer':
      return { type: 'integer', ...range(field) };
    case 'decimal':
      return { type: 'number', ...range(field) };
    case 'checkbox':
      return { type: 'boolean' };
    case 'catalog':
      return catalogSchema(field, catalogs);
    case 'catalog-multi':
      return { type: 'array', items: catalogSchema(field, catalogs) };
    case 'group': {
      const { properties, required } = objectParts(field.children ?? [], catalogs);
      return { type: 'object', properties, ...(required.length ? { required } : {}) };
    }
    case 'list': {
      const { properties, required } = objectParts(field.children ?? [], catalogs);
      return {
        type: 'array',
        items: { type: 'object', properties, ...(required.length ? { required } : {}) },
      };
    }
  }
}

/** The values come from the catalog as it is now, never from a copy. */
function catalogSchema(field: HisField, catalogs: Catalogs): JsonObject {
  const values = (field.catalog && catalogs[field.catalog]?.values) || [];
  // An empty `enum` is not valid JSON Schema: an empty catalog is free text.
  return values.length ? { type: 'string', enum: [...values] } : { type: 'string' };
}

function range(field: HisField): JsonObject {
  return {
    ...(field.min !== undefined ? { minimum: field.min } : {}),
    ...(field.max !== undefined ? { maximum: field.max } : {}),
  };
}
