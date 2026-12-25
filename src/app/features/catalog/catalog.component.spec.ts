import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {LANDING_BOOKS} from '@pages/landing/landing.mock';
import books from '../../../assets/demo/books.json';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {CatalogComponent} from './catalog.component';
import {CatalogBook} from './catalog.search';

const BOOKS = books as CatalogBook[];
const URL = 'assets/demo/books.json';
const texts = sp.PAGES.CATALOG;
const sorted = (list: CatalogBook[]): string[] => list.map((book) => book.title)
    .sort((a, b) => a.localeCompare(b, 'es'));

describe('CatalogComponent', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let translate: TranslateService;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const rows = (): HTMLElement[] => Array.from(page().querySelectorAll('tbody tr'));
    const titles = (): string[] => rows().map((row) => row.querySelector('.catalog__book')!.textContent!.trim());
    const count = (): string => page().querySelector('[role="status"]')!.textContent!.trim();
    const found = (number: number): string => texts.FOUND.replace('{{count}}', String(number));
    const search = (): HTMLInputElement => page().querySelector('.catalog__search input')!;
    // hidden, not removed, while there is nothing to clear: the fields must not move
    const clearLink = (): HTMLButtonElement | null => page().querySelector('.catalog__clear:not(.catalog__clear--hidden)');
    const panelButton = (): HTMLButtonElement => page().querySelector('.catalog__message button')!;
    const address = (): Record<string, string> => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url)
        .queryParams as Record<string, string>;
    const pageButton = (number: number): HTMLButtonElement => Array
        .from(page().querySelectorAll<HTMLButtonElement>('.p-paginator-page'))
        .find((button) => button.textContent!.trim() === String(number))!;
    const shownPage = (): string => page().querySelector('.p-paginator-page-selected')!.textContent!.trim();

    // `whenStable()` would wait for the request the test answers itself
    async function settle(): Promise<void> {
        for (let turn = 0; turn < 3; turn++) {
            await new Promise((resolve) => setTimeout(resolve));
            TestBed.tick();
        }
    }

    async function go(url: string): Promise<void> {
        await harness.navigateByUrl(url);
        await settle();
    }

    async function open(url = '/catalog', data: CatalogBook[] = BOOKS): Promise<void> {
        await go(url);
        http.expectOne(URL).flush(data);
        await settle();
    }

    async function type(text: string): Promise<void> {
        search().value = text;
        search().dispatchEvent(new Event('input'));
        await settle();
    }

    async function choose(list: '.catalog__category' | '.catalog__availability', label: string): Promise<void> {
        page().querySelector<HTMLElement>(`${list} .p-select`)!.click();
        await settle();
        Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
            .find((option) => option.textContent!.trim() === label)!.click();
        await settle();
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
        screen(false);
        Element.prototype.scrollIntoView = jest.fn();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([{path: 'catalog', component: CatalogComponent}], withComponentInputBinding()),
                provideHttpClient(),
                provideHttpClientTesting(),
                provideTranslateService(),
            ],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        http = TestBed.inject(HttpTestingController);
        harness = await RouterTestingHarness.create();
    });

    afterEach(() => http.verify());

    it('has 24 demo books, among them those of the start page in the same state', () => {
        expect(BOOKS).toHaveLength(24);
        expect(new Set(BOOKS.map((book) => book.isbn)).size).toBe(24);

        LANDING_BOOKS.forEach((start) => {
            const book = BOOKS.find((candidate) => candidate.title === start.title)!;

            expect([book.author, book.category, book.available > 0])
                .toEqual([start.author, start.category, start.available]);
        });
    });

    it('shows ten books a page, by title, with their data', async () => {
        await open();

        expect(count()).toBe(found(24));
        expect(titles()).toEqual(sorted(BOOKS).slice(0, 10));
        expect(Array.from(page().querySelectorAll('thead th')).map((th) => th.textContent!.trim()))
            .toEqual(Object.values(texts.COL));
        expect(page().querySelector('.p-paginator')).not.toBeNull();

        await press(pageButton(3));
        expect(titles()).toEqual(sorted(BOOKS).slice(20));

        await type('El Aleph');
        const cells = Array.from(rows()[0].querySelectorAll('td')).map((td) => td.textContent!.trim());
        expect(cells[0]).toContain('El Aleph');
        expect(cells[0]).toContain('Jorge Luis Borges');
        expect(cells.slice(1)).toEqual([
            sp.PAGES.LANDING.CATEGORY.FANTASY,
            '1949',
            BOOKS.find((book) => book.title === 'El Aleph')!.isbn,
            '0 de 1 disponibles',
        ]);
        expect(rows()[0].querySelector('.catalog__copies--none')).not.toBeNull();
        expect(page().querySelector('.p-paginator')).toBeNull();
    });

    it.each([
        ['part of a title', 'quijote', ['Don Quijote de la Mancha']],
        ['part of an author', 'borg', ['El Aleph', 'Ficciones']],
        ['a name without accents and case', 'GARCIA marquez', [
            'Cien años de soledad', 'El amor en los tiempos del cólera',
        ]],
        ['a title typed with accents the book does not have', 'ficcionés', ['Ficciones']],
        ['an ISBN with hyphens', '978-84-9999-010-1', ['El Aleph']],
        ['an ISBN without hyphens', '9788499990101', ['El Aleph']],
        ['part of an ISBN', '99990101', ['El Aleph']],
    ])('QA-001 finds by %s', async (_, query, expected) => {
        await open();

        await type(query);

        expect(titles()).toEqual(expected);
        expect(count()).toBe(found(expected.length));
    });

    it('QA-001 filters by category and by free copies, together with the search', async () => {
        await open();

        await choose('.catalog__category', sp.PAGES.LANDING.CATEGORY.FANTASY);
        expect(titles()).toEqual(['El Aleph', 'Ficciones', 'La invención de Morel']);

        await choose('.catalog__availability', texts.AVAILABILITY_FREE);
        expect(titles()).toEqual(['Ficciones']);

        await choose('.catalog__availability', texts.AVAILABILITY_NONE);
        expect(titles()).toEqual(['El Aleph', 'La invención de Morel']);

        await type('borges');
        expect(titles()).toEqual(['El Aleph']);

        await choose('.catalog__category', texts.ALL_CATEGORIES);
        await choose('.catalog__availability', texts.AVAILABILITY_ALL);
        expect(titles()).toEqual(['El Aleph', 'Ficciones']);
        expect(address()).toEqual({q: 'borges'});
    });

    it('QA-003 starts a new search or filter on the first page and keeps them in the address', async () => {
        await open();
        await press(pageButton(2));
        expect(shownPage()).toBe('2');
        expect(clearLink()).toBeNull();
        expect(page().querySelector('.catalog__clear')).not.toBeNull();

        const matching = BOOKS.filter((book) => book.available > 0);
        await choose('.catalog__availability', texts.AVAILABILITY_FREE);
        expect(shownPage()).toBe('1');
        expect(titles()).toEqual(sorted(matching).slice(0, 10));

        await press(pageButton(2));
        await type('a');
        expect(shownPage()).toBe('1');
        await choose('.catalog__category', sp.PAGES.LANDING.CATEGORY.NOVEL);

        const novels = sorted(matching.filter((book) => book.category === 'NOVEL'));
        expect(titles()).toEqual(novels);
        expect(count()).toBe(found(novels.length));
        expect(address()).toEqual({q: 'a', category: 'NOVEL', available: 'true'});
        expect(clearLink()).not.toBeNull();

        await press(clearLink()!);
        expect(titles()).toEqual(sorted(BOOKS).slice(0, 10));
        expect(count()).toBe(found(24));
        expect(address()).toEqual({});
        expect(search().value).toBe('');
        expect(clearLink()).toBeNull();
        expect(document.activeElement).toBe(search());
    });

    it('QA-003 shows what the address says, on a reload and after "back"', async () => {
        await open('/catalog?q=garc%C3%ADa&category=NOVEL&available=true');

        expect(search().value).toBe('garcía');
        expect(titles()).toEqual(['Cien años de soledad', 'El amor en los tiempos del cólera']);
        expect(page().querySelector('.catalog__category .p-select-label')!.textContent!.trim())
            .toBe(sp.PAGES.LANDING.CATEGORY.NOVEL);
        expect(page().querySelector('.catalog__availability .p-select-label')!.textContent!.trim())
            .toBe(texts.AVAILABILITY_FREE);

        await go('/catalog?q=borges');
        expect(search().value).toBe('borges');
        expect(titles()).toEqual(['El Aleph', 'Ficciones']);

        await go('/catalog');
        expect(search().value).toBe('');
        expect(count()).toBe(found(24));
    });

    it('ignores an unknown category and availability in the address', async () => {
        await open('/catalog?category=NOPE&available=maybe');

        expect(count()).toBe(found(24));
        expect(clearLink()).toBeNull();
    });

    it('QA-004 shows grey bars while loading, then the error, and the list after "retry"', async () => {
        await go('/catalog');
        const request = http.expectOne(URL);

        expect(page().querySelectorAll('.catalog__bar').length).toBeGreaterThan(0);
        expect(page().querySelector('app-table')).toBeNull();
        expect(search()).not.toBeNull();
        expect(page().querySelectorAll('app-basic-select')).toHaveLength(2);
        expect(count()).toBe(texts.LOADING);

        request.flush('', {status: 500, statusText: 'Server Error'});
        await settle();

        expect(page().querySelector('[role="alert"]')!.textContent).toContain(texts.ERROR);
        expect(page().querySelector('.catalog__bar, app-table')).toBeNull();
        expect(count()).toBe('');
        expect(panelButton().textContent!.trim()).toBe(texts.RETRY);

        await press(panelButton());
        expect(page().querySelector('.catalog__bar')).not.toBeNull();
        expect(page().querySelector('[role="alert"]')).toBeNull();

        http.expectOne(URL).flush(BOOKS);
        await settle();

        expect(rows()).toHaveLength(10);
        expect(count()).toBe(found(24));
    });

    it('QA-005 explains an empty result and offers to clear the filters', async () => {
        await open();

        await type('zzz');

        expect(page().querySelector('.catalog__message')!.textContent).toContain(texts.EMPTY);
        expect(page().querySelector('app-table')).toBeNull();
        expect(count()).toBe(found(0));
        expect(panelButton().textContent!.trim()).toBe(texts.CLEAR);

        await press(panelButton());

        expect(rows()).toHaveLength(10);
        expect(search().value).toBe('');
        expect(address()).toEqual({});
    });

    it('keeps only the book and its copies on a phone, with the short count', async () => {
        screen(true);
        await open('/catalog?q=El%20Aleph');

        const shown = Array.from(page().querySelectorAll<HTMLElement>('thead th'))
            .filter((th) => !th.hidden)
            .map((th) => th.textContent!.trim());

        expect(shown).toEqual([texts.COL.BOOK, texts.COL.COPIES]);
        expect(Array.from(rows()[0].querySelectorAll<HTMLElement>('td')).filter((td) => !td.hidden)).toHaveLength(2);
        expect(rows()[0].querySelector('.catalog__copies')!.textContent!.trim()).toBe('0 de 1');
    });

    it('follows the language', async () => {
        await open('/catalog?q=El%20Aleph');

        translate.use('en');
        await settle();

        expect(page().querySelector('h1')!.textContent!.trim()).toBe(en.PAGES.CATALOG.TITLE);
        expect(count()).toBe(en.PAGES.CATALOG.FOUND.replace('{{count}}', '1'));
        expect(rows()[0].textContent).toContain(en.PAGES.LANDING.CATEGORY.FANTASY);
        expect(rows()[0].textContent).toContain('0 of 1 available');
        expect(search().getAttribute('placeholder')).toBe(en.PAGES.CATALOG.SEARCH);
        expect(page().querySelectorAll('app-basic-select')[0].querySelector('[role="combobox"]')!
            .getAttribute('aria-label')).toBe(en.PAGES.CATALOG.CATEGORY);
    });

    it('keeps the order by title until a heading is pressed, and marks the sorted column', async () => {
        await open();
        const headings = (): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>('thead th'));

        expect(page().querySelectorAll('thead p-sorticon')).toHaveLength(5);
        expect(headings().map((th) => th.getAttribute('aria-sort'))).toEqual(Array(5).fill('none'));
        expect(titles()).toEqual(sorted(BOOKS).slice(0, 10));

        await press(headings()[2]);

        const years = rows().map((row) => Number(row.querySelectorAll('td')[2].textContent!.trim()));
        expect(headings()[2].getAttribute('aria-sort')).toBe('ascending');
        expect(years).toEqual(BOOKS.map((book) => book.year).sort((a, b) => a - b).slice(0, 10));
    });

    it('drops the ISBN, then the year, then the category as the page gets narrower', async () => {
        let resize: (width: number) => void = () => {};
        window.ResizeObserver = class {
            constructor(callback: ResizeObserverCallback) {
                resize = (width) => callback(
                    [{contentRect: {width}}] as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver);
            }
            observe(): void {}
            unobserve(): void {}
            disconnect(): void {}
        };
        const shown = (): string[] => Array.from(page().querySelectorAll<HTMLElement>('thead th'))
            .filter((th) => !th.hidden)
            .map((th) => th.textContent!.trim());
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
            expect(shown()).toEqual(columns);
        }

        // the search by ISBN does not depend on its column
        resize(400);
        await type('978-84-9999-010-1');
        expect(titles()).toEqual(['El Aleph']);
        expect(rows()[0].querySelector('.catalog__copies')!.textContent).toContain('disponibles');
        delete (window as {ResizeObserver?: unknown}).ResizeObserver;
    });
});
