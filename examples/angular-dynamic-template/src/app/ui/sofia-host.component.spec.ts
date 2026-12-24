import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HisService } from '../his/his.service';
import { TemplateService } from '../template/template.service';
import { SofiaHostComponent } from './sofia-host.component';

/** What a `<sofia-sdk>` element had at the moment it reached the page. */
interface Connection {
  template: string | null;
  patientData: string | null;
  templateId: string | null;
  userId: string | null;
  patientId: string | null;
  hasCallbacks: boolean;
}

const connections: Connection[] = [];

// Stands in for the real SDK element: records what it was given when it was
// connected, which is when the real one starts.
class FakeSofia extends HTMLElement {
  handleReport?: unknown;
  updateTemplate?: unknown;
  connectedCallback() {
    connections.push({
      template: this.getAttribute('template'),
      patientData: this.getAttribute('patientdata'),
      templateId: this.getAttribute('templateid'),
      userId: this.getAttribute('userid'),
      patientId: this.getAttribute('patientid'),
      hasCallbacks:
        typeof this.handleReport === 'function' && typeof this.updateTemplate === 'function',
    });
  }
}
if (!customElements.get('sofia-sdk')) customElements.define('sofia-sdk', FakeSofia);

const CREDENTIALS = {
  baseUrl: '',
  apiKey: 'test-key',
  hisVersion: '',
  language: 'en_US',
  isOpen: true,
  debug: false,
};

// The simulated HIS requests take this long in the tests
const DELAY = 40;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('SofiaHostComponent — when <sofia-sdk> is mounted', () => {
  let fixture: ComponentFixture<SofiaHostComponent>;
  let his: HisService;
  let templates: TemplateService;

  const mountedElements = () =>
    (fixture.nativeElement as HTMLElement).querySelectorAll('sofia-sdk').length;

  /** Create the component with real-looking credentials and start loading. */
  const start = () => {
    fixture = TestBed.createComponent(SofiaHostComponent);
    fixture.componentInstance.sdk = { ...CREDENTIALS };
    fixture.detectChanges();
  };
  /** Long enough for a whole load, with change detection before and after. */
  const settle = async () => {
    fixture.detectChanges();
    await wait(DELAY * 3);
    fixture.detectChanges();
    await wait(DELAY * 3);
    fixture.detectChanges();
  };

  beforeEach(() => {
    localStorage.clear();
    connections.length = 0;
    TestBed.configureTestingModule({ imports: [SofiaHostComponent] });
    his = TestBed.inject(HisService);
    his.delayMs = DELAY;
    templates = TestBed.inject(TemplateService);
  });

  it('does not mount while the HIS metadata and the patient data are loading', async () => {
    start();
    await wait(1);
    expect(his.catalogs()).toBeNull();
    expect(mountedElements()).toBe(0);
    expect(connections.length).toBe(0);
    expect(fixture.componentInstance.status()).toBe('loading');
    await settle();
  });

  it('mounts with the final template, the patient data and the callbacks already set', async () => {
    start();
    await settle();
    expect(fixture.componentInstance.status()).toBe('ready');
    expect(mountedElements()).toBe(1);
    expect(connections.length).toBe(1);
    const [connection] = connections;
    // Not an empty or a partial one: the template the service built
    expect(connection.template).toBe(templates.templateJson());
    expect(JSON.parse(connection.template ?? '{}').properties.social_context).toBeDefined();
    expect(JSON.parse(connection.patientData ?? '{}').fullName).toBe(his.patient().fullName);
    // The logged-in user and the open patient, as the HIS has them
    expect(connection.userId).toBe('angular-dynamic-doctor-0001');
    expect(connection.patientId).toBe('angular-dynamic-patient-0001');
    // The template id the HIS has for the open report type
    expect(connection.templateId).toBe('angular-dynamic-outpatient-visit--general-hospital');
    expect(connection.hasCallbacks).toBeTrue();
  });

  it('mounts a new element with the new template when the report type changes', async () => {
    start();
    await settle();
    const first = connections[0].template;

    his.reportTypeId.set('discharge_report');
    fixture.detectChanges();
    await wait(1);
    // The old element is gone before the new template is ready
    expect(mountedElements()).toBe(0);
    expect(fixture.componentInstance.status()).toBe('loading');

    await settle();
    expect(mountedElements()).toBe(1);
    expect(connections.length).toBe(2);
    expect(connections[1].template).not.toBe(first);
    expect(connections[1].template).toBe(templates.templateJson());
    expect(JSON.parse(connections[1].template ?? '{}').title).toBe('discharge_report');
    expect(connections[1].templateId).toBe('angular-dynamic-discharge-report--general-hospital');
  });

  it('mounts a new element with the ids and data of the patient that is opened', async () => {
    start();
    await settle();
    his.setValue('plan', 'Typed for the first patient');

    his.openPatient('angular-dynamic-patient-0002');
    fixture.detectChanges();
    await wait(1);
    expect(mountedElements()).toBe(0);
    expect<unknown>(his.values()).toEqual({});

    await settle();
    expect(connections.length).toBe(2);
    expect(connections[1].patientId).toBe('angular-dynamic-patient-0002');
    expect(connections[1].userId).toBe('angular-dynamic-doctor-0001');
    expect(JSON.parse(connections[1].patientData ?? '{}').fullName).toBe('John Smith');
  });

  it('never mounts the data of one patient with the id of another', async () => {
    start();
    // Another patient is opened while the first one is still loading
    await wait(DELAY / 2);
    his.openPatient('angular-dynamic-patient-0002');
    await settle();
    await settle();
    expect(connections.length).toBe(1);
    expect(connections[0].patientId).toBe('angular-dynamic-patient-0002');
    expect(JSON.parse(connections[0].patientData ?? '{}').fullName).toBe('John Smith');
  });

  it('gives the template of each centre its own template id', async () => {
    start();
    await settle();
    his.centreId.set('rehabilitation_centre');
    await settle();
    expect(connections.length).toBe(2);
    expect(connections[1].templateId).toBe('angular-dynamic-outpatient-visit--rehabilitation-centre');
    expect(connections[1].template).not.toBe(connections[0].template);
  });

  it('does not mount when the HIS has no template id for the report type', async () => {
    spyOn(console, 'error');
    start();
    await settle();
    expect(connections.length).toBe(1);
    his.templateIds.update((ids) => ({ ...ids, 'discharge_report@general_hospital': '' }));

    his.reportTypeId.set('discharge_report');
    await settle();
    expect(fixture.componentInstance.status()).toBe('error');
    expect(fixture.componentInstance.error()).toContain('discharge_report');
    expect(mountedElements()).toBe(0);
    expect(connections.length).toBe(1);

    // Back to a report type that has one: it mounts again
    his.reportTypeId.set('outpatient_visit');
    await settle();
    expect(fixture.componentInstance.status()).toBe('ready');
    expect(connections.length).toBe(2);
  });

  it('does not mount a template with errors, and mounts once it is fixed', async () => {
    templates.save('report', 'adjustment', { properties: { plan: { type: 'text' } } });
    start();
    await settle();
    expect(fixture.componentInstance.status()).toBe('blocked');
    expect(mountedElements()).toBe(0);
    expect(connections.length).toBe(0);

    templates.save('report', 'adjustment', null);
    fixture.detectChanges();
    await settle();
    expect(fixture.componentInstance.status()).toBe('ready');
    expect(connections.length).toBe(1);
  });

  it('does not mount with placeholder credentials', async () => {
    fixture = TestBed.createComponent(SofiaHostComponent);
    fixture.componentInstance.sdk = { ...CREDENTIALS, apiKey: 'YOUR_API_KEY' };
    spyOn(console, 'error');
    fixture.detectChanges();
    await settle();
    expect(fixture.componentInstance.status()).toBe('error');
    expect(fixture.componentInstance.errorIsConfig()).toBeTrue();
    expect(connections.length).toBe(0);
  });

  it('applies a report to the form by field key', async () => {
    start();
    await settle();
    const element = (fixture.nativeElement as HTMLElement).querySelector('sofia-sdk') as FakeSofia;
    (element.handleReport as (report: unknown) => void)({ plan: 'Rest.', unknown_key: 'x' });
    expect<unknown>(his.values()['plan']).toBe('Rest.');
    expect<unknown>(his.unmapped()).toEqual({ unknown_key: 'x' });
  });
});
