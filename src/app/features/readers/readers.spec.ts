import {standing} from '../../testing/fines';
import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {BreakpointObserver} from '@angular/cdk/layout';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {BehaviorSubject} from 'rxjs';
import {ToastService} from 'springest/toast';

import {loginSuccess, logOut} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {book, bookPage} from '../../testing/books';
import {loan, readerLoans} from '../../testing/loans';
import {reader, readerDetails, readerPage} from '../../testing/readers';
import {heldBy, reservation, setAside, waiting} from '../../testing/reservations';
import {LIBRARIAN} from '../../testing/users';
import type {Loan, ReaderRefusal, RenewRefusal} from './readers.api';
import {ReaderFormComponent} from './reader-form/reader-form.component';
import {ReaderComponent} from './reader/reader.component';
import {ReadersComponent} from './readers.component';

const API = `${environment.server_url}/readers`;
const list = sp.PAGES.READERS;
const card = sp.PAGES.READER;
const form = sp.PAGES.READER_FORM;
const KEPT = readerDetails(7);
/** What a change of `KEPT` sends when nothing is edited. */
const KEPT_BODY = {
    name: KEPT.name, phone: KEPT.phone, email: KEPT.email, birthDate: KEPT.birthDate, address: KEPT.address, version: 3,
};

@Component({template: ''})
class OtherPageComponent {}

describe('Readers', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let toast: jest.SpyInstance;
    let phone: BehaviorSubject<{matches: boolean}>;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T => page().querySelector<T>(selector)!;
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const text = (selector: string): string => page().querySelector(selector)?.textContent!.trim() ?? '';
    const texts = (selector: string): string[] => all(selector).map((element) => element.textContent!.trim());
    const focused = (): Element | null => document.activeElement;

    // the clock is the test's, so that a wait is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
            http?.match(({url, method}) => method === 'GET' && url.endsWith('/standing'))
                .filter(request => !request.cancelled).forEach(request => request.flush(standing()));
        }
    }

    async function go(url: string): Promise<void> {
        const done = router.navigateByUrl(url);
        await settle();
        await done;
        await settle();
    }

    async function press(element: HTMLElement): Promise<void> {
        element.click();
        await settle(20);
    }

    async function reply(request: TestRequest, body: object, status = 200): Promise<void> {
        request.flush(body, {status, statusText: 'Status'});
        await settle();
    }

    async function refuse(request: TestRequest, status: number, type = 'about:blank'): Promise<void> {
        if (status) {
            await reply(request, {type, title: 'x', status, detail: 'server text', instance: '/x'}, status);
        } else {
            request.error(new ProgressEvent('error'));
            await settle();
        }
    }

    const asked = (): TestRequest => http.expectOne(({url, method}) => url === API && method === 'GET');
    const params = (request: TestRequest): Record<string, string | null> => Object.fromEntries(
        request.request.params.keys().map((key) => [key, request.request.params.get(key)]));

    const loansAsked = (id = 7): TestRequest => http.expectOne(`${API}/${id}/loans`);
    const reservationsAsked = (id = 7): TestRequest => http.expectOne(`${API}/${id}/reservations`);
    const noReservations = (id = 7): Promise<void> => reply(reservationsAsked(id), heldBy(0));
    /** A card that is opened asks for the books of its reader and for its reservations too. */
    const noBooks = async (id = 7): Promise<void> => {
        await reply(loansAsked(id), readerLoans());
        await noReservations(id);
    };

    async function openCard(data = KEPT): Promise<void> {
        await go('/readers/7');
        await reply(http.expectOne(`${API}/7`), data);
        await noBooks();
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        localStorage.clear();
        phone = new BehaviorSubject<{matches: boolean}>({matches: false});
        // jsdom has neither; the lists and windows of springest ask for them when they open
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
                    {path: 'readers', component: ReadersComponent},
                    {path: 'readers/new', component: ReaderFormComponent},
                    {path: 'readers/:id/edit', component: ReaderFormComponent},
                    {path: 'readers/:id', component: ReaderComponent},
                    {path: '**', component: OtherPageComponent},
                ], withComponentInputBinding()),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                provideStore(),
                provideState(loginFeature),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
                {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
                {provide: BreakpointObserver, useValue: {observe: () => phone}},
                AuthTokenStorageService,
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        TestBed.inject(Store).dispatch(loginSuccess({user: LIBRARIAN} as Parameters<typeof loginSuccess>[0]));
        http = TestBed.inject(HttpTestingController);
        router = TestBed.inject(Router);
        toast = jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
        harness = await RouterTestingHarness.create();
    });

    afterEach(() => {
        http.verify();
        jest.useRealTimers();
    });

    describe('the list', () => {
        const field = (): HTMLInputElement => one<HTMLInputElement>('.readers__search input');

        async function type(value: string): Promise<void> {
            field().value = value;
            field().dispatchEvent(new Event('input'));
            field().dispatchEvent(new KeyboardEvent('keyup'));
            await settle();
        }

        async function choose(label: string): Promise<void> {
            await press(one('.readers__status .p-select'));
            await press(Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
                .find((option) => option.textContent!.trim() === label)!);
        }

        it('shows the readers with their state in words', async () => {
            await go('/readers');
            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10'});
            await reply(request, readerPage([reader(1), reader(2, {blocked: true})]));

            expect(texts('thead th')).toEqual(Object.values(list.COL));
            expect(all('tbody tr').map((row) => Array.from((row as HTMLTableRowElement).cells, (cell) => cell.textContent!.trim())))
                .toEqual([
                    ['Lector 1', 'RD-00001', card.ACTIVE, '31 ene 2026'],
                    ['Lector 2', 'RD-00002', card.BLOCKED, '31 ene 2026'],
                ]);
            expect(one('tbody a').getAttribute('href')).toBe('/readers/1');
            expect(text('[role="status"]')).toBe('Lectores encontrados: 2');
        });

        it('puts the ticket under the name on a phone', async () => {
            phone.next({matches: true});
            await go('/readers');
            await reply(asked(), readerPage([reader(1)]));

            expect(all('thead th').filter((cell) => !cell.hidden).map((cell) => cell.textContent!.trim()))
                .toEqual([list.COL.NAME, list.COL.STATUS]);
            expect(text('tbody td:first-child .readers__ticket')).toBe('RD-00001');
        });

        it('searches once the typing rests, and never writes the name into the address', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(1)]));

            await type('ana');
            await settle(200);
            http.expectNone(() => true);
            await type('ana garcia');
            await settle(300);

            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10', q: 'ana garcia'});
            await reply(request, readerPage([]));
            expect(text('.record__message p')).toBe(list.EMPTY);
            expect(router.url).toBe('/readers');
        });

        it('filters, turns the pages and starts each new search on its first page', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(1)], 25));

            await press(all('.p-paginator-page')[1]);
            const second = asked();
            expect(params(second)).toEqual({page: '2', size: '10'});
            await reply(second, readerPage([reader(11)], 25, 2));

            await choose(list.STATUS_BLOCKED);
            const blocked = asked();
            expect(params(blocked)).toEqual({page: '1', size: '10', blocked: 'true'});
            await reply(blocked, readerPage([]));

            await choose(list.STATUS_ACTIVE);
            const active = asked();
            expect(params(active)).toEqual({page: '1', size: '10', blocked: 'false'});
            await reply(active, readerPage([]));

            await press(one('.record__message button'));
            const everyone = asked();
            expect(params(everyone)).toEqual({page: '1', size: '10'});
            await reply(everyone, readerPage([]));
            expect(text('.record__message p')).toBe(list.NO_READERS);
            expect(document.activeElement).toBe(field());
        });

        it('opens the same list on the way back from a card, with what was still being typed', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(7)]));
            await type('lector');
            one('tbody a').click();
            await settle();
            http.match(({url}) => url === API);
            await reply(http.expectOne(`${API}/7`), KEPT);
            await noBooks();

            await press(one('.record__back'));

            expect(router.url).toBe('/readers');
            expect(field().value).toBe('lector');
            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10', q: 'lector'});
            await reply(request, readerPage([reader(7)]));
        });

        it('leaves nothing of a search to the next user', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(1)]));
            await type('ana');
            await settle(300);
            await reply(asked(), readerPage([reader(1)]));

            await go('/other');
            TestBed.inject(Store).dispatch(logOut());
            await go('/readers');

            expect(field().value).toBe('');
            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10'});
            await reply(request, readerPage([]));
        });

        it('says that the list did not come and asks again', async () => {
            await go('/readers');
            await refuse(asked(), 500);
            expect(text('[role="alert"] p')).toBe(list.ERROR);

            await press(one('[role="alert"] button'));

            await reply(asked(), readerPage([reader(1)]));
            expect(texts('tbody a')).toEqual(['Lector 1']);
            expect(document.activeElement).toBe(field());
        });
    });

    describe('the card', () => {
        const block = (): HTMLButtonElement => one<HTMLButtonElement>('[data-action="block"] button');
        const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
        const confirm = (): HTMLButtonElement =>
            document.querySelector<HTMLButtonElement>('[role="dialog"] [data-action="save"] button')!;

        it('shows what is known and leaves out the rest', async () => {
            await openCard();
            expect(text('h1')).toBe('Lector 7');
            expect(text('.reader__ticket')).toBe('RD-00007');
            expect(text('.record__mark')).toBe(card.ACTIVE);
            expect(texts('dt')).toEqual([card.PHONE, card.EMAIL, card.BIRTH_DATE, card.ADDRESS, card.REGISTERED]);
            expect(texts('dd')).toEqual(
                ['+34 600 123 456', 'lector7@example.test', '6 may 1990', 'Calle Mayor 1', '31 ene 2026']);

            await go('/readers/8');
            await reply(http.expectOne(`${API}/8`), readerDetails(8, {birthDate: null, address: null}));
            await noBooks(8);
            expect(texts('dt')).toEqual([card.PHONE, card.EMAIL, card.REGISTERED]);
        });

        it.each([['/readers/abc', 0], ['/readers/7', 404]])('says that %s is nobody', async (url, status) => {
            await go(url);

            if (status) {
                await refuse(loansAsked(), status);
                await refuse(reservationsAsked(), status);
                await refuse(http.expectOne(`${API}/7`), status);
            }

            expect(text('h1')).toBe(card.NOT_FOUND);
        });

        it('says that the card did not come and asks again', async () => {
            await go('/readers/7');
            await noBooks();
            await refuse(http.expectOne(`${API}/7`), 500);
            expect(text('[role="alert"] p')).toBe(card.ERROR);

            await press(one('[role="alert"] button'));

            await reply(http.expectOne(`${API}/7`), KEPT);
            expect(text('h1')).toBe('Lector 7');
        });

        it('QA-040 lists the books at home with their days and delays', async () => {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await noReservations();
            const request = loansAsked();
            expect(request.request.method).toBe('GET');
            expect(text('#reader-loans')).toBe(card.LOANS);

            await reply(request, readerLoans(0, {
                loans: [
                    loan(1, {overdueDays: 3, dueDate: '2026-12-23'}),
                    loan(2, {overdueDays: 1, dueDate: '2026-12-25'}),
                    loan(3, {book: {id: 9, title: 'Otro libro', author: 'Autor'}}),
                ],
            }));

            expect(text('#reader-loans')).toBe('En préstamo: 3 de 5');
            expect(all('.reader__book').map((link) => [link.textContent!.trim(), link.getAttribute('href')])).toEqual(
                [['Libro 1', '/catalog/3'], ['Libro 2', '/catalog/3'], ['Otro libro', '/catalog/9']]);
            expect(texts('.reader__number')).toEqual(['INV-2026-0001', 'INV-2026-0002', 'INV-2026-0003']);
            const days = (): string[][] => all('.reader__days')
                .map((line) => Array.from(line.querySelectorAll('span'), (part) => part.textContent!.trim()));
            expect(days()).toEqual([
                ['Prestado el 26 dic 2026', 'Vence el 23 dic 2026', 'Fuera de plazo: 3 días'],
                ['Prestado el 26 dic 2026', 'Vence el 25 dic 2026', 'Fuera de plazo: 1 día'],
                ['Prestado el 26 dic 2026', 'Vence el 9 ene 2027'],
            ]);
            expect(all('.reader__days .record__mark--blocked')).toHaveLength(2);

            TestBed.inject(TranslateService).use('en');
            await settle();

            expect(text('#reader-loans')).toBe('On loan: 3 of 5');
            expect(days()[0]).toEqual(['Issued on 26 Dec 2026', 'Due on 23 Dec 2026', 'Overdue by 3 days']);
            expect(days()[1][2]).toBe('Overdue by 1 day');
        });

        it('QA-040 says that a reader has no books', async () => {
            await openCard();

            expect(text('#reader-loans')).toBe('En préstamo: 0 de 5');
            expect(text('.reader__loans p')).toBe(card.NO_LOANS);
            expect(page().querySelector('.reader__list')).toBeNull();
        });

        it('QA-040 offers to lend to a reader who is not blocked, and not to a blocked one', async () => {
            const lend = (): Element | null => page().querySelector('.reader__issue');
            await openCard(readerDetails(7, {blocked: true}));
            expect(lend()).toBeNull();

            await press(block());
            await reply(http.expectOne(`${API}/7/unblock`), KEPT);
            await noBooks();

            expect(lend()!.textContent!.trim()).toBe(card.ISSUE);
            expect(lend()!.getAttribute('href')).toBe('/issue?reader=7');
        });

        it('QA-040 keeps the card when the books cannot be read, and reads them again', async () => {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await noReservations();
            await refuse(loansAsked(), 500);

            expect(text('h1')).toBe('Lector 7');
            expect(text('.reader__loans [role="alert"] p')).toBe(card.LOANS_ERROR);

            await press(one('[data-action="retry-loans"] button'));
            expect(focused()).toBe(one('#reader-loans'));
            await reply(loansAsked(), readerLoans(1));

            expect(text('#reader-loans')).toBe('En préstamo: 1 de 5');
            expect(page().querySelector('.reader__loans [role="alert"] p')).toBeNull();
        });

        it('blocks only after a confirmation and keeps the button', async () => {
            await openCard();
            const button = block();
            expect(button.textContent!.trim()).toBe(card.BLOCK.ACTION);

            await press(button);
            expect(dialog()!.textContent).toContain(card.BLOCK.WARNING);
            http.expectNone(() => true);

            await press(confirm());
            const request = http.expectOne(`${API}/7/block`);
            expect(request.request.method).toBe('POST');
            await reply(request, readerDetails(7, {blocked: true}));
            await reply(http.expectOne(`${API}/7`), readerDetails(7, {blocked: true}));
            await noBooks();

            expect(toast.mock.calls).toEqual([[card.BLOCK.DONE]]);
            expect(text('.record__mark')).toBe(card.BLOCKED);
            expect(block()).toBe(button);
            expect(button.textContent!.trim()).toBe(card.UNBLOCK.ACTION);
        });

        it.each([
            [0, sp.ERRORS.SAVE_NO_ANSWER],
            [403, sp.ERRORS.SAVE_FORBIDDEN],
            [404, card.NOT_FOUND],
            [500, sp.ERRORS.SAVE_FAILED],
        ])('stays in the window when the block is answered with %i', async (status, reason) => {
            await openCard();
            await press(block());
            await press(confirm());

            await refuse(http.expectOne(`${API}/7/block`), status);

            expect(document.querySelector('[role="dialog"] [role="alert"]')!.textContent!.trim()).toBe(reason);
            expect(document.activeElement).toBe(confirm());
            expect(toast).not.toHaveBeenCalled();
        });

        it('unblocks at once and gives the focus back to the button', async () => {
            await openCard(readerDetails(7, {blocked: true}));
            block().focus();

            await press(block());
            const request = http.expectOne(`${API}/7/unblock`);
            expect(block().disabled).toBe(true);
            block().blur();
            await reply(request, KEPT);
            await noBooks();

            expect(dialog()).toBeNull();
            expect(toast.mock.calls).toEqual([[card.UNBLOCK.DONE]]);
            expect(text('.record__mark')).toBe(card.ACTIVE);
            expect(document.activeElement).toBe(block());
        });

        it('says why the reader is still blocked and reads the card again', async () => {
            await openCard(readerDetails(7, {blocked: true}));
            await press(block());

            await refuse(http.expectOne(`${API}/7/unblock`), 0);

            expect(text('.reader__message')).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            await reply(http.expectOne(`${API}/7`), KEPT);
            await noBooks();
            expect(text('.record__mark')).toBe(card.ACTIVE);
        });

        /** A card of a reader whom the library will not lend to or reserve for, as long as the block stands. */
        async function openBlocked(): Promise<void> {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), readerDetails(7, {blocked: true}));
            await reply(loansAsked(), readerLoans(0, {refusal: 'reader-blocked'}));
            await reply(reservationsAsked(), heldBy(0, {refusal: 'reader-blocked'}));
        }

        const reserveButton = (): HTMLElement | null => page().querySelector('[data-action="reserve"] button');

        it('reads the books and the reservations again after an unblock, so that "Reservar" comes back', async () => {
            await openBlocked();
            expect(reserveButton()).toBeNull();
            expect(text('.reader__why')).toContain(card.WHY.READER_BLOCKED);

            await press(block());
            await reply(http.expectOne(`${API}/7/unblock`), KEPT);
            await reply(loansAsked(), readerLoans());
            await reply(reservationsAsked(), heldBy(0));

            expect(text('.record__mark')).toBe(card.ACTIVE);
            expect(reserveButton()).not.toBeNull();
            expect(page().querySelector('.reader__why')).toBeNull();
        });

        it('reads the books and the reservations again after a block, so that the actions are no longer offered',
            async () => {
                await openCard();
                expect(reserveButton()).not.toBeNull();

                await press(block());
                await press(confirm());
                await reply(http.expectOne(`${API}/7/block`), readerDetails(7, {blocked: true}));
                await reply(http.expectOne(`${API}/7`), readerDetails(7, {blocked: true}));
                await reply(loansAsked(), readerLoans(0, {refusal: 'reader-blocked'}));
                await reply(reservationsAsked(), heldBy(0, {refusal: 'reader-blocked'}));

                expect(reserveButton()).toBeNull();
                expect(text('.reader__why')).toContain(card.WHY.READER_BLOCKED);
            });

        it('reads the books and the reservations again when an unblock was refused', async () => {
            await openBlocked();
            await press(block());

            await refuse(http.expectOne(`${API}/7/unblock`), 0);
            await reply(http.expectOne(`${API}/7`), KEPT);
            await reply(loansAsked(), readerLoans());
            await reply(reservationsAsked(), heldBy(0));

            expect(text('.reader__message')).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            expect(reserveButton()).not.toBeNull();
        });

        it('tells of a failure also a user who has left', async () => {
            await openCard();
            await press(block());
            await press(confirm());
            const request = http.expectOne(`${API}/7/block`);
            await go('/other');

            await refuse(request, 500);

            expect(toast.mock.calls).toEqual([[sp.ERRORS.SAVE_FAILED, 'Lector 7', 'error']]);
        });

        it('names no reader once the session is over', async () => {
            await openCard();
            await press(block());
            await press(confirm());
            const request = http.expectOne(`${API}/7/block`);
            await go('/other');
            TestBed.inject(Store).dispatch(logOut());

            await refuse(request, 500);

            expect(toast).not.toHaveBeenCalled();
        });
    });

    describe('the renewal of the books at home', () => {
        const LOANS = `${environment.server_url}/loans`;
        const problem = (name: string): string => `urn:library:problem:${name}`;
        /** The words as they read: no word joiner, one space for any run of spaces. */
        const words = (value: string): string => value.replace(/⁠/g, '').replace(/\s+/g, ' ').trim();
        const plain = (element: Element | null): string => words(element?.textContent ?? '');
        const renewable = (id: number, data: Partial<Loan> = {}): Loan => loan(id, {
            book: {id: 10 + id, title: `Libro ${id}`, author: 'Autora'},
            dueDate: '2026-12-29',
            renewal: {used: 0, remaining: 2, newDueDate: '2027-01-12', refusal: null},
            ...data,
        });
        const refused = (id: number, refusal: Exclude<RenewRefusal, 'loan-changed'>, data: Partial<Loan> = {}): Loan =>
            renewable(id, {renewal: {used: refusal === 'renewals-exhausted' ? 2 : 0, remaining: 0, refusal}, ...data});
        const once = (id: number, due: string): Loan => renewable(id, {
            dueDate: due,
            renewal: {used: 1, remaining: 1, newDueDate: '2027-01-26', refusal: null},
        });
        const rowOf = (id: number): HTMLElement => one(`[data-loan="${id}"]`);
        const renewButton = (id: number): HTMLButtonElement | null =>
            page().querySelector<HTMLButtonElement>(`[data-loan="${id}"] [data-action="renew"] button`);
        const notes = (): string[] => all('.reader__loan .reader__note').map(plain);
        const strip = (): string => plain(page().querySelector('.reader__loans .reader__outcome'));
        const refusal = (): string => plain(page().querySelector('.reader__loans .reader__refusal'));
        const renewAsked = (id: number): TestRequest => http.expectOne(`${LOANS}/${id}/renew`);

        async function openBooks(loans: Loan[]): Promise<void> {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await reply(loansAsked(), readerLoans(0, {loans}));
            await noReservations();
        }

        /** The books are read again, and the reservations with them: both say what stops a loan or a reservation. */
        async function reread(loans: Loan[]): Promise<void> {
            await reply(loansAsked(), readerLoans(0, {loans}));
            await noReservations();
        }

        // QA-049 / UI-2
        it('QA-049 offers each book either its renewal with what is left and the new day, or the reason', async () => {
            await openBooks([
                renewable(1),
                refused(2, 'book-awaited'),
                refused(3, 'renewals-exhausted'),
                refused(4, 'renewals-off'),
                refused(5, 'reader-blocked'),
                refused(6, 'reader-inactive'),
            ]);

            expect(notes()).toEqual([
                'Renovaciones que quedan: 2. Nuevo plazo: 12 ene 2027',
                'No se puede renovar: otro lector espera este libro',
                'No se puede renovar: no quedan renovaciones',
                'No se puede renovar: las renovaciones están desactivadas',
                'No se puede renovar: el lector está bloqueado',
                'No se puede renovar: el lector no está activo',
            ]);
            expect(all('[data-action="renew"]').map((button) => button.closest('[data-loan]')!.getAttribute('data-loan')))
                .toEqual(['1']);
            expect(plain(renewButton(1))).toBe(card.RENEWAL.ACTION);
            expect(renewButton(1)!.getAttribute('aria-label')).toBe('Renovar «Libro 1»');
            // no code of the server reaches the screen
            expect(page().textContent).not.toMatch(/book-awaited|renewals-|PAGES\./);

            TestBed.inject(TranslateService).use('en');
            await settle();

            expect(notes()[0]).toBe('Renewals left: 2. New due date: 12 Jan 2027');
            expect(notes()[1]).toBe('Cannot be renewed: another reader is waiting for this book');
            expect(plain(renewButton(1))).toBe('Renew');
        });

        // QA-052 / UI-5
        it('QA-052 gives the button of a renewal the height of a finger on a phone', async () => {
            await openBooks([renewable(1)]);

            expect(one('[data-action="renew"]').classList).toContain('button-touch');
            expect(one('[data-action="renew"] button').classList).toContain('p-button-outlined');
        });

        // QA-038
        it('QA-038 renews at once with the number on the screen, keeps the button busy and sends once', async () => {
            await openBooks([renewable(1), renewable(2)]);
            renewButton(1)!.focus();

            await press(renewButton(1)!);
            await press(renewButton(1)!);

            const request = renewAsked(1);
            expect(request.request.method).toBe('POST');
            expect(request.request.body).toEqual({renewalsUsed: 0});
            // the pressed button is not turned off, that would take the focus from it; it is busy and does nothing
            expect(renewButton(1)!.disabled).toBe(false);
            expect(renewButton(1)!.getAttribute('aria-busy')).toBe('true');
            expect(renewButton(1)!.getAttribute('aria-disabled')).toBe('true');
            expect(document.activeElement).toBe(renewButton(1));
            // the other book waits for this one: the line above the books has room for one answer
            expect(renewButton(2)!.disabled).toBe(true);
            expect(strip()).toBe('');
        });

        // QA-038 / QA-049
        it('QA-038 shows the new day and what is left without a reload, and the focus stays on the same book', async () => {
            await openBooks([renewable(1), renewable(2, {dueDate: '2027-01-02'})]);
            renewButton(1)!.focus();

            await press(renewButton(1)!);
            await reply(renewAsked(1), once(1, '2027-01-12'));
            // the books are read again: the renewed one goes to its place by its new day
            await reread([renewable(2, {dueDate: '2027-01-02'}), once(1, '2027-01-12')]);

            expect(strip()).toBe('«Libro 1» renovado hasta el 12 ene 2027. Renovaciones que quedan: 1.');
            expect(page().querySelector('.reader__outcome')!.getAttribute('role')).toBe('status');
            expect(all('.reader__loan .reader__book').map(plain)).toEqual(['Libro 2', 'Libro 1']);
            expect(Array.from(rowOf(1).querySelectorAll('.reader__days > *'), plain))
                .toEqual(['Prestado el 26 dic 2026', 'Vence el 12 ene 2027']);
            expect(notes()[1]).toBe('Renovaciones que quedan: 1. Nuevo plazo: 26 ene 2027');
            expect(renewButton(1)!.disabled).toBe(false);
            expect(renewButton(2)!.disabled).toBe(false);
            expect(document.activeElement).toBe(renewButton(1));
        });

        // QA-038
        it('QA-038 reads the reservations again after a renewal: what stops a reservation now is said', async () => {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await reply(loansAsked(), readerLoans(0, {loans: [renewable(1)]}));
            await reply(reservationsAsked(), heldBy(0));
            expect(page().querySelector('.reader__why')).toBeNull();
            expect(page().querySelector('[data-action="reserve"] button')).not.toBeNull();

            await press(renewButton(1)!);
            await reply(renewAsked(1), once(1, '2027-01-12'));
            await reply(loansAsked(), readerLoans(0, {loans: [once(1, '2027-01-12')]}));
            await reply(reservationsAsked(), heldBy(0, {refusal: 'reservation-limit'}));

            expect(text('.reader__why')).toContain('ya tiene el máximo de reservas permitido');
            expect(page().querySelector('[data-action="reserve"] button')).toBeNull();
        });

        // QA-010
        it('T9 QA-010 explains that an overdue book must be returned and offers no renewal', async () => {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await reply(loansAsked(), readerLoans(0, {
                loans: [refused(1, 'reader-overdue', {overdueDays: 3})], refusal: 'reader-overdue',
            }));
            await reply(reservationsAsked(), heldBy(0, {refusal: 'reader-overdue'}));
            expect(notes()[0]).toContain(sp.PAGES.READER.RENEWAL.WHY.LOAN_OVERDUE);
            expect(renewButton(1)).toBeNull();
            expect(page().querySelector('[data-action="reserve"] button')).toBeNull();
            http.expectNone(request => request.method === 'POST');
        });

        // QA-038
        it('QA-038 takes the focus to the heading of the books when the book cannot be renewed any more', async () => {
            const last = refused(1, 'renewals-exhausted', {dueDate: '2027-01-12'});
            await openBooks([renewable(1)]);
            renewButton(1)!.focus();

            await press(renewButton(1)!);
            await reply(renewAsked(1), {...last, renewal: {used: 2, remaining: 0, refusal: null}});
            await reread([last]);

            expect(renewButton(1)).toBeNull();
            expect(notes()).toEqual(['No se puede renovar: no quedan renovaciones']);
            expect(strip()).toBe('«Libro 1» renovado hasta el 12 ene 2027. Renovaciones que quedan: 0.');
            expect(document.activeElement).toBe(one('#reader-loans'));
        });

        // QA-038
        it('QA-038 forgets how the last renewal ended as soon as the next begins', async () => {
            await openBooks([renewable(1), renewable(2)]);
            await press(renewButton(1)!);
            await reply(renewAsked(1), once(1, '2027-01-12'));
            await reread([renewable(2), once(1, '2027-01-12')]);
            expect(strip()).not.toBe('');

            await press(renewButton(2)!);

            expect(strip()).toBe('');
            renewAsked(2);
        });

        // QA-042
        it('QA-042 says why a book that another reader waits for is not renewed, and reads the books again', async () => {
            await openBooks([renewable(1)]);
            renewButton(1)!.focus();

            await press(renewButton(1)!);
            await refuse(renewAsked(1), 409, problem('book-awaited'));
            await reread([refused(1, 'book-awaited')]);

            expect(refusal()).toBe('No se ha renovado: otro lector espera este libro');
            expect(page().querySelector('.reader__loans .reader__refusal')!.getAttribute('role')).toBe('alert');
            expect(strip()).toBe('');
            expect(notes()).toEqual(['No se puede renovar: otro lector espera este libro']);
            expect(renewButton(1)).toBeNull();
            expect(document.activeElement).toBe(one('#reader-loans'));
            expect(toast).not.toHaveBeenCalled();
        });

        // QA-058
        it.each([
            ['loan-closed', 'el libro ya se ha devuelto'],
            ['loan-changed', 'el préstamo ha cambiado: revísalo e inténtalo de nuevo'],
            ['renewals-off', 'las renovaciones están desactivadas'],
            ['reader-blocked', 'el lector está bloqueado'],
            ['reader-inactive', 'el lector no está activo'],
            ['renewals-exhausted', 'no quedan renovaciones'],
        ])('QA-058 explains the refusal %s in words and reads the books again', async (code, reason) => {
            await openBooks([renewable(1)]);

            await press(renewButton(1)!);
            await refuse(renewAsked(1), 409, problem(code));
            await reread([once(1, '2027-01-12')]);

            expect(refusal()).toBe(`No se ha renovado: ${reason}`);
            expect(page().textContent).not.toContain(code);
            expect(renewButton(1)!.disabled).toBe(false);
            expect(document.activeElement).toBe(renewButton(1));
        });

        // QA-058
        it('QA-058 says to press again when no answer came, does not read the books, and the repeat names the same number',
            async () => {
                await openBooks([once(1, '2027-01-12')]);
                renewButton(1)!.focus();

                await press(renewButton(1)!);
                const first = renewAsked(1);
                expect(first.request.body).toEqual({renewalsUsed: 1});
                await refuse(first, 0);

                expect(refusal()).toBe('No hay respuesta. Pulsa otra vez: no se creará un segundo registro.');
                http.expectNone(`${API}/7/loans`);
                expect(renewButton(1)!.disabled).toBe(false);
                expect(document.activeElement).toBe(renewButton(1));

                await press(renewButton(1)!);

                expect(renewAsked(1).request.body).toEqual({renewalsUsed: 1});
                expect(refusal()).toBe('');
            });

        // QA-058
        it('QA-058 takes the "press again" away once another action reads the books again', async () => {
            await openBooks([once(1, '2027-01-12')]);
            await press(renewButton(1)!);
            await refuse(renewAsked(1), 0);
            expect(refusal()).toBe('No hay respuesta. Pulsa otra vez: no se creará un segundo registro.');

            // the answer was only lost: the renewal was made, and the books that are read now say so
            await press(one<HTMLButtonElement>('[data-action="block"] button'));
            await press(document.querySelector<HTMLButtonElement>('[role="dialog"] [data-action="save"] button')!);
            await reply(http.expectOne(`${API}/7/block`), readerDetails(7, {blocked: true}));
            await reply(http.expectOne(`${API}/7`), readerDetails(7, {blocked: true}));
            await reply(loansAsked(), readerLoans(0, {
                loans: [renewable(1, {dueDate: '2027-01-26', renewal: {used: 2, remaining: 0, refusal: 'reader-blocked'}})],
                refusal: 'reader-blocked',
            }));
            await noReservations();

            expect(refusal()).toBe('');
            expect(renewButton(1)).toBeNull();
        });

        // QA-058
        it('QA-058 makes no promise and reads the books again when they were read while the answer was awaited',
            async () => {
                await openBooks([once(1, '2027-01-12')]);
                await press(renewButton(1)!);
                const waiting = renewAsked(1);

                // another action reads the books again before the renewal answers
                await press(one<HTMLButtonElement>('[data-action="block"] button'));
                await press(document.querySelector<HTMLButtonElement>('[role="dialog"] [data-action="save"] button')!);
                await reply(http.expectOne(`${API}/7/block`), readerDetails(7, {blocked: true}));
                await reply(http.expectOne(`${API}/7`), readerDetails(7, {blocked: true}));
                await reread([once(1, '2027-01-12')]);

                await refuse(waiting, 0);

                expect(refusal()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
                expect(refusal()).not.toContain('Pulsa otra vez');
                // the books that the screen shows are read once more: they carry the renewal that was made
                await reread([renewable(1, {dueDate: '2027-01-26', renewal: {used: 2, remaining: 0, refusal: null}})]);
                expect(refusal()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
                expect(renewButton(1)!.disabled).toBe(false);
            });

        // QA-058
        it.each([[500, sp.ERRORS.SAVE_FAILED], [403, sp.ERRORS.SAVE_FORBIDDEN]])(
            'QA-058 says a failure %i in words and leaves the books as they were', async (status, words) => {
                await openBooks([renewable(1)]);

                await press(renewButton(1)!);
                await refuse(renewAsked(1), status);

                expect(refusal()).toBe(words);
                http.expectNone(`${API}/7/loans`);
                expect(renewButton(1)!.disabled).toBe(false);
            });

        // QA-058
        it('QA-058 says that the loan is gone and reads the books again', async () => {
            await openBooks([renewable(1), renewable(2)]);

            await press(renewButton(1)!);
            await refuse(renewAsked(1), 404);
            await reread([renewable(2)]);

            expect(refusal()).toBe(card.RENEWAL.GONE);
            expect(all('.reader__loan')).toHaveLength(1);
        });

        // QA-038
        it('QA-038 tells a user who has left how the renewal ended, in the message of the app', async () => {
            await openBooks([renewable(1)]);
            await press(renewButton(1)!);
            const request = renewAsked(1);
            await go('/other');

            await reply(request, once(1, '2027-01-12'));

            expect(toast.mock.calls.map(([message]) => words(message)))
                .toEqual(['«Libro 1» renovado hasta el 12 ene 2027. Renovaciones que quedan: 1.']);
            http.expectNone(`${API}/7/loans`);
        });
    });

    describe('the reservations of the card', () => {
        const BOOKS = `${environment.server_url}/books`;
        const RESERVATIONS = `${environment.server_url}/reservations`;
        const problem = (name: string): string => `urn:library:problem:${name}`;
        /** The words as they read: no word joiner, one space for any run of spaces. */
        const words = (value: string): string => value.replace(/⁠/g, '').replace(/\s+/g, ' ').trim();
        const plain = (element: Element | null): string => words(element?.textContent ?? '');
        const ofBook = (id: number, title: string) => ({id, title, author: 'Autora'});
        const READY = reservation(1, {book: ofBook(31, 'El principito'), inventoryNumber: 'INV-2026-0017',
            readyUntil: '2026-12-29'});
        const WAITING = waiting(2, {book: ofBook(32, 'Reglas y consejos'), queuePlace: 2, reservedOn: '2026-12-22'});

        const heading = (): string => text('#reader-reservations');
        const reserveButton = (): HTMLButtonElement | null =>
            page().querySelector<HTMLButtonElement>('[data-action="reserve"] button');
        const cancelButtons = (): HTMLButtonElement[] =>
            all('[data-action="cancel-reservation"]') as HTMLButtonElement[];
        const lines = (): string[][] => all('.reader__reservation').map((row) => [
            plain(row.querySelector('.reader__book')),
            ...Array.from(row.querySelectorAll('.reader__days > *'), plain),
            ...Array.from(row.querySelectorAll('.reader__note'), plain),
            ...Array.from(row.querySelectorAll('.reader__actions-row > *'), plain),
        ]);
        const strip = (): string => plain(page().querySelector('.reader__reservations .reader__outcome'));
        const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
        const action = (name: 'cancel' | 'save' | 'back'): HTMLButtonElement | null =>
            document.querySelector(`[role="dialog"] [data-action="${name}"] button`);
        const field = (): HTMLInputElement => document.querySelector<HTMLInputElement>('[data-field="search"] input')!;
        const message = (): string => plain(document.querySelector('.write-dialog__message'));
        const posts = (): TestRequest[] => http.match((request) => request.method === 'POST');
        const sent = (): TestRequest => {
            const requests = posts();
            expect(requests).toHaveLength(1);

            return requests[0];
        };
        const booksAsked = (): TestRequest => http.expectOne(({url, method}) => url === BOOKS && method === 'GET');

        async function openHeld(
            open = heldBy([READY, WAITING]),
            refusalOfLoans: ReaderRefusal | null = null,
        ): Promise<void> {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await reply(loansAsked(), readerLoans(0, {refusal: refusalOfLoans}));
            await reply(reservationsAsked(), open);
        }

        /** What the window of a write is answered with: it closes after an animation. */
        async function dialogReply(request: TestRequest, body: object, status = 200): Promise<void> {
            request.flush(body, {status, statusText: 'Status'});
            await settle(500);
        }

        async function dialogRefuse(request: TestRequest, status: number, type = 'about:blank'): Promise<void> {
            if (status) {
                request.flush({type, title: 'x', status, detail: 'server text', instance: '/x'},
                    {status, statusText: 'Error'});
            } else {
                request.error(new ProgressEvent('error'));
            }

            await settle(500);
        }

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

        /** The book is searched for, found alone and taken with Enter. */
        async function pickBook(found = book(5, {availableCopies: 0})): Promise<void> {
            await typeIn('libro');
            await enter();
            await reply(booksAsked(), bookPage([found]));
            await enter();
        }

        async function pressInWindow(element: HTMLElement): Promise<void> {
            element.click();
            await settle(500);
        }

        /** What a change of the reservations makes the card read again. */
        async function readAgain(open: ReturnType<typeof heldBy>, refusalOfLoans: ReaderRefusal | null = null): Promise<void> {
            await reply(reservationsAsked(), open);
            await reply(loansAsked(), readerLoans(0, {refusal: refusalOfLoans}));
        }

        // QA-051 / UI-4
        it('QA-051 lists the copy set aside with its number and last day, and the place of one that waits', async () => {
            await openHeld();

            expect(heading()).toBe('Reservas: 2 de 5');
            expect(lines()).toEqual([
                ['El principito', 'Apartado', 'INV-2026-0017', 'Recoger hasta el 29 dic 2026', 'Prestar', 'Anular'],
                ['Reglas y consejos', 'Puesto en la cola: 2', 'Reservado el 22 dic 2026', 'Anular'],
            ]);
            expect(all('.reader__reservation .reader__book').map((link) => link.getAttribute('href')))
                .toEqual(['/catalog/31', '/catalog/32']);
            expect(reserveButton()!.textContent!.trim()).toBe(sp.PAGES.RESERVATIONS.RESERVE.ACTION);
            expect(page().querySelector('.reader__why')).toBeNull();
            expect(page().textContent).not.toMatch(/reader-|reservation-limit|PAGES\./);

            TestBed.inject(TranslateService).use('en');
            await settle();

            expect(heading()).toBe('Reservations: 2 of 5');
            expect(lines()[0]).toEqual(
                ['El principito', 'Set aside', 'INV-2026-0017', 'Pick up by 29 Dec 2026', 'Issue', 'Cancel']);
            expect(lines()[1]).toEqual(['Reglas y consejos', 'Place in the queue: 2', 'Reserved on 22 Dec 2026', 'Cancel']);
        });

        // QA-051 / UI-4
        it('QA-051 offers to issue the copy set aside to this reader, with the number and the reader in the address', async () => {
            await openHeld();

            const link = one<HTMLAnchorElement>('.reader__action[href^="/issue"]');
            expect(link.getAttribute('href')).toBe('/issue?copy=INV-2026-0017&reader=7');
            expect(link.getAttribute('aria-label')).toBe('Prestar el ejemplar INV-2026-0017 a Lector 7');
            expect(all('.reader__action[href^="/issue"]')).toHaveLength(1);
        });

        // QA-051 / UI-4
        it.each([
            ['reader-overdue', 'Ahora no se le puede prestar: tiene un libro fuera de plazo'],
            ['reader-limit', 'Ahora no se le puede prestar: ya tiene el máximo de libros permitido'],
            ['reader-blocked', 'Ahora no se le puede prestar: está bloqueado'],
            ['reader-inactive', 'Ahora no se le puede prestar: no está activo'],
        ] as const)('QA-051 puts the reason in place of the issue when the loans refuse the reader (%s)', async (code, words) => {
            await openHeld(heldBy([READY, WAITING]), code);

            expect(lines()[0]).toEqual(
                ['El principito', 'Apartado', 'INV-2026-0017', 'Recoger hasta el 29 dic 2026', words, 'Anular']);
            expect(page().querySelector('.reader__action[href^="/issue"]')).toBeNull();
            // the one that waits has nothing to issue and says nothing of it
            expect(lines()[1]).toEqual(['Reglas y consejos', 'Puesto en la cola: 2', 'Reservado el 22 dic 2026', 'Anular']);
        });

        // QA-051
        it.each([
            ['reader-overdue', 'tiene un libro fuera de plazo'],
            ['reservation-limit', 'ya tiene el máximo de reservas permitido'],
            ['reader-blocked', 'está bloqueado'],
            ['reader-inactive', 'no está activo'],
        ] as const)('QA-051 says why no reservation can be made (%s) and offers no button', async (code, reason) => {
            await openHeld(heldBy([READY, WAITING], {refusal: code}));

            expect(text('.reader__why')).toBe(`No puede hacer otra reserva: ${reason}`);
            expect(reserveButton()).toBeNull();
            expect(heading()).toBe('Reservas: 2 de 5');
            // the reservations that exist can still be cancelled
            expect(cancelButtons()).toHaveLength(2);
        });

        // QA-052 / UI-5
        it('QA-052 gives the button of a reservation the height of a finger on a phone', async () => {
            await openHeld();

            expect(one('[data-action="reserve"]').classList).toContain('button-touch');
            expect(cancelButtons().every((button) => button.classList.contains('reader__action'))).toBe(true);
        });

        it('says that the reader has no reservations', async () => {
            await openHeld(heldBy(0));

            expect(heading()).toBe('Reservas: 0 de 5');
            expect(text('.reader__reservations .record__message p')).toBe(card.RESERVATIONS.EMPTY);
            expect(reserveButton()).not.toBeNull();
        });

        it('keeps the card when the reservations cannot be read, and reads only them again', async () => {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await reply(loansAsked(), readerLoans(1));
            await refuse(reservationsAsked(), 500);

            expect(text('h1')).toBe('Lector 7');
            expect(heading()).toBe(sp.PAGES.RESERVATIONS.TITLE);
            expect(text('.reader__reservations [role="alert"] p')).toBe(card.RESERVATIONS.ERROR);
            expect(reserveButton()).toBeNull();
            expect(page().querySelectorAll('.reader__loan')).toHaveLength(1);

            await press(one('[data-action="retry-reservations"] button'));
            expect(document.activeElement).toBe(one('#reader-reservations'));
            http.expectNone(`${API}/7/loans`);
            await reply(reservationsAsked(), heldBy([READY]));

            expect(heading()).toBe('Reservas: 1 de 5');
            expect(page().querySelector('.reader__reservations .record__message')).toBeNull();
        });

        // QA-039
        it('QA-039 opens the window of a reservation for this reader, and tells that a line begins', async () => {
            await openHeld();

            await pressInWindow(reserveButton()!);

            expect(text('.p-dialog-title')).toBe(sp.PAGES.RESERVATIONS.RESERVE.TITLE);
            expect(dialog()!.textContent).toContain('Lector 7');
            expect(document.activeElement).toBe(field());
            await pickBook();
            expect(text('.reserve__hint')).toBe(sp.PAGES.RESERVATIONS.RESERVE.HINT_QUEUE);
        });

        // QA-039
        it('QA-039 tells that a copy is set aside when the book has a free one', async () => {
            await openHeld();

            await pressInWindow(reserveButton()!);
            await pickBook(book(5, {availableCopies: 1}));

            expect(text('.reserve__hint')).toBe(sp.PAGES.RESERVATIONS.RESERVE.HINT_SHELF);
        });

        // QA-039
        it('QA-039 reserves, names the book and the place in the line in the block, and keeps the cursor on the button',
            async () => {
                const next = waiting(11, {book: ofBook(5, 'Libro 5'), queuePlace: 3});
                await openHeld();
                await pressInWindow(reserveButton()!);
                await pickBook();

                await pressInWindow(action('save')!);
                const request = sent();
                expect(request.request.url).toBe(RESERVATIONS);
                expect(request.request.body).toEqual({bookId: 5, readerId: 7});
                await dialogReply(request, next, 201);
                await readAgain(heldBy([READY, WAITING, next]));

                expect(dialog()).toBeNull();
                expect(strip()).toBe('«Libro 5» reservado. Puesto en la cola: 3.');
                expect(page().querySelector('.reader__reservations .reader__outcome')!.getAttribute('role')).toBe('status');
                expect(heading()).toBe('Reservas: 3 de 5');
                expect(all('.reader__reservation')).toHaveLength(3);
                expect(document.activeElement).toBe(reserveButton());
            });

        // QA-039
        it('QA-039 says which copy is set aside, and until when, when the book had a free one', async () => {
            await openHeld(heldBy(0));
            await pressInWindow(reserveButton()!);
            await pickBook(book(5, {availableCopies: 1}));
            await pressInWindow(action('save')!);

            await dialogReply(sent(),
                reservation(11, {book: ofBook(5, 'Libro 5'), inventoryNumber: 'INV-2026-0011'}), 201);
            await readAgain(heldBy(1));

            expect(strip()).toBe('«Libro 5» reservado. Aparta el ejemplar INV-2026-0011, hasta el 29 dic 2026.');
        });

        // QA-039
        it('QA-039 moves the focus to the heading when the last reservation allowed takes the button away', async () => {
            await openHeld(heldBy([READY]));
            await pressInWindow(reserveButton()!);
            await pickBook();
            await pressInWindow(action('save')!);

            await dialogReply(sent(), waiting(11, {book: ofBook(5, 'Libro 5')}), 201);
            await readAgain(heldBy([READY, WAITING], {refusal: 'reservation-limit'}));

            expect(reserveButton()).toBeNull();
            expect(strip()).not.toBe('');
            expect(document.activeElement).toBe(one('#reader-reservations'));
        });

        // QA-058
        it('QA-058 says the refusal in the window, reads the reservations and the books, and leaves the strip as it was',
            async () => {
                await openHeld();
                await pressInWindow(reserveButton()!);
                await pickBook();
                await pressInWindow(action('save')!);

                await dialogRefuse(sent(), 409, problem('reader-overdue'));
                await readAgain(heldBy([READY, WAITING], {refusal: 'reader-overdue'}), 'reader-overdue');

                expect(message()).toBe(sp.PAGES.RESERVATIONS.RESERVE.REFUSAL.READER_OVERDUE);
                expect(strip()).toBe('');
                expect(text('.reader__why')).toBe('No puede hacer otra reserva: tiene un libro fuera de plazo');
                expect(lines()[0]).toContain('Ahora no se le puede prestar: tiene un libro fuera de plazo');
                await pressInWindow(action('cancel')!);
                expect(dialog()).toBeNull();
            });

        // QA-058
        it('QA-058 says to check before a repeat when no answer came, and reads the reservations when the window closes',
            async () => {
                await openHeld();
                await pressInWindow(reserveButton()!);
                await pickBook();
                await pressInWindow(action('save')!);

                await dialogRefuse(sent(), 0);

                expect(message()).toBe(sp.ERRORS.SAVE_NO_ANSWER);
                http.expectNone(`${API}/7/reservations`);
                await pressInWindow(action('cancel')!);
                await readAgain(heldBy([READY, WAITING, waiting(11, {queuePlace: 3})]));
                expect(all('.reader__reservation')).toHaveLength(3);
            });

        // QA-046
        it('QA-046 asks before a reservation is cancelled, names the book, and sends nothing when the window is closed',
            async () => {
                await openHeld();
                cancelButtons()[1].focus();

                await pressInWindow(cancelButtons()[1]);

                expect(text('.p-dialog-title')).toBe(sp.PAGES.RESERVATIONS.CANCEL_DIALOG.TITLE);
                expect(dialog()!.textContent).toContain('Reglas y consejos');
                expect(dialog()!.textContent).toContain('El lector pierde su puesto en la cola: 2.');
                await pressInWindow(action('back')!);

                expect(dialog()).toBeNull();
                expect(posts()).toEqual([]);
                expect(document.activeElement).toBe(cancelButtons()[1]);
            });

        // QA-046
        it('QA-046 cancels a copy that is set aside, says in the block where the book goes and takes the focus',
            async () => {
                await openHeld();
                await pressInWindow(cancelButtons()[0]);

                await pressInWindow(action('cancel')!);
                const request = sent();
                expect(request.request.url).toBe(`${RESERVATIONS}/1/cancel`);
                await dialogReply(request, {
                    ...READY, status: 'CANCELLED',
                    freedCopy: {inventoryNumber: 'INV-2026-0017', status: 'RESERVED', setAside: setAside(8)},
                });
                await readAgain(heldBy([WAITING]));

                expect(strip()).toBe('Reserva de «El principito» anulada. Aparta ahora el ejemplar INV-2026-0017 para Lector 8 · RD-00008, hasta el 29 dic 2026.');
                expect(heading()).toBe('Reservas: 1 de 5');
                expect(all('.reader__reservation')).toHaveLength(1);
                expect(document.activeElement).toBe(page().querySelector('.reader__reservations .reader__outcome'));
            });

        // QA-046
        it('QA-046 says that the book goes back to the shelf, and cancels one that waits without a word of a copy',
            async () => {
                await openHeld();
                await pressInWindow(cancelButtons()[0]);
                await pressInWindow(action('cancel')!);
                await dialogReply(sent(), {...READY, status: 'CANCELLED',
                    freedCopy: {inventoryNumber: 'INV-2026-0017', status: 'AVAILABLE'}});
                await readAgain(heldBy([WAITING]));

                expect(strip()).toBe('Reserva de «El principito» anulada. El ejemplar INV-2026-0017 queda disponible: devuélvelo a la estantería.');

                await pressInWindow(cancelButtons()[0]);
                await pressInWindow(action('cancel')!);
                await dialogReply(sent(), {...WAITING, status: 'CANCELLED'});
                await readAgain(heldBy(0));

                expect(strip()).toBe('Reserva de «Reglas y consejos» anulada.');
                expect(heading()).toBe('Reservas: 0 de 5');
            });

        // QA-046
        it('QA-046 forgets the outcome as soon as the next action begins', async () => {
            await openHeld();
            await pressInWindow(cancelButtons()[1]);
            await pressInWindow(action('cancel')!);
            await dialogReply(sent(), {...WAITING, status: 'CANCELLED'});
            await readAgain(heldBy([READY]));
            expect(strip()).not.toBe('');

            await pressInWindow(reserveButton()!);

            expect(strip()).toBe('');
        });

        // QA-058
        it('QA-058 explains a reservation that is closed, reads the reservations, and only closes', async () => {
            await openHeld();
            await pressInWindow(cancelButtons()[1]);
            await pressInWindow(action('cancel')!);

            await dialogRefuse(sent(), 409, problem('reservation-closed'));
            await readAgain(heldBy([READY]));

            expect(message()).toBe(sp.PAGES.RESERVATIONS.CANCEL_DIALOG.CLOSED);
            expect(all('.reader__reservation')).toHaveLength(1);
            expect(strip()).toBe('');
            await pressInWindow(action('back')!);
            // the button that opened the window is gone: the focus goes to the heading
            expect(document.activeElement).toBe(one('#reader-reservations'));
        });
    });

    describe('the form', () => {
        const field = (name: string): HTMLElement => one(`[data-field="${name}"]`);
        const control = (name: string): HTMLInputElement => field(name).querySelector('input')!;
        const errorOf = (name: string): string =>
            field(name).querySelector('.form-field__error')?.textContent!.trim() ?? '';
        const submit = (): HTMLButtonElement => one<HTMLButtonElement>('button[type="submit"]');

        async function type(name: string, value: string): Promise<void> {
            control(name).value = value;
            control(name).dispatchEvent(new Event('input'));
            await settle();
        }

        async function fillNew(): Promise<void> {
            await go('/readers/new');
            await type('name', '  García Ana ');
            await type('phone', ' 600 123 456 ');
            await type('email', ' ana@example.test ');
            await press(control('rules'));
        }

        async function edit(): Promise<void> {
            await go('/readers/7/edit');
            await reply(http.expectOne(`${API}/7`), KEPT);
        }

        const sent = (method: string): TestRequest => http.expectOne((request) => request.method === method);

        it('sends nothing with wrong fields, shows every error and goes to the first', async () => {
            await go('/readers/new');

            await press(submit());

            http.expectNone(() => true);
            for (const name of ['name', 'phone', 'email']) {
                expect(errorOf(name)).toBe(sp.ERRORS.FIELD_REQUIRED);
            }
            expect(errorOf('rules')).toBe(form.ERROR.RULES);
            expect(errorOf('birthDate')).toBe('');
            expect(document.activeElement).toBe(control('name'));
        });

        it.each([
            ['name', 'x'.repeat(201), 'Como máximo 200 caracteres'],
            ['phone', '12345', form.ERROR.PHONE],
            ['phone', '600 123 456 ext', form.ERROR.PHONE],
            ['phone', '1'.repeat(41), form.ERROR.PHONE],
            ['email', 'ana', form.ERROR.EMAIL],
            ['email', 'ana@example', form.ERROR.EMAIL],
            ['email', 'peña@example.test', form.ERROR.EMAIL],
            ['email', `${'a'.repeat(243)}@example.test`, form.ERROR.EMAIL],
            ['birthDate', '1990', form.ERROR.BIRTH_DATE],
            ['birthDate', '31/02/1990', form.ERROR.BIRTH_DATE],
            ['birthDate', '01/01/2999', form.ERROR.BIRTH_DATE],
            ['birthDate', '01/01/1800', form.ERROR.BIRTH_DATE],
            ['address', 'x'.repeat(501), 'Como máximo 500 caracteres'],
        ])('refuses %s "%s" under its field', async (name, value, error) => {
            await fillNew();

            await type(name, value);
            await press(submit());

            http.expectNone(() => true);
            expect(errorOf(name)).toBe(error);
            expect(all('.form-field__error')).toHaveLength(1);
            expect(document.activeElement).toBe(control(name));
        });

        it('registers and opens the card with the ticket in a message', async () => {
            await fillNew();
            await type('birthDate', '6.5.1990');

            await press(submit());

            const request = sent('POST');
            expect(request.request.url).toBe(API);
            expect(request.request.body).toEqual({
                name: 'García Ana', phone: '600 123 456', email: 'ana@example.test', birthDate: '1990-05-06',
                address: null,
            });
            await reply(request, readerDetails(31), 201);
            await reply(http.expectOne(`${API}/31`), readerDetails(31));
            await noBooks(31);
            expect(router.url).toBe('/readers/31');
            expect(toast.mock.calls).toEqual([['Lector registrado. Carné RD-\u206000031']]);
            expect(document.activeElement).toBe(one('.record__back'));
        });

        it('sends a tab pasted into a text as a space', async () => {
            await fillNew();
            await type('name', 'García\tAna\t');
            await type('address', 'Calle Mayor\t\t1');

            await press(submit());

            expect(sent('POST').request.body).toMatchObject({name: 'García Ana', address: 'Calle Mayor 1'});
        });

        it.each([
            ['cancel', () => one('.reader-form__actions button:not([type="submit"])')],
            ['the link above', () => one('.record__back')],
        ])('gives the focus to the card on the way back by %s', async (_, way) => {
            await edit();

            await press(way());
            await reply(http.expectOne(`${API}/7`), KEPT);
            await noBooks();

            expect(router.url).toBe('/readers/7');
            expect(document.activeElement).toBe(one('.record__back'));
        });

        it('says that the email is taken under its field, until the next attempt', async () => {
            await fillNew();
            await press(submit());
            await refuse(sent('POST'), 409, 'urn:library:problem:email-taken');

            expect(errorOf('email')).toBe(form.EMAIL_TAKEN);
            expect(document.activeElement).toBe(control('email'));
            expect(control('name').value).toBe('  García Ana ');

            await press(submit());
            await refuse(sent('POST'), 500);
            expect(errorOf('email')).toBe('');
            expect(text('.reader-form__message')).toBe(sp.ERRORS.SAVE_FAILED);
        });

        it('changes a reader from the version that was read', async () => {
            await edit();
            expect(text('h1')).toBe(form.EDIT_TITLE);
            expect(text('.reader-form__ticket')).toBe('RD-00007');
            expect(page().querySelector('[data-field="rules"]')).toBeNull();
            expect(control('birthDate').value).toBe('06/05/1990');

            await type('address', '');
            await press(submit());

            const request = sent('PUT');
            expect(request.request.url).toBe(`${API}/7`);
            expect(request.request.body).toEqual({...KEPT_BODY, address: null});
            await reply(request, readerDetails(7, {address: null, version: 4}));
            await reply(http.expectOne(`${API}/7`), readerDetails(7, {address: null, version: 4}));
            await noBooks();
            expect(router.url).toBe('/readers/7');
            expect(toast.mock.calls).toEqual([[sp.PAGES.BOOK_FORM.UPDATED]]);
        });

        it('shows what somebody else has saved, keeps the typed text and saves over it next', async () => {
            await edit();
            await type('phone', '611 111 111');
            await press(submit());
            await refuse(sent('PUT'), 409, 'urn:library:problem:reader-changed');
            await reply(http.expectOne(`${API}/7`),
                readerDetails(7, {phone: '622 222 222', birthDate: null, version: 4}));

            expect(text('.reader-form__message p')).toBe(form.CHANGED);
            expect(texts('.reader-form__changes dt')).toEqual([card.PHONE, card.BIRTH_DATE]);
            expect(texts('.reader-form__changes dd')).toEqual(['622 222 222', '(vacío)']);
            expect(control('phone').value).toBe('611 111 111');

            await press(submit());
            const request = sent('PUT');
            expect(request.request.body).toEqual({...KEPT_BODY, phone: '611 111 111', version: 4});
            await refuse(request, 404);
            expect(text('.reader-form__message')).toBe(card.NOT_FOUND);
        });

        it('takes a conflict without differences for its own lost answer', async () => {
            await edit();
            await type('phone', '611 111 111');
            await press(submit());
            await refuse(sent('PUT'), 409, 'urn:library:problem:reader-changed');
            const current = readerDetails(7, {phone: '611 111 111', version: 4});
            await reply(http.expectOne(`${API}/7`), current);
            await reply(http.expectOne(`${API}/7`), current);
            await noBooks();

            expect(router.url).toBe('/readers/7');
            expect(toast.mock.calls).toEqual([[sp.PAGES.BOOK_FORM.UPDATED]]);
        });

        it('waits for an answer no longer than 15 seconds', async () => {
            await fillNew();
            await press(submit());
            const request = sent('POST');

            await settle(15000);

            expect(request.cancelled).toBe(true);
            expect(text('.reader-form__message')).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            expect(submit().disabled).toBe(false);
        });

        it('tells a user who has left what became of the registration', async () => {
            await fillNew();
            await press(submit());
            const request = sent('POST');
            await go('/other');

            await refuse(request, 409, 'urn:library:problem:email-taken');

            expect(router.url).toBe('/other');
            expect(toast.mock.calls).toEqual(
                [['No se ha registrado al lector «García Ana»', form.EMAIL_TAKEN, 'error']]);
        });
    });
});
