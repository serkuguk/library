import {ValidatorFn} from '@angular/forms';

/** The longest ISBN the server takes, with its hyphens. */
const ISBN_LENGTH = 32;
export const MAX_INITIAL_COPIES = 20;

/** The newest year a book can have. */
export const lastYear = (): number => new Date().getFullYear() + 1;

/** An ISBN as the server keeps it: the hyphens stay, the spaces go and the `x` is a capital. */
export const toIsbn = (value: string): string => value.replace(/\s/g, '').toUpperCase();

/** Whether the ten or thirteen characters between the hyphens end with the right check digit. */
function hasCheckDigit(isbn: string): boolean {
    const digits = isbn.replace(/-/g, '');
    const sum = (weight: (index: number) => number): number => Array.from(digits)
        .reduce((total, digit, index) => total + (digit === 'X' ? 10 : Number(digit)) * weight(index), 0);

    if (/^\d{9}[\dX]$/.test(digits)) {
        return sum((index) => 10 - index) % 11 === 0;
    }

    return /^\d{13}$/.test(digits) && sum((index) => index % 2 ? 3 : 1) % 10 === 0;
}

/** A text of the book, measured as the server does: without the spaces around it. */
export const textOfBook = (max: number, required = false): ValidatorFn => ({value}) => {
    const {length} = String(value ?? '').trim();

    if (required && !length) {
        return {required: true};
    }

    return length > max ? {maxlength: true} : null;
};

export const yearOfBook: ValidatorFn = ({value}) => {
    const year = String(value ?? '').trim();

    return !year || (/^\d+$/.test(year) && Number(year) <= lastYear()) ? null : {year: true};
};

export const isbnOfBook: ValidatorFn = ({value}) => {
    const typed = String(value ?? '').trim();
    const isbn = toIsbn(typed);

    return !isbn || (typed.length <= ISBN_LENGTH && hasCheckDigit(isbn)) ? null : {isbn: true};
};

/** A missing number is left to `required`. */
export const initialCopiesOfBook: ValidatorFn = ({value}) =>
    value === null || (Number.isInteger(value) && value >= 0 && value <= MAX_INITIAL_COPIES)
        ? null
        : {copies: true};
