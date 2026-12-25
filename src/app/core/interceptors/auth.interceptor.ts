import {inject} from '@angular/core'
import {HttpErrorResponse, HttpHandlerFn, HttpInterceptorFn, HttpRequest, HttpResponse} from '@angular/common/http'
import {Router} from '@angular/router';
import {Store} from '@ngrx/store';
import {catchError, tap, throwError} from "rxjs";
import {checkSession, endSession} from '@core/auth/session';
import {getStatus} from '@core/auth/store/user.selectors';
import {EnvironmentInterface} from '@core/interfaces/environment.interface';
import {ENV} from '@core/tokens/environment.token';
import {AuthTokenStorageService} from '../services/auth-token-storage.service';

export const authInterceptor: HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn) => {
    const api = inject<EnvironmentInterface>(ENV).server_url;

    // the token is for the API alone, and the sign-in asks for one instead of showing it
    if (!req.url.startsWith(`${api}/`) || req.url === `${api}/auth/login`) {
      return next(req);
    }

    const storage = inject(AuthTokenStorageService);
    const token = storage.getToken('access_token');

    if (!token) {
      return next(req);
    }

    const store: Store = inject(Store);
    const router = inject(Router);

    return next(req.clone({setHeaders: {Authorization: `Bearer ${token}`}})).pipe(
      tap((event) => {
        // the API has answered, so the session that could not be checked is asked about again;
        // not after `me` itself, which is that question
        if (event instanceof HttpResponse && req.url !== `${api}/auth/me`
          && store.selectSignal(getStatus)() === 'unavailable' && !checkSession(store, storage)) {
          void router.navigate(['/login']);
        }
      }),
      catchError((error: HttpErrorResponse) => {
        // a refused token that is no longer the current one says nothing about the current session
        if (error.status === 401 && storage.getToken('access_token') === token) {
          endSession(store, storage);
          void router.navigate(['/login']);
        }

        return throwError(() => error);
      })
    );
}
