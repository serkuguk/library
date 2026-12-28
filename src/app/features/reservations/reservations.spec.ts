import {BreakpointObserver} from '@angular/cdk/layout';
import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {BehaviorSubject} from 'rxjs';
import {ToastService} from 'springest/toast';

import {loginSuccess} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {book, bookPage} from '../../testing/books';
import {reader, readerPage} from '../../testing/readers';
import {reservation, reservationPage, setAside, waiting} from '../../testing/reservations';
import {LIBRARIAN} from '../../testing/users';
import {CancelReservationDialogComponent} from './cancel-dialog/cancel-reservation-dialog.component';
import {ReserveDialogComponent} from './reserve-dialog/reserve-dialog.component';
import {CancelledReservation, RESERVE_REFUSALS, Reservation} from './reservations.api';
import {ReservationsComponent} from './reservations.component';

const SERVER = environment.server_url;
const API = `${SERVER}/reservations`;
const words = sp.PAGES.RESERVATIONS;

@Component({template: ''})
class OtherPageComponent {}

/** The two windows, opened from buttons, as the card of a reader and the page of a book open them. */
@Component({
    imports: [ReserveDialogComponent, CancelReservationDialogComponent],
    template: `
        <button type="button" id="for-book" (click)="reserve.forBook(book)">book</button>
        <button type="button" id="for-reader" (click)="reserve.forReader(who)">reader</button>
        <button type="button" id="cancel" (click)="cancel.open(held)">cancel</button>
        <app-reserve-dialog #reserve (changed)="changed.push('reserve')" (done)="made.push($event)">
        </app-reserve-dialog>
        <app-cancel-reservation-dialog #cancel (changed)="changed.push('cancel')" (done)="cancelled.push($event)">
        </app-cancel-reservation-dialog>`,
})
class WindowsHostComponent {
    book = {id: 3, title: 'Cien años de soledad', availableCopies: 0};
    who = {id: 7, ticket: 'RD-00007', name: 'Lector 7'};
    held: Reservation = reservation(1);
    changed: string[] = [];
    made: Reservation[] = [];
    cancelled: CancelledReservation[] = [];
}

describe('Reservations', () => {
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
    const params = (request: TestRequest): Record<string, string | null> => Object.fromEntries(
        request.request.params.keys().map((key) => [key, request.request.params.get(key)]));

    // the clock is the test's, so that a wait is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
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
        // a window and its focus come after an animation
        await settle(500);
    }

    async function reply(request: TestRequest, body: object, status = 200): Promise<void> {
        request.flush(body, {status, statusText: 'Status'});
        await settle();
    }

    async function refuse(request: TestRequest, status: number, problem?: string): Promise<void> {
        if (status) {
            const type = problem ? `urn:library:problem:${problem}` : 'about:blank';

            await reply(request, {type, title: 'x', status, detail: 'server text', instance: '/x'}, status);
        } else {
            request.error(new ProgressEvent('error'));
            await settle();
        }
    }

    const listed = (): TestRequest => http.expectOne(({url, method}) => url === API && method === 'GET');
    const cancelSent = (id = 1): TestRequest => http.expectOne({url: `${API}/${id}/cancel`, method: 'POST'});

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
                    {path: 'reservations', component: ReservationsComponent},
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
        document.body.appendChild(harness.fixture.nativeElement);
    });

    afterEach(() => {
        http.verify({ignoreCancelled: true});
        harness.fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    describe('the page of the reservations', () => {
        const lists = (): HTMLElement[] => all('[data-field="lists"] [role="button"]');
        const marked = (): string[] => lists().filter((item) => item.getAttribute('aria-pressed') === 'true')
            .map((item) => item.textContent!.trim());
        const headings = (): string[] => all('thead th').filter((cell) => !cell.hidden)
            .map((cell) => cell.textContent!.trim());
        const cells = (row = 0): string[] => Array.from(all('tbody tr')[row].querySelectorAll('td'))
            .filter((cell) => !cell.hidden).map((cell) => cell.textContent!.trim().replace(/[ \t\r\n]+/g, ' '));
        const outcome = (): string => text('.reservations__done');

        const READY = [
            reservation(1, {book: {id: 3, title: 'Don Quijote de la Mancha', author: 'Miguel de Cervantes'}}),
            reservation(2, {reader: {id: 8, ticket: 'RD-00008', name: 'Lector 8'}, readyUntil: '2026-12-30'}),
        ];

        async function open(url = '/reservations', data = reservationPage(READY)): Promise<void> {
            await go(url);
            await reply(listed(), data);
        }

        async function choose(label: string): Promise<void> {
            await press(lists().find((item) => item.textContent!.trim() === label)!);
        }

        // QA-048 / UI-1
        it('QA-048 shows the books set aside first: book, number, reader, last day and the actions', async () => {
            await go('/reservations');
            const request = listed();
            expect(params(request)).toEqual({status: 'READY', page: '1', size: '10'});
            expect(page().querySelector('.reservations__count')!.textContent!.trim()).toBe('');
            expect(all('.record__bar')).toHaveLength(5);
            await reply(request, reservationPage(READY));

            expect(text('.reservations__title')).toBe(words.TITLE);
            expect(text('.reservations__count')).toBe('Para recoger: 2');
            expect(texts('[data-field="lists"] [role="button"]')).toEqual(Object.values(words.LISTS));
            expect(marked()).toEqual([words.LISTS.READY]);
            expect(headings()).toEqual([
                words.COL.BOOK, words.COL.COPY, words.COL.READER, words.COL.UNTIL, words.COL.ACTIONS]);
            expect(cells(0)).toEqual([
                'Don Quijote de la Mancha', 'INV-2026-0001', 'Lector 7 RD-00007', '29 dic 2026', 'Prestar Anular']);
            expect(one('tbody tr a.reservations__book').getAttribute('href')).toBe('/catalog/3');
            expect(one('tbody tr a.reservations__reader').getAttribute('href')).toBe('/readers/7');
            expect(cells(1)[3]).toBe('30 dic 2026');
            expect(page().querySelector('app-pagination')).toBeNull();
        });

        // QA-051 / UI-4
        it('QA-051 offers the loan of a copy that is set aside to the one it waits for, with both in the address',
            async () => {
                await open();

                const issue = all('tbody tr')[0].querySelector('a.reservations__action')!;

                expect(issue.textContent!.trim()).toBe(words.ISSUE);
                expect(issue.getAttribute('href')).toBe('/issue?copy=INV-2026-0001&reader=7');
                expect(issue.getAttribute('aria-label')).toBe('Prestar el ejemplar INV-2026-0001 a Lector 7');
            });

        // QA-048 / UI-1
        it('QA-048 turns to the waiting with one press: the place in the line, the day of the reservation, no loan',
            async () => {
                await open();

                await choose(words.LISTS.WAITING);

                expect(router.url).toBe('/reservations?status=waiting');
                const request = listed();
                expect(params(request)).toEqual({status: 'WAITING', page: '1', size: '10'});
                await reply(request, reservationPage([waiting(5, {queuePlace: 2}), waiting(6)]));

                expect(marked()).toEqual([words.LISTS.WAITING]);
                expect(text('.reservations__count')).toBe('En cola: 2');
                expect(headings()).toEqual([words.COL.BOOK, words.COL.READER, words.COL.PLACE,
                    words.COL.RESERVED_ON, words.COL.ACTIONS]);
                expect(cells(0)).toEqual(['Libro 5', 'Lector 7 RD-00007', '2', '24 dic 2026', 'Anular']);
                expect(page().querySelector('a.reservations__action')).toBeNull();
            });

        // QA-048
        it('QA-048 shows the expired of the week with what the copy is now, and no actions', async () => {
            await open('/reservations?status=expired', reservationPage([
                reservation(5, {status: 'EXPIRED', copyStatus: 'AVAILABLE'}),
                reservation(6, {status: 'EXPIRED', copyStatus: 'RESERVED'}),
                reservation(7, {status: 'EXPIRED', copyStatus: 'BORROWED'}),
            ]));

            expect(text('.reservations__muted')).toBe(words.EXPIRED_HINT);
            expect(headings()).toEqual([words.COL.BOOK, words.COL.COPY, words.COL.COPY_NOW, words.COL.READER,
                words.COL.DEADLINE]);
            expect(texts('tbody .record__mark')).toEqual(
                [sp.PAGES.BOOK.STATUS.AVAILABLE, sp.PAGES.BOOK.STATUS.RESERVED, sp.PAGES.BOOK.STATUS.BORROWED]);
            expect(one('tbody .record__mark--held')).not.toBeNull();
            expect(page().querySelector('.reservations__action')).toBeNull();
        });

        // QA-031
        it.each([
            ['/reservations', 'READY', '1'],
            ['/reservations?status=waiting&page=3', 'WAITING', '3'],
            ['/reservations?status=EXPIRED', 'EXPIRED', '1'],
            ['/reservations?status=nonsense&page=abc', 'READY', '1'],
        ])('QA-031 reads the list and the page from the address %s', async (url, status, number) => {
            await go(url);

            const request = listed();
            expect(params(request)).toMatchObject({status, page: number});
            await reply(request, reservationPage([]));
        });

        // QA-057
        it.each([
            ['READY', words.EMPTY.READY],
            ['WAITING', words.EMPTY.WAITING],
            ['EXPIRED', words.EMPTY.EXPIRED],
        ])('QA-057 explains an empty list of %s', async (status, explanation) => {
            await open(`/reservations?status=${status}`, reservationPage([]));

            expect(texts('.record__message p')).toEqual([explanation, words.EMPTY_HINT]);
            expect(page().querySelector('table')).toBeNull();
            expect(page().querySelector('app-pagination')).toBeNull();
        });

        // QA-057
        it('QA-057 turns no pages for ten rows', async () => {
            await open('/reservations', reservationPage(READY, 10));

            expect(page().querySelector('app-pagination')).toBeNull();
        });

        // QA-057
        it('QA-057 turns the pages from the eleventh row, and keeps the rows faded while the next page loads',
            async () => {
                await open('/reservations', reservationPage(READY, 11));
                expect(all('.p-paginator-page')).toHaveLength(2);

                await press(all('.p-paginator-page')[1]);
                expect(router.url).toBe('/reservations?page=2');
                expect(one('table').classList).toContain('record__table--stale');
                expect(all('tbody tr')).toHaveLength(2);
                const request = listed();
                expect(params(request)).toMatchObject({status: 'READY', page: '2'});
                await reply(request, reservationPage([READY[0]], 11, 2));

                expect(one('table').classList).not.toContain('record__table--stale');
                expect(all('tbody tr')).toHaveLength(1);
            });

        // QA-058
        it('QA-058 says that the list could not be read, retries it in its own block and keeps the focus', async () => {
            await go('/reservations');
            await refuse(listed(), 500);

            expect(text('[role="alert"] p')).toBe(words.ERROR);
            expect(marked()).toEqual([words.LISTS.READY]);

            await press(one('[data-action="retry"] button'));
            await reply(listed(), reservationPage(READY));

            expect(page().querySelector('[role="alert"]')).toBeNull();
            expect(all('tbody tr')).toHaveLength(2);
            expect(lists()).toContain(focused());
        });

        // QA-052
        it('QA-052 puts what does not fit on a phone under the title, and keeps both actions', async () => {
            phone.next({matches: true});
            await open();

            expect(headings()).toEqual([words.COL.BOOK, words.COL.ACTIONS]);
            expect(texts('tbody tr:first-child .reservations__sub').map((line) => line.replace(/[ \t\r\n]+/g, ' '))).toEqual([
                'INV-2026-0001', 'Lector 7 RD-00007', 'Recoger hasta el 29 dic 2026']);
            expect(cells(0)[1]).toBe('Prestar Anular');
        });

        // QA-052
        it('QA-052 writes the page in English, with English days', async () => {
            TestBed.inject(TranslateService).use('en');
            await open();

            expect(text('.reservations__title')).toBe(en.PAGES.RESERVATIONS.TITLE);
            expect(cells(0)[3]).toBe('29 Dec 2026');
            expect(texts('[data-field="lists"] [role="button"]')).toEqual(Object.values(en.PAGES.RESERVATIONS.LISTS));
            expect(page().textContent).not.toContain('PAGES.');
        });

        describe('cancelling', () => {
            const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
            const inside = (selector: string): string => dialog()?.querySelector(selector)?.textContent!.trim() ?? '';
            const action = (name: 'back' | 'cancel'): HTMLButtonElement | null =>
                document.querySelector(`[role="dialog"] [data-action="${name}"] button`);
            const opener = (row = 0): HTMLElement => all('tbody tr')[row].querySelector('[data-action="cancel"]')!;

            // QA-046
            it('QA-046 asks first, says what the reader loses and puts the cursor on the safe button', async () => {
                await open();

                await press(opener());

                expect(inside('.p-dialog-title')).toBe(words.CANCEL_DIALOG.TITLE);
                expect(inside('.write-dialog__book')).toBe('Don Quijote de la Mancha');
                expect(inside('.write-dialog p:nth-child(2)')).toContain('Lector 7');
                expect(dialog()!.textContent).toContain(words.CANCEL_DIALOG.WARNING_READY);
                expect(focused()).toBe(action('back'));
                http.expectNone(() => true);
            });

            // QA-046
            it('QA-046 names the place in the line that a waiting reader loses', async () => {
                await open('/reservations?status=waiting', reservationPage([waiting(5, {queuePlace: 3})]));

                await press(opener());

                expect(dialog()!.textContent).toContain('El lector pierde su puesto en la cola: 3.');
            });

            // QA-046
            it('QA-046 sends nothing when the window is closed, and the cursor returns to the button that opened it',
                async () => {
                    await open();
                    opener().focus();
                    await press(opener());

                    await press(action('back')!);

                    expect(dialog()).toBeNull();
                    http.expectNone(() => true);
                    expect(focused()).toBe(opener());
                });

            // QA-046
            it('QA-046 cancels a ready one, reads the list again and says in its block where the book goes',
                async () => {
                    await open();
                    await press(opener());

                    await press(action('cancel')!);
                    const request = cancelSent();
                    expect(request.request.body).toBeNull();
                    // one press sends one request
                    action('cancel')?.click();
                    await settle();
                    http.expectNone(() => true);
                    await reply(request, {
                        ...READY[0], status: 'CANCELLED',
                        freedCopy: {inventoryNumber: 'INV-2026-0001', status: 'AVAILABLE'},
                    });
                    await settle(500);
                    await reply(listed(), reservationPage([READY[1]]));

                    expect(dialog()).toBeNull();
                    expect(outcome()).toBe(
                        'Reserva de Lector 7 anulada. El ejemplar INV-⁠2026-⁠0001 queda disponible: ' +
                        'devuélvelo a la estantería.');
                    expect(all('tbody tr')).toHaveLength(1);
                    expect(focused()).toBe(one('.reservations__done'));
                });

            // QA-046
            it('QA-046 says to whom the copy goes now when somebody is next in the line', async () => {
                await open();
                await press(opener());
                await press(action('cancel')!);

                await reply(cancelSent(), {
                    ...READY[0], status: 'CANCELLED',
                    freedCopy: {inventoryNumber: 'INV-2026-0001', status: 'RESERVED', setAside: setAside(9)},
                });
                await settle(500);
                await reply(listed(), reservationPage([READY[1]]));

                expect(outcome()).toBe('Reserva de Lector 7 anulada. Aparta ahora el ejemplar INV-⁠2026-⁠0001 ' +
                    'para Lector 9 · RD-00009, hasta el 29 dic 2026.');
            });

            // QA-046
            it.each(['BORROWED', 'WRITTEN_OFF'] as const)(
                'QA-046 says nothing of the shelf when the copy of a repeated cancel is %s', async (status) => {
                    await open();
                    await press(opener());
                    await press(action('cancel')!);

                    await reply(cancelSent(), {
                        ...READY[0], status: 'CANCELLED', freedCopy: {inventoryNumber: 'INV-2026-0001', status},
                    });
                    await settle(500);
                    await reply(listed(), reservationPage([READY[1]]));

                    expect(outcome()).toBe('Reserva de Lector 7 anulada.');
                });

            // QA-046
            it('QA-046 cancels a waiting one without a word about a copy', async () => {
                await open('/reservations?status=waiting', reservationPage([waiting(5)]));
                await press(opener());
                await press(action('cancel')!);

                await reply(cancelSent(5), {...waiting(5), status: 'CANCELLED'});
                await settle(500);
                await reply(listed(), reservationPage([]));

                expect(outcome()).toBe('Reserva de Lector 7 anulada.');
                expect(focused()).toBe(one('.reservations__done'));
            });

            // QA-046
            it('QA-046 forgets the outcome as soon as the next action begins', async () => {
                await open('/reservations?status=waiting', reservationPage([waiting(5)]));
                await press(opener());
                await press(action('cancel')!);
                await reply(cancelSent(5), {...waiting(5), status: 'CANCELLED'});
                await settle(500);
                await reply(listed(), reservationPage([waiting(6)]));
                expect(outcome()).not.toBe('');

                await choose(words.LISTS.READY);

                expect(outcome()).toBe('');
                await reply(listed(), reservationPage([]));
            });

            // QA-058
            it.each([
                ['reservation-closed', 409, words.CANCEL_DIALOG.CLOSED],
                [undefined, 404, words.CANCEL_DIALOG.GONE],
            ])('QA-058 explains a refusal (%s, %i) under the title and reads the list again', async (code, status, said) => {
                await open();
                await press(opener());
                await press(action('cancel')!);

                await refuse(cancelSent(), status, code);
                await reply(listed(), reservationPage([READY[1]]));

                expect(inside('.write-dialog__message')).toBe(said);
                expect(page().textContent).not.toContain('server text');
                expect(all('tbody tr')).toHaveLength(1);
                expect(outcome()).toBe('');
                expect(focused()).toBe(action('back'));
                expect(action('cancel')!.disabled).toBe(false);
            });

            // QA-058
            it('QA-058 takes the focus to the lists when "Volver" closes the window and the row is gone', async () => {
                await open();
                await press(opener());
                await press(action('cancel')!);
                await refuse(cancelSent(), 409, 'reservation-closed');
                await reply(listed(), reservationPage([READY[1]]));

                await press(action('back')!);

                expect(dialog()).toBeNull();
                expect(lists()).toContain(focused());
            });

            // QA-058
            it('QA-058 gives the focus back to the button of the row when the row is still there', async () => {
                await open();
                await press(opener());
                await press(action('cancel')!);
                await refuse(cancelSent(), 0);

                await press(action('back')!);
                await reply(listed(), reservationPage(READY));

                expect(dialog()).toBeNull();
                expect(focused()).toBe(opener());
            });

            // QA-058
            it('QA-058 says to check before a repeat when no answer came, and reads the list when the window closes',
                async () => {
                    await open();
                    await press(opener());
                    await press(action('cancel')!);

                    await refuse(cancelSent(), 0);

                    expect(inside('.write-dialog__message')).toBe(sp.ERRORS.SAVE_NO_ANSWER);
                    http.expectNone(() => true);

                    await press(action('back')!);
                    await reply(listed(), reservationPage(READY));

                    expect(dialog()).toBeNull();
                });

            // QA-058
            it('QA-058 keeps the window and the list after another failure', async () => {
                await open();
                await press(opener());
                await press(action('cancel')!);

                await refuse(cancelSent(), 500);

                expect(inside('.write-dialog__message')).toBe(sp.ERRORS.SAVE_FAILED);
                expect(dialog()).not.toBeNull();
                expect(all('tbody tr')).toHaveLength(2);
                http.expectNone(() => true);
            });
        });
    });

    describe('the windows of a reservation', () => {
        let host: ComponentFixture<WindowsHostComponent>;

        const component = (): WindowsHostComponent => host.componentInstance;
        const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
        const inside = (selector: string): string => dialog()?.querySelector(selector)?.textContent!.trim() ?? '';
        const field = (): HTMLInputElement => document.querySelector<HTMLInputElement>('[data-field="search"] input')!;
        const action = (name: string): HTMLButtonElement | null =>
            document.querySelector(`[role="dialog"] [data-action="${name}"] button`);
        const plain = (name: string): HTMLButtonElement | null =>
            document.querySelector(`[role="dialog"] [data-action="${name}"]`);
        const found = (): HTMLButtonElement[] =>
            Array.from(document.querySelectorAll<HTMLButtonElement>('.reserve__match'));
        const readersAsked = (): TestRequest =>
            http.expectOne(({url, method}) => url === `${SERVER}/readers` && method === 'GET');
        const booksAsked = (): TestRequest =>
            http.expectOne(({url, method}) => url === `${SERVER}/books` && method === 'GET');
        const made = (): TestRequest => http.expectOne({url: API, method: 'POST'});
        const idle = (): void => http.expectNone(() => true);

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

        async function openFor(button: 'for-book' | 'for-reader', available = 0): Promise<void> {
            component().book = {...component().book, availableCopies: available};
            await press(document.getElementById(button)!);
        }

        /** The reader is searched for, found alone and taken with Enter. */
        async function pickReader(data = reader(7)): Promise<void> {
            await typeIn('lector');
            await enter();
            await reply(readersAsked(), readerPage([data]));
            await enter();
        }

        beforeEach(async () => {
            harness.fixture.nativeElement.remove();
            host = TestBed.createComponent(WindowsHostComponent);
            document.body.appendChild(host.nativeElement);
            await settle();
        });

        afterEach(() => {
            host.nativeElement.remove();
        });

        // QA-039
        it('QA-039 puts the cursor in the search of readers when it opens for a book, and asks for nothing yet',
            async () => {
                await openFor('for-book');

                expect(inside('.p-dialog-title')).toBe(words.RESERVE.TITLE);
                expect(inside('.write-dialog__book')).toBe('Cien años de soledad');
                expect(focused()).toBe(field());
                expect(field().placeholder).toBe(sp.PAGES.READERS.SEARCH);
                expect(action('save')).toBeNull();
                idle();
            });

        // QA-059
        it('QA-059 searches for a reader once the typing rests, and writes nothing of it into the address', async () => {
            const before = router.url;
            await openFor('for-book');

            await typeIn('ana');
            await settle(200);
            idle();
            await typeIn('ana garcia');
            await settle(300);

            const request = readersAsked();
            expect(params(request)).toEqual({q: 'ana garcia', page: '1', size: '10'});
            await reply(request, readerPage([]));
            expect(inside('.reserve__muted')).toBe(words.RESERVE.NO_MATCH);
            expect(router.url).toBe(before);
            expect(window.location.href).not.toContain('ana');
            expect(page().textContent).not.toContain('ana garcia');
            expect(toast).not.toHaveBeenCalled();
        });

        // QA-039
        it('QA-039 takes the only reader found on Enter, tells beforehand that a line begins, and reserves on Enter',
            async () => {
                await openFor('for-book');
                await pickReader();

                expect(inside('.reserve__picked').replace(/[ \t\r\n]+/g, ' ')).toContain('Lector 7 · RD-00007');
                expect(inside('.reserve__hint')).toBe(words.RESERVE.HINT_QUEUE);
                expect(focused()).toBe(action('save'));
                expect(inside('.write-dialog__message')).toBe('');
                idle();

                await press(action('save')!);
                const request = made();
                expect(request.request.body).toEqual({bookId: 3, readerId: 7});
                // one press sends one request
                action('save')?.click();
                await settle();
                idle();
                const answer = waiting(11, {queuePlace: 2});
                await reply(request, answer, 201);

                expect(component().made).toEqual([answer]);
                expect(component().changed).toEqual(['reserve']);
                expect(dialog()).toBeNull();
            });

        // QA-039
        it('QA-039 tells beforehand that a copy is set aside when the book has a free one', async () => {
            await openFor('for-book', 1);
            await pickReader();

            expect(inside('.reserve__hint')).toBe(words.RESERVE.HINT_SHELF);
        });

        // QA-039
        it('QA-039 takes nobody on Enter while several are found, and takes the one that is pressed', async () => {
            await openFor('for-book');
            await typeIn('lec');
            await enter();
            await reply(readersAsked(), readerPage([reader(1), reader(2)], 14));

            expect(found().map((match) => match.textContent!.replace(/[ \t\r\n]+/g, ' ').trim()))
                .toEqual(['Lector 1 · RD-00001', 'Lector 2 · RD-00002']);
            expect(inside('.reserve__muted')).toBe('Se muestran 2 de 14. Precisa la búsqueda.');
            await enter();
            expect(action('save')).toBeNull();

            await press(found()[1]);

            expect(inside('.reserve__picked')).toContain('Lector 2');
            expect(focused()).toBe(action('save'));
        });

        // QA-039
        it('QA-039 lets another reader be chosen, with the cursor back in the search', async () => {
            await openFor('for-book');
            await pickReader();

            await press(plain('change')!);

            // what was typed stays, selected, to be refined
            expect(field().value).toBe('lector');
            expect(field().selectionStart).toBe(0);
            expect(field().selectionEnd).toBe(6);
            expect(focused()).toBe(field());
            expect(action('save')).toBeNull();
        });

        // QA-039
        it('QA-039 searches for a book when it opens for a reader, and says how many copies are free', async () => {
            await openFor('for-reader');

            expect(inside('.write-dialog')).toContain('Lector 7');
            expect(field().placeholder).toBe(sp.PAGES.CATALOG.SEARCH);
            await typeIn('cien');
            await enter();
            const request = booksAsked();
            expect(params(request)).toEqual({q: 'cien', page: '1', size: '10'});
            await reply(request, bookPage([book(3, {title: 'Cien años', availableCopies: 0, totalCopies: 2})]));

            expect(found()[0].textContent!.replace(/[ \t\r\n]+/g, ' ')).toContain('Cien años');
            expect(found()[0].textContent).toContain('0 de 2 disponibles');
            await enter();
            expect(inside('.reserve__hint')).toBe(words.RESERVE.HINT_QUEUE);
            expect(focused()).toBe(action('save'));

            await press(action('save')!);
            expect(made().request.body).toEqual({bookId: 3, readerId: 7});
        });

        // QA-058
        it.each(RESERVE_REFUSALS)('QA-058 says the refusal %s in words, reads the page again and offers only another choice or the end',
            async (code) => {
                await openFor('for-book');
                await pickReader();
                await press(action('save')!);

                await refuse(made(), 409, code);

                const key = code.replace(/-/g, '_').toUpperCase() as keyof typeof words.RESERVE.REFUSAL;
                expect(inside('.write-dialog__message')).toBe(words.RESERVE.REFUSAL[key]);
                expect(page().textContent).not.toContain('server text');
                expect(action('save')).toBeNull();
                expect(action('cancel')!.textContent!.trim()).toBe(sp.BUTTON.CLOSE);
                expect(component().changed).toEqual(['reserve']);
                expect(focused()).toBe(plain('change'));
                expect(component().made).toEqual([]);
            });

        // QA-058
        it('QA-058 takes the refusal away with "Change", and reserves for the other reader that is picked', async () => {
            await openFor('for-book');
            await pickReader();
            await press(action('save')!);
            await refuse(made(), 409, 'reader-overdue');
            expect(action('save')).toBeNull();

            await press(plain('change')!);

            // the refusal was about the first reader: it does not stand under the next one
            expect(inside('.write-dialog__message')).toBe('');
            expect(action('cancel')!.textContent!.trim()).toBe(sp.BUTTON.CANCEL);
            await typeIn('otra');
            await enter();
            await reply(readersAsked(), readerPage([reader(8)]));
            await enter();

            expect(inside('.write-dialog__message')).toBe('');
            expect(action('save')).not.toBeNull();
            expect(focused()).toBe(action('save'));

            await press(action('save')!);
            expect(made().request.body).toEqual({bookId: 3, readerId: 8});
        });

        // QA-039
        it('QA-039 tells a user who has left how the reservation ended, in the message of the app', async () => {
            await openFor('for-book');
            await pickReader();
            await press(action('save')!);
            const request = made();

            host.destroy();
            request.flush(waiting(4, {queuePlace: 2}), {status: 201, statusText: 'Created'});
            await settle();

            expect(toast.mock.calls).toEqual([[
                words.OUTCOME.RESERVED_QUEUE.replace('{{name}}', 'Lector 7').replace('{{ticket}}', 'RD-00007')
                    .replace('{{place}}', '2'),
                'Libro 4',
            ]]);
        });

        // QA-058
        it('QA-058 says that the book or the reader is gone after 404', async () => {
            await openFor('for-book');
            await pickReader();
            await press(action('save')!);

            await refuse(made(), 404);

            expect(inside('.write-dialog__message')).toBe(words.RESERVE.GONE);
            expect(component().changed).toEqual(['reserve']);
        });

        // QA-058
        it('QA-058 says to check before a repeat when no answer came, and tells the page when the window closes',
            async () => {
                await openFor('for-book');
                await pickReader();
                await press(action('save')!);

                await refuse(made(), 0);

                expect(inside('.write-dialog__message')).toBe(sp.ERRORS.SAVE_NO_ANSWER);
                expect(action('save')!.disabled).toBe(false);
                expect(focused()).toBe(action('save'));
                expect(component().changed).toEqual([]);

                await press(action('cancel')!);

                expect(dialog()).toBeNull();
                expect(component().changed).toEqual(['reserve']);
            });

        // QA-058
        it('QA-058 keeps the window after another failure and lets the same reservation be sent again', async () => {
            await openFor('for-book');
            await pickReader();
            await press(action('save')!);

            await refuse(made(), 500);

            expect(inside('.write-dialog__message')).toBe(sp.ERRORS.SAVE_FAILED);
            expect(component().changed).toEqual([]);

            await press(action('save')!);
            expect(made().request.body).toEqual({bookId: 3, readerId: 7});
        });

        // QA-058
        it('QA-058 offers to search again when the search failed, and keeps the cursor in the search', async () => {
            await openFor('for-book');
            await typeIn('lector');
            await enter();

            await refuse(readersAsked(), 500);

            expect(inside('.reserve__failure p')).toBe(words.RESERVE.SEARCH_ERROR);
            await press(plain('retry')!.querySelector('button')!);
            await reply(readersAsked(), readerPage([reader(7)]));

            expect(found()).toHaveLength(1);
            expect(focused()).toBe(field());
        });

        // QA-059
        it('QA-059 forgets what was typed when the window is opened again', async () => {
            await openFor('for-book');
            await typeIn('lector');
            await enter();
            await reply(readersAsked(), readerPage([reader(7), reader(8)]));
            await press(action('cancel')!);
            expect(dialog()).toBeNull();

            await openFor('for-book');

            expect(field().value).toBe('');
            expect(found()).toEqual([]);
            idle();
        });

        // QA-046
        it('QA-046 tells the page how a cancel ended and that it must read its list again', async () => {
            component().held = waiting(4, {queuePlace: 2});
            await press(document.getElementById('cancel')!);

            await press(action('cancel')!);
            const request = http.expectOne({url: `${API}/4/cancel`, method: 'POST'});
            const answer: CancelledReservation = {...waiting(4), status: 'CANCELLED'};
            await reply(request, answer);

            expect(component().cancelled).toEqual([answer]);
            expect(component().changed).toEqual(['cancel']);
            expect(dialog()).toBeNull();
        });

        // QA-046
        it('QA-046 tells a user who has left how the cancel ended, in the message of the app', async () => {
            component().held = waiting(4, {queuePlace: 2});
            await press(document.getElementById('cancel')!);
            await press(action('cancel')!);
            const request = http.expectOne({url: `${API}/4/cancel`, method: 'POST'});

            host.destroy();
            request.flush({...waiting(4), status: 'CANCELLED'}, {status: 200, statusText: 'OK'});
            await settle();

            expect(toast.mock.calls).toEqual([[words.OUTCOME.CANCELLED.replace('{{name}}', 'Lector 7'), 'Libro 4']]);
        });

        // QA-058
        it('QA-058 writes the windows in English', async () => {
            TestBed.inject(TranslateService).use('en');
            await openFor('for-book', 1);
            await pickReader();

            expect(inside('.p-dialog-title')).toBe(en.PAGES.RESERVATIONS.RESERVE.TITLE);
            expect(inside('.reserve__hint')).toBe(en.PAGES.RESERVATIONS.RESERVE.HINT_SHELF);
            expect(document.body.textContent).not.toContain('PAGES.');
        });
    });
});
