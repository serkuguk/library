import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {loginSuccess} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {User} from '@core/models/backend/user';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {book, bookPage, books} from '../../testing/books';
import {myLoan, myLoans, myReady, myReservation, myReservations} from '../../testing/my-library';
import {ADMIN, LIBRARIAN, READER, STRANGER} from '../../testing/users';
import {MyLoans, MyReservations} from '@pages/my-library/my-library.api';
import {PageResponse} from '@shared/api/page';
import {BookSummary} from './catalog.api';
import {CatalogComponent} from './catalog.component';
import {FROM_HEADER_SEARCH} from './catalog.navigation';

const API = `${environment.server_url}/books`;
const ME = `${environment.server_url}/me`;
const FIRST = {page: '1', size: '10'};
const texts = sp.PAGES.CATALOG;

/** In the order of the server, which is not the one of the titles. */
const SERVER_BOOKS: BookSummary[] = [
    book(7, {
        title: 'El Aleph', author: 'Jorge Luis Borges', category: 'FANTASY', year: 1949,
        isbn: '978-84-9999-010-1', totalCopies: 5, availableCopies: 3,
    }),
    book(3, {title: 'Ángel', totalCopies: 2, availableCopies: 0}),
    book(5, {title: 'Zorro', category: 'CLASSICS', totalCopies: 0, availableCopies: 0}),
];

@Component({template: ''})
class OtherPageComponent {}

describe('CatalogComponent', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let translate: TranslateService;
    let gate: Promise<boolean>;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const rows = (): HTMLElement[] => Array.from(page().querySelectorAll('tbody tr'));
    const titles = (): string[] => rows().map((row) => row.querySelector('.catalog__book')!.textContent!.trim());
    const cells = (row: number): string[] => Array.from(rows()[row].querySelectorAll('td'))
        .map((td) => td.textContent!.trim());
    const headings = (): string[] => Array.from(page().querySelectorAll<HTMLElement>('thead th'))
        .filter((th) => !th.hidden)
        .map((th) => th.textContent!.trim());
    const count = (): string => page().querySelector('.catalog__count')!.textContent!.trim();
    const announced = (): string => page().querySelector('[role="status"]')!.textContent!.trim();
    const found = (number: number): string => texts.FOUND.replace('{{count}}', String(number));
    const search = (): HTMLInputElement => page().querySelector('.catalog__search input')!;
    // hidden, not removed, while there is nothing to clear: the fields must not move
    const clearLink = (): HTMLButtonElement | null => page().querySelector('.catalog__clear:not(.catalog__clear--hidden)');
    const panelButton = (): HTMLButtonElement | null => page().querySelector('.record__message button');
    const message = (): string => page().querySelector('.record__message p')!.textContent!.trim();
    const isStale = (): boolean => !!page().querySelector('.record__table--stale');
    const address = (): Record<string, string> => router.parseUrl(router.url).queryParams as Record<string, string>;
    const pageButton = (number: number): HTMLButtonElement => Array
        .from(page().querySelectorAll<HTMLButtonElement>('.p-paginator-page'))
        .find((button) => button.textContent!.trim() === String(number))!;
    const shownPage = (): string => page().querySelector('.p-paginator-page-selected')!.textContent!.trim();

    const params = (request: TestRequest): Record<string, string> => Object.fromEntries(
        request.request.params.keys().map((key) => [key, request.request.params.get(key)!]));
    const isBooks = ({url}: {url: string}): boolean => url === API;

    // the clock is the test's, so that the pause after typing is measured and not waited for
    async function settle(): Promise<void> {
        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    async function pause(milliseconds: number): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);
        await settle();
    }

    async function go(url: string, info?: unknown): Promise<void> {
        const done = router.navigateByUrl(url, {info});
        await settle();
        await done;
        await settle();
    }

    async function answer(list: PageResponse<BookSummary> = bookPage(SERVER_BOOKS)): Promise<Record<string, string>> {
        const request = http.expectOne(isBooks);
        request.flush(list);
        await settle();

        return params(request);
    }

    async function open(url = '/catalog', list?: PageResponse<BookSummary>): Promise<Record<string, string>> {
        harness = await RouterTestingHarness.create();
        await go(url);

        return answer(list);
    }

    async function type(text: string): Promise<void> {
        search().value = text;
        search().dispatchEvent(new Event('input'));
        await settle();
    }

    async function choose(list: '.catalog__category' | '.catalog__availability', label: string): Promise<void> {
        page().querySelector<HTMLElement>(`${list} .p-select`)!.click();
        await pause(20);
        Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
            .find((option) => option.textContent!.trim() === label)!.click();
        await pause(20);
    }

    async function press(button: HTMLElement): Promise<void> {
        button.click();
        await settle();
    }

    /** jsdom has no media queries; the lists of springest ask for them when they open. */
    function screen(isPhone: boolean): void {
        window.matchMedia = (query: string) => ({
            matches: isPhone && query === '(max-width: 768px)',
            media: query,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
        }) as unknown as MediaQueryList;
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        screen(false);
        Element.prototype.scrollIntoView = jest.fn();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    {path: 'catalog', component: CatalogComponent},
                    {path: 'catalog/:id', component: OtherPageComponent},
                    {path: 'other', component: OtherPageComponent},
                    // a page that takes a while to open
                    {path: 'slow', component: OtherPageComponent, canActivate: [() => gate]},
                ], withComponentInputBinding()),
                provideHttpClient(),
                provideHttpClientTesting(),
                provideStore(),
                provideState(loginFeature),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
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
        jest.useRealTimers();
    });

    describe('the list of the server', () => {
        it('QA-017 asks for the first page and shows its rows in the order they came', async () => {
            const sent = await open('/catalog', bookPage(SERVER_BOOKS, 3));

            expect(sent).toEqual(FIRST);
            expect(titles()).toEqual(['El Aleph', 'Ángel', 'Zorro']);
            expect(count()).toBe(found(3));
            expect(announced()).toBe(found(3));
            expect(headings()).toEqual(Object.values(texts.COL));
            expect(page().querySelector('caption')!.textContent!.trim()).toBe(texts.TITLE);
            expect(cells(0)[0]).toContain('El Aleph');
            expect(cells(0)[0]).toContain('Jorge Luis Borges');
            expect(cells(0).slice(1)).toEqual(
                [sp.PAGES.LANDING.CATEGORY.FANTASY, '1949', '978-84-9999-010-1', '3 de 5 disponibles']);
            expect(rows().map((row) => !!row.querySelector('.record__mark--none'))).toEqual([false, true, true]);
            expect(cells(2)[4]).toBe('0 de 0 disponibles');
        });

        it('QA-017 leads from each title to its book, and no heading can be pressed', async () => {
            await open();

            expect(rows().map((row) => row.querySelector('a')!.getAttribute('href')))
                .toEqual(['/catalog/7', '/catalog/3', '/catalog/5']);
            expect(page().querySelector('thead button, thead a, thead [tabindex], thead [aria-sort], p-sorticon'))
                .toBeNull();
        });

        it('QA-017 has pages only past ten books, and asks the server for each', async () => {
            await open('/catalog', bookPage(books(10), 10));
            expect(page().querySelector('.p-paginator')).toBeNull();

            await go('/catalog?q=libro');
            await answer(bookPage(books(10), 23));
            expect(shownPage()).toBe('1');

            await press(pageButton(2));
            expect(address()).toEqual({q: 'libro', page: '2'});
            expect(shownPage()).toBe('2');
            // the rows of the first page stay until the second one comes
            expect(rows()).toHaveLength(10);
            expect(isStale()).toBe(true);

            expect(await answer(bookPage(books(10, 11), 23, 2))).toEqual({q: 'libro', page: '2', size: '10'});
            expect(titles()[0]).toBe('Libro 11');
            expect(shownPage()).toBe('2');
            expect(isStale()).toBe(false);

            await press(pageButton(1));
            expect(address()).toEqual({q: 'libro'});
            await answer(bookPage(books(10), 23));
            expect(shownPage()).toBe('1');
        });

        it('QA-017 marks the page of the rows when a pressed page is left before its answer', async () => {
            await open('/catalog', bookPage(books(10), 23));

            await press(pageButton(2));
            const second = http.expectOne(isBooks);
            // the link of the menu, while the answer is on its way
            await go('/catalog');
            expect(second.cancelled).toBe(true);
            await answer(bookPage(books(10), 23));

            expect(titles()[0]).toBe('Libro 1');
            expect(shownPage()).toBe('1');
        });

        it('QA-017 sends only the filters that are set', async () => {
            await open();

            await choose('.catalog__category', sp.PAGES.LANDING.CATEGORY.FANTASY);
            expect(await answer()).toEqual({...FIRST, category: 'FANTASY'});

            await choose('.catalog__availability', texts.AVAILABILITY_NONE);
            expect(await answer()).toEqual({...FIRST, category: 'FANTASY', available: 'false'});

            await choose('.catalog__availability', texts.AVAILABILITY_FREE);
            expect(await answer()).toEqual({...FIRST, category: 'FANTASY', available: 'true'});

            await type('borges');
            await pause(300);
            expect(await answer()).toEqual({...FIRST, q: 'borges', category: 'FANTASY', available: 'true'});

            await choose('.catalog__category', texts.ALL_CATEGORIES);
            await answer();
            await choose('.catalog__availability', texts.AVAILABILITY_ALL);
            expect(await answer()).toEqual({...FIRST, q: 'borges'});
            expect(address()).toEqual({q: 'borges'});
        });

        it('QA-017 leaves the cells of unknown data empty', async () => {
            await open('/catalog', bookPage([book(1, {category: null, year: null, isbn: null})]));

            expect(cells(0).slice(1)).toEqual(['', '', '', '1 de 2 disponibles']);
            expect(page().textContent).not.toContain('null');
        });

        it('QA-017 keeps only the book and its copies on a phone, with the short count', async () => {
            screen(true);
            await open();

            expect(headings()).toEqual([texts.COL.BOOK, texts.COL.COPIES]);
            expect(Array.from(rows()[0].querySelectorAll<HTMLElement>('td')).filter((td) => !td.hidden))
                .toHaveLength(2);
            expect(rows()[0].querySelector('.record__mark')!.textContent!.trim()).toBe('3 de 5');
        });

        it('QA-017 drops the ISBN, then the year, then the category as the page gets narrower', async () => {
            let resize: (width: number) => void = () => {};
            window.ResizeObserver = class {
                constructor(callback: ResizeObserverCallback) {
                    resize = (width) => callback([{contentRect: {width}}] as unknown as ResizeObserverEntry[],
                        this as unknown as ResizeObserver);
                }
                observe(): void {}
                unobserve(): void {}
                disconnect(): void {}
            };
            await open();

            const {BOOK, CATEGORY, YEAR, ISBN, COPIES} = texts.COL;
            for (const [width, columns] of [
                [800, [BOOK, CATEGORY, YEAR, ISBN, COPIES]],
                [799, [BOOK, CATEGORY, YEAR, COPIES]],
                [620, [BOOK, CATEGORY, YEAR, COPIES]],
                [619, [BOOK, CATEGORY, COPIES]],
                [520, [BOOK, CATEGORY, COPIES]],
                [519, [BOOK, COPIES]],
                [960, [BOOK, CATEGORY, YEAR, ISBN, COPIES]],
            ] as [number, string[]][]) {
                resize(width);
                await settle();
                expect(headings()).toEqual(columns);
            }
            delete (window as {ResizeObserver?: unknown}).ResizeObserver;
        });

        it('QA-017 follows the language', async () => {
            await open('/catalog?q=aleph');

            translate.use('en');
            await settle();

            expect(page().querySelector('h1')!.textContent!.trim()).toBe(en.PAGES.CATALOG.TITLE);
            expect(count()).toBe(en.PAGES.CATALOG.FOUND.replace('{{count}}', '3'));
            expect(rows()[0].textContent).toContain(en.PAGES.LANDING.CATEGORY.FANTASY);
            expect(rows()[0].textContent).toContain('3 of 5 available');
            expect(search().getAttribute('placeholder')).toBe(en.PAGES.CATALOG.SEARCH);
            expect(page().querySelectorAll('app-basic-select')[0].querySelector('[role="combobox"]')!
                .getAttribute('aria-label')).toBe(en.PAGES.CATALOG.CATEGORY);
        });
    });

    describe('the address and the typing', () => {
        it('QA-018 asks once, 300 ms after the last character, and keeps the spaces', async () => {
            await open();

            await type('c');
            await pause(200);
            await type('cien ');
            await pause(290);
            http.expectNone(isBooks);
            expect(address()).toEqual({});

            await pause(10);
            const request = http.expectOne(isBooks);
            expect(params(request)).toEqual({...FIRST, q: 'cien '});
            expect(address()).toEqual({q: 'cien '});

            // typed while the answer is on its way
            await type('cien a');
            request.flush(bookPage(SERVER_BOOKS));
            await settle();
            expect(search().value).toBe('cien a');

            await pause(300);
            expect(await answer()).toEqual({...FIRST, q: 'cien a'});
            expect(search().value).toBe('cien a');
        });

        it('QA-018 takes the typed text at once with a filter, and asks only once', async () => {
            await open();

            await type('a');
            await choose('.catalog__category', sp.PAGES.LANDING.CATEGORY.NOVEL);
            expect(await answer()).toEqual({...FIRST, q: 'a', category: 'NOVEL'});

            await pause(500);
            http.expectNone(isBooks);
        });

        it('QA-018 drops the typed text with "Limpiar", and nothing comes later', async () => {
            await open('/catalog?q=borges');

            await type('borges x');
            await press(clearLink()!);
            expect(await answer()).toEqual(FIRST);

            await pause(500);
            http.expectNone(isBooks);
            expect(address()).toEqual({});
            expect(search().value).toBe('');
            expect(clearLink()).toBeNull();
            expect(document.activeElement).toBe(search());

            // nothing in the address yet: the same address, and still nothing later
            await type('ab');
            await press(clearLink()!);
            await pause(500);
            http.expectNone(isBooks);
            expect(search().value).toBe('');
        });

        it('QA-018 lets "back" and the links change the field, over what was being typed', async () => {
            await open('/catalog?q=borges');
            expect(search().value).toBe('borges');

            await type('borges x');
            await go('/catalog?q=garcia');
            expect(search().value).toBe('garcia');
            expect(await answer()).toEqual({...FIRST, q: 'garcia'});

            await go('/catalog?q=aleph', FROM_HEADER_SEARCH);
            expect(search().value).toBe('aleph');
            await answer();

            await type('aleph x');
            await go('/catalog?category=NOVEL');
            expect(search().value).toBe('');
            await answer();

            await pause(500);
            http.expectNone(isBooks);
            expect(address()).toEqual({category: 'NOVEL'});
        });

        it('QA-018 reads an old link without a page as the first one', async () => {
            const sent = await open('/catalog?q=garc%C3%ADa&category=NOVEL&available=true');

            expect(sent).toEqual({...FIRST, q: 'garcía', category: 'NOVEL', available: 'true'});
            expect(search().value).toBe('garcía');
            expect(page().querySelector('.catalog__category .p-select-label')!.textContent!.trim())
                .toBe(sp.PAGES.LANDING.CATEGORY.NOVEL);
            expect(page().querySelector('.catalog__availability .p-select-label')!.textContent!.trim())
                .toBe(texts.AVAILABILITY_FREE);
        });

        it('QA-018 does not come back after the screen is left during the pause', async () => {
            await open();

            await type('ab');
            await go('/other');
            await pause(1000);

            expect(router.url).toBe('/other');
            http.expectNone(isBooks);
        });

        it('QA-018 does not stop the way out when a page to correct arrives during it', async () => {
            let openSlowPage: (open: boolean) => void = () => {};
            gate = new Promise((resolve) => openSlowPage = resolve);
            harness = await RouterTestingHarness.create();
            await go('/catalog?page=99');
            const request = http.expectOne(isBooks);

            const leaving = router.navigateByUrl('/slow');
            await settle();
            request.flush(bookPage(books(3, 21), 23, 3));
            await settle();
            openSlowPage(true);
            await settle();

            expect(await leaving).toBe(true);
            expect(router.url).toBe('/slow');
        });

        it('QA-018 keeps a late answer to an older request from replacing a newer one', async () => {
            await open();

            await type('a');
            await pause(300);
            const older = http.expectOne(isBooks);
            await type('ab');
            await pause(300);

            expect(older.cancelled).toBe(true);
            await answer(bookPage([book(9, {title: 'Newer'})]));
            expect(titles()).toEqual(['Newer']);
        });

        it('QA-018 starts a new search or filter on the first page', async () => {
            await open('/catalog?page=2', bookPage(books(10, 11), 23, 2));

            await choose('.catalog__availability', texts.AVAILABILITY_FREE);
            expect(address()).toEqual({available: 'true'});
            expect(await answer(bookPage(books(10), 23))).toEqual({...FIRST, available: 'true'});

            await press(pageButton(2));
            await answer(bookPage(books(10, 11), 23, 2));
            await type('a');
            await pause(300);
            expect(address()).toEqual({q: 'a', available: 'true'});
            await answer(bookPage(books(10), 23));
            expect(shownPage()).toBe('1');

            // another page pressed before the pause ends: what is typed is a new search
            await type('ab');
            await press(pageButton(2));
            expect(await answer(bookPage(books(10), 23))).toEqual({...FIRST, q: 'ab', available: 'true'});
            expect(shownPage()).toBe('1');
        });

        it('QA-018 puts the page the server gave into the address, and nothing else', async () => {
            harness = await RouterTestingHarness.create();
            await go('/catalog?q=a&page=99');
            const request = http.expectOne(isBooks);
            expect(params(request)).toEqual({q: 'a', page: '99', size: '10'});

            await type('abc');
            request.flush(bookPage(books(3, 21), 23, 3));
            await settle();

            expect(address()).toEqual({q: 'a', page: '3'});
            expect(search().value).toBe('abc');
            await answer(bookPage(books(3, 21), 23, 3));
            expect(shownPage()).toBe('3');

            await pause(300);
            expect(address()).toEqual({q: 'abc'});
            await answer();
        });

        it('QA-018 takes the page out of the address when nothing is found', async () => {
            await open('/catalog?q=zzz&page=4', bookPage([], 0, 1));

            expect(address()).toEqual({q: 'zzz'});
            await answer(bookPage([]));
        });

        it('QA-018 gives the link of a book the search, the filters and the page it was opened from', async () => {
            const link = () => rows()[0].querySelector('a')!.getAttribute('href');

            await open('/catalog?q=a&category=NOVEL&available=true&page=2', bookPage(books(10, 11), 23, 2));
            expect(link()).toBe('/catalog/11?q=a&category=NOVEL&available=true&page=2');

            // typed, not yet in the address: a new search, on its first page
            await type('ab ');
            expect(link()).toBe('/catalog/11?q=ab%20&category=NOVEL&available=true');
            expect(address()['q']).toBe('a');

            await pause(300);
            await answer(bookPage(books(10), 23));
            expect(link()).toBe('/catalog/1?q=ab%20&category=NOVEL&available=true');
        });

        it('QA-018 does not come back after a book is opened during the pause', async () => {
            await open();

            await type('ab');
            rows()[0].querySelector('a')!.click();
            await pause(1000);

            expect(router.url).toBe('/catalog/7?q=ab');
            http.expectNone(isBooks);
        });

        it('QA-018 replaces the history entry with every change', async () => {
            await open('/catalog', bookPage(books(10), 23));
            const navigate = jest.spyOn(router, 'navigate');

            await type('a');
            await pause(300);
            await answer(bookPage(books(10), 23));
            await press(pageButton(2));
            await answer(bookPage(books(10, 11), 23, 2));
            await choose('.catalog__availability', texts.AVAILABILITY_FREE);
            await answer(bookPage(books(10), 23));
            await press(clearLink()!);
            await answer(bookPage(books(10), 23));

            expect(navigate).toHaveBeenCalledTimes(4);
            navigate.mock.calls.forEach(([, extras]) => expect(extras!.replaceUrl).toBe(true));
        });
    });

    describe('its states', () => {
        it('QA-019 shows grey bars while the first answer is on its way', async () => {
            harness = await RouterTestingHarness.create();
            await go('/catalog');
            const request = http.expectOne(isBooks);

            expect(page().querySelectorAll('.record__bar').length).toBeGreaterThan(0);
            expect(page().querySelector('table')).toBeNull();
            expect(search()).not.toBeNull();
            expect(page().querySelectorAll('app-basic-select')).toHaveLength(2);
            expect(announced()).toBe(texts.LOADING);
            expect(count()).toBe('');

            request.flush(bookPage(SERVER_BOOKS));
            await settle();
            expect(page().querySelector('.record__bar')).toBeNull();
        });

        it('QA-019 keeps the rows, paler, while the next answer is on its way', async () => {
            await open();

            await go('/catalog?q=borges');

            expect(titles()).toEqual(['El Aleph', 'Ángel', 'Zorro']);
            expect(isStale()).toBe(true);
            expect(page().querySelector('.record__bar')).toBeNull();
            expect(count()).toBe(found(3));
            expect(announced()).toBe(texts.LOADING);

            await answer(bookPage([SERVER_BOOKS[0]]));
            expect(titles()).toEqual(['El Aleph']);
            expect(isStale()).toBe(false);
            expect(announced()).toBe(found(1));
        });

        it('QA-019 explains an empty result and offers to clear the filters', async () => {
            await open('/catalog?q=zzz', bookPage([]));

            expect(message()).toBe(texts.EMPTY);
            expect(page().querySelector('table')).toBeNull();
            expect(count()).toBe(found(0));
            expect(panelButton()!.textContent!.trim()).toBe(texts.CLEAR);

            await press(panelButton()!);

            expect(await answer()).toEqual(FIRST);
            expect(rows()).toHaveLength(3);
            expect(address()).toEqual({});
            expect(search().value).toBe('');
        });

        it('QA-019 says that the catalogue is still empty, with nothing to press', async () => {
            await open('/catalog', bookPage([]));

            expect(message()).toBe(texts.NO_BOOKS);
            expect(panelButton()).toBeNull();
        });

        it.each([
            ['an error of the server', (request: TestRequest) =>
                request.flush('', {status: 500, statusText: 'Server Error'})],
            ['no connection', (request: TestRequest) => request.error(new ProgressEvent('error'))],
        ])('QA-019 offers to retry after %s', async (_, fail) => {
            await open();
            await go('/catalog?q=borges');

            fail(http.expectOne(isBooks));
            await settle();

            expect(page().querySelector('[role="alert"]')!.textContent).toContain(texts.ERROR);
            expect(page().querySelector('.record__bar, table')).toBeNull();
            expect(search().value).toBe('borges');
            expect(page().querySelectorAll('app-basic-select')).toHaveLength(2);
            expect(count()).toBe('');
            expect(announced()).toBe('');
            expect(panelButton()!.textContent!.trim()).toBe(texts.RETRY);

            await press(panelButton()!);
            expect(page().querySelector('.record__bar')).not.toBeNull();
            expect(page().querySelector('[role="alert"]')).toBeNull();
            expect(document.activeElement).toBe(search());

            expect(await answer()).toEqual({...FIRST, q: 'borges'});
            expect(rows()).toHaveLength(3);
        });
    });

    it.each([
        'category=NOPE', 'category=novel', 'available=maybe', 'page=0', 'page=-2', 'page=abc', 'page=1.5',
        'page=2147483648', 'q=&category=&available=&page=',
    ])('QA-033 counts "%s" in the address as not set', async (query) => {
        const sent = await open(`/catalog?${query}`);

        expect(sent).toEqual(FIRST);
        expect(rows()).toHaveLength(3);
        expect(page().querySelector('[role="alert"]')).toBeNull();
        expect(clearLink()).toBeNull();
    });

    it('QA-033 sends the highest page number the server accepts', async () => {
        const sent = await open('/catalog?page=2147483647', bookPage(SERVER_BOOKS, 3, 1));

        expect(sent).toEqual({...FIRST, page: '2147483647'});
        expect(address()).toEqual({});
        await answer();
    });

    describe('the way to a new book', () => {
        const add = (): HTMLAnchorElement | null => page().querySelector('a[href^="/catalog/new"]');

        async function signIn(user: User): Promise<void> {
            TestBed.inject(Store).dispatch(loginSuccess({user}));
            await settle();
        }

        it.each([ADMIN, LIBRARIAN])('QA-033 is offered to $role under the title of the page', async (user) => {
            await open();
            await signIn(user);

            expect(add()!.textContent!.trim()).toBe(texts.ADD);
            expect(add()!.getAttribute('href')).toBe('/catalog/new');
            expect(add()!.parentElement!.querySelector('h1')!.textContent!.trim()).toBe(texts.TITLE);
        });

        it('QA-033 is not offered to READER, whose own lists are read', async () => {
            await open();
            await signIn(READER);
            http.expectOne({method: 'GET', url: `${ME}/loans`}).flush(myLoans());
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations());
            await settle();

            expect(add()).toBeNull();
        });

        it('QA-033 is not offered to a user with a role this version does not know', async () => {
            await open();
            await signIn(STRANGER);

            expect(add()).toBeNull();
        });

        it('QA-033 is not offered while the role is unknown', async () => {
            await open();

            expect(add()).toBeNull();
        });

        it('QA-028 keeps the search, the filters and the page for the way back from the form', async () => {
            await open('/catalog?q=borges&category=NOVEL&available=true&page=2', bookPage(books(1, 11), 11, 2));
            await signIn(LIBRARIAN);

            expect(add()!.getAttribute('href')).toBe('/catalog/new?q=borges&category=NOVEL&available=true&page=2');
        });
    });

    describe('what a reader has of the books', () => {
        const [aleph, angel] = SERVER_BOOKS;
        const rayuela = book(8, {title: 'Rayuela', author: 'Julio Cortázar'});
        const paramo = book(9, {title: 'Pedro Páramo', author: 'Juan Rulfo'});
        const LISTED = [...SERVER_BOOKS, rayuela, paramo];
        const words = sp.PAGES.MY_LIBRARY;
        const mine = (item: BookSummary) => ({id: item.id, title: item.title, author: item.author});
        /** El Aleph is at home, Ángel waits in the line in the second place, Pedro Páramo is set aside. */
        const LISTS = {
            loans: myLoans(0, {loans: [myLoan(1, {book: mine(aleph)})]}),
            reservations: myReservations([
                myReservation(2, {book: mine(angel), queuePlace: 2}),
                myReady(3, {book: mine(paramo)}),
            ]),
        };

        const isMe = ({url}: {url: string}): boolean => url.startsWith(ME);
        const states = (): (string | undefined)[] => rows()
            .map((row) => row.querySelector<HTMLElement>('app-reserve-block .block')?.dataset['state']);
        const reserveButton = (id: number): HTMLButtonElement | null =>
            page().querySelector(`[data-write="reserve-${id}"] button`);
        const strip = (): HTMLElement | null => page().querySelector('.live[role="status"] .strip');
        const ban = (): HTMLElement[] => Array.from(page().querySelectorAll('.strip--ban'));
        const plain = (value: string): string => value.replace(/[\s⁠]+/g, ' ').trim();
        /** What a block says, its parts told one after the other. */
        const said = (row: number): string => Array.from(rows()[row].querySelectorAll('app-reserve-block .block > *'))
            .map((part) => plain(part.textContent!))
            .filter(Boolean)
            .join(' ');

        async function signIn(user: User): Promise<void> {
            TestBed.inject(Store).dispatch(loginSuccess({user}));
            await settle();
        }

        /** The catalog of a signed-in user, the books answered; a reader's lists are not yet. */
        async function openAs(user: User, list = LISTED): Promise<void> {
            await open('/catalog', bookPage(list));
            await signIn(user);
        }

        async function answerMine(lists: {loans: MyLoans; reservations: MyReservations} = LISTS): Promise<void> {
            http.expectOne({method: 'GET', url: `${ME}/loans`}).flush(lists.loans);
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(lists.reservations);
            await settle();
        }

        async function reserve(item: BookSummary): Promise<void> {
            await press(reserveButton(item.id)!);
            http.expectOne({method: 'POST', url: `${ME}/reservations`})
                .flush(myReservation(20, {book: mine(item), queuePlace: 1}));
            await settle();
        }

        it('QA-056 shows the column of reservations and what a reader has of each book', async () => {
            await openAs(READER);
            await answerMine();

            expect(headings()).toEqual([...Object.values(texts.COL), texts.RESERVE_COLUMN]);
            expect(states()).toEqual(['held', 'queue', 'none', 'reserve', 'ready']);
            expect(said(0)).toBe(`${words.BLOCK.HELD} ${words.BLOCK.UNTIL.replace('{{date}}', '9 ene 2027')}`);
            expect(said(1)).toBe(`${words.BLOCK.QUEUE} ${words.BLOCK.QUEUE_PLACE.replace('{{place}}', '2')}`);
            expect(cells(2).at(-1)).toBe('');
            expect(cells(3).at(-1)).toContain(words.BLOCK.RESERVE);
            expect(cells(4).at(-1)).toContain(words.BLOCK.READY);
            expect(reserveButton(8)).not.toBeNull();
            expect(reserveButton(7)).toBeNull();
            expect(reserveButton(9)).toBeNull();
            expect(ban()).toHaveLength(0);
        });

        it('QA-056 offers nothing to press while the lists of the reader are on their way', async () => {
            await openAs(READER);

            expect(states()).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
            expect(page().querySelector('[data-write]')).toBeNull();
            await answerMine();
        });

        it('QA-056 puts the state under the author on a page too narrow for its column', async () => {
            screen(true);
            await openAs(READER);
            await answerMine();

            expect(headings()).toEqual([texts.COL.BOOK, texts.COL.COPIES]);
            expect(rows().map((row) => row.querySelector('.catalog__reserve .block')?.getAttribute('data-state')))
                .toEqual(['held', 'queue', 'none', 'reserve', 'ready']);
        });

        it.each([
            ['reader-overdue', 'RESTRICTED', 'READER_OVERDUE'],
            ['reservation-limit', 'LIMIT', 'RESERVATION_LIMIT'],
        ] as const)('QA-056 tells once, above the list, why a reader cannot reserve (%s), and offers no button',
            async (refusal, key, why) => {
                await openAs(READER);
                await answerMine({loans: myLoans(), reservations: myReservations([], {refusal})});

                expect(ban()).toHaveLength(1);
                expect(plain(ban()[0].querySelector('p')!.textContent!))
                    .toBe(words.BAN[key].replace('{{reason}}', words.WHY[why]));
                expect(ban()[0].querySelector('a')!.getAttribute('href')).toBe('/my-library');
                expect(page().querySelector('.catalog__filters')!.nextElementSibling!.contains(ban()[0])).toBe(true);
                expect(states()).toEqual(['banned', 'banned', 'banned', 'banned', 'banned']);
                expect(page().querySelector('[data-write]')).toBeNull();
                expect(page().querySelector('app-reserve-block button')).toBeNull();
            });

        it.each([LIBRARIAN, ADMIN, STRANGER])('QA-056 leaves the list as it was for $role: no column, no strip, no request',
            async (user) => {
                await openAs(user);

                expect(headings()).toEqual(Object.values(texts.COL));
                expect(page().querySelector('app-reserve-block')).toBeNull();
                expect(page().querySelector('app-result-strip')).toBeNull();
                expect(cells(0)).toHaveLength(5);
                expect(http.match(isMe)).toEqual([]);
            });

        it('QA-056 leaves the list as it was while nobody is signed in: no request of "mine"', async () => {
            await open('/catalog', bookPage(LISTED));

            expect(headings()).toEqual(Object.values(texts.COL));
            expect(page().querySelector('app-reserve-block')).toBeNull();
            expect(http.match(isMe)).toEqual([]);
        });

        it('QA-056 reads the list again after a reservation, and puts the focus on the title of the book', async () => {
            await openAs(READER);
            await answerMine();

            await reserve(rayuela);
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations([
                ...LISTS.reservations.reservations,
                myReservation(20, {book: mine(rayuela), queuePlace: 1}),
            ]));
            const reread = await answer(bookPage(LISTED));
            await settle();

            expect(reread).toEqual(FIRST);
            expect(strip()!.textContent).toContain(rayuela.title);
            expect(states()[3]).toBe('queue');
            expect(document.activeElement).toBe(page().querySelector('[data-book="8"]'));
        });

        it('QA-056 puts the focus on the strip of results when the row of the reserved book is gone', async () => {
            await openAs(READER);
            await answerMine();

            await reserve(rayuela);
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(LISTS.reservations);
            await answer(bookPage(LISTED.filter(({id}) => id !== rayuela.id)));
            await settle();

            expect(page().querySelector('[data-book="8"]')).toBeNull();
            expect(strip()).not.toBeNull();
            expect(document.activeElement).toBe(strip());
        });

        /** A reservation is pressed and a list of another search is asked for before it is answered. */
        async function reserveWhileSearching(): Promise<TestRequest> {
            await openAs(READER);
            await answerMine();
            await press(reserveButton(8)!);
            await go('/catalog?q=borges');
            const loading = http.expectOne(isBooks);

            http.expectOne({method: 'POST', url: `${ME}/reservations`})
                .flush(myReservation(20, {book: mine(rayuela), queuePlace: 1}));
            await settle();
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations([
                ...LISTS.reservations.reservations,
                myReservation(20, {book: mine(rayuela), queuePlace: 1}),
            ]));
            await settle();

            return loading;
        }

        it('QA-056 reads the list again when the answer of a reservation comes while another list is loading', async () => {
            const loading = await reserveWhileSearching();

            // what comes now was asked for before the reservation was known
            loading.flush(bookPage(LISTED));
            await settle();
            const again = http.expectOne(isBooks);

            expect(params(again)).toEqual({...FIRST, q: 'borges'});
            again.flush(bookPage(LISTED));
            await settle();

            expect(states()[3]).toBe('queue');
            expect(document.activeElement).toBe(page().querySelector('[data-book="8"]'));
        });

        it('QA-056 leaves the focus in the search field when a later search is answered', async () => {
            const loading = await reserveWhileSearching();

            loading.flush(bookPage(LISTED));
            await settle();
            http.match(isBooks).forEach((request) => request.flush(bookPage(LISTED)));
            await settle();

            search().focus();
            await type('cortazar');
            await pause(300);
            await answer(bookPage(LISTED));

            expect(document.activeElement).toBe(search());
        });

        it('QA-056 does not take the focus from a field the reader has gone on to while the reservation was answered', async () => {
            await openAs(READER);
            await answerMine();

            await press(reserveButton(8)!);
            search().focus();
            http.expectOne({method: 'POST', url: `${ME}/reservations`})
                .flush(myReservation(20, {book: mine(rayuela), queuePlace: 1}));
            await settle();
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations([
                ...LISTS.reservations.reservations,
                myReservation(20, {book: mine(rayuela), queuePlace: 1}),
            ]));
            await answer(bookPage(LISTED));
            await settle();

            expect(states()[3]).toBe('queue');
            expect(document.activeElement).toBe(search());
        });

        it('QA-056 puts the focus on the title of the book that was reserved last, when two reservations wait for one read',
            async () => {
                const tango = book(10, {title: 'Tango', author: 'Julio Cortázar'});

                await openAs(READER, [...LISTED, tango]);
                await answerMine();

                await reserve(rayuela);
                await reserve(tango);

                // the reads that follow the two writes are answered as they come, until nothing is left to answer
                for (let round = 0; round < 4; round++) {
                    http.match({method: 'GET', url: `${ME}/reservations`}).forEach((request) => request.flush(myReservations([
                        ...LISTS.reservations.reservations,
                        myReservation(20, {book: mine(rayuela), queuePlace: 1}),
                        myReservation(21, {book: mine(tango), queuePlace: 2}),
                    ])));
                    http.match({method: 'GET', url: `${ME}/loans`}).forEach((request) => request.flush(LISTS.loans));
                    http.match(isBooks).forEach((request) => request.flush(bookPage([...LISTED, tango])));
                    await settle();
                }

                expect(document.activeElement).toBe(page().querySelector('[data-book="10"]'));
            });

        it('QA-056 reads the list again after a refusal too, and the focus stays with the title of the book, not lost with the button', async () => {
            await openAs(READER);
            await answerMine();

            await press(reserveButton(8)!);
            http.expectOne({method: 'POST', url: `${ME}/reservations`})
                .flush({type: 'urn:library:problem:reservation-limit', title: 'No', status: 409}, {status: 409, statusText: 'No'});
            await settle();
            http.expectOne({method: 'GET', url: `${ME}/loans`}).flush(LISTS.loans);
            http.expectOne({method: 'GET', url: `${ME}/reservations`}).flush(myReservations([], {refusal: 'reservation-limit'}));
            const reread = await answer(bookPage(LISTED));
            await settle();

            expect(reread).toEqual(FIRST);
            expect(ban()).toHaveLength(1);
            expect(document.activeElement).toBe(page().querySelector('[data-book="8"]'));
        });
    });
});
