import {BreakpointObserver} from '@angular/cdk/layout';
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
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {takeUntilDestroyed, toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationEnd, NavigationStart, Params, Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {BasicInputComponent, BasicSelectComponent, ButtonComponent, PaginationComponent} from 'springest';

import {isReader} from '@core/auth/reader';
import {isStaff} from '@core/auth/staff';
import {MyLibraryState, ReserveBlockComponent, ResultStripComponent} from '@pages/my-library';
import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {rereader} from '@shared/api/reread';
import {CATEGORY_IDS, CategoryId, categoryKey} from '@shared/models/book-category';
import {focusIsLeft} from '@shared/utils';
import {Availability, BookQuery, BookSummary, booksResource} from './catalog.api';
import {FROM_HEADER_SEARCH} from './catalog.navigation';

const PHONE = '(max-width: 768px)';
/**
 * The page width from which a column fits beside those that stay longer: the ISBN goes first, then
 * the year, then the category. The book and its copies always show.
 */
const COLUMN_WIDTHS = {isbn: 800, year: 620, category: 520};
/** The same for a reader, whose books carry a column of their own: the others give way earlier. */
const READER_COLUMN_WIDTHS = {isbn: 960, year: 800, category: 700};
/** The page width from which the reservation of a reader has a column; below it stands under the author. */
const RESERVE_COLUMN_WIDTH = 600;
const WIDTH_STEPS = [...Object.values(COLUMN_WIDTHS), ...Object.values(READER_COLUMN_WIDTHS), RESERVE_COLUMN_WIDTH];
/** How long the typing must rest before the address, and with it the list, follows. */
const TYPING_PAUSE = 300;
/** The highest page number the server accepts. */
const LAST_PAGE_NUMBER = 2147483647;
/** `info` of a navigation the screen makes itself, which leaves the text of the field alone. */
const OWN_ADDRESS = 'catalog-address';
/** Value of the option "no filter". The lists need one: with `null` their names overlap the option. */
const ANY = 'all';

const LABEL_KEYS = [
    'PAGES.CATALOG.ALL_CATEGORIES',
    'PAGES.CATALOG.AVAILABILITY_ALL',
    'PAGES.CATALOG.AVAILABILITY_FREE',
    'PAGES.CATALOG.AVAILABILITY_NONE',
    ...CATEGORY_IDS.map(categoryKey),
];

/** The address is written by hand too, so anything unknown in it counts as not set. */
const toText = (value: unknown): string => typeof value === 'string' ? value : '';
const toCategory = (value: unknown): CategoryId | null => CATEGORY_IDS.find((id) => id === value) ?? null;
const toAvailability = (value: unknown): Availability | null =>
    value === 'true' || value === 'false' ? value : null;
const toPage = (value: unknown): number => {
    const text = toText(value);
    const page = /^\d+$/.test(text) ? Number(text) : 0;

    return page >= 1 && page <= LAST_PAGE_NUMBER ? page : 1;
};

/** What the screen shows: the last answer and the search and filters it was asked with. */
interface Answer {
    list: PageResponse<BookSummary>;
    filtered: boolean;
    /** Differs from one search or filter to another. */
    search: string;
}

@Component({
    selector: 'app-catalog',
    imports: [
        RouterLink,
        TranslatePipe,
        BasicInputComponent,
        BasicSelectComponent,
        ButtonComponent,
        PaginationComponent,
        ReserveBlockComponent,
        ResultStripComponent,
    ],
    // the state of "my" books lives as long as the page: its blocks and its strip take it from here
    providers: [MyLibraryState],
    templateUrl: './catalog.component.html',
    // two files, so that each one is measured against the style budget on its own
    styleUrls: ['../../shared/ui/_record.scss', './catalog.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CatalogComponent {
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly translate = inject(TranslateService);
    private readonly searchField = viewChild.required<BasicInputComponent>('searchField');
    private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');
    private readonly strip = viewChild(ResultStripComponent);
    private readonly injector = inject(Injector);
    private typing?: ReturnType<typeof setTimeout>;

    /** Query parameters of the address, bound by the router. */
    readonly q = input<string>();
    readonly category = input<string>();
    readonly available = input<string>();
    readonly page = input<string>();

    // the fields answer at once, the address follows; "back" and a reload come in from the address
    protected readonly query = signal(toText(this.route.snapshot.queryParams['q']));
    protected readonly categoryId = linkedSignal(() => toCategory(this.category()));
    protected readonly availability = linkedSignal(() => toAvailability(this.available()));
    protected readonly isFiltered = computed(() =>
        !!(this.query() || this.categoryId() || this.availability()));

    /** The request follows the address, not the fields. */
    private readonly asked = computed<BookQuery>(() => ({
        q: toText(this.q()),
        category: toCategory(this.category()),
        available: toAvailability(this.available()),
        page: toPage(this.page()),
    }));
    protected readonly books = booksResource(this.asked);
    /** What a write may have changed is read again, also when the list is loading another search. */
    private readonly booksAgain = rereader(this.books);
    /** The previous answer stays while the next one is on its way; an error takes it away. */
    protected readonly answer = linkedSignal<Omit<Answer, 'list'> & {list?: Answer['list'] | null}, Answer | null>({
        source: () => {
            const {q, category, available} = this.asked();

            return {
                list: this.books.hasValue() ? this.books.value() : this.books.error() ? null : undefined,
                filtered: !!(q.trim() || category || available),
                search: JSON.stringify([q, category, available]),
            };
        },
        computation: ({list, ...asked}, previous) =>
            list === undefined ? previous?.value ?? null : list && {list, ...asked},
    });

    /** Only they are offered to add a book. */
    protected readonly staff = isStaff();
    /** Only they see what they have of each book and may reserve it. */
    protected readonly reader = isReader();
    protected readonly pageSize = PAGE_SIZE;
    /**
     * The page the pages bar marks: the asked one while it is on its way, then the one of the rows.
     * The bar keeps the pressed page by itself, so the binding has to name it to take it back later.
     */
    protected readonly markedPage = computed(() =>
        this.books.isLoading() ? this.asked().page : this.answer()?.list.page ?? 1);
    /** What the link of a title keeps, with what is typed so far: the way back opens the same list. */
    protected readonly bookParams = computed(() => this.addressParams(this.typedPage(this.asked().page)));

    private readonly labels = toSignal(
        this.translate.stream(LABEL_KEYS).pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly any = ANY;
    protected readonly categoryOptions = computed(() => [
        {id: ANY, label: this.labels()['PAGES.CATALOG.ALL_CATEGORIES']},
        ...CATEGORY_IDS.map((id) => ({id, label: this.labels()[categoryKey(id)]})),
    ]);
    protected readonly availabilityOptions = computed(() => [
        {id: ANY, label: this.labels()['PAGES.CATALOG.AVAILABILITY_ALL']},
        {id: 'true', label: this.labels()['PAGES.CATALOG.AVAILABILITY_FREE']},
        {id: 'false', label: this.labels()['PAGES.CATALOG.AVAILABILITY_NONE']},
    ]);

    protected readonly phone = toSignal(
        inject(BreakpointObserver).observe(PHONE).pipe(map((state) => state.matches)),
        {initialValue: false},
    );
    /**
     * The widest of the steps (`WIDTH_STEPS`) the page has room for. The menu takes part of the screen,
     * so the width of the page decides, not that of the screen.
     */
    private readonly room = signal(Math.max(...WIDTH_STEPS));
    protected readonly columns = computed(() => {
        const room = this.phone() ? 0 : this.room();
        const widths = this.reader() ? READER_COLUMN_WIDTHS : COLUMN_WIDTHS;

        return {
            category: room >= widths.category,
            year: room >= widths.year,
            isbn: room >= widths.isbn,
            reserve: this.reader() && room >= RESERVE_COLUMN_WIDTH,
        };
    });
    protected readonly rows = computed(() => (this.answer()?.list.items ?? []).map((book) => ({
        ...book,
        categoryName: book.category && this.labels()[categoryKey(book.category)],
    })));

    /** Grey bars that stand for the rows while the books load. */
    protected readonly bars = [1, 2, 3, 4, 5, 6, 7, 8];

    constructor() {
        const destroyRef = inject(DestroyRef);
        // the header search is not shown here, the focus goes on in the field that takes its place
        const fromHeader = this.router.currentNavigation()?.extras.info === FROM_HEADER_SEARCH;

        this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
            if (this.router.currentNavigation()?.extras.info === OWN_ADDRESS) {
                return;
            }

            // "back", a link of the menu or a link away: the address wins over what was being typed
            if (event instanceof NavigationStart) {
                this.stopTyping();
            } else if (event instanceof NavigationEnd) {
                this.query.set(toText(this.route.snapshot.queryParams['q']));
            }
        });
        destroyRef.onDestroy(() => this.stopTyping());

        // past the end the server gives the last page: the address says which one it is
        effect(() => {
            if (!this.books.hasValue()) {
                return;
            }

            const {page} = this.books.value();

            // not while a navigation is under way, this one would cancel it
            if (page !== untracked(this.asked).page && !untracked(this.router.currentNavigation)) {
                this.go({page: page > 1 ? page : null}, 'merge');
            }
        });

        // the state of "my" books is made when a reader is there: for the staff nothing is read, nor for an unknown role
        let watching = false;

        effect(() => {
            if (this.reader() && !watching) {
                watching = true;
                untracked(() => this.watch(this.injector.get(MyLibraryState), destroyRef));
            }
        });

        afterNextRender(() => {
            if (fromHeader) {
                this.focusSearch();
            }

            // jsdom has none
            if (typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(([{contentRect}]) => this.room.set(Math.max(
                    0, ...WIDTH_STEPS.filter((width) => contentRect.width >= width))));
                observer.observe(this.frame().nativeElement);
                destroyRef.onDestroy(() => observer.disconnect());
            }
        });
    }

    /** Whatever a write came to, what the reader has of the books may have changed: the list asks again. */
    private watch(state: MyLibraryState, destroyRef: DestroyRef): void {
        // the focus goes where the reader was reading once the list that was asked for here has come, and not before
        // only the latest write places it: two that wait for one read would leave the focus with the first
        let latest = 0;

        state.finished$.pipe(takeUntilDestroyed(destroyRef)).subscribe(({action, book}) => {
            const bookId = action === 'reserve' ? book.id : null;
            const write = ++latest;

            this.booksAgain.reread(() => afterNextRender(() => {
                if (write === latest) {
                    this.focusAfterReserve(bookId);
                }
            }, {injector: this.injector}));
        });
    }

    /**
     * The pressed button is gone with its state: the title of the row takes the focus, or the strip when the row is not
     * there. A reader who has gone on to another field or link keeps the focus there.
     */
    private focusAfterReserve(bookId: number | null): void {
        if (bookId === null || !focusIsLeft(`[data-write="reserve-${bookId}"]`)) {
            return;
        }

        const title = this.frame().nativeElement.querySelector<HTMLElement>(`[data-book="${bookId}"]`);

        if (title) {
            title.focus({preventScroll: true});
        } else {
            this.strip()?.focus();
        }
    }

    protected search(query: string): void {
        // the field reports every released key, also one that changes nothing
        if (query === this.query()) {
            return;
        }

        this.query.set(query);
        this.stopTyping();
        this.typing = setTimeout(() => {
            if (this.query() !== toText(this.q())) {
                this.writeAddress();
            }
        }, TYPING_PAUSE);
    }

    protected chooseCategory(category: unknown): void {
        this.categoryId.set(toCategory(category));
        this.writeAddress();
    }

    protected chooseAvailability(available: unknown): void {
        this.availability.set(toAvailability(available));
        this.writeAddress();
    }

    protected choosePage({first = 0}: {first?: number}): void {
        this.writeAddress(this.typedPage(first / PAGE_SIZE + 1));
    }

    protected clear(): void {
        this.query.set('');
        this.categoryId.set(null);
        this.availability.set(null);
        this.writeAddress();
        this.focusSearch();
    }

    protected retry(): void {
        this.books.reload();
        this.focusSearch();
    }

    /** The pressed button disappears, the focus must not be lost with it. */
    private focusSearch(): void {
        this.searchField().focus();
    }

    private stopTyping(): void {
        clearTimeout(this.typing);
    }

    /** A search still being typed is a new one, it starts on its first page. */
    private typedPage(page: number): number {
        return this.query() === toText(this.q()) ? page : 1;
    }

    /** The fields as query parameters, with what is typed so far; what is not set is left out. */
    private addressParams(page: number): Params {
        return {
            q: this.query() || null,
            category: this.categoryId(),
            available: this.availability(),
            page: page > 1 ? page : null,
        };
    }

    /** Puts the fields into the address. */
    private writeAddress(page = 1): void {
        this.stopTyping();
        this.go(this.addressParams(page));
    }

    private go(queryParams: Params, queryParamsHandling?: 'merge'): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams,
            queryParamsHandling,
            // typing must not fill the history, "back" leaves the catalogue
            replaceUrl: true,
            info: OWN_ADDRESS,
        });
    }
}
