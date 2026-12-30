import {standing} from './testing/fines';
import '@pages/fines/fines.component';
import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideEffects} from '@ngrx/effects';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {firstValueFrom} from 'rxjs';

// The routes load these lazily. Imported here so that they are compiled while the file loads and not
// inside the time limit of the first test that opens them (a cold Jest cache exceeds 5 s).
import '@pages/auth/components/login/login.component';
import '@pages/catalog/book-form/book-form.component';
import '@pages/catalog/book/book.component';
import '@pages/catalog/catalog.component';
import '@pages/home/home.component';
import '@pages/landing/landing.component';
import '@pages/loans/issue/issue.component';
import '@pages/loans/return/return.component';
import '@pages/my-library/my-library.component';
import '@pages/notfound-page/notfound-page.component';
import '@pages/readers/reader-form/reader-form.component';
import '@pages/readers/reader/reader.component';
import '@pages/readers/readers.component';
import '@pages/reservations/reservations.component';

import {checkSession} from '@core/auth/session';
import {login, loginError, logOut} from '@core/auth/store/user.actions';
import * as userEffects from '@core/auth/store/user.effects';
import {loginFeature, UserState} from '@core/auth/store/user.reducer';
import {getUserState} from '@core/auth/store/user.selectors';
import {AuthService} from '@core/auth/auth.service';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {User} from '@core/models/backend/user';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../environments/environment';
import sp from '../assets/i18n/sp.json';
import {routes} from './app.routes';
import {bookDetails, bookPage} from './testing/books';
import {readerLoans} from './testing/loans';
import {myFinePage, myLoans, myReservations} from './testing/my-library';
import {readerDetails, readerPage} from './testing/readers';
import {reservationPage} from './testing/reservations';
import {BROKEN_TOKEN, expiredToken, validToken} from './testing/token';
import {ADMIN, LIBRARIAN, READER, STRANGER} from './testing/users';

describe('Routes', () => {
    const NO_SESSION: [string, () => string | null][] = [
        ['a guest', () => null],
        ['an expired token', expiredToken],
        ['a token that cannot be decoded', () => BROKEN_TOKEN],
    ];
    /** Where each role starts: the staff on the dashboard, a reader in its library, a role nobody knows in the catalogue. */
    const HOME_OF: Record<string, string> = {
        [ADMIN.role]: '/dashboard',
        [LIBRARIAN.role]: '/dashboard',
        [READER.role]: '/my-library',
        [STRANGER.role]: '/catalog',
    };
    const ME = `${environment.server_url}/auth/me`;
    const BOOKS = ({url}: {url: string}): boolean => url === `${environment.server_url}/books`;
    const BOOK_QUEUE = ({url}: {url: string}): boolean =>
        url.startsWith(`${environment.server_url}/books/`) && url.endsWith('/reservations');
    const BOOK = ({url}: {url: string}): boolean => url.startsWith(`${environment.server_url}/books/`);
    const READERS = ({url}: {url: string}): boolean => url === `${environment.server_url}/readers`;
    const ON_HAND = ({url}: {url: string}): boolean => url.endsWith('/loans') && url.includes('/readers/');
    const ON_HAND_RESERVATIONS = ({url}: {url: string}): boolean =>
        url.endsWith('/reservations') && url.includes('/readers/');
    const ONE_READER = ({url}: {url: string}): boolean => url.startsWith(`${environment.server_url}/readers/`);
    const RESERVATIONS = ({url}: {url: string}): boolean => url === `${environment.server_url}/reservations`;
    const MY_LOANS = ({url}: {url: string}): boolean => url === `${environment.server_url}/me/loans`;
    const MY_RESERVATIONS = ({url}: {url: string}): boolean => url === `${environment.server_url}/me/reservations`;
    const MY_FINES = ({urlWithParams}: {urlWithParams: string}): boolean =>
        urlWithParams === `${environment.server_url}/me/fines?page=1&size=10`;
    const READER_PAGES = {
        '/readers': 'app-readers',
        '/readers/new': 'app-reader-form',
        '/readers/7/edit': 'app-reader-form',
        '/readers/7': 'app-reader',
    };
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let store: Store;
    /** How `me` answers: with a user, with a status, or not until the test does it. */
    let me: User | number | null;
    let asked: TestRequest[];
    /** The lists of reservations that the pages asked for. */
    let listed: TestRequest[];
    /** The reservations of a reader that the cards asked for. */
    let heldOf: TestRequest[];

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const state = (): Promise<UserState> => firstValueFrom(store.select(getUserState));

    function answer(request: TestRequest, reply: User | number): void {
        if (typeof reply !== 'number') {
            request.flush(reply);
        } else if (reply === 0) {
            request.error(new ProgressEvent('error'));
        } else {
            request.flush(null, {status: reply, statusText: 'Error'});
        }
    }

    /** Lets the router and the effects run, answering what the pages ask for on the way. */
    async function settle(): Promise<void> {
        for (let turn = 0; turn < 5; turn++) {
            await new Promise((resolve) => setTimeout(resolve));
            http.match(ME).forEach((request) => {
                asked.push(request);

                if (me !== null) {
                    answer(request, me);
                }
            });
            http.match(BOOKS).forEach((request) => request.flush(bookPage([])));
            // before the book itself, whose address its own begins with
            http.match(BOOK_QUEUE).forEach((request) => request.flush([]));
            http.match(BOOK).forEach((request) => request.flush(bookDetails(7)));
            http.match(READERS).forEach((request) => request.flush(readerPage([])));
            http.match(RESERVATIONS).forEach((request) => {
                listed.push(request);
                request.flush(reservationPage([]));
            });
            // before the reader itself, whose address its own begins with
            http.match(ON_HAND).forEach((request) => request.flush(readerLoans()));
            http.match(ON_HAND_RESERVATIONS).forEach((request) => {
                heldOf.push(request);
                request.flush({reservations: [], maxReservations: 5, refusal: null});
            });
            // the cabinet of a reader asks for its own books, reservations and unpaid fines, before the fines of a reader
            http.match(MY_LOANS).forEach((request) => request.flush(myLoans()));
            http.match(MY_RESERVATIONS).forEach((request) => request.flush(myReservations()));
            http.match(MY_FINES).forEach((request) => request.flush(myFinePage([])));
            http.match(({url}) => url.endsWith('/standing')).forEach(request => request.flush(standing()));
            http.match(({url}) => url.endsWith('/fines') || url.endsWith('/payments'))
                .forEach(request => request.flush({items: [], page: 1, size: 10, total: 0}));
            http.match(ONE_READER).forEach((request) => request.flush(readerDetails(7)));
        }
    }

    async function go(url: string): Promise<string> {
        const done = router.navigateByUrl(url);
        await settle();
        await done;
        await settle();
        await harness.fixture.whenStable();

        return router.url;
    }

    async function open(url: string, token: string | null): Promise<string> {
        localStorage.clear();

        if (token !== null) {
            localStorage.setItem('access_token', token);
        }

        return go(url);
    }

    beforeEach(async () => {
        localStorage.clear();
        me = LIBRARIAN;
        asked = [];
        listed = [];
        heldOf = [];
        await TestBed.configureTestingModule({
            providers: [
                provideRouter(routes, withComponentInputBinding()),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                provideStore(),
                provideState(loginFeature),
                provideEffects(userEffects),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
                {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
                AuthTokenStorageService,
                AuthService,
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.use('sp');

        http = TestBed.inject(HttpTestingController);
        router = TestBed.inject(Router);
        store = TestBed.inject(Store);
        harness = await RouterTestingHarness.create();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('QA-001 `/` is a lazy page without a sign-in check', () => {
        const root = routes.find((route) => route.path === '')!;

        expect(root.loadComponent).toBeDefined();
        expect(root.component).toBeUndefined();
        expect(root.redirectTo).toBeUndefined();
        expect(root.canActivate).toBeUndefined();
        expect(root.canMatch).toBeUndefined();
    });

    it('QA-001 `/` shows the same start page for every state of the token', async () => {
        const seen: string[] = [];

        for (const token of [null, validToken(), expiredToken(), BROKEN_TOKEN]) {
            await open('/login', null);
            expect(await open('/', token)).toBe('/');
            expect(page().querySelector('app-landing')).not.toBeNull();
            seen.push(page().querySelector('app-landing')!.textContent!);
        }

        expect(seen[0]).toContain(sp.PAGES.LANDING.TITLE);
        expect(new Set(seen).size).toBe(1);
    });

    it.each(NO_SESSION)('QA-001 closed addresses lead %s to /login', async (_, token) => {
        for (const url of ['/dashboard', '/catalog', '/catalog?q=borges', '/catalog/7?q=borges',
            ...Object.keys(READER_PAGES), '/catalog/new', '/catalog/7/edit', '/issue', '/return',
            '/reservations', '/reservations?status=waiting&page=2', '/my-library', '/no-such-page']) {
            expect(await open(url, token())).toBe('/login');
            expect(page().querySelector('app-home, .dashboard')).toBeNull();
            expect(page().querySelector('app-login')).not.toBeNull();
        }

        expect(asked).toEqual([]);
    });

    it('QA-008 checks the sign-in of the catalogue like that of the dashboard', () => {
        const route = (path: string) => routes.find((candidate) => candidate.path === path)!;

        expect(route('catalog').loadComponent).toBeDefined();
        expect(route('catalog').canMatch).toEqual(route('dashboard').canMatch);
        expect(route('catalog').canActivate).toEqual(route('dashboard').canActivate);
    });

    it('QA-022 loads the two pages of the catalogue apart and checks the sign-in of both alike', async () => {
        const route = (path: string) => routes.find((candidate) => candidate.path === path)!;
        const list = route('catalog');
        const one = route('catalog/:id');

        expect(one.component).toBeUndefined();
        expect(one.canMatch).toEqual(list.canMatch);
        expect(one.canActivate).toEqual(list.canActivate);
        expect(one.data).toBeUndefined();
        expect(await one.loadComponent!()).not.toBe(await list.loadComponent!());
    });

    it.each([ADMIN, LIBRARIAN, READER])('QA-022 opens the page of a book directly to $role', async (user) => {
        me = user;

        expect(await open('/catalog/7', validToken())).toBe('/catalog/7');

        expect(page().querySelector('app-book h1')!.textContent!.trim()).toBe('Libro 7');
        expect(page().querySelector('app-book .record__back')!.getAttribute('href')).toBe('/catalog');
    });

    it('QA-034 lists `catalog/new` before `catalog/:id`, and checks both pages of the form alike', () => {
        const paths = routes.map((route) => route.path);
        const route = (path: string) => routes[paths.indexOf(path)];

        expect(paths.indexOf('catalog/new')).toBeLessThan(paths.indexOf('catalog/:id'));
        for (const path of ['catalog/new', 'catalog/:id/edit']) {
            expect(route(path).loadComponent).toBeDefined();
            expect(route(path).canMatch).toEqual(route('catalog').canMatch);
            expect(route(path).canActivate).toEqual(route('catalog').canActivate);
            expect(route(path).data).toEqual({roles: [ADMIN.role, LIBRARIAN.role]});
        }
    });

    it.each([ADMIN, LIBRARIAN])('QA-034 opens both pages of the form to $role', async (user) => {
        me = user;
        const token = validToken();

        expect(await open('/catalog/new', token)).toBe('/catalog/new');
        expect(page().querySelector('app-book-form h1')!.textContent!.trim()).toBe(sp.PAGES.BOOK_FORM.NEW_TITLE);
        // "new" is not taken for the number of a book
        expect(page().querySelector('app-book')).toBeNull();

        expect(await open('/catalog/7/edit', token)).toBe('/catalog/7/edit');
        expect(page().querySelector('app-book-form h1')!.textContent!.trim()).toBe(sp.PAGES.BOOK_FORM.EDIT_TITLE);
    });

    it.each([READER, STRANGER])('QA-034 sends $role from both pages of the form to its start page', async (user) => {
        me = user;
        const token = validToken();

        for (const url of ['/catalog/new', '/catalog/7/edit']) {
            expect(await open(url, token)).toBe(HOME_OF[user.role]);
            expect(page().querySelector('app-book-form')).toBeNull();
        }
    });

    it.each([ADMIN, LIBRARIAN])('opens the pages of the readers to $role', async (user) => {
        me = user;
        const token = validToken();

        for (const [url, selector] of Object.entries(READER_PAGES)) {
            expect(await open(url, token)).toBe(url);
            expect(page().querySelector(selector)).not.toBeNull();
        }
    });

    it.each([READER, STRANGER])('sends $role from the pages of the readers to its start page', async (user) => {
        me = user;
        const token = validToken();

        for (const url of Object.keys(READER_PAGES)) {
            expect(await open(url, token)).toBe(HOME_OF[user.role]);
        }

        http.expectNone(READERS);
        http.expectNone(ONE_READER);
    });

    // QA-045
    it.each([READER, STRANGER])('QA-045 shows $role no card of a reader and asks nothing of its reservations', async (user) => {
        me = user;

        expect(await open('/readers/7', validToken())).toBe(HOME_OF[user.role]);

        expect(page().querySelector('app-reader')).toBeNull();
        expect(heldOf).toEqual([]);
    });

    // QA-045
    it.each([ADMIN, LIBRARIAN])('QA-045 asks the reservations of the reader once for $role', async (user) => {
        me = user;

        expect(await open('/readers/7', validToken())).toBe('/readers/7');

        expect(heldOf.map(({request}) => request.url)).toEqual([`${environment.server_url}/readers/7/reservations`]);
    });

    it.each(['issue', 'return'])(
        'QA-039 loads the page `/%s` apart and checks its sign-in like that of the readers', (path) => {
            const route = (wanted: string) => routes.find((candidate) => candidate.path === wanted)!;

            expect(route(path).component).toBeUndefined();
            expect(route(path).loadComponent).toBeDefined();
            expect(route(path).canMatch).toEqual(route('readers').canMatch);
            expect(route(path).canActivate).toEqual(route('readers').canActivate);
            expect(route(path).data).toEqual({roles: [ADMIN.role, LIBRARIAN.role]});
        });

    it.each([ADMIN, LIBRARIAN])('QA-039 opens the pages of a loan and of a return to $role', async (user) => {
        me = user;
        const token = validToken();

        expect(await open('/issue', token)).toBe('/issue');
        expect(page().querySelector('app-issue h1')!.textContent!.trim()).toBe(sp.PAGES.ISSUE.TITLE);
        expect(await open('/return', token)).toBe('/return');
        expect(page().querySelector('app-return h1')!.textContent!.trim()).toBe(sp.PAGES.RETURN.TITLE);
    });

    it.each([READER, STRANGER])('QA-039 sends $role from the loan and the return to its start page', async (user) => {
        me = user;
        const token = validToken();

        for (const url of ['/issue?copy=INV-2026-0001&reader=7', '/return']) {
            expect(await open(url, token)).toBe(HOME_OF[user.role]);
        }

        expect(page().querySelector('app-issue, app-return')).toBeNull();
        http.expectNone(({url}) => url.includes('/copies') || url.includes('/loans') || url.includes('/readers'));
    });

    it('QA-031 loads the page `/reservations` apart and checks its sign-in like that of the readers', () => {
        const route = (wanted: string) => routes.find((candidate) => candidate.path === wanted)!;

        expect(route('reservations').component).toBeUndefined();
        expect(route('reservations').loadComponent).toBeDefined();
        expect(route('reservations').canMatch).toEqual(route('readers').canMatch);
        expect(route('reservations').canActivate).toEqual(route('readers').canActivate);
        expect(route('reservations').data).toEqual({roles: [ADMIN.role, LIBRARIAN.role]});
    });

    it.each([ADMIN, LIBRARIAN])('QA-031 opens the page of the reservations to $role, with its list and page', async (user) => {
        me = user;
        const token = validToken();

        expect(await open('/reservations', token)).toBe('/reservations');
        expect(page().querySelector('app-reservations h1')!.textContent!.trim()).toBe(sp.PAGES.RESERVATIONS.TITLE);
        expect(listed.map((request) => request.request.params.get('status'))).toEqual(['READY']);

        listed = [];
        expect(await open('/reservations?status=waiting&page=2', token)).toBe('/reservations?status=waiting&page=2');
        expect(listed.map((request) => [request.request.params.get('status'), request.request.params.get('page')]))
            .toEqual([['WAITING', '2']]);
    });

    it.each([READER, STRANGER])('QA-031 sends $role from the page of the reservations to its start page', async (user) => {
        me = user;
        const token = validToken();

        for (const url of ['/reservations', '/reservations?status=expired']) {
            expect(await open(url, token)).toBe(HOME_OF[user.role]);
        }

        expect(page().querySelector('app-reservations')).toBeNull();
        expect(listed).toEqual([]);
    });

    it('QA-017 loads the page `/my-library` apart and checks its sign-in like that of the dashboard, for readers only', () => {
        const route = (wanted: string) => routes.find((candidate) => candidate.path === wanted)!;

        expect(route('my-library').component).toBeUndefined();
        expect(route('my-library').loadComponent).toBeDefined();
        expect(route('my-library').canMatch).toEqual(route('dashboard').canMatch);
        expect(route('my-library').canActivate).toEqual(route('dashboard').canActivate);
        expect(route('my-library').data).toEqual({roles: [READER.role]});
    });

    it('QA-017 opens `/my-library` to a reader, with its title', async () => {
        me = READER;

        expect(await open('/my-library', validToken())).toBe('/my-library');

        expect(page().querySelector('app-my-library h1')!.textContent!.trim()).toBe(sp.PAGES.MY_LIBRARY.TITLE);
    });

    it.each([ADMIN, LIBRARIAN, STRANGER])('QA-017 sends $role from `/my-library` to its own start page', async (user) => {
        me = user;

        expect(await open('/my-library', validToken())).toBe(HOME_OF[user.role]);

        expect(page().querySelector('app-my-library')).toBeNull();
    });

    it('QA-017 sends a reader who signs in from the sign-in page, and from an address that is not theirs, home', async () => {
        me = READER;
        const token = validToken();

        expect(await open('/login', token)).toBe('/my-library');
        expect(await open('/readers/7', token)).toBe('/my-library');
        expect(await open('/catalog', token)).toBe('/catalog');
    });

    it.each([ADMIN, LIBRARIAN])('QA-042 opens the dashboard and the other pages to $role', async (user) => {
        me = user;
        const token = validToken();

        expect(await open('/login', token)).toBe('/dashboard');
        expect(page().querySelector('app-home')).not.toBeNull();
        expect(await open('/catalog', token)).toBe('/catalog');
        expect(await open('/fines', token)).toBe('/fines');
        expect(page().querySelector('app-fines')).not.toBeNull();
        expect(await open('/', token)).toBe('/');
        expect(asked).toHaveLength(1);
    });

    it.each([READER, STRANGER])('QA-042 sends $role from the dashboard and /login to its start page', async (user) => {
        me = user;
        const token = validToken();

        expect(await open('/dashboard', token)).toBe(HOME_OF[user.role]);
        expect(page().querySelector(user === READER ? 'app-my-library' : 'app-catalog')).not.toBeNull();
        expect(page().querySelector('app-home')).toBeNull();
        expect(await open('/', token)).toBe('/');
        expect(await open('/login', token)).toBe(HOME_OF[user.role]);
        expect(await open('/dashboard', token)).toBe(HOME_OF[user.role]);
        expect(await open('/fines?reader=7', token)).toBe(HOME_OF[user.role]);
        expect(page().querySelector('app-fines')).toBeNull();
        http.expectNone(({url}) => url.includes('/fines') || url.includes('/payments') || url.includes('/standing'));
        expect(asked).toHaveLength(1);
    });

    it('QA-030 shares one `me` between the checks made while it is on its way', async () => {
        me = null;
        const token = validToken();
        localStorage.setItem('access_token', token);

        const done = router.navigateByUrl('/dashboard');
        await settle();
        expect((await state()).status).toBe('checking');
        checkSession(store, TestBed.inject(AuthTokenStorageService));
        checkSession(store, TestBed.inject(AuthTokenStorageService));
        await settle();

        expect(asked).toHaveLength(1);
        expect(asked[0].request.headers.get('Authorization')).toBe(`Bearer ${token}`);
        asked[0].flush({...LIBRARIAN, somethingElse: 'not kept'});
        await done;

        expect(router.url).toBe('/dashboard');
        expect(await state()).toEqual({status: 'known', user: LIBRARIAN, loginPending: false, loginError: null});
        expect(JSON.stringify(await state())).not.toContain(token);
    });

    it.each([
        ['an empty token', ''],
        ['a token that cannot be decoded', BROKEN_TOKEN],
        ['an expired token', expiredToken()],
    ])('QA-031 drops %s, asks no `me` and lets the user sign in', async (_, token) => {
        expect(await open('/dashboard', token)).toBe('/login');

        expect(localStorage.getItem('access_token')).toBeNull();
        expect(asked).toEqual([]);
        expect((await state()).status).toBe('anonymous');

        const inputs = Array.from(page().querySelectorAll<HTMLInputElement>('app-login input'));
        ['librarian', 'test-value'].forEach((value, index) => {
            inputs[index].value = value;
            inputs[index].dispatchEvent(new Event('input', {bubbles: true}));
        });
        await settle();
        page().querySelector<HTMLButtonElement>('app-login app-button button')!.click();

        const request = http.expectOne(`${environment.server_url}/auth/login`);
        expect(request.request.headers.has('Authorization')).toBe(false);
        request.flush({accessToken: validToken(), expiresAt: '2030-01-01T00:00:00Z', user: LIBRARIAN});
        await settle();

        expect(router.url).toBe('/dashboard');
        expect(asked).toEqual([]);
    });

    it.each([0, 500, 400, 403, 404])('QA-032 keeps the session and the page when `me` answers %i', async (status) => {
        me = status;
        const token = validToken();

        expect(await open('/dashboard', token)).toBe('/dashboard');

        expect(page().querySelector('app-home')).not.toBeNull();
        expect(await state()).toMatchObject({status: 'unavailable', user: null});
        expect(localStorage.getItem('access_token')).toBe(token);
    });

    it('QA-032 waits for `me` no longer than 5 seconds', async () => {
        const token = validToken();
        localStorage.setItem('access_token', token);
        jest.useFakeTimers();

        const done = router.navigateByUrl('/dashboard');
        await jest.advanceTimersByTimeAsync(0);
        const request = http.expectOne(ME);
        await jest.advanceTimersByTimeAsync(4900);
        expect((await state()).status).toBe('checking');
        expect(router.url).not.toBe('/dashboard');

        await jest.advanceTimersByTimeAsync(100);
        await done;

        expect(request.cancelled).toBe(true);
        expect(router.url).toBe('/dashboard');
        expect((await state()).status).toBe('unavailable');
        expect(localStorage.getItem('access_token')).toBe(token);
    });

    it('QA-034 throws away the answer of a `me` that was asked before the sign-out', async () => {
        me = null;
        localStorage.setItem('access_token', validToken());
        const done = router.navigateByUrl('/dashboard');
        await settle();

        store.dispatch(logOut());
        await settle();

        // a cancelled request can bring no user back
        expect(asked[0].cancelled).toBe(true);
        await done;
        expect(router.url).toBe('/');
        expect(await state()).toMatchObject({status: 'anonymous', user: null});
        expect(localStorage.getItem('access_token')).toBeNull();

        me = READER;
        expect(await open('/catalog', validToken())).toBe('/catalog');
        expect((await state()).user).toEqual(READER);
    });

    it('QA-034 shows nothing of the previous user while another one signs in', async () => {
        await open('/catalog', validToken());

        store.dispatch(login({login: 'reader', password: 'test-value'}));

        expect(await state()).toMatchObject({status: 'anonymous', user: null});
        http.expectOne(`${environment.server_url}/auth/login`)
            .flush({accessToken: validToken(), expiresAt: '2030-01-01T00:00:00Z', user: READER});
        await settle();
        expect((await state()).user).toEqual(READER);
        expect(router.url).toBe('/my-library');
    });

    it('QA-047 forgets the error of a sign-in when the page is left', async () => {
        const error = () => page().querySelector('app-login .login__error')!.textContent!.trim();
        await open('/login', null);
        store.dispatch(loginError({error: 'credentials'}));
        await settle();
        await harness.fixture.whenStable();
        expect(error()).toBe(sp.ERRORS.LOGIN_CREDENTIALS);

        await go('/');
        await go('/login');

        expect(error()).toBe('');
        expect((await state()).loginError).toBeNull();
    });

    it('QA-043 opens the pages without a change of address while `me` is unavailable', async () => {
        me = 500;
        const token = validToken();

        expect(await open('/dashboard', token)).toBe('/dashboard');
        expect(page().querySelector('app-home')).not.toBeNull();
        expect(await open('/catalog', token)).toBe('/catalog');
        expect(page().querySelector('app-catalog')).not.toBeNull();
        // every transition asks again, and so does the answer of the API the catalogue gets
        expect(asked).toHaveLength(3);
    });

    it('QA-043 leads /login to the catalogue while `me` is unavailable, asking once on the way', async () => {
        me = 500;

        expect(await open('/login', validToken())).toBe('/catalog');

        expect(page().querySelector('app-catalog')).not.toBeNull();
        expect(page().querySelector('app-login')).toBeNull();
        // one on the way; the second follows the books, which the API did answer
        expect(asked).toHaveLength(2);
    });

    it('QA-043 does not wait for `me` on /', async () => {
        me = null;

        expect(await open('/', validToken())).toBe('/');

        expect(page().querySelector('app-landing')).not.toBeNull();
        expect(asked).toEqual([]);
    });

    it('QA-043 applies the rule of the address at the next transition that learns the role', async () => {
        me = 500;
        const token = validToken();
        await open('/catalog', token);

        me = READER;

        expect(await open('/dashboard', token)).toBe('/my-library');
    });

    it.each([
        [READER, '/my-library'],
        [LIBRARIAN, '/dashboard'],
    ])('QA-043 applies the rule of the open page as soon as $role is known', async (user, address) => {
        me = 500;
        await open('/dashboard', validToken());

        me = user;
        checkSession(store, TestBed.inject(AuthTokenStorageService));
        await settle();

        expect(router.url).toBe(address);
        expect((await state()).user).toEqual(user);
    });

    it('QA-043 shows the sign-in form when `me` refuses the token', async () => {
        me = 401;

        expect(await open('/login', validToken())).toBe('/login');

        expect(page().querySelector('app-login')).not.toBeNull();
        expect(localStorage.getItem('access_token')).toBeNull();
        expect((await state()).status).toBe('anonymous');
    });

    it('QA-043 sends a closed page to /login when `me` refuses the token', async () => {
        me = 500;
        const token = validToken();
        await open('/dashboard', token);

        me = 401;

        expect(await go('/catalog')).toBe('/login');
        expect(localStorage.getItem('access_token')).toBeNull();
    });
});
