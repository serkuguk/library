import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Location} from '@angular/common';
import {APP_BOOTSTRAP_LISTENER, ApplicationRef} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';

// loaded lazily by the route, compiled here and not inside the time limit of the first test
import '@pages/catalog/catalog.component';

import {environment} from '../environments/environment';
import books from '../assets/demo/books.json';
import en from '../assets/i18n/en.json';
import sp from '../assets/i18n/sp.json';
import {AppComponent} from './app.component';
import {appConfig} from './app.config';
import {login} from '@features/auth/store/user.actions';
import {BROKEN_TOKEN, expiredToken, validToken} from './testing/token';

describe('AppComponent (the shell with the real configuration)', () => {
    let fixture: ComponentFixture<AppComponent>;
    let http: HttpTestingController;
    let router: Router;
    let languageRequests: string[];

    const element = (): HTMLElement => fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T | null => element().querySelector<T>(selector);
    const menu = (): string[] => Array.from(element().querySelectorAll('.sidenav-nav-link'))
        .map((link) => (link.textContent!.trim() || link.getAttribute('aria-label'))!);

    const GUEST_MENU = [sp.SIDENAV.HOME, sp.SIDENAV.CATEGORIES, sp.SIDENAV.BOOKS, sp.SIDENAV.ACCOUNT];

    function answerTranslations(): void {
        http.match((request) => request.url.includes('i18n')).forEach((request: TestRequest) => {
            languageRequests.push(request.request.url);
            request.flush(request.request.url.includes('en.json') ? en : sp);
        });
    }

    // `whenStable()` would wait for the sign-in and sign-out requests the test answers itself,
    // so this lets the scheduled change detection run instead
    async function settle(): Promise<void> {
        for (let turn = 0; turn < 3; turn++) {
            answerTranslations();
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    async function go(url: string): Promise<void> {
        await router.navigateByUrl(url);
        await settle();
    }

    async function start(url: string, token: string | null, width = 1280): Promise<void> {
        Object.defineProperty(window, 'innerWidth', {configurable: true, writable: true, value: width});
        localStorage.clear();

        if (token) {
            localStorage.setItem('access_token', token);
            localStorage.setItem('refresh_token', 'test-refresh');
        }

        await TestBed.configureTestingModule({
            imports: [AppComponent],
            providers: [...appConfig.providers, provideHttpClientTesting()],
        }).compileComponents();

        http = TestBed.inject(HttpTestingController);
        router = TestBed.inject(Router);
        fixture = TestBed.createComponent(AppComponent);
        // the router holds every navigation until the application is bootstrapped, which TestBed never does
        TestBed.inject(ApplicationRef).components.push(fixture.componentRef);
        TestBed.inject(APP_BOOTSTRAP_LISTENER).forEach((listener) => listener(fixture.componentRef));
        await settle();
        await go(url);
    }

    function expectGuestShell(): void {
        expect(one('app-user-panel')).toBeNull();
        expect(one('.account-link')).not.toBeNull();
        expect(menu()).toEqual(GUEST_MENU);
    }

    function expectSignedShell(): void {
        expect(one('app-user-panel')).not.toBeNull();
        expect(one('.account-link')).toBeNull();
        expect(menu()).toContain(sp.SIDENAV.DASHBOARD);
        expect(menu()).not.toContain(sp.SIDENAV.ACCOUNT);
    }

    async function signOut(): Promise<TestRequest> {
        one<HTMLButtonElement>('.user-trigger')!.click();
        await settle();
        one<HTMLButtonElement>('.user-dropdown__action')!.click();

        return http.expectOne(`${environment.server_url}/auth/signout`);
    }

    beforeEach(() => {
        languageRequests = [];
        Element.prototype.scrollIntoView = jest.fn();
        window.scrollTo = jest.fn();
        setScrollY(0);
    });

    function setScrollY(value: number): void {
        Object.defineProperty(window, 'scrollY', {configurable: true, writable: true, value});
    }

    it('QA-005 starts in Spanish', async () => {
        await start('/', null);

        expect(languageRequests).toEqual([expect.stringContaining('sp.json')]);
        expect(document.documentElement.lang).toBe('es');
        expect(document.title).toBe(sp.APP.NAME);
    });

    it('QA-003 opens /dashboard after sign-in, with the request unchanged', async () => {
        await start('/login', null);
        expectGuestShell();

        const inputs = Array.from(element().querySelectorAll<HTMLInputElement>('app-login input'));
        ['reader', 'test-value'].forEach((value, index) => {
            inputs[index].value = value;
            inputs[index].dispatchEvent(new Event('input', {bubbles: true}));
        });
        await settle();
        one<HTMLButtonElement>('app-login app-button button')!.click();

        const request = http.expectOne(`${environment.server_url}/auth/signin`);
        expect(request.request.method).toBe('POST');
        // the effect hands the whole action over, so its type goes along, as it did before the redesign
        expect(request.request.body).toEqual({username: 'reader', password: 'test-value', type: login.type});
        expect(request.request.headers.has('Authorization')).toBe(false);
        const access = validToken();
        request.flush({access_token: access, refresh_token: 'new-refresh'});
        await settle();

        expect(router.url).toBe('/dashboard');
        expect(localStorage.getItem('access_token')).toBe(access);
        expect(localStorage.getItem('refresh_token')).toBe('new-refresh');
        expectSignedShell();
    });

    it.each(['/dashboard', '/'])('QA-003 signing out on %s opens / with the guest shell', async (from) => {
        const access = validToken();
        await start(from, access);
        expectSignedShell();

        const request = await signOut();
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toBeNull();
        expect(request.request.headers.get('Authorization')).toBe(`Bearer ${access}`);
        request.flush({});
        await settle();

        expect(router.url).toBe('/');
        expect(localStorage.length).toBe(0);
        expectGuestShell();
    });

    it.each(['/', '/#books'])('QA-003 re-checks an expired token on the next navigation from / to %s', async (next) => {
        await start('/', validToken());
        expectSignedShell();

        localStorage.setItem('access_token', expiredToken());
        await go(next);

        expectGuestShell();
    });

    it.each([
        ['an expired token', expiredToken],
        ['a token that cannot be decoded', () => BROKEN_TOKEN],
    ])('QA-003 shows the guest shell for %s', async (_, token) => {
        await start('/', token());

        expectGuestShell();
        expect(one('.header-search, app-header-search')).not.toBeNull();
    });

    it('QA-003 gives a guest no search on /login', async () => {
        await start('/', null);
        expect(one('app-header-search')).not.toBeNull();

        await go('/login');

        expect(one('app-header-search')).toBeNull();
    });

    async function searchInHeader(text: string): Promise<void> {
        const input = one<HTMLInputElement>('app-header-search input')!;
        input.value = text;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        await settle();
    }

    it.each([1280, 375])(
        'QA-006 opens the catalogue from the header search at %i px and hides that search there', async (width) => {
            await start('/dashboard', validToken(), width);
            expect(one('app-header-search')).not.toBeNull();

            await searchInHeader('borges');
            http.expectOne('assets/demo/books.json').flush(books);
            await settle();

            expect(router.url).toBe('/catalog?q=borges');
            expect(one('app-header-search')).toBeNull();
            expect(one<HTMLInputElement>('app-catalog .catalog__search input')!.value).toBe('borges');
            expect(element().querySelectorAll('app-catalog tbody tr')).toHaveLength(2);
            expect(document.activeElement).toBe(one('app-catalog .catalog__search input'));

            await go('/readers');
            expect(one<HTMLInputElement>('app-header-search input')!.value).toBe('');
        });

    it('QA-006 keeps the catalogue item of the menu marked with a search in the address', async () => {
        await start('/catalog?q=borges', validToken());

        expect(one('.sidenav-nav-link.active')!.getAttribute('href')).toBe('/catalog');
        // only the header search hands the focus over to the field of the catalogue
        expect(document.activeElement).not.toBe(one('app-catalog .catalog__search input'));
    });

    it('runs no view transition for a change of the query alone, so clicks are not swallowed', async () => {
        const skipped: boolean[] = [];
        // jsdom has no view transitions
        Object.defineProperty(document, 'startViewTransition', {
            configurable: true,
            value: (update: () => Promise<void>) => {
                const index = skipped.push(false) - 1;
                const done = update();

                return {
                    ready: Promise.resolve(),
                    finished: done,
                    updateCallbackDone: done,
                    skipTransition: () => skipped[index] = true,
                };
            },
        });
        const last = (): boolean => skipped[skipped.length - 1];

        await start('/dashboard', validToken());
        await go('/catalog');
        expect(last()).toBe(false);
        http.expectOne('assets/demo/books.json').flush(books);
        await settle();

        const input = one<HTMLInputElement>('app-catalog .catalog__search input')!;
        input.value = 'borges';
        input.dispatchEvent(new Event('input', {bubbles: true}));
        await settle();
        expect(router.url).toBe('/catalog?q=borges');
        expect(last()).toBe(true);

        await go('/dashboard');
        expect(last()).toBe(false);

        // an anchor of the start page is animated as before
        await go('/');
        await go('/#books');
        expect(last()).toBe(false);
        delete (document as {startViewTransition?: unknown}).startViewTransition;
    });

    it('QA-008 sends a guest who searches in the header to /login', async () => {
        await start('/', null);

        await searchInHeader('borges');

        expect(router.url).toBe('/login');
        expect(one('app-catalog')).toBeNull();
        http.expectNone('assets/demo/books.json');
    });

    it('QA-004 moves the header, the page and the footer together with the menu', async () => {
        await start('/', null);
        const shifted = () => ['.header-wrapper', '.body', '.footer-wrapper']
            .map((selector) => one(selector)!.className.includes('trimmed'));

        expect(shifted()).toEqual([true, true, true]);

        one<HTMLButtonElement>('.menu-toggle')!.click();
        await settle();
        expect(shifted()).toEqual([false, false, false]);

        await go('/login');
        expect(shifted()).toEqual([false, false, false]);
    });

    it('QA-004 opens the menu over the page on a phone and closes it again', async () => {
        await start('/', null, 375);
        const open = () => one('.sidenav')!.classList.contains('sidenav--mobile-open');

        expect(open()).toBe(false);

        one<HTMLButtonElement>('.hamburger-btn')!.click();
        await settle();
        expect(open()).toBe(true);
        expect(document.body.classList).toContain('mobile-nav-open');

        one('.sidenav-backdrop')!.click();
        await settle();
        expect(open()).toBe(false);
        expect(document.body.classList).not.toContain('mobile-nav-open');
    });

    async function openDrawer(): Promise<void> {
        one<HTMLButtonElement>('.hamburger-btn')!.click();
        await settle();
    }

    async function choose(name: string): Promise<void> {
        Array.from(element().querySelectorAll<HTMLAnchorElement>('.sidenav-nav-link'))
            .find((link) => link.textContent!.trim() === name)!.click();
        await settle();
    }

    it.each(['.sidenav .menu-toggle', '.sidenav-backdrop'])(
        'QA-004 keeps the focus in the drawer of a phone and returns it after %s', async (closer) => {
            await start('/', null, 375);
            const page = one('.global-container')!;
            expect(page.hasAttribute('inert')).toBe(false);

            await openDrawer();
            expect(page.hasAttribute('inert')).toBe(true);
            expect(document.activeElement).toBe(one('.sidenav .menu-toggle'));

            one(closer)!.click();
            await settle();
            expect(page.hasAttribute('inert')).toBe(false);
            expect(document.activeElement).toBe(one('.hamburger-btn'));
        });

    it('QA-004 gives the focus to the section chosen in the drawer, also the second time', async () => {
        await start('/', null, 375);

        for (let time = 0; time < 2; time++) {
            await openDrawer();
            await choose(sp.SIDENAV.CATEGORIES);

            expect(one('.global-container')!.hasAttribute('inert')).toBe(false);
            expect(document.activeElement?.id).toBe('categories-title');
        }

        await openDrawer();
        await choose(sp.SIDENAV.ACCOUNT);

        expect(router.url).toBe('/login');
        expect(document.activeElement).toBe(one('.hamburger-btn'));
    });

    it('QA-001 starts another page at its top', async () => {
        await start('/', validToken());
        expect(window.scrollTo).not.toHaveBeenCalled();

        await go('/dashboard');

        expect(window.scrollTo).toHaveBeenCalledTimes(1);
        expect(window.scrollTo).toHaveBeenCalledWith({top: 0, behavior: 'instant'});
    });

    it.each([
        ['/', '/#books'],
        ['/login', '/#categories'],
    ])('QA-002 leaves the scroll to the anchor from %s to %s', async (from, to) => {
        await start(from, null);
        jest.mocked(window.scrollTo).mockClear();

        await go(to);

        expect(router.url).toBe(to);
        expect(window.scrollTo).not.toHaveBeenCalled();
    });

    it('QA-002 returns "back" to / to the position it was left at', async () => {
        await start('/', validToken());
        // the start page resets the scroll through this property, which jsdom does not have
        const toTop = jest.fn();
        Object.defineProperty(document.documentElement, 'scrollTop', {configurable: true, get: () => 0, set: toTop});
        setScrollY(900);
        await go('/dashboard');
        setScrollY(0);
        jest.mocked(window.scrollTo).mockClear();

        TestBed.inject(Location).back();
        await settle();

        expect(router.url).toBe('/');
        expect(window.scrollTo).toHaveBeenCalledTimes(1);
        expect(window.scrollTo).toHaveBeenCalledWith({left: 0, top: 900, behavior: 'instant'});
        expect(toTop).not.toHaveBeenCalled();
        delete (document.documentElement as {scrollTop?: number}).scrollTop;
    });

    it.each(['/dashboard', '/readers'])(
        'QA-003 sends an expired token from %s to /login when the address is chosen again', async (address) => {
            await start(address, validToken());
            expectSignedShell();

            localStorage.setItem('access_token', expiredToken());
            await go(address);

            expect(router.url).toBe('/login');
            expect(one('app-home, app-notfound-page')).toBeNull();
            expectGuestShell();
        });

    it.each(['/', '/login'])('QA-003 stays on %s with an expired token when it is chosen again', async (address) => {
        await start(address, expiredToken());

        await go(address);

        expect(router.url).toBe(address);
        expectGuestShell();
    });
});
