import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { NotfoundPageComponent } from './notfound-page.component';

describe('NotfoundPageComponent', () => {
  let component: NotfoundPageComponent;
  let fixture: ComponentFixture<NotfoundPageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NotfoundPageComponent],
      providers: [provideRouter([]), provideTranslateService()]
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(NotfoundPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('QA-012 leaves no broken picture above the text when the book does not load', async () => {
    const element: HTMLElement = fixture.nativeElement;
    const picture = () => element.querySelector('.not-found-page__picture');

    picture()!.dispatchEvent(new Event('error'));
    await fixture.whenStable();

    expect(picture()).toBeNull();
    expect(element.querySelector('h1')).not.toBeNull();
    expect(element.querySelector('a.pill-link')).not.toBeNull();
  });
});
