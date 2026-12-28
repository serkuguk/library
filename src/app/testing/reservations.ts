import type {ReaderReservations} from '@pages/readers/readers.api';
import type {Reservation, SetAside} from '@pages/reservations/reservations.api';
import type {PageResponse} from '@shared/api/page';

/** Reservations as the API sends them, for the tests. A ready one unless said otherwise. */
export function reservation(id: number, data: Partial<Reservation> = {}): Reservation {
    return {
        id,
        status: 'READY',
        book: {id: 3, title: `Libro ${id}`, author: 'Autora'},
        reader: {id: 7, ticket: 'RD-00007', name: 'Lector 7'},
        reservedOn: '2026-12-24',
        inventoryNumber: `INV-2026-${String(id).padStart(4, '0')}`,
        readyUntil: '2026-12-29',
        ...data,
    };
}

/** A waiting one: it has a place in the line and no copy. */
export function waiting(id: number, data: Partial<Reservation> = {}): Reservation {
    return reservation(id, {
        status: 'WAITING',
        inventoryNumber: undefined,
        readyUntil: undefined,
        queuePlace: 1,
        ...data,
    });
}

/** Who a copy waits for, as the API says it. */
export function setAside(id = 9, data: Partial<SetAside> = {}): SetAside {
    return {
        reader: {id, ticket: `RD-${String(id).padStart(5, '0')}`, name: `Lector ${id}`},
        readyUntil: '2026-12-29',
        ...data,
    };
}

export function reservationPage(items: Reservation[], total = items.length, page = 1): PageResponse<Reservation> {
    return {items, page, size: 10, total};
}

/** What a reader with these open reservations is answered with: five at most, and nothing in the way of a new one. */
export function heldBy(count: number | Reservation[] = 0, data: Partial<ReaderReservations> = {}): ReaderReservations {
    return {
        reservations: typeof count === 'number' ? Array.from({length: count}, (_, index) => reservation(index + 1)) : count,
        maxReservations: 5,
        refusal: null,
        ...data,
    };
}
