import {unbroken} from '@shared/ui/write-dialog';
import {wholeDay} from '@shared/utils';
import type {Outcome} from '../reservations/reservation-outcome';
import {CompletedRepair, CreatedRepair} from './repairs.api';

/** Writes a day of the API in the language of the page. */
type DayWriter = (day: string) => string;

const WORDS = 'PAGES.REPAIRS.OUTCOME';

/** A copy went to repair; when another copy has to be set aside for its reservation, which one and for whom. */
export function sentOutcome(created: CreatedRepair, day: DayWriter): Outcome {
    const {reservation} = created;
    const number = unbroken(created.inventoryNumber);

    if (!reservation?.inventoryNumber || !reservation.readyUntil) {
        return {key: `${WORDS}.SENT`, params: {number}};
    }

    return {
        key: `${WORDS}.SENT_HELD`,
        params: {
            number,
            other: unbroken(reservation.inventoryNumber),
            name: reservation.reader.name,
            ticket: reservation.reader.ticket,
            date: wholeDay(day(reservation.readyUntil)),
        },
    };
}

/** A repair is finished: where the copy goes. */
export function finishedOutcome({freedCopy}: CompletedRepair, day: DayWriter): Outcome {
    const number = unbroken(freedCopy.inventoryNumber);
    const {setAside} = freedCopy;

    if (!setAside) {
        return {key: `${WORDS}.DONE_FREE`, params: {number}};
    }

    return {
        key: `${WORDS}.DONE_HELD`,
        params: {
            number,
            name: setAside.reader.name,
            ticket: setAside.reader.ticket,
            date: wholeDay(day(setAside.readyUntil)),
        },
    };
}
