# Sofia SDK • Angular • Dynamic template

A small HIS that **builds the SofIA template at runtime from its own field
definitions**, instead of keeping one fixed JSON per report type, and gives the
implementation team a layer of adjustments on top of what the code generates.

For the basic integration (all the callbacks, extras, events, the dev console)
see [`examples/angular`](../angular/). This example only adds the template part.

## What it shows

```
HIS metadata ──▶ generated base ──▶ + adjustments ──▶ validation ──▶ <sofia-sdk>
 (fields,          (in code)        (implementation     (before        (mounted only
  catalogs)                           team, stored)       mounting)      when ready)
```

1. **The base is generated in code.** When a report is opened, the HIS goes
   through the fields of that form. The control type decides the data type:

   | HIS control | In the template |
   |---|---|
   | text, long text | `string` |
   | date | `string` with `format: "date"` |
   | time | `string` with a `pattern` |
   | integer / decimal | `integer` / `number`, with `minimum` and `maximum` |
   | checkbox | `boolean` |
   | catalog | `string` with an `enum` read from the catalog at that moment |
   | catalog (several values) | `array` of that `string` |
   | group of fields | `object` with its `properties` |
   | repeatable list | `array` of `object` |

   `required` comes from the mandatory flag of each field. A field a centre
   configured for itself is included with no extra work.

2. **The implementation team adjusts it.** An adjustment has the same shape as
   a template and contains only what changes
   ([JSON Merge Patch](https://datatracker.ietf.org/doc/html/rfc7386)):

   ```json
   {
     "properties": {
       "present_illness": { "description": "New wording." },
       "social_context": { "type": "string", "description": "A field the generator missed." },
       "follow_up_date": null
     }
   }
   ```

   - a key that exists in the base overrides what it specifies; the rest of the
     field stays as generated
   - a key that does not exist is added
   - a key set to `null` is removed (and taken out of `required`)
   - lists such as an `enum` are replaced as a whole

   An adjustment can apply to a report type at every centre or at one centre
   only. A **full replacement** — a whole template used instead of the
   generated one — is also possible, per report type or per centre.

3. **The result is validated** before it is used: field types, `enum`s,
   `required` keys that exist, missing descriptions.

4. **`<sofia-sdk>` is mounted only when everything is ready.** See below.

## Run it

```bash
cp environment.example.ts environment.ts   # then fill in your credentials
npm install
npm start                                  # http://localhost:4201
```

In `environment.ts`, `sdk` holds the API key and the options. There is no user
id, patient id or template id to fill in: the example HIS provides them.

Without credentials SofIA is not mounted, but everything else works: the form,
the template configuration and **Simulate a report**, which fills the form with
made-up values shaped like the template.

`npm test` runs the unit tests (generator, adjustments, validation and the
mounting order).

## The three tabs

- **Clinical report** — the form of the open report, drawn from the same field
  definitions the template is generated from. A report from SofIA is keyed by
  the template property ids, which are the HIS field keys, so it goes straight
  into the form.
- **Template configuration** — the implementation team's screen: the generated
  base, the adjustment editor (with a live preview and validation before
  saving) and the resulting template, with each field marked as generated,
  adjusted, added or removed.
- **HIS data** — stands in for the HIS administration. Add a value to a catalog
  or change a mandatory flag and the template follows, with no file to edit.

Change the **centre** or the **report type** at the top to see the same code
build a different template, and the **patient** to see the component mounted
again with the other patient's id and data.

## Mounting: template and patient data first

The component must never exist with an empty, partial or outdated template.
`SofiaHostComponent.load()` waits for all of this and only then mounts:

1. the `<sofia-sdk>` element is registered
2. the configuration is valid (no placeholder or missing credentials)
3. the HIS metadata has arrived (catalogs, template ids)
4. the patient data has arrived
5. the HIS has provided the ids: the logged-in user, the open patient and the
   template id of the open report at the open centre
6. the template is built from 3 plus the stored adjustments, **and has no errors**

Then `mount()` creates the element in code, sets its attributes (with the final
`template` and `patientdata`), assigns its callbacks, and only as the last step
adds it to the page. With `[attr.*]` bindings behind an `@if`, Angular adds the
element to the page first and sets the attributes afterwards; creating it in
code removes that window.

The ids are HIS data, like the fields, and never fixed values of the
integration:

| Attribute | Where the HIS has it |
|---|---|
| `userid` | the session: who is logged in |
| `patientid` | the chart that is open |
| `templateid` | stored with each report type; each centre's template gets its own id from it |

In this example all three are in `src/app/his/his-data.ts`. A template id must be
unique per template within an API key. Each centre ends up with a different
template for the same report, and here all the centres share one API key, so
every template — a report type at a centre — has its own id, for example
`angular-dynamic-outpatient-visit--general-hospital`. Where each centre has its
own API key, the id of the report type alone is enough. `environment.ts` only keeps
what belongs to the integration: the API key and the options.

When any of them changes — another patient, another report type, another centre, a saved
adjustment, a catalog changed in the HIS — the element is removed, everything
is loaded again and a new element is mounted with the new template. If the
template has errors nothing is mounted until they are fixed.

In a real HIS the template changes when another report is opened, not in the
middle of a consultation: the implementation team does not edit adjustments
while a doctor is recording.

## Where things are

| File | What it is |
|---|---|
| `src/app/template/generate-template.ts` | HIS fields → base template. The mapping above |
| `src/app/template/apply-adjustment.ts` | Merge of the adjustments, `required` clean-up, order of precedence |
| `src/app/template/validate-template.ts` | Checks before the template is used |
| `src/app/template/template.service.ts` | Puts the three together for the open report; stores the adjustments |
| `src/app/ui/sofia-host.component.ts` | Loading and mounting of `<sofia-sdk>` |
| `src/app/his/` | The example HIS: field model, catalogs, report types, centres, simulated requests |
| `src/app/ui/` | The three tabs and the form controls |

The files in `src/app/template/` have no Angular in them (except the service)
and can be ported to any stack.

## Limits to be aware of

- **A field added by hand needs a place in the form.** The report brings it
  back under its key; if the form has no field with that key, the value has
  nowhere to go (the example shows it under "Values without a field on this
  form"). Adding a field is meant for one the form has and the generator did
  not pick up — here, `social_context`.
- **A description cannot be generated.** It is what most affects the quality of
  the result, so the validation warns about every field without one. Ask for it
  when a centre configures a field.
- **Lists are replaced as a whole.** Taking one value out of an `enum` means
  writing the whole list without it.
- **A full replacement stops following the HIS.** A catalog that changes no
  longer reaches that template.
- Adjustments are kept in the browser storage here. In a HIS they belong in its
  database, with whatever review and history the team needs.
