import {inject, Injectable} from '@angular/core'
import {JwtHelperService} from "@auth0/angular-jwt";
import {Router} from "@angular/router";

@Injectable()
export class AuthTokenStorageService {

  private jwtHelper: JwtHelperService = inject(JwtHelperService);
  private router: Router = inject(Router);

  public setToken(token: string | null): void {
    if (typeof token === "string")
      localStorage.setItem('access_token', token);
  }

  public getToken(token: string): string | null {
    return localStorage.getItem(token);
  }

  public isAuthenticate(): boolean {
    const token: string | null = localStorage.getItem('access_token');
    return token ? !this.jwtHelper.isTokenExpired(token) : false;
  }

  public logOut(): void {
    localStorage.removeItem('access_token');
    // left behind by the version that renewed its tokens
    localStorage.removeItem('refresh_token');
  }
}
