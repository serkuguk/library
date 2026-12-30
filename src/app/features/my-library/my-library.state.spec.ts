import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {MockStore, provideMockStore} from '@ngrx/store/testing';

import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import {User} from '@core/models/backend/user';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import {myLoan, myLoans, myReady, myReservation, myReservations} from '../../testing/my-library';
import {LIBRARIAN, READER} from '../../testing/users';
import {MyLibraryState, WriteResult} from './my-library.state';

const ME = `${environment.server_url}/me`;
const PROBLEM = 'urn:library:problem:';

describe('MyLibraryState', () => {
    let state: MyLibraryState;
    let http: HttpTestingController;
    let finished: WriteResult[];

    const loansRead = (): TestRequest[] => http.match(`${ME}/loans`);
    const reservationsRead = (): TestRequest[] => http.match(`${ME}/reservations`).filter(({request}) => request.method === 'GET');

    // the clock is the test's, so that a wait of 15 seconds is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    /** The state of a page that has read its two lists. */
    async function open(user: User | null = READER): Promise<void> {
        TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, user}});
        state = TestBed.inject(MyLibraryState);
        state.finished$.subscribe((result) => finished.push(result));
        await settle();

        if (user !== LIBRARIAN) {
            loansRead().forEach((request) => request.flush(myLoans(2)));
            reservationsRead().forEach((request) => request.flush(myReservations([myReservation(5)])));
            await settle();
        }
    }

    function refuse(request: TestRequest, status: number, code?: string): void {
        request.flush(code ? {type: `${PROBLEM}${code}`, title: 'No', status} : null, {status, statusText: 'No'});
    }

    beforeEach(() => {
        jest.useFakeTimers();
        finished = [];
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                provideMockStore({initialState: {[USERS_FEATURE_KEY]: initialState}}),
                {provide: ENV, useValue: environment},
                MyLibraryState,
            ],
        });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        http.verify();
        jest.useRealTimers();
    });

    describe('the reads', () => {
        it('reads the books and the reservations of a reader once, each on its own', async () => {
            await open();

            expect(state.loans.data()).toEqual(myLoans(2));
            expect(state.reservations.data()).toEqual(myReservations([myReservation(5)]));
            expect(state.loans.failed()).toBe(false);
            expect(state.loans.stale()).toBe(false);
        });

        it('reads nothing for the staff, which has no books of its own', async () => {
            await open(LIBRARIAN);

            http.expectNone(`${ME}/loans`);
            http.expectNone(`${ME}/reservations`);
            expect(state.loans.data()).toBeNull();
            expect(state.loans.loading()).toBe(false);
            expect(state.loans.failed()).toBe(false);
        });

        it('lets one section fail while the other is shown, and says it has nothing to show', async () => {
            TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, user: READER}});
            state = TestBed.inject(MyLibraryState);
            await settle();

            expect(state.loans.loading()).toBe(true);

            refuse(loansRead()[0], 500);
            reservationsRead()[0].flush(myReservations());
            await settle();

            expect(state.loans.failed()).toBe(true);
            expect(state.loans.loading()).toBe(false);
            expect(state.reservations.failed()).toBe(false);
            expect(state.reservations.data()).toEqual(myReservations());
        });

        it('keeps what was read when a new read fails, and marks it as maybe out of date', async () => {
            await open();
            // the page shows it, and so keeps it
            expect(state.loans.data()).toEqual(myLoans(2));

            state.reloadLoans();
            await settle();
            refuse(loansRead()[0], 500);
            await settle();

            expect(state.loans.data()).toEqual(myLoans(2));
            expect(state.loans.stale()).toBe(true);
            expect(state.loans.failed()).toBe(false);

            state.reloadLoans();
            await settle();
            loansRead()[0].flush(myLoans(1));
            await settle();

            expect(state.loans.data()).toEqual(myLoans(1));
            expect(state.loans.stale()).toBe(false);
        });
    });

    describe('a renewal', () => {
        it('sends the number of renewals on the screen, and reads the books again', async () => {
            await open();
            const loan = myLoan(1, {renewal: {used: 1, remaining: 1, newDueDate: '2027-01-24', refusal: null}});

            const done = state.renew(loan);
            const request = http.expectOne(`${ME}/loans/1/renew`);

            expect(request.request.method).toBe('POST');
            expect(request.request.body).toEqual({renewalsUsed: 1});
            expect(state.busy()).toEqual({action: 'renew', id: 1});

            request.flush(myLoan(1, {dueDate: '2027-01-24'}));
            await settle();
            const result = await done;

            expect(result).toEqual({
                action: 'renew',
                book: loan.book,
                outcome: {kind: 'done', value: myLoan(1, {dueDate: '2027-01-24'})},
            });
            expect(state.busy()).toBeNull();
            expect(state.result()).toBe(result);
            expect(finished).toEqual([result]);
            expect(loansRead()).toHaveLength(1);
        });

        it('sends no second write while one is on its way', async () => {
            await open();

            const first = state.renew(myLoan(1));
            const second = await state.renew(myLoan(2));
            const third = await state.reserve({id: 9, title: 'Ficciones'});
            const fourth = await state.cancel(myReservation(5));

            expect(second).toBeNull();
            expect(third).toBeNull();
            expect(fourth).toBeNull();
            http.expectNone(`${ME}/loans/2/renew`);
            http.expectNone({method: 'POST', url: `${ME}/reservations`});

            http.expectOne(`${ME}/loans/1/renew`).flush(myLoan(1));
            await first;
            await settle();
            loansRead().forEach((request) => request.flush(myLoans(2)));

            expect(state.busy()).toBeNull();
        });

        it.each([
            [409, 'renewals-exhausted', {kind: 'refused', code: 'renewals-exhausted'}],
            [409, 'reader-overdue', {kind: 'refused', code: 'reader-overdue'}],
            [404, undefined, {kind: 'gone'}],
        ])('reads the books again after the answer %i %s', async (status, code, outcome) => {
            await open();

            const done = state.renew(myLoan(1));
            refuse(http.expectOne(`${ME}/loans/1/renew`), status, code);
            await settle();

            expect((await done)!.outcome).toEqual(outcome);
            expect(loansRead()).toHaveLength(1);
            expect(finished).toHaveLength(1);
        });

        it('gives no words of its own to a failure it does not know, and reads again', async () => {
            await open();

            const done = state.renew(myLoan(1));
            refuse(http.expectOne(`${ME}/loans/1/renew`), 500);
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'failed', key: 'ERRORS.SAVE_FAILED'});
            expect(loansRead()).toHaveLength(1);
        });

        it('waits 15 seconds for the answer, and then asks nothing again, so that a repeat names the same number', async () => {
            await open();

            const done = state.renew(myLoan(1));
            http.expectOne(`${ME}/loans/1/renew`);
            await jest.advanceTimersByTimeAsync(14999);

            expect(state.busy()).not.toBeNull();

            await jest.advanceTimersByTimeAsync(1);

            expect((await done)!.outcome).toEqual({kind: 'no-answer'});
            expect(state.busy()).toBeNull();
            expect(loansRead()).toEqual([]);
            expect(finished).toHaveLength(1);
        });

        it('makes no promise when the books were read again while the answer was awaited', async () => {
            await open();

            const done = state.renew(myLoan(1));
            http.expectOne(`${ME}/loans/1/renew`);
            state.reloadLoans();
            await settle();
            loansRead()[0].flush(myLoans(1));
            await settle(15000);

            expect((await done)!.outcome).toEqual({kind: 'failed', key: 'ERRORS.SAVE_NO_ANSWER'});
            expect(loansRead()).toHaveLength(1);
        });

        it('closes the strip by `dismiss`, and clears it when the next write starts', async () => {
            await open();
            const first = state.renew(myLoan(1));
            http.expectOne(`${ME}/loans/1/renew`).flush(myLoan(1));
            await first;
            await settle();
            loansRead().forEach((request) => request.flush(myLoans(2)));

            expect(state.result()).not.toBeNull();

            state.dismiss();
            expect(state.result()).toBeNull();

            const again = state.renew(myLoan(1));
            http.expectOne(`${ME}/loans/1/renew`).flush(myLoan(1));
            await again;
            await settle();
            loansRead().forEach((request) => request.flush(myLoans(2)));
            const next = state.renew(myLoan(2));

            expect(state.result()).toBeNull();

            http.expectOne(`${ME}/loans/2/renew`).flush(myLoan(2));
            await next;
            await settle();
            loansRead().forEach((request) => request.flush(myLoans(2)));
        });
    });

    describe('a reservation', () => {
        const book = {id: 9, title: 'Ficciones'};

        it('sends only the number of the book, and reads the reservations again', async () => {
            await open();

            const done = state.reserve(book);
            const request = http.expectOne({method: 'POST', url: `${ME}/reservations`});

            expect(request.request.body).toEqual({bookId: 9});

            request.flush(myReady(7, {book: {...book, author: 'Borges'}}), {status: 201, statusText: 'Created'});
            await settle();
            const result = await done;

            expect(result!.outcome).toMatchObject({kind: 'done', value: {id: 7, status: 'READY'}});
            expect(reservationsRead()).toHaveLength(1);
            expect(loansRead()).toEqual([]);
        });

        it('takes a repeat that is refused as `reservation-exists` for the reservation that is there', async () => {
            await open();

            const done = state.reserve(book);
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations`}), 409, 'reservation-exists');
            await settle();
            const held = myReservation(7, {book: {...book, author: 'Borges'}});
            reservationsRead()[0].flush(myReservations([held]));
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'done', value: held, again: true});
            expect(state.reservations.data()).toEqual(myReservations([held]));
            expect(loansRead()).toHaveLength(1);
        });

        it('keeps the refusal `reservation-exists` when the reservation cannot be found', async () => {
            await open();

            const done = state.reserve(book);
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations`}), 409, 'reservation-exists');
            await settle();
            reservationsRead()[0].flush(myReservations());
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'refused', code: 'reservation-exists'});
            loansRead().forEach((request) => request.flush(myLoans(2)));
        });

        it('reads the reservations after a lost answer, and says it is made when it is there', async () => {
            await open();

            const done = state.reserve(book);
            http.expectOne({method: 'POST', url: `${ME}/reservations`});
            await settle(15000);
            const held = myReady(7, {book: {...book, author: 'Borges'}});
            reservationsRead()[0].flush(myReservations([held]));
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'done', value: held, again: true});
            loansRead().forEach((request) => request.flush(myLoans(2)));
        });

        it('says no answer when it is not there, so that the reader may press again', async () => {
            await open();

            const done = state.reserve(book);
            http.expectOne({method: 'POST', url: `${ME}/reservations`});
            await settle(15000);
            reservationsRead()[0].flush(myReservations([myReservation(5)]));
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'no-answer'});
            loansRead().forEach((request) => request.flush(myLoans(2)));
        });

        it('keeps the page busy no longer than 15 seconds for the write and 5 more for the read that settles it', async () => {
            await open();

            const done = state.reserve(book);
            http.expectOne({method: 'POST', url: `${ME}/reservations`});
            await settle(15000);
            expect(reservationsRead()).toHaveLength(1);

            await jest.advanceTimersByTimeAsync(4900);
            expect(state.busy()).not.toBeNull();

            await jest.advanceTimersByTimeAsync(100);
            await settle();

            expect(state.busy()).toBeNull();
            expect((await done)!.outcome).toEqual({kind: 'no-answer'});
            await settle();
            loansRead().forEach((request) => request.flush(myLoans(2)));
            reservationsRead().forEach((request) => request.flush(myReservations()));
        });

        it('says no answer when the reservations cannot be read either', async () => {
            await open();

            const done = state.reserve(book);
            http.expectOne({method: 'POST', url: `${ME}/reservations`});
            await settle(15000);
            refuse(reservationsRead()[0], 500);
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'no-answer'});
            expect(state.busy()).toBeNull();
            loansRead().forEach((request) => request.flush(myLoans(2)));
            reservationsRead().forEach((request) => request.flush(myReservations()));
        });

        it.each([
            ['book-on-hand', {kind: 'refused', code: 'book-on-hand'}],
            ['reservation-limit', {kind: 'refused', code: 'reservation-limit'}],
        ])('reads the books and the reservations again after the refusal %s', async (code, outcome) => {
            await open();

            const done = state.reserve(book);
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations`}), 409, code);
            await settle();

            expect((await done)!.outcome).toEqual(outcome);
            expect(loansRead()).toHaveLength(1);
            expect(reservationsRead()).toHaveLength(1);
        });

        it('says the book is gone when the server does not know it', async () => {
            await open();

            const done = state.reserve(book);
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations`}), 404);
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'gone'});
            loansRead().forEach((request) => request.flush(myLoans(2)));
            reservationsRead().forEach((request) => request.flush(myReservations()));
        });
    });

    describe('a read that is on its way when a write ends', () => {
        const held = myReady(5);

        it('reads the books again once the first read of them has ended, and does not drop the request', async () => {
            TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, user: READER}});
            state = TestBed.inject(MyLibraryState);
            await settle();
            const slow = loansRead()[0];
            reservationsRead()[0].flush(myReservations([held]));
            await settle();

            // the reservation is gone as a loan: the books must be read again, but the first read is not over
            const done = state.cancel(held);
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations/5/cancel`}), 409, 'reservation-closed');
            await settle();
            reservationsRead().forEach((request) => request.flush(myReservations()));
            await settle();

            expect(loansRead()).toEqual([]);

            // the answer of the first read may be from before the cancel
            slow.flush(myLoans(0));
            await settle();
            const again = loansRead();

            expect(again).toHaveLength(1);
            again[0].flush(myLoans(1));
            await settle();

            expect((await done)!.outcome).toEqual({kind: 'refused', code: 'reservation-closed'});
            expect(state.loans.data()).toEqual(myLoans(1));
        });

        it('asks once for the books after two writes that end while the first read is on its way', async () => {
            TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, user: READER}});
            state = TestBed.inject(MyLibraryState);
            await settle();
            const slow = loansRead()[0];
            reservationsRead()[0].flush(myReservations([held, myReady(6)]));
            await settle();

            const first = state.cancel(held);
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations/5/cancel`}), 409, 'reservation-closed');
            await settle();
            await first;
            reservationsRead().forEach((request) => request.flush(myReservations([myReady(6)])));
            await settle();
            const second = state.cancel(myReady(6));
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations/6/cancel`}), 409, 'reservation-closed');
            await settle();
            await second;
            reservationsRead().forEach((request) => request.flush(myReservations()));
            slow.flush(myLoans(0));
            await settle();

            expect(loansRead()).toHaveLength(1);
        });
    });

    describe('a cancel', () => {
        const held = myReady(5);

        it('reads the reservations again and names the book of the reservation', async () => {
            await open();

            const done = state.cancel(held);
            const request = http.expectOne(`${ME}/reservations/5/cancel`);

            expect(request.request.method).toBe('POST');
            request.flush({...held, status: 'CANCELLED'});
            await settle();
            const result = await done;

            expect(result).toMatchObject({action: 'cancel', book: held.book, outcome: {kind: 'done'}});
            expect(reservationsRead()).toHaveLength(1);
            expect(loansRead()).toEqual([]);
        });

        it('reads nothing after a lost answer: the window stays open and a repeat is safe', async () => {
            await open();

            const done = state.cancel(held);
            http.expectOne(`${ME}/reservations/5/cancel`);
            await settle(15000);

            expect((await done)!.outcome).toEqual({kind: 'no-answer'});
            expect(reservationsRead()).toEqual([]);
            expect(loansRead()).toEqual([]);

            state.reloadReservations();
            await settle();
            expect(reservationsRead()).toHaveLength(1);
        });

        it.each([
            [409, 'reservation-closed', {kind: 'refused', code: 'reservation-closed'}],
            [404, undefined, {kind: 'gone'}],
        ])('reads the books and the reservations again after the answer %i %s', async (status, code, outcome) => {
            await open();

            const done = state.cancel(held);
            refuse(http.expectOne(`${ME}/reservations/5/cancel`), status, code);
            await settle();

            expect((await done)!.outcome).toEqual(outcome);
            expect(loansRead()).toHaveLength(1);
            expect(reservationsRead()).toHaveLength(1);
        });
    });

    describe('a page that is left while a write is on its way', () => {
        it('hands the result to the message of the app, and tells nobody else', async () => {
            await open();
            const late: WriteResult[] = [];
            state.whenLeft((result) => late.push(result));

            const done = state.renew(myLoan(1));
            TestBed.resetTestingModule();
            http.expectOne(`${ME}/loans/1/renew`).flush(myLoan(1));
            const result = await done;

            expect(late).toEqual([result]);
            expect(finished).toEqual([]);
            expect(state.result()).toBeNull();
        });
    });
});
