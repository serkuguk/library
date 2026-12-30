import {computed, DestroyRef, inject, Injectable, Signal, signal} from '@angular/core';
import {firstValueFrom, Observable, Subject} from 'rxjs';

import {isStaff} from '@core/auth/staff';
import {
    Failure,
    failureOf,
    LendingRefusal,
    MyLoan,
    myLibraryWrites,
    myLoansResource,
    MyLoans,
    MyReservation,
    myReservationsResource,
    MyReservations,
} from './my-library.api';
import {Section, sectionOf} from './my-library.section';

/** What the reader does that is written to the server. */
export type WriteAction = 'renew' | 'reserve' | 'cancel';

/**
 * How a write ended: with its answer, or in one of the ways it fails. `again` is of a reservation that was made
 * before: it was found among the reservations after a repeat was refused or the answer was lost.
 */
export type Outcome<T> = {kind: 'done'; value: T; again?: boolean} | Failure;

/** The book a write is about: the words of its message name it. */
export interface ResultBook {
    id: number;
    title: string;
}

/** What a write came to. The page that started it, and the pages that list books, take their message from it. */
export type WriteResult =
    | {action: 'renew'; book: ResultBook; outcome: Outcome<MyLoan>}
    | {action: 'reserve'; book: ResultBook; outcome: Outcome<MyReservation>}
    | {action: 'cancel'; book: ResultBook; outcome: Outcome<MyReservation>};

/** The write that is on its way, and the record it is about: the number of a loan, a book or a reservation. */
export interface Busy {
    action: WriteAction;
    id: number;
}

/**
 * What a page of the reader knows of the books and reservations of the reader, and the writes it makes: the state of
 * the page (AD-9). A page that shows it provides it, so that its blocks and its strip of results take it from there.
 * The staff has no books of its own: nothing is read for it.
 *
 * Reads: the loans and the reservations, once, each failing and read again on its own. Writes: one at a time, the
 * server is awaited at most 15 seconds, and after every one what it may have changed is read again. The answer of the
 * server is the truth: a refusal or a "not there" is followed by a fresh read, a lost answer is not, because the repeat
 * has to carry the same number as the first request.
 */
@Injectable()
export class MyLibraryState {
    private readonly writes = myLibraryWrites();
    private readonly staff = isStaff();
    private destroyed = false;
    private readonly finishedEvents = new Subject<WriteResult>();
    private leftBehind: ((result: WriteResult) => void) | null = null;

    /** The books at home, the nearest due day first. */
    readonly loans: Section<MyLoans> = sectionOf(myLoansResource(() => !this.staff()));
    /** The open reservations. */
    readonly reservations: Section<MyReservations> = sectionOf(myReservationsResource(() => !this.staff()));

    /**
     * Why a copy that is set aside is not handed out now: the reason of the books (a restriction, or 5 books at home),
     * and when they are unread or say none, the restriction the reservations name. The limit of reservations does not
     * keep a copy that is already set aside from being handed out.
     */
    readonly holdBack: Signal<LendingRefusal | null> = computed(() => {
        const refusal = this.reservations.data()?.refusal;

        return this.loans.data()?.refusal ?? (refusal && refusal !== 'reservation-limit' ? refusal : null);
    });

    private readonly busyNow = signal<Busy | null>(null);
    private readonly lastResult = signal<WriteResult | null>(null);

    /** The write on its way, `null` when none: the others are off, the button that was pressed says it is busy. */
    readonly busy = this.busyNow.asReadonly();
    /** How the last write ended; it stays until the next write or `dismiss`. */
    readonly result = this.lastResult.asReadonly();
    /**
     * A write has ended and what it changes is already read again or on its way: a list of books asks for its own
     * books again, whatever the outcome was, also when no answer came. Does not emit after the page is gone.
     */
    readonly finished$: Observable<WriteResult> = this.finishedEvents.asObservable();

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            this.finishedEvents.complete();
        });
    }

    /** What to do with the result of a write that ends after the page is gone: the message of the app says it. */
    whenLeft(handler: (result: WriteResult) => void): void {
        this.leftBehind = handler;
    }

    /** Closes the strip of results. */
    dismiss(): void {
        this.lastResult.set(null);
    }

    reloadLoans(): void {
        this.loans.reload();
    }

    reloadReservations(): void {
        this.reservations.reload();
    }

    /** Renews a loan. `null` when another write is on its way: nothing was sent. */
    async renew(loan: MyLoan): Promise<WriteResult | null> {
        const shown = this.loans.data();
        const outcome = await this.run('renew', loan.id, this.writes.renew(loan.id, loan.renewal.used), (made) => {
            if (made.kind !== 'no-answer') {
                this.loans.reload();

                return made;
            }

            // The books were read again while the answer was awaited: the number on the screen is no longer the one
            // that was sent, so a repeat would renew a second time. No promise is made.
            if (this.loans.data() !== shown) {
                this.loans.reload();

                return {kind: 'failed', key: 'ERRORS.SAVE_NO_ANSWER'};
            }

            return made;
        });

        return outcome && this.publish({action: 'renew', book: loan.book, outcome});
    }

    /** Reserves a book. `null` when another write is on its way. */
    async reserve(book: ResultBook): Promise<WriteResult | null> {
        const outcome = await this.run('reserve', book.id, this.writes.reserve(book.id), async (made) => {
            if (made.kind === 'done') {
                this.reservations.reload();

                return made;
            }

            const unsure = made.kind === 'no-answer' || (made.kind === 'refused' && made.code === 'reservation-exists');

            if (!unsure) {
                this.loans.reload();
                this.reservations.reload();

                return made;
            }

            // a reservation that exists is the answer, whatever happened to the first request
            this.loans.reload();
            const found = await this.reservationOf(book.id);

            return found ? {kind: 'done', value: found, again: true} : made;
        });

        return outcome && this.publish({action: 'reserve', book, outcome});
    }

    /** Cancels a reservation. `null` when another write is on its way. */
    async cancel(reservation: MyReservation): Promise<WriteResult | null> {
        const outcome = await this.run('cancel', reservation.id, this.writes.cancel(reservation.id), (made) => {
            // a lost answer leaves the window open for a repeat: the page reads the reservations when it closes
            if (made.kind !== 'no-answer') {
                this.reservations.reload();
            }

            // a reservation that is closed may have become a loan
            if (made.kind !== 'done' && made.kind !== 'no-answer') {
                this.loans.reload();
            }

            return made;
        });

        return outcome && this.publish({action: 'cancel', book: reservation.book, outcome});
    }

    /** Sends one write, if none is on its way, and settles what it changed before the result is published. */
    private async run<T>(
        action: WriteAction,
        id: number,
        request: Observable<T>,
        settle: (outcome: Outcome<T>) => Outcome<T> | Promise<Outcome<T>>,
    ): Promise<Outcome<T> | null> {
        if (this.busyNow() !== null) {
            return null;
        }

        this.busyNow.set({action, id});
        this.lastResult.set(null);

        let outcome: Outcome<T>;

        try {
            outcome = {kind: 'done', value: await firstValueFrom(request)};
        } catch (error) {
            outcome = failureOf(error);
        }

        return settle(outcome);
    }

    private publish(result: WriteResult): WriteResult {
        this.busyNow.set(null);

        if (this.destroyed) {
            this.leftBehind?.(result);

            return result;
        }

        this.lastResult.set(result);
        this.finishedEvents.next(result);

        return result;
    }

    /** The reservation the reader has of a book, found by reading the reservations by hand; `null` when none or unread. */
    private async reservationOf(bookId: number): Promise<MyReservation | null> {
        try {
            const read = await firstValueFrom(this.writes.readReservations());

            this.reservations.set(read);

            return read.reservations.find(({book}) => book.id === bookId) ?? null;
        } catch {
            this.reservations.reload();

            return null;
        }
    }
}
