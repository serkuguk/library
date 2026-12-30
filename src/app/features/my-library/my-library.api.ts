import {HttpClient, HttpErrorResponse, httpResource} from '@angular/common/http';
import {inject} from '@angular/core';
import {timeout, TimeoutError} from 'rxjs';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {problemType, WRITE_TIMEOUT_MS, writeFailureKey} from '@shared/api/write';

// This section takes nothing from `readers`, `reservations`, `loans` or `catalog`: what it needs of them is written
// here in its own narrow types, and it holds only what the reader may see (AD-5). The server leaves out the number of
// a record of someone else, the ticket, the number of a copy and the names of other people, and so do these types.

/** The last part of the `type` of the refusals of a renewal, in the order the server tries them. */
export const RENEW_REFUSALS = [
    'loan-closed',
    'loan-changed',
    'renewals-off',
    'reader-blocked',
    'reader-inactive',
    'reader-overdue',
    'reader-temporarily-blocked',
    'reader-debt',
    'book-awaited',
    'renewals-exhausted',
] as const;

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

/** The last part of the `type` of the refusal of a cancel of a reservation that is no longer open. */
export const CANCEL_REFUSAL = 'reservation-closed';

/** Why the reader is kept from something, as a code: the restrictions of the reader. */
export type RestrictionCode = 'reader-blocked' | 'reader-inactive' | 'reader-overdue' |
    'reader-temporarily-blocked' | 'reader-debt';

/** Why no further book can be lent to the reader now: a restriction, or the limit of books. */
export type LendingRefusal = RestrictionCode | 'reader-limit';

/** Why no new reservation can be made: a restriction, or the limit of reservations. */
export type ReservingRefusal = RestrictionCode | 'reservation-limit';

export interface MyBook {
    id: number;
    title: string;
    author: string;
}

/** What a loan says of its renewal: how many are used and left, the day it would give, and why not. */
export interface MyRenewal {
    /** What a renewal has to name, so that a repeat after a lost answer is not a second one. */
    used: number;
    remaining: number;
    /** The due day after a renewal made today. */
    newDueDate?: string | null;
    /** The first reason the server would refuse a renewal for, `null` when it would not. */
    refusal: Exclude<typeof RENEW_REFUSALS[number], 'loan-changed'> | null;
}

/** A book the reader has at home. The days are counted by the server, by the day of the library. */
export interface MyLoan {
    id: number;
    book: MyBook;
    /** `YYYY-MM-DD`, a day without a time, as the due day. */
    issuedAt: string;
    dueDate: string;
    daysLeft: number;
    overdueDays: number;
    renewal: MyRenewal;
}

/** What keeps the reader from the library now. A manual block has no reason here: the staff tells it at the desk. */
export interface MyStanding {
    /** The debt, a text with two decimals. */
    outstandingAmount: string;
    /** The zone of the library, for the moment a temporary restriction ends. */
    timezone: string;
    restrictions: {code: RestrictionCode; until: string | null}[];
}

export interface MyLoans {
    /** The open ones, the nearest due day first. */
    loans: MyLoan[];
    maxLoans: number;
    standing: MyStanding;
    /** Why no further book can be lent now, `null` when one can. */
    refusal: LendingRefusal | null;
}

export type MyReservationStatus = 'READY' | 'WAITING' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED';

/** A reservation of the reader. Of someone else's, and of the copy, nothing is said. */
export interface MyReservation {
    id: number;
    status: MyReservationStatus;
    book: MyBook;
    /** `YYYY-MM-DD`, a day without a time, as the day below. */
    reservedOn: string;
    /** Of a ready one: the last day it waits, that day included. */
    readyUntil?: string;
    /** From 1, among those who wait for the book. Only of a waiting one. */
    queuePlace?: number;
}

export interface MyReservations {
    /** The open ones. */
    reservations: MyReservation[];
    maxReservations: number;
    /** Why no new reservation can be made, `null` when one can. */
    refusal: ReservingRefusal | null;
}

/** An unpaid fine of the reader. */
export interface MyFine {
    id: number;
    type: 'DAMAGE' | 'LOST';
    bookTitle: string;
    /** The amounts are texts with two decimals, never numbers. */
    amount: string;
    paidAmount: string;
    outstandingAmount: string;
    currency: 'EUR';
    /** `YYYY-MM-DD`, the day the fine was assessed: a day without a time. */
    assessedOn: string;
}

const apiUrl = (): string => `${inject<EnvironmentInterface>(ENV).server_url}/me`;

/** The books at home. Without `enabled` no request is made. To be called where `inject()` works. */
export function myLoansResource(enabled: () => boolean = () => true) {
    const url = `${apiUrl()}/loans`;

    return httpResource<MyLoans>(() => enabled() ? url : undefined);
}

/** The open reservations. Without `enabled` no request is made. To be called where `inject()` works. */
export function myReservationsResource(enabled: () => boolean = () => true) {
    const url = `${apiUrl()}/reservations`;

    return httpResource<MyReservations>(() => enabled() ? url : undefined);
}

/** A page of the unpaid fines, 1-based. Without `enabled` no request is made. To be called where `inject()` works. */
export function myFinesResource(page: () => number, enabled: () => boolean = () => true) {
    const url = `${apiUrl()}/fines`;

    return httpResource<PageResponse<MyFine>>(() => enabled() ? {url, params: {page: page(), size: PAGE_SIZE}} : undefined);
}

/**
 * How long the read that settles a lost answer waits. The write has already waited `WRITE_TIMEOUT_MS`, and the page may
 * not stay busy much longer than that.
 */
const SETTLE_TIMEOUT_MS = 5000;

/**
 * The requests that change what the reader has, and the read of the reservations that settles a lost answer. A write
 * waits for the answer `WRITE_TIMEOUT_MS`, the read `SETTLE_TIMEOUT_MS`. To be called where `inject()` works.
 */
export function myLibraryWrites() {
    const http = inject(HttpClient);
    const url = apiUrl();

    return {
        /**
         * Renews a loan. `renewalsUsed` is the number the screen shows: a repeat after a lost answer carries the same
         * one, and the server answers it with the loan as it is, without a second renewal.
         */
        renew: (loanId: number, renewalsUsed: number) =>
            http.post<MyLoan>(`${url}/loans/${loanId}/renew`, {renewalsUsed}).pipe(timeout(WRITE_TIMEOUT_MS)),
        /** The server takes the reader from the sign-in; a repeat is refused as `reservation-exists`. */
        reserve: (bookId: number) =>
            http.post<MyReservation>(`${url}/reservations`, {bookId}).pipe(timeout(WRITE_TIMEOUT_MS)),
        /** A repeat answers what is true now. */
        cancel: (reservationId: number) => http
            .post<MyReservation>(`${url}/reservations/${reservationId}/cancel`, null).pipe(timeout(WRITE_TIMEOUT_MS)),
        readReservations: () => http.get<MyReservations>(`${url}/reservations`).pipe(timeout(SETTLE_TIMEOUT_MS)),
    };
}

/** How a write that did not succeed ended. */
export type Failure =
    /** The server refused by a rule, `code` is the last part of its `type`. */
    | {kind: 'refused'; code: string}
    /** The record does not exist, or is not the reader's: the server does not tell them apart. */
    | {kind: 'gone'}
    /** No answer in time: the write may or may not have been made. */
    | {kind: 'no-answer'}
    /** Anything else, with the key of its words. */
    | {kind: 'failed'; key: string};

const PROBLEM = 'urn:library:problem:';

/** What a failed request of a write says, sorted the way the page treats it. */
export function failureOf(error: unknown): Failure {
    const status = error instanceof HttpErrorResponse ? error.status : undefined;
    const type = problemType(error);

    if (status === 404) {
        return {kind: 'gone'};
    }

    if (status === 409 && type?.startsWith(PROBLEM)) {
        return {kind: 'refused', code: type.slice(PROBLEM.length)};
    }

    if (error instanceof TimeoutError || status === 0) {
        return {kind: 'no-answer'};
    }

    return {kind: 'failed', key: writeFailureKey(error)};
}
