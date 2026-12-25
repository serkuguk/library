import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import * as fromLoginAction from '@core/auth/store/user.actions';
import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import en from '../../../../../assets/i18n/en.json';
import sp from '../../../../../assets/i18n/sp.json';

import {LoginComponent} from './login.component';

describe('LoginComponent', () => {
    let fixture: ComponentFixture<LoginComponent>;
    let component: LoginComponent;
    let translate: TranslateService;
    let dispatch: jest.SpyInstance;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [LoginComponent],
            providers: [
                provideMockStore({initialState: {[USERS_FEATURE_KEY]: initialState}}),
                provideTranslateService(),
            ],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');
        dispatch = jest.spyOn(TestBed.inject(MockStore), 'dispatch');

        fixture = TestBed.createComponent(LoginComponent);
        component = fixture.componentInstance;
        await fixture.whenStable();
    });

    const element = (): HTMLElement => fixture.nativeElement;
    const inputs = (): HTMLInputElement[] => Array.from(element().querySelectorAll('input'));
    const errors = (): (string | undefined)[] => Array.from(element().querySelectorAll('app-form-field'))
        .map((field) => field.querySelector('.form-field__error')?.textContent?.trim());
    const reserved = (): (string | null)[] => Array.from(element().querySelectorAll('[data-error-reserve]'))
        .map((control) => control.getAttribute('data-error-reserve'));
    const logins = () => dispatch.mock.calls
        .map(([action]) => action)
        .filter((action) => action.type === fromLoginAction.login.type);

    async function type(index: number, value: string): Promise<void> {
        const input = inputs()[index];
        input.value = value;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        await fixture.whenStable();
    }

    async function blur(index: number): Promise<void> {
        inputs()[index].dispatchEvent(new FocusEvent('blur'));
        await fixture.whenStable();
    }

    const button = (): HTMLButtonElement => element().querySelector('app-button button')!;
    const serverError = (): HTMLElement => element().querySelector('.login__error')!;

    async function submit(): Promise<void> {
        button().click();
        await fixture.whenStable();
    }

    /** What the browser does when Enter is pressed in a field of a form with a submit button. */
    async function pressEnter(): Promise<void> {
        element().querySelector('form')!.requestSubmit();
        await fixture.whenStable();
    }

    async function session(state: Partial<typeof initialState>): Promise<void> {
        TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, ...state}});
        await fixture.whenStable();
    }

    it('QA-012 leaves no broken picture next to the form when the plant does not load', async () => {
        const picture = () => element().querySelector('.login__plant');

        picture()!.dispatchEvent(new Event('error'));
        await fixture.whenStable();

        expect(picture()).toBeNull();
        expect(element().querySelector('.login__card form')).not.toBeNull();
    });

    it('passes the typed values into the form', async () => {
        await type(0, 'abc');
        await type(1, 'xyz');

        expect(component.loginForm.value).toEqual({username: 'abc', password: 'xyz'});
    });

    it('shows no error before a field is touched', () => {
        expect(errors()).toEqual([undefined, undefined]);
    });

    it('reserves the text of the error shown next for empty fields', async () => {
        const message = sp.ERRORS.FIELD_REQUIRED;
        await type(0, '');
        await type(1, '');

        expect(errors()).toEqual([undefined, undefined]);
        expect(reserved()).toEqual([message, message]);

        await submit();

        expect(errors()).toEqual(reserved());
    });

    it.each([
        ['the button', submit],
        ['Enter', pressEnter],
    ])('QA-046 does not send an empty form with %s and asks for both fields', async (_, send) => {
        await send();

        expect(logins()).toEqual([]);
        expect(errors()).toEqual([sp.ERRORS.FIELD_REQUIRED, sp.ERRORS.FIELD_REQUIRED]);
    });

    it('QA-046 counts a login of spaces as empty', async () => {
        await type(0, '   ');
        await type(1, 'x');
        await submit();

        expect(logins()).toEqual([]);
        expect(errors()).toEqual([sp.ERRORS.FIELD_REQUIRED, undefined]);
    });

    it.each(['a', 'ab'])('QA-046 sends the short values "%s" as they are typed', async (value) => {
        await type(0, value);
        await type(1, value);
        await submit();

        expect(logins()).toEqual([fromLoginAction.login({login: value, password: value})]);
        expect(errors()).toEqual([undefined, undefined]);
    });

    it.each([
        ['the button', submit],
        ['Enter', pressEnter],
    ])('QA-046 logs in once with %s', async (_, send) => {
        await type(0, 'abc');
        await type(1, 'xyz');
        await send();

        expect(logins()).toEqual([fromLoginAction.login({login: 'abc', password: 'xyz'})]);
    });

    it('QA-046 submits the form with its own button, so that Enter and a click are one way', () => {
        expect(button().type).toBe('submit');
        expect(button().form).toBe(element().querySelector('form'));
        // Enter presses the first submit button of a form, nothing else may be one
        expect(element().querySelectorAll('form button[type="submit"], form button:not([type])')).toHaveLength(1);
    });

    it('QA-046 sends nothing more until the answer arrives', async () => {
        await type(0, 'abc');
        await type(1, 'xyz');
        await session({loginPending: true});

        await submit();
        await pressEnter();

        expect(logins()).toEqual([]);
    });

    it('shows the waiting on the button, which cannot be pressed', async () => {
        expect(button().disabled).toBe(false);
        expect(button().getAttribute('aria-busy')).toBeNull();

        await session({loginPending: true});

        expect(button().disabled).toBe(true);
        expect(button().getAttribute('aria-busy')).toBe('true');
    });

    it.each([
        ['credentials', 'LOGIN_CREDENTIALS'],
        ['unavailable', 'SERVER_UNAVAILABLE'],
    ] as const)('shows the text of a sign-in refused as %s in the current language', async (loginError, key) => {
        // the place is there before there is anything to tell, so a screen reader hears the change
        expect(serverError().getAttribute('aria-live')).toBe('polite');
        expect(serverError().textContent!.trim()).toBe('');

        await session({loginError});
        expect(serverError().textContent!.trim()).toBe(sp.ERRORS[key]);

        translate.use('en');
        await fixture.whenStable();
        expect(serverError().textContent!.trim()).toBe(en.ERRORS[key]);

        await session({loginPending: true});
        expect(serverError().textContent!.trim()).toBe('');
    });

    it('shows the error of the field that lost focus', async () => {
        await blur(0);

        expect(errors()).toEqual([sp.ERRORS.FIELD_REQUIRED, undefined]);

        await blur(1);

        expect(errors()).toEqual([sp.ERRORS.FIELD_REQUIRED, sp.ERRORS.FIELD_REQUIRED]);
    });

    it('translates a visible required error after the language changes', async () => {
        await submit();

        translate.use('en');
        await fixture.whenStable();

        expect(errors()).toEqual([en.ERRORS.FIELD_REQUIRED, en.ERRORS.FIELD_REQUIRED]);
    });

    it('puts each label above its field and repeats nothing inside the field', () => {
        expect(element().querySelectorAll('.form-field_inline')).toHaveLength(0);
        expect(inputs().map((input) => input.placeholder)).toEqual(['', '']);
    });

    it('gives the fields different ids and links each label to its field', () => {
        const ids = inputs().map((input) => input.id);
        const labels = Array.from(element().querySelectorAll<HTMLLabelElement>('.form-field__label'));

        expect(ids).toHaveLength(2);
        ids.forEach((id) => expect(id).toMatch(/^springest-field-\d+$/));
        expect(new Set(ids).size).toBe(2);
        expect(labels.map((label) => label.htmlFor)).toEqual(ids);
        expect(labels.map((label) => label.textContent?.trim()))
            .toEqual([sp.PAGES.LOGIN.USER, sp.PAGES.LOGIN.PASSWORD]);
    });
});
