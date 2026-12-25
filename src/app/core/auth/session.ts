import {Store} from "@ngrx/store";
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {init, sessionEnded} from './store/user.actions';
import {hasValidToken} from './has-valid-token';

/** The token goes first: whoever hears of the end of the session no longer finds it. */
export function endSession(store: Store, storage: AuthTokenStorageService): void {
  storage.logOut();
  store.dispatch(sessionEnded());
}

/**
 * Asks who the user of the session is, when nobody knows it yet. A token that is expired or cannot
 * be read ends the session instead. Answers whether there is a session.
 */
export function checkSession(store: Store, storage: AuthTokenStorageService): boolean {
  if (!hasValidToken(storage)) {
    endSession(store, storage);

    return false;
  }

  store.dispatch(init());

  return true;
}
