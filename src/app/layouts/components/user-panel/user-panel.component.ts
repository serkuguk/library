import {ChangeDetectionStrategy, Component, computed, ElementRef, HostListener, inject, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {TranslatePipe} from '@ngx-translate/core';

import {select, Store} from "@ngrx/store";
import * as fromLoginAction from "@core/auth/store/user.actions";
import * as fromLoginSelectors from "@core/auth/store/user.selectors";
import {Roles} from "@core/models/role";

const ROLE_COLOR: Record<string, string> = {
    [Roles.Admin]:     'var(--color-warm)',
    [Roles.Librarian]: 'var(--color-accent)',
    [Roles.Reader]:    'var(--color-cover-3)',
};

const ROLE_KEY: Record<string, string> = {
    [Roles.Admin]:     'USER_PANEL.ROLE.ADMIN',
    [Roles.Librarian]: 'USER_PANEL.ROLE.LIBRARIAN',
    [Roles.Reader]:    'USER_PANEL.ROLE.READER',
};

@Component({
    selector: 'app-user-panel',
    imports: [TranslatePipe],
    templateUrl: './user-panel.component.html',
    styleUrl: './user-panel.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class UserPanelComponent {
    private readonly store: Store = inject(Store);
    private elementRef = inject(ElementRef);

    private readonly user = toSignal(this.store.pipe(select(fromLoginSelectors.getUser)));
    public showPanel = signal<boolean>(false);

    public username = computed<string>(() => this.user()?.name ?? '');

    public userInitials = computed<string>(() => this.username()
        .split(/[\s._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0].toUpperCase())
        .join(''));

    private readonly role = computed<string>(() => this.user()?.role ?? '');

    /** An unknown role, or none yet, has no name and a neutral colour: it must not pass for a librarian. */
    public roleColor = computed<string>(() => ROLE_COLOR[this.role()] ?? 'var(--color-text-muted)');

    public roleKey = computed<string>(() => ROLE_KEY[this.role()] ?? '');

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
        this.store.dispatch(fromLoginAction.logOut());
    }
}
