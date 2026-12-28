import {BreakpointObserver} from '@angular/cdk/layout';
import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    signal,
    viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {ButtonComponent, PaginationComponent, SegmentedControlComponent} from 'springest';

import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {dayFormat, toRecordNumber, wholeDay} from '@shared/utils';
import {NumberedTextComponent} from '@shared/ui/numbered-text/numbered-text.component';
import {CancelReservationDialogComponent} from './cancel-dialog/cancel-reservation-dialog.component';
import {cancelledOutcome} from './reservation-outcome';
import {
    CancelledReservation,
    Reservation,
    RESERVATION_LISTS,
    ReservationList,
    reservationsResource,
} from './reservations.api';

const PHONE = '(max-width: 768px)';

/** What the screen shows: the last answer of a list. */
interface Answer {
    status: ReservationList;
    page: PageResponse<Reservation>;
    /** Differs from one page to another. */
    asked: string;
}

/** The list of the address: another or no word is the first one. */
const listOf = (status: string | undefined): ReservationList =>
    RESERVATION_LISTS.find((list) => list === status?.toUpperCase()) ?? 'READY';

/**
 * The reservations of the library in three lists: the books set aside for a reader, those who wait for a book, and
 * the reservations that ran out the week before. The list and the page are kept in the address, nothing else: the name
 * of a person must not stay in the history of the browser.
 */
@Component({
    selector: 'app-reservations',
    imports: [
        RouterLink,
        TranslatePipe,
        ButtonComponent,
        PaginationComponent,
        SegmentedControlComponent,
        CancelReservationDialogComponent,
        NumberedTextComponent,
    ],
    templateUrl: './reservations.component.html',
    styleUrls: ['../../shared/ui/_record.scss', './reservations.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReservationsComponent {
    private readonly router = inject(Router);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly day = dayFormat();
    private readonly cancelDialog = viewChild.required(CancelReservationDialogComponent);
    private readonly listsField = viewChild.required(SegmentedControlComponent);
    /** The button that has opened the window. */
    private opener: HTMLElement | null = null;

    /** The list to show, from the address. */
    readonly status = input<string>();
    /** The page of the list, from 1, from the address. */
    readonly page = input<string>();

    protected readonly list = computed(() => listOf(this.status()));
    protected readonly pageNumber = computed(() => toRecordNumber(this.page()) || 1);

    protected readonly reservations = reservationsResource(() => ({status: this.list(), page: this.pageNumber()}));
    /** The previous answer of the list stays while the next page is on its way; an error and another list take it away. */
    protected readonly answer = linkedSignal<
        {status: ReservationList; page?: PageResponse<Reservation> | null; asked: string},
        Answer | null
    >({
        source: () => ({
            status: this.list(),
            page: this.reservations.hasValue() ? this.reservations.value() : this.reservations.error() ? null : undefined,
            asked: JSON.stringify([this.list(), this.pageNumber()]),
        }),
        computation: ({status, page, asked}, previous) => {
            if (page === undefined) {
                return previous?.value?.status === status ? previous.value : null;
            }

            return page && {status, page, asked};
        },
    });

    protected readonly pageSize = PAGE_SIZE;
    /** The page the pages bar marks: the asked one while it is on its way, then the one of the rows. */
    protected readonly markedPage = computed(() =>
        this.reservations.isLoading() ? this.pageNumber() : this.answer()?.page.page ?? 1);

    private readonly labels = toSignal(
        inject(TranslateService).stream(RESERVATION_LISTS.map((list) => `PAGES.RESERVATIONS.LISTS.${list}`))
            .pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly listOptions = computed(() => RESERVATION_LISTS.map((list) => ({
        value: list,
        label: this.labels()[`PAGES.RESERVATIONS.LISTS.${list}`],
    })));

    protected readonly phone = toSignal(
        inject(BreakpointObserver).observe(PHONE).pipe(map((state) => state.matches)),
        {initialValue: false},
    );
    protected readonly rows = computed(() => (this.answer()?.page.items ?? []).map((reservation) => ({
        ...reservation,
        until: reservation.readyUntil ? wholeDay(this.day()(reservation.readyUntil)) : '',
        reservedDay: wholeDay(this.day()(reservation.reservedOn)),
    })));

    /** How the last cancel ended; it stays until the next action. */
    private readonly cancelled = signal<CancelledReservation | null>(null);
    protected readonly outcome = computed(() => {
        const cancelled = this.cancelled();

        return cancelled && cancelledOutcome(cancelled, this.day());
    });

    /** Grey bars that stand for the rows while the reservations load. */
    protected readonly bars = [1, 2, 3, 4, 5];

    constructor() {
        // the button that opened the window may be gone once the list is read again: after a refused cancel its row is
        afterRenderEffect(() => {
            this.rows();

            if (this.cancelDialog().visible()) {
                return;
            }

            const focused = document.activeElement;
            // nothing has the focus, or something of the window that is going away
            const lost = !focused || focused === document.body || !!focused.closest('[role="dialog"]');

            if (this.opener && !this.opener.isConnected && lost) {
                this.opener = null;
                this.listsField().focus();
            }
        });
    }

    protected chooseList(value: unknown): void {
        const status = listOf(String(value));

        if (status !== this.list() || this.pageNumber() !== 1) {
            this.cancelled.set(null);
            void this.router.navigate([], {
                queryParams: {status: status.toLowerCase(), page: null},
                queryParamsHandling: 'merge',
            });
        }
    }

    protected choosePage({first = 0}: {first?: number}): void {
        const page = first / PAGE_SIZE + 1;

        this.cancelled.set(null);
        void this.router.navigate([], {
            queryParams: {page: page === 1 ? null : page},
            queryParamsHandling: 'merge',
        });
    }

    protected retry(): void {
        this.reservations.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.listsField().focus();
    }

    protected askCancel(reservation: Reservation, event: Event): void {
        this.cancelled.set(null);
        this.keepOpener(event);
        this.cancelDialog().open(reservation);
    }

    /** The reservation is gone from its list, the outcome takes the focus: it says where the book goes. */
    protected cancelDone(cancelled: CancelledReservation): void {
        this.opener = null;
        this.cancelled.set(cancelled);
        this.focus('.reservations__done');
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
