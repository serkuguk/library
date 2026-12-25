import {computed, inject, Signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {Store} from '@ngrx/store';

import {getUser} from '@core/auth/store/user.selectors';
import {Roles} from '@core/models/role';

/** The roles that work in the library: they keep the catalogue and the readers. The API holds the same rule. */
export const STAFF_ROLES = [Roles.Admin, Roles.Librarian];

/** Whether the signed-in user is one of them; false while the role is unknown. To be called where `inject()` works. */
export function isStaff(): Signal<boolean> {
    const user = toSignal(inject(Store).select(getUser), {requireSync: true});

    return computed(() => STAFF_ROLES.some((role) => role === user()?.role));
}
