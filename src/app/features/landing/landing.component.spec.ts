import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {LandingComponent} from './landing.component';
import {LANDING_BOOKS} from './landing.mock';

describe('LandingComponent', () => {
    let harness: RouterTestingHarness;
    let translate: TranslateService;
    let scrolled: string[];

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const books = (): HTMLElement[] => Array.from(page().querySelectorAll('app-book-card'));
    const titles = (): string[] => books().map((book) => book.querySelector('.book__title')!.textContent!.trim());
    const category = (name: string): HTMLButtonElement => Array.from(page().querySelectorAll<HTMLButtonElement>('.category'))
        .find((button) => button.textContent!.trim() === name)!;
    const viewAll = (): HTMLButtonElement | null => page().querySelector('.landing__all');
    const announced = (): string => page().querySelector('[role="status"]')!.textContent!.trim();
    const found = (count: number): string => sp.PAGES.LANDING.FOUND.replace('{{count}}', String(count));

    async function stable(): Promise<void> {
        await harness.fixture.whenStable();
    }

    async function press(button: HTMLElement): Promise<void> {
        button.click();
        await stable();
    }

    async function go(url: string): Promise<void> {
        await harness.navigateByUrl(url);
        await stable();
    }

    function expectAt(section: string): void {
        expect(scrolled.at(-1)).toBe(section);
        expect(document.activeElement?.id).toBe(`${section}-title`);
    }

    beforeEach(async () => {
        scrolled = [];
        Element.prototype.scrollIntoView = jest.fn(function (this: Element) {
            scrolled.push(this.id);
        });

        await TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    {path: '', component: LandingComponent},
                    {path: 'login', children: []},
                ]),
                provideTranslateService(),
            ],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        harness = await RouterTestingHarness.create();
    });

    it.each(['categories', 'books'])('QA-002 shows #%s on a direct visit and focuses its title', async (section) => {
        await go(`/#${section}`);

        expectAt(section);
    });

    it('QA-002 goes to the section from /login and again on every repeated choice', async () => {
        await go('/login');
        await go('/#categories');
        expectAt('categories');

        (document.activeElement as HTMLElement).blur();
        await go('/#categories');

        expect(scrolled).toEqual(['categories', 'categories']);
        expectAt('categories');
    });

    it('QA-002 goes to the top for "Inicio" after a section and when it is chosen again', async () => {
        const toTop = jest.fn();
        Object.defineProperty(document.documentElement, 'scrollTop', {configurable: true, get: () => 0, set: toTop});
        await go('/#books');
        expect(toTop).not.toHaveBeenCalled();

        await go('/');
        expect(toTop).toHaveBeenCalledTimes(1);

        await go('/');
        expect(toTop.mock.calls).toEqual([[0], [0]]);
        delete (document.documentElement as {scrollTop?: number}).scrollTop;
    });

    it('QA-012 leaves no broken picture in the banner when it does not load', async () => {
        await go('/');
        const picture = () => page().querySelector('.hero__picture');

        picture()!.dispatchEvent(new Event('error'));
        await stable();

        expect(picture()).toBeNull();
        expect(page().querySelector('app-hero-banner h1')).not.toBeNull();
        expect(page().querySelector('app-hero-banner button')).not.toBeNull();
    });

    it('QA-002 the banner button leads to the books every time', async () => {
        await go('/');
        const explore = (): HTMLButtonElement => page().querySelector('app-hero-banner button')!;

        await press(explore());
        await stable();
        expect(TestBed.inject(Router).url).toBe('/#books');
        expectAt('books');

        await press(explore());
        await stable();
        expect(scrolled).toEqual(['books', 'books']);
    });

    it('QA-002 shows ten books without a filter and no "view all"', async () => {
        await go('/');

        expect(books()).toHaveLength(10);
        expect(viewAll()).toBeNull();
        expect(announced()).toBe(found(10));
        expect(page().querySelectorAll('.category')).toHaveLength(7);
        expect(page().textContent).not.toMatch(/[€$]/);
    });

    it('QA-002 filters by category; the same category and "view all" remove the filter', async () => {
        await go('/');
        const poetry = () => category(sp.PAGES.LANDING.CATEGORY.POETRY);
        const expected = LANDING_BOOKS.filter((book) => book.category === 'NOVEL').map((book) => book.title);

        await press(category(sp.PAGES.LANDING.CATEGORY.NOVEL));
        expect(titles()).toEqual(expected);
        expect(announced()).toBe(found(expected.length));
        expect(category(sp.PAGES.LANDING.CATEGORY.NOVEL).getAttribute('aria-pressed')).toBe('true');

        await press(poetry());
        expect(books()).toHaveLength(1);

        await press(poetry());
        expect(books()).toHaveLength(10);
        expect(poetry().getAttribute('aria-pressed')).toBe('false');

        await press(poetry());
        await press(viewAll()!);
        expect(books()).toHaveLength(10);
        expect(viewAll()).toBeNull();
        expect(document.activeElement?.id).toBe('books-title');
    });

    it('QA-002 explains an empty category in the current language', async () => {
        await go('/');

        await press(category(sp.PAGES.LANDING.CATEGORY.SCIENCE));

        expect(books()).toHaveLength(0);
        expect(page().querySelector('.landing__empty')!.textContent).toContain(sp.PAGES.LANDING.EMPTY);
        expect(viewAll()).not.toBeNull();
        expect(announced()).toBe(found(0));

        translate.use('en');
        await stable();

        expect(page().querySelector('.landing__empty')!.textContent).toContain(en.PAGES.LANDING.EMPTY);
        expect(viewAll()!.textContent).toContain(en.PAGES.LANDING.VIEW_ALL);
    });

    it('QA-002 marks every book as available or on loan, with the full title on hover', async () => {
        await go('/');

        books().forEach((book, index) => {
            const data = LANDING_BOOKS[index];
            expect(book.querySelector('.book__title')!.getAttribute('title')).toBe(data.title);
            expect(book.querySelector('.book__status')!.textContent!.trim())
                .toBe(data.available ? sp.PAGES.LANDING.AVAILABLE : sp.PAGES.LANDING.LENT);
            expect(book.querySelector('a, button')).toBeNull();
        });
    });
});
