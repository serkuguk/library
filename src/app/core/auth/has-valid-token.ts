import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';

/**
 * The sign-in check shared by the closed routes and by the shell. A token that cannot be
 * decoded makes `isAuthenticate()` throw; here it counts as no session.
 */
export function hasValidToken(storage: AuthTokenStorageService): boolean {
  try {
    return storage.isAuthenticate();
  } catch {
    return false;
  }
}
