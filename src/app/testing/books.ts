import type {BookDetails, BookSummary} from '@pages/catalog/catalog.api';
import type {PageResponse} from '@shared/api/page';

/** Books as the API sends them, for the tests. */
export function book(id: number, data: Partial<BookSummary> = {}): BookSummary {
    return {
        id,
        title: `Libro ${id}`,
        author: `Autor ${id}`,
        category: 'NOVEL',
        year: 1900 + id,
        isbn: `978-84-0000-${String(id).padStart(3, '0')}-0`,
        totalCopies: 2,
        availableCopies: 1,
        ...data,
    };
}

export const books = (count: number, from = 1): BookSummary[] =>
    Array.from({length: count}, (_, index) => book(from + index));

export function bookPage(items: BookSummary[], total = items.length, page = 1): PageResponse<BookSummary> {
    return {items, page, size: 10, total};
}

export function bookDetails(id: number, data: Partial<BookDetails> = {}): BookDetails {
    return {
        ...book(id),
        publisher: 'Editorial de prueba',
        language: 'ES',
        description: 'Una historia de prueba.',
        version: 0,
        copies: [{inventoryNumber: 'INV-2026-0001', status: 'AVAILABLE', condition: 'GOOD'}],
        ...data,
    };
}
