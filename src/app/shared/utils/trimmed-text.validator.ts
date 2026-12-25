import {ValidatorFn} from '@angular/forms';

/** A text for a field of one line: a tab pasted from a table becomes a space, the server refuses it. */
export const oneLine = (value: string): string => value.replace(/\p{Cc}+/gu, ' ').trim();

/** A text measured as the server does: without the spaces around it. */
export const trimmedText = (max: number, required = false): ValidatorFn => ({value}) => {
    const {length} = String(value ?? '').trim();

    if (required && !length) {
        return {required: true};
    }

    return length > max ? {maxlength: true} : null;
};
