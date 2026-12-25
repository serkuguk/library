import {Location} from '@angular/common';
import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {ToastService} from 'springest/toast';

import {loginFeature} from '@core/auth/store/user.reducer';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../../environments/environment';
import en from '../../../../assets/i18n/en.json';
import sp from '../../../../assets/i18n/sp.json';
import {bookDetails} from '../../../testing/books';
import {validToken} from '../../../testing/token';
import {BookDetails} from '../catalog.api';
import {FROM_BOOK_FORM} from '../catalog.navigation';
import {BookFormComponent} from './book-form.component';

const API = `${environment.server_url}/books`;
const texts = sp.PAGES.BOOK_FORM;
const LIST = 'q=borges&category=NOVEL&available=true&page=2';

const KEPT = bookDetails(7, {
    title: 'Ficciones', author: 'Jorge Luis Borges', category: 'FANTASY', year: 1944,
    isbn: '978-84-206-3312-1', publisher: 'Alianza', language: 'ES', description: 'Uno.\nDos.', version: 3,
});

/** What a change of `KEPT` sends when nothing is edited. */
const KEPT_BODY = {
    title: 'Ficciones', author: 'Jorge Luis Borges', category: 'FANTASY', year: 1944,
    isbn: '978-84-206-3312-1', publisher: 'Alianza', language: 'ES', description: 'Uno.\nDos.', version: 3,
};

@Component({template: ''})
class OtherPageComponent {}

describe('BookFormComponent', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let translate: TranslateService;
    let toast: jest.SpyInstance;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T => page().querySelector<T>(selector)!;
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const text = (selector: string): string => page().querySelector(selector)?.textContent!.trim() ?? '';
    const field = (name: string): HTMLElement => one(`[data-field="${name}"]`);
    const control = <T extends HTMLElement = HTMLInputElement>(name: string): T =>
        field(name).querySelector<T>('input, textarea, [role="combobox"]')!;
    const errorOf = (name: string): string => field(name).querySelector('.form-field__error')?.textContent!.trim() ?? '';
    const chosen = (name: string): string => field(name).querySelector('.p-select-label')!.textContent!.trim();
    const message = (): string => text('.book-form__message');
    const changes = (): [string, string][] => all('.book-form__message dl > div')
        .map((row) => [row.querySelector('dt')!.textContent!.trim(), row.querySelector('dd')!.textContent!.trim()]);
    const submit = (): HTMLButtonElement => one('app-button button[type="submit"]');
    const cancel = (): HTMLButtonElement => one('app-button button:not([type="submit"])');
    const back = (): HTMLAnchorElement => one('.record__back');

    // the clock is the test's, so that the wait for an answer is measured and not waited for
    async function settle(): Promise<void> {
        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    async function pause(milliseconds: number): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);
        await settle();
    }

    async function go(url: string): Promise<void> {
        const done = router.navigateByUrl(url);
        await settle();
        await done;
        await settle();
    }

    async function open(url = '/catalog/new'): Promise<void> {
        harness = await RouterTestingHarness.create();
        await go(url);
    }

    async function edit(book: BookDetails = KEPT, url = '/catalog/7/edit'): Promise<void> {
        await open(url);
        http.expectOne(`${API}/7`).flush(book);
        await settle();
    }

    async function type(name: string, value: string): Promise<void> {
        const input = control(name);
        input.value = value;
        input.dispatchEvent(new Event('input'));
        await settle();
    }

    async function leave(name: string): Promise<void> {
        control(name).dispatchEvent(new Event('blur'));
        await settle();
    }

    async function choose(name: string, label: string): Promise<void> {
        field(name).querySelector<HTMLElement>('.p-select')!.click();
        await pause(20);
        Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
            .find((option) => option.textContent!.trim() === label)!.click();
        await pause(20);
    }

    async function send(): Promise<void> {
        submit().click();
        await settle();
    }

    const writes = (): TestRequest[] => http.match((request) => request.method !== 'GET');

    function sent(): TestRequest {
        const requests = writes();
        expect(requests).toHaveLength(1);

        return requests[0];
    }

    async function answer(request: TestRequest, status: number, type = 'about:blank'): Promise<void> {
        if (status) {
            request.flush({type, title: 'x', status, detail: 'server text', instance: '/x'},
                {status, statusText: 'Error'});
        } else {
            request.error(new ProgressEvent('error'));
        }

        await settle();
    }

    const problem = (name: string): string => `urn:library:problem:${name}`;

    async function fillNew(): Promise<void> {
        await type('title', 'Ficciones');
        await type('author', 'Jorge Luis Borges');
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        localStorage.clear();
        // jsdom has neither; the lists of springest ask for them when they open
        window.matchMedia = (query: string) => ({
            matches: false,
            media: query,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
        }) as unknown as MediaQueryList;
        Element.prototype.scrollIntoView = jest.fn();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    {path: 'catalog', component: OtherPageComponent},
                    {path: 'catalog/new', component: BookFormComponent},
                    {path: 'catalog/:id/edit', component: BookFormComponent},
                    {path: 'catalog/:id', component: OtherPageComponent},
                    {path: 'login', component: OtherPageComponent},
                ], withComponentInputBinding()),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                provideStore(),
                provideState(loginFeature),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
                {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
                AuthTokenStorageService,
            ],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        http = TestBed.inject(HttpTestingController);
        router = TestBed.inject(Router);
        toast = jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
    });

    afterEach(() => {
        http.verify();
        jest.useRealTimers();
    });

    describe('a new book', () => {
        it('QA-027 starts empty, in Spanish, with one good copy, and marks what is required', async () => {
            await open();

            expect(text('h1')).toBe(texts.NEW_TITLE);
            expect(all('app-form-field label.form-field__label').map((label) => label.firstElementChild!.textContent!.trim()))
                .toEqual([texts.TITLE_LABEL, texts.AUTHOR_LABEL, 'Categoría', 'Año', 'Idioma', 'ISBN', 'Editorial',
                    'Descripción', texts.INITIAL_COPIES, 'Conservación']);
            expect(all('.form-field__req')
                .map((mark) => mark.closest<HTMLElement>('[data-field]')!.dataset['field']))
                .toEqual(['title', 'author', 'language', 'initialCopies']);
            expect(control('title').value).toBe('');
            expect(chosen('category')).toBe(texts.NO_CATEGORY);
            expect(chosen('language')).toBe('Español');
            expect(control('initialCopies').value).toBe('1');
            expect(chosen('condition')).toBe('Bueno');
            expect(text('.book-form__hint')).toBe(texts.NUMBERS_HINT);
            expect(all('.form-field__error')).toEqual([]);
            expect(submit().textContent!.trim()).toBe(texts.CREATE);
            expect(cancel().textContent!.trim()).toBe(sp.BUTTON.CANCEL);
        });

        it('QA-027 names each field for a screen reader by its label and its error', async () => {
            await open();
            await leave('title');

            const input = control('title');
            const name = (ids: string): string => ids.split(' ')
                .map((id) => page().querySelector(`#${id}`)!.textContent!.replace('*', '').trim()).join(' ');
            expect(name(input.getAttribute('aria-labelledby')!)).toBe(texts.TITLE_LABEL);
            expect(name(input.getAttribute('aria-describedby')!)).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(input.getAttribute('aria-invalid')).toBe('true');
        });

        it('QA-027 shows the error of a field only once it is left', async () => {
            await open();

            await type('title', '   ');
            expect(errorOf('title')).toBe('');

            await leave('title');
            expect(errorOf('title')).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(errorOf('author')).toBe('');
        });

        it('QA-027 sends nothing with wrong fields, shows every error and goes to the first', async () => {
            await open();

            await send();

            http.expectNone(() => true);
            expect(errorOf('title')).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(errorOf('author')).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(document.activeElement).toBe(control('title'));

            await type('title', 'Ficciones');
            await send();
            expect(document.activeElement).toBe(control('author'));
        });

        it.each([
            ['title', 'x'.repeat(301), 'Como máximo 300 caracteres'],
            ['author', 'x'.repeat(301), 'Como máximo 300 caracteres'],
            ['publisher', 'x'.repeat(201), 'Como máximo 200 caracteres'],
            ['year', '-1', `Un año de 0 a ${new Date().getFullYear() + 1}, en cifras`],
            ['year', 'mil', `Un año de 0 a ${new Date().getFullYear() + 1}, en cifras`],
            ['year', String(new Date().getFullYear() + 2), `Un año de 0 a ${new Date().getFullYear() + 1}, en cifras`],
            ['isbn', '978-84-206-3312-0', texts.ERROR.ISBN],
            ['isbn', '84-206-3312', texts.ERROR.ISBN],
            ['isbn', 'abcdefghij', texts.ERROR.ISBN],
            ['isbn', '9-7-8-8-4-2-0-6-3-3-1-2-0------------', texts.ERROR.ISBN],
            ['initialCopies', '21', 'Un número entero de 0 a 20'],
            ['initialCopies', '-1', 'Un número entero de 0 a 20'],
            ['initialCopies', '1.5', 'Un número entero de 0 a 20'],
            ['initialCopies', '', sp.ERRORS.FIELD_REQUIRED],
        ])('QA-027 refuses %s "%s" under its field', async (name, value, error) => {
            await open();
            await fillNew();

            await type(name, value);
            await send();

            http.expectNone(() => true);
            expect(errorOf(name)).toBe(error);
            expect(all('.form-field__error')).toHaveLength(1);
            expect(document.activeElement).toBe(control(name));
        });

        it.each(['84-206-3312-7', '0-8044-2957-x', '978 84 206 3312 1', '9788420633121'])(
            'QA-027 takes the ISBN "%s", without spaces and with a capital X', async (isbn) => {
                await open();
                await fillNew();

                await type('isbn', isbn);
                await send();

                const request = sent();
                expect(request.request.body.isbn).toBe(isbn.replace(/ /g, '').replace('x', 'X'));
                request.flush(bookDetails(31), {status: 201, statusText: 'Created'});
                await settle();
            });

        it('QA-027 sends the fields of the contract and opens the new book with a message', async () => {
            await open(`/catalog/new?${LIST}`);
            await type('title', '  Ficciones  ');
            await type('author', ' Jorge Luis Borges ');
            await choose('category', sp.PAGES.LANDING.CATEGORY.FANTASY);
            await type('year', ' 1944 ');
            await choose('language', 'Inglés');
            await type('publisher', '   ');
            await type('description', ' Uno.\nDos. ');
            await type('initialCopies', '3');
            await choose('condition', 'Aceptable');

            await send();

            const request = sent();
            expect(request.request.method).toBe('POST');
            expect(request.request.url).toBe(API);
            expect(request.request.body).toEqual({
                title: 'Ficciones', author: 'Jorge Luis Borges', category: 'FANTASY', year: 1944, isbn: null,
                publisher: null, language: 'EN', description: 'Uno.\nDos.', initialCopies: 3,
                condition: 'SATISFACTORY',
            });
            request.flush(bookDetails(31), {status: 201, statusText: 'Created'});
            await settle();

            expect(toast.mock.calls).toEqual([[texts.CREATED]]);
            expect(router.url).toBe(`/catalog/31?${LIST}`);
        });

        it('QA-027 sends no condition when there are no copies', async () => {
            await open();
            await fillNew();
            await type('initialCopies', '0');

            await send();

            const request = sent();
            expect(request.request.body).toMatchObject({
                initialCopies: 0, condition: null, category: null, year: null, description: null,
            });
            request.flush(bookDetails(31), {status: 201, statusText: 'Created'});
            await settle();
        });

        it('QA-027 does not return to the sent form with "back"', async () => {
            harness = await RouterTestingHarness.create();
            // without it the router of a test does not hear of "back"
            router.setUpLocationChangeListener();
            await go('/catalog');
            await go('/catalog/new');
            await fillNew();
            await send();
            sent().flush(bookDetails(31), {status: 201, statusText: 'Created'});
            await settle();
            expect(router.url).toBe('/catalog/31');

            TestBed.inject(Location).back();
            await settle();

            expect(router.url).toBe('/catalog');
        });

        it('QA-028 goes back to the same list from "cancel" and from the link above', async () => {
            await open(`/catalog/new?${LIST}`);

            expect(back().textContent!.trim()).toBe(sp.PAGES.BOOK.BACK);
            expect(back().getAttribute('href')).toBe(`/catalog?${LIST}`);

            cancel().click();
            await settle();

            expect(router.url).toBe(`/catalog?${LIST}`);
        });

        it('QA-034 takes no number from the query of the address for a new book', async () => {
            await open('/catalog/new?id=7');

            http.expectNone(() => true);
            expect(text('h1')).toBe(texts.NEW_TITLE);
            expect(back().getAttribute('href')).toBe('/catalog');
        });

        it('QA-027 follows the language', async () => {
            await open();
            await send();

            translate.use('en');
            await settle();

            expect(text('h1')).toBe(en.PAGES.BOOK_FORM.NEW_TITLE);
            expect(errorOf('title')).toBe(en.ERRORS.FIELD_REQUIRED);
            expect(chosen('category')).toBe(en.PAGES.BOOK_FORM.NO_CATEGORY);
            expect(chosen('language')).toBe('Spanish');
            expect(chosen('condition')).toBe('Good');
        });
    });

    describe('the change of a book', () => {
        it('QA-028 shows grey bars while the book loads, then a form filled with it and no copies', async () => {
            await open('/catalog/7/edit');

            expect(all('.record__bar').length).toBeGreaterThan(0);
            expect(page().querySelector('form')).toBeNull();
            expect(text('[role="status"]')).toBe(sp.PAGES.BOOK.LOADING);

            http.expectOne(`${API}/7`).flush(KEPT);
            await settle();

            expect(page().querySelector('.record__bar')).toBeNull();
            expect(text('h1')).toBe(texts.EDIT_TITLE);
            expect(['title', 'author', 'year', 'isbn', 'publisher', 'description'].map((name) => control(name).value))
                .toEqual(['Ficciones', 'Jorge Luis Borges', '1944', '978-84-206-3312-1', 'Alianza', 'Uno.\nDos.']);
            expect(chosen('category')).toBe(sp.PAGES.LANDING.CATEGORY.FANTASY);
            expect(chosen('language')).toBe('Español');
            expect(page().querySelector('[data-field="initialCopies"], [data-field="condition"], .book-form__hint'))
                .toBeNull();
            expect(submit().textContent!.trim()).toBe(sp.BUTTON.SAVE);
        });

        it('QA-028 sends the fields with the version and opens the book with a message', async () => {
            await edit(KEPT, `/catalog/7/edit?${LIST}`);
            await type('publisher', '');
            await type('title', 'Ficciones (1944)');

            await send();

            const request = sent();
            expect(request.request.method).toBe('PUT');
            expect(request.request.url).toBe(`${API}/7`);
            expect(request.request.body).toEqual({...KEPT_BODY, title: 'Ficciones (1944)', publisher: null});
            request.flush({...KEPT, version: 4});
            await settle();

            expect(toast.mock.calls).toEqual([[texts.UPDATED]]);
            expect(router.url).toBe(`/catalog/7?${LIST}`);
        });

        it('QA-028 goes back to the book, with the search, from "cancel" and from the link above', async () => {
            await edit(KEPT, `/catalog/7/edit?${LIST}`);

            expect(back().textContent!.trim()).toBe(texts.BACK_BOOK);
            expect(back().getAttribute('href')).toBe(`/catalog/7?${LIST}`);

            cancel().click();
            await settle();

            expect(router.url).toBe(`/catalog/7?${LIST}`);
            // the card then takes the focus
            expect(router.lastSuccessfulNavigation()?.extras.info).toBe(FROM_BOOK_FORM);
        });

        it('QA-028 leaves a language it does not know to be chosen', async () => {
            await edit({...KEPT, language: 'FR'});

            await send();

            http.expectNone(() => true);
            expect(errorOf('language')).toBe(sp.ERRORS.FIELD_REQUIRED);
        });

        it('QA-028 fills the form anew when the address names another book', async () => {
            await edit();

            await go('/catalog/8/edit');

            expect(page().querySelector('form')).toBeNull();
            http.expectOne(`${API}/8`).flush(bookDetails(8, {title: 'Otro'}));
            await settle();
            expect(control('title').value).toBe('Otro');
        });

        it.each([400, 404])('QA-028 says that there is no book after %i', async (status) => {
            await open('/catalog/7/edit');

            await answer(http.expectOne(`${API}/7`), status);

            expect(text('h1')).toBe(sp.PAGES.BOOK.NOT_FOUND);
            expect(page().querySelector('form, .record__bar, app-button')).toBeNull();
            expect(back().getAttribute('href')).toBe('/catalog');
        });

        it.each(['abc', '1.5'])('QA-028 asks no server for the number "%s"', async (number) => {
            await open(`/catalog/${number}/edit`);

            http.expectNone(() => true);
            expect(text('h1')).toBe(sp.PAGES.BOOK.NOT_FOUND);
        });

        it.each([500, 0])('QA-028 offers to retry when the book does not load (%i)', async (status) => {
            await open('/catalog/7/edit');
            await answer(http.expectOne(`${API}/7`), status);

            expect(text('[role="alert"] p')).toBe(sp.PAGES.BOOK.ERROR);
            one('app-button button').click();
            await settle();
            // the pressed button is gone, the way back has the focus
            expect(document.activeElement).toBe(back());
            http.expectOne(`${API}/7`).flush(KEPT);
            await settle();

            expect(control('title').value).toBe('Ficciones');
        });
    });

    describe('what the server refuses', () => {
        it('QA-029 puts a taken ISBN under its field, and drops it once the field changes', async () => {
            await open();
            await fillNew();
            await type('isbn', '978-84-206-3312-1');
            await send();

            await answer(sent(), 409, problem('isbn-taken'));

            expect(errorOf('isbn')).toBe(texts.ISBN_TAKEN);
            expect(message()).toBe('');
            expect(control('isbn').value).toBe('978-84-206-3312-1');
            expect(control('title').value).toBe('Ficciones');
            expect(document.activeElement).toBe(control('isbn'));

            await type('isbn', '84-206-3312-7');
            expect(errorOf('isbn')).toBe('');
        });

        it('QA-029 asks the server again when the same ISBN is sent once more', async () => {
            await open();
            await fillNew();
            await type('isbn', '978-84-206-3312-1');
            await send();
            await answer(sent(), 409, problem('isbn-taken'));

            await send();

            await answer(sent(), 409, problem('isbn-taken'));
        });

        it('QA-029 lists what another person changed, and then saves over it on purpose', async () => {
            await edit();
            await type('title', 'Mi título');
            await send();

            await answer(sent(), 409, problem('book-changed'));
            expect(submit().disabled).toBe(true);
            const fresh = http.expectOne(`${API}/7`);
            expect(fresh.request.method).toBe('GET');
            fresh.flush({...KEPT, publisher: null, category: null, language: 'RU', year: 1945, version: 4});
            await settle();

            expect(message()).toContain(texts.CHANGED);
            expect(message()).toContain(texts.CURRENT);
            expect(changes()).toEqual([
                [texts.TITLE_LABEL, 'Ficciones'],
                ['Categoría', texts.NO_CATEGORY],
                ['Año', '1945'],
                ['Idioma', 'Ruso'],
                ['Editorial', texts.EMPTY_VALUE],
            ]);
            expect(control('title').value).toBe('Mi título');
            expect(toast).not.toHaveBeenCalled();
            expect(submit().disabled).toBe(false);
            expect(document.activeElement).toBe(submit());

            await send();

            const request = sent();
            expect(request.request.body).toEqual({...KEPT_BODY, title: 'Mi título', version: 4});
            expect(message()).toBe('');
            request.flush({...KEPT, version: 5});
            await settle();
            expect(router.url).toBe('/catalog/7');
        });

        it('QA-029 counts a book that already holds what was typed as saved', async () => {
            await edit();
            await type('title', ' Mi título ');
            await send();

            await answer(sent(), 409, problem('book-changed'));
            http.expectOne(`${API}/7`).flush({...KEPT, title: 'Mi título', version: 4});
            await settle();

            expect(toast.mock.calls).toEqual([[texts.UPDATED]]);
            expect(router.url).toBe('/catalog/7');
        });

        it.each([
            [404, sp.PAGES.BOOK.NOT_FOUND],
            [500, sp.ERRORS.SAVE_FAILED],
            [0, sp.ERRORS.SAVE_FAILED],
        ])('QA-029 keeps the fields when the newer book cannot be read (%i)', async (status, words) => {
            await edit();
            await send();
            await answer(sent(), 409, problem('book-changed'));

            await answer(http.expectOne(`${API}/7`), status);

            expect(message()).toBe(words);
            expect(control('title').value).toBe('Ficciones');
            expect(submit().disabled).toBe(false);
        });

        it.each([
            [400, sp.ERRORS.SAVE_INVALID],
            [403, sp.ERRORS.SAVE_FORBIDDEN],
            [404, sp.PAGES.BOOK.NOT_FOUND],
            [500, sp.ERRORS.SAVE_FAILED],
            [409, sp.ERRORS.SAVE_FAILED],
            [418, sp.ERRORS.SAVE_FAILED],
        ])('QA-029 says its own words after %i and keeps the fields', async (status, words) => {
            await edit();
            await type('title', 'Mi título');
            const region = one('.book-form__message');
            expect(region.getAttribute('role')).toBe('alert');
            await send();

            await answer(sent(), status);

            // the same region that was there before, so that the words are announced
            expect(one('.book-form__message')).toBe(region);
            expect(message()).toBe(words);
            expect(page().textContent).not.toContain('server text');
            expect(control('title').value).toBe('Mi título');
            expect(submit().disabled).toBe(false);
            expect(router.url).toBe('/catalog/7/edit');
            expect(document.activeElement).toBe(submit());
        });

        it('QA-029 leaves the focus in the field the user has gone on to', async () => {
            await edit();
            await send();
            control('author').focus();

            await answer(sent(), 500);

            expect(document.activeElement).toBe(control('author'));
        });

        it('QA-029 goes to the sign-in page when the token is refused', async () => {
            localStorage.setItem('access_token', validToken());
            await edit();
            await send();

            await answer(sent(), 401);

            expect(router.url).toBe('/login');
        });
    });

    describe('while the answer is on its way', () => {
        it('QA-030 spins the button and sends nothing twice', async () => {
            await open();
            await fillNew();

            await send();
            await send();
            one('form').dispatchEvent(new Event('submit'));
            await settle();

            expect(submit().disabled).toBe(true);
            expect(submit().querySelector('.p-button-loading-icon')).not.toBeNull();
            const request = sent();
            request.flush(bookDetails(31), {status: 201, statusText: 'Created'});
            await settle();
        });

        it('QA-030 waits 15 seconds, warns that the change may be saved and lets it be repeated', async () => {
            await open();
            await fillNew();
            await send();
            const request = sent();

            await pause(14900);
            expect(message()).toBe('');

            await pause(100);

            expect(request.cancelled).toBe(true);
            expect(message()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            expect(control('title').value).toBe('Ficciones');
            expect(submit().disabled).toBe(false);

            await send();
            sent().flush(bookDetails(31), {status: 201, statusText: 'Created'});
            await settle();
            expect(router.url).toBe('/catalog/31');
        });

        it('QA-030 says the same when there is no connection', async () => {
            await edit();
            await send();

            await answer(sent(), 0);

            expect(message()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
        });

        it('leads nowhere from "cancel" and from the link above until the answer comes', async () => {
            await edit(KEPT, `/catalog/7/edit?${LIST}`);

            await send();

            expect(cancel().disabled).toBe(true);
            expect(back().getAttribute('href')).toBeNull();
            expect(back().getAttribute('aria-disabled')).toBe('true');
            back().click();
            cancel().click();
            await settle();
            expect(router.url).toBe(`/catalog/7/edit?${LIST}`);

            await answer(sent(), 500);

            expect(cancel().disabled).toBe(false);
            expect(back().getAttribute('href')).toBe(`/catalog/7?${LIST}`);
            expect(back().getAttribute('aria-disabled')).toBeNull();
        });

        it.each([
            [500, 'about:blank', texts.NOT_CREATED, sp.ERRORS.SAVE_FAILED],
            [409, 'urn:library:problem:isbn-taken', texts.NOT_CREATED, texts.ISBN_TAKEN],
        ])('says that the book was not added to a user who has left the form (%i)',
            async (status, type, what, why) => {
                await open();
                await fillNew();
                await send();
                const request = sent();

                await go('/catalog');
                await answer(request, status, type);

                expect(toast.mock.calls).toEqual([[what.replace('{{title}}', 'Ficciones'), why, 'error']]);
                expect(router.url).toBe('/catalog');
            });

        it('does not say that nothing was saved when no answer came to a form that was left', async () => {
            await edit();
            await send();
            const request = sent();

            await go('/catalog');
            await answer(request, 0);

            expect(toast.mock.calls).toEqual([[sp.ERRORS.SAVE_NO_ANSWER, 'Ficciones', 'error']]);
        });

        it.each([
            ['changed by another', {...KEPT, year: 1945, version: 4}, 200, texts.CHANGED],
            ['not read again', null, 500, sp.ERRORS.SAVE_FAILED],
        ])('says that the changes were not saved, the book %s and the form left', async (_, fresh, status, why) => {
            await edit();
            await send();
            await answer(sent(), 409, problem('book-changed'));
            const read = http.expectOne(`${API}/7`);

            await go('/catalog');

            if (fresh) {
                read.flush(fresh);
                await settle();
            } else {
                await answer(read, status);
            }

            expect(toast.mock.calls).toEqual([[texts.NOT_SAVED.replace('{{title}}', 'Ficciones'), why, 'error']]);
        });

        it('QA-030 reports a success to a user who has left the form, and leaves them there', async () => {
            await open();
            await fillNew();
            await send();
            const request = sent();

            await go('/catalog');
            request.flush(bookDetails(31), {status: 201, statusText: 'Created'});
            await settle();

            expect(toast.mock.calls).toEqual([[texts.CREATED]]);
            expect(router.url).toBe('/catalog');
        });
    });
});
