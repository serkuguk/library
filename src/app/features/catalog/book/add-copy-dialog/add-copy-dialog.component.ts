import {HttpErrorResponse} from '@angular/common/http';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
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

import {BookDetails, catalogWrites, COPY_CONDITIONS, CopyCondition} from '../../catalog.api';
import {unbroken, writeDialog} from '@shared/ui/write-dialog';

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
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = catalogWrites();

    readonly book = input.required<BookDetails>();
    /** The card no longer shows what the catalogue holds. */
    readonly changed = output<void>();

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
            ({inventoryNumber}) => this.toast.mostrarToast(
                this.translate.instant('PAGES.BOOK.ADD_COPY.DONE', {number: unbroken(inventoryNumber)})),
            (error) => {
                // the pressed button was off while it waited, the focus must not be lost with it
                this.focusAction();

                return this.refusal(error);
            },
            (reason, error) => this.toast.mostrarToast(
                this.translate.instant(this.refusal(error) ?? reason), title, 'error'),
        );
    }

    private refusal(error: unknown): string | null {
        return error instanceof HttpErrorResponse && error.status === 404 ? 'PAGES.BOOK.NOT_FOUND' : null;
    }

    private focusAction(): void {
        afterNextRender(() => this.host.nativeElement
            .querySelector<HTMLElement>('[data-action="save"] button')?.focus(), {injector: this.injector});
    }
}
