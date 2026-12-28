import {unbroken} from '@shared/ui/write-dialog';
import {wholeDay} from '@shared/utils';
import {CancelledReservation, Reservation} from './reservations.api';

/** The words of a message that tells how an action ended: a key and what goes into it. */
export interface Outcome {
    key: string;
    params: Record<string, string | number>;
}

/** Writes a day of the API in the language of the page. */
type DayWriter = (day: string) => string;

/** Where the words of the outcomes of a page are: the page of the reservations has its own, the others name the book. */
const OWN_WORDS = 'PAGES.RESERVATIONS.OUTCOME';

/**
 * How a new reservation ended: a copy is set aside, or the reader stands in the line. `words` is the key under which
 * the page keeps the texts; `title` is in the params of all of them, for the pages of a reader.
 */
export function reservedOutcome(reservation: Reservation, day: DayWriter, words = OWN_WORDS): Outcome {
    const {reader, book, inventoryNumber, readyUntil, queuePlace} = reservation;
    const params = {name: reader.name, ticket: reader.ticket, title: book.title};

    if (inventoryNumber && readyUntil) {
        return {
            key: `${words}.RESERVED_READY`,
            params: {...params, number: unbroken(inventoryNumber), date: wholeDay(day(readyUntil))},
        };
    }

    return {key: `${words}.RESERVED_QUEUE`, params: {...params, place: queuePlace ?? 0}};
}

/** How a cancel ended, and where the book goes when it held a copy. `words` as for `reservedOutcome`. */
export function cancelledOutcome(cancelled: CancelledReservation, day: DayWriter, words = OWN_WORDS): Outcome {
    const {freedCopy, reader, book} = cancelled;
    const params = {name: reader.name, title: book.title};

    // a repeated cancel is answered with the copy as it is now: it may be out again, or written off
    if (!freedCopy || (freedCopy.status !== 'AVAILABLE' && !freedCopy.setAside)) {
        return {key: `${words}.CANCELLED`, params};
    }

    const number = unbroken(freedCopy.inventoryNumber);

    if (freedCopy.setAside) {
        return {
            key: `${words}.CANCELLED_NEXT`,
            params: {
                ...params,
                number,
                next: freedCopy.setAside.reader.name,
                ticket: freedCopy.setAside.reader.ticket,
                date: wholeDay(day(freedCopy.setAside.readyUntil)),
            },
        };
    }

    return {key: `${words}.CANCELLED_SHELF`, params: {...params, number}};
}
