import {HttpErrorResponse} from '@angular/common/http';
import {
    afterNextRender,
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
    OnInit,
    signal,
    untracked,
} from '@angular/core';
import {Router} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {BasicInputComponent, ButtonComponent} from 'springest';

import {problemType, writeFailureKey} from '@shared/api/write';
import {unbroken} from '@shared/ui/write-dialog';
import {dayFormat, toRecordNumber, wholeDay} from '@shared/utils';
import {readerLoansResource, readerResource, readersResource, ReaderSummary} from '../../readers/readers.api';
import {readerToast} from '@shared/ui/reader-toast';
import {NumberedTextComponent} from '@shared/ui/numbered-text/numbered-text.component';
import {FreedCopy} from '../../reservations/reservations.api';
import {lateFocus} from '../late-focus';
import {
    COPY_REFUSALS,
    copyResource,
    inventoryNumberOf,
    ISSUE_REFUSALS,
    IssueRefusal,
    loanWrites,
} from '../loans.api';

/** How long the typing of a name must rest before the readers are asked for. */
const TYPING_PAUSE = 300;

/** The words for a refusal of a loan. */
const refusalKey = (refusal: IssueRefusal): string =>
    `PAGES.ISSUE.REFUSAL.${refusal.replace(/-/g, '_').toUpperCase()}`;

/** The action the user has finished, whose answer decides where the focus goes. */
type Landing = 'copy' | 'reader';

/** A reader who is chosen: from the search, or named by the copy that is set aside for them. */
type ChosenReader = Pick<ReaderSummary, 'id' | 'ticket' | 'name'>;

/** What the message of a finished loan says: the loan, and what became of the copy the reader no longer waits for. */
interface Issued {
    title: string;
    number: string;
    name: string;
    dueDate: string;
    freed?: FreedCopy;
}

/** The words for what became of the copy that was set aside for the reader, by what it is now. */
const freedKey = (freed: FreedCopy): string => freed.setAside ? 'PAGES.ISSUE.FREED_NEXT' : 'PAGES.ISSUE.FREED_SHELF';

/**
 * Lending a book: a copy is found by its number, a reader by name or ticket, then it is given. Nothing about the
 * reader is written into the address.
 */
@Component({
    selector: 'app-issue',
    imports: [TranslatePipe, BasicInputComponent, ButtonComponent, NumberedTextComponent],
    templateUrl: './issue.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './issue.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {'(keydown.enter)': 'holdBack($event)'},
})
export class IssueComponent implements OnInit {
    private readonly translate = inject(TranslateService);
    private readonly router = inject(Router);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = loanWrites();
    private readonly toast = readerToast();
    private readonly day = dayFormat();
    private readonly turn = lateFocus();
    private typing?: ReturnType<typeof setTimeout>;
    private destroyed = false;
    /**
     * The number and the reader of the address are a pair until the page has shown it: another number found before
     * that takes the reader away, which no one chose. The number of the pair.
     */
    private pair: string | null = null;

    /** The inventory number to start with, from the address. */
    readonly copy = input<string>();
    /** The number of the reader to start with, from the address. */
    readonly reader = input<string>();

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

    protected readonly readerId = signal<number | undefined>(undefined);
    /** The reader chosen from the search; one named by the address is read from the server instead. */
    private readonly picked = signal<ChosenReader | null>(null);
    protected readonly card = readerResource(() => this.picked() ? undefined : this.readerId());
    protected readonly onHand = readerLoansResource(this.readerId);

    /** The text of the reader search, and the one that was asked for. */
    protected readonly readerText = signal('');
    protected readonly readerAsked = signal('');
    protected readonly matches = readersResource(() => this.readerAsked()
        ? {q: this.readerAsked(), blocked: null, page: 1}
        : undefined);

    protected readonly sending = signal(false);
    /** The key of why the last loan was not made. */
    private readonly failure = signal<string | null>(null);
    private readonly issued = signal<Issued | null>(null);
    private readonly landing = signal<Landing | null>(null);

    protected readonly lookup = computed(() => this.found.hasValue() ? this.found.value() : null);
    /** No copy has this number. */
    protected readonly unknownNumber = computed(() =>
        this.found.statusCode() === 400 || this.found.statusCode() === 404);

    protected readonly chosen = computed(() =>
        this.picked() ?? (this.card.hasValue() ? this.card.value() : null));
    protected readonly holdings = computed(() => this.onHand.hasValue() ? this.onHand.value() : null);
    protected readonly readerGone = computed(() =>
        this.onHand.statusCode() === 404 || this.card.statusCode() === 404);
    protected readonly readerFailed = computed(() => !!(this.onHand.error() || this.card.error()));

    /** Whom the copy is set aside for, when it is, and the last day it waits. */
    protected readonly held = computed(() => {
        const copy = this.lookup();

        return copy?.status === 'RESERVED' ? copy.setAside ?? null : null;
    });
    protected readonly heldDay = computed(() => {
        const held = this.held();

        return held ? wholeDay(this.day()(held.readyUntil)) : '';
    });
    /** The copy is set aside for the reader on the screen, or for none who is on it yet. */
    private readonly heldForOther = computed(() => {
        const held = this.held();
        const reader = this.chosen();

        return !!held && !!reader && held.reader.id !== reader.id;
    });
    /** The copy that is set aside for someone else than the reader on the screen is offered to that one. */
    protected readonly canTakeHeld = computed(() => !!this.held() && (this.heldForOther() || !this.chosen()));

    /** Why this reader cannot take a book, known before anything is sent. */
    private readonly readerRefusal = computed(() => {
        const refusal = this.chosen() ? this.holdings()?.refusal : null;

        return refusal ? refusalKey(refusal) : null;
    });
    protected readonly refusedReader = computed(() => this.readerRefusal() !== null);
    /** The words where the button of the loan is. What is now known of the reader is newer than a failure. */
    protected readonly actionMessage = computed(() => this.readerRefusal() ?? this.failure());
    /** The words under the number, unless the same ones are said where the button is. */
    protected readonly copyMessage = computed(() => {
        if (this.blank()) {
            return 'ERRORS.FIELD_REQUIRED';
        }

        const key = this.unknownNumber() ? 'PAGES.ISSUE.NOT_FOUND' : this.copyRefusal();

        return key === this.actionMessage() ? null : key;
    });
    /**
     * The words for why the copy cannot be lent. One that is set aside is no refusal for the one it is set aside for,
     * and while nobody is chosen it only says for whom it waits.
     */
    private readonly copyRefusal = computed(() => {
        const copy = this.lookup();

        if (!copy) {
            return null;
        }

        if (this.held()) {
            return this.heldForOther() ? 'PAGES.ISSUE.REFUSAL.COPY_RESERVED_OTHER' : null;
        }

        const refusal = COPY_REFUSALS[copy.status];

        return refusal ? refusalKey(refusal) : null;
    });

    /** A copy that may be lent to the reader on the screen, and a reader who may take it, are both on the screen. */
    protected readonly ready = computed(() => {
        const copy = this.lookup();
        const lendable = copy?.status === 'AVAILABLE' || (!!this.held() && !this.heldForOther());

        return lendable && !!this.chosen() && this.holdings()?.refusal === null;
    });
    /** One of them is being read anew. */
    protected readonly rereading = computed(() => this.found.isLoading() || this.onHand.isLoading());
    protected readonly dueDay = computed(() => {
        const holdings = this.holdings();

        return holdings ? this.day()(holdings.nextDueDate) : '';
    });
    protected readonly done = computed(() => {
        const loan = this.issued();

        return loan && {
            ...loan,
            date: this.day()(loan.dueDate),
            freedNow: loan.freed && {
                key: freedKey(loan.freed),
                params: {
                    number: unbroken(loan.freed.inventoryNumber),
                    name: loan.freed.setAside?.reader.name ?? '',
                    ticket: loan.freed.setAside?.reader.ticket ?? '',
                    date: loan.freed.setAside ? wholeDay(this.day()(loan.freed.setAside.readyUntil)) : '',
                },
            },
        };
    });

    /** Grey bars that stand for what is loading. */
    protected readonly bars = [1, 2];

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            clearTimeout(this.typing);
        });

        effect(() => {
            const landing = this.landing();

            if (!landing || this.found.isLoading()
                || (landing === 'reader' && (this.onHand.isLoading() || this.card.isLoading()))) {
                return;
            }

            untracked(() => this.land(landing));
        });
    }

    ngOnInit(): void {
        const number = inventoryNumberOf(this.copy() ?? '');
        const reader = toRecordNumber(this.reader());

        this.readerId.set(reader);

        if (number) {
            this.typed.set(number);
            this.asked.set(number);
            this.pair = reader === undefined ? null : number;
            this.landing.set(reader === undefined ? 'copy' : 'reader');
        }

        // the number has the focus from the first moment, selected: a scan that comes while the page loads replaces the
        // number of the address and is searched for at once
        afterNextRender(() => {
            const field = this.numberField();

            if (field instanceof HTMLInputElement) {
                this.turn.start(field);
                field.focus();
                field.select();
            }
        }, {injector: this.injector});
    }

    /** Enter lends the copy that is on the screen; another number is searched for. */
    protected submitNumber(event: Event): void {
        // a key held down must not search and lend in one go
        if ((event as KeyboardEvent).repeat) {
            return;
        }

        if (this.sending()) {
            this.turn.enter();

            return;
        }

        const number = inventoryNumberOf(this.typed());

        if (number !== this.asked()) {
            this.search();
        } else if (!this.rereading()) {
            if (this.ready()) {
                this.issue();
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
        this.issued.set(null);
        this.landAfter('copy', this.numberField());

        if (number === this.asked()) {
            this.found.reload();
        } else {
            this.dropUnseenPair(number);
            this.asked.set(number);
        }

        // the number stays selected, so that the next one is typed over it
        this.focusNumber();
    }

    protected typeReader(text: string): void {
        // the field reports every released key, also one that changes nothing
        if (text === this.readerText()) {
            return;
        }

        this.readerText.set(text);
        clearTimeout(this.typing);
        this.typing = setTimeout(() => this.askReaders(), TYPING_PAUSE);
    }

    /** Enter takes the reader when the search has found exactly one. */
    protected submitReader(event: Event): void {
        if ((event as KeyboardEvent).repeat) {
            return;
        }

        if (this.readerText().trim() !== this.readerAsked()) {
            this.askReaders();
        } else if (this.matches.hasValue() && this.matches.value().total === 1) {
            this.pick(this.matches.value().items[0]);
        }
    }

    protected pick(reader: ChosenReader): void {
        if (this.sending()) {
            return;
        }

        clearTimeout(this.typing);
        this.pair = null;
        this.failure.set(null);
        this.issued.set(null);
        this.picked.set(reader);
        this.readerId.set(reader.id);
        this.readerText.set('');
        this.readerAsked.set('');
        // the search field goes away with the choice: the number takes the focus, so that a scan is not lost
        this.landAfter('reader', this.numberField());
        this.focusNumber();
    }

    protected changeReader(): void {
        if (this.sending()) {
            return;
        }

        this.pair = null;
        this.failure.set(null);
        this.picked.set(null);
        this.readerId.set(undefined);
        this.landing.set(null);
        this.focus('[data-field="reader"] input');
    }

    /** The reader the copy is set aside for is chosen; the number keeps the focus, a scan is not lost. */
    protected takeHeld(): void {
        const held = this.held();

        if (held) {
            this.pick(held.reader);
        }
    }

    /** Asks again about the copy and the reader, after a refusal known in advance. */
    protected recheck(): void {
        this.failure.set(null);
        this.landAfter('reader', this.numberField());
        this.reread();
        // the pressed button may go away, the focus must not be lost with it
        this.focusNumber();
    }

    protected retryCopy(): void {
        this.landAfter('copy', this.numberField());
        this.found.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.focusNumber();
    }

    protected retryMatches(): void {
        this.matches.reload();
        this.focus('[data-field="reader"] input');
    }

    protected retryReader(): void {
        this.landAfter('reader', this.numberField());
        this.onHand.reload();

        if (this.card.error()) {
            this.card.reload();
        }

        this.focusNumber();
    }

    protected issue(event?: Event): void {
        this.turn.click(event);

        // another number in the field is looked up, as Enter does; the copy on the screen is not lent
        if (inventoryNumberOf(this.typed()) !== this.asked()) {
            this.search();

            return;
        }

        const copy = this.lookup();
        const reader = this.chosen();

        if (!copy || !reader || !this.ready() || this.rereading() || this.sending()) {
            return;
        }

        const number = copy.inventoryNumber;

        this.turn.start();
        this.sending.set(true);
        this.failure.set(null);
        this.issued.set(null);
        this.writes.issue({inventoryNumber: number, copyVersion: copy.version, readerId: reader.id}).subscribe({
            next: (loan) => {
                const done: Issued = {
                    title: loan.book.title,
                    number: unbroken(loan.inventoryNumber),
                    name: loan.reader.name,
                    dueDate: loan.dueDate,
                    freed: loan.freedCopy,
                };

                // the page is gone, the message of the app says it, also what became of the copy that was set aside
                if (this.destroyed) {
                    this.toast(this.translate.instant('PAGES.ISSUE.DONE', {...done, date: this.day()(done.dueDate)})
                        + this.freedWords(done.freed));

                    return;
                }

                this.sending.set(false);
                this.issued.set(done);
                this.asked.set(null);

                // a number typed while the answer was on its way stays
                if (inventoryNumberOf(this.typed()) === number) {
                    this.typed.set('');
                }

                this.onHand.reload();
                this.forgetStart();

                if (this.turn.allowed()) {
                    this.focusNumber();
                    this.showDone();
                } else if (document.activeElement === this.numberField()) {
                    this.showDone();
                }
            },
            error: (error: unknown) => {
                const reason = this.reasonOf(error);

                if (this.destroyed) {
                    // there is no button left to press again
                    const words = reason === 'PAGES.ISSUE.NO_ANSWER' ? 'ERRORS.SAVE_NO_ANSWER' : reason;
                    this.toast(this.translate.instant(words), reader.name, 'error');

                    return;
                }

                this.sending.set(false);
                this.failure.set(reason);

                // the screen no longer shows what the library holds; without an answer nothing is known to be new
                if (error instanceof HttpErrorResponse && (error.status === 409 || error.status === 404)) {
                    this.landing.set('reader');
                    this.reread();
                } else if (this.turn.allowed()) {
                    this.focusNumber();
                }
            },
        });
    }

    /** Where the copy goes that the reader no longer waits for, as words that follow the message of the loan. */
    private freedWords(freed: FreedCopy | undefined): string {
        if (!freed) {
            return '';
        }

        return ' ' + this.translate.instant(freedKey(freed), {
            number: unbroken(freed.inventoryNumber),
            name: freed.setAside?.reader.name,
            ticket: freed.setAside?.reader.ticket,
            date: freed.setAside && wholeDay(this.day()(freed.setAside.readyUntil)),
        });
    }

    /** Another number than that of the pair is found before the pair was shown: the reader of the address goes. */
    private dropUnseenPair(number: string): void {
        if (this.pair !== null && number !== this.pair) {
            this.readerId.set(undefined);
            this.picked.set(null);
        }

        this.pair = null;
    }

    private reasonOf(error: unknown): string {
        const type = problemType(error);
        const refusal = ISSUE_REFUSALS.find((code) => type === `urn:library:problem:${code}`);

        if (refusal) {
            return refusalKey(refusal);
        }

        if (error instanceof HttpErrorResponse && error.status === 404) {
            return 'PAGES.ISSUE.GONE';
        }

        const failed = writeFailureKey(error);

        return failed === 'ERRORS.SAVE_NO_ANSWER' ? 'PAGES.ISSUE.NO_ANSWER' : failed;
    }

    private reread(): void {
        this.found.reload();
        this.onHand.reload();
        this.card.reload();
    }

    /** A key held down would press the button that has just got the focus, so its repeats press nothing. */
    protected holdBack(event: Event): void {
        if ((event as KeyboardEvent).repeat && event.target instanceof HTMLButtonElement) {
            event.preventDefault();
        }
    }

    private landAfter(landing: Landing, at?: Element | null): void {
        this.turn.start(at);
        this.landing.set(landing);
    }

    private askReaders(): void {
        clearTimeout(this.typing);
        this.readerAsked.set(this.readerText().trim());
    }

    /** The values the page was opened with are used up. */
    private forgetStart(): void {
        if (this.copy() !== undefined || this.reader() !== undefined) {
            void this.router.navigate([], {
                queryParams: {copy: null, reader: null},
                queryParamsHandling: 'merge',
                replaceUrl: true,
            });
        }
    }

    private land(landing: Landing): void {
        this.landing.set(null);
        // the pair is shown now: what is found next leaves the reader
        this.pair = null;

        if (!this.turn.allowed()) {
            return;
        }

        const copy = this.lookup();

        if (this.turn.waiting()) {
            this.focusNumber();
        } else if (landing === 'copy') {
            if (copy?.status === 'AVAILABLE' && this.readerId() === undefined) {
                this.focus('[data-field="reader"] input');
            } else {
                this.focusNumber();
            }
        } else if (this.readerFailed()) {
            this.focus('[data-action="change-reader"]');
        } else if (this.refusedReader()) {
            this.focus('[data-action="recheck"] button');
        } else {
            this.focusNumber();
        }
    }

    /** The number stays selected, so that the next one is typed over it. */
    private focusNumber(): void {
        this.focus('[data-field="number"] input');
    }

    private numberField(): Element | null {
        return this.host.nativeElement.querySelector('[data-field="number"] input');
    }

    /** A long message of a loan may begin above the screen, under the header: its start is brought into view. */
    private showDone(): void {
        afterNextRender(() => {
            this.host.nativeElement.querySelector('.issue__done')?.scrollIntoView({block: 'nearest'});
        }, {injector: this.injector});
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
