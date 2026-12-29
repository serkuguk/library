import type {Fine, ReaderStanding} from '../features/fines/fines.api';

export const standing = (data: Partial<ReaderStanding> = {}): ReaderStanding => ({
    evaluatedAt: '2026-12-28T10:00:00+01:00', timezone: 'Europe/Madrid', outstandingAmount: '0.00',
    overdueLoanCount: 0, restrictions: [], temporaryRestriction: null, ...data,
});

export const fine = (data: Partial<Fine> = {}): Fine => ({
    id: 1, readerId: 7, ticket: 'RD-00007', readerName: 'Lector 7', loanId: 1,
    inventoryNumber: 'INV-1', bookTitle: 'Libro 1', type: 'DAMAGE', templateCode: 'COVER_MINOR',
    templateLabelKey: 'fines.templates.coverMinor', suggestedAmount: '3.00', amount: '3.00', paidAmount: '0.00',
    outstandingAmount: '3.00', currency: 'EUR', status: 'OPEN', description: null, amountChangeReason: null,
    assessedBy: 1, createdAt: '2026-12-28T09:00:00Z', ...data,
});
