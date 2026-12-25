import {provideHttpClient, withInterceptors, withInterceptorsFromDi, withXhr} from "@angular/common/http";
import {ApplicationConfig, importProvidersFrom, inject, provideZonelessChangeDetection} from "@angular/core";
import {
    provideRouter,
    withComponentInputBinding,
    withEnabledBlockingInitialNavigation,
    withInMemoryScrolling,
    withViewTransitions,
    ViewTransitionInfo
} from "@angular/router";
import {authInterceptor} from "@core/interceptors/auth.interceptor";
import {routes as appRotes} from "./app.routes";
import {provideEffects} from "@ngrx/effects";
import {provideStore} from '@ngrx/store';
import {loginEffects} from '@pages/auth';
import {provideRouterStore, routerReducer} from "@ngrx/router-store";
import {provideStoreDevtools} from "@ngrx/store-devtools";
import {environment} from "../environments/environment";
import {loginFeature} from "@pages/auth/store/user.reducer";
import {provideTranslateService} from "@ngx-translate/core";
import {AuthTokenStorageService} from "@core/services/auth-token-storage.service";
import {JwtModule} from '@auth0/angular-jwt';
import {provideTranslateHttpLoader} from "@ngx-translate/http-loader";
import {AuthService} from "@core/auth/auth.service";
import {PlatformModule} from '@angular/cdk/platform';
import {ENV} from "@core/tokens/environment.token";
import {provideOptimus} from "@openng/optimus-ui/config";
import Aura from '@openng/optimus-ui-themes/aura';
import {NgxPermissionsModule} from "ngx-permissions";
import { GLOBAL_SHARED_STORE_PROVIDERS } from "@shared/services/global-shared.service";

// ---------- Factories ----------

const jwtAllowedDomains = environment.jwtAllowedDomains ?? ['localhost:4200'];

export function JwtTokenGetter() {
    const token = inject(AuthTokenStorageService).getToken('access_token');
    return token ?? '';
}

/**
 * A change of the query alone, such as the search and the filters of the catalogue, is not animated:
 * a running view transition covers the page and swallows the clicks made right after typing.
 */
export function skipTransitionWithinPage({transition, from, to}: ViewTransitionInfo): void {
    if (from.firstChild?.routeConfig === to.firstChild?.routeConfig && from.fragment === to.fragment) {
        transition.skipTransition();
    }
}

// ---------- Core services ----------
const CORE_PROVIDERS = [
    {provide: ENV, useValue: environment},
    AuthTokenStorageService,
    AuthService,
    ...GLOBAL_SHARED_STORE_PROVIDERS,
];

// ---------- Third-party modules ----------
const MODULE_PROVIDERS = [
    importProvidersFrom(PlatformModule),
    importProvidersFrom(NgxPermissionsModule.forRoot()),
    importProvidersFrom(
        JwtModule.forRoot({
            config: {
                tokenGetter: JwtTokenGetter,
                allowedDomains: jwtAllowedDomains,
                disallowedRoutes: [],
            },
        }),
    ),
    provideTranslateService({
        lang: 'sp',
        fallbackLang: 'sp',
        loader: provideTranslateHttpLoader(),
    }),
];

// ---------- Angular features ----------
const ANGULAR_PROVIDERS = [
    provideOptimus({
        theme: {
            preset: Aura,
            // the project has a light theme only, a dark system must not turn the components dark
            options: {darkModeSelector: false},
        },
    }),
    provideHttpClient(
        withXhr(),
        withInterceptorsFromDi(),
        withInterceptors([authInterceptor]),
    ),
    provideZonelessChangeDetection()
];

// ---------- Router ----------
const ROUTER_PROVIDERS = [
    provideRouter(appRotes,
        withComponentInputBinding(),
        withViewTransitions({onViewTransitionCreated: skipTransitionWithinPage}),
        withEnabledBlockingInitialNavigation(),
        // scrolls nothing by itself: its `Scroll` events tell the shell where "back" has to return
        withInMemoryScrolling(),
    ),
];

// ---------- NgRx ----------
const NGRX_PROVIDERS = [
    provideStore({
        router: routerReducer,
        [loginFeature.name]: loginFeature.reducer
    }),
    provideEffects(
        loginEffects,
    ),
    provideRouterStore(),
    provideStoreDevtools({
        maxAge: 25,
        logOnly: environment.production,
        autoPause: true,
        trace: false,
        traceLimit: 75,
    }),
];

// ---------- Final Config ----------
export const appConfig: ApplicationConfig = {
    providers: [
        ...CORE_PROVIDERS,
        ...MODULE_PROVIDERS,
        ...ANGULAR_PROVIDERS,
        ...ROUTER_PROVIDERS,
        ...NGRX_PROVIDERS,
    ],
};
