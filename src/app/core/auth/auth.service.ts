import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable, tap, timeout } from "rxjs";
import { map } from "rxjs/operators";
import { AuthTokenStorageService } from "@core/services/auth-token-storage.service";
import { EnvironmentInterface } from "@core/interfaces/environment.interface";
import { LoginRequestInterface } from "@core/interfaces/auth/login-request.interface";
import { User } from "@core/models/backend/user";
import { ENV } from "@core/tokens/environment.token";

/** A page waits for `me` before it opens, so it waits shorter than a form that was just sent. */
const ME_TIMEOUT_MS = 5000;
const LOGIN_TIMEOUT_MS = 15000;

export interface LoginResponse {
  accessToken: string;
  expiresAt: string;
  user: User;
}

/** Only what the app keeps of an answer of the API. */
const toUser = ({ login, name, role }: User): User => ({ login, name, role });

@Injectable()
export class AuthService {
  private readonly http: HttpClient = inject(HttpClient);
  private readonly authTokenStorageService: AuthTokenStorageService = inject(AuthTokenStorageService);
  private readonly env = inject<EnvironmentInterface>(ENV);

  public login({ login, password }: LoginRequestInterface): Observable<User> {
    return this.http.post<LoginResponse>(`${this.env.server_url}/auth/login`, { login, password }).pipe(
      timeout(LOGIN_TIMEOUT_MS),
      map(({ accessToken, user }) => ({ accessToken, user: toUser(user) })),
      tap(({ accessToken }) => this.authTokenStorageService.setToken(accessToken)),
      map(({ user }) => user),
    );
  }

  public me(): Observable<User> {
    return this.http.get<User>(`${this.env.server_url}/auth/me`).pipe(
      timeout(ME_TIMEOUT_MS),
      map(toUser),
    );
  }

  /** The API keeps no session, so signing out is a matter of the browser alone. */
  public logout(): void {
    this.authTokenStorageService.logOut();
  }
}
