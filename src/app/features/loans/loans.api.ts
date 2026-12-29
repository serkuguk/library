import {HttpClient, httpResource} from '@angular/common/http';
import {inject} from '@angular/core';
import {timeout} from 'rxjs';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {WRITE_TIMEOUT_MS} from '@shared/api/write';
import type {CopyCondition, CopyStatus} from '../catalog/catalog.api';
import type {Loan, LoanBook, ReaderRefusal} from '../readers/readers.api';
import type {FreedCopy, SetAside} from '../reservations/reservations.api';

/** Why a copy cannot be lent, by the state it is in. */
export const COPY_REFUSALS = {
    AVAILABLE: null,
    BORROWED: 'copy-on-loan',
    RESERVED: 'copy-reserved',
    REPAIR: 'copy-in-repair',
    WRITTEN_OFF: 'copy-written-off',
} as const satisfies Record<CopyStatus, string | null>;

export type IssueRefusal = Exclude<typeof COPY_REFUSALS[CopyStatus], null> | 'copy-changed' | ReaderRefusal;

/** Every refusal of a loan: the last part of the `type` the server gives it. */
export const ISSUE_REFUSALS: readonly IssueRefusal[] = [
    'copy-on-loan',
    'copy-reserved',
    'copy-in-repair',
    'copy-written-off',
    'copy-changed',
    'reader-blocked',
    'reader-inactive',
    'reader-overdue',
    'reader-temporarily-blocked',
    'reader-debt',
    'reader-limit',
];

/** A copy found by its number. */
export interface CopyLookup {
    inventoryNumber: string;
    /** What a loan has to name, so that a late repeat of it is refused. */
    version: number;
    status: CopyStatus;
    condition: CopyCondition;
    book: LoanBook;
    /** Only of a lent copy. */
    loan?: Loan;
    /** Who a reserved copy waits for and until when. Only of a copy with a reservation, and only the staff is told. */
    setAside?: SetAside;
}

/** A loan as the issue answers: with the copy the reader no longer waits for, when they had one set aside. */
export interface IssuedLoan extends Loan {
    freedCopy?: FreedCopy;
}

/** A loan as the return answers: with the reader the copy is set aside for, when the book is waited for. */
export interface ReturnedLoan extends Loan {
    setAside?: SetAside;
}

export interface NewLoan {
    inventoryNumber: string;
    copyVersion: number;
    readerId: number;
}

/** The number as the system writes it: the spaces around it and the case of its letters do not matter. */
export const inventoryNumberOf = (typed: string): string => typed.trim().toUpperCase();

const apiUrl = (): string => inject<EnvironmentInterface>(ENV).server_url;

/** The copy with this number, no request without one. To be called where `inject()` works. */
export function copyResource(inventoryNumber: () => string | null) {
    const url = `${apiUrl()}/copies`;

    return httpResource<CopyLookup>(() => {
        const number = inventoryNumber();

        // a parameter and not a part of the address: a scanned slash must reach the server
        return number === null ? undefined : {url, params: {inventoryNumber: number}};
    });
}

/** The requests that change the loans. To be called where `inject()` works. */
export function loanWrites() {
    const http = inject(HttpClient);
    const url = `${apiUrl()}/loans`;

    return {
        /** A repeat of a loan that is there answers that loan, without what the first one freed. */
        issue: (loan: NewLoan) => http.post<IssuedLoan>(url, loan).pipe(timeout(WRITE_TIMEOUT_MS)),
        /** A repeat answers the closed loan and changes nothing; it says for whom the copy is set aside now. */
        return: (id: number) => http.post<ReturnedLoan>(`${url}/${id}/return`, null).pipe(timeout(WRITE_TIMEOUT_MS)),
    };
}
