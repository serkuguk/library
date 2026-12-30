import {afterEveryRender, ElementRef, inject} from '@angular/core';

/**
 * The library says "busy" only of a button it turns off, and an off button loses the focus: the button that was pressed
 * is not turned off, it says "busy" itself. After every render, since the library writes the attributes of its buttons
 * by itself and would take the mark away. The buttons that can be marked carry `data-write`; `busy` is the selector of
 * the buttons that wait, `null` when none does. To be called where `inject()` works.
 */
export function markBusy(busy: () => string | null): void {
    const root = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    afterEveryRender(() => {
        const waiting = busy();

        root.querySelectorAll('[data-write] button[aria-busy]').forEach((button) => button.removeAttribute('aria-busy'));

        if (waiting) {
            root.querySelectorAll(waiting).forEach((button) => button.setAttribute('aria-busy', 'true'));
        }
    });
}
