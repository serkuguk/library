import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {ToastService} from 'springest/toast';

import {loginSuccess} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../../environments/environment';
import sp from '../../../../assets/i18n/sp.json';
import {LIBRARIAN} from '../../../testing/users';
import {standing} from '../../../testing/fines';
import {ReaderStanding} from '../fines.api';
import {StandingComponent} from './standing.component';

const SERVER = environment.server_url;
const restricted = (id: number, version: number, until: string): ReaderStanding => standing({
    restrictions: [{code: 'reader-temporarily-blocked', until}],
    temporaryRestriction: {id, version, startedAt: '2027-01-10T12:00:00+01:00', until},
});
const FIRST = restricted(4, 1, '2027-02-09T12:00:00+01:00');
const EXTENDED = restricted(5, 2, '2027-03-01T12:00:00+01:00');

describe('Reader standing', () => {
    let fixture: ComponentFixture<StandingComponent>;
    let http: HttpTestingController;
    let changed: number;

    const one = <T extends HTMLElement = HTMLElement>(selector: string): T =>
        document.body.querySelector<T>(selector)!;
    const text = (selector: string): string =>
        document.body.querySelector(selector)?.textContent!.replace(/\s+/g, ' ').trim() ?? '';
    const reason = (): HTMLTextAreaElement => one<HTMLTextAreaElement>('#restriction-reason');
    const dialog = (): HTMLElement | null => document.body.querySelector('[role="dialog"]');
    const heading = (): HTMLElement => one('.standing h2');

    async function settle(): Promise<void> {
        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(200);
            TestBed.tick();
        }
    }

    async function press(element: HTMLElement): Promise<void> {
        element.click();
        await settle();
    }

    async function type(value: string): Promise<void> {
        reason().value = value;
        reason().dispatchEvent(new Event('input'));
        await settle();
    }

    const asked = (reader = 7): TestRequest => {
        const open = http.match(`${SERVER}/readers/${reader}/standing`).filter(request => !request.cancelled);
        expect(open).toHaveLength(1);

        return open[0];
    };

    async function read(data: ReaderStanding, reader = 7): Promise<void> {
        asked(reader).flush(data);
        await settle();
    }

    const removal = (): TestRequest => http.expectOne(`${SERVER}/readers/7/temporary-restriction/remove`);

    async function open(data = FIRST): Promise<void> {
        fixture = TestBed.createComponent(StandingComponent);
        fixture.componentRef.setInput('readerId', 7);
        fixture.componentRef.setInput('name', 'Lector 7');
        fixture.componentInstance.changed.subscribe(() => changed++);
        document.body.appendChild(fixture.nativeElement);
        TestBed.tick();
        await read(data);
    }

    async function openRemoval(): Promise<void> {
        await press(one('[data-action="remove-restriction"] button'));
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideStore(),
                provideState(loginFeature), provideTranslateService(), {provide: ENV, useValue: environment},
            ],
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.use('sp');
        // the messages name a reader: they go to the librarian who is signed in
        TestBed.inject(Store).dispatch(loginSuccess({user: LIBRARIAN}));
        jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
        http = TestBed.inject(HttpTestingController);
        changed = 0;
    });

    afterEach(() => {
        http.verify({ignoreCancelled: true});
        fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    // QA-020 / UI-7
    it('shows the day and hour the temporary restriction ends, also in the window that lifts it', async () => {
        await open();

        expect(text('.standing li')).toContain('Hasta 9 feb 2027, 12:00');
        await openRemoval();
        expect(text('[data-field="term"]')).toBe('La restricción temporal termina: 9 feb 2027, 12:00');
    });

    it('names the reader in the heading and in the window that lifts the restriction', async () => {
        await open();

        expect(text('.standing h2')).toContain('Lector 7');
        await openRemoval();
        expect(text('[role="dialog"] .write-dialog__book')).toBe('Lector 7');
    });

    // QA-021 / UI-8
    it('keeps the reason after a conflict and sends the new id and version on the next confirmation', async () => {
        await open();
        await openRemoval();
        await type('  Justificante medico ');
        await press(one('[data-action="confirm-remove"] button'));
        const first = removal();
        expect(first.request.body).toEqual({restrictionId: 4, version: 1, reason: 'Justificante medico'});

        first.flush({type: 'about:blank'}, {status: 409, statusText: 'Conflict'});
        await settle();

        // nothing is sent again by itself, and nothing can be confirmed before the new term is read
        expect(one<HTMLButtonElement>('[data-action="confirm-remove"] button').disabled).toBe(true);
        await read(EXTENDED);
        expect(dialog()).not.toBeNull();
        expect(reason().value).toBe('  Justificante medico ');
        expect(text('[data-field="removal-message"]')).toBe(sp.PAGES.FINES.RESTRICTION_CHANGED);
        expect(document.activeElement).toBe(one('[data-field="removal-message"]'));
        expect(text('[data-field="term"]')).toContain('1 mar 2027');
        expect(text('.standing [role="status"]')).toBe('');
        expect(changed).toBe(1);

        await press(one('[data-action="confirm-remove"] button'));

        const second = removal();
        expect(second.request.body).toEqual({restrictionId: 5, version: 2, reason: 'Justificante medico'});
        second.flush(standing());
        await settle();
        await read(standing());

        expect(dialog()).toBeNull();
        expect(text('.standing [role="status"]')).toBe(sp.PAGES.FINES.REMOVED);
        // the button that had opened the window is gone with the restriction
        expect(document.body.querySelector('[data-action="remove-restriction"]')).toBeNull();
        expect(document.activeElement).toBe(heading());
    });

    it('ties the refusal of an empty reason to its field and focuses it', async () => {
        await open();
        await openRemoval();
        await type('   ');

        await press(one('[data-action="confirm-remove"] button'));

        expect(reason().getAttribute('aria-invalid')).toBe('true');
        expect(reason().getAttribute('aria-describedby')).toBe('restriction-reason-error');
        expect(text('#restriction-reason-error')).toBe(sp.PAGES.FINES.REASON_REQUIRED);
        expect(document.activeElement).toBe(reason());
        expect(text('[data-field="removal-message"]')).toBe('');

        await type('Motivo');
        expect(reason().hasAttribute('aria-invalid')).toBe(false);
        expect(reason().hasAttribute('aria-describedby')).toBe(false);
        expect(document.body.querySelector('#restriction-reason-error')).toBeNull();
    });

    it('drops the old refusal of the server when the reason is then empty', async () => {
        await open();
        await openRemoval();
        await type('Motivo');
        await press(one('[data-action="confirm-remove"] button'));
        removal().flush({type: 'about:blank'}, {status: 409, statusText: 'Conflict'});
        await settle();
        await read(EXTENDED);
        await type(' ');

        await press(one('[data-action="confirm-remove"] button'));

        expect(text('#restriction-reason-error')).toBe(sp.PAGES.FINES.REASON_REQUIRED);
        expect(text('[data-field="removal-message"]')).toBe('');
    });

    // QA-021 / UI-8
    it('forgets the window, the reason and what was said when another reader is shown', async () => {
        await open();
        await openRemoval();
        await type('Motivo');
        await press(one('[data-action="confirm-remove"] button'));
        removal().flush({type: 'about:blank'}, {status: 409, statusText: 'Conflict'});
        await settle();
        await read(EXTENDED);

        fixture.componentRef.setInput('readerId', 8);
        await settle();
        await read(restricted(6, 1, '2027-04-01T12:00:00+01:00'), 8);

        expect(dialog()).toBeNull();
        await openRemoval();
        expect(reason().value).toBe('');
        expect(text('[data-field="removal-message"]')).toBe('');
    });

    it('toasts a refusal whose window another reader has closed, also when its own reader is shown again', async () => {
        await open();
        await openRemoval();
        await type('Motivo');
        await press(one('[data-action="confirm-remove"] button'));
        const request = removal();

        fixture.componentRef.setInput('readerId', 8);
        await settle();
        await read(standing(), 8);
        fixture.componentRef.setInput('readerId', 7);
        await settle();
        await read(FIRST);
        request.flush({type: 'about:blank'}, {status: 403, statusText: 'Forbidden'});
        await settle();
        await read(FIRST);

        expect(TestBed.inject(ToastService).mostrarToast)
            .toHaveBeenCalledWith(sp.ERRORS.SAVE_FORBIDDEN, 'Lector 7', 'error');
        expect(changed).toBe(1);
    });

    // QA-024 / UI-11
    it('gives the focus back to the button that opened the window when it is cancelled', async () => {
        await open();
        const opener = one<HTMLButtonElement>('[data-action="remove-restriction"] button');
        await openRemoval();

        await press(one('[data-action="cancel-remove"] button'));

        expect(dialog()).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('empties the status line when a window is opened, so that the next success is announced again', async () => {
        const owing: ReaderStanding = {...FIRST, outstandingAmount: '3.00'};
        const line = (): string => text('.standing [role="status"]');
        const openPayment = (): Promise<void> => press(one('[data-action="open-payment"] button'));
        const paySuccessfully = async (): Promise<void> => {
            await press(one('[data-action="pay"] button'));
            http.expectOne(`${SERVER}/readers/7/payments`).flush({});
            await settle();
            await read(owing);
        };
        await open(owing);
        await openPayment();
        await paySuccessfully();
        expect(line()).toBe(sp.PAGES.FINES.PAYMENT_SAVED);

        await openPayment();
        expect(line()).toBe('');
        await paySuccessfully();
        expect(line()).toBe(sp.PAGES.FINES.PAYMENT_SAVED);

        await openRemoval();
        expect(line()).toBe('');
    });

    // QA-022 / UI-9
    it('shows no balance when the standing was not read, and keeps the focus when it is asked again', async () => {
        fixture = TestBed.createComponent(StandingComponent);
        fixture.componentRef.setInput('readerId', 7);
        document.body.appendChild(fixture.nativeElement);
        TestBed.tick();
        asked().flush({}, {status: 500, statusText: 'Error'});
        await settle();
        expect(document.body.querySelector('.standing__balance')).toBeNull();

        await press(one('[data-action="retry-standing"] button'));

        expect(document.activeElement).toBe(heading());
        await read(FIRST);
        expect(text('.standing__balance')).toContain('0,00');
    });
});
