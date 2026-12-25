import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    input,
    linkedSignal,
    viewChild,
} from '@angular/core';
import {Params, Router, RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

import {isStaff} from '@core/auth/staff';
import {categoryKey} from '@shared/models/book-category';
import {toRecordNumber} from '@shared/utils';
import {BookDetails, bookResource, LANGUAGES} from '../catalog.api';
import {FROM_BOOK_FORM} from '../catalog.navigation';
import {BookCopiesComponent} from './book-copies/book-copies.component';

/** A line of what is known about the book: a text of the book, or a key of a translation. */
interface Fact {
    label: string;
    key?: string;
    text?: string | number;
}

/** A text of the book, or nothing when the field holds none: empty, or only spaces. */
const written = (value: string | null): string | undefined => value?.trim() || undefined;

const factsOf = ({category, year, isbn, publisher, language}: BookDetails): Fact[] => {
    const code = written(language);

    return [
        {label: 'PAGES.CATALOG.COL.CATEGORY', key: category ? categoryKey(category) : undefined},
        {label: 'PAGES.CATALOG.COL.YEAR', text: year ?? undefined},
        {label: 'PAGES.CATALOG.COL.ISBN', text: written(isbn)},
        {label: 'PAGES.BOOK.PUBLISHER', text: written(publisher)},
        {
            label: 'PAGES.BOOK.LANGUAGE_LABEL',
            ...(code && (LANGUAGES as readonly string[]).includes(code)
                ? {key: `PAGES.BOOK.LANGUAGE.${code}`}
                : {text: code}),
        },
    ].filter((fact) => fact.key || fact.text !== undefined);
};

@Component({
    selector: 'app-book',
    imports: [RouterLink, TranslatePipe, ButtonComponent, BookCopiesComponent],
    templateUrl: './book.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './book.component.scss'],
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

    private readonly number = computed(() => toRecordNumber(this.id()));
    protected readonly book = bookResource(this.number);
    /** Only they are offered to change the book and its copies. */
    protected readonly staff = isStaff();
    /** The card that was read last: it stays, with its open window, while a reread of it fails. */
    protected readonly shown = linkedSignal<{number: number | undefined; read: BookDetails | null}, BookDetails | null>({
        source: () => ({number: this.number(), read: this.book.hasValue() ? this.book.value() : null}),
        computation: ({number, read}, previous) =>
            read ?? (previous && previous.source.number === number ? previous.value : null),
    });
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

    constructor() {
        // the form is gone together with what had the focus, the way back takes it
        if (inject(Router).currentNavigation()?.extras.info === FROM_BOOK_FORM) {
            afterNextRender(() => this.backLink().nativeElement.focus());
        }
    }

    protected retry(): void {
        this.book.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.backLink().nativeElement.focus();
    }
}
