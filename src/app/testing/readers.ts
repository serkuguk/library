import type {ReaderDetails, ReaderSummary} from '@pages/readers/readers.api';
import type {PageResponse} from '@shared/api/page';

/** Readers as the API sends them, for the tests. */
export function reader(id: number, data: Partial<ReaderSummary> = {}): ReaderSummary {
    return {
        id,
        ticket: `RD-${String(id).padStart(5, '0')}`,
        name: `Lector ${id}`,
        blocked: false,
        registeredAt: '2026-01-31',
        ...data,
    };
}

export function readerPage(items: ReaderSummary[], total = items.length, page = 1): PageResponse<ReaderSummary> {
    return {items, page, size: 10, total};
}

export function readerDetails(id: number, data: Partial<ReaderDetails> = {}): ReaderDetails {
    return {
        ...reader(id),
        phone: '+34 600 123 456',
        email: `lector${id}@example.test`,
        birthDate: '1990-05-06',
        address: 'Calle Mayor 1',
        version: 3,
        ...data,
    };
}
