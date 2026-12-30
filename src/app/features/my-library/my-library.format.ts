import {computed, inject, Signal} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';

import {wholeDay} from '@shared/utils';

/** The days the cabinet writes, in the language of the page. The days of the API are days without a time. */
export interface Days {
    /** `31 dic 2026`. */
    full: (day: string) => string;
    /** `15 ene`, for a button. */
    short: (day: string) => string;
    /** `24 de diciembre`, for a title. */
    long: (day: string) => string;
    /** `jueves 31 de diciembre`, for the banner. */
    weekday: (day: string) => string;
}

/** The days between two days of the API, `to` after `from` counting up. Both are read in the same zone. */
export function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/**
 * Writes a day of the API in the words the cabinet needs. Read and written in UTC, so that it stays that day.
 * To be called where `inject()` works.
 */
export function libraryDays(): Signal<Days> {
    const translate = inject(TranslateService);

    return computed(() => {
        const locale = translate.currentLang() === 'en' ? 'en-GB' : 'es-ES';
        const writer = (options: Intl.DateTimeFormatOptions) => {
            const format = new Intl.DateTimeFormat(locale, {...options, timeZone: 'UTC'});

            // the Spanish weekday comes with a comma that the banner does not want; a day does not break at its spaces
            return (day: string): string => wholeDay(format.format(new Date(day)).replace(',', ''));
        };

        return {
            full: writer({day: 'numeric', month: 'short', year: 'numeric'}),
            short: writer({day: 'numeric', month: 'short'}),
            long: writer({day: 'numeric', month: 'long'}),
            weekday: writer({weekday: 'long', day: 'numeric', month: 'long'}),
        };
    });
}
