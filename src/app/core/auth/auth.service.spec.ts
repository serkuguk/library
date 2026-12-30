import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideEffects} from '@ngrx/effects';
import {provideState, provideStore, Store} from '@ngrx/store';
import {firstValueFrom} from 'rxjs';

import {loggedGuard} from '@core/auth/auth.guard';
import {AuthService} from '@core/auth/auth.service';
import {checkSession} from '@core/auth/session';
import {login, logOut} from '@core/auth/store/user.actions';
import * as userEffects from '@core/auth/store/user.effects';
import {loginFeature, UserState} from '@core/auth/store/user.reducer';
import {getUserState} from '@core/auth/store/user.selectors';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {validToken} from '../../testing/token';
import {LIBRARIAN, READER} from '../../testing/users';

@Component({template: ''})
class PageComponent {}

describe('Sign-in, sign-out and the requests behind them', () => {
  const env: EnvironmentInterface = {
    production: false,
    token_header_key: 'Authorization',
    server_url: 'http://api.test/api/v1',
  };
  const CREDENTIALS = {login: 'librarian', password: 'test-value'};
  let http: HttpTestingController;
  let router: Router;
  let store: Store;

  const state = (): Promise<UserState> => firstValueFrom(store.select(getUserState));
  const turn = () => new Promise((resolve) => setTimeout(resolve));
  const signIn = (): TestRequest => {
    store.dispatch(login(CREDENTIALS));

    return http.expectOne(`${env.server_url}/auth/login`);
  };
  const answer = (accessToken: string, user = LIBRARIAN) =>
    ({accessToken, expiresAt: '2030-01-01T00:00:00Z', user});

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {path: '', pathMatch: 'full', component: PageComponent},
          {path: 'login', component: PageComponent},
          {path: 'dashboard', component: PageComponent, canActivate: [loggedGuard]},
          {path: 'my-library', component: PageComponent},
          {path: 'catalog', component: PageComponent},
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore(),
        provideState(loginFeature),
        provideEffects(userEffects),
        {provide: ENV, useValue: env},
        {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
        AuthTokenStorageService,
        AuthService,
      ],
    });

    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    store = TestBed.inject(Store);
  });

  afterEach(() => {
    jest.useRealTimers();
    http.verify();
  });

  it('QA-021 signs in at /auth/login with login and password alone and keeps the access token only', async () => {
    const request = signIn();

    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(CREDENTIALS);
    expect(request.request.headers.has('Authorization')).toBe(false);
    const access = validToken();
    request.flush(answer(access));
    await turn();

    expect(Object.keys(localStorage)).toEqual(['access_token']);
    expect(localStorage.getItem('access_token')).toBe(access);
    expect(await state()).toEqual({status: 'known', user: LIBRARIAN, loginPending: false, loginError: null});
    expect(router.url).toBe('/dashboard');
  });

  it('QA-021 asks only /auth/me after a reload and nothing after a 403', async () => {
    const access = validToken();
    localStorage.setItem('access_token', access);

    checkSession(store, TestBed.inject(AuthTokenStorageService));

    const request = http.expectOne(`${env.server_url}/auth/me`);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe(`Bearer ${access}`);
    request.flush(null, {status: 403, statusText: 'Forbidden'});
    await turn();

    // no renewal of the token and no second try
    expect(http.match(() => true)).toEqual([]);
    expect(localStorage.getItem('access_token')).toBe(access);
    expect(localStorage.getItem('refresh_token')).toBeNull();
  });

  it('QA-033 takes a 401 for wrong credentials, also with an empty body', async () => {
    signIn().flush(null, {status: 401, statusText: 'Unauthorized'});
    await turn();

    expect(await state()).toEqual({status: 'anonymous', user: null, loginPending: false, loginError: 'credentials'});
    expect(localStorage.length).toBe(0);
  });

  it.each([0, 500, 400, 403, 404])('QA-033 takes %i for a server that is unavailable', async (status) => {
    const request = signIn();

    if (status === 0) {
      request.error(new ProgressEvent('error'));
    } else {
      request.flush(null, {status, statusText: 'Error'});
    }

    await turn();

    expect(await state()).toEqual({status: 'anonymous', user: null, loginPending: false, loginError: 'unavailable'});

    // the next sign-in is sent and can succeed
    signIn().flush(answer(validToken()));
    await turn();
    expect((await state()).user).toEqual(LIBRARIAN);
  });

  it('QA-033 gives up a sign-in without an answer after 15 seconds', async () => {
    jest.useFakeTimers();
    const request = signIn();

    await jest.advanceTimersByTimeAsync(14999);
    expect(await state()).toMatchObject({loginPending: true, loginError: null});

    await jest.advanceTimersByTimeAsync(1);

    expect(request.cancelled).toBe(true);
    expect(await state()).toMatchObject({loginPending: false, loginError: 'unavailable'});
  });

  it('sends one request while a sign-in is on its way and forgets the error of the one before', async () => {
    signIn().flush(null, {status: 401, statusText: 'Unauthorized'});
    await turn();

    const request = signIn();
    store.dispatch(login(CREDENTIALS));

    expect(await state()).toMatchObject({loginPending: true, loginError: null});
    http.expectNone(`${env.server_url}/auth/login`);
    request.flush(answer(validToken(), READER));
    await turn();
    expect(router.url).toBe('/my-library');
  });

  describe('QA-038 a 401 on `me` of a token that has been replaced meanwhile', () => {
    const me = `${env.server_url}/auth/me`;
    const UNAUTHORIZED = {status: 401, statusText: 'Unauthorized'};
    // another tab signs in: the storage is shared, this tab gets no action
    const replaceToken = (suffix: string): string => {
      const token = `${validToken()}${suffix}`;
      localStorage.setItem('access_token', token);

      return token;
    };
    const askWithOldToken = (): TestRequest => {
      replaceToken('a');
      checkSession(store, TestBed.inject(AuthTokenStorageService));

      return http.expectOne(me);
    };

    it('keeps the new token and learns its user', async () => {
      const old = askWithOldToken();
      const newer = replaceToken('b');

      old.flush(null, UNAUTHORIZED);
      await turn();

      expect(localStorage.getItem('access_token')).toBe(newer);
      const again = http.expectOne(me);
      expect(again.request.headers.get('Authorization')).toBe(`Bearer ${newer}`);
      again.flush(READER);
      await turn();
      expect(await state()).toMatchObject({status: 'known', user: READER});
    });

    it('asks once more only, and can be asked again afterwards', async () => {
      const old = askWithOldToken();
      replaceToken('b');
      old.flush(null, UNAUTHORIZED);
      const again = http.expectOne(me);
      const newest = replaceToken('c');

      again.flush(null, UNAUTHORIZED);
      await turn();

      http.expectNone(me);
      expect(localStorage.getItem('access_token')).toBe(newest);
      expect(await state()).toMatchObject({status: 'unavailable', user: null});

      checkSession(store, TestBed.inject(AuthTokenStorageService));
      http.expectOne(me).flush(LIBRARIAN);
      await turn();
      expect(await state()).toMatchObject({status: 'known', user: LIBRARIAN});
    });

    it('ends the session without another request when the token is gone', async () => {
      const old = askWithOldToken();
      localStorage.removeItem('access_token');

      old.flush(null, UNAUTHORIZED);
      await turn();

      http.expectNone(me);
      expect(await state()).toMatchObject({status: 'anonymous', user: null});
    });
  });

  it('QA-040 signs out in the browser alone, also when the API does not answer', async () => {
    signIn().flush(answer(validToken()));
    await turn();
    localStorage.setItem('refresh_token', 'left-by-the-old-version');
    localStorage.setItem('APP_GLOBAL_STORE', '{}');

    store.dispatch(logOut());
    await turn();

    expect(Object.keys(localStorage)).toEqual(['APP_GLOBAL_STORE']);
    expect(await state()).toEqual({status: 'anonymous', user: null, loginPending: false, loginError: null});
    expect(router.url).toBe('/');
    expect(http.match(() => true)).toEqual([]);

    await router.navigateByUrl('/dashboard');
    expect(router.url).toBe('/login');
  });
});
