/**
 * Step 3 — check the resulting template before it reaches SofIA. Everything
 * in a template can be edited by hand, so nothing is assumed to be right.
 */
import { isObject, Json, JsonObject } from './json';

export interface TemplateIssue {
  level: 'error' | 'warning';
  /** Where it is, e.g. `diagnoses[].severity`. Empty for the template itself. */
  path: string;
  message: string;
}

const TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object'];

export function validateTemplate(template: JsonObject): TemplateIssue[] {
  const issues: TemplateIssue[] = [];
  const error = (path: string, message: string) => issues.push({ level: 'error', path, message });
  const warning = (path: string, message: string) =>
    issues.push({ level: 'warning', path, message });

  if (template['type'] !== 'object') error('', 'The template "type" must be "object".');
  if (typeof template['$schema'] !== 'string') {
    warning('', 'The template has no "$schema" (expected JSON Schema draft-07).');
  }
  const properties = template['properties'];
  if (!isObject(properties) || Object.keys(properties).length === 0) {
    error('', 'The template needs at least one field in "properties".');
    return issues;
  }

  const checkObject = (node: JsonObject, path: string) => {
    const props = node['properties'];
    if (!isObject(props)) {
      if (path) warning(path, 'Object without "properties": SofIA cannot know what it contains.');
      return;
    }
    const required = node['required'];
    if (required !== undefined) {
      if (!Array.isArray(required)) {
        error(path, '"required" must be a list of field keys.');
      } else {
        for (const key of required) {
          if (typeof key !== 'string' || !(key in props)) {
            error(path, `"required" names "${String(key)}", which is not in "properties".`);
          }
        }
      }
    }
    for (const [key, child] of Object.entries(props)) {
      checkField(child, path ? `${path}.${key}` : key);
    }
  };

  /** `isItems`: the node is the "items" of a list, which needs no description of its own. */
  const checkField = (node: Json, path: string, isItems = false) => {
    if (!isObject(node)) {
      error(path, 'A field must be an object with at least a "type".');
      return;
    }
    const type = node['type'];
    if (typeof type !== 'string' || !TYPES.includes(type)) {
      error(path, `Unknown or missing "type" (${JSON.stringify(type ?? null)}).`);
      return;
    }
    const described = typeof node['description'] === 'string' && node['description'].trim() !== '';
    if (!isItems && !described) {
      warning(path, 'No "description": SofIA only has the field name to go on.');
    }
    const values = node['enum'];
    if (values !== undefined) {
      if (!Array.isArray(values) || values.length === 0) {
        error(path, '"enum" must be a list with at least one value.');
      } else if (new Set(values.map((v) => JSON.stringify(v))).size !== values.length) {
        error(path, '"enum" has repeated values.');
      }
    }
    if (type === 'object') checkObject(node, path);
    // The entries of a list get the same checks as a field: type, enum, nesting
    if (type === 'array') {
      const items = node['items'];
      if (!isObject(items)) error(path, 'A list needs "items" describing each entry.');
      else checkField(items, `${path}[]`, true);
    }
  };

  checkObject(template, '');
  return issues;
}

export const hasErrors = (issues: TemplateIssue[]): boolean =>
  issues.some((issue) => issue.level === 'error');
