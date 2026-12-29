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
    linkedSignal,
    OnInit,
    signal,
    viewChild,
} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {BasicInputComponent, ButtonComponent} from 'springest';

import {writeFailureKey} from '@shared/api/write';
import {unbroken} from '@shared/ui/write-dialog';
import {dayFormat, wholeDay} from '@shared/utils';
import {readerToast} from '@shared/ui/reader-toast';
import {SetAside} from '../../reservations/reservations.api';
import {lateFocus} from '../late-focus';
import {copyResource, inventoryNumberOf, loanWrites} from '../loans.api';
import {AssessmentDialogComponent, AssessmentDone, moneyFormat, StandingComponent} from '../../fines';

/** How many of the accepted books stay on the screen. */
const ACCEPTED_KEPT = 10;

/** A book that was taken back while the page is open. */
interface Accepted {
    id: number;
    title: string;
    number: string;
    name: string;
    overdueDays: number;
    /** Whom the book goes to next: the copy is not put back on the shelf. */
    setAside?: SetAside;
}

/** The fine that the window of an assessment has just written down. */
interface Assessed {
    lost: boolean;
    title: string;
    number: string;
    name: string;
    amount: string;
}

/** The words under the number: a key and what goes into it. */
interface Message {
    key: string;
    params?: Record<string, string>;
}

/**
 * Taking a book back: a copy is found by its number, then the same number entered once more accepts it. Made for a
 * scanner, the focus stays in the field.
 */
@Component({
    selector: 'app-return',
    imports: [RouterLink, TranslatePipe, BasicInputComponent, ButtonComponent, AssessmentDialogComponent, StandingComponent],
    templateUrl: './return.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './return.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReturnComponent implements OnInit {
    private readonly translate = inject(TranslateService);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = loanWrites();
    private readonly toast = readerToast();
    private readonly day = dayFormat();
    private readonly turn = lateFocus();
    private destroyed = false;
    protected readonly assessmentDialog = viewChild(AssessmentDialogComponent);
    private readonly standing = viewChild(StandingComponent);
    /** The reader of the last book that was taken back or lost: their standing is shown. */
    protected readonly standingReader = signal<{id: number; name: string} | undefined>(undefined);
    /** It stays until the next search. */
    protected readonly assessed = signal<Assessed | null>(null);
    protected readonly money = moneyFormat();

    /** The text of the number field. */
    protected readonly typed = signal('');
    /** The number that was searched for. */
    private readonly asked = signal<string | null>(null);
    protected readonly found = copyResource(this.asked);
    /** An action found the number field empty; the next text takes this back. */
    private readonly blank = linkedSignal({
        source: () => inventoryNumberOf(this.typed()),
        computation: () => false,
    });

    protected readonly sending = signal(false);
    /** The key of why the last return was not made. */
    protected readonly failure = signal<string | null>(null);
    /** The newest first. */
    protected readonly accepted = signal<Accepted[]>([]);
    /** The one that has just been accepted, until the next search. */
    protected readonly done = signal<Accepted | null>(null);

    protected readonly lookup = computed(() => this.found.hasValue() ? this.found.value() : null);
    protected readonly loan = computed(() => this.lookup()?.loan ?? null);
    /** No copy has this number. */
    private readonly unknownNumber = computed(() =>
        this.found.statusCode() === 400 || this.found.statusCode() === 404);
    /** The words under the number. A copy that is not lent may be waiting for a reader: then they say for whom. */
    protected readonly numberMessage = computed<Message | null>(() => {
        if (this.blank()) {
            return {key: 'ERRORS.FIELD_REQUIRED'};
        }

        if (this.unknownNumber()) {
            return {key: 'PAGES.RETURN.NOT_FOUND'};
        }

        const copy = this.lookup();

        if (!copy || copy.loan) {
            return null;
        }

        const held = copy.status === 'RESERVED' ? copy.setAside : undefined;

        return held
            ? {
                key: 'PAGES.RETURN.HELD',
                params: {name: held.reader.name, ticket: held.reader.ticket, date: wholeDay(this.day()(held.readyUntil))},
            }
            : {key: 'PAGES.RETURN.NOT_LENT'};
    });
    protected readonly searchFailed = computed(() => !!this.found.error() && !this.unknownNumber());

    protected readonly days = computed(() => {
        const loan = this.loan();

        return loan ? {issued: this.day()(loan.issuedAt), due: this.day()(loan.dueDate)} : null;
    });

    /** For whom the book that has just been accepted is to be set aside: the most important thing on the screen. */
    protected readonly hold = computed(() => {
        const done = this.done();

        return done?.setAside && {...done, name: done.setAside.reader.name, ticket: done.setAside.reader.ticket,
            date: wholeDay(this.day()(done.setAside.readyUntil))};
    });
    protected readonly acceptedRows = computed(() => this.accepted().map((book) => ({
        ...book,
        holdDate: book.setAside && wholeDay(this.day()(book.setAside.readyUntil)),
    })));

    /** Grey bars that stand for what is loading. */
    protected readonly bars = [1, 2, 3];

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);
    }

    ngOnInit(): void {
        this.focusNumber();
    }

    /** Enter and the button accept the book that is on the screen; another number is searched for. */
    protected submit(event?: Event): void {
        // a key held down must not search and accept in one go
        if ((event as KeyboardEvent | undefined)?.repeat) {
            return;
        }

        this.turn.click(event);

        if (this.sending()) {
            this.turn.enter();

            return;
        }

        if (inventoryNumberOf(this.typed()) !== this.asked()) {
            this.search();
        } else if (!this.found.isLoading()) {
            if (this.loan()) {
                this.accept();
            } else {
                this.search();
            }
        }
    }

    protected search(): void {
        const number = inventoryNumberOf(this.typed());

        if (this.sending()) {
            return;
        }

        if (!number) {
            this.blank.set(true);
            this.focusNumber();

            return;
        }

        this.failure.set(null);
        this.done.set(null);
        this.assessed.set(null);
        // the standing is of the reader of the book before
        this.standingReader.set(undefined);

        if (number === this.asked()) {
            this.found.reload();
        } else {
            this.asked.set(number);
        }

        // the number stays selected, so that the next one is typed over it
        this.focusNumber();
    }

    protected retry(): void {
        this.found.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.focusNumber();
    }

    private accept(): void {
        const loan = this.loan();

        if (!loan) {
            return;
        }

        if (this.assessmentDialog()?.hasPending(loan.id)) {
            this.assessmentDialog()?.open(loan, false);
            return;
        }

        const number = loan.inventoryNumber;

        this.turn.start();
        this.sending.set(true);
        this.failure.set(null);
        this.writes.return(loan.id).subscribe({
            next: (returned) => {
                const done: Accepted = {
                    id: returned.id,
                    title: returned.book.title,
                    number: returned.inventoryNumber,
                    name: returned.reader.name,
                    overdueDays: returned.overdueDays,
                    setAside: returned.setAside,
                };

                // the page is gone, the message of the app says it, also for whom the book is to be set aside
                if (this.destroyed) {
                    const held = returned.setAside && `${this.translate.instant('PAGES.RETURN.HOLD.ITEM',
                        {name: returned.setAside.reader.name, date: wholeDay(this.day()(returned.setAside.readyUntil))})}.`;

                    this.toast([this.translate.instant('PAGES.RETURN.DONE',
                        {...done, number: unbroken(done.number)}), held].filter(Boolean).join(' '));

                    return;
                }

                this.sending.set(false);
                this.refreshStanding(returned.reader.id, returned.reader.name);
                this.take(done);
                this.asked.set(null);
                this.clearNumber(number);

                if (this.turn.allowed()) {
                    this.focusNumber();
                }
            },
            error: (error: unknown) => {
                const reason = this.reasonOf(error);

                if (this.destroyed) {
                    // there is no button left to press again
                    const words = reason === 'PAGES.RETURN.NO_ANSWER' ? 'ERRORS.SAVE_NO_ANSWER' : reason;
                    this.toast(this.translate.instant(words), loan.reader.name, 'error');

                    return;
                }

                this.sending.set(false);
                this.failure.set(reason);

                // the screen no longer shows what the library holds; without an answer nothing is known to be new
                if (error instanceof HttpErrorResponse && error.status === 404) {
                    this.found.reload();
                }

                if (this.turn.allowed()) {
                    this.focusNumber();
                }
            },
        });
    }

    /** The window has closed a loan: the book is taken back with a fine, or written down as lost. */
    protected assessmentDone({loan, lost, result}: AssessmentDone): void {
        const number = loan.inventoryNumber;
        const book = {title: loan.book.title, number, name: loan.reader.name};

        this.failure.set(null);
        this.refreshStanding(result.assessment.readerId, result.assessment.readerName);
        this.assessed.set({...book, lost, amount: result.assessment.amount});

        // a lost book has not come back
        if (!lost) {
            this.take({...book, id: loan.id, overdueDays: result.overdueDays ?? 0, setAside: result.setAside});
        }

        if (this.asked() === number) {
            this.asked.set(null);
        }

        this.clearNumber(number);
        this.focusNumber();
    }

    private refreshStanding(id: number, name: string): void {
        this.standingReader.set({id, name});
        this.standing()?.reload();
    }

    private take(book: Accepted): void {
        this.done.set(book);
        this.accepted.update((list) => [book, ...list.filter(({id}) => id !== book.id)].slice(0, ACCEPTED_KEPT));
    }

    /** A number typed while the answer was on its way stays. */
    private clearNumber(number: string): void {
        if (inventoryNumberOf(this.typed()) === number) {
            this.typed.set('');
        }
    }

    private reasonOf(error: unknown): string {
        if (error instanceof HttpErrorResponse && error.status === 404) {
            return 'PAGES.RETURN.GONE';
        }

        const failed = writeFailureKey(error);

        return failed === 'ERRORS.SAVE_NO_ANSWER' ? 'PAGES.RETURN.NO_ANSWER' : failed;
    }

    /** After the render, so that the field shows what it will hold. */
    private focusNumber(): void {
        afterNextRender(() => {
            const field = this.host.nativeElement.querySelector<HTMLInputElement>('[data-field="number"] input');
            field?.focus();
            field?.select();
        }, {injector: this.injector});
    }
}
