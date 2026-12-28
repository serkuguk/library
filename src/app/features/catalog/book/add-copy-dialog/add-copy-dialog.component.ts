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
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {BasicSelectComponent, ButtonComponent, DialogComponent, FormFieldComponent} from 'springest';
import {ToastService} from 'springest/toast';

import {unbroken, writeDialog} from '@shared/ui/write-dialog';
import {dayFormat} from '@shared/utils';
import {readerToast} from '@shared/ui/reader-toast';
import {BookCopy, BookDetails, catalogWrites, COPY_CONDITIONS, CopyCondition} from '../../catalog.api';
import {addedOutcome} from '../copy-outcome';

const CONDITION_KEYS = COPY_CONDITIONS.map((id) => `PAGES.BOOK.CONDITION.${id}`);

/** The window that adds one copy to the book; the server gives it its number. */
@Component({
    selector: 'app-add-copy-dialog',
    imports: [
        ReactiveFormsModule,
        TranslatePipe,
        DialogComponent,
        FormFieldComponent,
        BasicSelectComponent,
        ButtonComponent,
    ],
    templateUrl: './add-copy-dialog.component.html',
    styleUrls: ['../../../../shared/ui/_write-dialog.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AddCopyDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = inject(ToastService);
    /** The messages that name a person: they do not come after the end of the session. */
    private readonly personToast = readerToast();
    private readonly day = dayFormat();
    private destroyed = false;
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = catalogWrites();

    readonly book = input.required<BookDetails>();
    /** The card no longer shows what the catalogue holds. */
    readonly changed = output<void>();
    /** The copy is added; the page says for whom it was set aside, if it was. */
    readonly done = output<BookCopy>();

    private readonly dialog = writeDialog(() => this.changed.emit());
    readonly visible = this.dialog.visible;
    protected readonly sending = this.dialog.sending;
    protected readonly message = this.dialog.message;

    protected readonly form = new FormGroup({
        condition: new FormControl<CopyCondition>('GOOD', {nonNullable: true}),
    });

    private readonly labels = toSignal(
        this.translate.stream(CONDITION_KEYS).pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly conditionOptions = computed(() =>
        COPY_CONDITIONS.map((id) => ({id, label: this.labels()[`PAGES.BOOK.CONDITION.${id}`]})));

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);
    }

    open(): void {
        this.form.reset();
        this.dialog.open();
    }

    protected close(): void {
        this.dialog.close();
    }

    protected save(): void {
        if (this.sending()) {
            return;
        }

        const {id, title} = this.book();

        this.dialog.send(
            this.writes.addCopy(id, this.form.controls.condition.value),
            (copy) => this.added(copy),
            (error) => {
                // the pressed button was off while it waited, the focus must not be lost with it
                this.focusAction();

                return this.refusal(error);
            },
            (reason, error) => this.toast.mostrarToast(
                this.translate.instant(this.refusal(error) ?? reason), title, 'error'),
        );
    }

    /** A plain copy says so in a message; one that was set aside at once says for whom, in the page. */
    private added(copy: BookCopy): void {
        const outcome = addedOutcome(copy, this.day());

        if (!outcome) {
            this.toast.mostrarToast(
                this.translate.instant('PAGES.BOOK.ADD_COPY.DONE', {number: unbroken(copy.inventoryNumber)}));
        } else if (this.destroyed) {
            // the page is gone, the message of the app says it, while the one who is there is
            this.personToast(this.translate.instant(outcome.key, outcome.params));
        } else {
            this.done.emit(copy);
        }
    }

    private refusal(error: unknown): string | null {
        return error instanceof HttpErrorResponse && error.status === 404 ? 'PAGES.BOOK.NOT_FOUND' : null;
    }

    private focusAction(): void {
        afterNextRender(() => this.host.nativeElement
            .querySelector<HTMLElement>('[data-action="save"] button')?.focus(), {injector: this.injector});
    }
}
