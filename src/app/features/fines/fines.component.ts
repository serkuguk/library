import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    Resource,
    signal,
    viewChild,
} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Params, Router, RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {BasicInputComponent, ButtonComponent, PaginationComponent} from 'springest';
import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {toRecordNumber} from '@shared/utils';
import {readerResource, readersResource} from '../readers/readers.api';
import {FineFilter, finesResource, momentFormat, moneyFormat, paymentsResource} from './fines.api';
import {StandingComponent} from './standing/standing.component';

const STATUSES: FineFilter[] = ['UNPAID', 'OPEN', 'PARTIAL', 'PAID', 'ALL'];
const TYPES = ['DAMAGE', 'LOST'] as const;

/** What a list shows: its last answer and which list that was. */
interface Shown<T> {
    list: string;
    page: PageResponse<T>;
}

/** The last answer stays while another page of the same list is on its way; an error and another list take it away. */
function shownPage<T>(resource: Resource<PageResponse<T> | undefined>, list: () => string) {
    return linkedSignal<{list: string; page?: PageResponse<T> | null}, Shown<T> | null>({
        source: () => ({
            list: list(),
            page: resource.hasValue() ? resource.value() : resource.error() ? null : undefined,
        }),
        computation: ({list, page}, previous) => {
            if (page === undefined) {
                return previous?.value?.list === list ? previous.value : null;
            }

            return page && {list, page};
        },
    });
}

@Component({
    selector: 'app-fines',
    imports: [
        RouterLink,
        TranslatePipe,
        FormsModule,
        BasicInputComponent,
        ButtonComponent,
        PaginationComponent,
        StandingComponent,
    ],
    templateUrl: './fines.component.html',
    styleUrls: ['../../shared/ui/_record.scss', './fines-forms.scss', './fines.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FinesComponent {
    private readonly router = inject(Router);
    // the chosen reader and the filters are kept in the address, the typed name is not
    readonly reader = input<string>();
    readonly status = input<string>();
    readonly type = input<string>();
    protected readonly readerId = computed(() => toRecordNumber(this.reader()));
    protected readonly filter = computed(() =>
        STATUSES.find(status => status === this.status()?.toUpperCase()) ?? 'UNPAID');
    protected readonly kind = computed(() => TYPES.find(type => type === this.type()?.toUpperCase()) ?? '');
    protected readonly page = linkedSignal({source: () => [this.readerId(), this.filter(), this.kind()], computation: () => 1});
    protected readonly paymentPage = linkedSignal({source: this.readerId, computation: () => 1});
    protected readonly fines = finesResource(() => ({readerId: this.readerId(), status: this.filter(),
        ...(this.kind() ? {type: this.kind() as 'DAMAGE' | 'LOST'} : {}), page: this.page()}));
    protected readonly payments = paymentsResource(this.readerId, this.paymentPage);
    protected readonly fineList = shownPage(this.fines, () => JSON.stringify([this.readerId(), this.filter(), this.kind()]));
    protected readonly paymentList = shownPage(this.payments, () => String(this.readerId()));
    protected readonly pageSize = PAGE_SIZE;
    /** The page the pages bar marks: the asked one while it is on its way, then the one of the rows. */
    protected readonly markedPage = computed(() =>
        this.fines.isLoading() ? this.page() : this.fineList()?.page.page ?? 1);
    protected readonly markedPaymentPage = computed(() =>
        this.payments.isLoading() ? this.paymentPage() : this.paymentList()?.page.page ?? 1);
    protected readonly selected = readerResource(this.readerId);
    protected readonly typed = signal('');
    private readonly asked = signal<string | undefined>(undefined);
    protected readonly readers = readersResource(() => {
        const q = this.asked();
        return q ? {q, blocked: null, page: 1} : undefined;
    });
    protected readonly statuses = STATUSES;
    protected readonly money = moneyFormat();
    protected readonly moment = momentFormat();
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly standing = viewChild(StandingComponent);
    /** The library's zone comes with the standing of the chosen reader. */
    protected readonly zone = computed(() => this.standing()?.zone());
    /** Grey bars that stand for what is loading. */
    protected readonly bars = [1, 2, 3];

    protected search(): void {
        const q = this.typed().trim();
        if (!q) return;
        if (q === this.asked()) this.readers.reload();
        else this.asked.set(q);
    }
    protected choose(id: number | undefined): void {
        this.asked.set(undefined);
        // what was pressed goes away with the list, the focus goes to what it has opened
        void this.ask({reader: id ?? null})
            .then(() => this.focus(id === undefined ? '[data-field="fine-reader"] input' : '.fines__reader'));
    }
    protected chooseStatus(status: FineFilter): void {
        void this.ask({status: status === 'UNPAID' ? null : status.toLowerCase()});
    }
    protected chooseType(type: string): void {
        void this.ask({type: type.toLowerCase() || null});
    }
    protected choosePage({first = 0}: {first?: number}, pages: HTMLElement): void {
        this.page.set(first / PAGE_SIZE + 1);
        this.keepFocus(pages);
    }
    protected choosePaymentPage({first = 0}: {first?: number}, pages: HTMLElement): void {
        this.paymentPage.set(first / PAGE_SIZE + 1);
        this.keepFocus(pages);
    }
    protected reset(): void {
        this.typed.set('');
        this.asked.set(undefined);
        void this.ask({status: null, type: null});
    }
    /** The link has changed the address; also when it already named the history. */
    protected showHistory(): void {
        this.paymentPage.set(1);
        this.focus('[data-field="payment-history"]');
    }
    protected reload(): void {
        this.fines.reload();
        this.payments.reload();
        this.standing()?.reload();
    }
    private ask(queryParams: Params): Promise<boolean> {
        return this.router.navigate([], {queryParams, queryParamsHandling: 'merge'});
    }
    /** An arrow is turned off on the first and the last page, the focus goes from it to the number of the page. */
    private keepFocus(pages: HTMLElement): void {
        afterNextRender(() => {
            const focused = document.activeElement;
            // a browser takes the focus from a button that is turned off only later
            if (!focused || focused === document.body || focused.matches(':disabled')) {
                pages.querySelector<HTMLElement>('.p-paginator-page-selected')?.focus();
            }
        }, {injector: this.injector});
    }
    private focus(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
            {injector: this.injector});
    }
}
