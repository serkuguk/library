import {HttpClient, httpResource} from '@angular/common/http';
import {inject} from '@angular/core';
import {timeout} from 'rxjs';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {WRITE_TIMEOUT_MS} from '@shared/api/write';

// This section takes nothing from `readers`, `catalog` or `loans`: they take its windows, requests and types (AD-10).
// What it needs of them is written here in its own narrow types.

/** The lists the page shows. */
export const RESERVATION_LISTS = ['READY', 'WAITING', 'EXPIRED'] as const;

export type ReservationList = typeof RESERVATION_LISTS[number];

export type ReservationStatus = ReservationList | 'FULFILLED' | 'CANCELLED';

/** What a copy is now, as the lists and the answers say it. */
export type HeldCopyStatus = 'AVAILABLE' | 'BORROWED' | 'RESERVED' | 'REPAIR' | 'WRITTEN_OFF';

/** The last part of the `type` of the refusals of a new reservation, in the order the server tries them. */
export const RESERVE_REFUSALS = [
    'reservation-exists',
    'book-on-hand',
    'book-no-copies',
    'reader-blocked',
    'reader-inactive',
    'reader-overdue',
    'reader-temporarily-blocked',
    'reader-debt',
    'reservation-limit',
] as const;

export type ReserveRefusal = typeof RESERVE_REFUSALS[number];

/** The last part of the `type` of the refusal of a cancel. */
export const CANCEL_REFUSAL = 'reservation-closed';

/** A reader as the reservations name one. */
export interface ReservationReader {
    id: number;
    ticket: string;
    name: string;
}

export interface ReservationBook {
    id: number;
    title: string;
    author: string;
}

/** Who a copy is set aside for, and the last day it waits, that day included. Only the staff is told. */
export interface SetAside {
    reader: ReservationReader;
    /** `YYYY-MM-DD`, a day without a time. */
    readyUntil: string;
}

/** A reservation in every answer of the server. What it has not got is not there. */
export interface Reservation {
    id: number;
    status: ReservationStatus;
    book: ReservationBook;
    reader: ReservationReader;
    /** `YYYY-MM-DD`, a day without a time, as the days below. */
    reservedOn: string;
    /** Of a ready one, and of a closed one that had a copy. */
    inventoryNumber?: string;
    readyUntil?: string;
    /** From 1, among those who wait for the book. Only of a waiting one. */
    queuePlace?: number;
    /** What the copy is now. Only of an expired one. */
    copyStatus?: HeldCopyStatus;
}

/** What became of a copy that stopped waiting for a reader: where to put the book. */
export interface FreedCopy {
    inventoryNumber: string;
    status: HeldCopyStatus;
    /** The next one in the line, when there is one. */
    setAside?: SetAside;
}

/** The answer to a cancel: the reservation as it is now, and the copy it held, if any. */
export interface CancelledReservation extends Reservation {
    freedCopy?: FreedCopy;
}

export interface ReservationQuery {
    status: ReservationList;
    /** From 1. */
    page: number;
}

/** A reader found for a new reservation, narrow on purpose. */
export interface ReservableReader {
    id: number;
    ticket: string;
    name: string;
}

/** A book found for a new reservation. */
export interface ReservableBook {
    id: number;
    title: string;
    author: string;
    totalCopies: number;
    /** Number of copies that are free now: with one, a reservation is set aside at once, without, it waits. */
    availableCopies: number;
}

const apiUrl = (): string => inject<EnvironmentInterface>(ENV).server_url;

/** The page of reservations of one list. To be called where `inject()` works. */
export function reservationsResource(query: () => ReservationQuery) {
    const url = `${apiUrl()}/reservations`;

    return httpResource<PageResponse<Reservation>>(() => {
        const {status, page} = query();

        return {url, params: {status, page, size: PAGE_SIZE}};
    });
}

/**
 * The readers whose name or ticket is like `text`, no request without a text. A parameter and not a part of the
 * address of the page: what is typed stays out of the history. To be called where `inject()` works.
 */
export function reservableReaders(text: () => string) {
    const url = `${apiUrl()}/readers`;

    return httpResource<PageResponse<ReservableReader>>(() => {
        const q = text();

        return q ? {url, params: {q, page: 1, size: PAGE_SIZE}} : undefined;
    });
}

/** The books whose title, author or ISBN is like `text`, no request without a text. To be called where `inject()` works. */
export function reservableBooks(text: () => string) {
    const url = `${apiUrl()}/books`;

    return httpResource<PageResponse<ReservableBook>>(() => {
        const q = text();

        return q ? {url, params: {q, page: 1, size: PAGE_SIZE}} : undefined;
    });
}

/** The requests that change the reservations. To be called where `inject()` works. */
export function reservationWrites() {
    const http = inject(HttpClient);
    const url = `${apiUrl()}/reservations`;

    return {
        /** A repeat after a lost answer is refused as `reservation-exists`, and makes no second one. */
        reserve: (bookId: number, readerId: number) =>
            http.post<Reservation>(url, {bookId, readerId}).pipe(timeout(WRITE_TIMEOUT_MS)),
        /** A repeat answers what is true now. */
        cancel: (id: number) =>
            http.post<CancelledReservation>(`${url}/${id}/cancel`, null).pipe(timeout(WRITE_TIMEOUT_MS)),
    };
}
