import type {CopyLookup} from '@pages/loans/loans.api';
import type {Repair, RepairBoard} from '@pages/repairs/repairs.api';

/** A repair as the API sends it, for the tests. A queued one unless said otherwise. */
export function repair(id: number, data: Partial<Repair> = {}): Repair {
    return {
        id,
        status: 'QUEUED',
        type: 'BINDING',
        priority: 'NORMAL',
        problem: `Problema ${id}`,
        createdAt: '2026-12-27T10:00:00+01:00',
        inventoryNumber: `INV-2026-${String(id).padStart(4, '0')}`,
        book: {id: 3, title: `Libro ${id}`},
        ...data,
    };
}

export function repairBoard(data: Partial<RepairBoard> = {}): RepairBoard {
    return {queued: [], inProgress: [], completed: [], ...data};
}

/** A copy as it is found by its number. */
export function copy(data: Partial<CopyLookup> = {}): CopyLookup {
    return {
        inventoryNumber: 'INV-2026-0017',
        version: 0,
        status: 'AVAILABLE',
        condition: 'GOOD',
        book: {id: 3, title: 'El principito', author: 'Antoine de Saint-Exupéry'},
        ...data,
    };
}
