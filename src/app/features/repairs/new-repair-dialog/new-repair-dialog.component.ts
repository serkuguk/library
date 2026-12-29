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
    output,
    signal,
    untracked,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {
    BasicInputComponent,
    ButtonComponent,
    DialogComponent,
    FormFieldComponent,
    SegmentedControlComponent,
    TextareaComponent,
} from 'springest';

import {problemType} from '@shared/api/write';
import {readerToast} from '@shared/ui/reader-toast';
import {writeDialog} from '@shared/ui/write-dialog';
import {dayFormat, oneLine, trimmedText} from '@shared/utils';
import {copyResource, inventoryNumberOf} from '../../loans/loans.api';
import {sentOutcome} from '../repair-outcome';
import {
    CREATE_REFUSALS,
    CreatedRepair,
    CreateRefusal,
    REPAIR_PRIORITIES,
    REPAIR_TYPES,
    RepairPriority,
    RepairType,
    repairWrites,
} from '../repairs.api';

const PROBLEM_LENGTH = 500;
const MASTER_LENGTH = 200;

const refusalKey = (code: CreateRefusal): string =>
    `PAGES.REPAIRS.CREATE.REFUSAL.${code.replace(/-/g, '_').toUpperCase()}`;

/**
 * The window that sends a copy to repair: the copy is found by its number, typed or scanned, then the work is
 * described. A refusal stays in the window with the number selected, so that the next scan takes its place.
 */
@Component({
    selector: 'app-new-repair-dialog',
    imports: [
        ReactiveFormsModule,
        TranslatePipe,
        DialogComponent,
        BasicInputComponent,
        FormFieldComponent,
        SegmentedControlComponent,
        TextareaComponent,
        ButtonComponent,
    ],
    templateUrl: './new-repair-dialog.component.html',
    styleUrls: [
        '../../../shared/ui/_write-dialog.scss',
        '../../../shared/ui/_record.scss',
        './new-repair-dialog.component.scss',
    ],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class NewRepairDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = repairWrites();
    private readonly day = dayFormat();
    private destroyed = false;

    /** The board may no longer show what the library holds. */
    readonly changed = output<void>();
    /** The copy is in the queue of the repairs; the page says so. */
    readonly done = output<CreatedRepair>();

    private readonly dialog = writeDialog(() => this.changed.emit());
    readonly visible = this.dialog.visible;
    protected readonly sending = this.dialog.sending;
    protected readonly message = this.dialog.message;

    /** The text of the number field, and the number that was searched for. */
    protected readonly typed = signal('');
    private readonly asked = signal<string | null>(null);
    protected readonly found = copyResource(this.asked);
    /** The numbers of the copies that the board shows as in repair already. */
    private readonly inRepair = signal<ReadonlySet<string>>(new Set());
    /** An action found the number field empty. */
    private readonly blank = signal(false);
    /** The answer of the search has to take the focus on. */
    private readonly landing = signal(false);

    /** The answer on the screen is the one for the number in the field. */
    private readonly current = computed(() => inventoryNumberOf(this.typed()) === this.asked());
    protected readonly copy = computed(() => this.current() && this.found.hasValue() ? this.found.value() : null);
    private readonly unknown = computed(() =>
        this.current() && (this.found.statusCode() === 400 || this.found.statusCode() === 404));
    protected readonly lookupFailed = computed(() => this.current() && !!this.found.error() && !this.unknown());

    /** Why the found copy cannot go to repair, known before anything is sent. */
    private readonly copyRefusal = computed<CreateRefusal | null>(() => {
        const copy = this.copy();

        if (!copy) {
            return null;
        }

        if (copy.status === 'BORROWED') {
            return 'copy-in-use';
        }

        if (copy.status === 'WRITTEN_OFF') {
            return 'copy-written-off';
        }

        return this.inRepair().has(copy.inventoryNumber) ? 'repair-exists' : null;
    });
    protected readonly lookupMessage = computed(() => {
        if (this.blank()) {
            return 'ERRORS.FIELD_REQUIRED';
        }

        if (this.unknown()) {
            return 'PAGES.REPAIRS.CREATE.NOT_FOUND';
        }

        const refusal = this.copyRefusal();

        return refusal ? refusalKey(refusal) : null;
    });
    /** A copy that can go to repair: only then is the work asked for. */
    protected readonly repairable = computed(() => this.copyRefusal() ? null : this.copy());

    protected readonly form = new FormGroup({
        type: new FormControl<RepairType | null>(null, {validators: Validators.required}),
        priority: new FormControl<RepairPriority>('NORMAL', {nonNullable: true}),
        problem: new FormControl('', {nonNullable: true, validators: trimmedText(PROBLEM_LENGTH, true)}),
        master: new FormControl('', {nonNullable: true, validators: trimmedText(MASTER_LENGTH)}),
    });

    private readonly labels = toSignal(
        this.translate.stream([
            ...REPAIR_TYPES.map((type) => `PAGES.REPAIRS.TYPE.${type}`),
            ...REPAIR_PRIORITIES.map((priority) => `PAGES.REPAIRS.PRIORITY.${priority}`),
        ]).pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly typeOptions = computed(() => REPAIR_TYPES.map((value) =>
        ({value, label: this.labels()[`PAGES.REPAIRS.TYPE.${value}`]})));
    protected readonly priorityOptions = computed(() => REPAIR_PRIORITIES.map((value) =>
        ({value, label: this.labels()[`PAGES.REPAIRS.PRIORITY.${value}`]})));

    protected readonly maxProblem = PROBLEM_LENGTH;
    protected readonly maxMaster = MASTER_LENGTH;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        effect(() => {
            if (this.landing() && !this.found.isLoading()) {
                untracked(() => this.land());
            }
        });
    }

    open(inRepair: ReadonlySet<string>): void {
        this.inRepair.set(inRepair);
        this.typed.set('');
        this.asked.set(null);
        this.blank.set(false);
        this.landing.set(false);
        this.form.reset();
        this.dialog.open();
        this.focus('[data-field="number"] input');
    }

    protected close(): void {
        this.dialog.close();
    }

    protected type(text: string): void {
        // the field reports every released key, also one that changes nothing
        if (text === this.typed()) {
            return;
        }

        this.typed.set(text);
        this.blank.set(false);
        this.landing.set(false);
        // a refusal was about the number that is now being replaced
        this.dialog.clearMessage();
    }

    protected submitNumber(event: Event): void {
        event.preventDefault();

        if ((event as KeyboardEvent).repeat || this.sending()) {
            return;
        }

        // a scanner presses Enter before the last key is released and reported
        this.type((event.target as HTMLInputElement).value);
        this.search();
    }

    protected retry(): void {
        this.search();
        this.focus('[data-field="number"] input');
    }

    protected save(): void {
        if (this.sending()) {
            return;
        }

        const copy = this.repairable();

        if (!copy) {
            this.search();

            return;
        }

        const {type, priority, problem, master} = this.form.controls;

        if (this.form.invalid) {
            this.form.markAllAsTouched();
            this.focus(type.invalid
                ? '[data-field="type"] [role="button"]'
                : problem.invalid ? '[data-field="problem"] textarea' : '[data-field="master"] input');

            return;
        }

        this.dialog.send(
            this.writes.create({
                inventoryNumber: copy.inventoryNumber,
                // only a valid form is sent, and a valid one names the work
                type: type.value!,
                priority: priority.value,
                problem: problem.value.trim(),
                master: oneLine(master.value) || null,
            }),
            (created) => this.made(created),
            (error) => this.refuse(error),
            (reason, error) => this.toast(this.translate.instant(this.refusal(error) ?? reason),
                copy.inventoryNumber, 'error'),
        );
    }

    /** Looks the number up; the answer, also one that is there already, moves the focus on. */
    private search(): void {
        const number = inventoryNumberOf(this.typed());

        if (!number) {
            this.blank.set(true);
            this.focus('[data-field="number"] input');

            return;
        }

        if (number !== this.asked()) {
            this.asked.set(number);
        } else if (this.found.error() && !this.unknown()) {
            this.found.reload();
        }

        this.landing.set(true);
    }

    /** To the work of a copy that can be repaired, back to the number otherwise. */
    private land(): void {
        this.landing.set(false);
        this.focus(this.repairable() ? '[data-field="type"] [role="button"]' : '[data-field="number"] input');
    }

    private made(created: CreatedRepair): void {
        if (!this.destroyed) {
            this.done.emit(created);

            return;
        }

        const outcome = sentOutcome(created, this.day());

        this.toast(this.translate.instant(outcome.key, outcome.params), created.book.title);
    }

    private refusal(error: unknown): string | null {
        const type = problemType(error);
        const code = CREATE_REFUSALS.find((known) => type === `urn:library:problem:${known}`);

        if (code) {
            return refusalKey(code);
        }

        return error instanceof HttpErrorResponse && error.status === 404 ? 'PAGES.REPAIRS.CREATE.GONE' : null;
    }

    private refuse(error: unknown): string | null {
        const refusal = this.refusal(error);

        if (refusal) {
            this.dialog.reload();
        }

        // the pressed button was off while it waited, the focus must not be lost with it
        this.focus(refusal ? '[data-field="number"] input' : '[data-action="save"] button');

        return refusal;
    }

    /** After the render: what gets the focus may be new on the screen. A number is selected, to be typed over. */
    private focus(selector: string): void {
        afterNextRender(() => {
            const element = this.host.nativeElement.querySelector<HTMLElement>(selector);
            element?.focus();
            element?.scrollIntoView({block: 'nearest'});

            if (element instanceof HTMLInputElement) {
                element.select();
            }
        }, {injector: this.injector});
    }
}
