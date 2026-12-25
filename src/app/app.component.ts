import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    HostListener,
    inject,
    Injector,
    OnInit,
    Renderer2,
    signal,
    viewChild,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ISideNavToggle} from '@layouts/components/sidenav/interfaces/side-nav-toggle.interface';

//Store
import {Store} from "@ngrx/store";
import {loggedGuard} from "@core/auth/auth.guard";
import {hasValidToken} from "@core/auth/has-valid-token";
import {checkSession} from "@core/auth/session";
import {AuthTokenStorageService} from "@core/services/auth-token-storage.service";
import {BodyComponent} from "@layouts/components/body/body.component";
import {HeaderComponent} from "@layouts/components/header/header.component";
import {OfflineBannerComponent} from "@layouts/components/offline-banner/offline-banner.component";
import {FooterComponent} from "@layouts/components/footer/footer.component";
import {SidenavComponent} from "@layouts/components/sidenav/components/sidenav/sidenav.component";
import {filter} from "rxjs/operators";
import {NavigationEnd, NavigationSkipped, Router, Scroll} from "@angular/router";
import {ToastComponent} from "springest/toast";

@Component({
    selector: 'app-root',
    imports: [
        SidenavComponent,
        HeaderComponent,
        OfflineBannerComponent,
        BodyComponent,
        FooterComponent,
        ToastComponent,
    ],
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppComponent implements OnInit {
    public store: Store = inject(Store);
    public router: Router = inject(Router);
    private readonly renderer = inject(Renderer2);
    private readonly tokenStorage = inject(AuthTokenStorageService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly header = viewChild.required(HeaderComponent);
    /** Everything behind the drawer of a phone. */
    private readonly page = viewChild.required<ElementRef<HTMLElement>>('page');
    private path: string | null = null;

    public isSideNavCollapsed = signal<boolean>(false);
    public screenWidth = signal<number>(window.innerWidth);
    public mobileOpen = signal<boolean>(false);
    /** The one sign-in flag of the shell, the same check the closed routes use. */
    public signedIn = signal<boolean>(hasValidToken(this.tokenStorage));
    private readonly url = signal<string>(this.router.url);
    /** A guest gets no search on the sign-in page, and the catalogue has a search of its own. */
    public showSearch = computed(() => {
        const path = this.url().split(/[?#]/)[0];

        return path !== '/catalog' && (this.signedIn() || !path.startsWith('/login'));
    });

    @HostListener('window:resize')
    public onWindowResize(): void {
        this.screenWidth.set(window.innerWidth);
        if (window.innerWidth > 768 && this.mobileOpen()) {
            this.onSidenavClose();
        }
    }

    ngOnInit(): void {
        // signing out on `/` leads to the same address, which the router reports as skipped
        this.router.events.pipe(
            filter(event => event instanceof NavigationEnd || event instanceof NavigationSkipped),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe((event) => {
            if (event instanceof NavigationEnd) {
                this.resetScroll();
            }

            // the guard of a page has checked the session already; a skipped navigation runs no guard
            if (event instanceof NavigationSkipped || !this.isGuardedPage()) {
                checkSession(this.store, this.tokenStorage);
            }

            this.signedIn.set(hasValidToken(this.tokenStorage));
            this.url.set(this.router.url);

            // the same address again runs no guard, so a closed page would stay on a dead session
            if (event instanceof NavigationSkipped && !this.signedIn() && this.isClosedPage()) {
                this.router.navigate(['/login']);
            }
        });

        this.router.events.pipe(
            filter(event => event instanceof Scroll),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(({position}) => this.restoreScroll(position));
    }

    public onToggleSideNav(data: ISideNavToggle): void {
        this.screenWidth.set(data.screenWidth);
        this.isSideNavCollapsed.set(data.collapsed);
    }

    public onHamburgerClick(): void {
        this.mobileOpen.set(true);
        this.renderer.addClass(document.body, 'mobile-nav-open');
    }

    public onSidenavClose(): void {
        this.mobileOpen.set(false);
        this.renderer.removeClass(document.body, 'mobile-nav-open');

        // after the render that lifts `inert`; a page that has taken the focus itself keeps it
        afterNextRender(() => {
            if (!this.page().nativeElement.contains(document.activeElement)) {
                this.header().focusMenuButton();
            }
        }, {injector: this.injector});
    }

    private isGuardedPage(): boolean {
        return !!this.router.routerState.snapshot.root.firstChild?.routeConfig?.canActivate?.length;
    }

    private isClosedPage(): boolean {
        return !!this.router.routerState.snapshot.root.firstChild?.routeConfig?.canActivate?.includes(loggedGuard);
    }

    /** The router knows a position only for "back" and "forward". */
    private restoreScroll(position: [number, number] | null | undefined): void {
        if (!position) {
            return;
        }

        const [left, top] = position;
        // after the render, the page has to be tall enough again
        afterNextRender(() => window.scrollTo({left, top, behavior: 'instant'}), {injector: this.injector});
    }

    /** Another page starts at its top; an anchor scrolls by itself and "back" is restored above. */
    private resetScroll(): void {
        const url = this.router.url;
        const path = url.split(/[?#]/)[0];
        const isAnotherPage = this.path !== null && path !== this.path;
        this.path = path;

        if (isAnotherPage && !this.router.parseUrl(url).fragment
            && this.router.lastSuccessfulNavigation()?.trigger !== 'popstate') {
            window.scrollTo({top: 0, behavior: 'instant'});
        }
    }

}
