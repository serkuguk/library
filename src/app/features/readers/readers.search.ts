import {inject, Injectable, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {Store} from '@ngrx/store';
import {filter} from 'rxjs/operators';

import {getStatus} from '@core/auth/store/user.selectors';
import {ReaderQuery} from './readers.api';

const NOTHING: ReaderQuery = {q: '', blocked: null, page: 1};

/**
 * What the list of readers is asked for. It is kept here and not in the address: the name of a person must not stay
 * in the history of the browser. The end of the session takes it away, the next user finds nothing of it.
 */
@Injectable({providedIn: 'root'})
export class ReadersSearch {
    private readonly state = signal(NOTHING);
    readonly query = this.state.asReadonly();

    constructor() {
        inject(Store).select(getStatus)
            .pipe(filter((status) => status === 'anonymous'), takeUntilDestroyed())
            .subscribe(() => this.state.set(NOTHING));
    }

    /** Another search or filter starts on its first page. */
    change(change: Partial<ReaderQuery>): void {
        this.state.update((query) => ({...query, page: 1, ...change}));
    }
}
