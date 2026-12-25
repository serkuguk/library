import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../../environments/environment';
import en from '../../../../assets/i18n/en.json';
import sp from '../../../../assets/i18n/sp.json';
import {bookDetails} from '../../../testing/books';
import {validToken} from '../../../testing/token';
import {BookDetails} from '../catalog.api';
import {BookComponent} from './book.component';

const API = `${environment.server_url}/books`;
const texts = sp.PAGES.BOOK;

const FULL = bookDetails(7, {
    title: 'Cien años de soledad', author: 'Gabriel García Márquez', category: 'NOVEL', year: 1967,
    isbn: '978-84-0000-007-0', publisher: 'Editorial de prueba', language: 'ES',
    description: 'La familia Buendía.', totalCopies: 4, availableCopies: 1,
    copies: [
        {inventoryNumber: 'INV-2026-0001', status: 'AVAILABLE', condition: 'GOOD'},
        {inventoryNumber: 'INV-2026-0002', status: 'BORROWED', condition: 'SATISFACTORY'},
        {inventoryNumber: 'INV-2026-0003', status: 'RESERVED', condition: 'DAMAGED'},
        {inventoryNumber: 'INV-2026-0004', status: 'REPAIR', condition: 'GOOD'},
        {inventoryNumber: 'INV-2026-0005', status: 'WRITTEN_OFF', condition: 'DAMAGED'},
    ],
});

@Component({template: ''})
class OtherPageComponent {}

describe('BookComponent', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let translate: TranslateService;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const text = (selector: string): string => page().querySelector(selector)?.textContent!.trim() ?? '';
    const textsOf = (selector: string): string[] => all(selector).map((element) => element.textContent!.trim());
    const facts = (): [string, string][] => all('dl > div')
        .map((fact) => [fact.querySelector('dt')!.textContent!.trim(), fact.querySelector('dd')!.textContent!.trim()]);
    const rows = (): string[][] => all('tbody tr')
        .map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent!.trim()));
    const mark = (): HTMLElement => page().querySelector('.book__head .catalog__copies')!;
    const back = (): HTMLAnchorElement => page().querySelector('.book__back')!;
    const retryButton = (): HTMLButtonElement | null => page().querySelector('app-button button');

    async function settle(): Promise<void> {
        for (let turn = 0; turn < 3; turn++) {
            await new Promise((resolve) => setTimeout(resolve));
            TestBed.tick();
        }
    }

    async function go(url: string): Promise<void> {
        const done = router.navigateByUrl(url);
        await settle();
        await done;
        await settle();
    }

    async function open(url = '/catalog/7'): Promise<TestRequest> {
        harness = await RouterTestingHarness.create();
        await go(url);

        return http.expectOne((request) => request.url.startsWith(`${API}/`));
    }

    async function show(book: BookDetails = FULL, url?: string): Promise<void> {
        const request = await open(url);
        request.flush(book);
        await settle();
    }

    async function fail(request: TestRequest, status: number): Promise<void> {
        if (status) {
            request.flush(null, {status, statusText: 'Error'});
        } else {
            request.error(new ProgressEvent('error'));
        }

        await settle();
    }

    beforeEach(async () => {
        localStorage.clear();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    {path: 'catalog', component: OtherPageComponent},
                    {path: 'catalog/:id', component: BookComponent},
                    {path: 'login', component: OtherPageComponent},
                ], withComponentInputBinding()),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                provideTranslateService(),
                provideMockStore(),
                {provide: ENV, useValue: environment},
                {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
                AuthTokenStorageService,
            ],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        http = TestBed.inject(HttpTestingController);
        router = TestBed.inject(Router);
    });

    afterEach(() => {
        http.verify();
    });

    describe('what it shows of a book', () => {
        it('QA-020 asks for the book of the address and shows all that is known of it', async () => {
            const request = await open();
            expect(request.request.url).toBe(`${API}/7`);
            expect(request.request.method).toBe('GET');
            request.flush(FULL);
            await settle();

            expect(text('h1')).toBe('Cien años de soledad');
            expect(text('.book__author')).toBe('Gabriel García Márquez');
            expect(mark().textContent!.trim()).toBe('1 de 4 disponibles');
            expect(mark().classList).not.toContain('catalog__copies--none');
            expect(facts()).toEqual([
                [sp.PAGES.CATALOG.COL.CATEGORY, sp.PAGES.LANDING.CATEGORY.NOVEL],
                [sp.PAGES.CATALOG.COL.YEAR, '1967'],
                [sp.PAGES.CATALOG.COL.ISBN, '978-84-0000-007-0'],
                [texts.PUBLISHER, 'Editorial de prueba'],
                [texts.LANGUAGE_LABEL, 'Español'],
            ]);
            expect(text('.book__description p')).toBe('La familia Buendía.');
            expect(textsOf('h2')).toEqual([texts.DESCRIPTION, sp.PAGES.CATALOG.COL.COPIES]);
            // no number of the book, no codes
            expect(page().textContent).not.toMatch(/AVAILABLE|BORROWED|RESERVED|REPAIR|WRITTEN_OFF|GOOD|DAMAGED|NOVEL/);
        });

        it('QA-020 names its table and writes each state and condition in words', async () => {
            await show();

            const table = page().querySelector('table')!;
            expect(page().querySelector(`#${table.getAttribute('aria-labelledby')}`)!.textContent!.trim())
                .toBe(sp.PAGES.CATALOG.COL.COPIES);
            expect(textsOf('thead th[scope="col"]')).toEqual(Object.values(texts.COL));
            expect(rows()).toEqual([
                ['INV-2026-0001', 'Disponible', 'Bueno'],
                ['INV-2026-0002', 'Prestado', 'Aceptable'],
                ['INV-2026-0003', 'Reservado', 'Dañado'],
                ['INV-2026-0004', 'En reparación', 'Bueno'],
                ['INV-2026-0005', 'Dado de baja', 'Dañado'],
            ]);
            // each state has a look of its own
            expect(all('tbody .catalog__copies').map((state) => state.className)).toEqual(
                ['available', 'borrowed', 'reserved', 'repair', 'written_off']
                    .map((state) => `catalog__copies book__status--${state}`));
        });

        it('QA-020 follows the language', async () => {
            await show();

            translate.use('en');
            await settle();

            expect(back().textContent!.trim()).toBe(en.PAGES.BOOK.BACK);
            expect(mark().textContent!.trim()).toBe('1 of 4 available');
            expect(facts()).toContainEqual([en.PAGES.BOOK.LANGUAGE_LABEL, 'Spanish']);
            expect(facts()).toContainEqual([en.PAGES.CATALOG.COL.CATEGORY, en.PAGES.LANDING.CATEGORY.NOVEL]);
            expect(textsOf('thead th')).toEqual(Object.values(en.PAGES.BOOK.COL));
            expect(rows().map((row) => row[1]))
                .toEqual(['Available', 'On loan', 'Reserved', 'In repair', 'Written off']);
            expect(rows().map((row) => row[2])).toEqual(['Good', 'Fair', 'Damaged', 'Good', 'Damaged']);
        });

        it('QA-020 leaves out what is unknown, together with its label', async () => {
            await show(bookDetails(7, {
                category: null, year: null, isbn: null, publisher: null, language: null, description: null,
            }));

            expect(page().querySelector('dl')).toBeNull();
            expect(page().querySelector('.book__description')).toBeNull();
            expect(page().textContent).not.toContain('null');
        });

        it('QA-020 shows only the known facts, and an unknown language as it came', async () => {
            await show(bookDetails(7, {category: null, isbn: null, publisher: null, language: 'FR'}));

            expect(facts()).toEqual([
                [sp.PAGES.CATALOG.COL.YEAR, '1907'],
                [texts.LANGUAGE_LABEL, 'FR'],
            ]);
        });

        it('QA-020 says that there are no copies, with a warm "0 de 0"', async () => {
            await show(bookDetails(7, {totalCopies: 0, availableCopies: 0, copies: []}));

            expect(mark().textContent!.trim()).toBe('0 de 0 disponibles');
            expect(mark().classList).toContain('catalog__copies--none');
            expect(page().querySelector('table')).toBeNull();
            expect(text('.book__copies .catalog__message p')).toBe(texts.NO_COPIES);
        });
    });

    describe('its states', () => {
        it('QA-021 shows grey bars and a working way back while the book loads', async () => {
            const request = await open('/catalog/7?q=garcia');

            expect(all('.catalog__bar').length).toBeGreaterThan(0);
            expect(text('[role="status"]')).toBe(texts.LOADING);
            expect(back().textContent!.trim()).toBe(texts.BACK);
            expect(back().getAttribute('href')).toBe('/catalog?q=garcia');

            request.flush(FULL);
            await settle();
            expect(page().querySelector('.catalog__bar')).toBeNull();
            expect(text('[role="status"]')).toBe('');
        });

        it.each([
            ['/catalog/7', '/catalog'],
            ['/catalog/7?q=garc%C3%ADa&category=NOVEL&available=true&page=2',
                '/catalog?q=garc%C3%ADa&category=NOVEL&available=true&page=2'],
        ])('QA-022 goes back from %s to %s', async (url, address) => {
            await show(FULL, url);

            expect(back().getAttribute('href')).toBe(address);
            back().click();
            await settle();
            expect(router.url).toBe(address);
        });

        it.each([400, 404])('QA-021 says that there is no book after %i, with nothing to retry', async (status) => {
            await fail(await open(), status);

            expect(text('h1')).toBe(texts.NOT_FOUND);
            // announced by the live region, which is for screen readers only
            expect(textsOf('[role="status"]')).toEqual([texts.NOT_FOUND]);
            expect(page().querySelector('[role="status"]')!.classList).toContain('sr-only');
            expect(retryButton()).toBeNull();
            expect(page().querySelector('.catalog__bar, table, [role="alert"]')).toBeNull();
            expect(back().getAttribute('href')).toBe('/catalog');
        });

        it('QA-021 announces a missing book in the region that said it was loading', async () => {
            const request = await open();
            const region = page().querySelector('[role="status"]')!;
            expect(region.textContent!.trim()).toBe(texts.LOADING);

            await fail(request, 404);

            expect(page().querySelector('[role="status"]')).toBe(region);
            expect(region.textContent!.trim()).toBe(texts.NOT_FOUND);
        });

        it.each(['abc', '1.5', '-1', '99999999999999999999'])(
            'QA-021 asks no server for the number "%s"', async (number) => {
                harness = await RouterTestingHarness.create();
                await go(`/catalog/${number}`);

                http.expectNone((request) => request.url.startsWith(API));
                expect(text('h1')).toBe(texts.NOT_FOUND);
                expect(text('[role="status"]')).toBe(texts.NOT_FOUND);
                expect(retryButton()).toBeNull();
                expect(back()).not.toBeNull();
            });

        it.each([
            ['an error of the server', 500],
            ['no connection', 0],
        ])('QA-021 offers to retry after %s, and moves the focus to the way back', async (_, status) => {
            await fail(await open(), status);

            expect(text('[role="alert"] p')).toBe(texts.ERROR);
            expect(retryButton()!.textContent!.trim()).toBe(sp.PAGES.CATALOG.RETRY);
            expect(page().querySelector('.catalog__bar, table')).toBeNull();

            retryButton()!.click();
            await settle();
            expect(document.activeElement).toBe(back());
            expect(page().querySelector('[role="alert"]')).toBeNull();
            expect(all('.catalog__bar').length).toBeGreaterThan(0);

            http.expectOne(`${API}/7`).flush(FULL);
            await settle();
            expect(text('h1')).toBe('Cien años de soledad');
        });

        it('QA-021 goes to the sign-in page when the token is refused', async () => {
            localStorage.setItem('access_token', validToken());

            await fail(await open(), 401);

            expect(router.url).toBe('/login');
            expect(localStorage.getItem('access_token')).toBeNull();
        });

        it('QA-021 loads the next book when the number in the address changes', async () => {
            await show();

            await go('/catalog/8');

            expect(all('.catalog__bar').length).toBeGreaterThan(0);
            http.expectOne(`${API}/8`).flush(bookDetails(8, {title: 'Otro'}));
            await settle();
            expect(text('h1')).toBe('Otro');
        });
    });
});
