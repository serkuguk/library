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
    output,
    signal,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {ButtonComponent, DialogComponent, SegmentedControlComponent} from 'springest';

import {problemType} from '@shared/api/write';
import {readerToast} from '@shared/ui/reader-toast';
import {writeDialog} from '@shared/ui/write-dialog';
import {dayFormat} from '@shared/utils';
import {finishedOutcome} from '../repair-outcome';
import {CompletedRepair, Repair, REPAIRED_CONDITIONS, RepairedCondition, repairWrites} from '../repairs.api';

const CONDITION_KEYS = REPAIRED_CONDITIONS.map((condition) => `PAGES.BOOK.CONDITION.${condition}`);

/** The window that finishes a repair: the state in which the copy comes back. */
@Component({
    selector: 'app-finish-repair-dialog',
    imports: [TranslatePipe, DialogComponent, SegmentedControlComponent, ButtonComponent],
    templateUrl: './finish-repair-dialog.component.html',
    styleUrls: ['../../../shared/ui/_write-dialog.scss', './finish-repair-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class FinishRepairDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = repairWrites();
    private readonly day = dayFormat();
    private destroyed = false;

    /** The board may no longer show what the library holds. */
    readonly changed = output<void>();
    /** The repair is finished; the page says where the copy goes. */
    readonly done = output<CompletedRepair>();

    private readonly dialog = writeDialog(() => this.changed.emit());
    readonly visible = this.dialog.visible;
    protected readonly sending = this.dialog.sending;
    protected readonly message = this.dialog.message;

    protected readonly repair = signal<Repair | null>(null);
    protected readonly condition = signal<RepairedCondition>('GOOD');
    /** The repair is not as the board showed it, there is nothing left but to close. */
    protected readonly refused = signal(false);

    private readonly labels = toSignal(
        this.translate.stream(CONDITION_KEYS).pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly conditionOptions = computed(() => REPAIRED_CONDITIONS.map((value) =>
        ({value, label: this.labels()[`PAGES.BOOK.CONDITION.${value}`]})));

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);
    }

    open(repair: Repair): void {
        this.repair.set(repair);
        this.condition.set('GOOD');
        this.refused.set(false);
        this.dialog.open();
        this.focus('[data-field="condition"] [role="button"]');
    }

    protected close(): void {
        this.dialog.close();
    }

    protected choose(value: unknown): void {
        const condition = REPAIRED_CONDITIONS.find((known) => known === value);

        if (condition) {
            this.condition.set(condition);
        }
    }

    protected save(): void {
        const repair = this.repair();

        if (this.sending() || this.refused() || !repair) {
            return;
        }

        this.dialog.send(
            this.writes.complete(repair.id, this.condition()),
            (completed) => this.finished(completed),
            (error) => this.refuse(error),
            (reason, error) => this.toast(this.translate.instant(this.refusal(error) ?? reason),
                repair.inventoryNumber, 'error'),
        );
    }

    private finished(completed: CompletedRepair): void {
        if (!this.destroyed) {
            this.done.emit(completed);

            return;
        }

        const outcome = finishedOutcome(completed, this.day());

        this.toast(this.translate.instant(outcome.key, outcome.params), completed.repair.book.title);
    }

    private refusal(error: unknown): string | null {
        if (error instanceof HttpErrorResponse && error.status === 404) {
            return 'PAGES.REPAIRS.FINISH.GONE';
        }

        return problemType(error) === 'urn:library:problem:repair-closed' ? 'PAGES.REPAIRS.FINISH.CLOSED' : null;
    }

    private refuse(error: unknown): string | null {
        const refusal = this.refusal(error);
        this.refused.set(refusal !== null);

        if (refusal) {
            this.dialog.reload();
        }

        // the pressed button was off while it waited, the focus must not be lost with it
        this.focus(`[data-action="${refusal ? 'cancel' : 'save'}"] button`);

        return refusal;
    }

    private focus(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
            {injector: this.injector});
    }
}
