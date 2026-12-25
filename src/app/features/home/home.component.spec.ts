import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';

import {HomeComponent} from './home.component';
import {AWAITING_ROWS, OVERDUE_ROWS, RESERVATIONS_ROWS} from './home.mock';

// Row order after the first and the second click on each column header, recorded on 5cca0db
// with the previous table. Digits are row indexes in the order before the first click on that
// table; the columns are clicked one after another, so each starts from the previous order.
const RECORDED_ORDER: [string, string][][] = [
    [
        ['0132', '2310'],
        ['1023', '3201'],
        ['1023', '3201'],
        ['0321', '1230'],
        ['3210', '0123'],
        ['0123', '0123'],
    ],
    [
        ['10', '01'],
        ['10', '01'],
        ['10', '01'],
        ['10', '01'],
        ['01', '01'],
    ],
    [
        ['0', '0'],
        ['0', '0'],
        ['0', '0'],
        ['0', '0'],
        ['0', '0'],
    ],
];

const HEADERS = [
    ['READER', 'BOOK', 'DUE_DATE', 'DAYS', 'AMOUNT', 'ACTION'],
    ['READER', 'BOOK', 'INVENTORY', 'NOTIFIED', 'ACTION'],
    ['READER', 'BOOK', 'SINCE', 'STATUS', 'ACTION'],
] as const;

describe('HomeComponent', () => {
    let fixture: ComponentFixture<HomeComponent>;
    let component: HomeComponent;
    let translate: TranslateService;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HomeComponent],
            providers: [provideTranslateService()],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        fixture = TestBed.createComponent(HomeComponent);
        component = fixture.componentInstance;
        await fixture.whenStable();
    });

    const element = (): HTMLElement => fixture.nativeElement;
    const tables = (): HTMLElement[] => Array.from(element().querySelectorAll('app-table'));
    const rows = (table: number): HTMLElement[] => Array.from(tables()[table].querySelectorAll('tbody tr'));
    const headers = (table: number): HTMLElement[] => Array.from(tables()[table].querySelectorAll('thead th'));
    const readers = (table: number): string[] => rows(table)
        .map((row) => row.querySelector('td')!.textContent!.trim());
    const rowButton = (table: number, row: number): HTMLButtonElement => rows(table)[row].querySelector('button')!;
    const issueButton = (): HTMLButtonElement => element().querySelector('.dashboard__action button')!;
    const headerTexts = () => tables().map((_, table) => headers(table).map((th) => th.textContent!.trim()));
    const buttonTexts = () => [
        issueButton(),
        rowButton(0, 0),
        rowButton(1, 0),
        rowButton(2, 0),
    ].map((button) => button.textContent!.trim());

    it('shows every row of the three tables', () => {
        expect(tables().map((_, table) => rows(table).length)).toEqual([4, 2, 1]);
        expect([0, 1, 2].map(readers)).toEqual([OVERDUE_ROWS, AWAITING_ROWS, RESERVATIONS_ROWS]
            .map((data) => data.map((row) => row['lector'])));
    });

    it('renders the cells of customCellTemplate', () => {
        expect(rows(0)[0].querySelector('.link:not(.link--danger)')?.textContent).toContain('Ana Pérez');
        expect(rows(0)[0].querySelector('.link--danger')?.textContent).toContain('7,50 €');
        expect(rows(1)[0].querySelector('.mono')?.textContent).toContain('INV-2026-0066');
        expect(rows(2)[0].querySelector('.link')?.textContent).toContain('Lucía Fernández');
        expect(element().querySelectorAll('tbody button')).toHaveLength(7);
    });

    it.each([0, 1, 2])('sorts table %i in the same order as before', async (table) => {
        const initial = readers(table);
        const order = () => readers(table).map((reader) => initial.indexOf(reader)).join('');
        const recorded: [string, string][] = [];

        for (let column = 0; column < HEADERS[table].length; column++) {
            headers(table)[column].click();
            await fixture.whenStable();
            const first = order();

            headers(table)[column].click();
            await fixture.whenStable();
            recorded.push([first, order()]);
        }

        expect(recorded).toEqual(RECORDED_ORDER[table]);
    });

    it('calls the handler of each button with its row', () => {
        const onIssue = jest.spyOn(component, 'onIssue');
        const onDetails = jest.spyOn(component, 'onDetails');
        const onDeliver = jest.spyOn(component, 'onDeliver');
        const onReservationAction = jest.spyOn(component, 'onReservationAction');

        issueButton().click();

        expect(onIssue).toHaveBeenCalledTimes(1);

        [
            {table: 0, data: OVERDUE_ROWS, handler: onDetails},
            {table: 1, data: AWAITING_ROWS, handler: onDeliver},
            {table: 2, data: RESERVATIONS_ROWS, handler: onReservationAction},
        ].forEach(({table, data, handler}) => {
            data.forEach((row, index) => {
                handler.mockClear();
                rowButton(table, index).click();

                expect(handler).toHaveBeenCalledTimes(1);
                expect(handler.mock.calls[0][0]['lector']).toBe(row['lector']);
            });
        });
    });

    it('outlines only the details and reservation buttons', () => {
        const outlined = (button: HTMLButtonElement) => button.classList.contains('p-button-outlined');

        expect(rows(0).map((_, row) => outlined(rowButton(0, row)))).toEqual([true, true, true, true]);
        expect(outlined(rowButton(2, 0))).toBe(true);
        expect(rows(1).map((_, row) => outlined(rowButton(1, row)))).toEqual([false, false]);
        expect(outlined(issueButton())).toBe(false);
    });

    it.each([
        ['sp', sp],
        ['en', en],
    ])('translates the table headers and button labels to %s', async (lang, texts) => {
        translate.use(lang === 'sp' ? 'en' : 'sp');
        await fixture.whenStable();

        translate.use(lang);
        await fixture.whenStable();

        expect(headerTexts()).toEqual(HEADERS.map((keys) => keys.map((key) => texts.PAGES.HOME.COL[key])));
        expect(buttonTexts()).toEqual([
            texts.PAGES.HOME.ISSUE,
            texts.PAGES.HOME.DETAILS,
            texts.PAGES.HOME.DELIVER,
            texts.PAGES.HOME.RESERVATION_ACTION,
        ]);
    });

    it.each([
        ['sp', 'Hoy, 24 de diciembre de 2026', sp.PAGES.HOME.TITLE],
        ['en', 'Today, 24 December 2026', en.PAGES.HOME.TITLE],
    ])('QA-005 writes the date and the title in %s', async (lang, date, title) => {
        jest.useFakeTimers({advanceTimers: true, now: new Date(2026, 11, 24, 12)});
        translate.use(lang === 'sp' ? 'en' : 'sp');
        const dated = TestBed.createComponent(HomeComponent);
        await dated.whenStable();

        translate.use(lang);
        await dated.whenStable();

        const text = (selector: string) => dated.nativeElement.querySelector(selector).textContent.trim();
        expect(text('.dashboard__date')).toBe(date);
        expect(text('.dashboard__title')).toBe(title);
        jest.useRealTimers();
    });

    it('adds no sort icons, paginator or action column', () => {
        expect(element().querySelector('p-sorticon, p-sort-icon, .p-datatable-sort-icon')).toBeNull();
        expect(element().querySelector('p-paginator, .p-paginator')).toBeNull();
        expect(element().querySelector('.action-cell')).toBeNull();
        expect(tables().map((_, table) => headers(table).length)).toEqual([6, 5, 5]);
    });
});
