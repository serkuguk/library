import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {provideState, provideStore} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {ToastService} from 'springest/toast';

import {loginFeature} from '@core/auth/store/user.reducer';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import sp from '../../../assets/i18n/sp.json';
import {fine, standing} from '../../testing/fines';
import {reader, readerDetails, readerPage} from '../../testing/readers';
import {FinesComponent} from './fines.component';

const SERVER = environment.server_url;

describe('Fines page', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    /** Every request of the list of fines, the newest last. */
    let fineQueries: string[];
    /** The pages of the two lists wait for the test. */
    let holdLists: boolean;
    const LIST = /\/(fines|payments)$/;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T => page().querySelector<T>(selector)!;
    const searchField = (): HTMLInputElement => one<HTMLInputElement>('[data-field="fine-reader"] input');
    const status = (): HTMLSelectElement => one<HTMLSelectElement>('#fine-status');
    const type = (): HTMLSelectElement => one<HTMLSelectElement>('#fine-type');
    const readerResults = (): HTMLButtonElement[] =>
        Array.from(page().querySelectorAll<HTMLButtonElement>('.fines__reader-results button'));

    /** Answers everything the page reads, but the search for a reader. */
    function answer(request: TestRequest): void {
        const {url, params} = request.request;

        if (url.endsWith('/standing')) {
            request.flush(standing({outstandingAmount: '3.00'}));
        } else if (url.endsWith('/payments')) {
            request.flush({items: [], page: Number(params.get('page')), size: 10, total: 25});
        } else if (url.endsWith('/fines')) {
            fineQueries.push(`${url.replace(SERVER, '')}?${request.request.params.toString()}`);
            request.flush({items: [fine({id: 57})], page: Number(params.get('page')), size: 10, total: 25});
        } else {
            request.flush(readerDetails(7));
        }
    }

    async function settle(): Promise<void> {
        for (let turn = 0; turn < 4; turn++) {
            await jest.advanceTimersByTimeAsync(5);
            TestBed.tick();
            http.match(({url}) => url !== `${SERVER}/readers` && !(holdLists && LIST.test(url)))
                .filter(request => !request.cancelled)
                .forEach(answer);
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
        await settle();
    }

    async function select(field: HTMLSelectElement, value: string): Promise<void> {
        field.value = value;
        field.dispatchEvent(new Event('change'));
        await settle();
    }

    async function searchReader(typed: string, total = 1): Promise<void> {
        searchField().value = typed;
        searchField().dispatchEvent(new Event('input', {bubbles: true}));
        await settle();
        await press(one('[data-action="search-reader"] button'));
        http.expectOne(({url}) => url === `${SERVER}/readers`).flush(readerPage([reader(7)], total));
        await settle();
    }

    const pageButton = (section: string, number: number): HTMLButtonElement =>
        page().querySelectorAll<HTMLButtonElement>(`${section} .p-paginator-page`)[number - 1];

    beforeEach(async () => {
        jest.useFakeTimers();
        Element.prototype.scrollIntoView = jest.fn();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([{path: 'fines', component: FinesComponent}], withComponentInputBinding()),
                provideHttpClient(),
                provideHttpClientTesting(),
                provideStore(),
                provideState(loginFeature),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.use('sp');
        jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
        http = TestBed.inject(HttpTestingController);
        router = TestBed.inject(Router);
        fineQueries = [];
        holdLists = false;
        harness = await RouterTestingHarness.create();
        document.body.appendChild(harness.fixture.nativeElement);
    });

    afterEach(() => {
        http.verify({ignoreCancelled: true});
        harness.fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    // QA-014 / UI-1
    it('resets the filters and the search, and keeps the chosen reader', async () => {
        await go('/fines?reader=7');
        await press(pageButton('section[tabindex="-1"]', 2));
        expect(fineQueries.at(-1)).toBe('/readers/7/fines?status=UNPAID&page=2&size=10');
        await select(status(), 'PAID');
        // another filter starts at the first page
        expect(fineQueries.at(-1)).toBe('/readers/7/fines?status=PAID&page=1&size=10');
        await select(type(), 'LOST');
        await searchReader('lector');
        expect(readerResults()).toHaveLength(1);

        await press(one('[data-action="reset-filters"] button'));

        expect(status().value).toBe('UNPAID');
        expect(type().value).toBe('');
        expect(searchField().value).toBe('');
        expect(readerResults()).toHaveLength(0);
        expect(fineQueries.at(-1)).toBe('/readers/7/fines?status=UNPAID&page=1&size=10');
        expect(one('app-reader-standing')).not.toBeNull();
    });

    // QA-015 / UI-2
    it('shows the whole history by the link of the standing also when the address already names it', async () => {
        await go('/fines?reader=7&status=ALL');
        await press(pageButton('.fines__payments', 2));
        await select(type(), 'LOST');
        await select(status(), 'PAID');

        await press(one('.standing__actions a'));

        expect(router.url).toBe('/fines?reader=7&status=ALL');
        expect(status().value).toBe('ALL');
        expect(type().value).toBe('');
        expect(fineQueries.at(-1)).toBe('/readers/7/fines?status=ALL&page=1&size=10');
        expect(one('.fines__payments .fines__pagination p').textContent)
            .toContain(sp.PAGES.FINES.PAGE.replace('{{page}}', '1').replace('{{total}}', '25'));
        expect(document.activeElement).toBe(one('[data-field="payment-history"]'));
    });

    it('numbers each fine as the payment history names it', async () => {
        await go('/fines?reader=7');

        expect(one('.fines__table th').textContent!.trim()).toBe(sp.PAGES.FINES.NUMBER);
        expect(one('.fines__table tbody td').textContent).toContain('57');
    });

    it.each(['section[tabindex="-1"]', '.fines__payments'])(
        'keeps the list and the pressed page button of %s while the next page is on its way', async (section) => {
            await go('/fines?reader=7');
            const list = one(`${section} table, ${section} ul`);
            const second = pageButton(section, 2);
            second.focus();
            holdLists = true;

            await press(second);

            expect(list.isConnected).toBe(true);
            expect(second.isConnected).toBe(true);
            expect(document.activeElement).toBe(second);
            holdLists = false;
            await settle();
            expect(one(`${section} .fines__pagination p`).textContent)
                .toContain(sp.PAGES.FINES.PAGE.replace('{{page}}', '2').replace('{{total}}', '25'));
        });

    it.each(['section[tabindex="-1"]', '.fines__payments'])(
        'keeps the focus on the pages of %s when the pressed arrow is turned off at an end', async (section) => {
            await go('/fines?reader=7');
            await press(pageButton(section, 2));

            const next = one<HTMLButtonElement>(`${section} .p-paginator-next`);
            next.focus();
            await press(next);
            expect(document.activeElement).toBe(pageButton(section, 3));

            await press(pageButton(section, 2));
            const previous = one<HTMLButtonElement>(`${section} .p-paginator-prev`);
            previous.focus();
            await press(previous);
            expect(document.activeElement).toBe(pageButton(section, 1));
        });

    it('counts a single record in the singular', async () => {
        const done = router.navigateByUrl('/fines');
        await jest.advanceTimersByTimeAsync(5);
        TestBed.tick();
        await done;
        http.expectOne(({url}) => url === `${SERVER}/fines`).flush({items: [fine()], page: 1, size: 10, total: 1});
        await settle();

        expect(one('.fines__pagination p').textContent!.trim()).toBe('Página 1 · 1 registro');
    });

    it('says how many more readers the search has found than it shows', async () => {
        await go('/fines');

        await searchReader('lector', 14);

        expect(one('.fines__more').textContent!.trim())
            .toBe(sp.PAGES.FINES.MORE_READERS.replace('{{shown}}', '1').replace('{{total}}', '14'));
    });

    it('keeps the chosen reader and the filters in the address, not the typed name', async () => {
        await go('/fines');
        await searchReader('lector');
        await press(readerResults()[0]);
        await select(status(), 'PAID');
        await select(type(), 'LOST');

        expect(router.url).toBe('/fines?reader=7&status=paid&type=lost');

        await press(one('[data-action="reset-filters"] button'));
        expect(router.url).toBe('/fines?reader=7');
        await press(one('[data-action="all-readers"] button'));
        expect(router.url).toBe('/fines');
    });

    it('opens with the reader and the filters of the address', async () => {
        await go('/fines?reader=7&status=partial&type=damage');

        expect(status().value).toBe('PARTIAL');
        expect(type().value).toBe('DAMAGE');
        expect(fineQueries).toEqual(['/readers/7/fines?status=PARTIAL&type=DAMAGE&page=1&size=10']);
    });

    // QA-024 / UI-11
    it('moves the focus to the chosen reader, and back to the search for all readers', async () => {
        await go('/fines');
        await searchReader('lector');
        readerResults()[0].focus();

        await press(readerResults()[0]);

        expect(document.activeElement).toBe(one('.fines__reader'));
        expect(fineQueries.at(-1)).toBe('/readers/7/fines?status=UNPAID&page=1&size=10');

        await press(one('[data-action="all-readers"] button'));

        expect(document.activeElement).toBe(searchField());
        expect(fineQueries.at(-1)).toBe('/fines?status=UNPAID&page=1&size=10');
    });
});
