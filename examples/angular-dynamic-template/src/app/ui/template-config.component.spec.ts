import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HisService } from '../his/his.service';
import { TemplateService } from '../template/template.service';
import { TemplateConfigComponent } from './template-config.component';

describe('TemplateConfigComponent — the draft', () => {
  let fixture: ComponentFixture<TemplateConfigComponent>;
  let component: TemplateConfigComponent;
  let his: HisService;
  let templates: TemplateService;

  const DRAFT = '{ "properties": { "extra": { "type": "string", "description": "x" } } }';

  beforeEach(async () => {
    localStorage.clear();
    his = TestBed.inject(HisService);
    templates = TestBed.inject(TemplateService);
    his.delayMs = 0;
    await his.loadMetadata();
    fixture = TestBed.createComponent(TemplateConfigComponent);
    component = fixture.componentInstance;
    // Two places with nothing stored: the same saved text, different targets
    his.reportTypeId.set('inpatient_assessment');
    fixture.detectChanges();
  });

  afterEach(() => localStorage.clear());

  it('does not carry an unsaved draft over to another report type', () => {
    expect(component.savedText()).toBe('');
    component.draft.set(DRAFT);

    his.reportTypeId.set('discharge_report');
    fixture.detectChanges();

    expect(component.savedText()).toBe('');
    expect(component.draft()).toBe('');
    component.save();
    expect(templates.entry('report').adjustment).toBeUndefined();
  });

  it('does not carry it over to another mode or scope either', () => {
    component.draft.set(DRAFT);
    component.mode.set('replacement');
    fixture.detectChanges();
    expect(component.draft()).toBe('');

    component.draft.set(DRAFT);
    component.scope.set('centre');
    fixture.detectChanges();
    expect(component.draft()).toBe('');
  });

  it('keeps a report-scope draft when only the centre changes', () => {
    component.draft.set(DRAFT);
    his.centreId.set('childrens_clinic');
    fixture.detectChanges();
    expect(component.draft()).toBe(DRAFT);
  });

  it('drops a centre-scope draft when the centre changes', () => {
    component.scope.set('centre');
    fixture.detectChanges();
    component.draft.set(DRAFT);
    his.centreId.set('childrens_clinic');
    fixture.detectChanges();
    expect(component.draft()).toBe('');
  });
});
