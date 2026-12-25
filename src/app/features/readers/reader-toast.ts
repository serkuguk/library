import {inject} from '@angular/core';
import {Store} from '@ngrx/store';
import {ToastService} from 'springest/toast';

import {getUser} from '@core/auth/store/user.selectors';

/**
 * The messages of the app about a reader. They may come after the page was left, and they name a person: whoever sits
 * at the computer after the end of the session must not see them. To be called where `inject()` works.
 */
export function readerToast(): ToastService['mostrarToast'] {
    const toast = inject(ToastService);
    const user = inject(Store).selectSignal(getUser);
    const login = user()?.login;

    return (...message) => {
        if (user()?.login === login) {
            toast.mostrarToast(...message);
        }
    };
}
