import {BreakpointObserver} from '@angular/cdk/layout';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    linkedSignal,
    signal,
    viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {BasicInputComponent, BasicSelectComponent, ButtonComponent, PaginationComponent} from 'springest';

import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {dayFormat} from '@shared/utils';
import {readersResource, ReaderSummary} from './readers.api';
import {ReadersSearch} from './readers.search';

const PHONE = '(max-width: 768px)';
/** How long the typing must rest before the list follows. */
const TYPING_PAUSE = 300;

/** The options of the filter with their names. The list needs a value also for "no filter". */
const STATUS_KEYS = {
    all: 'PAGES.READERS.STATUS_ALL',
    active: 'PAGES.READERS.STATUS_ACTIVE',
    blocked: 'PAGES.READERS.STATUS_BLOCKED',
};

type StatusId = keyof typeof STATUS_KEYS;

const STATUS_IDS = Object.keys(STATUS_KEYS) as StatusId[];

/** What the screen shows: the last answer and the search it was asked with. */
interface Answer {
    list: PageResponse<ReaderSummary>;
    filtered: boolean;
    /** Differs from one search or filter to another. */
    search: string;
}

@Component({
    selector: 'app-readers',
    imports: [
        RouterLink,
        TranslatePipe,
        BasicInputComponent,
        BasicSelectComponent,
        ButtonComponent,
        PaginationComponent,
    ],
    templateUrl: './readers.component.html',
    styleUrls: ['../../shared/ui/_record.scss', './readers.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReadersComponent {
    private readonly search = inject(ReadersSearch);
    private readonly searchField = viewChild.required<BasicInputComponent>('searchField');
    private typing?: ReturnType<typeof setTimeout>;

    /** The text of the field; the request follows once the typing rests. */
    protected readonly typed = signal(this.search.query().q);
    protected readonly status = computed<StatusId>(() => {
        const {blocked} = this.search.query();

        return blocked === null ? 'all' : blocked ? 'blocked' : 'active';
    });
    protected readonly isFiltered = computed(() => !!this.typed() || this.status() !== 'all');

    protected readonly readers = readersResource(this.search.query);
    /** The previous answer stays while the next one is on its way; an error takes it away. */
    protected readonly answer = linkedSignal<Omit<Answer, 'list'> & {list?: Answer['list'] | null}, Answer | null>({
        source: () => {
            const {q, blocked} = this.search.query();

            return {
                list: this.readers.hasValue() ? this.readers.value() : this.readers.error() ? null : undefined,
                filtered: !!q.trim() || blocked !== null,
                search: JSON.stringify([q, blocked]),
            };
        },
        computation: ({list, ...asked}, previous) =>
            list === undefined ? previous?.value ?? null : list && {list, ...asked},
    });

    protected readonly pageSize = PAGE_SIZE;
    /** The page the pages bar marks: the asked one while it is on its way, then the one of the rows. */
    protected readonly markedPage = computed(() =>
        this.readers.isLoading() ? this.search.query().page : this.answer()?.list.page ?? 1);

    private readonly labels = toSignal(
        inject(TranslateService).stream(Object.values(STATUS_KEYS))
            .pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly statusOptions = computed(() =>
        STATUS_IDS.map((id) => ({id, label: this.labels()[STATUS_KEYS[id]]})));
    protected readonly phone = toSignal(
        inject(BreakpointObserver).observe(PHONE).pipe(map((state) => state.matches)),
        {initialValue: false},
    );
    private readonly day = dayFormat();
    protected readonly rows = computed(() => (this.answer()?.list.items ?? []).map((reader) => ({
        ...reader,
        registeredOn: this.day()(reader.registeredAt),
    })));

    /** Grey bars that stand for the rows while the readers load. */
    protected readonly bars = [1, 2, 3, 4, 5, 6, 7, 8];

    constructor() {
        inject(DestroyRef).onDestroy(() => clearTimeout(this.typing));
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

    protected chooseStatus(id: unknown): void {
        this.ask({blocked: id === 'all' ? null : id === 'blocked'});
    }

    protected choosePage({first = 0}: {first?: number}): void {
        // a search still being typed is a new one, it starts on its first page
        this.ask(this.typed() === this.search.query().q ? {page: first / PAGE_SIZE + 1} : {});
    }

    /** A link away takes what is typed so far along: the way back opens the same list. */
    protected leave(): void {
        if (this.typed() !== this.search.query().q) {
            this.ask();
        }
    }

    protected clear(): void {
        this.typed.set('');
        this.ask({blocked: null});
        this.searchField().focus();
    }

    protected retry(): void {
        this.readers.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.searchField().focus();
    }

    private ask(change: {blocked?: boolean | null; page?: number} = {}): void {
        clearTimeout(this.typing);
        this.search.change({q: this.typed(), ...change});
    }
}
