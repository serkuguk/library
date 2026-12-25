import {inject} from '@angular/core';
import {CanActivateFn, CanMatchFn, Data, RedirectCommand, Route, Router, UrlSegment} from '@angular/router';
import {Store} from "@ngrx/store";
import {Observable} from 'rxjs';
import {filter, map, take} from 'rxjs/operators';
import {homeUrl, Roles} from '@core/models/role';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {hasValidToken} from './has-valid-token';
import {checkSession} from './session';
import {UserState} from './store/user.reducer';
import {getUserState} from './store/user.selectors';

/** Marks a redirect made after the server did not answer, so the next page does not ask again. */
const SESSION_JUST_CHECKED = Symbol('session just checked');

/** A route names the roles it is open to in `data.roles`; without them it is open to every role. */
export function allowsRole(data: Data | undefined, role: Roles): boolean {
  const roles: Roles[] | undefined = data?.['roles'];

  return !roles || roles.includes(role);
}

/** The session once it is no longer being checked; `null` when there is none. */
function settledSession(): Observable<UserState> | null {
  const store: Store = inject(Store);
  const storage = inject(AuthTokenStorageService);
  const info = inject(Router).currentNavigation()?.extras.info;

  if (info !== SESSION_JUST_CHECKED && !checkSession(store, storage)) {
    return null;
  }

  return store.select(getUserState).pipe(
    filter(({status}) => status !== 'checking'),
    take(1),
  );
}

export const loggedGuard: CanActivateFn = (route) => {
  const router: Router = inject(Router);
  const session$ = settledSession();

  if (!session$) {
    return router.createUrlTree(['/login']);
  }

  return session$.pipe(map(({status, user}) => {
    if (status === 'anonymous') {
      return router.createUrlTree(['/login']);
    }

    // without an answer of the server there is no user and the page opens: the API keeps the rights
    if (user && !allowsRole(route.data, user.role)) {
      return router.createUrlTree([homeUrl(user.role)]);
    }

    return true;
  }));
}

export const redirectLoggedInGuard: CanActivateFn = () => {
  const router = inject(Router);
  const session$ = settledSession();

  if (!session$) {
    return true;
  }

  return session$.pipe(map(({status, user}) => {
    if (user) {
      return router.createUrlTree([homeUrl(user.role)]);
    }

    if (status === 'unavailable') {
      return new RedirectCommand(router.parseUrl('/catalog'), {info: SESSION_JUST_CHECKED});
    }

    return true;
  }));
};

export const isAuthCanMatch: CanMatchFn = (route: Route, segments: UrlSegment[]) => {
  const router: Router = inject(Router);
  const isAuthenticated: boolean = hasValidToken(inject(AuthTokenStorageService));

  if (isAuthenticated) {
    return true;
  }

  return router.createUrlTree(['/login']);
}
