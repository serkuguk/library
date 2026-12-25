import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JWT_OPTIONS, JwtHelperService} from '@auth0/angular-jwt';
import {provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

// The routes load these lazily. Imported here so that they are compiled while the file loads and not
// inside the time limit of the first test that opens them (a cold Jest cache exceeds 5 s).
import '@pages/auth/components/login/login.component';
import '@pages/catalog/catalog.component';
import '@pages/home/home.component';
import '@pages/landing/landing.component';
import '@pages/notfound-page/notfound-page.component';

import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {initialState, USERS_FEATURE_KEY} from '@pages/auth/store/user.reducer';
import sp from '../assets/i18n/sp.json';
import {routes} from './app.routes';
import {BROKEN_TOKEN, expiredToken, validToken} from './testing/token';

describe('Routes', () => {
    const NO_SESSION: [string, () => string | null][] = [
        ['a guest', () => null],
        ['an expired token', expiredToken],
        ['a token that cannot be decoded', () => BROKEN_TOKEN],
    ];
    let harness: RouterTestingHarness;

    async function open(url: string, token: string | null): Promise<string> {
        localStorage.clear();

        if (token) {
            localStorage.setItem('access_token', token);
        }

        await harness.navigateByUrl(url);
        await harness.fixture.whenStable();

        return TestBed.inject(Router).url;
    }

    const page = (): HTMLElement => harness.fixture.nativeElement;

    beforeEach(async () => {
        localStorage.clear();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter(routes),
                provideHttpClient(),
                provideHttpClientTesting(),
                provideMockStore({initialState: {[USERS_FEATURE_KEY]: initialState}}),
                provideTranslateService(),
                AuthTokenStorageService,
                JwtHelperService,
                {provide: JWT_OPTIONS, useValue: {}},
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.use('sp');

        harness = await RouterTestingHarness.create();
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
        for (const url of ['/dashboard', '/catalog', '/catalog?q=borges', '/readers', '/no-such-page']) {
            expect(await open(url, token())).toBe('/login');
            expect(page().querySelector('app-home, .dashboard')).toBeNull();
            expect(page().querySelector('app-login')).not.toBeNull();
        }
    });

    it('QA-008 checks the sign-in of the catalogue like that of the dashboard', () => {
        const route = (path: string) => routes.find((candidate) => candidate.path === path)!;

        expect(route('catalog').loadComponent).toBeDefined();
        expect(route('catalog').canMatch).toEqual(route('dashboard').canMatch);
        expect(route('catalog').canActivate).toEqual(route('dashboard').canActivate);
    });

    it('QA-001 a signed-in user gets the dashboard instead of /login and "not found" for unknown addresses', async () => {
        const token = validToken();

        expect(await open('/login', token)).toBe('/dashboard');
        expect(page().querySelector('app-home')).not.toBeNull();

        expect(await open('/readers', token)).toBe('/readers');
        expect(page().querySelector('app-notfound-page')).not.toBeNull();
    });
});
