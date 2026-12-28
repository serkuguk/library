import type {CopyLookup} from '@pages/loans/loans.api';
import type {Loan, ReaderLoans} from '@pages/readers/readers.api';

/** Loans and copies as the API sends them, for the tests. */
export function loan(id: number, data: Partial<Loan> = {}): Loan {
    return {
        id,
        inventoryNumber: `INV-2026-${String(id).padStart(4, '0')}`,
        book: {id: 3, title: `Libro ${id}`, author: 'Autora'},
        reader: {id: 7, ticket: 'RD-00007', name: 'Lector 7'},
        issuedAt: '2026-12-26',
        dueDate: '2027-01-09',
        overdueDays: 0,
        renewal: {used: 0, remaining: 2, newDueDate: '2027-01-23', refusal: null},
        ...data,
    };
}

export function copyLookup(data: Partial<CopyLookup> = {}): CopyLookup {
    return {
        inventoryNumber: 'INV-2026-0007',
        version: 4,
        status: 'AVAILABLE',
        condition: 'GOOD',
        book: {id: 3, title: 'Libro 7', author: 'Autora'},
        ...data,
    };
}

/** What a reader with `count` books at home is answered with. */
export function readerLoans(count = 0, data: Partial<ReaderLoans> = {}): ReaderLoans {
    return {
        loans: Array.from({length: count}, (_, index) => loan(index + 1)),
        maxLoans: 5,
        nextDueDate: '2027-01-09',
        refusal: null,
        ...data,
    };
}
