import {ElementRef, inject} from '@angular/core';

/**
 * Whether an answer that comes late may still move the focus: not once the person has typed, or has gone to another
 * place, while it was on its way. To be called where `inject()` works.
 */
export function lateFocus() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let left: Element | null = null;
    let typed = false;
    let entered = false;

    host.addEventListener('input', () => typed = true);

    /** An action begins with the focus here; the one the page is about to move it to, when it does so itself. */
    const start = (at: Element | null = document.activeElement): void => {
        left = at;
        typed = false;
        entered = false;
    };

    return {
        start,
        /**
         * A button that sends is off while the answer is on its way, and the focus is lost with it: the number takes
         * it before the request, selected, so that a scan is not lost.
         */
        click(event?: Event): void {
            // Enter in the number is not a press of a button
            if (event?.type !== 'click') {
                return;
            }

            const number = host.querySelector<HTMLInputElement>('[data-field="number"] input');
            number?.focus();
            number?.select();
        },
        /** Enter on a number while the page was busy: the number is whole, the answer may select it. */
        enter(): void {
            start();
            entered = true;
        },
        /** Such a number is waiting, so the focus belongs to it and to nothing else. */
        waiting: (): boolean => entered,
        /** Nothing typed, and the focus is where it was or nowhere: a button that goes off or away loses it. */
        allowed(): boolean {
            const now = document.activeElement;

            return !typed && (now === null || now === document.body || now === left);
        },
    };
}
