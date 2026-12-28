import {HttpClient, httpResource} from '@angular/common/http';
import {inject} from '@angular/core';
import {timeout} from 'rxjs';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {WRITE_TIMEOUT_MS} from '@shared/api/write';
import {CategoryId} from '@shared/models/book-category';
import type {Reservation, SetAside} from '../reservations/reservations.api';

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

/** Who holds a lent copy and until when. */
export interface CopyLoan {
    reader: {id: number; ticket: string; name: string};
    /** `YYYY-MM-DD`, a day without a time. */
    dueDate: string;
    overdueDays: number;
}

export interface BookCopy {
    inventoryNumber: string;
    status: CopyStatus;
    condition: CopyCondition;
    /** Only of a written-off copy. */
    writeOff?: WriteOff;
    /** Only of a lent copy, and only the staff is told. */
    loan?: CopyLoan;
    /** Who a reserved copy waits for and until when. Only of a copy with a reservation, and only the staff is told. */
    setAside?: SetAside;
}

/**
 * A copy as the write-off answers: with the reservation it held, when it was set aside. That reservation is now
 * waiting again, with its place in the line, or set aside on another copy, with its number and last day.
 */
export interface WrittenOffCopy extends BookCopy {
    reservation?: Reservation;
}

/** The reservations of a book, as the page of the book lists them: the ones set aside first, then the line. */
export type BookReservations = Reservation[];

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

/** The open reservations of a book, for the staff only: no request without a number or for others. */
export function bookReservationsResource(id: () => number | undefined, staff: () => boolean) {
    const url = booksUrl();

    return httpResource<BookReservations>(() => {
        const book = id();

        return book === undefined || !staff() ? undefined : `${url}/${book}/reservations`;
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
            .post<WrittenOffCopy>(`${copiesUrl(id)}/${encodeURIComponent(inventoryNumber)}/write-off`, writeOff)
            .pipe(timeout(WRITE_TIMEOUT_MS)),
    };
}
