/**
 * Example only: a made-up report with the shape a template asks for, to try
 * how the HIS maps a report back to its form without calling SofIA.
 */
import { isObject, Json, JsonObject } from './json';

export function sampleReport(template: JsonObject): JsonObject {
  const properties = template['properties'];
  const report: JsonObject = {};
  if (!isObject(properties)) return report;
  for (const [key, node] of Object.entries(properties)) report[key] = sampleValue(node, key);
  return report;
}

function sampleValue(node: Json, key: string): Json {
  if (!isObject(node)) return null;
  const values = node['enum'];
  if (Array.isArray(values) && values.length) return values[0];
  switch (node['type']) {
    case 'string':
      if (node['format'] === 'date') return '2026-01-15';
      if (typeof node['pattern'] === 'string') return '09:30';
      return `Sample text for ${key.replace(/_/g, ' ')}`;
    case 'integer':
    case 'number': {
      const min = typeof node['minimum'] === 'number' ? node['minimum'] : 0;
      const max = typeof node['maximum'] === 'number' ? node['maximum'] : min + 100;
      return Math.round((min + max) / 2);
    }
    case 'boolean':
      return true;
    case 'array':
      return [sampleValue(node['items'] ?? null, key)];
    case 'object': {
      const properties = node['properties'];
      const value: JsonObject = {};
      if (isObject(properties)) {
        for (const [child, schema] of Object.entries(properties)) {
          value[child] = sampleValue(schema, child);
        }
      }
      return value;
    }
    default:
      return null;
  }
}
