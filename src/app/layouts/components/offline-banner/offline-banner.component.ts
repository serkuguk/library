import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {Router} from '@angular/router';
import {Store} from '@ngrx/store';
import {TranslatePipe} from '@ngx-translate/core';
import {scan} from 'rxjs/operators';

import {checkSession} from '@core/auth/session';
import {getStatus} from '@core/auth/store/user.selectors';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';

/** Tells that there is a session nobody could ask the server about, and lets the user ask again. */
@Component({
    selector: 'app-offline-banner',
    imports: [TranslatePipe],
    templateUrl: './offline-banner.component.html',
    styleUrl: './offline-banner.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class OfflineBannerComponent {
    /** The wide menu is shown, the same flag the header, the page and the footer take. */
    readonly collapsed = input<boolean>(false);

    private readonly store: Store = inject(Store);
    private readonly tokenStorage = inject(AuthTokenStorageService);
    private readonly router = inject(Router);

    private readonly status = toSignal(this.store.select(getStatus), {requireSync: true});
    /** Stays while the server is asked again, which every retry and navigation does: it must not blink. */
    readonly visible = toSignal(this.store.select(getStatus).pipe(
        scan((shown, status) => status === 'unavailable' || (shown && status === 'checking'), false),
    ), {requireSync: true});
    readonly retrying = computed(() => this.status() === 'checking');

    public retry(): void {
        // an expired token ends the session without a request, and nothing else would leave the page
        if (!checkSession(this.store, this.tokenStorage)) {
            void this.router.navigate(['/login']);
        }
    }
}
