import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    Injector,
    linkedSignal,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent, PaginationComponent} from 'springest';

import {isStaff} from '@core/auth/staff';
import {moneyFormat, momentFormat} from '@features/fines';
import {BookCoverComponent, coverColor} from '@shared/ui/book-cover/book-cover.component';
import {PAGE_SIZE} from '@shared/api/page';
import {focusIsLeft} from '@shared/utils';
import {markBusy} from './busy-mark';
import {CancelDialogComponent} from './cancel-dialog.component';
import {MyFine, myFinesResource, MyLoan, MyReservation, RestrictionCode} from './my-library.api';
import {libraryDays, daysBetween} from './my-library.format';
import {sectionOf} from './my-library.section';
import {MyLibraryState, WriteResult} from './my-library.state';
import {codeKey, whyKey, WORDS} from './my-library.text';
import {ResultStripComponent} from './result-strip.component';

/** The words of a line and what goes into them. */
interface Say {
    key: string;
    params?: Record<string, string | number>;
    /** The key of a reason that goes into the words as `reason`: it is said in the language of the reader. */
    reason?: string;
}

/** What the banner at the top of the page says: about one thing, the first of those that fit. */
interface BannerView {
    kind: 'overdue' | 'due' | 'ready' | 'restricted' | 'invite';
    title: Say;
    lines: Say[];
    /** The renewal of the nearest book, when it can be renewed: one press. */
    renew: {loan: MyLoan; short: string; label: Say} | null;
    /** The way to the catalogue. */
    catalog: boolean;
}

/** One book at home, as the list writes it. */
interface LoanRow {
    loan: MyLoan;
    mark: Say & {tone: 'good' | 'soon' | 'late'};
    due: Say;
    renewTo: string | null;
    /** The key of the reason a renewal cannot be made, when there is none to press. */
    why: string | null;
}

/** One reservation, as the list writes it. */
interface ReservationRow {
    reservation: MyReservation;
    /** The key of the reason the book is not handed out now; only of a reservation that is ready. */
    heldWhy: string | null;
}

/** One unpaid fine, as the list writes it. */
interface FineRow {
    fine: MyFine;
    title: Say;
    detail: Say;
}

/** The days a book is "soon due": the mark of the days left turns warm. */
const SOON_DAYS = 3;

/** The restrictions the page of the reader says in its own lines; the banner and the debt say the other two. */
const RESTRICTION_LINES: RestrictionCode[] = ['reader-blocked', 'reader-inactive', 'reader-temporarily-blocked'];

/** The page of the reader: the books at home, the reservations, the fines. */
@Component({
    selector: 'app-my-library',
    imports: [
        RouterLink,
        TranslatePipe,
        ButtonComponent,
        PaginationComponent,
        BookCoverComponent,
        ResultStripComponent,
        CancelDialogComponent,
    ],
    templateUrl: './my-library.component.html',
    styleUrls: ['../../shared/ui/_record.scss', './my-library.component.scss'],
    providers: [MyLibraryState],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MyLibraryComponent {
    protected readonly state = inject(MyLibraryState);
    private readonly injector = inject(Injector);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly bannerTitle = viewChild<ElementRef<HTMLElement>>('bannerTitle');
    private readonly loansHeading = viewChild<ElementRef<HTMLElement>>('loansHeading');
    private readonly reservationsHeading = viewChild<ElementRef<HTMLElement>>('reservationsHeading');
    private readonly finesHeading = viewChild<ElementRef<HTMLElement>>('finesHeading');
    private readonly strip = viewChild(ResultStripComponent);
    protected readonly cancelDialog = viewChild.required(CancelDialogComponent);

    protected readonly days = libraryDays();
    protected readonly money = moneyFormat();
    protected readonly moment = momentFormat();
    protected readonly coverColor = coverColor;
    protected readonly pageSize = PAGE_SIZE;
    /** Grey bars that stand for what is loading. */
    protected readonly bars = [1, 2, 3];
    protected readonly loans = this.state.loans;
    protected readonly reservations = this.state.reservations;

    private readonly staff = isStaff();
    protected readonly finePage = signal(1);
    /** The unpaid fines, a page of them; they are read apart from the books, which say the debt and the restrictions. */
    protected readonly fines = sectionOf(myFinesResource(this.finePage, () => !this.staff()));

    /** The loan that is being renewed: its buttons say that they are busy. */
    protected readonly renewing = computed(() => {
        const busy = this.state.busy();

        return busy?.action === 'renew' ? busy.id : null;
    });
    /** Another write is on its way: the buttons of writes are off. */
    protected readonly otherBusy = computed(() => this.state.busy() !== null);

    /** The books in the order they were first seen: a renewal does not move a line until the page is opened again. */
    private readonly firstSeen = linkedSignal<MyLoan[] | undefined, MyLoan[]>({
        source: () => this.loans.data()?.loans,
        computation: (fresh, previous) => {
            if (!fresh) {
                return previous?.value ?? [];
            }

            if (!previous?.value.length) {
                return fresh;
            }

            const byId = new Map(fresh.map((loan) => [loan.id, loan]));
            const kept = previous.value.flatMap((loan) => byId.get(loan.id) ?? []);
            const known = new Set(kept.map(({id}) => id));

            return [...kept, ...fresh.filter(({id}) => !known.has(id))];
        },
    });

    protected readonly loanRows = computed<LoanRow[]>(() => {
        const day = this.days();

        return this.firstSeen().map((loan) => {
            const {renewal, dueDate, daysLeft, overdueDays} = loan;
            const renewable = !!renewal.newDueDate && !renewal.refusal && overdueDays === 0;
            const refusal = overdueDays > 0 ? 'loan-overdue' : renewal.refusal;

            return {
                loan,
                mark: this.markOf(daysLeft, overdueDays),
                due: {key: `${WORDS}.LOANS.${overdueDays > 0 ? 'WAS_DUE' : 'DUE'}`, params: {date: day.full(dueDate)}},
                renewTo: renewable && renewal.newDueDate ? day.short(renewal.newDueDate) : null,
                why: !renewable && refusal ? whyKey(refusal) : null,
            };
        });
    });

    protected readonly reservationRows = computed<ReservationRow[]>(() => {
        const refusal = this.state.holdBack();

        return (this.reservations.data()?.reservations ?? []).map((reservation) => ({
            reservation,
            heldWhy: reservation.status === 'READY' && refusal ? whyKey(refusal) : null,
        }));
    });

    /** Why a reader cannot reserve now: the restrictions, or the limit of reservations. */
    protected readonly reserveRefusal = computed(() => this.reservations.data()?.refusal ?? null);

    /** The banner: nothing before the books are read, and, for a reader without books, before the reservations are. */
    protected readonly banner = computed<BannerView | null>(() => {
        const read = this.loans.data();

        if (!read) {
            return null;
        }

        const day = this.days();
        const overdue = read.loans.filter(({overdueDays}) => overdueDays > 0);
        const say = (key: string, params?: Say['params']): Say => ({key: `${WORDS}.BANNER.${key}`, params});

        if (overdue.length > 1) {
            return {
                kind: 'overdue',
                title: say('OVERDUE_MANY', {count: overdue.length}),
                lines: [say('OVERDUE_MANY_TEXT')],
                renew: null,
                catalog: false,
            };
        }

        if (overdue.length === 1) {
            const [loan] = overdue;
            const late = loan.overdueDays;

            return {
                kind: 'overdue',
                title: say('OVERDUE_ONE', {title: loan.book.title, date: day.long(loan.dueDate)}),
                lines: [say(late === 1 ? 'LATE_ONE' : 'LATE_MANY', {days: late}), say('OVERDUE_ONE_TEXT')],
                renew: null,
                catalog: false,
            };
        }

        const [next] = read.loans;

        if (next) {
            return this.dueBanner(next);
        }

        if (this.reservations.loading()) {
            return null;
        }

        const ready = this.reservations.data()?.reservations.find(({status, readyUntil}) => status === 'READY' && readyUntil);

        if (ready?.readyUntil && !this.state.holdBack()) {
            return {
                kind: 'ready',
                title: say('READY', {title: ready.book.title, date: day.weekday(ready.readyUntil)}),
                lines: [say('READY_TEXT')],
                renew: null,
                catalog: false,
            };
        }

        const code = [read.refusal, this.reserveRefusal()]
            .find((refusal) => refusal && refusal !== 'reader-limit' && refusal !== 'reservation-limit');

        if (code) {
            const until = read.standing.restrictions.find((restriction) => restriction.code === code)?.until;
            const amount = this.money()(read.standing.outstandingAmount);

            return {
                kind: 'restricted',
                title: say('RESTRICTED'),
                lines: [{
                    key: codeKey('BANNER.RESTRICTED_TEXT', code),
                    params: {amount, date: until ? this.moment()(until, read.standing.timezone) : ''},
                }],
                renew: null,
                catalog: true,
            };
        }

        const limited = this.reserveRefusal() === 'reservation-limit';

        return {
            kind: 'invite',
            title: say('INVITE'),
            lines: [say(limited ? 'INVITE_LIMIT_TEXT' : 'INVITE_TEXT', {max: read.maxLoans})],
            renew: null,
            catalog: true,
        };
    });

    /** The page the pager marks: the one that was pressed while it is read, then the one the server gave. */
    protected readonly markedFinePage = computed(() =>
        this.fines.reading() ? this.finePage() : this.fines.data()?.page ?? this.finePage());

    /** The fines come with the restrictions and the debt that the books tell; any may be missing. */
    private readonly owedNow = computed(() => {
        const standing = this.loans.data()?.standing;
        const debt = standing && standing.outstandingAmount !== '0.00' ? standing.outstandingAmount : null;
        const restrictions = (standing?.restrictions ?? []).filter(({code}) => RESTRICTION_LINES.includes(code));
        const fines = this.fines.data();

        return {
            // the books and the fines are both read, or have failed, before the section shows: it does not grow later
            waiting: this.loans.loading() || this.fines.loading(),
            wanted: !!fines?.total || !!debt || restrictions.length > 0 || (this.fines.failed() && this.loans.failed()),
            debt,
            restrictions,
            timezone: standing?.timezone ?? '',
        };
    });
    /** Once shown, the section stays while the books or the fines are read again: its heading may hold the focus. */
    private readonly owedShown = linkedSignal<{waiting: boolean; wanted: boolean}, boolean>({
        source: () => ({waiting: this.owedNow().waiting, wanted: this.owedNow().wanted}),
        computation: ({waiting, wanted}, previous) => waiting ? previous?.value ?? false : wanted,
    });
    protected readonly owed = computed(() => ({...this.owedNow(), visible: this.owedShown()}));

    protected readonly fineRows = computed<FineRow[]>(() => {
        const day = this.days();
        const money = this.money();

        return (this.fines.data()?.items ?? []).map((fine): FineRow => {
            const date = day.full(fine.assessedOn);
            const paid = fine.paidAmount !== '0.00';

            return {
                fine,
                title: {key: `${WORDS}.FINES.${fine.type === 'LOST' ? 'LOST' : 'DAMAGE'}`, params: {title: fine.bookTitle}},
                detail: paid
                    ? {key: `${WORDS}.FINES.DETAIL_PAID`, params: {date, paid: money(fine.paidAmount), amount: money(fine.amount)}}
                    : {key: `${WORDS}.FINES.DETAIL`, params: {date}},
            };
        });
    });

    /** The key of the words that say a restriction of the reader. */
    protected readonly restrictionKey = (code: RestrictionCode): string => codeKey('FINES.RESTRICTION', code);

    constructor() {
        // the section of the fines may go while its heading holds the focus (a retry put it there): the heading of the
        // books is the next one on the page. The effect runs before the page is drawn again, so the heading is still there.
        let finesShown = false;

        effect(() => {
            const shown = this.owed().visible;

            untracked(() => {
                const heading = this.finesHeading()?.nativeElement;

                if (finesShown && !shown && heading && document.activeElement === heading) {
                    this.loansHeading()?.nativeElement.focus();
                }

                finesShown = shown;
            });
        });

        markBusy(() => {
            const id = this.renewing();

            return id === null ? null : `[data-write="renew-${id}"] button`;
        });

        // a cancel that was made closes its window, and the result is told in the strip, where the focus goes
        this.state.finished$.pipe(takeUntilDestroyed()).subscribe(({action, outcome}) => {
            if (action === 'cancel' && outcome.kind === 'done') {
                // the pressed button is in the window that goes away
                afterNextRender(() => {
                    if (focusIsLeft('[role="dialog"]')) {
                        this.strip()?.focus();
                    }
                }, {injector: this.injector});
            }
        });
    }

    /** `from` is where the button stood: the line or the banner, which takes the focus back by its own title. */
    protected async renew(loan: MyLoan, from: 'row' | 'banner'): Promise<void> {
        const result = await this.state.renew(loan);

        if (result) {
            afterNextRender(() => this.focusAfterRenew(loan, from, result), {injector: this.injector});
        }
    }

    // the button of a retry is gone as soon as the read starts: the heading of its section takes the focus
    protected retryLoans(): void {
        this.state.reloadLoans();
        this.loansHeading()?.nativeElement.focus();
    }

    protected retryReservations(): void {
        this.state.reloadReservations();
        this.reservationsHeading()?.nativeElement.focus();
    }

    protected retryFines(): void {
        this.fines.reload();
        this.finesHeading()?.nativeElement.focus();
    }

    protected askCancel(reservation: MyReservation, event: Event): void {
        const opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;

        this.cancelDialog().open(reservation, opener);
    }

    protected choosePage({first = 0}: {first?: number}): void {
        this.finePage.set(first / PAGE_SIZE + 1);
    }

    private markOf(daysLeft: number, overdueDays: number): LoanRow['mark'] {
        const key = (name: string): string => `${WORDS}.LOANS.${name}`;

        if (overdueDays > 0) {
            return {key: key(overdueDays === 1 ? 'LATE_ONE' : 'LATE_MANY'), params: {days: overdueDays}, tone: 'late'};
        }

        if (daysLeft <= 0) {
            return {key: key('TODAY'), tone: 'soon'};
        }

        return {
            key: key(daysLeft === 1 ? 'LEFT_ONE' : 'LEFT_MANY'),
            params: {days: daysLeft},
            tone: daysLeft <= SOON_DAYS ? 'soon' : 'good',
        };
    }

    private dueBanner(loan: MyLoan): BannerView {
        const day = this.days();
        const say = (key: string, params?: Say['params']): Say => ({key: `${WORDS}.BANNER.${key}`, params});
        const {renewal, daysLeft, overdueDays} = loan;
        const left = daysLeft <= 0
            ? say('TODAY')
            : say(daysLeft === 1 ? 'LEFT_ONE' : 'LEFT_MANY', {days: daysLeft});
        const renewable = !!renewal.newDueDate && !renewal.refusal && overdueDays === 0;
        const reason = renewal.refusal ? whyKey(renewal.refusal) : null;
        const extra = renewal.newDueDate ? daysBetween(loan.dueDate, renewal.newDueDate) : 0;

        return {
            kind: 'due',
            title: daysLeft <= 0
                ? say('DUE_TODAY', {title: loan.book.title})
                : say('DUE', {title: loan.book.title, date: day.weekday(loan.dueDate)}),
            lines: [
                left,
                ...(renewable ? [say(extra === 1 ? 'CAN_RENEW_ONE' : 'CAN_RENEW_MANY', {days: extra})] : []),
                ...(!renewable && reason ? [{key: `${WORDS}.LOANS.NOT_RENEWABLE`, reason}] : []),
            ],
            renew: renewable && renewal.newDueDate ? {
                loan,
                short: day.short(renewal.newDueDate),
                label: {key: `${WORDS}.LOANS.RENEW_LABEL`, params: {title: loan.book.title, date: day.short(renewal.newDueDate)}},
            } : null,
            catalog: false,
        };
    }

    /**
     * The focus goes where the reader was reading: the title of the line, the title of the banner, or the strip. A reader
     * who has gone on to another link or button keeps the focus there.
     */
    private focusAfterRenew(loan: MyLoan, from: 'row' | 'banner', {outcome}: WriteResult): void {
        if (!focusIsLeft(`[data-write="renew-${loan.id}"]`)) {
            return;
        }

        // the line is gone with the book: the strip tells it
        if (outcome.kind === 'gone') {
            this.strip()?.focus();

            return;
        }

        // an answer that did not come leaves the button where it is: the repeat is pressed there
        if (outcome.kind === 'no-answer' || outcome.kind === 'failed') {
            return;
        }

        const title = from === 'banner'
            ? this.bannerTitle()?.nativeElement
            : this.host.nativeElement.querySelector<HTMLElement>(`[data-loan-title="${loan.id}"]`);

        title?.focus({preventScroll: true});
    }
}
