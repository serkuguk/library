import {BreakpointObserver} from '@angular/cdk/layout';
import {httpResource} from '@angular/common/http';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    input,
    linkedSignal,
    signal,
    viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {BasicInputComponent, BasicSelectComponent, ButtonComponent, TableColumn, TableComponent} from 'springest';

import {CategoryId, LANDING_CATEGORIES} from '@pages/landing/landing.mock';
import {FROM_HEADER_SEARCH} from './catalog.navigation';
import {Availability, CatalogBook, findBooks} from './catalog.search';

/** Demo data until the catalogue has an API. */
const BOOKS_URL = 'assets/demo/books.json';
const PHONE = '(max-width: 768px)';
/**
 * The page width from which a column fits beside those that stay longer: the ISBN goes first, then
 * the year, then the category. The book and its copies always show.
 */
const COLUMN_WIDTHS: Record<string, number> = {isbn: 800, year: 620, categoryName: 520};

const COLUMNS: TableColumn[] = [
    {field: 'title', header: 'PAGES.CATALOG.COL.BOOK', type: 'especial', minWidth: '14rem'},
    {field: 'categoryName', header: 'PAGES.CATALOG.COL.CATEGORY', type: 'text'},
    {field: 'year', header: 'PAGES.CATALOG.COL.YEAR', type: 'text'},
    {field: 'isbn', header: 'PAGES.CATALOG.COL.ISBN', type: 'especial'},
    {field: 'available', header: 'PAGES.CATALOG.COL.COPIES', type: 'especial'},
];
const PHONE_FIELDS = ['title', 'available'];
/** Value of the option "no filter". The lists need one: with `null` their names overlap the option. */
const ANY = 'all';

const categoryKey = (id: CategoryId): string => `PAGES.LANDING.CATEGORY.${id}`;
const LABEL_KEYS = [
    'PAGES.CATALOG.ALL_CATEGORIES',
    'PAGES.CATALOG.AVAILABILITY_ALL',
    'PAGES.CATALOG.AVAILABILITY_FREE',
    'PAGES.CATALOG.AVAILABILITY_NONE',
    ...LANDING_CATEGORIES.map(({id}) => categoryKey(id)),
];

/** The address is written by hand too, so anything unknown in it counts as not set. */
const toText = (value: unknown): string => typeof value === 'string' ? value : '';
const toCategory = (value: unknown): CategoryId | null =>
    LANDING_CATEGORIES.find(({id}) => id === value)?.id ?? null;
const toAvailability = (value: unknown): Availability | null =>
    value === 'true' || value === 'false' ? value : null;

@Component({
    selector: 'app-catalog',
    imports: [TranslatePipe, BasicInputComponent, BasicSelectComponent, ButtonComponent, TableComponent],
    templateUrl: './catalog.component.html',
    styleUrl: './catalog.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CatalogComponent {
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly translate = inject(TranslateService);
    private readonly searchField = viewChild.required<BasicInputComponent>('searchField');
    private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');

    /** Query parameters of the address, bound by the router. */
    readonly q = input<string>();
    readonly category = input<string>();
    readonly available = input<string>();

    // the fields answer at once, the address follows; "back" and a reload come in through the inputs
    protected readonly query = linkedSignal(() => toText(this.q()));
    protected readonly categoryId = linkedSignal(() => toCategory(this.category()));
    protected readonly availability = linkedSignal(() => toAvailability(this.available()));
    protected readonly isFiltered = computed(() =>
        !!(this.query() || this.categoryId() || this.availability()));

    protected readonly books = httpResource<CatalogBook[]>(() => BOOKS_URL);
    private readonly sorted = computed(() => this.books.hasValue()
        ? [...this.books.value()].sort((a, b) => a.title.localeCompare(b.title, 'es'))
        : []);
    protected readonly found = computed(() => findBooks(this.sorted(), {
        query: this.query(),
        category: this.categoryId(),
        available: this.availability(),
    }));
    /** A new table for every search or filter, so that it starts on its first page. */
    protected readonly table = computed(() =>
        ({key: JSON.stringify([this.query(), this.categoryId(), this.availability()])}));

    private readonly labels = toSignal(
        this.translate.stream(LABEL_KEYS).pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly any = ANY;
    protected readonly categoryOptions = computed(() => [
        {id: ANY, label: this.labels()['PAGES.CATALOG.ALL_CATEGORIES']},
        ...LANDING_CATEGORIES.map(({id}) => ({id, label: this.labels()[categoryKey(id)]})),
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
     * The widest step of `COLUMN_WIDTHS` the page has room for. The menu takes part of the screen,
     * so the width of the page decides, not that of the screen.
     */
    private readonly room = signal(Math.max(...Object.values(COLUMN_WIDTHS)));
    protected readonly columns = computed(() => COLUMNS.map((column) => ({
        ...column,
        visible: this.phone()
            ? PHONE_FIELDS.includes(column.field)
            : this.room() >= (COLUMN_WIDTHS[column.field] ?? 0),
        minWidth: this.phone() ? undefined : column.minWidth,
    })));
    protected readonly rows = computed(() => this.found().map((book) => ({
        ...book,
        categoryName: this.labels()[categoryKey(book.category)],
    })));

    /** Grey bars that stand for the rows while the books load. */
    protected readonly bars = [1, 2, 3, 4, 5, 6, 7, 8];

    constructor() {
        const destroyRef = inject(DestroyRef);
        // the header search is not shown here, the focus goes on in the field that takes its place
        const fromHeader = this.router.currentNavigation()?.extras.info === FROM_HEADER_SEARCH;

        afterNextRender(() => {
            if (fromHeader) {
                this.focusSearch();
            }

            // jsdom has none
            if (typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(([{contentRect}]) => this.room.set(Math.max(
                    0, ...Object.values(COLUMN_WIDTHS).filter((width) => contentRect.width >= width))));
                observer.observe(this.frame().nativeElement);
                destroyRef.onDestroy(() => observer.disconnect());
            }
        });
    }

    protected search(query: string): void {
        this.query.set(query);
        this.writeAddress();
    }

    protected chooseCategory(category: unknown): void {
        this.categoryId.set(toCategory(category));
        this.writeAddress();
    }

    protected chooseAvailability(available: unknown): void {
        this.availability.set(toAvailability(available));
        this.writeAddress();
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

    private writeAddress(): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: {q: this.query() || null, category: this.categoryId(), available: this.availability()},
            // typing must not fill the history, "back" leaves the catalogue
            replaceUrl: true,
        });
    }
}
