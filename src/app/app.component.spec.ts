import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Location} from '@angular/common';
import {APP_BOOTSTRAP_LISTENER, ApplicationRef} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {ScannedActionsSubject, Store} from '@ngrx/store';
import {firstValueFrom} from 'rxjs';

// loaded lazily by the route, compiled here and not inside the time limit of the first test
import '@pages/catalog/book-form/book-form.component';
import '@pages/catalog/book/book.component';
import '@pages/catalog/catalog.component';
import '@pages/my-library/my-library.component';

import {User} from '@core/models/backend/user';
import {environment} from '../environments/environment';
import {environment as production} from '../environments/environment.prod';
import en from '../assets/i18n/en.json';
import sp from '../assets/i18n/sp.json';
import {AppComponent} from './app.component';
import {appConfig} from './app.config';
import {login} from '@core/auth/store/user.actions';
import {getUserState} from '@core/auth/store/user.selectors';
import {book, bookDetails, bookPage} from './testing/books';
import {myFinePage, myLoans, myReservations} from './testing/my-library';
import {BROKEN_TOKEN, expiredToken, validToken} from './testing/token';
import {LIBRARIAN, READER} from './testing/users';

describe('AppComponent (the shell with the real configuration)', () => {
    let fixture: ComponentFixture<AppComponent>;
    let http: HttpTestingController;
    let router: Router;
    let languageRequests: string[];
    /** How `me` answers: with a user, or with a status. */
    let me: User | number;
    let meRequests: TestRequest[];

    const element = (): HTMLElement => fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T | null => element().querySelector<T>(selector);
    const menu = (): string[] => Array.from(element().querySelectorAll('.sidenav-nav-link'))
        .map((link) => (link.textContent!.trim() || link.getAttribute('aria-label'))!);

    const isBooks = ({url}: {url: string}): boolean => url === `${environment.server_url}/books`;
    const GUEST_MENU = [sp.SIDENAV.HOME, sp.SIDENAV.CATEGORIES, sp.SIDENAV.BOOKS, sp.SIDENAV.ACCOUNT];

    function answerTranslations(): void {
        http.match((request) => request.url.includes('i18n')).forEach((request: TestRequest) => {
            languageRequests.push(request.request.url);
            request.flush(request.request.url.includes('en.json') ? en : sp);
        });
    }

    function answerMe(): void {
        http.match(`${environment.server_url}/auth/me`).forEach((request: TestRequest) => {
            meRequests.push(request);

            if (typeof me === 'number') {
                request.flush(null, {status: me, statusText: 'Error'});
            } else {
                request.flush(me);
            }
        });
    }

    /** The cabinet of a reader asks for its own books, reservations and unpaid fines. */
    function answerMyLibrary(): void {
        const me = `${environment.server_url}/me`;

        http.match(`${me}/loans`).forEach((request) => request.flush(myLoans()));
        http.match(`${me}/reservations`).forEach((request) => request.flush(myReservations()));
        http.match(`${me}/fines?page=1&size=10`).forEach((request) => request.flush(myFinePage([])));
    }

    // `whenStable()` would wait for the sign-in requests the test answers itself,
    // so this lets the scheduled change detection run instead
    async function settle(): Promise<void> {
        for (let turn = 0; turn < 3; turn++) {
            answerTranslations();
            answerMe();
            answerMyLibrary();
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    // a closed page opens only after `me`, so the navigation is answered before it is awaited
    async function go(url: string): Promise<void> {
        const done = router.navigateByUrl(url);
        await settle();
        await done;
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

    async function signOut(): Promise<void> {
        one<HTMLButtonElement>('.user-trigger')!.click();
        await settle();
        one<HTMLButtonElement>('.user-dropdown__action')!.click();
        await settle();
    }

    async function typeCredentials(name: string, password: string): Promise<void> {
        const inputs = Array.from(element().querySelectorAll<HTMLInputElement>('app-login input'));
        [name, password].forEach((value, index) => {
            inputs[index].value = value;
            inputs[index].dispatchEvent(new Event('input', {bubbles: true}));
        });
        await settle();
        one<HTMLButtonElement>('app-login app-button button')!.click();
    }

    const signInAnswer = (accessToken: string, user: User) =>
        ({accessToken, expiresAt: '2030-01-01T00:00:00Z', user});

    beforeEach(() => {
        languageRequests = [];
        me = LIBRARIAN;
        meRequests = [];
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

    it('QA-020 signs in at the API of both builds with login and password alone', async () => {
        const address = 'http://localhost:8080/api/v1';
        expect(environment.server_url).toBe(address);
        expect(production.server_url).toBe(address);
        expect(environment).not.toHaveProperty('jwtAllowedDomains');
        expect(production).not.toHaveProperty('jwtAllowedDomains');

        await start('/login', null);
        expectGuestShell();
        await typeCredentials('librarian', 'test-value');

        const request = http.expectOne(`${address}/auth/login`);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual({login: 'librarian', password: 'test-value'});
        expect(request.request.headers.has('Authorization')).toBe(false);
        const access = validToken();
        request.flush(signInAnswer(access, LIBRARIAN));
        await settle();

        expect(router.url).toBe('/dashboard');
        expect(localStorage.getItem('access_token')).toBe(access);
        expect(localStorage.getItem('refresh_token')).toBeNull();
        expectSignedShell();
        expect(one('.user-trigger__name')!.textContent!.trim()).toBe(LIBRARIAN.name);
        // the answer of the sign-in names the user, nobody else is asked
        expect(meRequests).toEqual([]);
    });

    it('opens the library of the reader after their sign-in', async () => {
        await start('/login', null);
        await typeCredentials('reader', 'test-value');

        http.expectOne(`${environment.server_url}/auth/login`).flush(signInAnswer(validToken(), READER));
        await settle();

        expect(router.url).toBe('/my-library');
        expect(one('app-my-library h1')!.textContent!.trim()).toBe(sp.PAGES.MY_LIBRARY.TITLE);
        expect(one('.user-trigger__role')!.textContent!.trim()).toBe(sp.USER_PANEL.ROLE.READER);
    });

    it('QA-035 keeps the password and the token out of the state, the logs and the storage', async () => {
        const sent: unknown[] = [];
        const actions: {type: string}[] = [];
        const logged = ['log', 'info', 'warn', 'error', 'debug']
            .map((method) => jest.spyOn(console, method as 'log'));
        // what the developer tools of the browser receive
        const send = (...message: unknown[]) => sent.push(message);
        Object.defineProperty(window, '__REDUX_DEVTOOLS_EXTENSION__', {
            configurable: true,
            value: {
                send,
                connect: () => ({
                    init: jest.fn(),
                    send,
                    error: jest.fn(),
                    unsubscribe: jest.fn(),
                    subscribe: (listener: (change: {type: string}) => void) => {
                        setTimeout(() => listener({type: 'START'}));

                        return jest.fn();
                    },
                }),
            },
        });

        await start('/login', null);
        TestBed.inject(ScannedActionsSubject).subscribe((action) => actions.push(action));
        await typeCredentials('librarian', 'secret-of-the-test');
        const access = validToken();
        http.expectOne(`${environment.server_url}/auth/login`).flush(signInAnswer(access, LIBRARIAN));
        await settle();

        const toTools = JSON.stringify(sent);
        expect(toTools).toContain(login.type);
        expect(toTools).toContain('***');
        expect(toTools).not.toContain('secret-of-the-test');
        expect(toTools).not.toContain(access);
        // the sign-in itself needs the password, no other action holds it
        expect(JSON.stringify(actions.filter((action) => action.type !== login.type))).not.toContain('secret-of-the-test');
        expect(JSON.stringify(actions)).not.toContain(access);
        const state = JSON.stringify(await firstValueFrom(TestBed.inject(Store).select(getUserState)));
        expect(state).not.toContain('secret-of-the-test');
        expect(state).not.toContain(access);
        expect(JSON.stringify(logged.flatMap((spy) => spy.mock.calls))).not.toContain('secret-of-the-test');
        expect(JSON.stringify(logged.flatMap((spy) => spy.mock.calls))).not.toContain(access);
        expect(Object.keys(localStorage)).toEqual(['access_token']);

        delete (window as {__REDUX_DEVTOOLS_EXTENSION__?: unknown}).__REDUX_DEVTOOLS_EXTENSION__;
        logged.forEach((spy) => spy.mockRestore());
    });

    it('asks `me` once after a reload of a closed page, with one token, and none for the translations', async () => {
        await start('/', null);
        const access = validToken();
        localStorage.setItem('access_token', access);

        await go('/dashboard');

        expect(meRequests).toHaveLength(1);
        expect(meRequests[0].request.headers.getAll('Authorization')).toEqual([`Bearer ${access}`]);
        expectSignedShell();
    });

    it.each(['/', '/dashboard'])('asks `me` once on %s while the server is unavailable', async (address) => {
        me = 500;
        await start('/', null);
        localStorage.setItem('access_token', validToken());

        await go(address);

        expect(router.url).toBe(address);
        expect(meRequests).toHaveLength(1);
        expect(one('app-user-panel')).not.toBeNull();
    });

    it('shows the banner of a lost connection until "retry" reaches the server', async () => {
        me = 500;
        await start('/', null);
        localStorage.setItem('access_token', validToken());
        await go('/dashboard');

        expect(router.url).toBe('/dashboard');
        expect(one('app-offline-banner')!.textContent).toContain(sp.ERRORS.OFFLINE);
        // below the header, above the page
        expect(one('.global-container > header + app-offline-banner + main')).not.toBeNull();
        expect(menu()).toEqual([sp.SIDENAV.HOME, sp.SIDENAV.CATALOG]);
        expect(one('.user-trigger__role')!.textContent!.trim()).toBe('');

        me = LIBRARIAN;
        one<HTMLButtonElement>('app-offline-banner button')!.click();
        await settle();

        expect(one('.offline-banner')).toBeNull();
        expect(router.url).toBe('/dashboard');
        expectSignedShell();
        expect(one('.user-trigger__name')!.textContent!.trim()).toBe(LIBRARIAN.name);
    });

    it('QA-035 takes the banner down as soon as another request reaches the server', async () => {
        me = 500;
        await start('/', null);
        localStorage.setItem('access_token', validToken());
        await go('/catalog');
        expect(one('.offline-banner')).not.toBeNull();
        const before = meRequests.length;

        me = LIBRARIAN;
        http.expectOne(isBooks).flush(bookPage([book(1)]));
        await settle();

        expect(meRequests).toHaveLength(before + 1);
        expect(one('.offline-banner')).toBeNull();
        expectSignedShell();
    });

    it('QA-027 says that a new book was added, on the page of that book', async () => {
        await start('/catalog/new', validToken());
        const type = (field: string, value: string) => {
            const input = one<HTMLInputElement>(`[data-field="${field}"] input`)!;
            input.value = value;
            input.dispatchEvent(new Event('input'));
        };

        type('title', 'Ficciones');
        type('author', 'Jorge Luis Borges');
        await settle();
        one<HTMLButtonElement>('app-book-form button[type="submit"]')!.click();
        await settle();
        http.expectOne(`${environment.server_url}/books`).flush(bookDetails(31), {status: 201, statusText: 'Created'});
        await settle();
        http.expectOne(`${environment.server_url}/books/31`).flush(bookDetails(31));
        await settle();

        expect(router.url).toBe('/catalog/31');
        expect(one('app-toast')!.textContent).toContain(sp.PAGES.BOOK_FORM.CREATED);
    });

    it('ends the session when `me` refuses the token after a reload', async () => {
        await start('/', null);
        me = 401;
        localStorage.setItem('access_token', validToken());

        await go('/dashboard');

        expect(router.url).toBe('/login');
        expect(localStorage.getItem('access_token')).toBeNull();
        expectGuestShell();
    });

    it.each(['/dashboard', '/'])('QA-003 signing out on %s opens / with the guest shell', async (from) => {
        await start(from, validToken());
        expectSignedShell();

        await signOut();

        expect(router.url).toBe('/');
        expect(localStorage.length).toBe(0);
        http.expectNone((request) => request.url.startsWith(environment.server_url));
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
            const request = http.expectOne(isBooks);
            expect(request.request.params.get('q')).toBe('borges');
            request.flush(bookPage([book(1), book(2)]));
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

    const answerBook = async (): Promise<void> => {
        http.expectOne(`${environment.server_url}/books/1`).flush(bookDetails(1));
        await settle();
    };

    it('QA-022 opens a book from the list, keeps the menu marked and goes back to the same list', async () => {
        const list = '/catalog?q=borges&category=NOVEL&available=true&page=2';
        await start(list, validToken());
        http.expectOne(isBooks).flush(bookPage([book(1)], 11, 2));
        await settle();

        one<HTMLAnchorElement>('app-catalog .catalog__book')!.click();
        await settle();
        await answerBook();

        expect(router.url).toBe('/catalog/1?q=borges&category=NOVEL&available=true&page=2');
        expect(one('app-book h1')!.textContent!.trim()).toBe('Libro 1');
        expect(one('.sidenav-nav-link.active')!.getAttribute('href')).toBe('/catalog');

        one<HTMLAnchorElement>('app-book .record__back')!.click();
        await settle();

        expect(router.url).toBe(list);
        const request = http.expectOne(isBooks);
        expect(request.request.params.get('q')).toBe('borges');
        expect(request.request.params.get('page')).toBe('2');
        request.flush(bookPage([book(1)], 11, 2));
        await settle();
        expect(one<HTMLInputElement>('app-catalog .catalog__search input')!.value).toBe('borges');
    });

    it.each([1280, 375])(
        'QA-022 searches from the header of a book at %i px in the catalogue', async (width) => {
            await start('/catalog/1?q=borges', validToken(), width);
            await answerBook();
            expect(one('app-header-search')).not.toBeNull();

            await searchInHeader('aleph');
            const request = http.expectOne(isBooks);
            expect(request.request.params.get('q')).toBe('aleph');
            request.flush(bookPage([book(2)]));
            await settle();

            expect(router.url).toBe('/catalog?q=aleph');
            expect(one<HTMLInputElement>('app-catalog .catalog__search input')!.value).toBe('aleph');
        });

    it('QA-022 leaves the menu of a guest as it was, and leads the guest from a book to /login', async () => {
        await start('/catalog/1', null);

        expect(router.url).toBe('/login');
        expectGuestShell();
        http.expectNone((request) => request.url.startsWith(`${environment.server_url}/books`));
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
        http.expectOne(isBooks).flush(bookPage([book(1)]));
        await settle();

        const input = one<HTMLInputElement>('app-catalog .catalog__search input')!;
        input.value = 'borges';
        input.dispatchEvent(new Event('input', {bubbles: true}));
        // the address follows the field after a pause
        await new Promise((resolve) => setTimeout(resolve, 350));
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
        http.expectNone(isBooks);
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
