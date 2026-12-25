import {ValidatorFn} from '@angular/forms';

const EMAIL_LENGTH = 254;
const PHONE_LENGTH = 40;
/** A reader is at most this old. */
const MAX_AGE = 120;

const trimmed = (value: unknown): string => String(value ?? '').trim();

/** A required phone, by the rule of the server: at least six digits with the usual signs between them. */
export const phoneOfReader: ValidatorFn = ({value}) => {
    const phone = trimmed(value);

    if (!phone) {
        return {required: true};
    }

    return phone.length <= PHONE_LENGTH && /^[\d ()+.-]+$/.test(phone) && phone.replace(/\D/g, '').length >= 6
        ? null
        : {phone: true};
};

/** A required email, by the rule of the server: printable ASCII around one `@`, with a dot after it. */
export const emailOfReader: ValidatorFn = ({value}) => {
    const email = trimmed(value);

    if (!email) {
        return {required: true};
    }

    return email.length <= EMAIL_LENGTH && /^[!-?A-~]+@[!-?A-~]+\.[!-?A-~]+$/.test(email) ? null : {email: true};
};

/** `DD/MM/YYYY`, also with dots or hyphens, as a day of the API; `null` for anything that is no day. */
export function toDay(text: string): string | null {
    const [, day, month, year] = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text.trim()) ?? [];

    if (!year) {
        return null;
    }

    const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const date = new Date(`${iso}T00:00:00Z`);

    // 31/02 is read as a day of March, or not at all
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/** A day of the API as it is typed. */
export const fromDay = (day: string | null): string => day ? day.split('-').reverse().join('/') : '';

const isoDay = (date: Date): string =>
    [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');

export const birthDateOfReader: ValidatorFn = ({value}) => {
    if (!trimmed(value)) {
        return null;
    }

    const day = toDay(String(value));
    const now = new Date();
    const oldest = new Date(now.getFullYear() - MAX_AGE, now.getMonth(), now.getDate());

    return day && day <= isoDay(now) && day >= isoDay(oldest) ? null : {birthDate: true};
};
