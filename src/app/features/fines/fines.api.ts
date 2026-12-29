import {HttpClient, httpResource} from '@angular/common/http';
import {computed, effect, inject, Injectable, signal} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {timeout} from 'rxjs';
import {ENV} from '@core/tokens/environment.token';
import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {PageResponse, PAGE_SIZE} from '@shared/api/page';
import {WRITE_TIMEOUT_MS} from '@shared/api/write';
import {Store} from '@ngrx/store';
import {getUser} from '@core/auth/store/user.selectors';
import type {SetAside} from '../reservations/reservations.api';

export type FineStatus = 'OPEN' | 'PARTIAL' | 'PAID';
export type FineFilter = FineStatus | 'UNPAID' | 'ALL';
export type RestrictionCode = 'reader-blocked' | 'reader-inactive' | 'reader-overdue' |
    'reader-temporarily-blocked' | 'reader-debt';
export interface ReaderStanding {
    evaluatedAt: string;
    timezone: string;
    outstandingAmount: string;
    overdueLoanCount: number;
    restrictions: {code: RestrictionCode; until: string | null}[];
    temporaryRestriction: {id: number; version: number; startedAt: string; until: string} | null;
}
export interface Fine {
    id: number;
    readerId: number;
    ticket: string;
    readerName: string;
    loanId: number;
    inventoryNumber: string;
    bookTitle: string;
    type: 'DAMAGE' | 'LOST';
    templateCode: string | null;
    templateLabelKey: string | null;
    suggestedAmount: string | null;
    amount: string;
    paidAmount: string;
    outstandingAmount: string;
    currency: 'EUR';
    status: FineStatus;
    description: string | null;
    amountChangeReason: string | null;
    assessedBy: number | null;
    createdAt: string;
}
export interface DamageTemplate {
    code: string;
    labelKey: string;
    type: 'DAMAGE' | 'LOST';
    suggestedAmount: string | null;
    replacementCostRequired: boolean;
}
export interface Assessment {
    templateCode: string;
    amount: string;
    amountChangeReason: string | null;
    description: string | null;
}
export interface AssessmentLoan {
    id: number;
    inventoryNumber: string;
    book: {title: string};
    reader: {id: number; name: string};
}
export interface PaymentBody {
    amount: string;
    method: 'CASH' | 'CARD';
    cardPaymentConfirmed: boolean;
}
export interface Payment {
    id: number;
    amount: string;
    currency: 'EUR';
    method: 'CASH' | 'CARD';
    paidAt: string;
    receivedByDisplayName: string;
    allocations: {fineId: number; amount: string}[];
}
export interface PaymentResult extends Omit<Payment, 'receivedByDisplayName'> {
    readerId: number;
    outstandingAfter: string;
    standingAfter: ReaderStanding;
}
export interface AssessmentResult {
    assessment: Fine;
    standing: ReaderStanding;
    /** Only of a return: the days it was late, and for whom the copy is to be set aside. */
    overdueDays?: number;
    setAside?: SetAside;
}
/** What the window of an assessment has written down, and about which loan. */
export interface AssessmentDone {
    loan: AssessmentLoan;
    lost: boolean;
    result: AssessmentResult;
}
export interface FineQuery {
    readerId?: number;
    status: FineFilter;
    type?: 'DAMAGE' | 'LOST';
    page: number;
}

/** Parse the locale's decimal separator without rounding or binary arithmetic. */
export function moneyOf(text: string, language: string | null): string | null {
    const decimal = language === 'en' ? '.' : ',';
    const escaped = decimal === '.' ? '\\.' : ',';
    if (!new RegExp(`^\\d{1,10}(?:${escaped}\\d{1,2})?$`).test(text.trim())) return null;
    const [whole, fraction = ''] = text.trim().split(decimal);
    const value = `${whole.replace(/^0+(?=\d)/, '')}.${fraction.padEnd(2, '0')}`;
    return value === '0.00' ? null : value;
}

export function moneyFormat() {
    const translate = inject(TranslateService);
    return computed(() => {
        const format = new Intl.NumberFormat(translate.currentLang() === 'en' ? 'en-GB' : 'es-ES',
            {style: 'currency', currency: 'EUR'});
        return (amount: string) => {
            const [whole, fraction] = amount.split('.');
            return format.formatToParts(BigInt(whole)).map(part => part.type === 'fraction' ? fraction : part.value).join('');
        };
    });
}

/** An amount of the API as the field of this language writes it. */
export const inputOf = (amount: string, language: string | null): string =>
    language === 'en' ? amount : amount.replace('.', ',');

/** What is left of `owed` after `paid`, `null` when more is paid. Counted in cents, never in binary fractions. */
export function balanceAfter(owed: string, paid: string): string | null {
    const cents = (amount: string): bigint => BigInt(amount.replace('.', ''));
    const left = cents(owed) - cents(paid);
    if (left < BigInt(0)) return null;
    const digits = String(left).padStart(3, '0');
    return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** A moment of the API in the language of the page and the zone of the library. */
export function momentFormat() {
    const translate = inject(TranslateService);
    return computed(() => {
        const language = translate.currentLang() === 'en' ? 'en-GB' : 'es-ES';
        return (value: string, zone: string) => new Intl.DateTimeFormat(language,
            {dateStyle: 'medium', timeStyle: 'short', timeZone: zone}).format(new Date(value));
    });
}

export const restrictionKey = (code: RestrictionCode): string => `PAGES.FINES.RESTRICTIONS.${code}`;
const api = (): string => inject<EnvironmentInterface>(ENV).server_url;

export function finesResource(query: () => FineQuery) {
    const base = api();
    return httpResource<PageResponse<Fine>>(() => {
        const {readerId, ...filters} = query();
        return {url: readerId ? `${base}/readers/${readerId}/fines` : `${base}/fines`,
            params: {...filters, size: PAGE_SIZE}};
    });
}
export function standingResource(reader: () => number | undefined) {
    const base = api();
    return httpResource<ReaderStanding>(() => reader() === undefined ? undefined : `${base}/readers/${reader()}/standing`);
}
export function templatesResource(enabled: () => boolean = () => true) {
    const base = api();
    return httpResource<DamageTemplate[]>(() => enabled() ? `${base}/damage-templates` : undefined);
}
export function paymentsResource(reader: () => number | undefined, page: () => number) {
    const base = api();
    return httpResource<PageResponse<Payment>>(() => reader() === undefined ? undefined :
        {url: `${base}/readers/${reader()}/payments`, params: {page: page(), size: PAGE_SIZE}});
}
export function fineWrites() {
    const http = inject(HttpClient);
    const base = api();
    return {
        pay: (id: number, body: PaymentBody, key: string) => http.post<PaymentResult>(
            `${base}/readers/${id}/payments`, body, {headers: {'Idempotency-Key': key}}).pipe(timeout(WRITE_TIMEOUT_MS)),
        assess: (loanId: number, body: Assessment, key: string, lost: boolean) => http.post<AssessmentResult>(
            `${base}/loans/${loanId}/${lost ? 'lost' : 'return'}`,
            lost ? {templateCode: 'LOST', amount: body.amount, description: body.description} : {assessment: body},
            {headers: {'Idempotency-Key': key}}).pipe(timeout(WRITE_TIMEOUT_MS)),
        remove: (id: number, body: {restrictionId: number; version: number; reason: string}) =>
            http.post<ReaderStanding>(`${base}/readers/${id}/temporary-restriction/remove`, body)
                .pipe(timeout(WRITE_TIMEOUT_MS)),
    };
}

export interface PaymentAttempt {
    readerId: number;
    key: string;
    body: PaymentBody;
    state: 'sending' | 'unknown' | 'conflict';
}
export interface AssessmentAttempt {
    loan: AssessmentLoan;
    key: string;
    body: Assessment;
    /** The words of the chosen template. */
    labelKey: string;
    lost: boolean;
    state: 'sending' | 'unknown';
}
/** Session memory keeps unresolved writes intact when a dialog or route is closed. No financial data is persisted. */
@Injectable({providedIn: 'root'})
export class FineAttempts {
    private readonly user = inject(Store).selectSignal(getUser);
    readonly session = computed(() => this.user()?.login);
    readonly payments = signal<ReadonlyMap<number, PaymentAttempt>>(new Map());
    readonly assessments = signal<ReadonlyMap<number, AssessmentAttempt>>(new Map());
    constructor() {
        let session = this.session();
        effect(() => {
            const current = this.session();
            if (session !== current) {
                session = current;
                this.payments.set(new Map());
                this.assessments.set(new Map());
            }
        });
    }
    payment(attempt: PaymentAttempt): void {
        this.payments.update(values => new Map(values).set(attempt.readerId, attempt));
    }
    assessment(attempt: AssessmentAttempt): void {
        this.assessments.update(values => new Map(values).set(attempt.loan.id, attempt));
    }
    paid(readerId: number): void {
        this.payments.update(values => {const next = new Map(values); next.delete(readerId); return next;});
    }
    assessed(loanId: number): void {
        this.assessments.update(values => {const next = new Map(values); next.delete(loanId); return next;});
    }
}
