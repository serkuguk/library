import type {MyFine, MyLoan, MyLoans, MyReservation, MyReservations} from '@pages/my-library/my-library.api';
import type {PageResponse} from '@shared/api/page';

/** What `/me/...` answers with, for the tests. The days are those of the library. */

/** A book at home, due on 9 January 2027 and renewable once more. */
export function myLoan(id: number, data: Partial<MyLoan> = {}): MyLoan {
    return {
        id,
        book: {id: 100 + id, title: `Libro ${id}`, author: 'Autora'},
        issuedAt: '2026-12-26',
        dueDate: '2027-01-09',
        daysLeft: 11,
        overdueDays: 0,
        renewal: {used: 0, remaining: 1, newDueDate: '2027-01-24', refusal: null},
        ...data,
    };
}

/** What a reader with `count` books at home is answered with: no restriction, no debt. */
export function myLoans(count = 0, data: Partial<MyLoans> = {}): MyLoans {
    return {
        loans: Array.from({length: count}, (_, index) => myLoan(index + 1)),
        maxLoans: 5,
        standing: {outstandingAmount: '0.00', timezone: 'Europe/Madrid', restrictions: []},
        refusal: null,
        ...data,
    };
}

/** A reservation that waits in the line, in the second place. */
export function myReservation(id: number, data: Partial<MyReservation> = {}): MyReservation {
    return {
        id,
        status: 'WAITING',
        book: {id: 200 + id, title: `Libro ${id}`, author: 'Autora'},
        reservedOn: '2026-12-24',
        queuePlace: 2,
        ...data,
    };
}

/** A reservation whose copy is set aside until 3 January 2027. */
export function myReady(id: number, data: Partial<MyReservation> = {}): MyReservation {
    return myReservation(id, {status: 'READY', queuePlace: undefined, readyUntil: '2027-01-03', ...data});
}

export function myReservations(items: MyReservation[] = [], data: Partial<MyReservations> = {}): MyReservations {
    return {reservations: items, maxReservations: 3, refusal: null, ...data};
}

export function myFine(id: number, data: Partial<MyFine> = {}): MyFine {
    return {
        id,
        type: 'DAMAGE',
        bookTitle: `Libro ${id}`,
        amount: '16.00',
        paidAmount: '0.00',
        outstandingAmount: '16.00',
        currency: 'EUR',
        assessedOn: '2026-12-20',
        ...data,
    };
}

export function myFinePage(items: MyFine[], total = items.length, page = 1): PageResponse<MyFine> {
    return {items, page, size: 10, total};
}
