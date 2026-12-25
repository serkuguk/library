import {httpResource} from '@angular/common/http';
import {inject} from '@angular/core';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {CategoryId} from '@shared/models/book-category';

export const PAGE_SIZE = 10;

/** `'true'` keeps the books with a free copy, `'false'` the books with none. */
export type Availability = 'true' | 'false';

export interface BookQuery {
    q: string;
    category: CategoryId | null;
    available: Availability | null;
    /** From 1. */
    page: number;
}

export interface PageResponse<T> {
    items: T[];
    /** The page that came: the last one when the asked page is past the end. */
    page: number;
    size: number;
    total: number;
}

export interface BookSummary {
    id: number;
    title: string;
    author: string;
    category: CategoryId | null;
    year: number | null;
    isbn: string | null;
    totalCopies: number;
    /** Number of copies that are free now. */
    availableCopies: number;
}

export type CopyStatus = 'AVAILABLE' | 'BORROWED' | 'RESERVED' | 'REPAIR' | 'WRITTEN_OFF';

export type CopyCondition = 'GOOD' | 'SATISFACTORY' | 'DAMAGED';

export interface BookCopy {
    inventoryNumber: string;
    status: CopyStatus;
    condition: CopyCondition;
}

export interface BookDetails extends BookSummary {
    publisher: string | null;
    language: string | null;
    description: string | null;
    copies: BookCopy[];
}

const booksUrl = (): string => `${inject<EnvironmentInterface>(ENV).server_url}/books`;

/** The page of books the server finds for `query`. To be called where `inject()` works. */
export function booksResource(query: () => BookQuery) {
    const url = booksUrl();

    return httpResource<PageResponse<BookSummary>>(() => {
        const {q, category, available, page} = query();

        return {
            url,
            // what is not set is not sent
            params: {
                page,
                size: PAGE_SIZE,
                ...(q ? {q} : {}),
                ...(category ? {category} : {}),
                ...(available ? {available} : {}),
            },
        };
    });
}

/** One book with its copies, no request without a number. To be called where `inject()` works. */
export function bookResource(id: () => number | undefined) {
    const url = booksUrl();

    return httpResource<BookDetails>(() => {
        const book = id();

        return book === undefined ? undefined : `${url}/${book}`;
    });
}
