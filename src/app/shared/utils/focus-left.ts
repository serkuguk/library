/**
 * The focus has not been taken elsewhere while a write was on its way: nothing has it (it fell to `body` with the button
 * that held it), or it is still inside `pressed`, the selector of what the reader pressed or of the window that is going
 * away. A reader who has gone on to another field or link keeps the focus there.
 */
export function focusIsLeft(pressed: string): boolean {
    const active = document.activeElement;

    return !active || active === document.body || !!active.closest(pressed);
}
