import {HttpClient, httpResource} from '@angular/common/http';
import {inject} from '@angular/core';
import {timeout} from 'rxjs';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {PAGE_SIZE, PageResponse} from '@shared/api/page';
import {WRITE_TIMEOUT_MS} from '@shared/api/write';
import type {Reservation} from '../reservations/reservations.api';
import type {ReaderStanding} from '../fines';

/** The `type` of the refusals of a write that the form tells apart. */
export const PROBLEM = {
    emailTaken: 'urn:library:problem:email-taken',
    readerChanged: 'urn:library:problem:reader-changed',
} as const;

export interface ReaderQuery {
    q: string;
    /** `null` for the readers of both kinds. */
    blocked: boolean | null;
    /** From 1. */
    page: number;
}

/** A reader in the list, without contacts. */
export interface ReaderSummary {
    id: number;
    ticket: string;
    name: string;
    blocked: boolean;
    /** `YYYY-MM-DD`, a day without a time. */
    registeredAt: string;
}

/** The fields of a reader as they are sent; what is not set goes as `null`. */
export interface ReaderData {
    name: string;
    phone: string;
    email: string;
    /** `YYYY-MM-DD`, a day without a time. */
    birthDate: string | null;
    address: string | null;
}

export interface ReaderDetails extends ReaderSummary, ReaderData {
    /** What a change has to name, so that it does not overwrite one made meanwhile. A block leaves it alone. */
    version: number;
}

export interface ReaderChange extends ReaderData {
    version: number;
}

export interface LoanBook {
    id: number;
    title: string;
    author: string;
}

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

export type RenewRefusal = typeof RENEW_REFUSALS[number];

/** What a loan says of its renewal: how many are used, how many are left, and why not the next one. */
export interface Renewal {
    /** What a renewal has to name, so that a repeat after a lost answer is not a second one. */
    used: number;
    remaining: number;
    /** The due day after a renewal made today. Of every open loan, also one that is refused: look at `refusal`. */
    newDueDate?: string | null;
    /** The first reason the server would refuse a renewal for, `null` when it would not. */
    refusal: Exclude<RenewRefusal, 'loan-changed'> | null;
}

/** A book that a reader has or had. */
export interface Loan {
    id: number;
    inventoryNumber: string;
    book: LoanBook;
    reader: {id: number; ticket: string; name: string};
    /** `YYYY-MM-DD`, a day without a time, as the two below. */
    issuedAt: string;
    dueDate: string;
    /** Only of a returned one. */
    returnedAt?: string;
    overdueDays: number;
    renewal: Renewal;
}

/** Why a reader cannot be lent a book now, by the last part of the `type` of that refusal. */
export type ReaderRefusal = 'reader-blocked' | 'reader-inactive' | 'reader-overdue' | 'reader-limit' |
    'reader-temporarily-blocked' | 'reader-debt';

export interface ReaderLoans {
    standing?: ReaderStanding;
    /** The open ones, the nearest due day first. */
    loans: Loan[];
    maxLoans: number;
    /** The due day of a loan made today. */
    nextDueDate: string;
    refusal: ReaderRefusal | null;
}

/** Why a reader cannot make a new reservation, by the last part of the `type` of that refusal. */
export type ReservingRefusal = Exclude<ReaderRefusal, 'reader-limit'> | 'reservation-limit';

export interface ReaderReservations {
    /** The open ones of the reader. */
    reservations: Reservation[];
    maxReservations: number;
    refusal: ReservingRefusal | null;
}

const apiUrl = (): string => inject<EnvironmentInterface>(ENV).server_url;
const readersUrl = (): string => `${apiUrl()}/readers`;

/**
 * The page of readers the server finds for `query`, no request without one. To be called where `inject()` works.
 */
export function readersResource(query: () => ReaderQuery | undefined) {
    const url = readersUrl();

    return httpResource<PageResponse<ReaderSummary>>(() => {
        const asked = query();

        if (!asked) {
            return undefined;
        }

        const {q, blocked, page} = asked;

        return {
            url,
            // what is not set is not sent
            params: {page, size: PAGE_SIZE, ...(q ? {q} : {}), ...(blocked === null ? {} : {blocked})},
        };
    });
}

/** One reader, no request without a number. To be called where `inject()` works. */
export function readerResource(id: () => number | undefined) {
    const url = readersUrl();

    return httpResource<ReaderDetails>(() => {
        const reader = id();

        return reader === undefined ? undefined : `${url}/${reader}`;
    });
}

/** What a reader has at home, no request without a number. To be called where `inject()` works. */
export function readerLoansResource(id: () => number | undefined) {
    const url = readersUrl();

    return httpResource<ReaderLoans>(() => {
        const reader = id();

        return reader === undefined ? undefined : `${url}/${reader}/loans`;
    });
}

/** The open reservations of a reader, no request without a number. To be called where `inject()` works. */
export function readerReservationsResource(id: () => number | undefined) {
    const url = readersUrl();

    return httpResource<ReaderReservations>(() => {
        const reader = id();

        return reader === undefined ? undefined : `${url}/${reader}/reservations`;
    });
}

/**
 * The requests that change the readers, and the fresh read that follows a refused change. To be called where
 * `inject()` works.
 */
export function readerWrites() {
    const http = inject(HttpClient);
    const url = readersUrl();
    const loansUrl = `${apiUrl()}/loans`;

    return {
        register: (reader: ReaderData) => http.post<ReaderDetails>(url, reader).pipe(timeout(WRITE_TIMEOUT_MS)),
        update: (id: number, reader: ReaderChange) =>
            http.put<ReaderDetails>(`${url}/${id}`, reader).pipe(timeout(WRITE_TIMEOUT_MS)),
        read: (id: number) => http.get<ReaderDetails>(`${url}/${id}`).pipe(timeout(WRITE_TIMEOUT_MS)),
        setBlocked: (id: number, blocked: boolean) => http
            .post<ReaderDetails>(`${url}/${id}/${blocked ? 'block' : 'unblock'}`, null)
            .pipe(timeout(WRITE_TIMEOUT_MS)),
        /**
         * Renews a loan. `renewalsUsed` is the number the screen shows: a repeat after a lost answer carries the same
         * one, and the server answers it with the loan as it is, without a second renewal.
         */
        renew: (loanId: number, renewalsUsed: number) => http
            .post<Loan>(`${loansUrl}/${loanId}/renew`, {renewalsUsed})
            .pipe(timeout(WRITE_TIMEOUT_MS)),
    };
}
