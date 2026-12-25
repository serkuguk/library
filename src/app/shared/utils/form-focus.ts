import {afterNextRender, ElementRef, inject, Injector} from '@angular/core';
import {FormGroup} from '@angular/forms';

/**
 * Moves the focus inside the form of a page, where each `data-field` names its control. Always after the render, so
 * that a field is read together with its error. To be called where `inject()` works.
 */
export function formFocus() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    const injector = inject(Injector);
    const field = (name: string): void => {
        afterNextRender(() => {
            const block = host.nativeElement.querySelector<HTMLElement>(`[data-field="${name}"]`);
            block?.querySelector<HTMLElement>('input, textarea, [role="combobox"]')?.focus();
            // the focus shows the field alone, its name and its error have to be seen with it
            block?.scrollIntoView({block: 'nearest'});
        }, {injector});
    };

    return {
        field,

        firstInvalid(form: FormGroup): void {
            const [name] = Object.entries(form.controls).find(([, control]) => control.invalid) ?? [];

            if (name) {
                field(name);
            }
        },

        /**
         * The button was off while it waited and the focus was lost with it. A user who has gone on to
         * a field meanwhile stays there.
         */
        submit(): void {
            afterNextRender(() => {
                if (!document.activeElement || document.activeElement === document.body) {
                    host.nativeElement.querySelector<HTMLElement>('button[type="submit"]')?.focus();
                }
            }, {injector});
        },
    };
}
