import {ChangeDetectionStrategy, Component, input} from '@angular/core';

/** The colours the theme has for a cover: `--color-cover-1` to `--color-cover-6`. */
export type CoverColor = 1 | 2 | 3 | 4 | 5 | 6;

const COVER_COLORS = 6;

/**
 * The colour of the cover of a book, the same one every time for the same number of the book. A number that is no
 * number takes the first colour.
 */
export function coverColor(bookId: number): CoverColor {
    return (Number.isFinite(bookId) ? Math.abs(Math.trunc(bookId)) % COVER_COLORS + 1 : 1) as CoverColor;
}

/**
 * A cover drawn from the title and the author, until a book has a picture. It takes the width of what holds it and is
 * two thirds as wide as it is high. It is decoration: the title and the author stand next to it as text.
 */
@Component({
    selector: 'app-book-cover',
    templateUrl: './book-cover.component.html',
    styleUrl: './book-cover.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookCoverComponent {
    readonly title = input.required<string>();
    readonly author = input.required<string>();
    readonly color = input.required<CoverColor>();
    /** A narrow cover in a list: the title in small letters, without the author, which stands next to it as text. */
    readonly small = input(false);
    /** The big cover of the page of a book: the title and the author in the letters of a page, not of a card. */
    readonly large = input(false);
}
