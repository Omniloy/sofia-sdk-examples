import { Catalogs, HisField } from '../his/field-model';
import {
  adjustmentWarnings,
  applyAdjustment,
  composeTemplate,
  mergePatch,
} from './apply-adjustment';
import { generateTemplate } from './generate-template';
import { JsonObject } from './json';
import { sampleReport } from './sample-report';
import { summarizeFields } from './template-summary';
import { hasErrors, validateTemplate } from './validate-template';

const catalogs: Catalogs = {
  severity: { label: 'Severity', values: ['Mild', 'Moderate', 'Severe'] },
  empty: { label: 'Empty', values: [] },
};

const fields: HisField[] = [
  { key: 'summary', label: 'Summary', control: 'longtext', mandatory: true, description: 'Text.' },
  { key: 'visit_date', label: 'Date', control: 'date', description: 'Date.' },
  { key: 'visit_time', label: 'Time', control: 'time', description: 'Time.' },
  { key: 'age', label: 'Age', control: 'integer', min: 0, max: 120, description: 'Age.' },
  { key: 'weight', label: 'Weight', control: 'decimal', min: 0, description: 'Weight.' },
  { key: 'chronic', label: 'Chronic', control: 'checkbox', description: 'Flag.' },
  { key: 'severity', label: 'Severity', control: 'catalog', catalog: 'severity', description: 'Sev.' },
  { key: 'tags', label: 'Tags', control: 'catalog-multi', catalog: 'severity', description: 'Tags.' },
  { key: 'free', label: 'Free', control: 'catalog', catalog: 'empty', description: 'Free.' },
  {
    key: 'vitals',
    label: 'Vitals',
    control: 'group',
    description: 'Vitals.',
    children: [{ key: 'pulse', label: 'Pulse', control: 'integer', description: 'Pulse.' }],
  },
  {
    key: 'diagnoses',
    label: 'Diagnoses',
    control: 'list',
    mandatory: true,
    description: 'List.',
    children: [
      { key: 'name', label: 'Name', control: 'text', mandatory: true, description: 'Name.' },
      { key: 'severity', label: 'Severity', control: 'catalog', catalog: 'severity', description: 'S.' },
    ],
  },
  { key: 'screen_only', label: 'Screen only', control: 'text', inMetadata: false },
];

const build = (): JsonObject =>
  generateTemplate({ title: 'visit', instructions: 'Rules.', fields, catalogs });

// Jasmine's matcher types recurse without end on the recursive Json type
const check = (value: unknown) => expect<unknown>(value);

const props = (template: JsonObject) => template['properties'] as JsonObject;

describe('generateTemplate', () => {
  it('writes the JSON Schema envelope', () => {
    const template = build();
    check(template['$schema']).toBe('http://json-schema.org/draft-07/schema#');
    check(template['title']).toBe('visit');
    check(template['description']).toBe('Rules.');
    check(template['type']).toBe('object');
  });

  it('maps every control type to its data type', () => {
    const p = props(build());
    check(p['summary']).toEqual({ type: 'string', displayName: 'Summary', description: 'Text.' });
    check((p['visit_date'] as JsonObject)['format']).toBe('date');
    check((p['visit_time'] as JsonObject)['pattern']).toBeDefined();
    check(p['age']).toEqual({
      type: 'integer', minimum: 0, maximum: 120, displayName: 'Age', description: 'Age.',
    });
    check((p['weight'] as JsonObject)['type']).toBe('number');
    check((p['chronic'] as JsonObject)['type']).toBe('boolean');
    check((p['severity'] as JsonObject)['enum']).toEqual(['Mild', 'Moderate', 'Severe']);
    check((p['tags'] as JsonObject)['items']).toEqual({
      type: 'string', enum: ['Mild', 'Moderate', 'Severe'],
    });
    check(((p['vitals'] as JsonObject)['properties'] as JsonObject)['pulse']).toBeDefined();
    const items = (p['diagnoses'] as JsonObject)['items'] as JsonObject;
    check(items['type']).toBe('object');
    check(items['required']).toEqual(['name']);
  });

  it('takes required from the mandatory flag', () => {
    check(build()['required']).toEqual(['summary', 'diagnoses']);
  });

  it('reads the catalog as it is at that moment', () => {
    const changed: Catalogs = { ...catalogs, severity: { label: 'Severity', values: ['Low', 'High'] } };
    const template = generateTemplate({ title: 't', instructions: '', fields, catalogs: changed });
    check((props(template)['severity'] as JsonObject)['enum']).toEqual(['Low', 'High']);
  });

  it('turns an empty catalog into free text instead of an empty enum', () => {
    check(props(build())['free']).toEqual({ type: 'string', displayName: 'Free', description: 'Free.' });
  });

  it('skips a field the metadata does not describe', () => {
    check('screen_only' in props(build())).toBeFalse();
  });

  it('gives a template without errors', () => {
    check(hasErrors(validateTemplate(build()))).toBeFalse();
  });
});

describe('applyAdjustment', () => {
  it('changes only what the adjustment names', () => {
    const result = applyAdjustment(build(), { properties: { summary: { description: 'New.' } } });
    check(props(result)['summary']).toEqual({
      type: 'string', displayName: 'Summary', description: 'New.',
    });
    check(props(result)['age']).toEqual(props(build())['age']);
  });

  it('reaches a nested field without rewriting its parent', () => {
    const result = applyAdjustment(build(), {
      properties: { diagnoses: { items: { properties: { name: { description: 'Nested.' } } } } },
    });
    const items = (props(result)['diagnoses'] as JsonObject)['items'] as JsonObject;
    const nested = items['properties'] as JsonObject;
    check((nested['name'] as JsonObject)['description']).toBe('Nested.');
    check((nested['name'] as JsonObject)['type']).toBe('string');
    check(nested['severity']).toBeDefined();
  });

  it('adds a field that is not in the base', () => {
    const result = applyAdjustment(build(), {
      properties: { screen_only: { type: 'string', description: 'Added.' } },
    });
    check(props(result)['screen_only']).toEqual({ type: 'string', description: 'Added.' });
  });

  it('removes a field set to null, and its key from required', () => {
    const result = applyAdjustment(build(), { properties: { summary: null } });
    check('summary' in props(result)).toBeFalse();
    check(result['required']).toEqual(['diagnoses']);
    check(hasErrors(validateTemplate(result))).toBeFalse();
  });

  it('replaces a list as a whole', () => {
    const result = applyAdjustment(build(), { properties: { severity: { enum: ['Mild'] } } });
    check((props(result)['severity'] as JsonObject)['enum']).toEqual(['Mild']);
  });

  it('does not modify the base', () => {
    const base = build();
    const copy = JSON.stringify(base);
    applyAdjustment(base, { properties: { summary: null, extra: { type: 'string' } } });
    check(JSON.stringify(base)).toBe(copy);
  });

  it('mergePatch follows RFC 7386 for non-object patches', () => {
    check(mergePatch({ a: 1 }, ['x'])).toEqual(['x']);
    check(mergePatch('text', { a: null, b: 2 })).toEqual({ b: 2 });
  });
});

describe('adjustmentWarnings', () => {
  it('says nothing about an adjustment that does what it says', () => {
    check(
      adjustmentWarnings(build(), {
        description: 'New rules.',
        properties: {
          summary: { description: 'x' },
          age: null,
          extra: { type: 'string' },
          diagnoses: { items: { properties: { severity: null } } },
        },
      })
    ).toEqual([]);
  });

  it('points at a field written next to "properties" instead of inside it', () => {
    const removed = adjustmentWarnings(build(), { properties: {}, summary: null });
    check(removed.length).toBe(1);
    check(removed[0]).toContain('"summary" is a field');
    const changed = adjustmentWarnings(build(), { age: { description: 'x' } });
    check(changed[0]).toContain('Move it inside "properties"');
    // …and the template is indeed untouched
    check(applyAdjustment(build(), { summary: null })['properties']).toEqual(build()['properties']);
  });

  it('finds the same slip inside a list', () => {
    const warnings = adjustmentWarnings(build(), { properties: { diagnoses: { items: { name: null } } } });
    check(warnings[0]).toContain('"properties.diagnoses.items.properties"');
  });

  it('reports a null for a key that does not exist', () => {
    const warnings = adjustmentWarnings(build(), { properties: { not_a_field: null } });
    check(warnings).toEqual([
      '"properties.not_a_field" is set to null, but there is nothing with that key to remove.',
    ]);
  });
});

describe('composeTemplate', () => {
  const base = build();

  it('applies the report adjustment and then the centre one', () => {
    const { template, source } = composeTemplate(base, {
      reportAdjustment: { properties: { summary: { description: 'Report.' }, age: null } },
      centreAdjustment: { properties: { summary: { description: 'Centre.' } } },
    });
    check(source).toBe('generated');
    check((props(template)['summary'] as JsonObject)['description']).toBe('Centre.');
    check('age' in props(template)).toBeFalse();
  });

  it('uses a full replacement as it is, the centre one first', () => {
    const report = { type: 'object', properties: { a: { type: 'string' } } };
    const centre = { type: 'object', properties: { b: { type: 'string' } } };
    const adjustments = { reportAdjustment: { properties: { a: null } } };
    check(composeTemplate(base, { ...adjustments, reportReplacement: report })).toEqual({
      template: report, source: 'report-replacement',
    });
    check(
      composeTemplate(base, { ...adjustments, reportReplacement: report, centreReplacement: centre })
    ).toEqual({ template: centre, source: 'centre-replacement' });
  });
});

describe('validateTemplate', () => {
  const errors = (template: JsonObject) =>
    validateTemplate(template).filter((issue) => issue.level === 'error');

  it('needs an object with at least one field', () => {
    check(errors({ type: 'object', properties: {} }).length).toBe(1);
    check(errors({ type: 'array', properties: { a: { type: 'string' } } }).length).toBe(1);
  });

  it('reports a required key that is not a field', () => {
    const issues = errors({ type: 'object', properties: { a: { type: 'string' } }, required: ['b'] });
    check(issues[0].message).toContain('"b"');
  });

  it('reports a missing type, an empty enum and a list without items', () => {
    const issues = errors({
      type: 'object',
      properties: {
        no_type: { description: 'x' },
        empty_enum: { type: 'string', enum: [] },
        no_items: { type: 'array' },
        nested: { type: 'array', items: { type: 'object', properties: { bad: { type: 'text' } } } },
      },
    });
    check(issues.map((issue) => issue.path)).toEqual([
      'no_type', 'empty_enum', 'no_items', 'nested[].bad',
    ]);
  });

  it('checks the entries of a list like a field: enum, type and nested lists', () => {
    const list = (items: JsonObject): JsonObject => ({ type: 'array', description: 'x', items });
    const issues = errors({
      type: 'object',
      properties: {
        empty_enum: list({ type: 'string', enum: [] }),
        repeated: list({ type: 'string', enum: ['a', 'a'] }),
        bad_type: list({ type: 'text' }),
        list_of_lists: list({ type: 'array', items: { type: 'string', enum: [] } }),
        fine: list({ type: 'string', enum: ['a', 'b'] }),
      },
    });
    check(issues.map((issue) => issue.path)).toEqual([
      'empty_enum[]', 'repeated[]', 'bad_type[]', 'list_of_lists[][]',
    ]);
  });

  it('asks for a description of the list, not of its entries', () => {
    const issues = validateTemplate({
      $schema: 'x',
      type: 'object',
      properties: { a: { type: 'array', description: 'x', items: { type: 'string' } } },
    });
    check(issues).toEqual([]);
  });

  it('warns, without failing, about a field with no description', () => {
    const issues = validateTemplate({
      $schema: 'x', type: 'object', properties: { a: { type: 'string' } },
    });
    check(issues).toEqual([jasmine.objectContaining({ level: 'warning', path: 'a' })]);
    check(hasErrors(issues)).toBeFalse();
  });
});

describe('summarizeFields', () => {
  it('tells generated, adjusted, added and removed fields apart', () => {
    const base = build();
    const final = applyAdjustment(base, {
      properties: { summary: { description: 'x' }, extra: { type: 'string' }, age: null },
    });
    const status = Object.fromEntries(summarizeFields(base, final).map((f) => [f.key, f.status]));
    check(status['summary']).toBe('adjusted');
    check(status['extra']).toBe('added');
    check(status['age']).toBe('removed');
    check(status['weight']).toBe('generated');
  });
});

describe('sampleReport', () => {
  it('has one value per template field, of the right kind', () => {
    const report = sampleReport(build());
    check(Object.keys(report)).toEqual(Object.keys(props(build())));
    check(report['severity']).toBe('Mild');
    check(report['chronic']).toBe(true);
    check(report['diagnoses']).toEqual([jasmine.objectContaining({ severity: 'Mild' })]);
  });
});
