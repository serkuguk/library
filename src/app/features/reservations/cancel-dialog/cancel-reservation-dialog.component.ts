import {HttpErrorResponse} from '@angular/common/http';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    inject,
    Injector,
    output,
    signal,
} from '@angular/core';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ButtonComponent, DialogComponent} from 'springest';

import {problemType} from '@shared/api/write';
import {readerToast} from '@shared/ui/reader-toast';
import {writeDialog} from '@shared/ui/write-dialog';
import {dayFormat} from '@shared/utils';
import {cancelledOutcome} from '../reservation-outcome';
import {CANCEL_REFUSAL, CancelledReservation, Reservation, reservationWrites} from '../reservations.api';

/**
 * The window that asks before a reservation is cancelled. Used by the page of the reservations, the card of a reader
 * and the page of a book: the page that opens it re-reads what it shows on `changed` and says how it ended on `done`.
 */
@Component({
    selector: 'app-cancel-reservation-dialog',
    imports: [TranslatePipe, DialogComponent, ButtonComponent],
    templateUrl: './cancel-reservation-dialog.component.html',
    styleUrls: ['../../../shared/ui/_write-dialog.scss', './cancel-reservation-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CancelReservationDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = reservationWrites();
    private readonly day = dayFormat();
    private destroyed = false;

    /** What the page shows is no longer what the library holds: a refusal, a lost answer or a success. */
    readonly changed = output<void>();
    /** The reservation was cancelled; the page says how it ended. */
    readonly done = output<CancelledReservation>();

    private readonly dialog = writeDialog(() => this.changed.emit());
    readonly visible = this.dialog.visible;
    protected readonly sending = this.dialog.sending;
    protected readonly message = this.dialog.message;

    /** The reservation the window was opened for, as it was then. */
    protected readonly reservation = signal<Reservation | null>(null);

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);
    }

    /** The one who opens it keeps the focus after the window, as the window gives it back to the opener. */
    open(reservation: Reservation): void {
        this.reservation.set(reservation);
        this.dialog.open();
        this.focus('back');
    }

    protected close(): void {
        this.dialog.close();
    }

    protected cancel(): void {
        const reservation = this.reservation();

        if (this.sending() || !reservation) {
            return;
        }

        this.dialog.send(
            this.writes.cancel(reservation.id),
            (cancelled) => this.cancelled(cancelled),
            (error) => {
                // the pressed button was off while it waited, the focus must not be lost with it
                this.focus('back');

                const refusal = this.refusal(error);

                // a closed or gone reservation is not what the page shows: it is read again, under the words
                if (refusal) {
                    this.changed.emit();
                }

                return refusal;
            },
            (reason, error) => this.toast(this.translate.instant(this.refusal(error) ?? reason),
                reservation.reader.name, 'error'),
        );
    }

    /** The page says how it ended; when it was left before the answer, the message of the app does. */
    private cancelled(cancelled: CancelledReservation): void {
        if (!this.destroyed) {
            this.done.emit(cancelled);

            return;
        }

        const outcome = cancelledOutcome(cancelled, this.day());

        this.toast(this.translate.instant(outcome.key, outcome.params), cancelled.book.title);
    }

    private refusal(error: unknown): string | null {
        if (error instanceof HttpErrorResponse && error.status === 404) {
            return 'PAGES.RESERVATIONS.CANCEL_DIALOG.GONE';
        }

        return problemType(error) === `urn:library:problem:${CANCEL_REFUSAL}` ? 'PAGES.RESERVATIONS.CANCEL_DIALOG.CLOSED' : null;
    }

    private focus(action: string): void {
        afterNextRender(() => this.host.nativeElement
            .querySelector<HTMLElement>(`[data-action="${action}"] button`)?.focus(), {injector: this.injector});
    }
}
