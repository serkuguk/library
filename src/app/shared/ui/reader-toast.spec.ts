import {Component} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideState, provideStore, Store} from '@ngrx/store';
import {ToastService} from 'springest/toast';

import {loginSuccess, sessionEnded} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {ADMIN, READER} from '../../testing/users';
import {readerToast} from './reader-toast';

@Component({selector: 'app-toast-owner', template: ''})
class ToastOwnerComponent {
    readonly toast = readerToast();
}

describe('readerToast', () => {
    let store: Store;
    let shown: jest.SpyInstance;

    async function create(): Promise<ComponentFixture<ToastOwnerComponent>> {
        const fixture = TestBed.createComponent(ToastOwnerComponent);
        await fixture.whenStable();

        return fixture;
    }

    beforeEach(() => {
        TestBed.configureTestingModule({providers: [provideStore(), provideState(loginFeature)]});
        store = TestBed.inject(Store);
        shown = jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
    });

    it('shows the message to the reader who was there when it was made', async () => {
        store.dispatch(loginSuccess({user: READER}));
        const {componentInstance: owner} = await create();

        owner.toast('Rayuela is ready');

        expect(shown).toHaveBeenCalledTimes(1);
    });

    it('does not show it to the next person after the session ended', async () => {
        store.dispatch(loginSuccess({user: READER}));
        const {componentInstance: owner} = await create();

        store.dispatch(sessionEnded());
        store.dispatch(loginSuccess({user: ADMIN}));
        owner.toast('Rayuela is ready');

        expect(shown).not.toHaveBeenCalled();
    });

    it('does not show it after sign-out when nobody was known at the time it was made', async () => {
        const fixture = await create();

        store.dispatch(loginSuccess({user: READER}));
        await fixture.whenStable();
        store.dispatch(sessionEnded());
        fixture.componentInstance.toast('Rayuela is ready');

        expect(shown).not.toHaveBeenCalled();
    });
});
