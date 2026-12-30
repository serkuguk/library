import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

import {markBusy} from './busy-mark';
import {libraryDays} from './my-library.format';
import {MyLibraryState} from './my-library.state';
import {whyKey} from './my-library.text';

/** Where a book stands for the reader, which is what the block says. */
type View =
    /** The lists of the reader are on their way: the place stays empty. */
    | {kind: 'pending'}
    /** Nothing to do and nothing to say: the book has no copies. */
    | {kind: 'none'}
    /** The reader may not reserve now: the reason, in words. */
    | {kind: 'banned'; why: string}
    | {kind: 'held'; until: string}
    | {kind: 'ready'; until: string; why: string | null}
    | {kind: 'queue'; place: number}
    | {kind: 'reserve'; free: boolean};

/**
 * What the reader may do with a book, or what the reader already has of it: a button to reserve it, the book at home,
 * a copy set aside, a place in the line. Put where the page of books lists a book (`layout="row"`) and on the page of a
 * book (`layout="page"`). It takes `MyLibraryState` from the page that shows it and starts the write there: the page says
 * how it ended in the strip of results, and reads its own books again on `finished$`.
 */
@Component({
    selector: 'app-reserve-block',
    imports: [RouterLink, TranslatePipe, ButtonComponent],
    host: {'[class.empty]': 'empty()'},
    templateUrl: './reserve-block.component.html',
    styleUrls: ['../../shared/ui/_record.scss', './reserve-block.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReserveBlockComponent {
    private readonly state = inject(MyLibraryState);
    private readonly days = libraryDays();

    readonly bookId = input.required<number>();
    readonly title = input.required<string>();
    /** The copies of the book that are not written off; a book with none cannot be reserved. */
    readonly totalCopies = input.required<number>();
    /** The copies that are free now: with one the reservation is set aside, without it the reader waits in the line. */
    readonly availableCopies = input.required<number>();
    /** `row` is a line of a list of books, `page` the page of a book, which says more. */
    readonly layout = input<'row' | 'page'>('row');

    protected readonly view = computed<View>(() => {
        const {loans, reservations} = this.state;
        const day = this.days().full;
        const id = this.bookId();

        // what the lists say is not known yet: a button now could be a wrong one
        if (loans.loading() || reservations.loading()) {
            return {kind: 'pending'};
        }

        const held = loans.data()?.loans.find(({book}) => book.id === id);

        if (held) {
            return {kind: 'held', until: day(held.dueDate)};
        }

        const reserved = reservations.data()?.reservations.find(({book}) => book.id === id);

        if (reserved?.status === 'READY' && reserved.readyUntil) {
            const refusal = this.state.holdBack();

            return {kind: 'ready', until: day(reserved.readyUntil), why: refusal ? whyKey(refusal) : null};
        }

        if (reserved?.status === 'WAITING') {
            return {kind: 'queue', place: reserved.queuePlace ?? 0};
        }

        const refusal = reservations.data()?.refusal;

        if (refusal) {
            return {kind: 'banned', why: whyKey(refusal)};
        }

        return this.totalCopies() > 0 ? {kind: 'reserve', free: this.availableCopies() > 0} : {kind: 'none'};
    });

    /** There is nothing to say or do: the place takes no room, so that the gaps of the list or the page do not add up. */
    protected readonly empty = computed(() => {
        const {kind} = this.view();

        return kind === 'none' || (kind === 'banned' && this.layout() === 'row');
    });

    /** This book is being reserved. */
    protected readonly reserving = computed(() => {
        const busy = this.state.busy();

        return busy?.action === 'reserve' && busy.id === this.bookId();
    });
    /** Another write is on its way: the button is off. */
    protected readonly otherBusy = computed(() => this.state.busy() !== null && !this.reserving());
    protected readonly hintId = computed(() => `reserve-hint-${this.bookId()}`);

    constructor() {
        markBusy(() => this.reserving() ? `[data-write="reserve-${this.bookId()}"] button` : null);
    }

    protected reserve(): void {
        void this.state.reserve({id: this.bookId(), title: this.title()});
    }
}
