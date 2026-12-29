import {HttpClient, httpResource} from '@angular/common/http';
import {inject} from '@angular/core';
import {timeout} from 'rxjs';

import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {WRITE_TIMEOUT_MS} from '@shared/api/write';
import type {FreedCopy, Reservation} from '../reservations/reservations.api';

export const REPAIR_TYPES = ['BINDING', 'PAGES', 'COVER', 'CLEANING', 'OTHER'] as const;
export const REPAIR_PRIORITIES = ['LOW', 'NORMAL', 'HIGH'] as const;
/** The states a repaired copy can come back in. */
export const REPAIRED_CONDITIONS = ['GOOD', 'SATISFACTORY'] as const;

export type RepairType = typeof REPAIR_TYPES[number];
export type RepairPriority = typeof REPAIR_PRIORITIES[number];
export type RepairedCondition = typeof REPAIRED_CONDITIONS[number];
export type RepairStatus = 'QUEUED' | 'IN_PROGRESS' | 'COMPLETED' | 'WRITTEN_OFF';

/** The last part of the `type` of the refusals of a new repair. */
export const CREATE_REFUSALS = ['copy-in-use', 'copy-written-off', 'repair-exists'] as const;

export type CreateRefusal = typeof CREATE_REFUSALS[number];

/** A repair in every answer of the server; no reader is named. */
export interface Repair {
    id: number;
    status: RepairStatus;
    type: RepairType;
    priority: RepairPriority;
    problem: string;
    /** The workshop or the person who does the work. */
    master?: string;
    /** A moment in the zone of the library, as the two below. */
    createdAt: string;
    startedAt?: string;
    completedAt?: string;
    inventoryNumber: string;
    book: {id: number; title: string};
}

/** The answer to a new repair: with the reservation that held the copy, when another copy is set aside for it. */
export interface CreatedRepair extends Repair {
    reservation?: Reservation;
}

/** The answer to a finished repair: where the copy goes now. */
export interface CompletedRepair {
    repair: Repair;
    freedCopy: FreedCopy;
}

export interface RepairBoard {
    queued: Repair[];
    inProgress: Repair[];
    /** Closed in the last thirty days, finished or written off. */
    completed: Repair[];
}

export interface NewRepair {
    inventoryNumber: string;
    type: RepairType;
    priority: RepairPriority;
    problem: string;
    master: string | null;
}

const apiUrl = (): string => inject<EnvironmentInterface>(ENV).server_url;

/** The board of the repairs. To be called where `inject()` works. */
export function repairsResource() {
    const url = `${apiUrl()}/repairs`;

    return httpResource<RepairBoard>(() => url);
}

/** The requests that change the repairs. To be called where `inject()` works. */
export function repairWrites() {
    const http = inject(HttpClient);
    const url = `${apiUrl()}/repairs`;

    return {
        /** A repeat after a lost answer is refused as `repair-exists`, and makes no second one. */
        create: (repair: NewRepair) => http.post<CreatedRepair>(url, repair).pipe(timeout(WRITE_TIMEOUT_MS)),
        /** A repeat answers what is true now. */
        start: (id: number) => http.post<Repair>(`${url}/${id}/start`, null).pipe(timeout(WRITE_TIMEOUT_MS)),
        complete: (id: number, condition: RepairedCondition) => http
            .post<CompletedRepair>(`${url}/${id}/complete`, {condition})
            .pipe(timeout(WRITE_TIMEOUT_MS)),
    };
}
