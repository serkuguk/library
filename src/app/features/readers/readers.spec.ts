import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {BreakpointObserver} from '@angular/cdk/layout';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {BehaviorSubject} from 'rxjs';
import {ToastService} from 'springest/toast';

import {loginSuccess, logOut} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {loan, readerLoans} from '../../testing/loans';
import {reader, readerDetails, readerPage} from '../../testing/readers';
import {LIBRARIAN} from '../../testing/users';
import {ReaderFormComponent} from './reader-form/reader-form.component';
import {ReaderComponent} from './reader/reader.component';
import {ReadersComponent} from './readers.component';

const API = `${environment.server_url}/readers`;
const list = sp.PAGES.READERS;
const card = sp.PAGES.READER;
const form = sp.PAGES.READER_FORM;
const KEPT = readerDetails(7);
/** What a change of `KEPT` sends when nothing is edited. */
const KEPT_BODY = {
    name: KEPT.name, phone: KEPT.phone, email: KEPT.email, birthDate: KEPT.birthDate, address: KEPT.address, version: 3,
};

@Component({template: ''})
class OtherPageComponent {}

describe('Readers', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let toast: jest.SpyInstance;
    let phone: BehaviorSubject<{matches: boolean}>;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T => page().querySelector<T>(selector)!;
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const text = (selector: string): string => page().querySelector(selector)?.textContent!.trim() ?? '';
    const texts = (selector: string): string[] => all(selector).map((element) => element.textContent!.trim());
    const focused = (): Element | null => document.activeElement;

    // the clock is the test's, so that a wait is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    async function go(url: string): Promise<void> {
        const done = router.navigateByUrl(url);
        await settle();
        await done;
        await settle();
    }

    async function press(element: HTMLElement): Promise<void> {
        element.click();
        await settle(20);
    }

    async function reply(request: TestRequest, body: object, status = 200): Promise<void> {
        request.flush(body, {status, statusText: 'Status'});
        await settle();
    }

    async function refuse(request: TestRequest, status: number, type = 'about:blank'): Promise<void> {
        if (status) {
            await reply(request, {type, title: 'x', status, detail: 'server text', instance: '/x'}, status);
        } else {
            request.error(new ProgressEvent('error'));
            await settle();
        }
    }

    const asked = (): TestRequest => http.expectOne(({url, method}) => url === API && method === 'GET');
    const params = (request: TestRequest): Record<string, string | null> => Object.fromEntries(
        request.request.params.keys().map((key) => [key, request.request.params.get(key)]));

    const loansAsked = (id = 7): TestRequest => http.expectOne(`${API}/${id}/loans`);
    /** A card that is opened asks for the books of its reader too. */
    const noBooks = (id = 7): Promise<void> => reply(loansAsked(id), readerLoans());

    async function openCard(data = KEPT): Promise<void> {
        await go('/readers/7');
        await reply(http.expectOne(`${API}/7`), data);
        await noBooks();
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        localStorage.clear();
        phone = new BehaviorSubject<{matches: boolean}>({matches: false});
        // jsdom has neither; the lists and windows of springest ask for them when they open
        window.matchMedia = (query: string) => ({
            matches: false,
            media: query,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
        }) as unknown as MediaQueryList;
        Element.prototype.scrollIntoView = jest.fn();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    {path: 'readers', component: ReadersComponent},
                    {path: 'readers/new', component: ReaderFormComponent},
                    {path: 'readers/:id/edit', component: ReaderFormComponent},
                    {path: 'readers/:id', component: ReaderComponent},
                    {path: '**', component: OtherPageComponent},
                ], withComponentInputBinding()),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                provideStore(),
                provideState(loginFeature),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
                {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
                {provide: BreakpointObserver, useValue: {observe: () => phone}},
                AuthTokenStorageService,
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        TestBed.inject(Store).dispatch(loginSuccess({user: LIBRARIAN} as Parameters<typeof loginSuccess>[0]));
        http = TestBed.inject(HttpTestingController);
        router = TestBed.inject(Router);
        toast = jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
        harness = await RouterTestingHarness.create();
    });

    afterEach(() => {
        http.verify();
        jest.useRealTimers();
    });

    describe('the list', () => {
        const field = (): HTMLInputElement => one<HTMLInputElement>('.readers__search input');

        async function type(value: string): Promise<void> {
            field().value = value;
            field().dispatchEvent(new Event('input'));
            field().dispatchEvent(new KeyboardEvent('keyup'));
            await settle();
        }

        async function choose(label: string): Promise<void> {
            await press(one('.readers__status .p-select'));
            await press(Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
                .find((option) => option.textContent!.trim() === label)!);
        }

        it('shows the readers with their state in words', async () => {
            await go('/readers');
            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10'});
            await reply(request, readerPage([reader(1), reader(2, {blocked: true})]));

            expect(texts('thead th')).toEqual(Object.values(list.COL));
            expect(all('tbody tr').map((row) => Array.from((row as HTMLTableRowElement).cells, (cell) => cell.textContent!.trim())))
                .toEqual([
                    ['Lector 1', 'RD-00001', card.ACTIVE, '31 ene 2026'],
                    ['Lector 2', 'RD-00002', card.BLOCKED, '31 ene 2026'],
                ]);
            expect(one('tbody a').getAttribute('href')).toBe('/readers/1');
            expect(text('[role="status"]')).toBe('Lectores encontrados: 2');
        });

        it('puts the ticket under the name on a phone', async () => {
            phone.next({matches: true});
            await go('/readers');
            await reply(asked(), readerPage([reader(1)]));

            expect(all('thead th').filter((cell) => !cell.hidden).map((cell) => cell.textContent!.trim()))
                .toEqual([list.COL.NAME, list.COL.STATUS]);
            expect(text('tbody td:first-child .readers__ticket')).toBe('RD-00001');
        });

        it('searches once the typing rests, and never writes the name into the address', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(1)]));

            await type('ana');
            await settle(200);
            http.expectNone(() => true);
            await type('ana garcia');
            await settle(300);

            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10', q: 'ana garcia'});
            await reply(request, readerPage([]));
            expect(text('.record__message p')).toBe(list.EMPTY);
            expect(router.url).toBe('/readers');
        });

        it('filters, turns the pages and starts each new search on its first page', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(1)], 25));

            await press(all('.p-paginator-page')[1]);
            const second = asked();
            expect(params(second)).toEqual({page: '2', size: '10'});
            await reply(second, readerPage([reader(11)], 25, 2));

            await choose(list.STATUS_BLOCKED);
            const blocked = asked();
            expect(params(blocked)).toEqual({page: '1', size: '10', blocked: 'true'});
            await reply(blocked, readerPage([]));

            await choose(list.STATUS_ACTIVE);
            const active = asked();
            expect(params(active)).toEqual({page: '1', size: '10', blocked: 'false'});
            await reply(active, readerPage([]));

            await press(one('.record__message button'));
            const everyone = asked();
            expect(params(everyone)).toEqual({page: '1', size: '10'});
            await reply(everyone, readerPage([]));
            expect(text('.record__message p')).toBe(list.NO_READERS);
            expect(document.activeElement).toBe(field());
        });

        it('opens the same list on the way back from a card, with what was still being typed', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(7)]));
            await type('lector');
            one('tbody a').click();
            await settle();
            http.match(({url}) => url === API);
            await reply(http.expectOne(`${API}/7`), KEPT);
            await noBooks();

            await press(one('.record__back'));

            expect(router.url).toBe('/readers');
            expect(field().value).toBe('lector');
            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10', q: 'lector'});
            await reply(request, readerPage([reader(7)]));
        });

        it('leaves nothing of a search to the next user', async () => {
            await go('/readers');
            await reply(asked(), readerPage([reader(1)]));
            await type('ana');
            await settle(300);
            await reply(asked(), readerPage([reader(1)]));

            await go('/other');
            TestBed.inject(Store).dispatch(logOut());
            await go('/readers');

            expect(field().value).toBe('');
            const request = asked();
            expect(params(request)).toEqual({page: '1', size: '10'});
            await reply(request, readerPage([]));
        });

        it('says that the list did not come and asks again', async () => {
            await go('/readers');
            await refuse(asked(), 500);
            expect(text('[role="alert"] p')).toBe(list.ERROR);

            await press(one('[role="alert"] button'));

            await reply(asked(), readerPage([reader(1)]));
            expect(texts('tbody a')).toEqual(['Lector 1']);
            expect(document.activeElement).toBe(field());
        });
    });

    describe('the card', () => {
        const block = (): HTMLButtonElement => one<HTMLButtonElement>('[data-action="block"] button');
        const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
        const confirm = (): HTMLButtonElement =>
            document.querySelector<HTMLButtonElement>('[role="dialog"] [data-action="save"] button')!;

        it('shows what is known and leaves out the rest', async () => {
            await openCard();
            expect(text('h1')).toBe('Lector 7');
            expect(text('.reader__ticket')).toBe('RD-00007');
            expect(text('.record__mark')).toBe(card.ACTIVE);
            expect(texts('dt')).toEqual([card.PHONE, card.EMAIL, card.BIRTH_DATE, card.ADDRESS, card.REGISTERED]);
            expect(texts('dd')).toEqual(
                ['+34 600 123 456', 'lector7@example.test', '6 may 1990', 'Calle Mayor 1', '31 ene 2026']);

            await go('/readers/8');
            await reply(http.expectOne(`${API}/8`), readerDetails(8, {birthDate: null, address: null}));
            await noBooks(8);
            expect(texts('dt')).toEqual([card.PHONE, card.EMAIL, card.REGISTERED]);
        });

        it.each([['/readers/abc', 0], ['/readers/7', 404]])('says that %s is nobody', async (url, status) => {
            await go(url);

            if (status) {
                await refuse(loansAsked(), status);
                await refuse(http.expectOne(`${API}/7`), status);
            }

            expect(text('h1')).toBe(card.NOT_FOUND);
        });

        it('says that the card did not come and asks again', async () => {
            await go('/readers/7');
            await noBooks();
            await refuse(http.expectOne(`${API}/7`), 500);
            expect(text('[role="alert"] p')).toBe(card.ERROR);

            await press(one('[role="alert"] button'));

            await reply(http.expectOne(`${API}/7`), KEPT);
            expect(text('h1')).toBe('Lector 7');
        });

        it('QA-040 lists the books at home with their days and delays', async () => {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            const request = loansAsked();
            expect(request.request.method).toBe('GET');
            expect(text('h2')).toBe(card.LOANS);

            await reply(request, readerLoans(0, {
                loans: [
                    loan(1, {overdueDays: 3, dueDate: '2026-12-23'}),
                    loan(2, {overdueDays: 1, dueDate: '2026-12-25'}),
                    loan(3, {book: {id: 9, title: 'Otro libro', author: 'Autor'}}),
                ],
            }));

            expect(text('h2')).toBe('En préstamo: 3 de 5');
            expect(all('.reader__book').map((link) => [link.textContent!.trim(), link.getAttribute('href')])).toEqual(
                [['Libro 1', '/catalog/3'], ['Libro 2', '/catalog/3'], ['Otro libro', '/catalog/9']]);
            expect(texts('.reader__number')).toEqual(['INV-2026-0001', 'INV-2026-0002', 'INV-2026-0003']);
            const days = (): string[][] => all('.reader__days')
                .map((line) => Array.from(line.querySelectorAll('span'), (part) => part.textContent!.trim()));
            expect(days()).toEqual([
                ['Prestado el 26 dic 2026', 'Vence el 23 dic 2026', 'Fuera de plazo: 3 días'],
                ['Prestado el 26 dic 2026', 'Vence el 25 dic 2026', 'Fuera de plazo: 1 día'],
                ['Prestado el 26 dic 2026', 'Vence el 9 ene 2027'],
            ]);
            expect(all('.reader__days .record__mark--blocked')).toHaveLength(2);

            TestBed.inject(TranslateService).use('en');
            await settle();

            expect(text('h2')).toBe('On loan: 3 of 5');
            expect(days()[0]).toEqual(['Issued on 26 Dec 2026', 'Due on 23 Dec 2026', 'Overdue by 3 days']);
            expect(days()[1][2]).toBe('Overdue by 1 day');
        });

        it('QA-040 says that a reader has no books', async () => {
            await openCard();

            expect(text('h2')).toBe('En préstamo: 0 de 5');
            expect(text('.reader__loans p')).toBe(card.NO_LOANS);
            expect(page().querySelector('.reader__list')).toBeNull();
        });

        it('QA-040 offers to lend to a reader who is not blocked, and not to a blocked one', async () => {
            const lend = (): Element | null => page().querySelector('.reader__issue');
            await openCard(readerDetails(7, {blocked: true}));
            expect(lend()).toBeNull();

            await press(block());
            await reply(http.expectOne(`${API}/7/unblock`), KEPT);

            expect(lend()!.textContent!.trim()).toBe(card.ISSUE);
            expect(lend()!.getAttribute('href')).toBe('/issue?reader=7');
        });

        it('QA-040 keeps the card when the books cannot be read, and reads them again', async () => {
            await go('/readers/7');
            await reply(http.expectOne(`${API}/7`), KEPT);
            await refuse(loansAsked(), 500);

            expect(text('h1')).toBe('Lector 7');
            expect(text('.reader__loans [role="alert"] p')).toBe(card.LOANS_ERROR);

            await press(one('[data-action="retry-loans"] button'));
            expect(focused()).toBe(one('#reader-loans'));
            await reply(loansAsked(), readerLoans(1));

            expect(text('h2')).toBe('En préstamo: 1 de 5');
            expect(page().querySelector('.reader__loans [role="alert"]')).toBeNull();
        });

        it('blocks only after a confirmation and keeps the button', async () => {
            await openCard();
            const button = block();
            expect(button.textContent!.trim()).toBe(card.BLOCK.ACTION);

            await press(button);
            expect(dialog()!.textContent).toContain(card.BLOCK.WARNING);
            http.expectNone(() => true);

            await press(confirm());
            const request = http.expectOne(`${API}/7/block`);
            expect(request.request.method).toBe('POST');
            await reply(request, readerDetails(7, {blocked: true}));
            await reply(http.expectOne(`${API}/7`), readerDetails(7, {blocked: true}));

            expect(toast.mock.calls).toEqual([[card.BLOCK.DONE]]);
            expect(text('.record__mark')).toBe(card.BLOCKED);
            expect(block()).toBe(button);
            expect(button.textContent!.trim()).toBe(card.UNBLOCK.ACTION);
        });

        it.each([
            [0, sp.ERRORS.SAVE_NO_ANSWER],
            [403, sp.ERRORS.SAVE_FORBIDDEN],
            [404, card.NOT_FOUND],
            [500, sp.ERRORS.SAVE_FAILED],
        ])('stays in the window when the block is answered with %i', async (status, reason) => {
            await openCard();
            await press(block());
            await press(confirm());

            await refuse(http.expectOne(`${API}/7/block`), status);

            expect(document.querySelector('[role="dialog"] [role="alert"]')!.textContent!.trim()).toBe(reason);
            expect(document.activeElement).toBe(confirm());
            expect(toast).not.toHaveBeenCalled();
        });

        it('unblocks at once and gives the focus back to the button', async () => {
            await openCard(readerDetails(7, {blocked: true}));
            block().focus();

            await press(block());
            const request = http.expectOne(`${API}/7/unblock`);
            expect(block().disabled).toBe(true);
            block().blur();
            await reply(request, KEPT);

            expect(dialog()).toBeNull();
            expect(toast.mock.calls).toEqual([[card.UNBLOCK.DONE]]);
            expect(text('.record__mark')).toBe(card.ACTIVE);
            expect(document.activeElement).toBe(block());
        });

        it('says why the reader is still blocked and reads the card again', async () => {
            await openCard(readerDetails(7, {blocked: true}));
            await press(block());

            await refuse(http.expectOne(`${API}/7/unblock`), 0);

            expect(text('.reader__message')).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            await reply(http.expectOne(`${API}/7`), KEPT);
            expect(text('.record__mark')).toBe(card.ACTIVE);
        });

        it('tells of a failure also a user who has left', async () => {
            await openCard();
            await press(block());
            await press(confirm());
            const request = http.expectOne(`${API}/7/block`);
            await go('/other');

            await refuse(request, 500);

            expect(toast.mock.calls).toEqual([[sp.ERRORS.SAVE_FAILED, 'Lector 7', 'error']]);
        });

        it('names no reader once the session is over', async () => {
            await openCard();
            await press(block());
            await press(confirm());
            const request = http.expectOne(`${API}/7/block`);
            await go('/other');
            TestBed.inject(Store).dispatch(logOut());

            await refuse(request, 500);

            expect(toast).not.toHaveBeenCalled();
        });
    });

    describe('the form', () => {
        const field = (name: string): HTMLElement => one(`[data-field="${name}"]`);
        const control = (name: string): HTMLInputElement => field(name).querySelector('input')!;
        const errorOf = (name: string): string =>
            field(name).querySelector('.form-field__error')?.textContent!.trim() ?? '';
        const submit = (): HTMLButtonElement => one<HTMLButtonElement>('button[type="submit"]');

        async function type(name: string, value: string): Promise<void> {
            control(name).value = value;
            control(name).dispatchEvent(new Event('input'));
            await settle();
        }

        async function fillNew(): Promise<void> {
            await go('/readers/new');
            await type('name', '  García Ana ');
            await type('phone', ' 600 123 456 ');
            await type('email', ' ana@example.test ');
            await press(control('rules'));
        }

        async function edit(): Promise<void> {
            await go('/readers/7/edit');
            await reply(http.expectOne(`${API}/7`), KEPT);
        }

        const sent = (method: string): TestRequest => http.expectOne((request) => request.method === method);

        it('sends nothing with wrong fields, shows every error and goes to the first', async () => {
            await go('/readers/new');

            await press(submit());

            http.expectNone(() => true);
            for (const name of ['name', 'phone', 'email']) {
                expect(errorOf(name)).toBe(sp.ERRORS.FIELD_REQUIRED);
            }
            expect(errorOf('rules')).toBe(form.ERROR.RULES);
            expect(errorOf('birthDate')).toBe('');
            expect(document.activeElement).toBe(control('name'));
        });

        it.each([
            ['name', 'x'.repeat(201), 'Como máximo 200 caracteres'],
            ['phone', '12345', form.ERROR.PHONE],
            ['phone', '600 123 456 ext', form.ERROR.PHONE],
            ['phone', '1'.repeat(41), form.ERROR.PHONE],
            ['email', 'ana', form.ERROR.EMAIL],
            ['email', 'ana@example', form.ERROR.EMAIL],
            ['email', 'peña@example.test', form.ERROR.EMAIL],
            ['email', `${'a'.repeat(243)}@example.test`, form.ERROR.EMAIL],
            ['birthDate', '1990', form.ERROR.BIRTH_DATE],
            ['birthDate', '31/02/1990', form.ERROR.BIRTH_DATE],
            ['birthDate', '01/01/2999', form.ERROR.BIRTH_DATE],
            ['birthDate', '01/01/1800', form.ERROR.BIRTH_DATE],
            ['address', 'x'.repeat(501), 'Como máximo 500 caracteres'],
        ])('refuses %s "%s" under its field', async (name, value, error) => {
            await fillNew();

            await type(name, value);
            await press(submit());

            http.expectNone(() => true);
            expect(errorOf(name)).toBe(error);
            expect(all('.form-field__error')).toHaveLength(1);
            expect(document.activeElement).toBe(control(name));
        });

        it('registers and opens the card with the ticket in a message', async () => {
            await fillNew();
            await type('birthDate', '6.5.1990');

            await press(submit());

            const request = sent('POST');
            expect(request.request.url).toBe(API);
            expect(request.request.body).toEqual({
                name: 'García Ana', phone: '600 123 456', email: 'ana@example.test', birthDate: '1990-05-06',
                address: null,
            });
            await reply(request, readerDetails(31), 201);
            await reply(http.expectOne(`${API}/31`), readerDetails(31));
            await noBooks(31);
            expect(router.url).toBe('/readers/31');
            expect(toast.mock.calls).toEqual([['Lector registrado. Carné RD-\u206000031']]);
            expect(document.activeElement).toBe(one('.record__back'));
        });

        it('sends a tab pasted into a text as a space', async () => {
            await fillNew();
            await type('name', 'García\tAna\t');
            await type('address', 'Calle Mayor\t\t1');

            await press(submit());

            expect(sent('POST').request.body).toMatchObject({name: 'García Ana', address: 'Calle Mayor 1'});
        });

        it.each([
            ['cancel', () => one('.reader-form__actions button:not([type="submit"])')],
            ['the link above', () => one('.record__back')],
        ])('gives the focus to the card on the way back by %s', async (_, way) => {
            await edit();

            await press(way());
            await reply(http.expectOne(`${API}/7`), KEPT);
            await noBooks();

            expect(router.url).toBe('/readers/7');
            expect(document.activeElement).toBe(one('.record__back'));
        });

        it('says that the email is taken under its field, until the next attempt', async () => {
            await fillNew();
            await press(submit());
            await refuse(sent('POST'), 409, 'urn:library:problem:email-taken');

            expect(errorOf('email')).toBe(form.EMAIL_TAKEN);
            expect(document.activeElement).toBe(control('email'));
            expect(control('name').value).toBe('  García Ana ');

            await press(submit());
            await refuse(sent('POST'), 500);
            expect(errorOf('email')).toBe('');
            expect(text('.reader-form__message')).toBe(sp.ERRORS.SAVE_FAILED);
        });

        it('changes a reader from the version that was read', async () => {
            await edit();
            expect(text('h1')).toBe(form.EDIT_TITLE);
            expect(text('.reader-form__ticket')).toBe('RD-00007');
            expect(page().querySelector('[data-field="rules"]')).toBeNull();
            expect(control('birthDate').value).toBe('06/05/1990');

            await type('address', '');
            await press(submit());

            const request = sent('PUT');
            expect(request.request.url).toBe(`${API}/7`);
            expect(request.request.body).toEqual({...KEPT_BODY, address: null});
            await reply(request, readerDetails(7, {address: null, version: 4}));
            await reply(http.expectOne(`${API}/7`), readerDetails(7, {address: null, version: 4}));
            await noBooks();
            expect(router.url).toBe('/readers/7');
            expect(toast.mock.calls).toEqual([[sp.PAGES.BOOK_FORM.UPDATED]]);
        });

        it('shows what somebody else has saved, keeps the typed text and saves over it next', async () => {
            await edit();
            await type('phone', '611 111 111');
            await press(submit());
            await refuse(sent('PUT'), 409, 'urn:library:problem:reader-changed');
            await reply(http.expectOne(`${API}/7`),
                readerDetails(7, {phone: '622 222 222', birthDate: null, version: 4}));

            expect(text('.reader-form__message p')).toBe(form.CHANGED);
            expect(texts('.reader-form__changes dt')).toEqual([card.PHONE, card.BIRTH_DATE]);
            expect(texts('.reader-form__changes dd')).toEqual(['622 222 222', '(vacío)']);
            expect(control('phone').value).toBe('611 111 111');

            await press(submit());
            const request = sent('PUT');
            expect(request.request.body).toEqual({...KEPT_BODY, phone: '611 111 111', version: 4});
            await refuse(request, 404);
            expect(text('.reader-form__message')).toBe(card.NOT_FOUND);
        });

        it('takes a conflict without differences for its own lost answer', async () => {
            await edit();
            await type('phone', '611 111 111');
            await press(submit());
            await refuse(sent('PUT'), 409, 'urn:library:problem:reader-changed');
            const current = readerDetails(7, {phone: '611 111 111', version: 4});
            await reply(http.expectOne(`${API}/7`), current);
            await reply(http.expectOne(`${API}/7`), current);
            await noBooks();

            expect(router.url).toBe('/readers/7');
            expect(toast.mock.calls).toEqual([[sp.PAGES.BOOK_FORM.UPDATED]]);
        });

        it('waits for an answer no longer than 15 seconds', async () => {
            await fillNew();
            await press(submit());
            const request = sent('POST');

            await settle(15000);

            expect(request.cancelled).toBe(true);
            expect(text('.reader-form__message')).toBe(sp.ERRORS.SAVE_NO_ANSWER);
            expect(submit().disabled).toBe(false);
        });

        it('tells a user who has left what became of the registration', async () => {
            await fillNew();
            await press(submit());
            const request = sent('POST');
            await go('/other');

            await refuse(request, 409, 'urn:library:problem:email-taken');

            expect(router.url).toBe('/other');
            expect(toast.mock.calls).toEqual(
                [['No se ha registrado al lector «García Ana»', form.EMAIL_TAKEN, 'error']]);
        });
    });
});
