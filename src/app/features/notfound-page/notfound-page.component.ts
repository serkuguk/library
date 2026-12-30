import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {Store} from '@ngrx/store';
import {TranslatePipe} from '@ngx-translate/core';
import {getUser} from '@core/auth/store/user.selectors';
import {homeUrl} from '@core/models/role';

const BACK_LABELS = {
    '/dashboard': 'PAGES.NOT_FOUND.BACK',
    '/my-library': 'PAGES.NOT_FOUND.BACK_MY_LIBRARY',
    '/catalog': 'PAGES.NOT_FOUND.BACK_CATALOG',
} as const;

@Component({
    selector: 'app-notfound-page',
    imports: [RouterLink, TranslatePipe],
    templateUrl: './notfound-page.component.html',
    styleUrl: './notfound-page.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class NotfoundPageComponent {
    /** A picture that did not load is removed instead of leaving a broken icon. */
    readonly pictureFailed = signal(false);
    private readonly user = toSignal(inject(Store).select(getUser), {requireSync: true});
    /** The way back leads to the start page of the role; without a known user that is the catalogue. */
    readonly back = computed(() => {
        const user = this.user();
        const url = user ? homeUrl(user.role) : '/catalog';

        return {url, label: BACK_LABELS[url]};
    });
}
