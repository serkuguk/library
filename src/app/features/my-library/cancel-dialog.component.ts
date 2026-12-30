import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    inject,
    Injector,
    input,
    signal,
} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent, DialogComponent} from 'springest';

import {MyReservation} from './my-library.api';
import {MyLibraryState} from './my-library.state';
import {WORDS} from './my-library.text';

/**
 * The window that asks before a reservation of the reader is cancelled, because the place in the line cannot be had
 * back. It takes `MyLibraryState` from the page and cancels there: the page says how it ended in the strip of results
 * and takes the focus to it. A cancel that is not made is told here, in the window, which stays open for it. The
 * window that is closed without a cancel gives the focus back to the button that opened it, or, when the line is gone
 * after the reservations are read again, to `fallback`, the heading of the reservations.
 */
@Component({
    selector: 'app-cancel-dialog',
    imports: [TranslatePipe, DialogComponent, ButtonComponent],
    templateUrl: './cancel-dialog.component.html',
    styleUrls: ['../../shared/ui/_write-dialog.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CancelDialogComponent {
    private readonly state = inject(MyLibraryState);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    /** The button that opened the window. */
    private opener: HTMLElement | null = null;
    /** An answer never came: the reservations may be other than they are shown. */
    private unanswered = false;
    /** The window was closed without a cancel and the focus is to be given back. */
    private refocusing = false;
    private readAtClose: unknown = null;

    /** Where the focus goes when the button that opened the window is no longer there. */
    readonly fallback = input<HTMLElement | null | undefined>(null);

    protected readonly visible = signal(false);
    protected readonly sending = signal(false);
    /** The key of the words the window says under what it asks. */
    protected readonly message = signal<string | null>(null);
    /** The reservation is no longer open: nothing is left to ask. */
    protected readonly closed = signal(false);
    /** The reservation the window was opened for, as it was then. */
    protected readonly reservation = signal<MyReservation | null>(null);

    constructor() {
        // the reservations were read again after the window was closed: the line it was opened from may be gone
        afterRenderEffect(() => {
            const read = this.state.reservations.data();

            if (!this.refocusing || this.visible() || read === this.readAtClose) {
                return;
            }

            this.refocusing = false;
            const active = document.activeElement;
            const lost = !active || active === document.body || !!active.closest('[role="dialog"]');

            if (lost && !this.opener?.isConnected) {
                this.fallback()?.focus();
            }
        });
    }

    /** `opener` is the button that was pressed: the one who opens the window keeps the focus after it. */
    open(reservation: MyReservation, opener: HTMLElement | null = null): void {
        this.opener = opener;
        this.refocusing = false;
        this.unanswered = false;
        this.reservation.set(reservation);
        this.message.set(null);
        this.closed.set(false);
        this.sending.set(false);
        this.visible.set(true);
        this.focus('back');
    }

    /** Nothing is cancelled; while an answer is on its way the window stays. */
    protected close(): void {
        if (!this.visible() || this.sending()) {
            return;
        }

        this.visible.set(false);

        // a lost answer left the window open for a repeat, and the reservation may be gone by now
        if (this.unanswered) {
            this.state.reloadReservations();
        }

        this.readAtClose = this.state.reservations.data();
        this.refocusing = true;
        afterNextRender(() => (this.opener?.isConnected ? this.opener : this.fallback())?.focus(), {injector: this.injector});
    }

    protected async cancel(): Promise<void> {
        const reservation = this.reservation();

        if (this.sending() || !reservation) {
            return;
        }

        this.sending.set(true);
        this.message.set(null);

        const result = await this.state.cancel(reservation);

        this.sending.set(false);

        // another write is on its way: nothing was sent
        if (!result) {
            return;
        }

        const {outcome} = result;

        switch (outcome.kind) {
            case 'done':
                // the strip says it, and the page takes the focus there
                this.refocusing = false;
                this.visible.set(false);
                break;
            case 'refused':
                this.closed.set(true);
                this.message.set(`${WORDS}.CANCEL.CLOSED`);
                this.focus('back');
                break;
            case 'gone':
                this.closed.set(true);
                this.message.set(`${WORDS}.CANCEL.GONE`);
                this.focus('back');
                break;
            case 'no-answer':
                this.unanswered = true;
                this.message.set(`${WORDS}.CANCEL.NO_ANSWER`);
                this.focus('cancel');
                break;
            case 'failed':
                this.message.set(outcome.key);
                this.focus('cancel');
                break;
        }
    }

    private focus(action: string): void {
        afterNextRender(() => this.host.nativeElement
            .querySelector<HTMLElement>(`[data-action="${action}"] button`)?.focus(), {injector: this.injector});
    }
}
