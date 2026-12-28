import {HttpErrorResponse} from '@angular/common/http';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    inject,
    Injector,
    input,
    output,
} from '@angular/core';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ButtonComponent, DialogComponent} from 'springest';

import {writeDialog} from '@shared/ui/write-dialog';
import {readerToast} from '@shared/ui/reader-toast';
import {ReaderDetails, readerWrites} from '../../readers.api';

/** The window that asks before a reader is blocked. */
@Component({
    selector: 'app-block-dialog',
    imports: [TranslatePipe, DialogComponent, ButtonComponent],
    templateUrl: './block-dialog.component.html',
    styleUrls: ['../../../../shared/ui/_write-dialog.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BlockDialogComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    private readonly writes = readerWrites();

    readonly reader = input.required<ReaderDetails>();
    /** The card no longer shows what the library holds. */
    readonly changed = output<void>();

    private readonly dialog = writeDialog(() => this.changed.emit());
    protected readonly visible = this.dialog.visible;
    protected readonly sending = this.dialog.sending;
    protected readonly message = this.dialog.message;

    open(): void {
        this.dialog.open();
    }

    protected close(): void {
        this.dialog.close();
    }

    protected save(): void {
        if (this.sending()) {
            return;
        }

        const {id, name} = this.reader();

        this.dialog.send(
            this.writes.setBlocked(id, true),
            () => this.toast(this.translate.instant('PAGES.READER.BLOCK.DONE')),
            (error) => {
                // the pressed button was off while it waited, the focus must not be lost with it
                this.focusAction();

                return error instanceof HttpErrorResponse && error.status === 404 ? 'PAGES.READER.NOT_FOUND' : null;
            },
            (reason) => this.toast(this.translate.instant(reason), name, 'error'),
        );
    }

    private focusAction(): void {
        afterNextRender(() => this.host.nativeElement
            .querySelector<HTMLElement>('[data-action="save"] button')?.focus(), {injector: this.injector});
    }
}
