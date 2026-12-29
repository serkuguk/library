import {HttpErrorResponse} from '@angular/common/http';
import {
    afterEveryRender,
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
    signal,
    viewChild,
} from '@angular/core';
import {Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

import {problemType, writeFailureKey} from '@shared/api/write';
import {dayFormat, toRecordNumber, wholeDay} from '@shared/utils';
import {CancelReservationDialogComponent} from '../../reservations/cancel-dialog/cancel-reservation-dialog.component';
import {cancelledOutcome, Outcome, reservedOutcome} from '../../reservations/reservation-outcome';
import {CancelledReservation, Reservation} from '../../reservations/reservations.api';
import {ReserveDialogComponent} from '../../reservations/reserve-dialog/reserve-dialog.component';
import {
    Loan,
    ReaderDetails,
    readerLoansResource,
    readerReservationsResource,
    readerResource,
    readerWrites,
    RENEW_REFUSALS,
} from '../readers.api';
import {readerToast} from '@shared/ui/reader-toast';
import {NumberedTextComponent} from '@shared/ui/numbered-text/numbered-text.component';
import {FROM_READER_FORM} from '../readers.navigation';
import {BlockDialogComponent} from './block-dialog/block-dialog.component';
import {AssessmentDialogComponent, StandingComponent} from '../../fines';

/** The key of a reason in a group of the texts of the card: `reader-blocked` is `READER_BLOCKED`. */
const reasonKey = (group: string, code: string): string => `PAGES.READER.${group}.${code.replace(/-/g, '_').toUpperCase()}`;

/** Where the texts of the outcomes of the reservations of this card are: they name the book, and not the reader. */
const OUTCOME_WORDS = 'PAGES.READER.OUTCOME';

/** What the line above the books says went wrong with a renewal: a key, and the key of the reason that goes into it. */
interface Problem {
    key: string;
    reason?: string;
}

/**
 * The card of a reader: who it is, whether the staff has blocked them, the books they have at home, which of them can
 * be renewed, and the reservations they have.
 */
@Component({
    selector: 'app-reader',
    imports: [
        RouterLink,
        TranslatePipe,
        ButtonComponent,
        BlockDialogComponent,
        ReserveDialogComponent,
        CancelReservationDialogComponent,
        NumberedTextComponent,
        StandingComponent,
        AssessmentDialogComponent,
    ],
    templateUrl: './reader.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './reader.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReaderComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly injector = inject(Injector);
    private readonly writes = readerWrites();
    private readonly backLink = viewChild.required<ElementRef<HTMLAnchorElement>>('backLink');
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly loansHeading = viewChild<ElementRef<HTMLElement>>('loansHeading');
    private readonly reservationsHeading = viewChild<ElementRef<HTMLElement>>('reservationsHeading');
    private readonly reservationsOutcome = viewChild<ElementRef<HTMLElement>>('reservationsOutcome');
    private readonly reserveDialog = viewChild(ReserveDialogComponent);
    private readonly cancelDialog = viewChild(CancelReservationDialogComponent);
    private readonly blockButton = viewChild('blockButton', {read: ElementRef<HTMLElement>});
    private readonly blockDialog = viewChild(BlockDialogComponent);
    private readonly standing = viewChild(StandingComponent);
    protected readonly assessmentDialog = viewChild(AssessmentDialogComponent);
    private destroyed = false;
    /** The button that has opened a window. */
    private opener: HTMLElement | null = null;
    /** The loan whose button takes the focus once the books are read again. */
    private refocus: number | null = null;
    /** How many times another action has read the books again, and how many it had when the renewal was sent. */
    private rereads = 0;
    private rereadsAtRenewal = 0;

    /** The number of the reader, bound by the router. */
    readonly id = input<string>();

    private readonly number = computed(() => toRecordNumber(this.id()));
    protected readonly reader = readerResource(this.number);
    /** The card that was read last: it stays, with its open window, while a reread of it fails. */
    protected readonly shown = linkedSignal<
        {number: number | undefined; read: ReaderDetails | null}, ReaderDetails | null>({
        source: () => ({number: this.number(), read: this.reader.hasValue() ? this.reader.value() : null}),
        computation: ({number, read}, previous) =>
            read ?? (previous && previous.source.number === number ? previous.value : null),
    });
    /** A number the server refuses or does not know: asking again would not help. */
    protected readonly notFound = computed(() =>
        this.number() === undefined || this.reader.statusCode() === 400 || this.reader.statusCode() === 404);

    private readonly day = dayFormat();
    /** What is known about the reader, line by line. */
    protected readonly facts = computed(() => {
        const reader = this.shown();

        return !reader ? [] : [
            {label: 'PAGES.READER.PHONE', text: reader.phone},
            {label: 'PAGES.READER.EMAIL', text: reader.email},
            {label: 'PAGES.READER.BIRTH_DATE', text: reader.birthDate && this.day()(reader.birthDate)},
            {label: 'PAGES.READER.ADDRESS', text: reader.address},
            {label: 'PAGES.READER.REGISTERED', text: this.day()(reader.registeredAt)},
        ].filter(({text}) => text);
    });

    protected readonly onHand = readerLoansResource(this.number);
    protected readonly holdings = computed(() => this.onHand.hasValue() ? this.onHand.value() : null);
    /** The books at home, the nearest due day first, with their days and their renewal in words. */
    protected readonly loans = computed(() => {
        const day = this.day();

        return (this.holdings()?.loans ?? []).map((loan) => {
            const refusal = loan.renewal.refusal;
            // the late book itself is to be brought back, the others say that the reader has one
            const why = refusal === 'reader-overdue' && loan.overdueDays ? 'loan-overdue' : refusal;

            return {
                ...loan,
                issuedOn: day(loan.issuedAt),
                dueOn: day(loan.dueDate),
                newDueOn: loan.renewal.newDueDate ? wholeDay(day(loan.renewal.newDueDate)) : '',
                why: why ? reasonKey('RENEWAL.WHY', why) : null,
            };
        });
    });

    /** The loan that is being renewed. Only one at a time: the line above the books has room for one answer. */
    protected readonly renewing = signal<number | null>(null);
    /** How the last renewal ended; it stays until the next action. */
    private readonly renewed = signal<Outcome | null>(null);
    protected readonly renewedOutcome = this.renewed.asReadonly();
    /** What went wrong with the last renewal. */
    protected readonly problem = signal<Problem | null>(null);

    protected readonly pending = readerReservationsResource(this.number);
    protected readonly held = computed(() => this.pending.hasValue() ? this.pending.value() : null);
    /** The open reservations: a copy set aside has its number and last day, one that waits has its place. */
    protected readonly reservations = computed(() => {
        const day = this.day();

        return (this.held()?.reservations ?? []).map((reservation) => ({
            ...reservation,
            until: reservation.readyUntil ? wholeDay(day(reservation.readyUntil)) : '',
            reservedDay: wholeDay(day(reservation.reservedOn)),
        }));
    });
    /** Why no new reservation can be made, in words. */
    protected readonly reserveWhy = computed(() => {
        const refusal = this.held()?.refusal;

        return refusal ? reasonKey('WHY', refusal) : null;
    });
    /** Why a copy that is set aside cannot be issued to this reader now: what the loans say of them. */
    protected readonly lendWhy = computed(() => {
        const refusal = this.holdings()?.refusal;

        return refusal ? reasonKey('WHY', refusal) : null;
    });
    /** How the last reservation or cancel ended; it stays until the next action. */
    private readonly done = signal<Outcome | null>(null);
    protected readonly reservationOutcome = this.done.asReadonly();

    protected readonly unblocking = signal(false);
    /** The key of why the reader could not be unblocked. */
    protected readonly message = signal<string | null>(null);

    /** Grey bars that stand for the page while the reader loads. */
    protected readonly bars = [1, 2, 3, 4, 5];

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        // the form is gone together with what had the focus, the way back takes it
        if (inject(Router).currentNavigation()?.extras.info === FROM_READER_FORM) {
            afterNextRender(() => this.backLink().nativeElement.focus());
        }

        // The library says "busy" only of a button it turns off, and an off button loses the focus: the one that was
        // pressed says it itself. After every render, since the library writes the attributes of its buttons by itself
        // and would take this one away.
        afterEveryRender(() => {
            const loanId = this.renewing();
            const root = this.host.nativeElement;

            root.querySelectorAll('[data-action="renew"] button[aria-busy]')
                .forEach((button) => button.removeAttribute('aria-busy'));

            if (loanId !== null) {
                root.querySelector(`[data-loan="${loanId}"] [data-action="renew"] button`)
                    ?.setAttribute('aria-busy', 'true');
            }
        });

        // after a renewal the focus goes back to the book, once the books are read again and it is known whether it can
        // be renewed once more
        afterRenderEffect(() => {
            this.loans();
            const loading = this.onHand.isLoading();

            if (this.refocus !== null && !loading) {
                const loan = this.refocus;
                this.refocus = null;
                this.focusRenew(loan);
            }
        });

        // the button that opened a window may be gone once the list is read again
        afterRenderEffect(() => {
            this.reservations();

            if (this.reserveDialog()?.visible() || this.cancelDialog()?.visible()) {
                return;
            }

            const focused = document.activeElement;
            // nothing has the focus, or something of the window that is going away
            const lost = !focused || focused === document.body || !!focused.closest('[role="dialog"]');

            if (this.opener && !this.opener.isConnected && lost) {
                this.opener = null;
                this.reservationsHeading()?.nativeElement.focus();
            }
        });
    }

    protected retry(): void {
        this.reader.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.backLink().nativeElement.focus();
    }

    protected retryLoans(): void {
        this.onHand.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.loansHeading()!.nativeElement.focus();
    }

    protected retryReservations(): void {
        this.pending.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.reservationsHeading()?.nativeElement.focus();
    }

    /** A block is asked about first, taking it away is not. */
    protected changeBlock(reader: ReaderDetails): void {
        this.message.set(null);

        if (reader.blocked) {
            this.unblock(reader);
        } else {
            // the window gives the focus back to what has it now, and not every browser gives it on a press
            this.focusBlockButton();
            this.blockDialog()!.open();
        }
    }

    private unblock({id, name}: ReaderDetails): void {
        if (this.unblocking()) {
            return;
        }

        this.unblocking.set(true);
        this.writes.setBlocked(id, false).subscribe({
            next: (reader) => {
                this.toast(this.translate.instant('PAGES.READER.UNBLOCK.DONE'));

                if (!this.destroyed) {
                    this.reader.set(reader);
                    this.rereadReservations();
                    this.settled();
                }
            },
            error: (error: unknown) => {
                const reason = writeFailureKey(error);

                // the card is gone, the message of the app says it
                if (this.destroyed) {
                    this.toast(this.translate.instant(reason), name, 'error');

                    return;
                }

                this.message.set(reason);
                this.rereadCard();
                this.settled();
            },
        });
    }

    protected renew(loan: Loan): void {
        if (this.renewing() !== null) {
            return;
        }

        this.renewing.set(loan.id);
        this.rereadsAtRenewal = this.rereads;
        this.renewed.set(null);
        this.problem.set(null);
        // the number is the one on the screen: a repeat after a lost answer carries it again, and costs no second renewal
        this.writes.renew(loan.id, loan.renewal.used).subscribe({
            next: (renewed) => this.renewDone(loan, renewed),
            error: (error: unknown) => this.renewFailed(loan, error),
        });
    }

    private renewDone(loan: Loan, renewed: Loan): void {
        const outcome: Outcome = {
            key: 'PAGES.READER.RENEWAL.DONE',
            params: {
                title: renewed.book.title,
                date: wholeDay(this.day()(renewed.dueDate)),
                remaining: renewed.renewal.remaining,
            },
        };

        // the card is gone, the message of the app says it
        if (this.destroyed) {
            this.toast(this.translate.instant(outcome.key, outcome.params));

            return;
        }

        this.renewed.set(outcome);
        this.renewing.set(null);
        this.reread(loan.id);
    }

    private renewFailed(loan: Loan, error: unknown): void {
        const type = problemType(error);
        const code = RENEW_REFUSALS.find((known) => type === `urn:library:problem:${known}`);
        const gone = error instanceof HttpErrorResponse && error.status === 404;
        // what the server said is what is true: the books are read again. No answer says nothing: the numbers stay, so
        // that the repeat names the same one
        const reason = code ? reasonKey('RENEWAL.WHY', code) : undefined;
        const key = this.failureKey(error);
        // the books were read again while the answer was awaited: the numbers on the screen are no longer the ones that
        // were sent, so a repeat would renew a second time. No promise is made, and the books are read once more
        const moved = key === 'PAGES.READER.RENEWAL.NO_ANSWER' && this.rereads !== this.rereadsAtRenewal;
        const problem: Problem = code ? {key: 'PAGES.READER.RENEWAL.NOT_RENEWED', reason}
            : gone ? {key: 'PAGES.READER.RENEWAL.GONE'}
                : {key: moved ? 'ERRORS.SAVE_NO_ANSWER' : key};

        if (this.destroyed) {
            this.toast(this.translate.instant(problem.key, {reason: reason ? this.translate.instant(reason) : ''}),
                this.shown()?.name, 'error');

            return;
        }

        this.problem.set(problem);
        this.renewing.set(null);

        if (code || gone || moved) {
            this.reread(loan.id);
        } else {
            // the pressed button was off while it waited, the focus must not be lost with it
            afterNextRender(() => this.focusRenew(loan.id), {injector: this.injector});
        }
    }

    private failureKey(error: unknown): string {
        const key = writeFailureKey(error);

        return key === 'ERRORS.SAVE_NO_ANSWER' ? 'PAGES.READER.RENEWAL.NO_ANSWER' : key;
    }

    /** The books are read again, and the focus goes to the book that was renewed. */
    protected reread(loanId: number): void {
        this.refocus = loanId;
        // what stops a reservation or a loan, such as an overdue book, comes from the same books
        this.readAgain();
    }

    /** The button of a book, and when it has none now, the heading of the books. */
    private focusRenew(loanId: number): void {
        const button = this.host.nativeElement
            .querySelector<HTMLElement>(`[data-loan="${loanId}"] [data-action="renew"] button`);

        (button ?? this.loansHeading()?.nativeElement)?.focus();
    }

    protected reserve(reader: ReaderDetails, event: Event): void {
        this.done.set(null);
        this.keepOpener(event);
        this.reserveDialog()!.forReader({id: reader.id, ticket: reader.ticket, name: reader.name});
    }

    /**
     * What the card shows of the reservations and of the books is read again: a refusal may have changed both. This is
     * not the reread that follows a renewal: what was said of the last renewal is no longer true of the books that are
     * read now. A lost answer asked to press again, since the same number would cost no second renewal, but the books
     * that are read now may already carry that renewal.
     */
    protected rereadReservations(): void {
        this.rereads++;
        this.problem.set(null);
        this.readAgain();
    }

    private readAgain(): void {
        this.pending.reload();
        this.onHand.reload();
        this.standing()?.reload();
    }

    /**
     * The reader is read again with the books and the reservations: a block or an unblock changes what may be done
     * with them, and why not.
     */
    protected rereadCard(): void {
        this.reader.reload();
        this.rereadReservations();
    }

    /** The reader is in the line or has a copy set aside, the button of the window is where the next one starts. */
    protected reserved(reservation: Reservation): void {
        this.done.set(reservedOutcome(reservation, this.day(), OUTCOME_WORDS));
        this.focus('[data-action="reserve"] button');
    }

    protected askCancel(reservation: Reservation, event: Event): void {
        this.done.set(null);
        this.keepOpener(event);
        this.cancelDialog()!.open(reservation);
    }

    /** The reservation is gone from its list, the outcome takes the focus: it says where the book goes. */
    protected cancelled(cancelled: CancelledReservation): void {
        this.done.set(cancelledOutcome(cancelled, this.day(), OUTCOME_WORDS));
        afterNextRender(() => this.reservationsOutcome()?.nativeElement.focus(), {injector: this.injector});
    }

    /** The window gives the focus back to what has it now, and not every browser gives it on a press. */
    private keepOpener(event: Event): void {
        this.opener = (event.target as HTMLElement).closest('button');
        this.opener?.focus();
    }

    /** After the render: what gets the focus may be new on the screen. */
    private focus(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
            {injector: this.injector});
    }

    private settled(): void {
        this.unblocking.set(false);
        // the button was off while it waited, the focus must not be lost with it
        afterNextRender(() => {
            if (!document.activeElement || document.activeElement === document.body) {
                this.focusBlockButton();
            }
        }, {injector: this.injector});
    }

    private focusBlockButton(): void {
        this.blockButton()?.nativeElement.querySelector('button')?.focus();
    }
}
