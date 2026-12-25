import {CategoryId} from '@pages/landing/landing.mock';

export interface CatalogBook {
    title: string;
    author: string;
    category: CategoryId;
    year: number;
    isbn: string;
    copies: number;
    /** Number of copies that are free now. */
    available: number;
}

/** `'true'` keeps the books with a free copy, `'false'` the books with every copy lent. */
export type Availability = 'true' | 'false';

export interface CatalogFilter {
    query: string;
    category: CategoryId | null;
    available: Availability | null;
}

/** Without case and accents. */
const normalize = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const withoutSeparators = (isbn: string): string => isbn.replace(/[-\s]/g, '');

export function findBooks(books: CatalogBook[], {query, category, available}: CatalogFilter): CatalogBook[] {
    const text = normalize(query.trim());
    const number = withoutSeparators(text);
    const isNumber = /^\d+x?$/.test(number);

    return books.filter((book) =>
        (!category || book.category === category)
        && (!available || (book.available > 0) === (available === 'true'))
        && (!text
            || normalize(book.title).includes(text)
            || normalize(book.author).includes(text)
            || (isNumber && withoutSeparators(book.isbn).toLowerCase().includes(number))));
}
