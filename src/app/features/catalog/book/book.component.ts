import {ChangeDetectionStrategy, Component, computed, ElementRef, input, viewChild} from '@angular/core';
import {Params, RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

import {categoryKey} from '@shared/models/book-category';
import {BookDetails, bookResource} from '../catalog.api';

/** The languages that are written out; another one is shown as it came. */
const LANGUAGES = ['ES', 'EN', 'RU'];

/** A line of what is known about the book: a text of the book, or a key of a translation. */
interface Fact {
    label: string;
    key?: string;
    text?: string | number;
}

/** The address is written by hand too: anything but a whole number names no book. */
const toBookNumber = (value: string | undefined): number | undefined => {
    const number = value && /^\d+$/.test(value) ? Number(value) : NaN;

    return Number.isSafeInteger(number) ? number : undefined;
};

const factsOf = ({category, year, isbn, publisher, language}: BookDetails): Fact[] => [
    {label: 'PAGES.CATALOG.COL.CATEGORY', key: category ? categoryKey(category) : undefined},
    {label: 'PAGES.CATALOG.COL.YEAR', text: year ?? undefined},
    {label: 'PAGES.CATALOG.COL.ISBN', text: isbn ?? undefined},
    {label: 'PAGES.BOOK.PUBLISHER', text: publisher ?? undefined},
    {
        label: 'PAGES.BOOK.LANGUAGE_LABEL',
        ...(language && LANGUAGES.includes(language)
            ? {key: `PAGES.BOOK.LANGUAGE.${language}`}
            : {text: language ?? undefined}),
    },
].filter((fact) => fact.key || fact.text !== undefined);

@Component({
    selector: 'app-book',
    imports: [RouterLink, TranslatePipe, ButtonComponent],
    templateUrl: './book.component.html',
    styleUrls: ['../_catalog-shared.scss', './book.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookComponent {
    private readonly backLink = viewChild.required<ElementRef<HTMLAnchorElement>>('backLink');

    /** The number of the book, bound by the router. */
    readonly id = input<string>();
    /** The search of the catalogue the book was opened from, only to go back to it. */
    readonly q = input<string>();
    readonly category = input<string>();
    readonly available = input<string>();
    readonly page = input<string>();

    private readonly number = computed(() => toBookNumber(this.id()));
    protected readonly book = bookResource(this.number);
    protected readonly shown = computed(() => this.book.hasValue() ? this.book.value() : null);
    /** A number the server refuses or does not know: asking again would not help. */
    protected readonly notFound = computed(() =>
        this.number() === undefined || this.book.statusCode() === 400 || this.book.statusCode() === 404);
    protected readonly facts = computed(() => {
        const book = this.shown();

        return book ? factsOf(book) : [];
    });
    protected readonly backParams = computed<Params>(() => ({
        q: this.q(),
        category: this.category(),
        available: this.available(),
        page: this.page(),
    }));

    /** Grey bars that stand for the page while the book loads. */
    protected readonly bars = [1, 2, 3, 4, 5];

    protected retry(): void {
        this.book.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.backLink().nativeElement.focus();
    }
}
