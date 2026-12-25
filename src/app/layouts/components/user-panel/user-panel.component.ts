import {ChangeDetectionStrategy, Component, computed, ElementRef, HostListener, inject, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {TranslatePipe} from '@ngx-translate/core';
import * as fromAuth from "@pages/auth";

import {select, Store} from "@ngrx/store";
import * as fromLoginAction from "@pages/auth/store/user.actions";
import * as fromLoginSelectors from "@pages/auth/store/user.selectors";

const ROLE_COLOR: Record<string, string> = {
    admin:     'var(--color-warm)',
    librarian: 'var(--color-accent)',
    reader:    'var(--color-cover-3)',
};

const ROLE_KEY: Record<string, string> = {
    admin:     'USER_PANEL.ROLE.ADMIN',
    librarian: 'USER_PANEL.ROLE.LIBRARIAN',
    reader:    'USER_PANEL.ROLE.READER',
};

@Component({
    selector: 'app-user-panel',
    imports: [TranslatePipe],
    templateUrl: './user-panel.component.html',
    styleUrl: './user-panel.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class UserPanelComponent {
    private readonly store: Store<fromAuth.State> = inject(Store);
    private elementRef = inject(ElementRef);

    private readonly user = toSignal(this.store.pipe(select(fromLoginSelectors.getUser)));
    public showPanel = signal<boolean>(false);

    public username = computed<string>(() => this.user()?.username ?? '');

    public userInitials = computed<string>(() => this.username()
        .split(/[\s._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0].toUpperCase())
        .join(''));

    private readonly role = computed<string>(() => String((this.user() as {role?: string} | null | undefined)?.role ?? ''));

    public roleColor = computed<string>(() => ROLE_COLOR[this.role()] ?? ROLE_COLOR['librarian']);

    public roleKey = computed<string>(() => ROLE_KEY[this.role()] ?? ROLE_KEY['librarian']);

    public userMenuToggle(): void {
        this.showPanel.update(v => !v);
    }

    @HostListener('document:click', ['$event'])
    public onClosePanelExternalClick(event: MouseEvent): void {
        if (!this.elementRef.nativeElement.contains(event.target as HTMLElement) && this.showPanel()) {
            this.showPanel.set(false);
        }
    }

    public logout(): void {
        this.store.dispatch(fromLoginAction.logOut({user: null}));
    }
}
