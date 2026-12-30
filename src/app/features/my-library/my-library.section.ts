import {HttpResourceRef} from '@angular/common/http';
import {computed, linkedSignal, Signal} from '@angular/core';

import {rereader} from '@shared/api/reread';

/**
 * What a page needs of a read that may fail and be repeated: the last answer, which stays while a read of it fails,
 * and what the read is doing. The three states of one section are separate: it is loading, it has nothing to show
 * because the read failed, or it shows what may be out of date.
 */
export interface Section<T> {
    /** The last answer, `null` while there has been none. */
    readonly data: Signal<T | null>;
    /** The first read is on its way: there is nothing to show yet. */
    readonly loading: Signal<boolean>;
    /** A read failed and there is nothing to show: the section says so and offers to try again. */
    readonly failed: Signal<boolean>;
    /** A read failed after one succeeded: what is shown may be out of date. */
    readonly stale: Signal<boolean>;
    /** A read is on its way, the first or a later one: the answer that is shown may be about to change. */
    readonly reading: Signal<boolean>;
    /**
     * Reads again; the answer that is shown stays until the new one comes. A read that is already running and cannot
     * be restarted is waited for, and then the read is made again.
     */
    reload(): void;
    /** Takes an answer that was read by hand as the one of the section. */
    set(value: T): void;
}

/** A section that keeps the last answer of `resource`. To be called where `linkedSignal` may be created. */
export function sectionOf<T>(resource: HttpResourceRef<T | undefined>): Section<T> {
    const data = linkedSignal<T | undefined, T | null>({
        source: () => resource.hasValue() ? resource.value() : undefined,
        computation: (read, previous) => read ?? previous?.value ?? null,
    });
    const errored = computed(() => resource.status() === 'error');
    const again = rereader(resource);

    return {
        data: data.asReadonly(),
        loading: computed(() => data() === null && resource.isLoading()),
        failed: computed(() => data() === null && errored()),
        stale: computed(() => data() !== null && errored()),
        reading: resource.isLoading,
        reload: () => again.reread(),
        set: (value) => resource.set(value),
    };
}
