import {BreakpointObserver} from '@angular/cdk/layout';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    input,
    output,
    viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {ButtonComponent} from 'springest';

import {BookCopy, BookDetails, CopyStatus} from '../../catalog.api';
import {AddCopyDialogComponent} from '../add-copy-dialog/add-copy-dialog.component';
import {WriteOffDialogComponent} from '../write-off-dialog/write-off-dialog.component';

const PHONE = '(max-width: 768px)';
/** A copy that is with a reader, or waits for one, cannot leave the library. */
const CAN_BE_WRITTEN_OFF: CopyStatus[] = ['AVAILABLE', 'REPAIR'];

/** The copies of a book; who keeps the catalogue adds and writes them off here. */
@Component({
    selector: 'app-book-copies',
    imports: [TranslatePipe, ButtonComponent, AddCopyDialogComponent, WriteOffDialogComponent],
    templateUrl: './book-copies.component.html',
    styleUrls: ['../../_catalog-shared.scss', './book-copies.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookCopiesComponent {
    private readonly translate = inject(TranslateService);
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
    private readonly addDialog = viewChild<AddCopyDialogComponent>('addDialog');
    private readonly writeOffDialog = viewChild<WriteOffDialogComponent>('writeOffDialog');
    /** The button that has opened a window. */
    private opener: HTMLElement | null = null;

    readonly book = input.required<BookDetails>();
    readonly staff = input(false);
    /** The card no longer shows what the catalogue holds. */
    readonly changed = output<void>();

    protected readonly phone = toSignal(
        inject(BreakpointObserver).observe(PHONE).pipe(map((state) => state.matches)),
        {initialValue: false},
    );

    /** A day without a time: read and written in the same zone, so that it stays that day. */
    private readonly dates = computed(() => new Intl.DateTimeFormat(
        this.translate.currentLang() === 'en' ? 'en-GB' : 'es-ES',
        {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'},
    ));
    protected readonly copies = computed(() => this.book().copies.map((copy) => ({
        ...copy,
        writtenOffOn: copy.writeOff && this.dates().format(new Date(copy.writeOff.date)),
        canBeWrittenOff: CAN_BE_WRITTEN_OFF.includes(copy.status),
    })));

    constructor() {
        // the button that opened a window may be gone once the card is read again
        afterRenderEffect(() => {
            this.book();

            if (this.addDialog()?.visible() || this.writeOffDialog()?.visible()) {
                return;
            }

            const focused = document.activeElement;
            // nothing has the focus, or something of the window that is going away
            const lost = !focused || focused === document.body || !!focused.closest('[role="dialog"]');

            if (this.opener && !this.opener.isConnected && lost) {
                this.opener = null;
                this.heading().nativeElement.focus();
            }
        });
    }

    protected addCopy(event: Event): void {
        this.keepOpener(event);
        this.addDialog()!.open();
    }

    protected writeOff(copy: BookCopy, event: Event): void {
        this.keepOpener(event);
        this.writeOffDialog()!.open(copy);
    }

    /** The window gives the focus back to what has it now, and not every browser gives it on a press. */
    private keepOpener(event: Event): void {
        this.opener = (event.target as HTMLElement).closest('button');
        this.opener?.focus();
    }
}
