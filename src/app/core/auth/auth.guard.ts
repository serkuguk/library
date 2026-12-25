import {inject} from '@angular/core';
import {CanActivateFn, CanMatchFn, Route, Router, UrlSegment} from '@angular/router';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {Store} from "@ngrx/store";
import * as fromLoginAction from "@pages/auth/store/user.actions";
import {hasValidToken} from './has-valid-token';

export const loggedGuard: CanActivateFn = (route, state) => {
  const router: Router = inject(Router);
  const isAuthenticated: boolean = hasValidToken(inject(AuthTokenStorageService));
  const store: Store = inject(Store);

  if (isAuthenticated) {
    return true;
  }

  return router.createUrlTree(['/login']);
}

export const redirectLoggedInGuard: CanActivateFn = (route, state) => {
  const router = inject(Router);
  const isAuthenticated = hasValidToken(inject(AuthTokenStorageService));

  if (isAuthenticated) {
    return router.createUrlTree(['/dashboard']);
  }

  return true;
};

export const isAuthCanMatch: CanMatchFn = (route: Route, segments: UrlSegment[]) => {
  const router: Router = inject(Router);
  const isAuthenticated: boolean = hasValidToken(inject(AuthTokenStorageService));

  if (isAuthenticated) {
    return true;
  }

  return router.createUrlTree(['/login']);
}
