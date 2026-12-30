import {effect, Signal, signal, untracked} from '@angular/core';

/** What `rereader` needs of a resource: `HttpResourceRef` has it. */
interface Rereadable {
    reload(): boolean;
    readonly isLoading: Signal<boolean>;
}

export interface Rereader {
    /**
     * Reads again what a write may have changed. A resource that is reading, for whatever reason, refuses `reload()`
     * and does nothing: what comes then may have been asked for before the write. So the read is waited for and then
     * made again. `done` is called once the read that was asked for has ended, whether it
     * was answered or failed; it is called at once when there is nothing to read. Writes that wait for the same read
     * have their `done` called together, one after the other, so a `done` that moves the focus must check that it
     * belongs to the latest write.
     */
    reread(done?: () => void): void;
}

/** To be called where `effect` may be created: a service, a component or a field of one. */
export function rereader(resource: Rereadable): Rereader {
    /** Asked for while a read was running that refused it: it starts when that read has ended. */
    let waiting: (() => void)[] | null = null;
    /** The read that was asked for is on its way. */
    let running: (() => void)[] | null = null;
    // the end of a read is seen by the effect, which has to run once after every start
    const started = signal(0);

    function ask(done: (() => void)[]): void {
        if (resource.reload()) {
            running = [...(running ?? []), ...(waiting ?? []), ...done];
            waiting = null;
            // the state of the resource is worked out when it is read: nobody has asked since `reload`
            untracked(resource.isLoading);
            started.update((count) => count + 1);
        } else if (untracked(resource.isLoading)) {
            waiting = [...(waiting ?? []), ...done];
        } else {
            done.forEach((call) => call());
        }
    }

    effect(() => {
        started();

        if (resource.isLoading()) {
            return;
        }

        untracked(() => {
            if (waiting) {
                const done = waiting;

                waiting = null;
                ask(done);
            } else if (running) {
                const done = running;

                running = null;
                done.forEach((call) => call());
            }
        });
    });

    return {
        reread: (done) => ask(done ? [done] : []),
    };
}
