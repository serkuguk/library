import {BreakpointObserver} from '@angular/cdk/layout';
import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    Injector,
    signal,
    viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {ButtonComponent, SegmentedControlComponent} from 'springest';

import {problemType, writeFailureKey} from '@shared/api/write';
import {NumberedTextComponent} from '@shared/ui/numbered-text/numbered-text.component';
import {readerToast} from '@shared/ui/reader-toast';
import {unbroken} from '@shared/ui/write-dialog';
import {dayFormat} from '@shared/utils';
import {WriteOffDialogComponent} from '../catalog/book/write-off-dialog/write-off-dialog.component';
import type {WrittenOffCopy} from '../catalog/catalog.api';
import type {Outcome} from '../reservations/reservation-outcome';
import {FinishRepairDialogComponent} from './finish-dialog/finish-repair-dialog.component';
import {NewRepairDialogComponent} from './new-repair-dialog/new-repair-dialog.component';
import {RepairCardComponent} from './repair-card/repair-card.component';
import {finishedOutcome, sentOutcome} from './repair-outcome';
import {CompletedRepair, CreatedRepair, Repair, RepairBoard, repairsResource, repairWrites} from './repairs.api';

const PHONE = '(max-width: 768px)';

/** The columns of the board, in the order of the work; each names its list in the answer of the server. */
const COLUMNS = [
    {id: 'QUEUED', list: 'queued'},
    {id: 'IN_PROGRESS', list: 'inProgress'},
    {id: 'COMPLETED', list: 'completed'},
] as const;

type ColumnId = typeof COLUMNS[number]['id'];

/** A book for the window of the write-off, before any card has asked for it. */
const NO_BOOK = {id: 0, title: '', copies: [] as never[]};

/**
 * The board of the repairs: the queue, the work in progress and what was closed in the last thirty days. On a phone the
 * three are tabs.
 */
@Component({
    selector: 'app-repairs',
    imports: [
        TranslatePipe,
        ButtonComponent,
        SegmentedControlComponent,
        NumberedTextComponent,
        RepairCardComponent,
        NewRepairDialogComponent,
        FinishRepairDialogComponent,
        WriteOffDialogComponent,
    ],
    templateUrl: './repairs.component.html',
    styleUrls: ['../../shared/ui/_record.scss', './repairs.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class RepairsComponent {
    private readonly translate = inject(TranslateService);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = repairWrites();
    private readonly toast = readerToast();
    private readonly day = dayFormat();
    private readonly newDialog = viewChild.required(NewRepairDialogComponent);
    private readonly finishDialog = viewChild.required(FinishRepairDialogComponent);
    private readonly writeOffDialog = viewChild.required(WriteOffDialogComponent);
    /** The button of a card that has opened a window. */
    private opener: HTMLElement | null = null;
    private destroyed = false;

    protected readonly board = repairsResource();
    private readonly shown = computed<RepairBoard | null>(() => this.board.hasValue() ? this.board.value() : null);
    protected readonly columns = computed(() => {
        const board = this.shown();

        return board && COLUMNS.map(({id, list}) => ({id, repairs: board[list]}));
    });

    protected readonly phone = toSignal(
        inject(BreakpointObserver).observe(PHONE).pipe(map((state) => state.matches)),
        {initialValue: false},
    );
    protected readonly tab = signal<ColumnId>('QUEUED');
    private readonly tabLabels = toSignal(
        this.translate.stream(COLUMNS.map(({id}) => `PAGES.REPAIRS.TABS.${id}`))
            .pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly tabOptions = computed(() => (this.columns() ?? []).map(({id, repairs}) => ({
        value: id,
        label: `${this.tabLabels()[`PAGES.REPAIRS.TABS.${id}`]} (${repairs.length})`,
    })));

    /** How the last action ended; it stays until the next one. */
    protected readonly outcome = signal<Outcome | null>(null);
    /** Why a repair could not be started. */
    protected readonly failure = signal<string | null>(null);
    /** The id of the repair that is being started. */
    protected readonly starting = signal<number | null>(null);
    protected readonly writingOff = signal<{id: number; title: string; copies: never[]}>(NO_BOOK);

    /** Grey bars that stand for the cards while the board loads. */
    protected readonly bars = [1, 2, 3];

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        // the button that opened a window is gone once the board is read again and its card has moved
        afterRenderEffect(() => {
            this.shown();

            if (this.finishDialog().visible() || this.writeOffDialog().visible()) {
                return;
            }

            const focused = document.activeElement;
            // nothing has the focus, or something of the window that is going away
            const lost = !focused || focused === document.body || !!focused.closest('[role="dialog"]');

            if (this.opener && !this.opener.isConnected && lost) {
                this.opener = null;
                this.host.nativeElement.querySelector<HTMLElement>('[data-action="new"] button')?.focus();
            }
        });
    }

    protected chooseTab(value: unknown): void {
        const column = COLUMNS.find(({id}) => id === value);

        if (column) {
            this.tab.set(column.id);
        }
    }

    protected retry(): void {
        this.board.reload();
    }

    protected askNew(event: Event): void {
        this.clear();
        this.keepOpener(event);
        // the button stays on the screen, the window gives the focus back to it
        this.opener = null;
        const open = [...this.shown()?.queued ?? [], ...this.shown()?.inProgress ?? []];
        this.newDialog().open(new Set(open.map((repair) => repair.inventoryNumber)));
    }

    protected askFinish(repair: Repair, event: Event): void {
        this.clear();
        this.keepOpener(event);
        this.finishDialog().open(repair);
    }

    /** The copy is written off by the same window as on the page of its book; it closes the repair with it. */
    protected askWriteOff(repair: Repair, event: Event): void {
        this.clear();
        this.keepOpener(event);
        this.writingOff.set({id: repair.book.id, title: repair.book.title, copies: []});
        this.writeOffDialog().open({inventoryNumber: repair.inventoryNumber});
    }

    protected start(repair: Repair): void {
        if (this.starting() !== null) {
            return;
        }

        this.clear();
        this.starting.set(repair.id);
        const number = unbroken(repair.inventoryNumber);

        this.writes.start(repair.id).subscribe({
            next: () => {
                if (this.destroyed) {
                    return;
                }

                this.starting.set(null);
                this.finishWith({key: 'PAGES.REPAIRS.OUTCOME.STARTED', params: {number}});
                this.board.reload();
            },
            error: (error: unknown) => {
                const key = problemType(error) === 'urn:library:problem:repair-closed'
                    ? 'PAGES.REPAIRS.FINISH.CLOSED'
                    : writeFailureKey(error);

                if (this.destroyed) {
                    this.toast(this.translate.instant(key), number, 'error');

                    return;
                }

                this.starting.set(null);
                this.failure.set(key);
                this.board.reload();
                this.focus('.repairs__failure');
            },
        });
    }

    protected created(created: CreatedRepair): void {
        // the focus stays with the button of the new repair, the next one can be scanned at once
        this.outcome.set(sentOutcome(created, this.day()));
    }

    protected completed(completed: CompletedRepair): void {
        this.opener = null;
        this.finishWith(finishedOutcome(completed, this.day()));
    }

    protected writtenOff({inventoryNumber}: WrittenOffCopy): void {
        this.opener = null;
        this.finishWith({key: 'PAGES.REPAIRS.OUTCOME.WRITTEN_OFF', params: {number: unbroken(inventoryNumber)}});
    }

    /** The card moves to another column, the outcome takes the focus: it says what became of the copy. */
    private finishWith(outcome: Outcome): void {
        this.outcome.set(outcome);
        this.focus('.repairs__done');
    }

    private clear(): void {
        this.outcome.set(null);
        this.failure.set(null);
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
