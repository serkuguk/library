import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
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
import {PaymentDialogComponent} from './payment-dialog.component';

const URL = `${environment.server_url}/readers/7/payments`;
const OWED = standing({outstandingAmount: '18.00', restrictions: [
    {code: 'reader-temporarily-blocked', until: '2027-02-09T12:00:00+01:00'}, {code: 'reader-debt', until: null},
]});

describe('Payment dialog', () => {
    let fixture: ComponentFixture<PaymentDialogComponent>;
    let http: HttpTestingController;

    const one = <T extends HTMLElement = HTMLElement>(selector: string): T =>
        document.body.querySelector<T>(selector)!;
    const text = (selector: string): string =>
        document.body.querySelector(selector)?.textContent!.replace(/\s+/g, ' ').trim() ?? '';
    const pay = (): HTMLButtonElement => one<HTMLButtonElement>('[data-action="pay"] button');

    async function settle(): Promise<void> {
        TestBed.tick();
        await fixture.whenStable();
    }

    async function press(element: HTMLElement): Promise<void> {
        element.click();
        await settle();
    }

    async function type(value: string): Promise<void> {
        const field = one<HTMLInputElement>('[name="amount"]');
        field.value = value;
        field.dispatchEvent(new Event('input'));
        await settle();
    }

    async function refuse(status: number, problem?: string): Promise<void> {
        http.expectOne(URL).flush(
            {type: problem ? `urn:library:problem:${problem}` : 'about:blank'}, {status, statusText: 'Status'});
        await settle();
    }

    async function open(owed: typeof OWED | null = OWED): Promise<void> {
        fixture = TestBed.createComponent(PaymentDialogComponent);
        fixture.componentRef.setInput('readerId', 7);
        fixture.componentRef.setInput('name', 'Lector 7');
        fixture.componentRef.setInput('standing', owed);
        document.body.appendChild(fixture.nativeElement);
        fixture.componentInstance.open();
        await settle();
    }

    beforeEach(async () => {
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
    });

    afterEach(() => {
        http.verify();
        fixture.nativeElement.remove();
    });

    it('prefills the balance, names the amount and says what stays', async () => {
        await open();

        expect(one<HTMLInputElement>('[name="amount"]').value).toBe('18,00');
        expect(text('.write-dialog__book')).toBe('Lector 7');
        expect(pay().textContent).toContain('18,00');
        await type('5');
        expect(text('[data-field="after"]')).toContain('13,00');
        expect(text('[data-field="others"]')).toContain(sp.PAGES.FINES.RESTRICTIONS['reader-temporarily-blocked']);
        expect(text('[data-field="others"]')).not.toContain(sp.PAGES.FINES.RESTRICTIONS['reader-debt']);
    });

    it('shows no zero balance and takes no payment when the standing was not read', async () => {
        await open(null);

        expect(text('[data-field="balance"]')).toBe(sp.PAGES.FINES.BALANCE_UNKNOWN);
        expect(document.body.textContent).not.toContain('0,00');
        expect(pay().disabled).toBe(true);
    });

    it('ties an error to its field and focuses it', async () => {
        await open();
        await type('abc');
        await press(pay());

        const field = one('[name="amount"]');
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(field.getAttribute('aria-describedby')).toBe('payment-amount-error');
        expect(document.activeElement).toBe(field);
    });

    it.each([400, 403, 404])('leaves the form free after a first send refused with %i', async (status) => {
        await open();
        await press(pay());
        await refuse(status);

        expect(one('[name="amount"]')).not.toBeNull();
        await type('2');
        await press(pay());
        expect(http.expectOne(URL).request.body.amount).toBe('2.00');
    });

    it('keeps an unanswered registration when its retry is refused', async () => {
        await open();
        await press(pay());
        const first = http.expectOne(URL);
        const key = first.request.headers.get('Idempotency-Key');
        first.error(new ProgressEvent('error'));
        await settle();

        await press(pay());
        await refuse(403);
        expect(document.body.querySelector('[name="amount"]')).toBeNull();

        await press(pay());
        const retry = http.expectOne(URL);
        expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
        expect(retry.request.body.amount).toBe('18.00');
    });

    it('closes the window and forgets what was typed when another reader is shown', async () => {
        await open();
        await type('5');

        fixture.componentRef.setInput('readerId', 8);
        await settle();

        expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });

    it('names the reader the payment was sent for when it fails after another reader is shown', async () => {
        await open();
        await press(pay());
        const request = http.expectOne(URL);

        fixture.componentRef.setInput('readerId', 8);
        fixture.componentRef.setInput('name', 'Lector 8');
        await settle();
        request.error(new ProgressEvent('error'));
        await settle();

        expect(TestBed.inject(ToastService).mostrarToast)
            .toHaveBeenCalledWith(sp.PAGES.FINES.PAYMENT_UNKNOWN, 'Lector 7', 'error');
    });

    it('toasts a refusal whose window another reader has closed, also when its own reader is shown again', async () => {
        await open();
        const changed = jest.fn();
        fixture.componentInstance.changed.subscribe(changed);
        await press(pay());
        const request = http.expectOne(URL);

        fixture.componentRef.setInput('readerId', 8);
        await settle();
        fixture.componentRef.setInput('readerId', 7);
        await settle();
        request.flush({type: 'about:blank'}, {status: 403, statusText: 'Forbidden'});
        await settle();

        expect(TestBed.inject(ToastService).mostrarToast)
            .toHaveBeenCalledWith(sp.ERRORS.SAVE_FORBIDDEN, 'Lector 7', 'error');
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it('drops the old refusal of the server when a field is then refused', async () => {
        await open();
        await press(pay());
        await refuse(403);
        expect(text('[role="alert"].write-dialog__message')).toBe(sp.ERRORS.SAVE_FORBIDDEN);

        await type('abc');
        await press(pay());

        expect(text('#payment-amount-error')).toBe(sp.PAGES.FINES.INVALID_AMOUNT);
        expect(text('[role="alert"].write-dialog__message')).toBe('');
    });

    it('leaves the confirmation of a payment to the status line of the page that shows the reader', async () => {
        await open();
        const saved = jest.fn();
        fixture.componentInstance.saved.subscribe(saved);
        await press(pay());
        http.expectOne(URL).flush({});
        await settle();

        expect(saved).toHaveBeenCalledTimes(1);
        expect(TestBed.inject(ToastService).mostrarToast).not.toHaveBeenCalled();
    });

    it('toasts the confirmation of a payment when another reader is shown by then', async () => {
        await open();
        await press(pay());
        const request = http.expectOne(URL);

        fixture.componentRef.setInput('readerId', 8);
        await settle();
        request.flush({});
        await settle();

        expect(TestBed.inject(ToastService).mostrarToast).toHaveBeenCalledWith(sp.PAGES.FINES.PAYMENT_SAVED);
    });

    it.each([
        ['PAYMENT_UNKNOWN', 500, undefined],
        ['PAYMENT_CONFLICT', 409, 'payment-exceeds-balance'],
    ] as const)('says %s once, also when the window is opened again', async (key, status, problem) => {
        const said = () => text('form').split(sp.PAGES.FINES[key]).length - 1;
        await open();
        await press(pay());
        await refuse(status, problem);

        expect(said()).toBe(1);
        fixture.componentInstance.open();
        await settle();
        expect(said()).toBe(1);
    });

    it('links to the history on a conflict and starts the next payment with an empty amount', async () => {
        await open();
        await press(pay());
        await refuse(409, 'payment-exceeds-balance');

        expect(one('a').getAttribute('href')).toBe('/fines?reader=7&status=ALL');
        expect(document.body.querySelector('[data-action="pay"]')).toBeNull();
        await press(one('[name="reconciled"]'));
        await press(one('[data-action="new-payment"] button'));
        expect(one<HTMLInputElement>('[name="amount"]').value).toBe('');
    });
});
