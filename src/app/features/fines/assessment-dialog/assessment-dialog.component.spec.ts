import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideState, provideStore} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {ToastService} from 'springest/toast';

import {loginFeature} from '@core/auth/store/user.reducer';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../../environments/environment';
import sp from '../../../../assets/i18n/sp.json';
import {fine, standing} from '../../../testing/fines';
import {loan} from '../../../testing/loans';
import {AssessmentDone, DamageTemplate} from '../fines.api';
import {AssessmentDialogComponent} from './assessment-dialog.component';

const SERVER = environment.server_url;
const TEMPLATES: DamageTemplate[] = [
    {code: 'COVER_MINOR', labelKey: 'fines.templates.coverMinor', type: 'DAMAGE', suggestedAmount: '3.00',
        replacementCostRequired: false},
    {code: 'TOTAL_DAMAGE', labelKey: 'fines.templates.totalDamage', type: 'DAMAGE', suggestedAmount: null,
        replacementCostRequired: true},
    {code: 'LOST', labelKey: 'fines.templates.lost', type: 'LOST', suggestedAmount: null,
        replacementCostRequired: true},
];
const LENT = loan(7);

describe('Assessment dialog', () => {
    let fixture: ComponentFixture<AssessmentDialogComponent>;
    let http: HttpTestingController;
    let done: AssessmentDone[];
    let changed: number;

    const one = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
        document.body.querySelector<T>(selector);
    const consequence = (): string | undefined => one('[data-field="consequence"]')?.textContent!.trim();

    async function settle(): Promise<void> {
        TestBed.tick();
        await fixture.whenStable();
    }

    async function change(selector: string, value: string, event = 'input'): Promise<void> {
        const field = one<HTMLInputElement>(selector)!;
        field.value = value;
        field.dispatchEvent(new Event(event));
        await settle();
    }

    async function confirm(): Promise<void> {
        one('[data-action="confirm-assessment"] button')!.click();
        await settle();
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), provideStore(), provideState(loginFeature),
                provideTranslateService(), {provide: ENV, useValue: environment},
            ],
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.use('sp');
        jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
        http = TestBed.inject(HttpTestingController);

        fixture = TestBed.createComponent(AssessmentDialogComponent);
        done = [];
        changed = 0;
        fixture.componentInstance.done.subscribe(value => done.push(value));
        fixture.componentInstance.changed.subscribe(() => changed++);
        document.body.appendChild(fixture.nativeElement);
        fixture.componentInstance.open(LENT, false);
        TestBed.tick();
        http.expectOne(`${SERVER}/damage-templates`).flush(TEMPLATES);
        await settle();
    });

    afterEach(() => {
        http.verify();
        fixture.nativeElement.remove();
    });

    // QA-019 / UI-6
    it('promises no return to circulation before a template is chosen', async () => {
        expect(one('#damage-template')).not.toBeNull();
        expect(consequence()).toBeUndefined();

        await change('#damage-template', 'COVER_MINOR', 'change');
        expect(consequence()).toBe(sp.PAGES.FINES.PARTIAL_DAMAGE_WARNING);

        await change('#damage-template', 'TOTAL_DAMAGE', 'change');
        expect(consequence()).toBe(sp.PAGES.FINES.WRITE_OFF_WARNING);
    });

    /** The window of a damaged or of a lost book, filled so that it can be confirmed. */
    async function fill(lost: boolean): Promise<void> {
        if (!lost) {
            await change('#damage-template', 'COVER_MINOR', 'change');

            return;
        }

        fixture.componentInstance.open(LENT, true);
        await settle();
        await change('#assessment-amount', '25');
        await change('#assessment-description', 'Perdido');
    }

    async function refuse(path: string, status: number): Promise<void> {
        http.expectOne(`${SERVER}/loans/7/${path}`).flush({type: 'about:blank'}, {status, statusText: 'Status'});
        await settle();
    }

    describe.each([[false, 'return'], [true, 'lost']])('an assessment (%s)', (lost, path) => {
        it(`repeats an unanswered ${path} with the same key and body`, async () => {
            await fill(lost);
            await confirm();
            const first = http.expectOne(`${SERVER}/loans/7/${path}`);
            const key = first.request.headers.get('Idempotency-Key');
            expect(key).toBeTruthy();
            first.error(new ProgressEvent('error'));
            await settle();

            await confirm();

            const retry = http.expectOne(`${SERVER}/loans/7/${path}`);
            expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
            expect(retry.request.body).toEqual(first.request.body);
        });

        it.each([400, 403])(`leaves the fields editable after a first ${path} refused with %i`, async (status) => {
            await fill(lost);
            await confirm();
            await refuse(path, status);

            expect(fixture.componentInstance.hasPending(LENT.id)).toBe(false);
            expect(one('[data-field="pending"]')).toBeNull();
            expect(one<HTMLTextAreaElement>('#assessment-description')!.disabled).toBe(false);
            await change('#assessment-description', 'Corregido');
            await confirm();
            const {body} = http.expectOne(`${SERVER}/loans/7/${path}`).request;
            expect((lost ? body : body.assessment).description).toBe('Corregido');
        });

        it(`keeps an unanswered ${path} when its retry is refused, and drops it on a conflict`, async () => {
            await fill(lost);
            await confirm();
            const first = http.expectOne(`${SERVER}/loans/7/${path}`);
            const key = first.request.headers.get('Idempotency-Key');
            first.error(new ProgressEvent('error'));
            await settle();

            await confirm();
            await refuse(path, 403);
            expect(fixture.componentInstance.hasPending(LENT.id)).toBe(true);

            await confirm();
            const retry = http.expectOne(`${SERVER}/loans/7/${path}`);
            expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
            retry.flush({type: 'about:blank'}, {status: 409, statusText: 'Conflict'});
            await settle();

            expect(fixture.componentInstance.hasPending(LENT.id)).toBe(false);
            expect(one('.write-dialog__message')!.textContent!.trim()).toBe(sp.PAGES.FINES.ASSESSMENT_CHANGED);
        });
    });

    it('sends nothing for a changed amount without a reason, and sends it with one', async () => {
        await change('#damage-template', 'COVER_MINOR', 'change');
        await change('#assessment-amount', '4');

        await confirm();

        http.expectNone(`${SERVER}/loans/7/return`);
        await change('#assessment-reason', 'Mas danos');
        await confirm();
        expect(http.expectOne(`${SERVER}/loans/7/return`).request.body).toEqual({assessment:
            {templateCode: 'COVER_MINOR', amount: '4.00', amountChangeReason: 'Mas danos', description: null}});
    });

    it.each([
        ['template', false, [] as [string, string, string][]],
        ['amount', false, [['#damage-template', 'TOTAL_DAMAGE', 'change']] as [string, string, string][]],
        ['reason', false, [['#damage-template', 'COVER_MINOR', 'change'],
            ['#assessment-amount', '4', 'input']] as [string, string, string][]],
        ['description', true, [['#assessment-amount', '25', 'input']] as [string, string, string][]],
    ])('ties the refusal of the %s to its field and focuses it', async (name, lost, typed) => {
        fixture.componentInstance.open(LENT, lost);
        await settle();
        for (const [selector, value, event] of typed) {
            await change(selector, value, event);
        }

        await confirm();

        const field = one(`[name="${name}"]`)!;
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(one(`#${field.getAttribute('aria-describedby')}`)!.textContent!.trim()).not.toBe('');
        expect(document.activeElement).toBe(field);
        expect(document.body.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
    });

    // QA-019 / UI-6
    it('sends no reason of a change at the suggested amount, and hands on what was written', async () => {
        await change('#damage-template', 'COVER_MINOR', 'change');
        expect(one<HTMLInputElement>('#assessment-amount')!.value).toBe('3,00');
        expect(one('#assessment-reason')).toBeNull();
        // another amount asks for a reason, which is dropped when the amount is the suggested one again
        await change('#assessment-amount', '4');
        await change('#assessment-reason', 'Mas danos');
        await change('#assessment-amount', '3');
        expect(one('#assessment-reason')).toBeNull();

        await confirm();

        const request = http.expectOne(`${SERVER}/loans/7/return`);
        expect(request.request.body).toEqual({assessment:
            {templateCode: 'COVER_MINOR', amount: '3.00', amountChangeReason: null, description: null}});
        expect(done).toEqual([]);
        const result = {assessment: fine({loanId: 7}), standing: standing(), overdueDays: 0};
        request.flush(result);
        await settle();

        expect(done).toEqual([{loan: LENT, lost: false, result}]);
        expect(changed).toBe(1);
    });
});
