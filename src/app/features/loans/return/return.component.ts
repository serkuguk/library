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
} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {BasicInputComponent, ButtonComponent} from 'springest';

import {writeFailureKey} from '@shared/api/write';
import {unbroken} from '@shared/ui/write-dialog';
import {dayFormat} from '@shared/utils';
import {readerToast} from '../../readers/reader-toast';
import {lateFocus} from '../late-focus';
import {copyResource, inventoryNumberOf, loanWrites} from '../loans.api';

/** How many of the accepted books stay on the screen. */
const ACCEPTED_KEPT = 10;

/** A book that was taken back while the page is open. */
interface Accepted {
    id: number;
    title: string;
    number: string;
    name: string;
    overdueDays: number;
}

/**
 * Taking a book back: a copy is found by its number, then the same number entered once more accepts it. Made for a
 * scanner, the focus stays in the field.
 */
@Component({
    selector: 'app-return',
    imports: [RouterLink, TranslatePipe, BasicInputComponent, ButtonComponent],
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
    /** The words under the number. */
    protected readonly numberMessage = computed(() => {
        if (this.blank()) {
            return 'ERRORS.FIELD_REQUIRED';
        }

        if (this.unknownNumber()) {
            return 'PAGES.RETURN.NOT_FOUND';
        }

        const copy = this.lookup();

        return copy && !copy.loan ? 'PAGES.RETURN.NOT_LENT' : null;
    });
    protected readonly searchFailed = computed(() => !!this.found.error() && !this.unknownNumber());

    protected readonly days = computed(() => {
        const loan = this.loan();

        return loan ? {issued: this.day()(loan.issuedAt), due: this.day()(loan.dueDate)} : null;
    });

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
                };

                // the page is gone, the message of the app says it
                if (this.destroyed) {
                    this.toast(this.translate.instant('PAGES.RETURN.DONE',
                        {...done, number: unbroken(done.number)}));

                    return;
                }

                this.sending.set(false);
                this.done.set(done);
                this.accepted.update((list) =>
                    [done, ...list.filter(({id}) => id !== done.id)].slice(0, ACCEPTED_KEPT));
                this.asked.set(null);

                // a number typed while the answer was on its way stays
                if (inventoryNumberOf(this.typed()) === number) {
                    this.typed.set('');
                }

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
