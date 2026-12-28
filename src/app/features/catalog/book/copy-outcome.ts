import {unbroken} from '@shared/ui/write-dialog';
import {wholeDay} from '@shared/utils';
import type {Outcome} from '../../reservations/reservation-outcome';
import {BookCopy, WrittenOffCopy} from '../catalog.api';

/** Writes a day of the API in the language of the page. */
type DayWriter = (day: string) => string;

/** How a new copy ended, when it was set aside at once for the first of the line; nothing to say otherwise. */
export function addedOutcome(copy: BookCopy, day: DayWriter): Outcome | null {
    const {setAside} = copy;

    if (!setAside) {
        return null;
    }

    return {
        key: 'PAGES.BOOK.ADD_COPY.DONE_HELD',
        params: {
            number: unbroken(copy.inventoryNumber),
            name: setAside.reader.name,
            ticket: setAside.reader.ticket,
            date: wholeDay(day(setAside.readyUntil)),
        },
    };
}

/** What became of the reservation of a copy that was written off: another copy for it, or the line. */
export function writtenOffOutcome(copy: WrittenOffCopy, day: DayWriter): Outcome | null {
    const {reservation} = copy;

    if (!reservation) {
        return null;
    }

    const params = {
        number: unbroken(copy.inventoryNumber),
        name: reservation.reader.name,
        ticket: reservation.reader.ticket,
    };

    if (reservation.inventoryNumber && reservation.readyUntil) {
        return {
            key: 'PAGES.BOOK.WRITE_OFF.DONE_HELD',
            params: {
                ...params,
                other: unbroken(reservation.inventoryNumber),
                date: wholeDay(day(reservation.readyUntil)),
            },
        };
    }

    return {key: 'PAGES.BOOK.WRITE_OFF.DONE_QUEUE', params: {...params, place: reservation.queuePlace ?? 0}};
}
