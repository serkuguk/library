import {inject} from '@angular/core'
import {HttpErrorResponse} from '@angular/common/http';
import {Actions, createEffect, ofType} from '@ngrx/effects';
import {concatLatestFrom} from '@ngrx/operators';
import {Store} from '@ngrx/store';
import {catchError, exhaustMap, filter, map, retry, takeUntil, tap} from 'rxjs/operators';
import {of, throwError} from 'rxjs';
import {Router} from '@angular/router';

import {allowsRole} from "@core/auth/auth.guard";
import {AuthService} from "@core/auth/auth.service";
import {hasValidToken} from "@core/auth/has-valid-token";
import {homeUrl} from "@core/models/role";
import {AuthTokenStorageService} from "@core/services/auth-token-storage.service";
import * as fromUserActions from './user.actions';
import {getStatus} from './user.selectors';

/** The only answer that says no to the credentials or the token; anything else is a server that cannot be reached. */
const isRefused = (error: unknown): boolean => error instanceof HttpErrorResponse && error.status === 401;

//Init
export const init = createEffect(
  (actions$ = inject(Actions),
   store = inject(Store),
   authService = inject(AuthService),
   storage = inject(AuthTokenStorageService)) => {
    return actions$.pipe(
      ofType(fromUserActions.init),
      concatLatestFrom(() => store.select(getStatus)),
      filter(([, status]) => status === 'checking'),
      // the checks made while the answer is on its way share it
      exhaustMap(() =>
        authService.me().pipe(
          // the interceptor ends the session of a refused current token, so a 401 that gets this far
          // leaves a token only if it was replaced meanwhile: that one is asked about, once
          retry({
            count: 1,
            delay: (error: unknown) => isRefused(error) && hasValidToken(storage)
              ? of(null)
              : throwError(() => error),
          }),
          map((user) => fromUserActions.initSuccess({user})),
          catchError((error: unknown) => of(isRefused(error) && !hasValidToken(storage)
            ? fromUserActions.sessionEnded()
            : fromUserActions.initUnavailable())),
          // an answer that arrives after the session has changed belongs to nobody
          takeUntil(actions$.pipe(ofType(fromUserActions.logOut, fromUserActions.sessionEnded, fromUserActions.login))),
        )
      )
    );
  },
  { functional: true }
);

/** A page opened while nobody knew the role is checked again once it is known. */
export const leaveForbiddenPage = createEffect(
  (actions$ = inject(Actions),
   router = inject(Router)) => {
    return actions$.pipe(
      ofType(fromUserActions.initSuccess),
      // a navigation on its way has its own check
      filter(({user}) => !router.currentNavigation()
        && !allowsRole(router.routerState.snapshot.root.firstChild?.data, user.role)),
      tap(({user}) => router.navigate([homeUrl(user.role)], {replaceUrl: true})),
    );
  },
  { functional: true, dispatch: false }
);

//Login
export const login = createEffect(
  (login$ = inject(Actions),
   authService = inject(AuthService)) => {
    return login$.pipe(
      ofType(fromUserActions.login),
      exhaustMap((credentials) =>
        authService.login(credentials).pipe(
          map((user) => fromUserActions.loginSuccess({user})),
          catchError((error: unknown) =>
            of(fromUserActions.loginError({error: isRefused(error) ? 'credentials' : 'unavailable'}))
          )
        )
      )
    );
  },
  { functional: true }
);

/** After the state knows the user, so the check of the address does not ask the API again. */
export const openHome = createEffect(
  (actions$ = inject(Actions),
   router = inject(Router)) => {
    return actions$.pipe(
      ofType(fromUserActions.loginSuccess),
      tap(({user}) => router.navigate([homeUrl(user.role)])),
    );
  },
  { functional: true, dispatch: false }
);

//Logout
export const logout = createEffect(
  (logout$ = inject(Actions),
   authService = inject(AuthService),
   router = inject(Router)) => {
    return logout$.pipe(
      ofType(fromUserActions.logOut),
      tap(() => {
        authService.logout();
        void router.navigate(['/']);
      }),
    );
  },
  { functional: true, dispatch: false }
);
