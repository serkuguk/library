import {HttpErrorResponse} from '@angular/common/http';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    Injector,
    output,
    signal,
} from '@angular/core';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {BasicInputComponent, ButtonComponent, DialogComponent} from 'springest';

import {problemType} from '@shared/api/write';
import {readerToast} from '@shared/ui/reader-toast';
import {writeDialog} from '@shared/ui/write-dialog';
import {dayFormat} from '@shared/utils';
import {reservedOutcome} from '../reservation-outcome';
import {
    RESERVE_REFUSALS,
    ReservableBook,
    ReservableReader,
    reservableBooks,
    reservableReaders,
    Reservation,
    ReservationReader,
    reservationWrites,
} from '../reservations.api';

/** How long the typing of a text must rest before the server is asked for what it finds. */
const TYPING_PAUSE = 300;

/** The book a reservation is made for, when the window is opened from the page of a book. */
export interface ReserveBook {
    id: number;
    title: string;
    /** Number of copies that are free now: the window says beforehand whether one is set aside or a line begins. */
    availableCopies: number;
}

/** A reader or a book of the search, as the list of the window shows it. */
interface Row {
    id: number;
    /** The name of a reader, the title of a book. */
    name: string;
    /** Of a reader. */
    ticket?: string;
    /** Of a book. */
    author?: string;
    copies?: {available: number; total: number};
    item: ReservableReader | ReservableBook;
}

/** What is already known of the reservation: one side is given, the other is searched for. */
type Target = {book: ReserveBook; reader?: never} | {reader: ReservationReader; book?: never};

/** The words for a refusal of a new reservation. */
const refusalKey = (code: string): string => `PAGES.RESERVATIONS.RESERVE.REFUSAL.${code.replace(/-/g, '_').toUpperCase()}`;

/**
 * The window that makes a reservation. Used by the page of a book, which gives the book and searches for the reader,
 * and by the card of a reader, which gives the reader and searches for the book. The page that opens it re-reads what
 * it shows on `changed` and says how it ended on `done`. Nothing that is typed leaves the window: it is no part of the
 * address of the page.
 */
@Component({
    selector: 'app-reserve-dialog',
    imports: [TranslatePipe, DialogComponent, BasicInputComponent, ButtonComponent],
    templateUrl: './reserve-dialog.component.html',
    styleUrls: ['../../../shared/ui/_write-dialog.scss', './reserve-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReserveDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = reservationWrites();
    private readonly day = dayFormat();
    private typing?: ReturnType<typeof setTimeout>;
    private destroyed = false;

    /** What the page shows is no longer what the library holds: a refusal, a lost answer or a success. */
    readonly changed = output<void>();
    /** The reservation was made; the page says how it ended. */
    readonly done = output<Reservation>();

    private readonly dialog = writeDialog(() => this.changed.emit());
    readonly visible = this.dialog.visible;
    protected readonly sending = this.dialog.sending;
    protected readonly message = this.dialog.message;

    protected readonly target = signal<Target | null>(null);
    /** The text of the search field, and the one that was asked for. */
    protected readonly typed = signal('');
    private readonly asked = signal('');
    protected readonly pickedReader = signal<ReservableReader | ReservationReader | null>(null);
    protected readonly pickedBook = signal<ReservableBook | ReserveBook | null>(null);
    /** The server has refused: there is nothing left but to close. */
    protected readonly refused = signal(false);

    protected readonly readers = reservableReaders(() => this.target()?.book ? this.asked() : '');
    protected readonly books = reservableBooks(() => this.target()?.reader ? this.asked() : '');

    /** The search finds what the window does not have yet: a reader for a book, a book for a reader. */
    protected readonly searchingReaders = computed(() => !!this.target()?.book);
    protected readonly matches = computed<{rows: Row[]; total: number} | null>(() => {
        if (this.searchingReaders()) {
            return this.readers.hasValue() ? {
                rows: this.readers.value().items.map((item) => ({id: item.id, name: item.name, ticket: item.ticket, item})),
                total: this.readers.value().total,
            } : null;
        }

        return this.books.hasValue() ? {
            rows: this.books.value().items.map((item) => ({
                id: item.id,
                name: item.title,
                author: item.author,
                copies: {available: item.availableCopies, total: item.totalCopies},
                item,
            })),
            total: this.books.value().total,
        } : null;
    });
    protected readonly searching = computed(() => (this.searchingReaders() ? this.readers : this.books).isLoading());
    protected readonly searchFailed = computed(() => !!(this.searchingReaders() ? this.readers : this.books).error());

    /** Both sides are known. */
    protected readonly chosen = computed(() => {
        const target = this.target();
        const reader = target?.reader ?? this.pickedReader();
        const book = target?.book ?? this.pickedBook();

        return reader && book ? {reader, book} : null;
    });
    /** What the picked side is called under the fixed one. */
    protected readonly picked = computed<{name: string; ticket?: string} | null>(() => {
        const reader = this.pickedReader();
        const book = this.pickedBook();

        return reader ? {name: reader.name, ticket: reader.ticket} : book ? {name: book.title} : null;
    });
    /** Beforehand: a copy is set aside at once, or the reader goes into the line. */
    protected readonly hint = computed(() => {
        const book = this.chosen()?.book;

        return book ? book.availableCopies > 0 ? 'PAGES.RESERVATIONS.RESERVE.HINT_SHELF'
            : 'PAGES.RESERVATIONS.RESERVE.HINT_QUEUE' : null;
    });

    /** Grey bars that stand for what is loading. */
    protected readonly bars = [1, 2];

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            clearTimeout(this.typing);
        });
    }

    /** From the page of a book. */
    forBook(book: ReserveBook): void {
        this.begin({book});
    }

    /** From the card of a reader. */
    forReader(reader: ReservationReader): void {
        this.begin({reader});
    }

    protected close(): void {
        this.dialog.close();
    }

    protected type(text: string): void {
        // the field reports every released key, also one that changes nothing
        if (text === this.typed()) {
            return;
        }

        this.typed.set(text);
        clearTimeout(this.typing);
        this.typing = setTimeout(() => this.ask(), TYPING_PAUSE);
    }

    /** Enter takes the one that was found, when the search has found exactly one. */
    protected submitSearch(event: Event): void {
        if ((event as KeyboardEvent).repeat) {
            return;
        }

        const found = this.matches();

        if (this.typed().trim() !== this.asked()) {
            this.ask();
        } else if (found?.total === 1) {
            this.pick(found.rows[0]);
        }
    }

    protected pick({item}: Row): void {
        if (this.sending()) {
            return;
        }

        clearTimeout(this.typing);

        if (this.searchingReaders()) {
            this.pickedReader.set(item as ReservableReader);
        } else {
            this.pickedBook.set(item as ReservableBook);
        }

        // the search field goes away with the choice: the button takes the focus, one more Enter reserves
        this.focus('[data-action="save"] button');
    }

    protected change(): void {
        if (this.sending()) {
            return;
        }

        this.pickedReader.set(null);
        this.pickedBook.set(null);
        // a refusal was about the one that is let go: it does not stand under the next
        this.refused.set(false);
        this.dialog.clearMessage();
        this.focus('[data-field="search"] input');
    }

    protected retry(): void {
        (this.searchingReaders() ? this.readers : this.books).reload();
        this.focus('[data-field="search"] input');
    }

    protected save(): void {
        const chosen = this.chosen();

        if (this.sending() || !chosen) {
            return;
        }

        this.dialog.send(
            this.writes.reserve(chosen.book.id, chosen.reader.id),
            (reservation) => this.made(reservation),
            (error) => {
                const refusal = this.refusal(error);

                // a refusal shows that the page may not be what the library holds: it is read again, under the words
                if (refusal) {
                    this.refused.set(true);
                    this.changed.emit();
                }

                // the pressed button was off while it waited, the focus must not be lost with it
                this.focus(refusal ? '[data-action="change"]' : '[data-action="save"] button');

                return refusal;
            },
            (reason, error) => this.toast(this.translate.instant(this.refusal(error) ?? reason),
                chosen.reader.name, 'error'),
        );
    }

    /** The page says how it ended; when it was left before the answer, the message of the app does. */
    private made(reservation: Reservation): void {
        if (!this.destroyed) {
            this.done.emit(reservation);

            return;
        }

        const outcome = reservedOutcome(reservation, this.day());

        this.toast(this.translate.instant(outcome.key, outcome.params), reservation.book.title);
    }

    private refusal(error: unknown): string | null {
        const type = problemType(error);
        const code = RESERVE_REFUSALS.find((known) => type === `urn:library:problem:${known}`);

        if (code) {
            return refusalKey(code);
        }

        return error instanceof HttpErrorResponse && error.status === 404 ? 'PAGES.RESERVATIONS.RESERVE.GONE' : null;
    }

    private begin(target: Target): void {
        clearTimeout(this.typing);
        this.target.set(target);
        this.typed.set('');
        this.asked.set('');
        this.pickedReader.set(null);
        this.pickedBook.set(null);
        this.refused.set(false);
        this.dialog.open();
        this.focus('[data-field="search"] input');
    }

    private ask(): void {
        clearTimeout(this.typing);
        this.asked.set(this.typed().trim());
    }

    /** After the render: what gets the focus may be new on the screen. */
    private focus(selector: string): void {
        afterNextRender(() => {
            const element = this.host.nativeElement.querySelector<HTMLElement>(selector);
            element?.focus();

            if (element instanceof HTMLInputElement) {
                element.select();
            }
        }, {injector: this.injector});
    }
}
