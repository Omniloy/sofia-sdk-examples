/** What changed between the generated base and the final template, per field. */
import { deepEqual, isObject, Json, JsonObject } from './json';

export type FieldStatus = 'generated' | 'adjusted' | 'added' | 'removed';

export interface FieldSummary {
  key: string;
  label: string;
  /** Short description of the data type, e.g. `list of object (4 fields)`. */
  type: string;
  status: FieldStatus;
}

const propertiesOf = (template: JsonObject): JsonObject => {
  const properties = template['properties'];
  return isObject(properties) ? properties : {};
};

export function describeType(node: Json | undefined): string {
  if (!isObject(node)) return 'invalid';
  const type = typeof node['type'] === 'string' ? node['type'] : 'unknown';
  if (Array.isArray(node['enum'])) return `${type} · ${node['enum'].length} values`;
  if (type === 'array') return `list of ${describeType(node['items'])}`;
  if (type === 'object') {
    return `object (${Object.keys(propertiesOf(node)).length} fields)`;
  }
  if (typeof node['format'] === 'string') return `${type} · ${node['format']}`;
  return type;
}

export function summarizeFields(base: JsonObject, final: JsonObject): FieldSummary[] {
  const before = propertiesOf(base);
  const after = propertiesOf(final);
  const label = (key: string, node: Json | undefined) =>
    isObject(node) && typeof node['displayName'] === 'string' ? node['displayName'] : key;

  const summary: FieldSummary[] = Object.entries(after).map(([key, node]) => ({
    key,
    label: label(key, node),
    type: describeType(node),
    status: !(key in before) ? 'added' : deepEqual(before[key], node) ? 'generated' : 'adjusted',
  }));
  for (const [key, node] of Object.entries(before)) {
    if (!(key in after)) {
      summary.push({ key, label: label(key, node), type: describeType(node), status: 'removed' });
    }
  }
  return summary;
}
