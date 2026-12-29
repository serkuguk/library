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
    input,
    output,
    signal,
} from '@angular/core';
import {takeUntilDestroyed, toSignal} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {ButtonComponent, DialogComponent, FormFieldComponent, SegmentedControlComponent, TextareaComponent} from 'springest';
import {ToastService} from 'springest/toast';

import {problemType} from '@shared/api/write';
import {unbroken, writeDialog} from '@shared/ui/write-dialog';
import {dayFormat, trimmedText} from '@shared/utils';
import {readerToast} from '@shared/ui/reader-toast';
import {
    BookCopy,
    BookDetails,
    catalogWrites,
    PROBLEM,
    WRITE_OFF_REASONS,
    WriteOffReason,
    WrittenOffCopy,
} from '../../catalog.api';
import {writtenOffOutcome} from '../copy-outcome';

const NOTE_LENGTH = 500;

const REASON_KEYS = WRITE_OFF_REASONS.map((id) => `PAGES.BOOK.WRITE_OFF.REASON.${id}`);

/** The window that writes a copy off, for good. */
@Component({
    selector: 'app-write-off-dialog',
    imports: [
        ReactiveFormsModule,
        TranslatePipe,
        DialogComponent,
        FormFieldComponent,
        SegmentedControlComponent,
        TextareaComponent,
        ButtonComponent,
    ],
    templateUrl: './write-off-dialog.component.html',
    styleUrls: ['../../../../shared/ui/_write-dialog.scss', './write-off-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class WriteOffDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = inject(ToastService);
    /** The messages that name a person: they do not come after the end of the session. */
    private readonly personToast = readerToast();
    private readonly day = dayFormat();
    private destroyed = false;
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = catalogWrites();

    /** What the window reads of the book: the board of the repairs knows no more of it. */
    readonly book = input.required<Pick<BookDetails, 'id' | 'title' | 'copies'>>();
    /** The page says the outcome of every write-off itself: the window then shows no message of its own. */
    readonly ownOutcome = input(false);
    /** The card no longer shows what the catalogue holds. */
    readonly changed = output<void>();
    /**
     * The copy is written off; the page says what became of the reservation it held, if it did. With `ownOutcome`
     * every write-off is told here.
     */
    readonly done = output<WrittenOffCopy>();

    private readonly dialog = writeDialog(() => this.changed.emit());
    readonly visible = this.dialog.visible;
    protected readonly sending = this.dialog.sending;
    protected readonly message = this.dialog.message;

    /** The copy the window was opened for, as it was then. */
    protected readonly copy = signal<Pick<BookCopy, 'inventoryNumber' | 'setAside'> | null>(null);
    /** The server has said the copy cannot be written off, there is nothing left but to close. */
    protected readonly refused = signal(false);

    protected readonly form = new FormGroup({
        reason: new FormControl<WriteOffReason | null>(null, {validators: Validators.required}),
        note: new FormControl('', {nonNullable: true, validators: trimmedText(NOTE_LENGTH)}),
    });

    private readonly reason = toSignal(this.form.controls.reason.valueChanges, {initialValue: null});
    /** Only "another reason" has to be explained. */
    protected readonly noteRequired = computed(() => this.reason() === 'OTHER');

    private readonly labels = toSignal(
        this.translate.stream(REASON_KEYS).pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly reasonOptions = computed(() =>
        WRITE_OFF_REASONS.map((id) => ({value: id, label: this.labels()[`PAGES.BOOK.WRITE_OFF.REASON.${id}`] ?? id})));

    /** What the window tells beforehand of a copy that is set aside: the reader goes back to the line, or gets another copy. */
    protected readonly held = computed(() => {
        const copy = this.copy();

        if (!copy?.setAside) {
            return null;
        }

        const another = this.book().copies
            .some(({inventoryNumber, status}) => status === 'AVAILABLE' && inventoryNumber !== copy.inventoryNumber);

        return {
            name: copy.setAside.reader.name,
            fate: another ? 'PAGES.BOOK.WRITE_OFF.FATE_OTHER' : 'PAGES.BOOK.WRITE_OFF.FATE_QUEUE',
        };
    });

    protected readonly maxNote = NOTE_LENGTH;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        const {reason, note} = this.form.controls;

        reason.valueChanges.pipe(takeUntilDestroyed()).subscribe((chosen) => {
            note.setValidators(trimmedText(NOTE_LENGTH, chosen === 'OTHER'));
            note.updateValueAndValidity();
        });
    }

    open(copy: Pick<BookCopy, 'inventoryNumber' | 'setAside'>): void {
        this.copy.set(copy);
        this.refused.set(false);
        this.form.reset();
        this.dialog.open();
    }

    protected close(): void {
        this.dialog.close();
    }

    protected save(): void {
        if (this.sending() || this.refused()) {
            return;
        }

        const {reason, note} = this.form.controls;

        if (this.form.invalid) {
            this.form.markAllAsTouched();
            this.focus(reason.invalid
                ? '[data-field="reason"] [role="button"]'
                : '[data-field="note"] textarea');

            return;
        }

        const number = this.copy()!.inventoryNumber;

        this.dialog.send(
            this.writes.writeOffCopy(this.book().id, number,
                // only a valid form is sent, and a valid one names a reason
                {reason: reason.value!, note: note.value.trim() || null}),
            (written) => this.written(written),
            (error) => this.refuse(error),
            (reason, error) => this.toast.mostrarToast(
                this.translate.instant(this.refusal(error) ?? reason), unbroken(number), 'error'),
        );
    }

    /** A plain write-off says so in a message; one that moved a reservation says what became of it, in the page. */
    private written(copy: WrittenOffCopy): void {
        const outcome = writtenOffOutcome(copy, this.day());

        if (!outcome) {
            if (this.ownOutcome() && !this.destroyed) {
                this.done.emit(copy);

                return;
            }

            this.toast.mostrarToast(
                this.translate.instant('PAGES.BOOK.WRITE_OFF.DONE', {number: unbroken(copy.inventoryNumber)}));

            return;
        }

        if (this.destroyed) {
            // the page is gone, the message of the app says it, while the one who is there is
            this.personToast(this.translate.instant(outcome.key, outcome.params));

            return;
        }

        this.done.emit(copy);
    }

    /** The words for a copy that is not as the card showed it. */
    private refusal(error: unknown): string | null {
        if (error instanceof HttpErrorResponse && error.status === 404) {
            return 'PAGES.BOOK.WRITE_OFF.GONE';
        }

        switch (problemType(error)) {
            case PROBLEM.copyInUse:
                return 'PAGES.BOOK.WRITE_OFF.IN_USE';
            case PROBLEM.copyWrittenOff:
                return 'PAGES.BOOK.WRITE_OFF.ALREADY';
            default:
                return null;
        }
    }

    /** A copy that is not as the card showed it leaves nothing but to close; the card is then read again. */
    private refuse(error: unknown): string | null {
        const message = this.refusal(error);
        this.refused.set(message !== null);

        if (message) {
            this.dialog.reload();
        }

        // the pressed button was off while it waited, the focus must not be lost with it
        this.focus(`[data-action="${this.refused() ? 'cancel' : 'save'}"] button`);

        return message;
    }

    /** After the render, so that a field is read together with its error. */
    private focus(selector: string): void {
        afterNextRender(() => {
            const element = this.host.nativeElement.querySelector<HTMLElement>(selector);
            element?.focus();
            // the error stands under the field, and the window may show the field alone
            element?.closest('app-form-field')?.scrollIntoView({block: 'nearest'});
        }, {injector: this.injector});
    }
}
