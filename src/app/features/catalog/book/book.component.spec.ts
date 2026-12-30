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
import {myLoans, myReservations} from '../../../testing/my-library';
import {reader, readerPage} from '../../../testing/readers';
import {reservation, setAside, waiting} from '../../../testing/reservations';
import {validToken} from '../../../testing/token';
import {ADMIN, LIBRARIAN, READER, STRANGER} from '../../../testing/users';
import {Reservation} from '../../reservations/reservations.api';
import {BookCopy, BookDetails, WrittenOffCopy} from '../catalog.api';
import {FROM_BOOK_FORM} from '../catalog.navigation';
import {BookComponent} from './book.component';

const API = `${environment.server_url}/books`;
const BOOK_URL = /\/books\/\d+$/;
const QUEUE_URL = /\/books\/\d+\/reservations$/;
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

        return http.expectOne((request) => BOOK_URL.test(request.url));
    }

    /** The staff reads who the copies are set aside for and the line too; the others are not told. */
    async function answerQueue(line: Reservation[] = []): Promise<void> {
        for (const request of http.match((asked) => QUEUE_URL.test(asked.url))) {
            request.flush(line);
        }

        await settle();
    }

    /** A reader has the books and reservations of their own read, the staff and the others do not. */
    async function answerMine(): Promise<void> {
        for (const request of http.match((asked) => /\/me\/(loans|reservations)$/.test(asked.url))) {
            request.flush(request.request.url.endsWith('/loans') ? myLoans() : myReservations());
        }

        await settle();
    }

    async function show(book: BookDetails = FULL, url?: string, line: Reservation[] = []): Promise<void> {
        const request = await open(url);
        request.flush(book);
        await settle();
        await answerQueue(line);
        await answerMine();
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
    const plain = (element: Element): string => element.textContent!.replace(/\s+/g, ' ').trim();
    /** Who, then what is said of the reservation, then the action, as the rows say them. */
    const rowsOfLine = (): string[][] => all('.book__reservation').map((row) => [
        plain(row.querySelector('p')!),
        ...Array.from(row.querySelectorAll('.book__days > *'), plain),
        plain(row.querySelector('button')!),
    ]);
    const heldLines = (): string[][] => all('.book__details .book__loan')
        .map((line) => Array.from(line.children, plain));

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

    async function done(request: TestRequest, copy: WrittenOffCopy): Promise<void> {
        request.flush(copy);
        await pause(500);
    }

    async function reread(book: BookDetails, line: Reservation[] = []): Promise<void> {
        http.expectOne(`${API}/7`).flush(book);
        await pause(500);
        await answerQueue(line);
    }

    async function showTo(user: User, book: BookDetails = KEPT, url?: string, line: Reservation[] = []): Promise<void> {
        signIn(user);
        await show(book, url, line);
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
            // the free copies, those in repair and the one that is set aside, whose reader the window tells; not the lent
            expect(writeOffButtons().map((button) => button.getAttribute('aria-describedby')))
                .toEqual(['copy-INV-2026-0001', 'copy-INV-2026-0003', 'copy-INV-2026-0004']);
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

    describe('the page of a book for a reader', () => {
        const ME = `${environment.server_url}/me`;
        const before = (first: string, second: string): boolean =>
            !!(page().querySelector(first)!.compareDocumentPosition(page().querySelector(second)!)
                & Node.DOCUMENT_POSITION_FOLLOWING);

        // UI-4
        it('UI-4 puts the block of the reader above the facts and the description, beside the cover', async () => {
            signIn(READER);
            await show(FULL);

            expect(page().querySelector('app-book-cover')).not.toBeNull();
            expect(page().querySelector('app-reserve-block')).not.toBeNull();
            expect(before('.book__head', '.book__reserve')).toBe(true);
            expect(before('.book__reserve', '.book__facts')).toBe(true);
            expect(before('.book__facts', '.book__description')).toBe(true);
        });

        // UI-4
        it.each([null, '', '   '])('UI-4 has no section of the description when the book has %p', async (description) => {
            signIn(READER);
            await show(bookDetails(7, {description}));

            expect(page().querySelector('.book__description')).toBeNull();
            expect(page().querySelector('app-reserve-block')).not.toBeNull();
        });

        // UI-4
        it('UI-4 shows the cover and the block to no one but a reader', async () => {
            signIn(LIBRARIAN);
            await show(FULL);

            expect(page().querySelector('app-book-cover')).toBeNull();
            expect(page().querySelector('app-reserve-block')).toBeNull();
            expect(page().querySelector('app-result-strip')).toBeNull();
        });

        // UI-4
        it('UI-4 reads the book again after a reservation and puts the focus on the strip that tells it', async () => {
            signIn(READER);
            await show(FULL);

            const mine = {id: FULL.id, title: FULL.title, author: FULL.author};
            await press(page().querySelector<HTMLElement>('[data-write="reserve-7"] button')!);
            http.expectOne({method: 'POST', url: `${ME}/reservations`})
                .flush({id: 20, status: 'WAITING', book: mine, reservedOn: '2026-12-30', queuePlace: 1});
            await settle();
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations([{
                id: 20, status: 'WAITING', book: mine, reservedOn: '2026-12-30', queuePlace: 1,
            }]));
            http.expectOne(`${API}/7`).flush(FULL);
            await pause(500);

            const strip = page().querySelector('.live[role="status"] .strip');

            expect(strip!.textContent).toContain(FULL.title);
            expect(document.activeElement).toBe(strip);
            expect(page().querySelector('app-reserve-block .block')!.getAttribute('data-state')).toBe('queue');
        });

        // UI-4
        it('UI-4 reads the book again when the answer of a reservation comes while another book is loading', async () => {
            signIn(READER);
            await show(FULL);

            const mine = {id: FULL.id, title: FULL.title, author: FULL.author};
            await press(page().querySelector<HTMLElement>('[data-write="reserve-7"] button')!);
            await go('/catalog/8');
            const loading = http.expectOne(`${API}/8`);

            http.expectOne({method: 'POST', url: `${ME}/reservations`})
                .flush({id: 20, status: 'WAITING', book: mine, reservedOn: '2026-12-30', queuePlace: 1});
            await settle();
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations());
            await settle();
            // what comes now was asked for before the reservation was known
            loading.flush(bookDetails(8));
            await settle();

            http.expectOne(`${API}/8`).flush(bookDetails(8));
            await settle();
        });

        // UI-4
        it('UI-4 does not take the focus from where the reader has gone on to while the reservation was answered', async () => {
            signIn(READER);
            await show(FULL);

            const mine = {id: FULL.id, title: FULL.title, author: FULL.author};
            await press(page().querySelector<HTMLElement>('[data-write="reserve-7"] button')!);
            back().focus();
            http.expectOne({method: 'POST', url: `${ME}/reservations`})
                .flush({id: 20, status: 'WAITING', book: mine, reservedOn: '2026-12-30', queuePlace: 1});
            await settle();
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations());
            http.expectOne(`${API}/7`).flush(FULL);
            await pause(500);

            expect(document.activeElement).toBe(back());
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

    describe('who a copy is set aside for, and who waits', () => {
        const HELD: BookCopy = {
            inventoryNumber: 'INV-2026-0003', status: 'RESERVED', condition: 'GOOD',
            setAside: setAside(9, {readyUntil: '2026-12-29'}),
        };
        const SET_ASIDE = bookDetails(7, {
            title: 'Cien años de soledad', totalCopies: 3, availableCopies: 0,
            copies: [
                {inventoryNumber: 'INV-2026-0001', status: 'BORROWED', condition: 'GOOD',
                    loan: {reader: {id: 7, ticket: 'RD-00007', name: 'Lector 7'}, dueDate: '2027-01-09', overdueDays: 0}},
                HELD,
                {inventoryNumber: 'INV-2026-0004', status: 'RESERVED', condition: 'GOOD'},
            ],
        });
        const ofBook = {id: 7, title: 'Cien años de soledad', author: 'Gabriel García Márquez'};
        const LINE = [
            reservation(1, {book: ofBook, reader: {id: 9, ticket: 'RD-00009', name: 'Lector 9'},
                inventoryNumber: 'INV-2026-0003', readyUntil: '2026-12-29'}),
            waiting(2, {book: ofBook, reader: {id: 8, ticket: 'RD-00008', name: 'Lector 8'}, queuePlace: 1,
                reservedOn: '2026-12-20'}),
            waiting(3, {book: ofBook, reader: {id: 10, ticket: 'RD-00010', name: 'Lector 10'}, queuePlace: 2,
                reservedOn: '2026-12-22'}),
        ];
        const QUEUE = `${API}/7/reservations`;

        const reserveButton = (): HTMLButtonElement | null => page().querySelector('[data-action="reserve"] button');
        const cancelButtons = (): HTMLButtonElement[] =>
            all('[data-action="cancel-reservation"]') as HTMLButtonElement[];
        const reservationsHeading = (): HTMLElement => page().querySelector('#book-reservations')!;
        const strip = (): string => text('.book__outcome').replace(/\s+/g, ' ');
        const field = (): HTMLInputElement => document.querySelector<HTMLInputElement>('[data-field="search"] input')!;
        const readersAsked = (): TestRequest =>
            http.expectOne(({url, method}) => url === `${environment.server_url}/readers` && method === 'GET');

        async function typeIn(value: string): Promise<void> {
            field().value = value;
            field().dispatchEvent(new Event('input', {bubbles: true}));
            field().dispatchEvent(new KeyboardEvent('keyup', {bubbles: true}));
            await settle();
        }

        async function enter(): Promise<void> {
            field().dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
            await settle();
        }

        /** The reader is searched for, found alone and taken with Enter. */
        async function pickReader(): Promise<void> {
            await typeIn('lector');
            await enter();
            readersAsked().flush(readerPage([reader(12)]));
            await settle();
            await enter();
        }

        async function reply(request: TestRequest, body: object, status = 200): Promise<void> {
            request.flush(body, {status, statusText: 'Status'});
            await pause(500);
        }

        // QA-051 / UI-4
        it.each([ADMIN, LIBRARIAN])('QA-051 tells $role for whom a copy is set aside and until which day', async (user) => {
            await showTo(user, SET_ASIDE);

            expect(heldLines()).toEqual([
                ['Lector: Lector 7 · RD-00007', 'Vence el 9 ene 2027'],
                ['Apartado para: Lector 9 · RD-00009', 'Recoger hasta el 29 dic 2026'],
            ]);
            expect(all('.book__details .book__reader').map((link) => link.getAttribute('href')))
                .toEqual(['/readers/7', '/readers/9']);

            translate.use('en');
            await settle();

            expect(heldLines()[1]).toEqual(['Set aside for: Lector 9 · RD-00009', 'Pick up by 29 Dec 2026']);
        });

        // QA-051 / UI-4
        it('QA-051 offers the loan of a set aside copy only to the reader it waits for, and the write-off of both',
            async () => {
                await showTo(LIBRARIAN, SET_ASIDE);

                const links = all('.book__issue') as HTMLAnchorElement[];
                // the one without a reservation (a copy of the training data) is not offered to anybody
                expect(links.map((link) => link.getAttribute('href'))).toEqual(['/issue?copy=INV-2026-0003&reader=9']);
                expect(links[0].getAttribute('aria-describedby')).toBe('copy-INV-2026-0003');
                expect(writeOffButtons().map((button) => button.getAttribute('aria-describedby')))
                    .toEqual(['copy-INV-2026-0003', 'copy-INV-2026-0004']);
            });

        // QA-052 / UI-5
        it('QA-052 keeps the held row under the number and the two actions on a phone', async () => {
            window.matchMedia = (query: string) => ({
                matches: query === '(max-width: 768px)',
                media: query,
                addListener: () => {},
                removeListener: () => {},
                addEventListener: () => {},
                removeEventListener: () => {},
            }) as unknown as MediaQueryList;

            await showTo(LIBRARIAN, SET_ASIDE);

            const held = all('.book__details')[1].querySelector('td[colspan]')!;
            expect(held.getAttribute('colspan')).toBe('2');
            expect(textsOf('thead th')).toEqual([texts.COL.INVENTORY, texts.COL.STATUS, texts.ACTIONS]);
            expect(all('.book__row')[1].querySelectorAll('.book__action-list > *')).toHaveLength(2);
        });

        // QA-045
        it.each([READER, STRANGER, undefined])('QA-045 shows %p no line, no name, no button and asks for nothing',
            async (user) => {
                if (user) {
                    signIn(user);
                }

                await show(SET_ASIDE, undefined, LINE);

                http.expectNone(QUEUE);
                expect(page().querySelector('.book__reservations')).toBeNull();
                expect(reserveButton()).toBeNull();
                expect(cancelButtons()).toEqual([]);
                expect(page().querySelector('app-reserve-dialog, app-cancel-reservation-dialog')).toBeNull();
                // a reader's own block says "cola" in its hint; what is the staff's stays away
                expect(page().textContent).not.toMatch(/Lector 9|RD-00009|Lector 8|Apartado/);
                expect(page().querySelector('a[href^="/readers"], a[href^="/issue"]')).toBeNull();
            });

        // QA-051 / UI-4
        it('QA-051 lists first the copy that is set aside with its reader and day, then the line with the places',
            async () => {
                await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);

                expect(text('#book-reservations')).toBe('Reservas: 3');
                expect(rowsOfLine()).toEqual([
                    ['Lector 9 · RD-00009', 'Apartado', 'INV-2026-0003', 'Recoger hasta el 29 dic 2026', 'Anular'],
                    ['Lector 8 · RD-00008', 'Puesto en la cola: 1', 'Reservado el 20 dic 2026', 'Anular'],
                    ['Lector 10 · RD-00010', 'Puesto en la cola: 2', 'Reservado el 22 dic 2026', 'Anular'],
                ]);
                expect(all('.book__reservation .book__reader').map((link) => link.getAttribute('href')))
                    .toEqual(['/readers/9', '/readers/8', '/readers/10']);
                expect(cancelButtons()[1].getAttribute('aria-label'))
                    .toBe('Anular la reserva de «Cien años de soledad» de Lector 8');
                expect(reserveButton()!.textContent!.trim()).toBe(sp.PAGES.RESERVATIONS.RESERVE.ACTION);
            });

        // QA-051
        it('QA-051 writes the line in English, with English days', async () => {
            await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);

            translate.use('en');
            await settle();

            expect(text('#book-reservations')).toBe('Reservations: 3');
            expect(rowsOfLine()[1])
                .toEqual(['Lector 8 · RD-00008', 'Place in the queue: 1', 'Reserved on 20 Dec 2026', 'Cancel']);
            expect(page().textContent).not.toContain('PAGES.');
        });

        // QA-039
        it('QA-039 says that nobody waits for the book', async () => {
            await showTo(LIBRARIAN);

            expect(text('.book__reservations .record__message p')).toBe(texts.RESERVATIONS.EMPTY);
            expect(text('#book-reservations')).toBe('Reservas: 0');
        });

        // QA-058
        it('QA-058 keeps the card when the line cannot be read, and retries only the line', async () => {
            signIn(LIBRARIAN);
            const request = await open();
            request.flush(KEPT);
            await settle();
            await answer(http.expectOne(QUEUE), 500);

            expect(text('h1')).toBe('Cien años de soledad');
            expect(text('.book__reservations [role="alert"] p')).toBe(texts.RESERVATIONS.ERROR);
            expect(page().querySelector('.book__reservations .record__skeleton')).toBeNull();

            await press(page().querySelector<HTMLElement>('[data-action="retry-reservations"] button')!);

            expect(document.activeElement).toBe(reservationsHeading());
            http.expectNone(`${API}/7`);
            await answerQueue(LINE);
            expect(rowsOfLine()).toHaveLength(3);
        });

        // QA-039
        it('QA-039 opens the window of a reservation for this book, and tells that a line begins', async () => {
            await showTo(LIBRARIAN, SET_ASIDE);

            await press(reserveButton()!);

            expect(text('.p-dialog-title')).toBe(sp.PAGES.RESERVATIONS.RESERVE.TITLE);
            expect(text('.write-dialog__book')).toBe('Cien años de soledad');
            expect(document.activeElement).toBe(field());
            await pickReader();
            expect(text('.reserve__hint')).toBe(sp.PAGES.RESERVATIONS.RESERVE.HINT_QUEUE);
        });

        // QA-039
        it('QA-039 tells that a copy is set aside when the book has a free one', async () => {
            await showTo(LIBRARIAN, KEPT);

            await press(reserveButton()!);
            await pickReader();

            expect(text('.reserve__hint')).toBe(sp.PAGES.RESERVATIONS.RESERVE.HINT_SHELF);
        });

        // QA-039
        it('QA-039 reserves, says the place in the line in the block, reads the card and the line, keeps the cursor on the button',
            async () => {
                await showTo(LIBRARIAN, SET_ASIDE);
                await press(reserveButton()!);
                await pickReader();

                await press(action('save')!);
                const request = sent();
                expect(request.request.url).toBe(`${environment.server_url}/reservations`);
                expect(request.request.body).toEqual({bookId: 7, readerId: 12});
                await reply(request, waiting(11, {reader: {id: 12, ticket: 'RD-00012', name: 'Lector 12'}, queuePlace: 3}), 201);
                await reread(SET_ASIDE, [...LINE, waiting(11, {queuePlace: 3})]);

                expect(dialog()).toBeNull();
                expect(strip()).toBe('Reservado para Lector 12 · RD-00012. Puesto en la cola: 3.');
                expect(page().querySelector('.book__outcome')!.getAttribute('role')).toBe('status');
                expect(rowsOfLine()).toHaveLength(4);
                expect(document.activeElement).toBe(reserveButton());
            });

        // QA-039
        it('QA-039 says which copy is set aside, and until when, when the book had a free one', async () => {
            await showTo(LIBRARIAN, KEPT);
            await press(reserveButton()!);
            await pickReader();
            await press(action('save')!);

            await reply(sent(), reservation(11, {reader: {id: 12, ticket: 'RD-00012', name: 'Lector 12'}}), 201);
            await reread(KEPT);

            expect(strip()).toBe('Reservado para Lector 12 · RD-00012. Aparta el ejemplar INV-⁠2026-⁠0011, hasta el 29 dic 2026.');
        });

        // QA-058
        it('QA-058 says the refusal in the window, reads the card and the line, and leaves the block as it was', async () => {
            await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);
            await press(reserveButton()!);
            await pickReader();
            await press(action('save')!);

            await answer(sent(), 409, problem('reservation-exists'));
            await reread(SET_ASIDE, LINE);

            expect(message()).toBe(sp.PAGES.RESERVATIONS.RESERVE.REFUSAL.RESERVATION_EXISTS);
            expect(strip()).toBe('');
            await press(action('cancel')!);
            expect(document.activeElement).toBe(reserveButton());
        });

        // QA-058
        it('QA-058 says to check before a repeat when no answer came, and reads the line when the window closes',
            async () => {
                await showTo(LIBRARIAN, SET_ASIDE);
                await press(reserveButton()!);
                await pickReader();
                await press(action('save')!);

                await answer(sent(), 0);

                expect(message()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
                http.expectNone(() => true);
                await press(action('cancel')!);
                await reread(SET_ASIDE, LINE);
                expect(rowsOfLine()).toHaveLength(3);
            });

        // QA-046
        it('QA-046 asks before a reservation is cancelled, and sends nothing when the window is closed', async () => {
            await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);
            cancelButtons()[1].focus();

            await press(cancelButtons()[1]);

            expect(text('.p-dialog-title')).toBe(sp.PAGES.RESERVATIONS.CANCEL_DIALOG.TITLE);
            expect(text('.write-dialog__book')).toBe('Cien años de soledad');
            expect(dialog()!.textContent).toContain('Lector 8');
            expect(dialog()!.textContent).toContain('El lector pierde su puesto en la cola: 1.');
            await press(page().querySelector<HTMLElement>('[data-action="back"] button')!);

            expect(dialog()).toBeNull();
            expect(posts()).toEqual([]);
            expect(document.activeElement).toBe(cancelButtons()[1]);
        });

        // QA-046
        it('QA-046 cancels a copy that is set aside, says in the block where the book goes and takes the focus',
            async () => {
                await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);
                await press(cancelButtons()[0]);

                await press(page().querySelector<HTMLElement>('[data-action="cancel"] button')!);
                const request = sent();
                expect(request.request.url).toBe(`${environment.server_url}/reservations/1/cancel`);
                await reply(request, {
                    ...LINE[0], status: 'CANCELLED',
                    freedCopy: {inventoryNumber: 'INV-2026-0003', status: 'RESERVED', setAside: setAside(8)},
                });
                await reread({...SET_ASIDE, copies: [SET_ASIDE.copies[0], {...HELD, setAside: setAside(8)}, SET_ASIDE.copies[2]]},
                    LINE.slice(1));

                expect(strip()).toBe('Reserva de Lector 9 anulada. Aparta ahora el ejemplar INV-⁠2026-⁠0003 para Lector 8 · RD-00008, hasta el 29 dic 2026.');
                expect(rowsOfLine()).toHaveLength(2);
                expect(textsOf('.book__details .book__reader')).toContain('Lector 8 · RD-00008');
                expect(document.activeElement).toBe(page().querySelector('.book__outcome'));
            });

        // QA-046
        it('QA-046 says that the book goes back to the shelf, and cancels one that waits without a word of a copy',
            async () => {
                await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);
                await press(cancelButtons()[0]);
                await press(page().querySelector<HTMLElement>('[data-action="cancel"] button')!);
                await reply(sent(), {...LINE[0], status: 'CANCELLED',
                    freedCopy: {inventoryNumber: 'INV-2026-0003', status: 'AVAILABLE'}});
                await reread(SET_ASIDE, LINE.slice(1));

                expect(strip()).toBe('Reserva de Lector 9 anulada. El ejemplar INV-⁠2026-⁠0003 queda disponible: devuélvelo a la estantería.');

                await press(cancelButtons()[0]);
                await press(page().querySelector<HTMLElement>('[data-action="cancel"] button')!);
                await reply(sent(), {...LINE[1], status: 'CANCELLED'});
                await reread(SET_ASIDE, [LINE[2]]);

                expect(strip()).toBe('Reserva de Lector 8 anulada.');
            });

        // QA-046
        it('QA-046 forgets the outcome as soon as the next action begins', async () => {
            await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);
            await press(cancelButtons()[1]);
            await press(page().querySelector<HTMLElement>('[data-action="cancel"] button')!);
            await reply(sent(), {...LINE[1], status: 'CANCELLED'});
            await reread(SET_ASIDE, [LINE[0], LINE[2]]);
            expect(strip()).not.toBe('');

            await press(reserveButton()!);

            expect(strip()).toBe('');
        });

        // QA-058
        it('QA-058 explains a reservation that is closed, reads the card and the line, and only closes', async () => {
            await showTo(LIBRARIAN, SET_ASIDE, undefined, LINE);
            await press(cancelButtons()[1]);
            await press(page().querySelector<HTMLElement>('[data-action="cancel"] button')!);

            await answer(sent(), 409, problem('reservation-closed'));
            await reread(SET_ASIDE, [LINE[0], LINE[2]]);

            expect(message()).toBe(sp.PAGES.RESERVATIONS.CANCEL_DIALOG.CLOSED);
            expect(rowsOfLine()).toHaveLength(2);
            expect(strip()).toBe('');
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

        it('QA-027 says for whom a copy is set aside at once, in the block, and not in a message', async () => {
            await openAdd();
            await press(action('save')!);

            await done(sent(), {
                inventoryNumber: 'INV-2026-0071', status: 'RESERVED', condition: 'GOOD',
                setAside: setAside(5, {readyUntil: '2026-12-29'}),
            });
            await reread({...KEPT, copies: [...KEPT.copies, {
                inventoryNumber: 'INV-2026-0071', status: 'RESERVED', condition: 'GOOD',
                setAside: setAside(5),
            }]});

            expect(toast).not.toHaveBeenCalled();
            expect(text('.book__copies .book__done'))
                .toBe('Ejemplar añadido: INV-⁠2026-⁠0071. Apártalo para Lector 5 · RD-00005, hasta el 29\u00a0dic\u00a02026.');
            expect(page().querySelector('.book__done')!.getAttribute('role')).toBe('status');
            expect(document.activeElement).toBe(addButton());

            // the next action begins: the old outcome goes
            await press(addButton()!);
            expect(text('.book__copies .book__done')).toBe('');
        });

        it('QA-027 says it in a message of the app when the page was left, and in no other way', async () => {
            await openAdd();
            await press(action('save')!);
            const request = sent();

            await go('/catalog');
            request.flush({
                inventoryNumber: 'INV-2026-0071', status: 'RESERVED', condition: 'GOOD',
                setAside: setAside(5, {readyUntil: '2026-12-29'}),
            } satisfies BookCopy);
            await settle();

            expect(toast.mock.calls).toEqual([[
                'Ejemplar añadido: INV-⁠2026-⁠0071. Apártalo para Lector 5 · RD-00005, hasta el 29\u00a0dic\u00a02026.',
            ]]);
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

        const HELD_COPY: BookCopy = {
            inventoryNumber: 'INV-2026-0003', status: 'RESERVED', condition: 'DAMAGED',
            setAside: setAside(9, {readyUntil: '2026-12-29'}),
        };
        const WITH_HELD = bookDetails(7, {
            title: 'Cien años de soledad', totalCopies: 2, availableCopies: 0,
            copies: [{inventoryNumber: 'INV-2026-0002', status: 'BORROWED', condition: 'GOOD'}, HELD_COPY],
        });
        const WITH_FREE = {...WITH_HELD, availableCopies: 1, copies: [
            ...WITH_HELD.copies, {inventoryNumber: 'INV-2026-0005', status: 'AVAILABLE', condition: 'GOOD'},
        ] satisfies BookCopy[]};

        async function openHeld(book: BookDetails): Promise<void> {
            await showTo(LIBRARIAN, book);
            await press(writeOffButton('INV-2026-0003'));
        }

        // QA-047
        it('QA-047 says beforehand whose copy it is, and that the reader goes back to the line', async () => {
            await openHeld(WITH_HELD);

            expect(text('.write-off__held').replace(/\s+/g, ' '))
                .toBe('Está apartado para Lector 9. Su reserva no se pierde: vuelve a su puesto en la cola.');
            expect(page().querySelector('.write-off__held b')!.textContent).toBe('Lector 9');
            expect(text('.write-off__warning')).toBe(texts.WRITE_OFF.WARNING);
        });

        // QA-047
        it('QA-047 says beforehand that another free copy is set aside for the reader, when the book has one', async () => {
            await openHeld(WITH_FREE);

            expect(text('.write-off__held').replace(/\s+/g, ' '))
                .toBe('Está apartado para Lector 9. Su reserva no se pierde: se le apartará otro ejemplar disponible.');

            translate.use('en');
            await settle();

            expect(text('.write-off__held').replace(/\s+/g, ' ')).toBe(
                'It is set aside for Lector 9. Their reservation is not lost: another available copy is set aside for them.');
        });

        // QA-047
        it('QA-047 says nothing of a reader for a copy that is not set aside', async () => {
            await openWriteOff('INV-2026-0004');

            expect(page().querySelector('.write-off__held')).toBeNull();
        });

        // QA-047
        it('QA-047 says in the block that the reservation went back to the line, with its place', async () => {
            await openHeld(WITH_HELD);
            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);

            const written: WrittenOffCopy = {
                ...HELD_COPY, status: 'WRITTEN_OFF', setAside: undefined,
                writeOff: {reason: 'LOST', note: null, date: '2026-12-25'},
                reservation: waiting(4, {reader: {id: 9, ticket: 'RD-00009', name: 'Lector 9'}, queuePlace: 1}),
            };
            await done(sent(), written);
            const {reservation: line, ...copy} = written;
            await reread({...WITH_HELD, copies: [WITH_HELD.copies[0], copy]}, [line!]);

            expect(toast).not.toHaveBeenCalled();
            expect(text('.book__copies .book__done')).toBe(
                'Ejemplar dado de baja: INV-⁠2026-⁠0003. La reserva de Lector 9 · RD-00009 vuelve a la cola: puesto 1.');
            expect(rowsOfLine()).toEqual([['Lector 9 · RD-00009', 'Puesto en la cola: 1', 'Reservado el 24 dic 2026', 'Anular']]);
            expect(document.activeElement).toBe(heading());
        });

        // QA-047
        it('QA-047 says in the block which other copy was set aside for the reader, and until when', async () => {
            await openHeld(WITH_FREE);
            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);

            await done(sent(), {
                ...HELD_COPY, status: 'WRITTEN_OFF', setAside: undefined,
                writeOff: {reason: 'LOST', note: null, date: '2026-12-25'},
                reservation: reservation(4, {reader: {id: 9, ticket: 'RD-00009', name: 'Lector 9'},
                    inventoryNumber: 'INV-2026-0005', readyUntil: '2026-12-29'}),
            });
            await reread(WITH_FREE);

            expect(text('.book__copies .book__done')).toBe(
                'Ejemplar dado de baja: INV-⁠2026-⁠0003. Aparta ahora el ejemplar INV-⁠2026-⁠0005 para Lector 9 · RD-00009, hasta el 29\u00a0dic\u00a02026.');
            expect(all('.book__copies .book__done .number').map((number) => number.textContent!.replace(/⁠/g, '')))
                .toEqual(['INV-2026-0003', 'INV-2026-0005']);
        });

        // QA-047
        it('QA-047 keeps the message of the app for a copy that was not set aside', async () => {
            await openWriteOff();
            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);

            await done(sent(), {...KEPT.copies[0], status: 'WRITTEN_OFF',
                writeOff: {reason: 'LOST', note: null, date: '2026-12-25'}});
            await reread(KEPT);

            expect(toast).toHaveBeenCalledWith('Ejemplar dado de baja: INV-⁠2026-⁠0001');
            expect(text('.book__copies .book__done')).toBe('');
        });

        // QA-047
        it('QA-047 says it in a message of the app when the page was left, and in no other way', async () => {
            await openHeld(WITH_HELD);
            await choose(texts.WRITE_OFF.REASON.LOST);
            await press(action('save')!);
            const request = sent();

            await go('/catalog');
            request.flush({
                ...HELD_COPY, status: 'WRITTEN_OFF', setAside: undefined,
                reservation: waiting(4, {reader: {id: 9, ticket: 'RD-00009', name: 'Lector 9'}, queuePlace: 2}),
            } satisfies WrittenOffCopy);
            await settle();

            expect(toast.mock.calls).toEqual([[
                'Ejemplar dado de baja: INV-⁠2026-⁠0003. La reserva de Lector 9 · RD-00009 vuelve a la cola: puesto 2.',
            ]]);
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
            await answerQueue();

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
            await answerQueue();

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
