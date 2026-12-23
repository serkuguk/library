import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { TableComponent } from './table.component';

describe('TableComponent', () => {
  let component: TableComponent;
  let fixture: ComponentFixture<TableComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TableComponent],
      providers: [provideTranslateService()]
    })
    .compileComponents();

    fixture = TestBed.createComponent(TableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should emit selectRow with the clicked row and its index', () => {
    const rows = [{ title: 'First' }, { title: 'Second' }];
    const emitted = jest.fn();
    component.selectRow.subscribe(emitted);

    fixture.componentRef.setInput('dataSourceColumns', [
      { field: 'title', header: 'TITLE', type: 'text', visible: true }
    ]);
    fixture.componentRef.setInput('dataSource', rows);
    fixture.componentRef.setInput('selectionMode', 'single');
    fixture.detectChanges();

    const bodyRows = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('tbody tr');
    bodyRows[1].click();

    expect(emitted).toHaveBeenCalledTimes(1);
    expect(emitted).toHaveBeenCalledWith({ row: rows[1], rowIndex: 1 });
  });
});
