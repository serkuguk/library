import {afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, Injector, input, linkedSignal, output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ButtonComponent, DialogComponent} from 'springest';
import {HttpErrorResponse} from '@angular/common/http';
import {problemType, writeFailureKey} from '@shared/api/write';
import {readerToast} from '@shared/ui/reader-toast';
import {
    balanceAfter,
    FineAttempts,
    fineWrites,
    inputOf,
    momentFormat,
    moneyFormat,
    moneyOf,
    PaymentAttempt,
    ReaderStanding,
    restrictionKey,
} from '../fines.api';

/** The field a refusal of the form is about. */
type Invalid = 'amount' | 'confirmed';

@Component({
    selector: 'app-payment-dialog',
    imports: [FormsModule, RouterLink, TranslatePipe, DialogComponent, ButtonComponent],
    templateUrl: './payment-dialog.component.html',
    styleUrls: ['../../../shared/ui/_write-dialog.scss', '../fines-forms.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaymentDialogComponent {
    readonly readerId = input.required<number>();
    readonly name = input<string>();
    /** `null` while it is not read: then no balance is shown and no new payment is taken. */
    readonly standing = input.required<ReaderStanding | null>();
    readonly changed = output<void>();
    readonly saved = output<void>();
    /** The history was asked for: the page that already shows it answers, the address may not change. */
    readonly historyAsked = output<void>();
    private readonly attempts = inject(FineAttempts);
    private readonly writes = fineWrites();
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private destroyed = false;
    protected readonly money = moneyFormat();
    protected readonly moment = momentFormat();
    protected readonly restrictionKey = restrictionKey;
    /** Read by the standing, which leaves the focus to an open window. */
    readonly visible = linkedSignal({source: () => this.readerId(), computation: () => false});
    // what was typed, confirmed or said is about one reader
    protected readonly amount = linkedSignal({source: () => this.readerId(), computation: () => ''});
    protected readonly method = linkedSignal({source: () => this.readerId(), computation: (): 'CASH' | 'CARD' => 'CASH'});
    protected readonly confirmed = linkedSignal({source: () => this.readerId(), computation: () => false});
    protected readonly reconciled = linkedSignal({source: () => this.readerId(), computation: () => false});
    protected readonly message = linkedSignal({source: () => this.readerId(), computation: (): string | null => null});
    protected readonly invalid = linkedSignal({source: () => this.readerId(), computation: (): Invalid | null => null});
    protected readonly attempt = computed(() => this.attempts.payments().get(this.readerId()));
    protected readonly sending = computed(() => this.attempt()?.state === 'sending');
    protected readonly balance = computed(() => this.standing()?.outstandingAmount ?? null);
    /** What paying does not take away. */
    protected readonly others = computed(() =>
        this.standing()?.restrictions.filter(({code}) => code !== 'reader-debt') ?? []);
    private readonly typed = computed(() => moneyOf(this.amount(), this.translate.currentLang()));
    protected readonly after = computed(() => {
        const owed = this.balance();
        const paid = this.typed();
        return owed && paid ? balanceAfter(owed, paid) : null;
    });
    /** The amount the button names. */
    protected readonly paying = computed(() => this.attempt() ? null : this.typed());

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);
    }

    open(): void {
        this.message.set(null);
        this.invalid.set(null);
        this.reconciled.set(false);
        if (!this.attempt()) {
            const owed = this.balance();
            this.amount.set(owed ? inputOf(owed, this.translate.currentLang()) : '');
            this.method.set('CASH');
            this.confirmed.set(false);
        }
        this.visible.set(true);
    }
    protected close(): void {
        if (!this.sending()) this.visible.set(false);
    }
    protected showHistory(): void {
        this.close();
        this.historyAsked.emit();
    }
    protected typeAmount(value: string): void {
        this.amount.set(value);
        this.invalid.set(null);
    }
    protected choose(method: 'CASH' | 'CARD'): void {
        this.method.set(method);
        this.confirmed.set(false);
        this.invalid.set(null);
    }
    protected confirm(value: boolean): void {
        this.confirmed.set(value);
        this.invalid.set(null);
    }
    protected save(event?: Event): void {
        event?.preventDefault();
        const existing = this.attempt();
        // only an unanswered registration is sent again
        if (existing && existing.state !== 'unknown') return;
        const amount = this.typed();
        if (!existing) {
            if (!this.standing()) return;
            if (!amount) {
                this.reject('amount');
                return;
            }
            if (this.method() === 'CARD' && !this.confirmed()) {
                this.reject('confirmed');
                return;
            }
        }
        const attempt: PaymentAttempt = existing ?? {
            readerId: this.readerId(), key: crypto.randomUUID(), state: 'sending',
            body: {amount: amount!, method: this.method(), cardPaymentConfirmed: this.method() === 'CARD' && this.confirmed()},
        };
        this.attempts.payment({...attempt, state: 'sending'});
        const session = this.attempts.session();
        // a late failure names the reader it was sent for, not the one shown by then
        const name = this.name();
        this.message.set(null);
        this.writes.pay(attempt.readerId, attempt.body, attempt.key).subscribe({
            next: () => {
                if (session !== this.attempts.session()) return;
                this.attempts.paid(attempt.readerId);
                if (this.destroyed || this.readerId() !== attempt.readerId) {
                    this.toast(this.translate.instant('PAGES.FINES.PAYMENT_SAVED'));
                    return;
                }
                // the status line of the page says it
                this.visible.set(false);
                this.saved.emit();
                this.changed.emit();
            },
            error: (error: unknown) => {
                if (session !== this.attempts.session()) return;
                const code = problemType(error)?.split(':').pop();
                const unknown = writeFailureKey(error) === 'ERRORS.SAVE_NO_ANSWER' ||
                    error instanceof HttpErrorResponse && error.status >= 500;
                const conflict = ['payment-exceeds-balance', 'no-outstanding-fines', 'idempotency-key-reused'].includes(code ?? '');
                if (conflict) this.attempts.payment({...attempt, state: 'conflict'});
                // a refused retry says nothing about the first request, which may have been saved
                else if (unknown || existing) this.attempts.payment({...attempt, state: 'unknown'});
                // refused at once: nothing was saved, the form is free to be corrected
                else this.attempts.paid(attempt.readerId);
                const key = conflict ? 'PAGES.FINES.PAYMENT_CONFLICT'
                    : unknown ? 'PAGES.FINES.PAYMENT_UNKNOWN' : writeFailureKey(error);
                const here = !this.destroyed && this.readerId() === attempt.readerId;
                // a change of the reader has closed the window, also when its own reader is shown again
                if (here && this.visible()) {
                    this.message.set(key);
                    this.focus('[role="alert"].write-dialog__message');
                } else {
                    this.toast(this.translate.instant(key), name, 'error');
                }
                if (here) this.changed.emit();
            },
        });
    }
    protected newPayment(): void {
        if (!this.reconciled() || this.attempt()?.state !== 'conflict') return;
        this.attempts.paid(this.readerId());
        this.open();
        // the rest of the debt must not look like a correction of the refused amount
        this.amount.set('');
    }
    private reject(field: Invalid): void {
        this.message.set(null);
        this.invalid.set(field);
        this.focus(`[name="${field}"]`);
    }
    private focus(selector: string): void {
        if (this.destroyed) return;
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
            {injector: this.injector});
    }
}
