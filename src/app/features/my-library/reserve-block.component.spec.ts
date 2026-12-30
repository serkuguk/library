import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {myLoan, myLoans, myReady, myReservation, myReservations} from '../../testing/my-library';
import {READER} from '../../testing/users';
import {MyLoans, MyReservations} from './my-library.api';
import {MyLibraryState} from './my-library.state';
import {ReserveBlockComponent} from './reserve-block.component';
import {ResultStripComponent} from './result-strip.component';

const ME = `${environment.server_url}/me`;
const PROBLEM = 'urn:library:problem:';
const words = sp.PAGES.MY_LIBRARY;
const BOOK = {id: 9, title: 'Ficciones', author: 'Borges'};

/** What a page of books does: the strip of results above, a block in a line of a book. */
@Component({
    imports: [ResultStripComponent, ReserveBlockComponent],
    providers: [MyLibraryState],
    template: `
        <app-result-strip></app-result-strip>
        <app-reserve-block [bookId]="9"
                           title="Ficciones"
                           [totalCopies]="total"
                           [availableCopies]="available"
                           [layout]="layout"></app-reserve-block>`,
})
class HostComponent {
    total = 3;
    available = 0;
    layout: 'row' | 'page' = 'row';
}

describe('ReserveBlockComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let http: HttpTestingController;
    let state: MyLibraryState;

    const page = (): HTMLElement => fixture.nativeElement;
    const one = (selector: string): HTMLElement | null => page().querySelector<HTMLElement>(selector);
    const text = (selector: string): string => one(selector)?.textContent!.replace(/\s+/g, ' ').trim() ?? '';
    const plain = (value: string): string => value.replace(/[\s⁠]+/g, ' ').trim();
    const said = (template: string, params: Record<string, string | number>): string => plain(Object
        .entries(params).reduce((result, [name, value]) => result.replace(`{{${name}}}`, String(value)), template));
    const block = (): HTMLElement => one('.block')!;
    const reserveButton = (): HTMLButtonElement | null => one('[data-write="reserve-9"] button') as HTMLButtonElement | null;
    const strip = (): string => text('.strip p');
    const reservationsSent = (): TestRequest[] => http.match(`${ME}/reservations`).filter(({request}) => request.method === 'GET');

    // the clock is the test's, so that a wait of 15 seconds is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    function refuse(request: TestRequest, status: number, code?: string): void {
        request.flush(code ? {type: `${PROBLEM}${code}`, title: 'No', status} : null, {status, statusText: 'No'});
    }

    /** The block of a book, the lists of the reader read as given. */
    async function open(
        lists: {loans?: MyLoans | false; reservations?: MyReservations} = {},
        setup: (host: HostComponent) => void = () => {},
    ): Promise<void> {
        fixture = TestBed.createComponent(HostComponent);
        setup(fixture.componentInstance);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        state = fixture.debugElement.injector.get(MyLibraryState);
        await settle();

        expect(block().dataset['state']).toBe('pending');

        if (lists.loans === false) {
            refuse(http.expectOne(`${ME}/loans`), 500);
        } else {
            http.expectOne(`${ME}/loans`).flush(lists.loans ?? myLoans());
        }

        http.expectOne(`${ME}/reservations`).flush(lists.reservations ?? myReservations());
        await settle();
    }

    async function press(element: HTMLElement | null): Promise<void> {
        element!.click();
        await settle();
    }

    beforeEach(async () => {
        jest.useFakeTimers();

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
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        http.verify();
        fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    describe('what it says of a book', () => {
        it('shows a button to reserve a book with copies, and nothing for a book without any', async () => {
            await open();

            expect(block().dataset['state']).toBe('reserve');
            expect(text('app-button')).toBe(words.BLOCK.RESERVE);
            expect(text('.block__note')).toBe(words.BLOCK.HINT_QUEUE);
            expect(reserveButton()!.getAttribute('aria-label')).toBe(said(words.BLOCK.RESERVE_LABEL, {title: 'Ficciones'}));
            expect(reserveButton()!.getAttribute('aria-describedby')).toBe('reserve-hint-9');
        });

        it('says nothing and offers nothing for a book without copies', async () => {
            await open({}, (host) => (host.total = 0));

            expect(block().dataset['state']).toBe('none');
            expect(reserveButton()).toBeNull();
        });

        it('says that the reader has the book at home, and offers no button', async () => {
            await open({loans: myLoans(0, {loans: [myLoan(1, {book: BOOK})]})});

            expect(block().dataset['state']).toBe('held');
            expect(text('.record__mark')).toBe(words.BLOCK.HELD);
            expect(reserveButton()).toBeNull();
        });

        it('says the place in the line of a reservation that waits', async () => {
            await open({reservations: myReservations([myReservation(5, {book: BOOK, queuePlace: 3})])});

            expect(text('.record__mark')).toBe(words.BLOCK.QUEUE);
            expect(text('.block__note')).toBe(said(words.BLOCK.QUEUE_PLACE, {place: 3}));
            expect(reserveButton()).toBeNull();
        });

        it('says that a reader who may not reserve is told so once, above, and gets no button in a line', async () => {
            await open({reservations: myReservations([], {refusal: 'reader-debt'})});

            expect(block().dataset['state']).toBe('banned');
            expect(reserveButton()).toBeNull();
            expect(text('.block')).toBe('');
        });

        it('says that a copy set aside is not handed out when the books cannot be read and the reservations name a restriction',
            async () => {
                await open(
                    {loans: false, reservations: myReservations([myReady(5, {book: BOOK})], {refusal: 'reader-debt'})},
                    (host) => (host.layout = 'page'),
                );

                expect(block().dataset['state']).toBe('ready');
                expect(one('.record__mark')!.classList).toContain('record__mark--none');
                expect(text('.block__note')).toContain(said(words.NOT_HANDED, {reason: words.WHY.READER_DEBT}));
                expect(one('.block__link')!.getAttribute('href')).toBe('/my-library');
            });

        it('does not hold a copy set aside back for the limit of reservations', async () => {
            await open(
                {
                    loans: myLoans(),
                    reservations: myReservations([myReady(5, {book: BOOK})], {refusal: 'reservation-limit'}),
                },
                (host) => (host.layout = 'page'),
            );

            expect(block().dataset['state']).toBe('ready');
            expect(one('.record__mark')!.classList).toContain('record__mark--held');
            expect(text('.block__note')).not.toContain(words.NOT_HANDED.split('{{')[0]);
        });

        it('says the reason, and leads to the cabinet, on the page of a book', async () => {
            await open({reservations: myReservations([], {refusal: 'reader-debt'})}, (host) => (host.layout = 'page'));

            expect(text('.block__note')).toBe(said(words.BLOCK.BANNED, {reason: words.WHY.READER_DEBT}));
            expect(one('.block__link')!.getAttribute('href')).toBe('/my-library');
        });
    });

    describe('a reservation', () => {
        // QA-053
        it('QA-053 takes a reservation that already exists as a success, and shows it in the block', async () => {
            await open();

            await press(reserveButton());
            const post = http.expectOne({method: 'POST', url: `${ME}/reservations`});
            expect(post.request.body).toEqual({bookId: 9});
            expect(reserveButton()!.getAttribute('aria-busy')).toBe('true');
            refuse(post, 409, 'reservation-exists');
            await settle();

            const [read] = reservationsSent();
            const held = myReady(7, {book: BOOK});
            http.match(`${ME}/loans`).forEach((request) => request.flush(myLoans()));
            read.flush(myReservations([held]));
            await settle();

            expect(strip()).toBe(said(words.RESULT.ALREADY_READY, {title: 'Ficciones', date: '3 ene 2027'}));
            expect(one('[role="alert"] .strip')).toBeNull();
            expect(block().dataset['state']).toBe('ready');
            expect(text('.record__mark')).toBe(words.BLOCK.READY);
            expect(reserveButton()).toBeNull();
        });

        // QA-053
        it('QA-053 says that the book is no longer in the catalogue, and reads the lists again', async () => {
            await open();

            await press(reserveButton());
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations`}), 404);
            await settle();
            http.expectOne(`${ME}/loans`).flush(myLoans());
            http.match(`${ME}/reservations`).forEach((request) => request.flush(myReservations()));
            await settle();

            expect(strip()).toBe(words.RESULT.RESERVE_GONE);
            expect(one('[role="alert"] .strip')).not.toBeNull();
            expect(state.busy()).toBeNull();
            expect(reserveButton()!.getAttribute('aria-busy')).toBeNull();
        });

        // QA-053
        it('QA-053 takes a reservation that is there after the answer was lost as a success', async () => {
            await open();

            await press(reserveButton());
            http.expectOne({method: 'POST', url: `${ME}/reservations`});
            await settle(15000);
            http.expectOne(`${ME}/loans`).flush(myLoans());
            reservationsSent()[0].flush(myReservations([myReservation(7, {book: BOOK, queuePlace: 2})]));
            await settle();

            expect(strip()).toBe(said(words.RESULT.ALREADY_QUEUE, {title: 'Ficciones', place: 2}));
            expect(block().dataset['state']).toBe('queue');
        });

        // QA-053
        it('QA-053 says to press again, and that no second reservation is made, when no answer came and none is there',
            async () => {
                await open();

                await press(reserveButton());
                http.expectOne({method: 'POST', url: `${ME}/reservations`});
                await settle(15000);
                http.expectOne(`${ME}/loans`).flush(myLoans());
                reservationsSent()[0].flush(myReservations());
                await settle();

                expect(strip()).toBe(said(words.RESULT.RESERVE_NO_ANSWER, {title: 'Ficciones'}));
                expect(strip()).toContain('no se creará una segunda reserva');
                expect(one('[role="alert"] .strip')).not.toBeNull();
                expect(block().dataset['state']).toBe('reserve');
                expect(reserveButton()!.disabled).toBe(false);
                expect(reserveButton()!.getAttribute('aria-busy')).toBeNull();
            });

        // QA-053
        it('QA-053 says to press again when no answer came and the lists cannot be read either', async () => {
            await open();

            await press(reserveButton());
            http.expectOne({method: 'POST', url: `${ME}/reservations`});
            await settle(15000);
            http.expectOne(`${ME}/loans`).flush(myLoans());
            refuse(reservationsSent()[0], 500);
            await settle();
            // the lists are read again by the page, and answered
            http.match(`${ME}/reservations`).forEach((request) => request.flush(myReservations()));
            await settle();

            expect(strip()).toBe(said(words.RESULT.RESERVE_NO_ANSWER, {title: 'Ficciones'}));
            expect(block().dataset['state']).toBe('reserve');
        });

        // QA-053
        it('QA-053 says it in English as well', async () => {
            TestBed.inject(TranslateService).use('en');
            await open();

            await press(reserveButton());
            refuse(http.expectOne({method: 'POST', url: `${ME}/reservations`}), 404);
            await settle();
            http.expectOne(`${ME}/loans`).flush(myLoans());
            http.match(`${ME}/reservations`).forEach((request) => request.flush(myReservations()));
            await settle();

            expect(strip()).toBe(en.PAGES.MY_LIBRARY.RESULT.RESERVE_GONE);
            expect(page().textContent).not.toContain('PAGES.');
        });
    });
});
