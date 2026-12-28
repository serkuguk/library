import {afterNextRender, DestroyRef, ElementRef, inject, Injector, signal} from '@angular/core';
import {Observable} from 'rxjs';

import {writeFailureKey} from '@shared/api/write';

/** An inventory number for a message: a line does not break after its hyphens (word joiners). */
export const unbroken = (inventoryNumber: string): string => inventoryNumber.replace(/-/g, '-\u2060');

/**
 * The state of a window that sends one change: open or not, waiting for the answer,
 * and what it has to say. `reload` asks for the card under the window anew. To be called where
 * `inject()` works.
 */
export function writeDialog(reload: () => void) {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    const injector = inject(Injector);
    const visible = signal(false);
    const sending = signal(false);
    const message = signal<string | null>(null);
    /** An answer never came, so the card may not show what the catalogue holds. */
    let unanswered = false;
    let destroyed = false;

    inject(DestroyRef).onDestroy(() => destroyed = true);

    const card = (): void => {
        if (!destroyed) {
            reload();
        }
    };

    return {
        visible: visible.asReadonly(),
        sending: sending.asReadonly(),
        message: message.asReadonly(),
        reload: card,

        open(): void {
            sending.set(false);
            message.set(null);
            unanswered = false;
            visible.set(true);
        },

        /** What was said no longer holds: the user has changed what it was about. */
        clearMessage(): void {
            message.set(null);
        },

        /** Nothing is sent; while an answer is on its way the window stays. */
        close(): void {
            if (!visible() || sending()) {
                return;
            }

            visible.set(false);

            if (unanswered) {
                card();
            }
        },

        /**
         * `done` tells the user, also one who has left the page meanwhile. `refused` gives the key
         * of the words for a refusal this window treats in a way of its own. `left` is told of a
         * failure when the page was left and there is no window to say it in.
         */
        send<T>(request: Observable<T>, done: (result: T) => void,
                refused: (error: unknown) => string | null, left?: (reason: string, error: unknown) => void): void {
            sending.set(true);
            message.set(null);
            request.subscribe({
                next: (result) => {
                    done(result);
                    sending.set(false);
                    visible.set(false);
                    card();
                },
                error: (error: unknown) => {
                    const failure = writeFailureKey(error);

                    if (destroyed) {
                        left?.(failure, error);

                        return;
                    }

                    unanswered ||= failure === 'ERRORS.SAVE_NO_ANSWER';
                    sending.set(false);
                    message.set(refused(error) ?? failure);
                    // the words come under the fields, where the window may have to be scrolled to them
                    afterNextRender(() => host.nativeElement.querySelector('.write-dialog__message p')
                        ?.scrollIntoView({block: 'nearest'}), {injector});
                },
            });
        },
    };
}
