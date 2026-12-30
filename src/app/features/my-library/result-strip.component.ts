import {ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, viewChild} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';

import {readerToast} from '@shared/ui/reader-toast';
import {libraryDays} from './my-library.format';
import {MyLibraryState} from './my-library.state';
import {resultText, toldByStrip, WORDS, whyKey} from './my-library.text';

/**
 * How the last write of the page ended, in words, under the header and in sight from any line; and, on a page of books
 * that has a ban on reserving, the reason of the ban, which cannot be closed. One for a page: it takes `MyLibraryState`
 * from the page. It also takes the end of a write that comes after the page was left, and tells it by the message of the
 * app. `focus()` moves the focus to the result: the page does it when the line that was pressed is no longer there.
 */
@Component({
    selector: 'app-result-strip',
    imports: [RouterLink, TranslatePipe],
    templateUrl: './result-strip.component.html',
    styleUrl: './result-strip.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResultStripComponent {
    private readonly state = inject(MyLibraryState);
    private readonly translate = inject(TranslateService);
    private readonly days = libraryDays();
    private readonly strip = viewChild<ElementRef<HTMLElement>>('strip');

    /** Tells why no book can be reserved, when that is so: for a page of books, not for the cabinet, which says it itself. */
    readonly ban = input(false);

    /** What the last write came to, in words; `null` when there is nothing to tell. */
    protected readonly result = computed(() => {
        const result = this.state.result();

        return result && toldByStrip(result) ? resultText(result, this.translate, this.days()) : null;
    });

    /** The reason the reader may not reserve now: a restriction of the reader or the limit of reservations. */
    protected readonly banned = computed(() => {
        const refusal = this.ban() ? this.state.reservations.data()?.refusal : null;

        return refusal ? {
            key: `${WORDS}.BAN.${refusal === 'reservation-limit' ? 'LIMIT' : 'RESTRICTED'}`,
            why: whyKey(refusal),
        } : null;
    });

    constructor() {
        const toast = readerToast();

        // the page is gone and nobody is there to read the strip
        this.state.whenLeft((result) => {
            const {text, bad} = resultText(result, this.translate, this.days());

            toast(text, null, bad ? 'error' : undefined);
        });
    }

    /** Moves the focus to the result, when there is one. */
    focus(): void {
        this.strip()?.nativeElement.focus();
    }

    protected dismiss(): void {
        this.state.dismiss();
    }
}
