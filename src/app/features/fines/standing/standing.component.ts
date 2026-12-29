import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    viewChild,
} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ButtonComponent, DialogComponent} from 'springest';
import {HttpErrorResponse} from '@angular/common/http';
import {writeFailureKey} from '@shared/api/write';
import {readerToast} from '@shared/ui/reader-toast';
import {FineAttempts, fineWrites, momentFormat, moneyFormat, restrictionKey, standingResource} from '../fines.api';
import {PaymentDialogComponent} from '../payment-dialog/payment-dialog.component';

@Component({
    selector: 'app-reader-standing',
    imports: [RouterLink, TranslatePipe, FormsModule, ButtonComponent, DialogComponent, PaymentDialogComponent],
    templateUrl: './standing.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', '../../../shared/ui/_write-dialog.scss', '../fines-forms.scss', './standing.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StandingComponent {
    readonly readerId = input.required<number>();
    readonly name = input<string>();
    readonly changed = output<void>();
    /** The history was asked for: the page that already shows it answers, the address may not change. */
    readonly historyAsked = output<void>();
    private readonly writes = fineWrites();
    private readonly attempts = inject(FineAttempts);
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly payment = viewChild.required(PaymentDialogComponent);
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
    protected readonly standing = standingResource(this.readerId);
    /** It stays while it is read again, so that the buttons do not go away under the focus. */
    protected readonly shown = computed(() => this.standing.hasValue() ? this.standing.value() : null);
    readonly zone = computed(() => this.shown()?.timezone);
    protected readonly money = moneyFormat();
    protected readonly moment = momentFormat();
    protected readonly restrictionKey = restrictionKey;
    protected readonly hasAttempt = computed(() => this.attempts.payments().has(this.readerId()));
    // what was said or typed is about one reader
    protected readonly notice = linkedSignal({source: this.readerId, computation: (): string | null => null});
    protected readonly visible = linkedSignal({source: this.readerId, computation: () => false});
    protected readonly sending = linkedSignal({source: this.readerId, computation: () => false});
    protected readonly reason = linkedSignal({source: this.readerId, computation: () => ''});
    protected readonly failure = linkedSignal({source: this.readerId, computation: (): string | null => null});
    /** The reason of a removal keeps it from being sent. */
    protected readonly invalid = linkedSignal({source: this.readerId, computation: () => false});
    /** Grey bars that stand for what is loading. */
    protected readonly bars = [1, 2];
    /** The button that has opened a window. */
    private opener: HTMLElement | null = null;
    private destroyed = false;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        // the button that opened a window may be gone once the standing is read again
        afterRenderEffect(() => {
            this.shown();

            if (this.visible() || this.payment().visible()) {
                return;
            }

            const focused = document.activeElement;
            // nothing has the focus, or something of the window that is going away
            const lost = !focused || focused === document.body || !!focused.closest('[role="dialog"]');

            if (this.opener && !this.opener.isConnected && lost) {
                this.opener = null;
                this.heading().nativeElement.focus();
            }
        });
    }

    reload(): void {
        this.standing.reload();
    }

    protected retry(): void {
        this.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.heading().nativeElement.focus();
    }

    protected pay(event: Event): void {
        this.keepOpener(event);
        // what was confirmed before says nothing about what comes now, and is to be announced anew
        this.notice.set(null);
        this.payment().open();
    }

    protected paymentChanged(): void {
        this.reload();
        this.changed.emit();
    }

    protected openRemoval(event: Event): void {
        this.keepOpener(event);
        this.notice.set(null);
        this.reason.set('');
        this.failure.set(null);
        this.invalid.set(false);
        this.visible.set(true);
    }

    protected typeReason(value: string): void {
        this.reason.set(value);
        this.invalid.set(false);
    }

    protected close(): void {
        if (!this.sending()) {
            this.visible.set(false);
        }
    }

    protected remove(): void {
        // what is sent is what the window shows: the term that was read last
        const term = this.shown()?.temporaryRestriction;

        if (this.sending() || this.standing.isLoading() || !term) {
            return;
        }

        const reason = this.reason().trim();

        if (!reason || reason.length > 500) {
            this.invalid.set(true);
            this.failure.set(null);
            this.focus('#restriction-reason');

            return;
        }

        const readerId = this.readerId();
        const name = this.name();
        const gone = (): boolean => this.destroyed || this.readerId() !== readerId;

        this.sending.set(true);
        this.failure.set(null);
        this.writes.remove(readerId, {restrictionId: term.id, version: term.version, reason}).subscribe({
            next: () => {
                if (gone()) {
                    this.toast(this.translate.instant('PAGES.FINES.REMOVED'));

                    return;
                }

                this.sending.set(false);
                this.visible.set(false);
                this.notice.set('PAGES.FINES.REMOVED');
                this.paymentChanged();
            },
            error: (error: unknown) => {
                const key = error instanceof HttpErrorResponse && error.status === 409
                    ? 'PAGES.FINES.RESTRICTION_CHANGED' : writeFailureKey(error);

                // a change of the reader has closed the window, also when its own reader is shown again
                if (gone() || !this.visible()) {
                    this.toast(this.translate.instant(key), name, 'error');
                } else {
                    this.sending.set(false);
                    this.fail(key);
                }

                // the reason stays, the new term is shown and is to be confirmed anew
                if (!gone()) {
                    this.paymentChanged();
                }
            },
        });
    }

    private keepOpener(event: Event): void {
        this.opener = (event.target as HTMLElement).closest('button');
        this.opener?.focus();
    }

    private fail(key: string): void {
        this.failure.set(key);
        this.focus('[data-field="removal-message"]');
    }

    private focus(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
            {injector: this.injector});
    }
}
