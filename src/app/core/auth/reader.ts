import {computed, inject, Signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {Store} from '@ngrx/store';

import {getUser} from '@core/auth/store/user.selectors';
import {Roles} from '@core/models/role';

/**
 * Whether the signed-in user is a reader, who has books and reservations of their own; false for the staff and while
 * the role is unknown or one this version does not know. To be called where `inject()` works.
 */
export function isReader(): Signal<boolean> {
    const user = toSignal(inject(Store).select(getUser), {requireSync: true});

    return computed(() => user()?.role === Roles.Reader);
}
