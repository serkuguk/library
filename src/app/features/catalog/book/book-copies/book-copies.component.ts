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
    signal,
    viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {ButtonComponent} from 'springest';

import {dayFormat, wholeDay} from '@shared/utils';
import {NumberedTextComponent} from '@shared/ui/numbered-text/numbered-text.component';
import {Outcome} from '../../../reservations/reservation-outcome';
import {BookCopy, BookDetails, CopyStatus, WrittenOffCopy} from '../../catalog.api';
import {AddCopyDialogComponent} from '../add-copy-dialog/add-copy-dialog.component';
import {addedOutcome, writtenOffOutcome} from '../copy-outcome';
import {WriteOffDialogComponent} from '../write-off-dialog/write-off-dialog.component';

const PHONE = '(max-width: 768px)';
/** A copy that is with a reader cannot leave the library; one that waits for a reader can, and the reader is told. */
const CAN_BE_WRITTEN_OFF: CopyStatus[] = ['AVAILABLE', 'REPAIR', 'RESERVED'];

/** The copies of a book; who keeps the catalogue adds, lends and writes them off here, and sees who holds one. */
@Component({
    selector: 'app-book-copies',
    imports: [
        RouterLink,
        TranslatePipe,
        ButtonComponent,
        AddCopyDialogComponent,
        WriteOffDialogComponent,
        NumberedTextComponent,
    ],
    templateUrl: './book-copies.component.html',
    styleUrls: ['../../../../shared/ui/_record.scss', './book-copies.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookCopiesComponent {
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

    private readonly day = dayFormat();
    protected readonly copies = computed(() => this.book().copies.map((copy) => ({
        ...copy,
        writtenOffOn: copy.writeOff && this.day()(copy.writeOff.date),
        canBeWrittenOff: CAN_BE_WRITTEN_OFF.includes(copy.status),
        canBeLent: copy.status === 'AVAILABLE',
        // only the staff is shown who holds a copy, whatever the answer carries
        held: this.staff() && copy.loan ? {...copy.loan, dueOn: this.day()(copy.loan.dueDate)} : null,
        // and for whom one is set aside
        heldFor: this.staff() && copy.setAside
            ? {...copy.setAside, until: wholeDay(this.day()(copy.setAside.readyUntil))}
            : null,
    })));

    /** How the last change of the copies ended, when it moved a reservation; it stays until the next action. */
    protected readonly outcome = signal<Outcome | null>(null);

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
        this.outcome.set(null);
        this.keepOpener(event);
        this.addDialog()!.open();
    }

    protected writeOff(copy: BookCopy, event: Event): void {
        this.outcome.set(null);
        this.keepOpener(event);
        this.writeOffDialog()!.open(copy);
    }

    protected added(copy: BookCopy): void {
        this.outcome.set(addedOutcome(copy, this.day()));
    }

    protected writtenOff(copy: WrittenOffCopy): void {
        this.outcome.set(writtenOffOutcome(copy, this.day()));
    }

    /** The window gives the focus back to what has it now, and not every browser gives it on a press. */
    private keepOpener(event: Event): void {
        this.opener = (event.target as HTMLElement).closest('button');
        this.opener?.focus();
    }
}
