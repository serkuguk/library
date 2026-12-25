import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {JwtHelperService} from '@auth0/angular-jwt';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {init, sessionEnded} from '@core/auth/store/user.actions';
import {SessionStatus} from '@core/auth/store/user.models';
import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import en from '../../../../assets/i18n/en.json';
import sp from '../../../../assets/i18n/sp.json';
import {expiredToken, validToken} from '../../../testing/token';
import {OfflineBannerComponent} from './offline-banner.component';

describe('OfflineBannerComponent', () => {
    let fixture: ComponentFixture<OfflineBannerComponent>;
    let dispatch: jest.SpyInstance;
    let navigate: jest.SpyInstance;

    const element = (): HTMLElement => fixture.nativeElement;
    const banner = (): HTMLElement | null => element().querySelector('.offline-banner');
    const button = (): HTMLButtonElement => element().querySelector('button')!;
    const dispatched = (): string[] => dispatch.mock.calls.map(([action]) => action.type);

    async function status(value: SessionStatus): Promise<void> {
        TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, status: value}});
        await fixture.whenStable();
    }

    beforeEach(async () => {
        localStorage.clear();
        await TestBed.configureTestingModule({
            imports: [OfflineBannerComponent],
            providers: [
                provideRouter([]),
                provideMockStore({initialState: {[USERS_FEATURE_KEY]: initialState}}),
                provideTranslateService(),
                {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
                AuthTokenStorageService,
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');
        dispatch = jest.spyOn(TestBed.inject(MockStore), 'dispatch');
        navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        fixture = TestBed.createComponent(OfflineBannerComponent);
        await fixture.whenStable();
    });

    it('is shown only while there is a session nobody could ask about', async () => {
        for (const quiet of ['anonymous', 'checking', 'known'] as const) {
            await status(quiet);
            expect(banner()).toBeNull();
        }

        await status('unavailable');
        expect(banner()!.getAttribute('role')).toBe('alert');
        expect(element().textContent).toContain(sp.ERRORS.OFFLINE);
        expect(button().textContent!.trim()).toBe(sp.BUTTON.RETRY);

        TestBed.inject(TranslateService).use('en');
        await fixture.whenStable();
        expect(element().textContent).toContain(en.ERRORS.OFFLINE);
        expect(button().textContent!.trim()).toBe(en.BUTTON.RETRY);
    });

    it.each(['known', 'anonymous'] as const)(
        'stays with a waiting button while the server is asked again, until the session is %s', async (end) => {
            await status('unavailable');
            expect(button().disabled).toBe(false);

            await status('checking');
            expect(banner()).not.toBeNull();
            expect(button().disabled).toBe(true);
            expect(button().getAttribute('aria-busy')).toBe('true');

            await status(end);
            expect(banner()).toBeNull();
        });

    it('does not blink when the check follows the failure before the page is drawn', () => {
        const store = TestBed.inject(MockStore);
        const state = (value: SessionStatus) => ({[USERS_FEATURE_KEY]: {...initialState, status: value}});

        store.setState(state('unavailable'));
        store.setState(state('checking'));
        TestBed.tick();

        expect(banner()).not.toBeNull();
    });

    it('asks who the user is again on "retry"', async () => {
        localStorage.setItem('access_token', validToken());
        await status('unavailable');

        button().click();

        expect(dispatched()).toEqual([init.type]);
        expect(navigate).not.toHaveBeenCalled();
    });

    it('leads to /login when the token has expired by the time of the "retry"', async () => {
        localStorage.setItem('access_token', expiredToken());
        await status('unavailable');

        button().click();

        expect(dispatched()).toEqual([sessionEnded.type]);
        expect(localStorage.getItem('access_token')).toBeNull();
        expect(navigate).toHaveBeenCalledWith(['/login']);
    });

    it('moves aside for the wide menu', async () => {
        await status('unavailable');
        expect(banner()!.classList).not.toContain('offline-banner--beside-wide-menu');

        fixture.componentRef.setInput('collapsed', true);
        await fixture.whenStable();

        expect(banner()!.classList).toContain('offline-banner--beside-wide-menu');
    });
});
