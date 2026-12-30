import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {Params, Router, RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

import {isReader} from '@core/auth/reader';
import {isStaff} from '@core/auth/staff';
import {MyLibraryState, ReserveBlockComponent, ResultStripComponent} from '@pages/my-library';
import {rereader} from '@shared/api/reread';
import {BookCoverComponent, coverColor} from '@shared/ui/book-cover/book-cover.component';
import {categoryKey} from '@shared/models/book-category';
import {dayFormat, focusIsLeft, toRecordNumber, wholeDay} from '@shared/utils';
import {NumberedTextComponent} from '@shared/ui/numbered-text/numbered-text.component';
import {CancelReservationDialogComponent} from '../../reservations/cancel-dialog/cancel-reservation-dialog.component';
import {cancelledOutcome, Outcome, reservedOutcome} from '../../reservations/reservation-outcome';
import {CancelledReservation, Reservation} from '../../reservations/reservations.api';
import {ReserveDialogComponent} from '../../reservations/reserve-dialog/reserve-dialog.component';
import {BookDetails, bookReservationsResource, bookResource, LANGUAGES} from '../catalog.api';
import {FROM_BOOK_FORM} from '../catalog.navigation';
import {BookCopiesComponent} from './book-copies/book-copies.component';

/** A line of what is known about the book: a text of the book, or a key of a translation. */
interface Fact {
    label: string;
    key?: string;
    text?: string | number;
}

/** A text of the book, or nothing when the field holds none: empty, or only spaces. */
const written = (value: string | null): string | undefined => value?.trim() || undefined;

const factsOf = ({category, year, isbn, publisher, language}: BookDetails): Fact[] => {
    const code = written(language);

    return [
        {label: 'PAGES.CATALOG.COL.CATEGORY', key: category ? categoryKey(category) : undefined},
        {label: 'PAGES.CATALOG.COL.YEAR', text: year ?? undefined},
        {label: 'PAGES.CATALOG.COL.ISBN', text: written(isbn)},
        {label: 'PAGES.BOOK.PUBLISHER', text: written(publisher)},
        {
            label: 'PAGES.BOOK.LANGUAGE_LABEL',
            ...(code && (LANGUAGES as readonly string[]).includes(code)
                ? {key: `PAGES.BOOK.LANGUAGE.${code}`}
                : {text: code}),
        },
    ].filter((fact) => fact.key || fact.text !== undefined);
};

@Component({
    selector: 'app-book',
    imports: [
        RouterLink,
        TranslatePipe,
        ButtonComponent,
        BookCopiesComponent,
        ReserveDialogComponent,
        CancelReservationDialogComponent,
        NumberedTextComponent,
        BookCoverComponent,
        ReserveBlockComponent,
        ResultStripComponent,
    ],
    // the state of "my" books lives as long as the page: its block and its strip take it from here
    providers: [MyLibraryState],
    templateUrl: './book.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './book.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookComponent {
    private readonly injector = inject(Injector);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly backLink = viewChild.required<ElementRef<HTMLAnchorElement>>('backLink');
    private readonly reservationsHeading = viewChild<ElementRef<HTMLElement>>('reservationsHeading');
    private readonly strip = viewChild(ResultStripComponent);
    private readonly reserveDialog = viewChild(ReserveDialogComponent);
    private readonly cancelDialog = viewChild(CancelReservationDialogComponent);
    /** The button that has opened a window. */
    private opener: HTMLElement | null = null;

    /** The number of the book, bound by the router. */
    readonly id = input<string>();
    /** The search of the catalogue the book was opened from, only to go back to it. */
    readonly q = input<string>();
    readonly category = input<string>();
    readonly available = input<string>();
    readonly page = input<string>();

    private readonly number = computed(() => toRecordNumber(this.id()));
    protected readonly book = bookResource(this.number);
    /** The card is read again after a write, also when it is loading another book. */
    private readonly bookAgain = rereader(this.book);
    /** Only they are offered to change the book and its copies. */
    protected readonly staff = isStaff();
    /** Only they have a cover on the page, and what they have of the book: a button to reserve it, or the reservation. */
    protected readonly reader = isReader();
    protected readonly coverColor = coverColor;
    /** The card that was read last: it stays, with its open window, while a reread of it fails. */
    protected readonly shown = linkedSignal<{number: number | undefined; read: BookDetails | null}, BookDetails | null>({
        source: () => ({number: this.number(), read: this.book.hasValue() ? this.book.value() : null}),
        computation: ({number, read}, previous) =>
            read ?? (previous && previous.source.number === number ? previous.value : null),
    });
    /** A number the server refuses or does not know: asking again would not help. */
    protected readonly notFound = computed(() =>
        this.number() === undefined || this.book.statusCode() === 400 || this.book.statusCode() === 404);
    protected readonly facts = computed(() => {
        const book = this.shown();

        return book ? factsOf(book) : [];
    });
    /** The text of the description, or nothing when the book has none: empty, or only spaces. */
    protected readonly description = computed(() => written(this.shown()?.description ?? null));
    private readonly day = dayFormat();
    /** The open reservations of the book, for the staff only: whom the copies are set aside for, and the line. */
    protected readonly queue = bookReservationsResource(this.number, this.staff);
    protected readonly reservations = computed(() => (this.queue.hasValue() ? this.queue.value() : null)?.map(
        (reservation) => ({
            ...reservation,
            until: reservation.readyUntil ? wholeDay(this.day()(reservation.readyUntil)) : '',
            reservedDay: wholeDay(this.day()(reservation.reservedOn)),
        })) ?? null);
    /** How the last reservation or cancel ended; it stays until the next action. */
    private readonly done = signal<Outcome | null>(null);
    protected readonly outcome = this.done.asReadonly();
    protected readonly backParams = computed<Params>(() => ({
        q: this.q(),
        category: this.category(),
        available: this.available(),
        page: this.page(),
    }));

    /** Grey bars that stand for the page while the book loads. */
    protected readonly bars = [1, 2, 3, 4, 5];

    constructor() {
        const destroyRef = inject(DestroyRef);
        let watching = false;

        // the state of "my" books is made when a reader is there: for the staff nothing is read, nor for an unknown role
        effect(() => {
            if (this.reader() && !watching) {
                watching = true;
                untracked(() => this.watch(this.injector.get(MyLibraryState), destroyRef));
            }
        });

        // the form is gone together with what had the focus, the way back takes it
        if (inject(Router).currentNavigation()?.extras.info === FROM_BOOK_FORM) {
            afterNextRender(() => this.backLink().nativeElement.focus());
        }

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

    /**
     * Whatever a reservation came to, the card is read again, and the strip that says it takes the focus, unless the
     * reader has gone on to something else meanwhile.
     */
    private watch(state: MyLibraryState, destroyRef: DestroyRef): void {
        state.finished$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
            this.bookAgain.reread();
            afterNextRender(() => {
                if (focusIsLeft('[data-write^="reserve-"]')) {
                    this.strip()?.focus();
                }
            }, {injector: this.injector});
        });
    }

    protected retry(): void {
        this.book.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.backLink().nativeElement.focus();
    }

    protected retryReservations(): void {
        this.queue.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.reservationsHeading()?.nativeElement.focus();
    }

    /** What the copies show and what the line holds go together: a change of one is read in both. */
    protected reread(): void {
        this.book.reload();
        this.queue.reload();
    }

    protected reserve(book: BookDetails, event: Event): void {
        this.done.set(null);
        this.keepOpener(event);
        this.reserveDialog()!.forBook({id: book.id, title: book.title, availableCopies: book.availableCopies});
    }

    /** The reader is in the line or has a copy set aside, the button of the window is where the next one starts. */
    protected reserved(reservation: Reservation): void {
        this.done.set(reservedOutcome(reservation, this.day()));
        this.focus('[data-action="reserve"] button');
    }

    protected askCancel(reservation: Reservation, event: Event): void {
        this.done.set(null);
        this.keepOpener(event);
        this.cancelDialog()!.open(reservation);
    }

    /** The reservation is gone from its list, the outcome takes the focus: it says where the book goes. */
    protected cancelled(cancelled: CancelledReservation): void {
        this.done.set(cancelledOutcome(cancelled, this.day()));
        this.focus('.book__outcome');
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
}
