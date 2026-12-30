import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';

import { initialState, USERS_FEATURE_KEY } from '@core/auth/store/user.reducer';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import { ADMIN, LIBRARIAN, READER, STRANGER } from '../../testing/users';
import { NotfoundPageComponent } from './notfound-page.component';

describe('NotfoundPageComponent', () => {
  let component: NotfoundPageComponent;
  let fixture: ComponentFixture<NotfoundPageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NotfoundPageComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        provideMockStore({initialState: {[USERS_FEATURE_KEY]: initialState}})
      ]
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(NotfoundPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it.each([
    ['an admin', ADMIN, '/dashboard', 'BACK'],
    ['a librarian', LIBRARIAN, '/dashboard', 'BACK'],
    ['a reader', READER, '/my-library', 'BACK_MY_LIBRARY'],
    ['an unknown role', STRANGER, '/catalog', 'BACK_CATALOG'],
    ['a guest', null, '/catalog', 'BACK_CATALOG'],
  ] as const)('QA-044 leads %s back to the start page of the role', async (_, user, address, key) => {
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('sp', sp);
    translate.setTranslation('en', en);
    translate.use('sp');
    TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, user}});
    await fixture.whenStable();
    const link = (): HTMLAnchorElement => fixture.nativeElement.querySelector('a.pill-link');

    expect(link().getAttribute('href')).toBe(address);
    expect(link().textContent!.trim()).toBe(sp.PAGES.NOT_FOUND[key]);

    translate.use('en');
    await fixture.whenStable();
    expect(link().textContent!.trim()).toBe(en.PAGES.NOT_FOUND[key]);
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
