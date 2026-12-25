import {provideHttpClient, withInterceptors, withXhr} from "@angular/common/http";
import {ApplicationConfig, importProvidersFrom, provideZonelessChangeDetection} from "@angular/core";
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
import {Action, provideStore} from '@ngrx/store';
import {provideRouterStore, routerReducer} from "@ngrx/router-store";
import {provideStoreDevtools} from "@ngrx/store-devtools";
import {environment} from "../environments/environment";
import * as loginEffects from "@core/auth/store/user.effects";
import {login} from "@core/auth/store/user.actions";
import {loginFeature} from "@core/auth/store/user.reducer";
import {provideTranslateService} from "@ngx-translate/core";
import {AuthTokenStorageService} from "@core/services/auth-token-storage.service";
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideTranslateHttpLoader} from "@ngx-translate/http-loader";
import {AuthService} from "@core/auth/auth.service";
import {PlatformModule} from '@angular/cdk/platform';
import {ENV} from "@core/tokens/environment.token";
import {provideOptimus} from "@openng/optimus-ui/config";
import Aura from '@openng/optimus-ui-themes/aura';
import {NgxPermissionsModule} from "ngx-permissions";
import { GLOBAL_SHARED_STORE_PROVIDERS } from "@shared/services/global-shared.service";

// ---------- Factories ----------

/** The developer tools log the actions, in the production build too: the password stays out of that log. */
export function hidePassword(action: Action): Action {
    return action.type === login.type ? {...action, password: '***'} as Action : action;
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
    // only to read the expiry of the token, the interceptor of the app attaches it
    {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
    ...GLOBAL_SHARED_STORE_PROVIDERS,
];

// ---------- Third-party modules ----------
const MODULE_PROVIDERS = [
    importProvidersFrom(PlatformModule),
    importProvidersFrom(NgxPermissionsModule.forRoot()),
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
        actionSanitizer: hidePassword,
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
