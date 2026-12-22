/**
 * Step 2 — the implementation team's adjustments, applied on top of the base.
 *
 * An adjustment has the same shape as a template and contains only what
 * changes (JSON Merge Patch, RFC 7386):
 *   - a key that exists in the base overrides what it specifies
 *   - a key that does not exist is added
 *   - a key set to `null` is removed
 *   - arrays (an `enum`, `required`) are replaced as a whole
 */
import { clone, isObject, Json, JsonObject } from './json';

export function applyAdjustment(base: JsonObject, adjustment: JsonObject): JsonObject {
  return pruneRequired(mergePatch(base, adjustment) as JsonObject);
}

export function mergePatch(target: Json | undefined, patch: Json): Json {
  if (!isObject(patch)) return clone(patch);
  const result: JsonObject = isObject(target) ? clone(target) : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = mergePatch(result[key], value);
  }
  return result;
}

/**
 * Removing a mandatory field would leave its key in `required` and make the
 * template invalid. Done here so nobody has to remember it.
 */
export function pruneRequired(schema: JsonObject): JsonObject {
  const result = clone(schema);
  const visit = (node: Json | undefined) => {
    if (!isObject(node)) return;
    const properties = node['properties'];
    if (isObject(properties)) {
      const required = node['required'];
      if (Array.isArray(required)) {
        node['required'] = required.filter(
          (key) => typeof key === 'string' && key in properties
        );
      }
      Object.values(properties).forEach(visit);
    }
    visit(node['items']);
  };
  visit(result);
  return result;
}

/**
 * What in an adjustment does nothing, or probably not what was meant. A merge
 * never fails, so a key in the wrong place would pass in silence: the usual
 * slip is to write a field next to "properties" instead of inside it.
 */
export function adjustmentWarnings(base: JsonObject, adjustment: JsonObject): string[] {
  const warnings: string[] = [];
  const visit = (target: Json | undefined, patch: JsonObject, path: string) => {
    const at = (key: string) => (path ? `${path}.${key}` : key);
    const fields = isObject(target) && isObject(target['properties']) ? target['properties'] : null;
    for (const [key, value] of Object.entries(patch)) {
      const exists = isObject(target) && key in target;
      if (!exists && fields && key in fields) {
        // A field key at the level of "properties"
        warnings.push(
          `"${at(key)}" is a field, but it is written next to "properties", so it does not reach the field. Move it inside "${at('properties')}".`
        );
      } else if (value === null && !exists) {
        warnings.push(`"${at(key)}" is set to null, but there is nothing with that key to remove.`);
      } else if (isObject(value)) {
        visit(isObject(target) ? target[key] : undefined, value, at(key));
      }
    }
  };
  visit(base, adjustment, '');
  return warnings;
}

/** The adjustments and replacements that apply to one report at one centre. */
export interface TemplateLayers {
  /** For this report type at every centre. */
  reportAdjustment?: JsonObject;
  /** For this report type at this centre only. Applied last. */
  centreAdjustment?: JsonObject;
  /** A whole template for this report type, instead of the generated one. */
  reportReplacement?: JsonObject;
  /** A whole template for this report type at this centre. */
  centreReplacement?: JsonObject;
}

export type TemplateSource = 'generated' | 'report-replacement' | 'centre-replacement';

export interface ComposedTemplate {
  template: JsonObject;
  source: TemplateSource;
}

/**
 * Order of precedence:
 *   1. a full replacement for this centre, used as it is
 *   2. a full replacement for the report, used as it is
 *   3. generated base + report adjustment + centre adjustment
 */
export function composeTemplate(base: JsonObject, layers: TemplateLayers): ComposedTemplate {
  if (layers.centreReplacement) {
    return { template: clone(layers.centreReplacement), source: 'centre-replacement' };
  }
  if (layers.reportReplacement) {
    return { template: clone(layers.reportReplacement), source: 'report-replacement' };
  }
  let template = base;
  if (layers.reportAdjustment) template = applyAdjustment(template, layers.reportAdjustment);
  if (layers.centreAdjustment) template = applyAdjustment(template, layers.centreAdjustment);
  return { template: clone(template), source: 'generated' };
}
