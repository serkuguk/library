import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component, viewChild} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {myLoans, myReady, myReservation, myReservations} from '../../testing/my-library';
import {READER} from '../../testing/users';
import {MyReservation} from './my-library.api';
import {CancelDialogComponent} from './cancel-dialog.component';
import {MyLibraryState} from './my-library.state';

const ME = `${environment.server_url}/me`;
const PROBLEM = 'urn:library:problem:';
const words = sp.PAGES.MY_LIBRARY;

/** The page that opens the window from a button of a line, with the heading of the reservations to fall back on. */
@Component({
    imports: [CancelDialogComponent],
    providers: [MyLibraryState],
    template: `
        <h2 id="heading" #heading tabindex="-1">Reservas</h2>
        <button type="button" id="opener" (click)="dialog().open(held, $event.currentTarget)">open</button>
        <app-cancel-dialog [fallback]="heading"></app-cancel-dialog>`,
})
class HostComponent {
    readonly dialog = viewChild.required(CancelDialogComponent);
    held: MyReservation = myReady(5);
}

describe('CancelDialogComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let http: HttpTestingController;
    let state: MyLibraryState;

    const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
    const inside = (selector: string): string => dialog()?.querySelector(selector)?.textContent!.replace(/\s+/g, ' ').trim() ?? '';
    const action = (name: 'back' | 'cancel'): HTMLButtonElement | null =>
        document.querySelector(`[role="dialog"] [data-action="${name}"] button`);
    const opener = (): HTMLElement => fixture.nativeElement.querySelector('#opener');
    const heading = (): HTMLElement => fixture.nativeElement.querySelector('#heading');
    const focused = (): Element | null => document.activeElement;
    const said = (template: string, params: Record<string, string | number>): string => Object
        .entries(params).reduce((result, [name, value]) => result.replace(`{{${name}}}`, String(value)), template);
    const readSent = (): TestRequest[] => http.match(`${ME}/reservations`).filter(({request}) => request.method === 'GET');
    const cancelSent = (id = 5): TestRequest => http.expectOne({method: 'POST', url: `${ME}/reservations/${id}/cancel`});

    // the clock is the test's, so that a wait of 15 seconds is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    // a window and its focus come after an animation
    async function press(element: HTMLElement | null): Promise<void> {
        element!.click();
        await settle(500);
    }

    function refuse(request: TestRequest, status: number, code?: string): void {
        request.flush(code ? {type: `${PROBLEM}${code}`, title: 'No', status} : null, {status, statusText: 'No'});
    }

    /** What the page does after a cancel that did not come to an end: the lists are read again and answered. */
    async function answerReads(reservations = myReservations([myReady(5)])): Promise<void> {
        http.match(`${ME}/loans`).forEach((request) => request.flush(myLoans()));
        readSent().forEach((request) => request.flush(reservations));
        await settle(500);
    }

    async function open(held: MyReservation = myReady(5)): Promise<void> {
        fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.held = held;
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        state = fixture.debugElement.injector.get(MyLibraryState);
        await settle();
        http.match(`${ME}/loans`).forEach((request) => request.flush(myLoans()));
        readSent().forEach((request) => request.flush(myReservations([held])));
        await settle();

        opener().focus();
        await press(opener());
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        // jsdom has no media queries; the window of springest asks for them when it opens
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
        http.verify({ignoreCancelled: true});
        fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    // QA-055
    it('QA-055 asks first, says that a copy set aside is no longer kept, and puts the focus on "Volver"', async () => {
        await open(myReady(5, {book: {id: 205, title: 'Ficciones', author: 'Borges'}}));

        expect(inside('.p-dialog-title')).toBe(words.CANCEL.TITLE);
        expect(inside('.write-dialog__book')).toBe('Ficciones');
        expect(inside('.write-dialog')).toContain(words.CANCEL.WARNING_READY);
        expect(inside('[data-action="back"]')).toBe(words.CANCEL.BACK);
        expect(inside('[data-action="cancel"]')).toBe(words.CANCEL.ACTION);
        expect(focused()).toBe(action('back'));
        http.expectNone(() => true);
    });

    // QA-055
    it('QA-055 names the place in the line that a reader who waits loses', async () => {
        await open(myReservation(5, {queuePlace: 3}));

        expect(inside('.write-dialog')).toContain(said(words.CANCEL.WARNING_WAITING, {place: 3}));
        expect(inside('.write-dialog')).not.toContain(words.CANCEL.WARNING_READY);
    });

    // QA-055
    it('QA-055 sends nothing when "Volver" closes the window, and gives the focus back to the button that opened it',
        async () => {
            await open();

            await press(action('back'));

            expect(dialog()).toBeNull();
            http.expectNone(() => true);
            expect(focused()).toBe(opener());
        });

    // QA-055
    it('QA-055 cancels with one request even when pressed twice, and closes the window that was answered', async () => {
        await open();

        await press(action('cancel'));
        const request = cancelSent();
        expect(request.request.body).toBeNull();
        expect(action('back')!.disabled).toBe(true);
        action('cancel')?.click();
        await settle();
        http.expectNone(() => true);

        request.flush(myReady(5, {status: 'CANCELLED'}));
        await settle(500);

        expect(dialog()).toBeNull();
        expect(readSent()).toHaveLength(1);
        expect(state.result()).toMatchObject({action: 'cancel', outcome: {kind: 'done'}});
        readSent().forEach((read) => read.flush(myReservations()));
    });

    // QA-055
    it('QA-055 keeps the window and says that nothing was heard, with both buttons, when no answer came', async () => {
        await open();

        await press(action('cancel'));
        cancelSent();
        await settle(15000);

        expect(inside('.write-dialog__message')).toBe(words.CANCEL.NO_ANSWER);
        expect(dialog()).not.toBeNull();
        expect(action('cancel')!.disabled).toBe(false);
        expect(focused()).toBe(action('cancel'));
        http.expectNone(() => true);

        // the repeat is a request like the first
        await press(action('cancel'));
        cancelSent();
        await settle(15000);
    });

    // QA-055
    it('QA-055 reads the reservations when the window is closed after no answer, and gives the focus to the button',
        async () => {
            await open();
            await press(action('cancel'));
            cancelSent();
            await settle(15000);

            await press(action('back'));
            await answerReads();

            expect(dialog()).toBeNull();
            expect(focused()).toBe(opener());
        });

    // QA-055
    it('QA-055 takes the focus to the heading of the reservations when the line of the button is gone', async () => {
        await open();
        await press(action('cancel'));
        cancelSent();
        await settle(15000);

        opener().focus();
        await press(action('back'));
        // the reservation was cancelled after all: the line, and its button, are gone
        opener().remove();
        await answerReads(myReservations());

        expect(dialog()).toBeNull();
        expect(focused()).toBe(heading());
    });

    // QA-055
    it.each([
        ['reservation-closed', 409, words.CANCEL.CLOSED],
        [undefined, 404, words.CANCEL.GONE],
    ])('QA-055 says a refusal (%s, %i) in the window, with "Volver" only, and reads the lists again',
        async (code, status, message) => {
            await open();
            await press(action('cancel'));

            refuse(cancelSent(), status, code);
            await settle();
            await answerReads(myReservations());

            expect(inside('.write-dialog__message')).toBe(message);
            expect(dialog()).not.toBeNull();
            expect(action('cancel')).toBeNull();
            expect(inside('.write-dialog')).not.toContain(words.CANCEL.WARNING_READY);
            expect(inside('.write-dialog')).toContain(words.CANCEL.CLOSED === message ? 'cerrada' : 'ya no existe');
            expect(focused()).toBe(action('back'));
            // the strip stays quiet: the window tells it
            expect(state.result()).toMatchObject({action: 'cancel'});
        });

    // QA-055
    it('QA-055 gives the focus to the heading of the reservations when "Volver" closes a window whose line is gone',
        async () => {
            await open();
            await press(action('cancel'));
            refuse(cancelSent(), 409, 'reservation-closed');
            await settle();
            opener().remove();
            await answerReads(myReservations());

            await press(action('back'));
            await settle(500);

            expect(dialog()).toBeNull();
            expect(focused()).toBe(heading());
        });

    // QA-055
    it('QA-055 says the failure of another kind as it is, and lets the reader try again', async () => {
        await open();
        await press(action('cancel'));

        refuse(cancelSent(), 500);
        await settle();

        expect(inside('.write-dialog__message')).toBe(sp.ERRORS.SAVE_FAILED);
        expect(action('cancel')!.disabled).toBe(false);
        expect(focused()).toBe(action('cancel'));
        await answerReads();
    });

    // QA-055
    it('QA-055 says the window in English when the language is English', async () => {
        TestBed.inject(TranslateService).use('en');
        await open(myReservation(5, {queuePlace: 4}));

        expect(inside('.p-dialog-title')).toBe(en.PAGES.MY_LIBRARY.CANCEL.TITLE);
        expect(inside('.write-dialog')).toContain(said(en.PAGES.MY_LIBRARY.CANCEL.WARNING_WAITING, {place: 4}));
        expect(inside('[data-action="back"]')).toBe(en.PAGES.MY_LIBRARY.CANCEL.BACK);
    });
});
