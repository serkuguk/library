import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {myFine, myFinePage, myLoan, myLoans, myReady, myReservation, myReservations} from '../../testing/my-library';
import {READER} from '../../testing/users';
import {MyLoans, MyReservations} from './my-library.api';
import {MyLibraryComponent} from './my-library.component';

const ME = `${environment.server_url}/me`;
const FINES = `${ME}/fines?page=1&size=10`;
const PROBLEM = 'urn:library:problem:';
const words = sp.PAGES.MY_LIBRARY;

/** What a page of the cabinet is answered with; `false` is a read that fails, `undefined` one that is not answered. */
interface Reads {
    loans?: MyLoans | false;
    reservations?: MyReservations | false;
    fines?: ReturnType<typeof myFinePage> | false;
}

describe('MyLibraryComponent', () => {
    let fixture: ComponentFixture<MyLibraryComponent>;
    let http: HttpTestingController;

    const page = (): HTMLElement => fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T | null => page().querySelector<T>(selector);
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const text = (selector: string): string => one(selector)?.textContent!.replace(/\s+/g, ' ').trim() ?? '';
    // a day is written with spaces that do not break
    const plain = (value: string): string => value.replace(/[\s⁠]+/g, ' ').trim();
    const said = (template: string, params: Record<string, string | number>): string => plain(Object
        .entries(params).reduce((words, [name, value]) => words.replace(`{{${name}}}`, String(value)), template));
    const strip = (): string => text('.strip p');
    const titles = (): string[] => all('[data-loan-title]').map((title) => title.textContent!.trim());
    // the button of a line that renews, and the button of the library inside it
    const renewal = (id: number): HTMLElement => one(`.loan [data-write="renew-${id}"]`)!;
    const inner = (host: HTMLElement | null): HTMLButtonElement => host!.querySelector('button')!;
    const retry = (name: string): HTMLElement | null => one(`[data-action="${name}"]`);

    // the clock is the test's, so that a wait of 15 seconds is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    function reply(request: TestRequest, body: object | false): void {
        if (body === false) {
            request.flush(null, {status: 500, statusText: 'No'});
        } else {
            request.flush(body);
        }
    }

    function refuse(request: TestRequest, status: number, code?: string): void {
        request.flush(code ? {type: `${PROBLEM}${code}`, title: 'No', status} : null, {status, statusText: 'No'});
    }

    /** The page, with the three reads it makes answered as `reads` says. */
    async function open(reads: Reads = {}): Promise<void> {
        fixture = TestBed.createComponent(MyLibraryComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        await settle();

        const {loans = myLoans(2), reservations = myReservations([myReservation(5)]), fines = myFinePage([])} = reads;

        reply(http.expectOne(`${ME}/loans`), loans);
        reply(http.expectOne(`${ME}/reservations`), reservations);
        reply(http.expectOne(FINES), fines);
        await settle();
    }

    async function press(element: HTMLElement | null): Promise<void> {
        element!.click();
        await settle();
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        // jsdom has no media queries; the pager and the window of springest ask for them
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
                provideRouter([]),
                provideHttpClient(),
                provideHttpClientTesting(),
                provideMockStore({initialState: {[USERS_FEATURE_KEY]: {...initialState, user: READER}}}),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');
        TestBed.inject(MockStore);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        http.verify();
        fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    describe('a renewal', () => {
        const renewed = myLoan(1, {
            dueDate: '2027-01-24',
            daysLeft: 26,
            renewal: {used: 1, remaining: 0, newDueDate: null, refusal: 'renewals-exhausted'},
        });

        // QA-052 / UI-2
        it('QA-052 says it in the strip, keeps the line where it was and puts the focus on its title', async () => {
            await open();
            expect(titles()).toEqual(['Libro 1', 'Libro 2']);

            await press(inner(renewal(1)));
            const request = http.expectOne(`${ME}/loans/1/renew`);

            expect(request.request.body).toEqual({renewalsUsed: 0});
            request.flush(renewed);
            await settle();
            // the books are read again, and the one that was renewed now comes last in the server's order
            reply(http.expectOne(`${ME}/loans`), myLoans(0, {loans: [myLoan(2), renewed]}));
            await settle();

            expect(strip()).toBe(said(words.RESULT.RENEWED, {title: 'Libro 1', date: '24 ene 2027'}));
            expect(titles()).toEqual(['Libro 1', 'Libro 2']);
            expect(text('.loan:first-child .loan__date')).toBe(said(words.LOANS.DUE, {date: '24 ene 2027'}));
            expect(text('.loan:first-child .loan__why')).toContain(words.WHY.RENEWALS_EXHAUSTED);
            expect(document.activeElement).toBe(one('[data-loan-title="1"]'));
            // the strip is a calm report, and it can be closed
            expect(one('[role="status"] .strip')).not.toBeNull();
            expect(one('[role="alert"] .strip')).toBeNull();

            await press(one('.strip__close'));

            expect(one('.strip')).toBeNull();
        });

        // QA-052 / UI-2
        it('QA-052 leaves the focus where the reader has gone on to while the renewal was answered', async () => {
            await open();

            await press(inner(renewal(1)));
            one('[data-loan-title="2"]')!.focus();
            http.expectOne(`${ME}/loans/1/renew`).flush(renewed);
            await settle();
            reply(http.expectOne(`${ME}/loans`), myLoans(0, {loans: [myLoan(2), renewed]}));
            await settle();

            expect(strip()).toBe(said(words.RESULT.RENEWED, {title: 'Libro 1', date: '24 ene 2027'}));
            expect(document.activeElement).toBe(one('[data-loan-title="2"]'));
        });

        // QA-052 / UI-2
        it('QA-052 turns the other buttons of writing off while it waits, and the pressed one only says it is busy',
            async () => {
                await open(
                    {reservations: myReservations([myReservation(5), myReady(6)])});

                await press(inner(renewal(1)));
                const request = http.expectOne(`${ME}/loans/1/renew`);

                expect(inner(renewal(1)).getAttribute('aria-busy')).toBe('true');
                expect(inner(renewal(1)).disabled).toBe(false);
                expect(inner(renewal(2)).disabled).toBe(true);
                expect(inner(renewal(2)).getAttribute('aria-busy')).toBeNull();
                expect(all('.wait__cancel').map((button) => (button as HTMLButtonElement).disabled))
                    .toEqual([true, true]);

                // a second press of the same button sends nothing
                await press(inner(renewal(1)));
                http.expectNone(`${ME}/loans/1/renew`);

                request.flush(renewed);
                await settle();
                reply(http.expectOne(`${ME}/loans`), myLoans(2));
                await settle();

                expect(inner(renewal(1))?.getAttribute('aria-busy') ?? null).toBeNull();
                expect(inner(renewal(2)).disabled).toBe(false);
                expect(all('.wait__cancel').map((button) => (button as HTMLButtonElement).disabled))
                    .toEqual([false, false]);
            });

        // QA-052 / UI-2
        it('QA-052 marks the button of the banner as busy as well, and gives the focus back to the title of the banner',
            async () => {
                await open();
                const banner = one('.banner [data-write="renew-1"]');

                await press(inner(banner));
                const request = http.expectOne(`${ME}/loans/1/renew`);

                expect(inner(banner).getAttribute('aria-busy')).toBe('true');
                expect(inner(renewal(1)).getAttribute('aria-busy')).toBe('true');

                request.flush(renewed);
                await settle();
                reply(http.expectOne(`${ME}/loans`), myLoans(2));
                await settle();

                expect(document.activeElement).toBe(one('.banner__title'));
            });

        // QA-052 / UI-2
        it('QA-052 says the reason of a refusal in words, at once, and reads the books again', async () => {
            await open();

            await press(inner(renewal(1)));
            refuse(http.expectOne(`${ME}/loans/1/renew`), 409, 'book-awaited');
            await settle();
            reply(http.expectOne(`${ME}/loans`), myLoans(2));
            await settle();

            expect(text('[role="alert"] .strip p')).toBe(
                said(words.RESULT.NOT_RENEWED, {title: 'Libro 1', reason: words.WHY.BOOK_AWAITED}));
            expect(one('[role="status"] .strip')).toBeNull();
            expect(titles()).toEqual(['Libro 1', 'Libro 2']);
            expect(inner(renewal(1)).getAttribute('aria-busy')).toBeNull();
            expect(inner(renewal(2)).disabled).toBe(false);
        });

        // QA-052 / UI-2
        it('QA-052 says that a book that is gone is gone, reads the books again and puts the focus on the strip',
            async () => {
                await open();

                await press(inner(renewal(1)));
                refuse(http.expectOne(`${ME}/loans/1/renew`), 404);
                await settle();
                reply(http.expectOne(`${ME}/loans`), myLoans(0, {loans: [myLoan(2)]}));
                await settle();

                expect(strip()).toBe(said(words.RESULT.RENEW_GONE, {title: 'Libro 1'}));
                expect(titles()).toEqual(['Libro 2']);
                expect(document.activeElement).toBe(one('.strip'));
            });

        // QA-052 / UI-2
        it('QA-052 does not read the books again when no answer comes, and keeps the button for the repeat',
            async () => {
                await open();

                await press(inner(renewal(1)));
                http.expectOne(`${ME}/loans/1/renew`);
                await settle(15000);

                expect(strip()).toBe(said(words.RESULT.RENEW_NO_ANSWER, {title: 'Libro 1'}));
                expect(one('[role="alert"] .strip')).not.toBeNull();
                http.expectNone(`${ME}/loans`);
                expect(titles()).toEqual(['Libro 1', 'Libro 2']);
                expect(inner(renewal(1)).getAttribute('aria-busy')).toBeNull();
                expect(inner(renewal(1)).disabled).toBe(false);
                expect(inner(renewal(2)).disabled).toBe(false);

                // the repeat carries the same number
                await press(inner(renewal(1)));

                expect(http.expectOne(`${ME}/loans/1/renew`).request.body).toEqual({renewalsUsed: 0});
                expect(one('.strip')).toBeNull();
            });

        // QA-052 / UI-2
        it('QA-052 says the strip in English when the language is English', async () => {
            TestBed.inject(TranslateService).use('en');
            await open();

            await press(inner(renewal(1)));
            http.expectOne(`${ME}/loans/1/renew`).flush(renewed);
            await settle();
            reply(http.expectOne(`${ME}/loans`), myLoans(2));
            await settle();

            expect(strip()).toBe(said(en.PAGES.MY_LIBRARY.RESULT.RENEWED, {title: 'Libro 1', date: '24 Jan 2027'}));
            expect(page().textContent).not.toContain('PAGES.');
        });
    });

    describe('a cancel', () => {
        const cancelButton = (id: number): HTMLElement => one(`[data-write="cancel-${id}"]`)!;
        const action = (name: 'back' | 'cancel'): HTMLButtonElement | null =>
            document.querySelector(`[role="dialog"] [data-action="${name}"] button`);

        // QA-055 / UI-2
        it.each([
            ['a copy set aside', myReady(6), words.CANCEL.WARNING_READY],
            ['a place in the line', myReservation(5), said(words.CANCEL.WARNING_WAITING, {place: 2})],
        ])('QA-055 asks first for %s, and after the cancel says it in the strip, where the focus goes', async (_, held, warning) => {
            await open({reservations: myReservations([myReservation(8, {queuePlace: 4}), held])});

            await press(cancelButton(held.id));
            await settle(500);

            expect(text('[role="dialog"] .write-dialog')).toContain(warning);
            expect(document.activeElement).toBe(action('back'));

            await press(action('cancel'));
            const request = http.expectOne({method: 'POST', url: `${ME}/reservations/${held.id}/cancel`});
            expect(request.request.body).toBeNull();
            request.flush({...held, status: 'CANCELLED'});
            await settle();
            reply(http.expectOne(`${ME}/reservations`), myReservations([myReservation(8, {queuePlace: 4})]));
            // the window goes after its animation, and the library of the window gives the focus back after it
            await settle(1000);

            expect(document.querySelector('[role="dialog"]')).toBeNull();
            expect(all('.wait')).toHaveLength(1);
            expect(strip()).toBe(said(words.RESULT.CANCELLED, {title: held.book.title}));
            expect(document.activeElement).toBe(one('.strip'));
        });
    });

    describe('the sections', () => {
        const debtLoans = (): MyLoans => myLoans(1, {
            standing: {
                outstandingAmount: '16.00',
                timezone: 'Europe/Madrid',
                restrictions: [{code: 'reader-temporarily-blocked', until: '2027-02-01T00:00:00Z'}],
            },
            refusal: 'reader-debt',
        });

        // QA-054
        it('QA-054 lets the books fail alone, with its own retry and without a banner', async () => {
            await open({loans: false});

            expect(text('#loans-title')).toBe(words.LOANS.TITLE);
            expect(text('.record__message[role="alert"] p')).toBe(words.LOANS.ERROR);
            expect(retry('retry-loans')!.textContent!.trim()).toBe(sp.BUTTON.RETRY);
            expect(one('.banner')).toBeNull();
            expect(retry('retry-reservations')).toBeNull();
            expect(retry('retry-fines')).toBeNull();
            expect(all('.wait')).toHaveLength(1);

            await press(inner(retry('retry-loans')));
            reply(http.expectOne(`${ME}/loans`), myLoans(2));
            await settle();

            expect(retry('retry-loans')).toBeNull();
            expect(titles()).toEqual(['Libro 1', 'Libro 2']);
            expect(one('.banner')).not.toBeNull();
        });

        // QA-054
        it('QA-054 lets the reservations fail alone, with its own retry, while the books are shown', async () => {
            await open({reservations: false});

            expect(text('[aria-labelledby="reservations-title"] .record__message p')).toBe(words.RESERVATIONS.ERROR);
            expect(retry('retry-reservations')).not.toBeNull();
            expect(retry('retry-loans')).toBeNull();
            expect(titles()).toEqual(['Libro 1', 'Libro 2']);
            expect(one('.banner')).not.toBeNull();

            await press(inner(retry('retry-reservations')));
            reply(http.expectOne(`${ME}/reservations`), myReservations([myReservation(5)]));
            await settle();

            expect(retry('retry-reservations')).toBeNull();
            expect(all('.wait')).toHaveLength(1);
        });

        // QA-054
        it('QA-054 keeps the debt and the restrictions of the books when the fines fail, and retries the fines only',
            async () => {
                await open({loans: debtLoans(), fines: false});

                expect(one('.owed')).not.toBeNull();
                expect(text('.owed__head')).toContain('16,00');
                expect(all('.owed__stop')).toHaveLength(1);
                expect(text('.owed__stop')).toContain('1 feb 2027');
                expect(text('.owed__error p')).toBe(words.FINES.ERROR);
                expect(all('.owed__fine')).toHaveLength(0);
                expect(titles()).toEqual(['Libro 1']);

                await press(inner(retry('retry-fines')));
                reply(http.expectOne(FINES), myFinePage([myFine(3)]));
                await settle();

                expect(retry('retry-fines')).toBeNull();
                expect(all('.owed__fine')).toHaveLength(1);
                expect(text('.owed__fine')).toContain('Libro 3');
            });

        // QA-054
        it('QA-054 keeps the fines that were read and marks them as maybe out of date when the next page fails',
            async () => {
                await open({loans: debtLoans(), fines: myFinePage([myFine(3)], 25)});
                const next = all('.p-paginator-page').find((button) => button.textContent!.trim() === '2')!;

                await press(next);
                refuse(http.expectOne(`${ME}/fines?page=2&size=10`), 500);
                await settle();

                expect(all('.owed__fine')).toHaveLength(1);
                expect(text('.owed__stale p')).toBe(words.STALE);
                expect(one('.owed__error')).toBeNull();
                expect(retry('retry-fines')).not.toBeNull();
            });

        // QA-054
        it('QA-054 says nothing of the fines of a reader who has none, no debt and no restriction', async () => {
            await open();

            expect(one('.owed')).toBeNull();
        });

        // QA-054
        it('QA-054 leads a reader who has nothing to the catalogue', async () => {
            await open({loans: myLoans(0), reservations: myReservations()});

            expect(text('.banner__title')).toBe(words.BANNER.INVITE);
            expect(one('.banner__catalog')!.getAttribute('href')).toBe('/catalog');
            expect(text('.banner__catalog')).toBe(words.CATALOG);
            expect(text('[aria-labelledby="loans-title"] .record__message p')).toBe(words.LOANS.EMPTY);
            expect(text('[aria-labelledby="reservations-title"] .record__message p')).toBe(words.RESERVATIONS.EMPTY);
            expect(one('.banner [data-write]')).toBeNull();
        });

        // QA-054
        it('QA-054 leads a reader who has nothing and may not reserve to the catalogue, with the reason', async () => {
            await open({
                loans: myLoans(0, {
                    standing: {outstandingAmount: '16.00', timezone: 'Europe/Madrid', restrictions: []},
                    refusal: 'reader-debt',
                }),
                reservations: myReservations([], {refusal: 'reader-debt'}),
                fines: myFinePage([myFine(3)]),
            });

            expect(text('.banner__title')).toBe(words.BANNER.RESTRICTED);
            expect(text('.banner__text')).toBe(said(words.BANNER.RESTRICTED_TEXT.READER_DEBT, {amount: '16,00 €'}));
            expect(one('.banner__catalog')!.getAttribute('href')).toBe('/catalog');
            expect(text('[aria-labelledby="reservations-title"] .record__message p')).toBe(words.RESERVATIONS.EMPTY_SHORT);
            expect(all('.owed__fine')).toHaveLength(1);
        });

        // QA-054
        it('QA-054 gives the focus to the heading of the books when their retry is pressed', async () => {
            await open({loans: false});

            expect(document.activeElement).not.toBe(one('#loans-title'));

            await press(inner(retry('retry-loans')));

            expect(document.activeElement).toBe(one('#loans-title'));
            reply(http.expectOne(`${ME}/loans`), myLoans(2));
            await settle();

            expect(document.activeElement).toBe(one('#loans-title'));
        });

        // QA-054
        it('QA-054 gives the focus to the heading of the reservations when their retry is pressed', async () => {
            await open({reservations: false});

            await press(inner(retry('retry-reservations')));

            expect(document.activeElement).toBe(one('#reservations-title'));
            reply(http.expectOne(`${ME}/reservations`), myReservations([myReservation(5)]));
            await settle();
        });

        // QA-054
        it('QA-054 keeps the section of the fines, and gives the focus to its heading, while their retry is read',
            async () => {
                await open({loans: debtLoans(), fines: false});

                await press(inner(retry('retry-fines')));

                expect(one('.owed')).not.toBeNull();
                expect(document.activeElement).toBe(one('#owed-title'));

                reply(http.expectOne(FINES), myFinePage([myFine(3)]));
                await settle();

                expect(document.activeElement).toBe(one('#owed-title'));
                expect(all('.owed__fine')).toHaveLength(1);
            });

        // QA-054
        it('QA-054 keeps the section of the fines while the books, which failed, are read again', async () => {
            await open({loans: false, fines: false});

            expect(one('.owed')).not.toBeNull();

            await press(inner(retry('retry-loans')));

            expect(one('.owed')).not.toBeNull();
            reply(http.expectOne(`${ME}/loans`), debtLoans());
            await settle();

            expect(one('.owed')).not.toBeNull();
            expect(text('.owed__head')).toContain('16,00');
        });

        // QA-054
        it('QA-054 gives the focus to the heading of the books when the section of the fines goes with its heading',
            async () => {
                await open({loans: false, fines: false});

                await press(inner(retry('retry-fines')));

                expect(document.activeElement).toBe(one('#owed-title'));

                reply(http.expectOne(FINES), myFinePage([]));
                await settle();

                expect(one('.owed')).toBeNull();
                expect(document.activeElement).toBe(one('#loans-title'));
            });

        // QA-054
        it('QA-054 marks the page of the fines that the server gave, when it is not the one that was pressed', async () => {
            await open({loans: debtLoans(), fines: myFinePage([myFine(3)], 25)});
            const pageButton = (number: string): HTMLElement =>
                all('.p-paginator-page').find((button) => button.textContent!.trim() === number)!;

            await press(pageButton('3'));
            reply(http.expectOne(`${ME}/fines?page=3&size=10`), myFinePage([myFine(4)], 25, 2));
            await settle();

            expect(text('.p-paginator-page-selected')).toBe('2');
        });

        // QA-054
        it('QA-054 says that a copy set aside is not handed out when the books cannot be read and the reservations name a restriction',
            async () => {
                await open({
                    loans: false,
                    reservations: myReservations([myReady(6)], {refusal: 'reader-debt'}),
                });

                expect(text('.wait__line .record__mark')).toBe(words.RESERVATIONS.SET_ASIDE);
                expect(text('.wait__author + .wait__line + .wait__author'))
                    .toBe(said(words.NOT_HANDED, {reason: words.WHY.READER_DEBT}));
            });

        // QA-054
        it('QA-054 does not hold a copy set aside back for the limit of reservations', async () => {
            await open({
                loans: myLoans(0),
                reservations: myReservations([myReady(6)], {refusal: 'reservation-limit'}),
            });

            expect(text('.wait__line .record__mark')).toBe(words.RESERVATIONS.READY);
            expect(text('.banner__title')).toBe(said(words.BANNER.READY, {title: 'Libro 6', date: 'domingo 3 de enero'}));
            expect(page().textContent).not.toContain(words.NOT_HANDED.split('{{')[0]);
        });

        // QA-054
        it('QA-054 does not call a copy set aside ready in the banner when the reservations name a restriction', async () => {
            await open({
                loans: myLoans(0),
                reservations: myReservations([myReady(6)], {refusal: 'reader-debt'}),
            });

            expect(text('.banner__title')).toBe(words.BANNER.RESTRICTED);
            expect(text('.wait__line .record__mark')).toBe(words.RESERVATIONS.SET_ASIDE);
        });

        // QA-054
        it('QA-054 keeps the books and marks them as maybe out of date when a new read of them fails', async () => {
            await open();

            await press(inner(renewal(1)));
            refuse(http.expectOne(`${ME}/loans/1/renew`), 409, 'book-awaited');
            await settle();
            refuse(http.expectOne(`${ME}/loans`), 500);
            await settle();

            expect(titles()).toEqual(['Libro 1', 'Libro 2']);
            expect(text('.cabinet__stale p')).toBe(words.STALE);
            expect(one('.record__message[role="alert"]')).toBeNull();

            await press(inner(retry('retry-loans')));
            reply(http.expectOne(`${ME}/loans`), myLoans(2));
            await settle();

            expect(one('.cabinet__stale')).toBeNull();
        });
    });
});
