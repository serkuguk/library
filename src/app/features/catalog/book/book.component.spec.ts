import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {ToastService} from 'springest/toast';

import {loginSuccess} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {User} from '@core/models/backend/user';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../../environments/environment';
import en from '../../../../assets/i18n/en.json';
import sp from '../../../../assets/i18n/sp.json';
import {bookDetails} from '../../../testing/books';
import {validToken} from '../../../testing/token';
import {ADMIN, LIBRARIAN, READER, STRANGER} from '../../../testing/users';
import {BookCopy, BookDetails} from '../catalog.api';
import {FROM_BOOK_FORM} from '../catalog.navigation';
import {BookComponent} from './book.component';

const API = `${environment.server_url}/books`;
const texts = sp.PAGES.BOOK;

const FULL = bookDetails(7, {
    title: 'Cien años de soledad', author: 'Gabriel García Márquez', category: 'NOVEL', year: 1967,
    isbn: '978-84-0000-007-0', publisher: 'Editorial de prueba', language: 'ES',
    description: 'La familia Buendía.', totalCopies: 4, availableCopies: 1,
    copies: [
        {inventoryNumber: 'INV-2026-0001', status: 'AVAILABLE', condition: 'GOOD'},
        {inventoryNumber: 'INV-2026-0002', status: 'BORROWED', condition: 'SATISFACTORY'},
        {inventoryNumber: 'INV-2026-0003', status: 'RESERVED', condition: 'DAMAGED'},
        {inventoryNumber: 'INV-2026-0004', status: 'REPAIR', condition: 'GOOD'},
        {inventoryNumber: 'INV-2026-0005', status: 'WRITTEN_OFF', condition: 'DAMAGED'},
    ],
});

@Component({template: ''})
class OtherPageComponent {}

describe('BookComponent', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let translate: TranslateService;
    let toast: jest.SpyInstance;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const text = (selector: string): string => page().querySelector(selector)?.textContent!.trim() ?? '';
    const textsOf = (selector: string): string[] => all(selector).map((element) => element.textContent!.trim());
    const facts = (): [string, string][] => all('dl > div')
        .map((fact) => [fact.querySelector('dt')!.textContent!.trim(), fact.querySelector('dd')!.textContent!.trim()]);
    const rows = (): string[][] => all('tbody tr')
        .map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent!.trim()));
    const mark = (): HTMLElement => page().querySelector('.book__head .record__mark')!;
    const back = (): HTMLAnchorElement => page().querySelector('.record__back')!;
    const retryButton = (): HTMLButtonElement | null => page().querySelector('app-button button');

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

    const signIn = (user: User): void => TestBed.inject(Store).dispatch(loginSuccess({user}));

    async function go(url: string): Promise<void> {
        const done = router.navigateByUrl(url);
        await settle();
        await done;
        await settle();
    }

    async function open(url = '/catalog/7'): Promise<TestRequest> {
        harness = await RouterTestingHarness.create();
        await go(url);

        return http.expectOne((request) => request.url.startsWith(`${API}/`));
    }

    async function show(book: BookDetails = FULL, url?: string): Promise<void> {
        const request = await open(url);
        request.flush(book);
        await settle();
    }

    async function fail(request: TestRequest, status: number): Promise<void> {
        if (status) {
            request.flush(null, {status, statusText: 'Error'});
        } else {
            request.error(new ProgressEvent('error'));
        }

        await settle();
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        localStorage.clear();
        // jsdom has neither; the page asks for the width of the screen, the lists when they open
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
                    {path: 'catalog/:id', component: BookComponent},
                    {path: 'catalog/:id/edit', component: OtherPageComponent},
                    {path: 'login', component: OtherPageComponent},
                ], withComponentInputBinding()),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                provideTranslateService(),
                provideStore(),
                provideState(loginFeature),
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

    describe('what it shows of a book', () => {
        it('QA-020 asks for the book of the address and shows all that is known of it', async () => {
            const request = await open();
            expect(request.request.url).toBe(`${API}/7`);
            expect(request.request.method).toBe('GET');
            request.flush(FULL);
            await settle();

            expect(text('h1')).toBe('Cien años de soledad');
            expect(text('.book__author')).toBe('Gabriel García Márquez');
            expect(mark().textContent!.trim()).toBe('1 de 4 disponibles');
            expect(mark().classList).not.toContain('record__mark--none');
            expect(facts()).toEqual([
                [sp.PAGES.CATALOG.COL.CATEGORY, sp.PAGES.LANDING.CATEGORY.NOVEL],
                [sp.PAGES.CATALOG.COL.YEAR, '1967'],
                [sp.PAGES.CATALOG.COL.ISBN, '978-84-0000-007-0'],
                [texts.PUBLISHER, 'Editorial de prueba'],
                [texts.LANGUAGE_LABEL, 'Español'],
            ]);
            expect(text('.book__description p')).toBe('La familia Buendía.');
            expect(textsOf('h2')).toEqual([texts.DESCRIPTION, sp.PAGES.CATALOG.COL.COPIES]);
            // no number of the book, no codes
            expect(page().textContent).not.toMatch(/AVAILABLE|BORROWED|RESERVED|REPAIR|WRITTEN_OFF|GOOD|DAMAGED|NOVEL/);
        });

        it('QA-020 names its table and writes each state and condition in words', async () => {
            await show();

            const table = page().querySelector('table')!;
            expect(page().querySelector(`#${table.getAttribute('aria-labelledby')}`)!.textContent!.trim())
                .toBe(sp.PAGES.CATALOG.COL.COPIES);
            expect(textsOf('thead th[scope="col"]')).toEqual(Object.values(texts.COL));
            expect(rows()).toEqual([
                ['INV-2026-0001', 'Disponible', 'Bueno'],
                ['INV-2026-0002', 'Prestado', 'Aceptable'],
                ['INV-2026-0003', 'Reservado', 'Dañado'],
                ['INV-2026-0004', 'En reparación', 'Bueno'],
                ['INV-2026-0005', 'Dado de baja', 'Dañado'],
            ]);
            // each state has a look of its own
            expect(all('tbody .record__mark').map((state) => state.className)).toEqual(
                ['available', 'borrowed', 'reserved', 'repair', 'written_off']
                    .map((state) => `record__mark book__status--${state}`));
        });

        it('QA-020 follows the language', async () => {
            await show();

            translate.use('en');
            await settle();

            expect(back().textContent!.trim()).toBe(en.PAGES.BOOK.BACK);
            expect(mark().textContent!.trim()).toBe('1 of 4 available');
            expect(facts()).toContainEqual([en.PAGES.BOOK.LANGUAGE_LABEL, 'Spanish']);
            expect(facts()).toContainEqual([en.PAGES.CATALOG.COL.CATEGORY, en.PAGES.LANDING.CATEGORY.NOVEL]);
            expect(textsOf('thead th')).toEqual(Object.values(en.PAGES.BOOK.COL));
            expect(rows().map((row) => row[1]))
                .toEqual(['Available', 'On loan', 'Reserved', 'In repair', 'Written off']);
            expect(rows().map((row) => row[2])).toEqual(['Good', 'Fair', 'Damaged', 'Good', 'Damaged']);
        });

        it('QA-020 leaves out what is unknown, together with its label', async () => {
            await show(bookDetails(7, {
                category: null, year: null, isbn: null, publisher: null, language: null, description: null,
            }));

            expect(page().querySelector('dl')).toBeNull();
            expect(page().querySelector('.book__description')).toBeNull();
            expect(page().textContent).not.toContain('null');
        });

        it('QA-020 shows only the known facts, and an unknown language as it came', async () => {
            await show(bookDetails(7, {category: null, isbn: null, publisher: null, language: 'FR'}));

            expect(facts()).toEqual([
                [sp.PAGES.CATALOG.COL.YEAR, '1907'],
                [texts.LANGUAGE_LABEL, 'FR'],
            ]);
        });

        it('QA-020 says that there are no copies, with a warm "0 de 0"', async () => {
            await show(bookDetails(7, {totalCopies: 0, availableCopies: 0, copies: []}));

            expect(mark().textContent!.trim()).toBe('0 de 0 disponibles');
            expect(mark().classList).toContain('record__mark--none');
            expect(page().querySelector('table')).toBeNull();
            expect(text('.book__copies .record__message p')).toBe(texts.NO_COPIES);
        });
    });

    describe('its states', () => {
        it('QA-021 shows grey bars and a working way back while the book loads', async () => {
            const request = await open('/catalog/7?q=garcia');

            expect(all('.record__bar').length).toBeGreaterThan(0);
            expect(text('[role="status"]')).toBe(texts.LOADING);
            expect(back().textContent!.trim()).toBe(texts.BACK);
            expect(back().getAttribute('href')).toBe('/catalog?q=garcia');

            request.flush(FULL);
            await settle();
            expect(page().querySelector('.record__bar')).toBeNull();
            expect(text('[role="status"]')).toBe('');
        });

        it.each([
            ['/catalog/7', '/catalog'],
            ['/catalog/7?q=garc%C3%ADa&category=NOVEL&available=true&page=2',
                '/catalog?q=garc%C3%ADa&category=NOVEL&available=true&page=2'],
        ])('QA-022 goes back from %s to %s', async (url, address) => {
            await show(FULL, url);

            expect(back().getAttribute('href')).toBe(address);
            back().click();
            await settle();
            expect(router.url).toBe(address);
        });

        it.each([400, 404])('QA-021 says that there is no book after %i, with nothing to retry', async (status) => {
            await fail(await open(), status);

            expect(text('h1')).toBe(texts.NOT_FOUND);
            // announced by the live region, which is for screen readers only
            expect(textsOf('[role="status"]')).toEqual([texts.NOT_FOUND]);
            expect(page().querySelector('[role="status"]')!.classList).toContain('sr-only');
            expect(retryButton()).toBeNull();
            expect(page().querySelector('.record__bar, table, [role="alert"]')).toBeNull();
            expect(back().getAttribute('href')).toBe('/catalog');
        });

        it('QA-021 announces a missing book in the region that said it was loading', async () => {
            const request = await open();
            const region = page().querySelector('[role="status"]')!;
            expect(region.textContent!.trim()).toBe(texts.LOADING);

            await fail(request, 404);

            expect(page().querySelector('[role="status"]')).toBe(region);
            expect(region.textContent!.trim()).toBe(texts.NOT_FOUND);
        });

        it.each(['abc', '1.5', '-1', '99999999999999999999'])(
            'QA-021 asks no server for the number "%s"', async (number) => {
                harness = await RouterTestingHarness.create();
                await go(`/catalog/${number}`);

                http.expectNone((request) => request.url.startsWith(API));
                expect(text('h1')).toBe(texts.NOT_FOUND);
                expect(text('[role="status"]')).toBe(texts.NOT_FOUND);
                expect(retryButton()).toBeNull();
                expect(back()).not.toBeNull();
            });

        it.each([
            ['an error of the server', 500],
            ['no connection', 0],
        ])('QA-021 offers to retry after %s, and moves the focus to the way back', async (_, status) => {
            await fail(await open(), status);

            expect(text('[role="alert"] p')).toBe(texts.ERROR);
            expect(retryButton()!.textContent!.trim()).toBe(sp.PAGES.CATALOG.RETRY);
            expect(page().querySelector('.record__bar, table')).toBeNull();

            retryButton()!.click();
            await settle();
            expect(document.activeElement).toBe(back());
            expect(page().querySelector('[role="alert"]')).toBeNull();
            expect(all('.record__bar').length).toBeGreaterThan(0);

            http.expectOne(`${API}/7`).flush(FULL);
            await settle();
            expect(text('h1')).toBe('Cien años de soledad');
        });

        it('QA-021 goes to the sign-in page when the token is refused', async () => {
            localStorage.setItem('access_token', validToken());

            await fail(await open(), 401);

            expect(router.url).toBe('/login');
            expect(localStorage.getItem('access_token')).toBeNull();
        });

        it('QA-021 loads the next book when the number in the address changes', async () => {
            await show();

            await go('/catalog/8');

            expect(all('.record__bar').length).toBeGreaterThan(0);
            http.expectOne(`${API}/8`).flush(bookDetails(8, {title: 'Otro'}));
            await settle();
            expect(text('h1')).toBe('Otro');
        });
    });

    describe('what else it shows', () => {
        it.each([null, '', '   '])(
            'QA-048 gives neither a value nor a label to a publisher, ISBN and language of %p', async (empty) => {
                await show(bookDetails(7, {isbn: empty, publisher: empty, language: empty}));

                expect(facts().map(([label]) => label))
                    .toEqual([sp.PAGES.CATALOG.COL.CATEGORY, sp.PAGES.CATALOG.COL.YEAR]);
            });

        it('keeps the line breaks of the description, and shows HTML as text', async () => {
            await show(bookDetails(7, {description: 'Uno.\nDos <b>tres</b>.'}));

            // that the breaks are seen is a matter of the styles, checked in the browser
            expect(page().querySelector('.book__description p')!.textContent!.trim()).toBe('Uno.\nDos <b>tres</b>.');
            expect(page().querySelector('.book__description b')).toBeNull();
        });
    });

    it('gives the focus to the way back when a saved form leads here', async () => {
        harness = await RouterTestingHarness.create();
        const done = router.navigate(['/catalog', 7], {info: FROM_BOOK_FORM});
        await settle();
        await done;

        expect(document.activeElement).toBe(back());
        http.expectOne(`${API}/7`).flush(FULL);
        await settle();
    });

    const WRITTEN_OFF: BookCopy = {
        inventoryNumber: 'INV-2026-0006', status: 'WRITTEN_OFF', condition: 'DAMAGED',
        writeOff: {reason: 'IRREPARABLE', note: 'Sin <b>tapas</b>', date: '2026-12-25'},
    };
    const KEPT = bookDetails(7, {
        title: 'Cien años de soledad', totalCopies: 4, availableCopies: 1,
        copies: [...FULL.copies.slice(0, 4), WRITTEN_OFF],
    });
    const COPIES = `${API}/7/copies`;
    const writeOffUrl = (number: string): string => `${COPIES}/${number}/write-off`;
    const problem = (name: string): string => `urn:library:problem:${name}`;

    const editLink = (): HTMLAnchorElement | null => page().querySelector('.book__heading a');
    const addButton = (): HTMLButtonElement | null => page().querySelector('.book__copies-head button');
    const writeOffButtons = (): HTMLButtonElement[] => all('.book__write-off') as HTMLButtonElement[];
    const writeOffButton = (number: string): HTMLButtonElement => writeOffButtons()
        .find((button) => button.getAttribute('aria-describedby') === `copy-${number}`)!;
    const heading = (): HTMLElement => page().querySelector('#book-copies')!;
    const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
    const action = (name: 'cancel' | 'save'): HTMLButtonElement | null =>
        page().querySelector(`[data-action="${name}"] button`);
    const cross = (): HTMLButtonElement | null => document.querySelector('.p-dialog-close-button');
    const message = (): string => text('.write-dialog__message');
    const reasons = (): HTMLElement[] => all('[data-field="reason"] .p-togglebutton');
    const errorOf = (name: string): string => text(`[data-field="${name}"] .form-field__error`);
    const note = (): HTMLTextAreaElement => page().querySelector('[data-field="note"] textarea')!;
    const posts = (): TestRequest[] => http.match((request) => request.method === 'POST');

    function sent(): TestRequest {
        const requests = posts();
        expect(requests).toHaveLength(1);

        return requests[0];
    }

    async function press(button: HTMLElement): Promise<void> {
        button.click();
        // the window and its focus come after an animation
        await pause(500);
    }

    async function escape(): Promise<void> {
        document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape', bubbles: true}));
        await pause(500);
    }

    async function choose(label: string): Promise<void> {
        await press(reasons().find((reason) => reason.textContent!.trim() === label)!);
    }

    async function explain(value: string): Promise<void> {
        note().value = value;
        note().dispatchEvent(new Event('input'));
        await settle();
    }

    async function answer(request: TestRequest, status: number, type = 'about:blank'): Promise<void> {
        if (status) {
            request.flush({type, title: 'x', status, detail: 'server text', instance: '/x'},
                {status, statusText: 'Error'});
        } else {
            request.error(new ProgressEvent('error'));
        }

        await pause(500);
    }

    async function done(request: TestRequest, copy: BookCopy): Promise<void> {
        request.flush(copy);
        await pause(500);
    }

    async function reread(book: BookDetails): Promise<void> {
        http.expectOne(`${API}/7`).flush(book);
        await pause(500);
    }

    async function showTo(user: User, book: BookDetails = KEPT, url?: string): Promise<void> {
        signIn(user);
        await show(book, url);
    }

    async function openAdd(): Promise<void> {
        await showTo(LIBRARIAN);
        await press(addButton()!);
    }

    async function openWriteOff(number = 'INV-2026-0001'): Promise<void> {
        await showTo(LIBRARIAN);
        await press(writeOffButton(number));
    }

    describe('who is offered to change the book', () => {
        it.each([ADMIN, LIBRARIAN])('QA-033 offers $role to edit, to add and to write off', async (user) => {
            await showTo(user, KEPT, '/catalog/7?q=garcia&page=2');

            expect(editLink()!.textContent!.trim()).toBe(sp.BUTTON.EDIT);
            expect(editLink()!.getAttribute('href')).toBe('/catalog/7/edit?q=garcia&page=2');
            expect(addButton()!.textContent!.trim()).toBe(texts.ADD_COPY.TITLE);
            // only the free copies and those in repair
            expect(writeOffButtons().map((button) => button.getAttribute('aria-describedby')))
                .toEqual(['copy-INV-2026-0001', 'copy-INV-2026-0004']);
            expect(writeOffButtons()[0].textContent!.trim()).toBe(texts.WRITE_OFF.ACTION);
            expect(textsOf('thead th')).toEqual([...Object.values(texts.COL), texts.ACTIONS]);
        });

        it.each([READER, STRANGER, undefined])('QA-033 offers nothing to %p, with three columns', async (user) => {
            if (user) {
                signIn(user);
            }

            await show(KEPT);

            expect(editLink()).toBeNull();
            expect(addButton()).toBeNull();
            expect(writeOffButtons()).toEqual([]);
            expect(textsOf('thead th')).toEqual(Object.values(texts.COL));
            expect(all('.book__row td')).toHaveLength(KEPT.copies.length * 3);
        });

        it('QA-033 writes the reason, the day in the language and the note of a written-off copy', async () => {
            await showTo(LIBRARIAN);

            expect(textsOf('.book__details p')).toEqual(['Daño irreparable, 25 dic 2026', 'Sin <b>tapas</b>']);
            expect(page().querySelector('.book__details b')).toBeNull();

            translate.use('en');
            await settle();

            expect(textsOf('.book__details p')[0]).toBe('Irreparable damage, 25 Dec 2026');
        });

        it('QA-033 leaves out the note that was not given', async () => {
            await showTo(LIBRARIAN, bookDetails(7, {
                copies: [{...WRITTEN_OFF, writeOff: {reason: 'LOST', note: null, date: '2026-01-01'}}],
            }));

            expect(textsOf('.book__details p')).toEqual(['Extraviado, 1 ene 2026']);
        });

        it('QA-033 puts the condition under the number on a phone, for the buttons to fit', async () => {
            window.matchMedia = (query: string) => ({
                matches: query === '(max-width: 768px)',
                media: query,
                addListener: () => {},
                removeListener: () => {},
                addEventListener: () => {},
                removeEventListener: () => {},
            }) as unknown as MediaQueryList;

            await showTo(LIBRARIAN);

            expect(textsOf('thead th')).toEqual([texts.COL.INVENTORY, texts.COL.STATUS, texts.ACTIONS]);
            expect(textsOf('.book__condition'))
                .toEqual(['Bueno', 'Aceptable', 'Dañado', 'Bueno', 'Dañado']);
        });
    });

    describe('who holds a copy', () => {
        const holder = {id: 7, ticket: 'RD-00007', name: 'Lector 7'};
        const lent = (number: string, overdueDays: number, dueDate = '2027-01-09'): BookCopy => ({
            inventoryNumber: number, status: 'BORROWED', condition: 'GOOD',
            loan: {reader: holder, dueDate, overdueDays},
        });
        const LENT = bookDetails(7, {
            totalCopies: 5, availableCopies: 1,
            copies: [
                {inventoryNumber: 'INV-2026-0001', status: 'AVAILABLE', condition: 'GOOD'},
                lent('INV-2026-0002', 3, '2026-12-23'),
                lent('INV-2026-0003', 1, '2026-12-25'),
                lent('INV-2026-0004', 0),
                {inventoryNumber: 'INV-2026-0005', status: 'REPAIR', condition: 'GOOD'},
            ],
        });
        const lendLinks = (): HTMLAnchorElement[] => all('.book__issue') as HTMLAnchorElement[];
        const holders = (): string[][] => all('.book__loan').map((line) =>
            Array.from(line.children, (part) => part.textContent!.replace(/\s+/g, ' ').trim()));

        it.each([ADMIN, LIBRARIAN])('QA-041 offers $role to lend a free copy and tells who holds a lent one',
            async (user) => {
                await showTo(user, LENT);

                expect(lendLinks().map((link) => [link.textContent!.trim(), link.getAttribute('href')]))
                    .toEqual([[texts.ISSUE, '/issue?copy=INV-2026-0001']]);
                expect(lendLinks()[0].getAttribute('aria-describedby')).toBe('copy-INV-2026-0001');
                expect(holders()).toEqual([
                    ['Lector: Lector 7 · RD-00007', 'Vence el 23 dic 2026', 'Fuera de plazo: 3 días'],
                    ['Lector: Lector 7 · RD-00007', 'Vence el 25 dic 2026', 'Fuera de plazo: 1 día'],
                    ['Lector: Lector 7 · RD-00007', 'Vence el 9 ene 2027'],
                ]);
                expect(all('.book__reader').map((link) => link.getAttribute('href')))
                    .toEqual(['/readers/7', '/readers/7', '/readers/7']);
                expect(all('.book__loan .record__mark--blocked')).toHaveLength(2);
                // writing off is as before
                expect(writeOffButtons().map((button) => button.getAttribute('aria-describedby')))
                    .toEqual(['copy-INV-2026-0001', 'copy-INV-2026-0005']);

                translate.use('en');
                await settle();

                expect(holders()[0])
                    .toEqual(['Reader: Lector 7 · RD-00007', 'Due on 23 Dec 2026', 'Overdue by 3 days']);
                expect(holders()[1][2]).toBe('Overdue by 1 day');
                expect(lendLinks()[0].textContent!.trim()).toBe(en.PAGES.BOOK.ISSUE);
            });

        it.each([READER, STRANGER, undefined])('QA-041 shows %p nothing of it, even when the answer carries it',
            async (user) => {
                if (user) {
                    signIn(user);
                }

                await show(LENT);

                expect(lendLinks()).toEqual([]);
                expect(holders()).toEqual([]);
                expect(page().querySelector('a[href^="/readers"], a[href^="/issue"]')).toBeNull();
                expect(page().textContent).not.toMatch(/Lector 7|RD-00007|dic 2026|Fuera de plazo/);
                expect(all('tbody tr')).toHaveLength(LENT.copies.length);
            });
    });

    describe('adding a copy', () => {
        it('QA-031 asks for the condition of a copy of this book, "good" at first', async () => {
            await openAdd();

            expect(text('.p-dialog-title')).toBe(texts.ADD_COPY.TITLE);
            expect(text('.write-dialog__book')).toBe('Cien años de soledad');
            expect(text('.write-dialog .p-select-label')).toBe('Bueno');
            expect(text('.write-dialog__hint')).toBe(texts.ADD_COPY.NUMBER_HINT);
            expect(action('cancel')!.textContent!.trim()).toBe(sp.BUTTON.CANCEL);
            expect(action('save')!.textContent!.trim()).toBe(sp.BUTTON.ADD);
        });

        it('QA-031 adds it, says its number and reads the card anew', async () => {
            await openAdd();

            await press(action('save')!);
            const request = sent();
            expect(request.request.url).toBe(COPIES);
            expect(request.request.body).toEqual({condition: 'GOOD'});

            await done(request, {inventoryNumber: 'INV-2026-0123', status: 'AVAILABLE', condition: 'GOOD'});

            // a line must not break inside the number: a word joiner after each hyphen
            expect(toast).toHaveBeenCalledWith('Ejemplar añadido: INV-\u20602026-\u20600123');
            expect(dialog()).toBeNull();
            await reread({...KEPT, totalCopies: 5, availableCopies: 2,
                copies: [...KEPT.copies, {inventoryNumber: 'INV-2026-0123', status: 'AVAILABLE', condition: 'GOOD'}]});

            expect(mark().textContent!.trim()).toBe('2 de 5 disponibles');
            expect(textsOf('.book__number')).toContain('INV-2026-0123');
            expect(document.activeElement).toBe(addButton());
        });

        it.each([
            ['"Cancelar"', () => press(action('cancel')!)],
            ['the cross', () => press(cross()!)],
            ['Esc', () => escape()],
        ])('QA-031 closes with %s, sends nothing and gives the focus back', async (_, close) => {
            await openAdd();

            await close();

            expect(dialog()).toBeNull();
            expect(posts()).toEqual([]);
            expect(document.activeElement).toBe(addButton());
        });

        it('QA-030 sends once, and cannot be closed until the answer comes', async () => {
            await openAdd();

            await press(action('save')!);
            await press(action('save')!);
            const request = sent();
            expect(action('save')!.disabled).toBe(true);
            expect(action('cancel')!.disabled).toBe(true);
            expect(cross()).toBeNull();
            await escape();
            expect(dialog()).not.toBeNull();

            await answer(request, 500);

            expect(message()).toBe(sp.ERRORS.SAVE_FAILED);
            expect(action('cancel')!.disabled).toBe(false);
            expect(cross()).not.toBeNull();
            expect(document.activeElement).toBe(action('save'));
            await escape();
            expect(dialog()).toBeNull();
        });

        it.each([
            [400, sp.ERRORS.SAVE_INVALID],
            [403, sp.ERRORS.SAVE_FORBIDDEN],
            [404, texts.NOT_FOUND],
            [409, sp.ERRORS.SAVE_FAILED],
        ])('QA-031 explains a refusal %i and stays', async (status, words) => {
            await openAdd();

            await press(action('save')!);
            await answer(sent(), status);

            expect(message()).toBe(words);
            expect(page().querySelector('.write-dialog__message')!.getAttribute('role')).toBe('alert');
            expect(toast).not.toHaveBeenCalled();
            await press(action('cancel')!);
        });

        it.each([
            ['no connection', () => answer(sent(), 0)],
            ['15 seconds without an answer', async () => {
                const request = sent();
                await pause(15000);
                expect(request.cancelled).toBe(true);
            }],
        ])('QA-030 warns after %s, allows to repeat and reads the card when closed', async (_, fail) => {
            await openAdd();

            await press(action('save')!);
            await fail();

            expect(message()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            expect(action('save')!.disabled).toBe(false);
            http.expectNone(() => true);

            await press(action('save')!);
            await answer(sent(), 500);
            await press(action('cancel')!);
            await reread(KEPT);
            expect(document.activeElement).toBe(addButton());
        });
    });

    describe('writing a copy off', () => {
        it('QA-032 names the copy, warns, and has no reason chosen', async () => {
            await openWriteOff('INV-2026-0004');

            expect(text('.p-dialog-title')).toBe(texts.WRITE_OFF.TITLE);
            expect(text('.write-dialog__book')).toBe('Cien años de soledad');
            expect(text('.write-off__number')).toBe('INV-2026-0004');
            expect(text('.write-off__warning')).toBe(texts.WRITE_OFF.WARNING);
            expect(reasons().map((reason) => reason.textContent!.trim()))
                .toEqual(Object.values(texts.WRITE_OFF.REASON));
            expect(all('.p-togglebutton-checked')).toEqual([]);
            expect(action('save')!.textContent!.trim()).toBe(texts.WRITE_OFF.ACTION);
            expect(all('.form-field__req').map((mark) => mark.closest<HTMLElement>('[data-field]')!.dataset['field']))
                .toEqual(['reason']);
        });

        it('QA-032 sends nothing without a reason, or without words for "another reason"', async () => {
            await openWriteOff();

            await press(action('save')!);
            expect(errorOf('reason')).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(document.activeElement).toBe(reasons()[0]);
            expect(posts()).toEqual([]);

            await choose(texts.WRITE_OFF.REASON.OTHER);
            expect(all('.form-field__req')).toHaveLength(2);
            await explain('   ');
            await press(action('save')!);
            expect(errorOf('note')).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(document.activeElement).toBe(note());
            expect(posts()).toEqual([]);

            await explain('  Regalado  ');
            await press(action('save')!);
            expect(sent().request.body).toEqual({reason: 'OTHER', note: 'Regalado'});
        });

        it('QA-032 writes it off, says so and goes to the heading, the button being gone', async () => {
            await openWriteOff();

            await choose(texts.WRITE_OFF.REASON.WORN);
            await press(action('save')!);
            const request = sent();
            expect(request.request.url).toBe(writeOffUrl('INV-2026-0001'));
            expect(request.request.body).toEqual({reason: 'WORN', note: null});
            expect(cross()).toBeNull();

            const copy: BookCopy = {...KEPT.copies[0], status: 'WRITTEN_OFF',
                writeOff: {reason: 'WORN', note: null, date: '2026-12-25'}};
            await done(request, copy);

            expect(toast).toHaveBeenCalledWith('Ejemplar dado de baja: INV-\u20602026-\u20600001');
            expect(dialog()).toBeNull();
            await reread({...KEPT, totalCopies: 3, availableCopies: 0, copies: [copy, ...KEPT.copies.slice(1)]});

            expect(writeOffButton('INV-2026-0001')).toBeUndefined();
            expect(document.activeElement).toBe(heading());
        });

        it.each([
            ['copy-in-use', texts.WRITE_OFF.IN_USE, 'BORROWED' as const],
            ['copy-written-off', texts.WRITE_OFF.ALREADY, 'WRITTEN_OFF' as const],
        ])('QA-032 after %s explains, reads the card and only closes', async (name, words, status) => {
            await openWriteOff();

            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);
            await answer(sent(), 409, problem(name));
            await reread({...KEPT, copies: [{...KEPT.copies[0], status}, ...KEPT.copies.slice(1)]});

            expect(message()).toBe(words);
            expect(action('save')).toBeNull();
            expect(action('cancel')!.textContent!.trim()).toBe(sp.BUTTON.CLOSE);
            expect(document.activeElement).toBe(action('cancel'));

            await press(action('cancel')!);
            expect(dialog()).toBeNull();
            expect(document.activeElement).toBe(heading());
        });

        it('QA-032 after 404 says that the copy is gone, and reads the card', async () => {
            await openWriteOff();

            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);
            await answer(sent(), 404);
            await reread({...KEPT, copies: KEPT.copies.slice(1)});

            expect(message()).toBe(texts.WRITE_OFF.GONE);
            expect(action('save')).toBeNull();
            expect(action('cancel')!.textContent!.trim()).toBe(sp.BUTTON.CLOSE);
            expect(document.activeElement).toBe(action('cancel'));
            await press(action('cancel')!);
            expect(document.activeElement).toBe(heading());
        });

        it.each([
            [400, sp.ERRORS.SAVE_INVALID],
            [403, sp.ERRORS.SAVE_FORBIDDEN],
            [500, sp.ERRORS.SAVE_FAILED],
        ])('QA-032 keeps what was typed after %i, and gives the focus back to the row', async (status, words) => {
            await openWriteOff();

            await choose(texts.WRITE_OFF.REASON.LOST);
            await explain('En el tren');
            await press(action('save')!);
            await answer(sent(), status);

            expect(message()).toBe(words);
            expect(note().value).toBe('En el tren');
            expect(text('.p-togglebutton-checked')).toBe(texts.WRITE_OFF.REASON.LOST);
            await press(action('cancel')!);
            expect(document.activeElement).toBe(writeOffButton('INV-2026-0001'));
        });

        it('keeps the card and the open window when the card cannot be read after a refusal', async () => {
            await openWriteOff();
            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);
            await answer(sent(), 409, problem('copy-in-use'));

            await answer(http.expectOne(`${API}/7`), 500);

            expect(message()).toBe(texts.WRITE_OFF.IN_USE);
            expect(dialog()).not.toBeNull();
            expect(text('h1')).toBe('Cien años de soledad');
            expect(text('.book__stale p')).toBe(texts.STALE);
            expect(page().querySelector('.book__stale')!.getAttribute('role')).toBe('alert');

            await press(action('cancel')!);
            await press(page().querySelector<HTMLElement>('.book__stale button')!);
            expect(document.activeElement).toBe(back());
            expect(text('h1')).toBe('Cien años de soledad');
            await reread({...KEPT, title: 'Otro título'});

            expect(page().querySelector('.book__stale')).toBeNull();
            expect(text('h1')).toBe('Otro título');
        });

        it('does not keep the card of one book for another that cannot be read', async () => {
            await showTo(LIBRARIAN);

            await go('/catalog/8');
            await answer(http.expectOne(`${API}/8`), 500);

            expect(page().querySelector('h1, table')).toBeNull();
            expect(text('[role="alert"] p')).toBe(texts.ERROR);
        });

        it.each([
            ['adding a copy', async () => {
                await openAdd();
            }, [sp.ERRORS.SAVE_FAILED, 'Cien años de soledad']],
            ['writing one off', async () => {
                await openWriteOff();
                await choose(texts.WRITE_OFF.REASON.LOST);
            }, [texts.WRITE_OFF.IN_USE, 'INV-\u20602026-\u20600001']],
        ])('tells of a refusal of %s also a user who has left', async (_, prepare, told) => {
            await prepare();
            await press(action('save')!);
            const request = sent();

            await go('/catalog');
            // a view that is gone must not be asked for anything: it would throw here
            await answer(request, 409, problem('copy-in-use'));

            expect(router.url).toBe('/catalog');
            expect(toast.mock.calls).toEqual([[...told, 'error']]);
        });

        it.each([
            ['a refusal', () => answer(sent(), 500), '.write-dialog__message p'],
            ['a missing reason', async () => {}, '[data-field="reason"]'],
        ])('scrolls the window to %s', async (name, fail, selector) => {
            await openWriteOff();
            const scroll = Element.prototype.scrollIntoView as jest.Mock;

            if (name === 'a refusal') {
                await choose(texts.WRITE_OFF.REASON.LOST);
            }

            await press(action('save')!);
            await fail();

            expect(scroll.mock.contexts).toContain(page().querySelector(selector));
        });

        it('QA-032 starts empty when opened again', async () => {
            await openWriteOff();
            await choose(texts.WRITE_OFF.REASON.OTHER);
            await explain('Algo');
            await press(action('cancel')!);

            await press(writeOffButton('INV-2026-0004'));

            expect(text('.write-off__number')).toBe('INV-2026-0004');
            expect(all('.p-togglebutton-checked')).toEqual([]);
            expect(note().value).toBe('');
            expect(all('.form-field__error')).toEqual([]);
        });

        it('QA-030 sends once, cannot be closed, and reads the card after a lost answer', async () => {
            await openWriteOff();
            await choose(texts.WRITE_OFF.REASON.LOST);

            await press(action('save')!);
            await press(action('save')!);
            const request = sent();
            expect(action('save')!.disabled).toBe(true);
            expect(action('cancel')!.disabled).toBe(true);
            expect(cross()).toBeNull();
            await escape();
            expect(dialog()).not.toBeNull();

            await pause(15000);

            expect(request.cancelled).toBe(true);
            expect(message()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            expect(action('save')!.disabled).toBe(false);
            http.expectNone(() => true);

            await escape();
            await reread({...KEPT, copies: [{...KEPT.copies[0], status: 'WRITTEN_OFF'}, ...KEPT.copies.slice(1)]});
            expect(document.activeElement).toBe(heading());
        });

        it('QA-032 goes to the sign-in page when the token is refused', async () => {
            localStorage.setItem('access_token', validToken());
            await openWriteOff();

            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);
            await answer(sent(), 401);

            expect(router.url).toBe('/login');
        });
    });
});
