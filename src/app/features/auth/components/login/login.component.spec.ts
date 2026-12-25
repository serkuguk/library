import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import * as fromLoginAction from '@pages/auth/store/user.actions';
import {initialState, USERS_FEATURE_KEY} from '@pages/auth/store/user.reducer';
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

    async function submit(): Promise<void> {
        element().querySelector<HTMLButtonElement>('app-button button')!.click();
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

    it.each([
        ['empty fields', '', sp.ERRORS.FIELD_REQUIRED],
        ['values of 2 characters', 'ab', 'At least 3 characters'],
    ])('reserves the text of the error shown next for %s', async (_, value, message) => {
        await type(0, value);
        await type(1, value);

        expect(errors()).toEqual([undefined, undefined]);
        expect(reserved()).toEqual([message, message]);

        await submit();

        expect(errors()).toEqual(reserved());
    });

    it('does not log in with an empty form and asks for both fields', async () => {
        await submit();

        expect(logins()).toEqual([]);
        expect(errors()).toEqual([sp.ERRORS.FIELD_REQUIRED, sp.ERRORS.FIELD_REQUIRED]);
    });

    it('does not log in with values of 2 characters', async () => {
        await type(0, 'ab');
        await type(1, 'ab');
        await submit();

        expect(logins()).toEqual([]);
        expect(errors()).toEqual(['At least 3 characters', 'At least 3 characters']);
    });

    it('logs in once with both values of 3 characters', async () => {
        await type(0, 'abc');
        await type(1, 'xyz');
        await submit();

        expect(logins()).toEqual([fromLoginAction.login({username: 'abc', password: 'xyz'})]);
        expect(errors()).toEqual([undefined, undefined]);
    });

    it('shows the error of the field that lost focus', async () => {
        await blur(0);

        expect(errors()).toEqual([sp.ERRORS.FIELD_REQUIRED, undefined]);

        await type(1, 'ab');
        await blur(1);

        expect(errors()).toEqual([sp.ERRORS.FIELD_REQUIRED, 'At least 3 characters']);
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
