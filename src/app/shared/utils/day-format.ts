import {computed, inject, Signal} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';

/**
 * Writes a day of the API (`YYYY-MM-DD`) in the language of the page. Read and written in the same zone, so that it
 * stays that day. To be called where `inject()` works.
 */
export function dayFormat(): Signal<(day: string) => string> {
    const translate = inject(TranslateService);

    return computed(() => {
        const format = new Intl.DateTimeFormat(translate.currentLang() === 'en' ? 'en-GB' : 'es-ES',
            {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});

        return (day) => format.format(new Date(day));
    });
}

/** A written day that no line breaks inside: its spaces do not break. */
export const wholeDay = (day: string): string => day.replace(/ /g, ' ');
