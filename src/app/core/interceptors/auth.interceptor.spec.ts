import {HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore, Store} from '@ngrx/store';
import {firstValueFrom} from 'rxjs';

import {init, initUnavailable, loginSuccess, sessionEnded} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {getUserState} from '@core/auth/store/user.selectors';
import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {expiredToken, validToken} from '../../testing/token';
import {LIBRARIAN, READER} from '../../testing/users';
import {authInterceptor} from './auth.interceptor';

describe('authInterceptor', () => {
  const env: EnvironmentInterface = {
    production: false,
    token_header_key: 'Authorization',
    server_url: 'http://api.test/api/v1',
  };
  const api = env.server_url;
  const UNAUTHORIZED = {status: 401, statusText: 'Unauthorized'};
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let store: Store;
  let navigate: jest.SpyInstance;
  let errors: HttpErrorResponse[];
  let ended: number;
  let asked: number;

  const get = (url: string) => http.get(url).subscribe({error: (error: HttpErrorResponse) => errors.push(error)});
  const state = () => firstValueFrom(store.select(getUserState));

  beforeEach(() => {
    localStorage.clear();
    errors = [];
    ended = 0;
    asked = 0;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideStore(),
        provideState(loginFeature),
        {provide: ENV, useValue: env},
        {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
        AuthTokenStorageService,
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    store = TestBed.inject(Store);
    navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    const dispatch = store.dispatch.bind(store);
    jest.spyOn(store, 'dispatch').mockImplementation(((action: {type: string}) => {
      ended += action.type === sessionEnded.type ? 1 : 0;
      asked += action.type === init.type ? 1 : 0;

      return dispatch(action);
    }) as typeof store.dispatch);

    localStorage.setItem('access_token', 'access-token');
    store.dispatch(loginSuccess({user: LIBRARIAN}));
  });

  afterEach(() => {
    httpMock.verify();
  });

  it.each([`${api}/books`, `${api}/auth/me`, `${api}/books?q=borges`])(
    'QA-036 adds the token once to %s', (url) => {
      get(url);

      const request = httpMock.expectOne(url);
      expect(request.request.headers.getAll('Authorization')).toEqual(['Bearer access-token']);
      request.flush({});
    });

  it.each([
    `${api}/auth/login`,
    './i18n/sp.json',
    'assets/img/banner.svg',
    'http://other.test/api/v1/books',
    'http://api.test/api/v10/books',
  ])('QA-036 adds no token to %s', (url) => {
    get(url);

    const request = httpMock.expectOne(url);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({});
  });

  it('QA-036 sends the request unchanged without a token', () => {
    localStorage.removeItem('access_token');

    get(`${api}/books`);

    const request = httpMock.expectOne(`${api}/books`);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({});
  });

  it('QA-037 ends the session once when several requests of the current token get 401', async () => {
    ['a', 'b', 'c'].forEach((path) => get(`${api}/${path}`));
    const requests = ['a', 'b', 'c'].map((path) => httpMock.expectOne(`${api}/${path}`));

    requests[0].flush(null, UNAUTHORIZED);
    requests[1].flush({type: 'about:blank', status: 401}, UNAUTHORIZED);
    requests[2].flush('', UNAUTHORIZED);

    expect(errors.map((error) => error.status)).toEqual([401, 401, 401]);
    expect(ended).toBe(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/login']);
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(await state()).toMatchObject({status: 'anonymous', user: null});

    // nothing waits for a new token
    let completed = false;
    http.get(`${api}/d`).subscribe({complete: () => completed = true});
    httpMock.expectOne(`${api}/d`).flush({});
    expect(completed).toBe(true);
  });

  it('QA-038 leaves a new session alone when a request of the old token gets 401', async () => {
    get(`${api}/books`);
    const old = httpMock.expectOne(`${api}/books`);
    localStorage.setItem('access_token', 'newer-token');
    store.dispatch(loginSuccess({user: READER}));

    old.flush(null, UNAUTHORIZED);

    expect(errors.map((error) => error.status)).toEqual([401]);
    expect(localStorage.getItem('access_token')).toBe('newer-token');
    expect(await state()).toMatchObject({status: 'known', user: READER});
    expect(ended).toBe(0);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([403, 500, 0])('QA-039 hands a %i over as it is and keeps the session', async (status) => {
    get(`${api}/books`);
    const request = httpMock.expectOne(`${api}/books`);

    if (status === 0) {
      request.error(new ProgressEvent('error'));
    } else {
      request.flush({detail: 'server text'}, {status, statusText: 'Error'});
    }

    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(HttpErrorResponse);
    expect(errors[0].status).toBe(status);

    if (status !== 0) {
      expect(errors[0].error).toEqual({detail: 'server text'});
    }

    expect(localStorage.getItem('access_token')).toBe('access-token');
    expect(await state()).toMatchObject({status: 'known', user: LIBRARIAN});
    expect(navigate).not.toHaveBeenCalled();
    // no second try and no renewal of the token
    httpMock.expectNone(() => true);
  });

  describe('a session nobody could ask the server about', () => {
    const answer = (url: string) => {
      get(url);
      httpMock.expectOne(url).flush({});
    };

    beforeEach(() => {
      localStorage.setItem('access_token', validToken());
      // the state of a page opened while the server did not answer
      store.dispatch(sessionEnded());
      store.dispatch(initUnavailable());
      ended = 0;
    });

    it('QA-035 is checked once, when the API answers again', async () => {
      answer(`${api}/books`);
      answer(`${api}/books/7`);

      expect(asked).toBe(1);
      expect((await state()).status).toBe('checking');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('QA-035 is not checked after the answer of `me` itself', async () => {
      answer(`${api}/auth/me`);

      expect(asked).toBe(0);
      expect((await state()).status).toBe('unavailable');
    });

    it.each([403, 500, 0])('QA-035 is not checked after a failed request (%i)', async (status) => {
      get(`${api}/books`);
      const request = httpMock.expectOne(`${api}/books`);

      if (status) {
        request.flush(null, {status, statusText: 'Error'});
      } else {
        request.error(new ProgressEvent('error'));
      }

      expect(asked).toBe(0);
      expect((await state()).status).toBe('unavailable');
      httpMock.expectNone(() => true);
    });

    it('QA-035 ends like the button of the banner does when the token has expired meanwhile', async () => {
      localStorage.setItem('access_token', expiredToken());

      answer(`${api}/books`);

      expect(ended).toBe(1);
      expect(asked).toBe(0);
      expect(navigate).toHaveBeenCalledWith(['/login']);
    });
  });

  it('QA-035 asks nothing after an answer while the session is as usual', () => {
    get(`${api}/books`);
    httpMock.expectOne(`${api}/books`).flush({});

    expect(asked).toBe(0);
  });
});
