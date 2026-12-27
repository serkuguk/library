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
    linkedSignal,
    signal,
    viewChild,
} from '@angular/core';
import {Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

import {writeFailureKey} from '@shared/api/write';
import {dayFormat, toRecordNumber} from '@shared/utils';
import {ReaderDetails, readerLoansResource, readerResource, readerWrites} from '../readers.api';
import {readerToast} from '../reader-toast';
import {FROM_READER_FORM} from '../readers.navigation';
import {BlockDialogComponent} from './block-dialog/block-dialog.component';

/** The card of a reader: who it is, whether the staff has blocked them, and the books they have at home. */
@Component({
    selector: 'app-reader',
    imports: [RouterLink, TranslatePipe, ButtonComponent, BlockDialogComponent],
    templateUrl: './reader.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './reader.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReaderComponent {
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly injector = inject(Injector);
    private readonly writes = readerWrites();
    private readonly backLink = viewChild.required<ElementRef<HTMLAnchorElement>>('backLink');
    private readonly loansHeading = viewChild<ElementRef<HTMLElement>>('loansHeading');
    private readonly blockButton = viewChild('blockButton', {read: ElementRef<HTMLElement>});
    private readonly blockDialog = viewChild(BlockDialogComponent);
    private destroyed = false;

    /** The number of the reader, bound by the router. */
    readonly id = input<string>();

    private readonly number = computed(() => toRecordNumber(this.id()));
    protected readonly reader = readerResource(this.number);
    /** The card that was read last: it stays, with its open window, while a reread of it fails. */
    protected readonly shown = linkedSignal<
        {number: number | undefined; read: ReaderDetails | null}, ReaderDetails | null>({
        source: () => ({number: this.number(), read: this.reader.hasValue() ? this.reader.value() : null}),
        computation: ({number, read}, previous) =>
            read ?? (previous && previous.source.number === number ? previous.value : null),
    });
    /** A number the server refuses or does not know: asking again would not help. */
    protected readonly notFound = computed(() =>
        this.number() === undefined || this.reader.statusCode() === 400 || this.reader.statusCode() === 404);

    private readonly day = dayFormat();
    /** What is known about the reader, line by line. */
    protected readonly facts = computed(() => {
        const reader = this.shown();

        return !reader ? [] : [
            {label: 'PAGES.READER.PHONE', text: reader.phone},
            {label: 'PAGES.READER.EMAIL', text: reader.email},
            {label: 'PAGES.READER.BIRTH_DATE', text: reader.birthDate && this.day()(reader.birthDate)},
            {label: 'PAGES.READER.ADDRESS', text: reader.address},
            {label: 'PAGES.READER.REGISTERED', text: this.day()(reader.registeredAt)},
        ].filter(({text}) => text);
    });

    protected readonly onHand = readerLoansResource(this.number);
    protected readonly holdings = computed(() => this.onHand.hasValue() ? this.onHand.value() : null);
    /** The books at home, the nearest due day first, with their days in words. */
    protected readonly loans = computed(() => {
        const day = this.day();

        return (this.holdings()?.loans ?? []).map((loan) =>
            ({...loan, issuedOn: day(loan.issuedAt), dueOn: day(loan.dueDate)}));
    });

    protected readonly unblocking = signal(false);
    /** The key of why the reader could not be unblocked. */
    protected readonly message = signal<string | null>(null);

    /** Grey bars that stand for the page while the reader loads. */
    protected readonly bars = [1, 2, 3, 4, 5];

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        // the form is gone together with what had the focus, the way back takes it
        if (inject(Router).currentNavigation()?.extras.info === FROM_READER_FORM) {
            afterNextRender(() => this.backLink().nativeElement.focus());
        }
    }

    protected retry(): void {
        this.reader.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.backLink().nativeElement.focus();
    }

    protected retryLoans(): void {
        this.onHand.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.loansHeading()!.nativeElement.focus();
    }

    /** A block is asked about first, taking it away is not. */
    protected changeBlock(reader: ReaderDetails): void {
        this.message.set(null);

        if (reader.blocked) {
            this.unblock(reader);
        } else {
            // the window gives the focus back to what has it now, and not every browser gives it on a press
            this.focusBlockButton();
            this.blockDialog()!.open();
        }
    }

    private unblock({id, name}: ReaderDetails): void {
        if (this.unblocking()) {
            return;
        }

        this.unblocking.set(true);
        this.writes.setBlocked(id, false).subscribe({
            next: (reader) => {
                this.toast(this.translate.instant('PAGES.READER.UNBLOCK.DONE'));

                if (!this.destroyed) {
                    this.reader.set(reader);
                    this.settled();
                }
            },
            error: (error: unknown) => {
                const reason = writeFailureKey(error);

                // the card is gone, the message of the app says it
                if (this.destroyed) {
                    this.toast(this.translate.instant(reason), name, 'error');

                    return;
                }

                this.message.set(reason);
                this.reader.reload();
                this.settled();
            },
        });
    }

    private settled(): void {
        this.unblocking.set(false);
        // the button was off while it waited, the focus must not be lost with it
        afterNextRender(() => {
            if (!document.activeElement || document.activeElement === document.body) {
                this.focusBlockButton();
            }
        }, {injector: this.injector});
    }

    private focusBlockButton(): void {
        this.blockButton()?.nativeElement.querySelector('button')?.focus();
    }
}
