import {provideHttpClient} from '@angular/common/http';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import en from '../../../../assets/i18n/en.json';
import sp from '../../../../assets/i18n/sp.json';
import {HeaderComponent} from './header.component';
import {FROM_HEADER_SEARCH} from '@pages/catalog/catalog.navigation';
import {ADMIN, LIBRARIAN, READER, STRANGER} from '../../../testing/users';

/** Every key of the two files before this redesign. */
const KEPT_KEYS = [
    'PAGES.HOME.TITLE', 'PAGES.HOME.WELCOME', 'PAGES.HOME.TODAY', 'PAGES.HOME.ISSUE',
    'PAGES.HOME.STATS.OVERDUE', 'PAGES.HOME.STATS.DUE_TODAY', 'PAGES.HOME.STATS.READY',
    'PAGES.HOME.OVERDUE_TITLE', 'PAGES.HOME.AWAITING_TITLE', 'PAGES.HOME.RESERVATIONS_TITLE',
    ...['READER', 'BOOK', 'DUE_DATE', 'DAYS', 'AMOUNT', 'INVENTORY', 'NOTIFIED', 'SINCE', 'STATUS', 'ACTION']
        .map((key) => `PAGES.HOME.COL.${key}`),
    'PAGES.HOME.DETAILS', 'PAGES.HOME.DELIVER', 'PAGES.HOME.RESERVATION_ACTION',
    'PAGES.HOME.EMPTY.OVERDUE', 'PAGES.HOME.EMPTY.AWAITING', 'PAGES.HOME.EMPTY.RESERVATIONS',
    'PAGES.LOGIN.TITLE', 'PAGES.LOGIN.USER', 'PAGES.LOGIN.PASSWORD',
    ...['DASHBOARD', 'EXAMPLES', 'STATISTIC', 'COUPONS', 'PAGES', 'MEDIA', 'SETTINGS', 'WORK', 'CATALOG',
        'READERS', 'ISSUE', 'RETURN', 'FINES', 'REPAIRS', 'ORDERS'].map((key) => `SIDENAV.${key}`),
    ...['TABLES', 'BUTTONS', 'DROPDOWNS', 'CHARTS', 'FORMS', 'STEPPER', 'CALENDAR', 'DISPLAY', 'LIST_COUPONS',
        'CREATE_COUPONS', 'SETTINGS_LEVEL_1.1', 'SETTINGS_LEVEL_ONE_2.1', 'SETTINGS_LEVEL_TWO_2.1',
        'SETTINGS_LEVEL_2.2', 'SETTINGS_LEVEL_2.3'].map((key) => `SIDENAV_SUB.${key}`),
    'USER_PANEL.PROFILE', 'USER_PANEL.SETTINGS', 'USER_PANEL.LOCK_SCREEN', 'USER_PANEL.LOGOUT',
    'BUTTON.LANG.EN', 'BUTTON.LANG.SP', 'BUTTON.LOGIN',
    'FORMS.FORM_TYPE.DYNAMIC', 'FORMS.FORM_TYPE.BASIC', 'FORMS.HEADER_TITLE', 'FORMS.TYPE.PERSON', 'FORMS.TYPE.LEGAL',
    'HEADER.SEARCH', 'ERRORS.FIELD_REQUIRED',
];

const keys = (node: object, prefix = ''): string[] => Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`]);

describe('HeaderComponent', () => {
    let fixture: ComponentFixture<HeaderComponent>;
    let translate: TranslateService;

    const element = (): HTMLElement => fixture.nativeElement;
    const option = (label: string): HTMLButtonElement => Array
        .from(element().querySelectorAll<HTMLButtonElement>('.lang__option'))
        .find((button) => button.textContent!.trim() === label)!;
    const marked = (): string[] => Array.from(element().querySelectorAll('.lang__option[aria-pressed="true"]'))
        .map((button) => button.textContent!.trim());
    const account = (): HTMLAnchorElement => element().querySelector('.account-link')!;

    function expectLanguage(code: 'es' | 'en'): void {
        const texts = code === 'es' ? sp : en;

        expect(marked()).toEqual([code === 'es' ? 'ES' : 'EN']);
        expect(document.documentElement.lang).toBe(code);
        expect(document.title).toBe(texts.APP.NAME);
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HeaderComponent],
            providers: [
                provideHttpClient(),
                provideRouter([]),
                provideMockStore({initialState: {[USERS_FEATURE_KEY]: initialState}}),
                provideTranslateService(),
            ],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        fixture = TestBed.createComponent(HeaderComponent);
        fixture.componentRef.setInput('screenWidth', 1280);
        await fixture.whenStable();
    });

    it('QA-005 changes the texts, the mark, the page language and the title with one press', async () => {
        expectLanguage('es');
        expect(account().textContent!.trim()).toBe(sp.HEADER.ACCOUNT);

        option('EN').click();
        await fixture.whenStable();

        expectLanguage('en');
        expect(account().textContent!.trim()).toBe(en.HEADER.ACCOUNT);
        expect(account().getAttribute('aria-label')).toBe(en.HEADER.ACCOUNT);
        expect(element().querySelector('.lang')!.getAttribute('aria-label')).toBe(en.HEADER.LANGUAGE);
        expect(element().querySelector('input')!.getAttribute('aria-label')).toBe(en.HEADER.SEARCH);
        expect(element().textContent).not.toContain('RU');

        option('ES').click();
        await fixture.whenStable();

        expectLanguage('es');
    });

    it('QA-005 follows a language chosen from code', async () => {
        translate.use('en');
        await fixture.whenStable();

        expectLanguage('en');
    });

    it('QA-005 switches the user panel right after sign-in', async () => {
        fixture.componentRef.setInput('signedIn', true);
        await fixture.whenStable();

        option('EN').click();
        await fixture.whenStable();

        expectLanguage('en');
        expect(element().querySelector('.user-trigger__name')!.textContent!.trim()).toBe(en.USER_PANEL.USER);
        // nobody is known yet, so no role is claimed
        expect(element().querySelector('.user-trigger__role')!.textContent!.trim()).toBe('');
        expect(element().querySelector('.user-trigger__avatar .pi-user')).not.toBeNull();
    });

    it.each([
        [ADMIN, 'ADMIN', 'AA'],
        [LIBRARIAN, 'LIBRARIAN', 'LB'],
        [READER, 'READER', 'RL'],
        [STRANGER, null, 'SN'],
    ] as const)('QA-041 names $name, the role and the initials in the user panel', async (user, role, initials) => {
        TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, status: 'known', user}});
        fixture.componentRef.setInput('signedIn', true);
        await fixture.whenStable();
        const text = (selector: string): string => element().querySelector(selector)!.textContent!.trim();
        element().querySelector<HTMLButtonElement>('.user-trigger')!.click();
        await fixture.whenStable();

        for (const [code, texts] of [['sp', sp], ['en', en]] as const) {
            translate.use(code);
            await fixture.whenStable();
            const label = role ? texts.USER_PANEL.ROLE[role] : '';

            expect(text('.user-trigger__name')).toBe(user.name);
            expect(text('.user-trigger__role')).toBe(label);
            expect(text('.user-trigger__avatar')).toBe(initials);
            expect(text('.user-dropdown__label')).toBe(texts.USER_PANEL.SIGNED_IN_AS);
            expect(text('.user-dropdown__name')).toBe(user.name);
            expect(text('.user-dropdown__role')).toBe(label);
        }
    });

    it('QA-041 gives an unknown role the colour of no role', async () => {
        const avatar = async (user: typeof STRANGER): Promise<string> => {
            TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, status: 'known', user}});
            await fixture.whenStable();

            return element().querySelector<HTMLElement>('.user-trigger__avatar')!.style.background;
        };
        fixture.componentRef.setInput('signedIn', true);

        expect(await avatar(STRANGER)).not.toBe(await avatar(LIBRARIAN));
    });

    it('QA-005 names the menu button in the current language on a phone', async () => {
        fixture.componentRef.setInput('screenWidth', 375);
        translate.use('en');
        await fixture.whenStable();

        expect(element().querySelector('.hamburger-btn')!.getAttribute('aria-label')).toBe(en.HEADER.OPEN_MENU);
        expect(element().querySelector('.header-container__logo')!.textContent!.trim()).toBe(en.APP.NAME);
        expect(element().querySelector('.header-search--row app-header-search')).not.toBeNull();
    });

    it.each([
        ['the desktop field', 1280],
        ['the row of a phone', 375],
    ])('QA-006 opens the catalogue with the text of %s on Enter and empties it', async (_, width) => {
        const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        fixture.componentRef.setInput('screenWidth', width);
        await fixture.whenStable();
        const input = (): HTMLInputElement => element().querySelector('app-header-search input')!;
        const enter = async (text: string): Promise<void> => {
            input().value = text;
            input().dispatchEvent(new Event('input'));
            // a person cannot press Enter before the typed text is rendered
            await fixture.whenStable();
            input().dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
            await fixture.whenStable();
        };

        await enter('borges');
        expect(navigate).toHaveBeenLastCalledWith(['/catalog'], {queryParams: {q: 'borges'}, info: FROM_HEADER_SEARCH});
        expect(input().value).toBe('');

        await enter('   ');
        expect(navigate).toHaveBeenLastCalledWith(['/catalog'], {queryParams: {q: null}, info: FROM_HEADER_SEARCH});
    });

    it('QA-005 has the same keys in both languages and keeps the old ones', () => {
        expect(keys(sp).sort()).toEqual(keys(en).sort());
        expect(KEPT_KEYS.filter((key) => !keys(sp).includes(key))).toEqual([]);
    });
});
