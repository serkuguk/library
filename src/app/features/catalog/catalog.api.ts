import {HttpClient, HttpErrorResponse, httpResource} from '@angular/common/http';
import {inject} from '@angular/core';
import {timeout, TimeoutError} from 'rxjs';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {CategoryId} from '@shared/models/book-category';

export const PAGE_SIZE = 10;

/** A form or a dialog waits this long for the answer to what it has sent. */
const WRITE_TIMEOUT_MS = 15000;

/** The languages a book is written in; a book kept with another one shows it as it came. */
export const LANGUAGES = ['ES', 'EN', 'RU'] as const;

export type Language = typeof LANGUAGES[number];

export const COPY_CONDITIONS = ['GOOD', 'SATISFACTORY', 'DAMAGED'] as const;

export const WRITE_OFF_REASONS = ['IRREPARABLE', 'LOST', 'WORN', 'OBSOLETE', 'OTHER'] as const;

export type WriteOffReason = typeof WRITE_OFF_REASONS[number];

/** The `type` of the refusals of a write that a form or a dialog tells apart. */
export const PROBLEM = {
    isbnTaken: 'urn:library:problem:isbn-taken',
    bookChanged: 'urn:library:problem:book-changed',
    copyInUse: 'urn:library:problem:copy-in-use',
    copyWrittenOff: 'urn:library:problem:copy-written-off',
} as const;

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

export type CopyCondition = typeof COPY_CONDITIONS[number];

export interface WriteOff {
    reason: WriteOffReason;
    note: string | null;
    /** `YYYY-MM-DD`, a day without a time. */
    date: string;
}

export interface BookCopy {
    inventoryNumber: string;
    status: CopyStatus;
    condition: CopyCondition;
    /** Only of a written-off copy. */
    writeOff?: WriteOff;
}

export interface BookDetails extends BookSummary {
    publisher: string | null;
    language: string | null;
    description: string | null;
    /** What a change has to name, so that it does not overwrite one made meanwhile. */
    version: number;
    copies: BookCopy[];
}

/** The fields of a book as they are sent; what is not set goes as `null`. */
export interface BookData {
    title: string;
    author: string;
    category: CategoryId | null;
    year: number | null;
    isbn: string | null;
    publisher: string | null;
    language: Language;
    description: string | null;
}

export interface NewBook extends BookData {
    initialCopies: number;
    /** `null` when there are no copies to describe. */
    condition: CopyCondition | null;
}

export interface BookChange extends BookData {
    version: number;
}

export interface NewWriteOff {
    reason: WriteOffReason;
    note: string | null;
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

/**
 * The requests that change the catalogue, and the fresh read that follows a refused change. To be
 * called where `inject()` works.
 */
export function catalogWrites() {
    const http = inject(HttpClient);
    const url = booksUrl();
    const copiesUrl = (id: number): string => `${url}/${id}/copies`;

    return {
        createBook: (book: NewBook) => http.post<BookDetails>(url, book).pipe(timeout(WRITE_TIMEOUT_MS)),
        updateBook: (id: number, book: BookChange) =>
            http.put<BookDetails>(`${url}/${id}`, book).pipe(timeout(WRITE_TIMEOUT_MS)),
        readBook: (id: number) => http.get<BookDetails>(`${url}/${id}`).pipe(timeout(WRITE_TIMEOUT_MS)),
        addCopy: (id: number, condition: CopyCondition) =>
            http.post<BookCopy>(copiesUrl(id), {condition}).pipe(timeout(WRITE_TIMEOUT_MS)),
        writeOffCopy: (id: number, inventoryNumber: string, writeOff: NewWriteOff) => http
            .post<BookCopy>(`${copiesUrl(id)}/${encodeURIComponent(inventoryNumber)}/write-off`, writeOff)
            .pipe(timeout(WRITE_TIMEOUT_MS)),
    };
}

/** Which of `PROBLEM` the server has named, when it has named one. */
export const problemType = (error: unknown): string | undefined =>
    error instanceof HttpErrorResponse ? error.error?.type : undefined;

/** The words for a failed write that the screen does not treat in a way of its own. */
export function writeFailureKey(error: unknown): string {
    const status = error instanceof HttpErrorResponse ? error.status : undefined;

    if (error instanceof TimeoutError || status === 0) {
        return 'ERRORS.SAVE_NO_ANSWER';
    }

    if (status === 400) {
        return 'ERRORS.SAVE_INVALID';
    }

    return status === 403 ? 'ERRORS.SAVE_FORBIDDEN' : 'ERRORS.SAVE_FAILED';
}
