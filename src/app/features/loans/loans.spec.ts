import {fine, standing} from '../../testing/fines';
import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {ToastService} from 'springest/toast';

import {loginSuccess, logOut} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {WRITE_TIMEOUT_MS} from '@shared/api/write';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {copyLookup, loan, readerLoans} from '../../testing/loans';
import {reader, readerDetails, readerPage} from '../../testing/readers';
import {setAside} from '../../testing/reservations';
import {ADMIN, LIBRARIAN} from '../../testing/users';
import {IssueComponent} from './issue/issue.component';
import {ISSUE_REFUSALS, IssueRefusal} from './loans.api';
import {ReturnComponent} from './return/return.component';

const SERVER = environment.server_url;
const issue = sp.PAGES.ISSUE;
const NUMBER = 'INV-2026-0007';
const LENT = loan(7, {inventoryNumber: NUMBER, book: {id: 3, title: 'Libro 7', author: 'Autora'}});
const LOAN_BODY = {inventoryNumber: NUMBER, copyVersion: 4, readerId: 7};
const phrase = (code: IssueRefusal): string =>
    issue.REFUSAL[code.replace(/-/g, '_').toUpperCase() as keyof typeof issue.REFUSAL];

@Component({template: ''})
class OtherPageComponent {}

/** Every key of a translation file, with the path to it. */
const keysOf = (words: object, path = ''): string[] => Object.entries(words).flatMap(([key, value]) =>
    typeof value === 'object' ? keysOf(value, `${path}${key}.`) : [`${path}${key}`]);

describe('Loans', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let router: Router;
    let toast: jest.SpyInstance;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T => page().querySelector<T>(selector)!;
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const text = (selector: string): string => page().querySelector(selector)?.textContent!.trim() ?? '';
    const texts = (selector: string): string[] => all(selector).map((element) => element.textContent!.trim());

    const numberField = (): HTMLInputElement => one<HTMLInputElement>('[data-field="number"] input');
    const readerField = (): HTMLInputElement => one<HTMLInputElement>('[data-field="reader"] input');
    const button = (action: string): HTMLButtonElement | null =>
        page().querySelector<HTMLButtonElement>(`[data-action="${action}"] button`);
    const focused = (): Element | null => document.activeElement;
    const selected = (field: HTMLInputElement): string =>
        field.value.slice(field.selectionStart!, field.selectionEnd!);

    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
            http?.match(({url, method}) => method === 'GET' && url.endsWith('/standing'))
                .filter(request => !request.cancelled).forEach(request => request.flush(standing()));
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

    async function type(field: HTMLInputElement, value: string): Promise<void> {
        field.value = value;
        field.dispatchEvent(new Event('input', {bubbles: true}));
        field.dispatchEvent(new KeyboardEvent('keyup', {bubbles: true}));
        await settle();
    }

    async function enter(field: HTMLInputElement, repeat = false): Promise<void> {
        field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, repeat}));
        await settle();
    }

    async function reply(request: TestRequest, body: object, status = 200): Promise<void> {
        request.flush(body, {status, statusText: 'Status'});
        await settle();
    }

    async function refuse(request: TestRequest, status: number, problem?: string): Promise<void> {
        if (status) {
            const type = problem ? `urn:library:problem:${problem}` : 'about:blank';

            await reply(request, {type, title: 'x', status, detail: 'server text', instance: '/x'}, status);
        } else {
            request.error(new ProgressEvent('error'));
            await settle();
        }
    }

    const askedCopy = (): TestRequest => http.expectOne(({url}) => url === `${SERVER}/copies`);
    const askedLoans = (id = 7): TestRequest => http.expectOne(`${SERVER}/readers/${id}/loans`);
    const askedReaders = (): TestRequest =>
        http.expectOne(({url, method}) => url === `${SERVER}/readers` && method === 'GET');
    const sent = (): TestRequest =>
        http.expectOne(({url, method}) => url === `${SERVER}/loans` && method === 'POST');

    /** The copy is searched for by its number and answered. */
    async function find(data = copyLookup(), typed = NUMBER): Promise<void> {
        await type(numberField(), typed);
        await enter(numberField());
        await reply(askedCopy(), data);
    }

    /** The reader is searched for, taken with Enter and their books answered. */
    async function choose(holdings = readerLoans(2)): Promise<void> {
        await type(readerField(), 'lector');
        await settle(300);
        await reply(askedReaders(), readerPage([reader(7)]));
        await enter(readerField());
        await reply(askedLoans(), holdings);
    }

    /** A free copy and a reader who may take it are on the screen. */
    async function ready(): Promise<void> {
        await go('/issue');
        await find();
        await choose();
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        localStorage.clear();
        Element.prototype.scrollIntoView = jest.fn();
        await TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    {path: 'issue', component: IssueComponent},
                    {path: 'return', component: ReturnComponent},
                    {path: '**', component: OtherPageComponent},
                ], withComponentInputBinding()),
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                provideStore(),
                provideState(loginFeature),
                provideTranslateService(),
                {provide: ENV, useValue: environment},
                {provide: JwtHelperService, useFactory: () => new JwtHelperService()},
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
        document.body.appendChild(harness.fixture.nativeElement);
    });

    afterEach(() => {
        http.verify({ignoreCancelled: true});
        harness.fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    describe('the page of a loan', () => {
        // QA-035
        it('takes the number first, then the reader, and puts the focus on the next thing to do', async () => {
            await go('/issue');
            expect(focused()).toBe(numberField());

            await type(numberField(), '  inv-2026-0007 ');
            await enter(numberField());
            const request = askedCopy();
            expect(request.request.params.get('inventoryNumber')).toBe(NUMBER);
            await reply(request, copyLookup());

            expect(texts('.issue__found p')).toEqual(['Libro 7', 'Autora', expect.stringContaining(NUMBER)]);
            expect(text('.issue__found .record__mark')).toBe(sp.PAGES.BOOK.STATUS.AVAILABLE);
            expect(focused()).toBe(readerField());
            expect(button('issue')).toBeNull();

            await choose();

            expect(text('.issue__chosen .issue__name')).toBe('Lector 7 · RD-00007');
            expect(text('.issue__on-hand')).toBe('En préstamo: 2 de 5');
            expect(text('.issue__due')).toBe('Devolver hasta el 9 ene 2027');
            // the number stays where a scanner types, selected; the button is still there to be pressed
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe('  inv-2026-0007 ');
            expect(button('issue')).not.toBeNull();
            expect(router.url).toBe('/issue');
        });

        // QA-035
        it('keeps a number that was typed last selected, and lends it on Enter', async () => {
            await go('/issue');
            await choose();
            expect(focused()).toBe(numberField());

            await find();

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);
            await type(numberField(), ' inv-2026-0007');
            // a key that is held down does nothing
            await enter(numberField(), true);
            http.expectNone(() => true);
            await enter(numberField());

            const request = sent();
            expect(request.request.body).toEqual(LOAN_BODY);
            await reply(request, LENT, 201);

            expect(text('.issue__done p'))
                .toBe('«Libro 7» (INV-\u20602026-\u20600007) prestado a Lector 7. Devolver hasta el 9 ene 2027.');
            // the number is drawn as the numbers of the site are, in the monospace font
            expect(all('.issue__done p .number').map((number) => number.textContent!.replace(/⁠/g, '')))
                .toEqual(['INV-2026-0007']);
            expect(numberField().value).toBe('');
            expect(focused()).toBe(numberField());
            expect(page().querySelector('.issue__found')).toBeNull();
            expect(button('issue')).toBeNull();
            await reply(askedLoans(), readerLoans(3));
            expect(text('.issue__on-hand')).toBe('En préstamo: 3 de 5');
            expect(text('.issue__chosen .issue__name')).toContain('Lector 7');
        });

        // F-14: the reader was chosen last, the number is still where the scanner types
        it('lends the number on Enter when the reader was chosen last', async () => {
            await ready();
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);

            await enter(numberField());

            expect(sent().request.body).toEqual(LOAN_BODY);
        });

        // F-14
        it('looks up a scanned number and lends nothing when the reader was chosen last', async () => {
            await ready();

            // a scanner types over the selected number and ends with Enter
            await type(numberField(), 'INV-2026-0008');
            await enter(numberField());

            http.expectNone(`${SERVER}/loans`);
            expect(askedCopy().request.params.get('inventoryNumber')).toBe('INV-2026-0008');
            expect(numberField().value).toBe('INV-2026-0008');
        });

        // F-14: the button stays for the pointer and for the keyboard
        it('still lends with the button when the number has the focus', async () => {
            await ready();

            await press(button('issue')!);

            expect(sent().request.body).toEqual(LOAN_BODY);
        });

        // F-14: the number came from the address, Enter on it lends it
        it('lends a number of the address on Enter', async () => {
            await go('/issue?copy=INV-2026-0007&reader=7');
            await reply(askedCopy(), copyLookup());
            await reply(http.expectOne(`${SERVER}/readers/7`), readerDetails(7));
            await reply(askedLoans(), readerLoans());

            await enter(numberField());

            expect(sent().request.body).toEqual(LOAN_BODY);
        });

        // F-14: nothing to lend when the field was emptied after both were chosen
        it('asks for a number on Enter when the field was emptied after both were chosen', async () => {
            await ready();
            await type(numberField(), '');

            await enter(numberField());

            http.expectNone(() => true);
            expect(text('[aria-labelledby="issue-copy"] .issue__refusal')).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(focused()).toBe(numberField());
        });

        // F-4 with F-14: a key held down while the reader is chosen reaches the number, which does not lend
        it('lends nothing by a key held down while the reader is chosen', async () => {
            await go('/issue');
            await find();
            await type(readerField(), 'lector');
            await settle(300);
            await reply(askedReaders(), readerPage([reader(7)]));

            await enter(readerField());
            const books = askedLoans();
            await enter(focused() as HTMLInputElement, true);
            await reply(books, readerLoans(2));
            await enter(focused() as HTMLInputElement, true);
            await enter(focused() as HTMLInputElement, true);

            expect(focused()).toBe(numberField());
            http.expectNone(() => true);
        });

        // F-15: the scan comes while the chosen reader is still being read
        it('keeps a scan made while the chosen reader is loading', async () => {
            await go('/issue');
            await find();
            await type(readerField(), 'lector');
            await settle(300);
            await reply(askedReaders(), readerPage([reader(7)]));
            await enter(readerField());
            const books = askedLoans();

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);

            await type(numberField(), 'INV-2026-0008');
            await enter(numberField());
            await reply(books, readerLoans(2));

            expect(numberField().value).toBe('INV-2026-0008');
            expect(askedCopy().request.params.get('inventoryNumber')).toBe('INV-2026-0008');
            http.expectNone(`${SERVER}/loans`);
        });

        // F-15: a reader chosen with the pointer
        it('keeps the number focused when the reader is chosen with the pointer', async () => {
            await go('/issue');
            await find();
            await type(readerField(), 'lector');
            await settle(300);
            await reply(askedReaders(), readerPage([reader(7)]));

            await press(one('.issue__match'));

            expect(focused()).toBe(numberField());
            await reply(askedLoans(), readerLoans(2));
            expect(focused()).toBe(numberField());
        });

        // F-15: the button "Check again"
        it('keeps the number focused while the refusal of a reader is checked again', async () => {
            await go('/issue');
            await find();
            await choose(readerLoans(5, {refusal: 'reader-limit'}));
            expect(focused()).toBe(button('recheck'));

            await press(button('recheck')!);
            const copy = askedCopy();
            const books = askedLoans();

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);
            await type(numberField(), 'INV-2026-0008');
            await enter(numberField());
            await reply(books, readerLoans(4));

            expect(copy.cancelled).toBe(true);
            expect(numberField().value).toBe('INV-2026-0008');
            expect(askedCopy().request.params.get('inventoryNumber')).toBe('INV-2026-0008');
            http.expectNone(`${SERVER}/loans`);
        });

        // QA-035
        it('searches for another number, and neither searches nor lends while the answer is on its way', async () => {
            await go('/issue');
            await choose();
            await type(numberField(), NUMBER);
            await enter(numberField());
            const first = askedCopy();
            await enter(numberField());
            http.expectNone(() => true);
            await reply(first, copyLookup());

            await type(numberField(), 'INV-2026-0008');
            await enter(numberField());

            expect(askedCopy().request.params.get('inventoryNumber')).toBe('INV-2026-0008');
        });

        // QA-035
        it('takes the reader on Enter only when exactly one is found', async () => {
            await go('/issue');
            await type(readerField(), 'lec');
            await enter(readerField());
            // Enter does not wait for the typing to rest
            const request = askedReaders();
            expect(request.request.params.get('q')).toBe('lec');
            await reply(request, readerPage([reader(1), reader(2)], 14));

            expect(texts('.issue__match')).toEqual(['Lector 1 · RD-00001', 'Lector 2 · RD-00002']);
            expect(text('.issue__more')).toBe('Se muestran 2 de 14. Precisa la búsqueda.');
            await enter(readerField());
            http.expectNone(() => true);

            await type(readerField(), 'zzz');
            await settle(300);
            await reply(askedReaders(), readerPage([]));
            expect(text('.issue__nobody')).toBe(issue.NO_MATCH);

            await type(readerField(), '');
            await settle(300);
            expect(page().querySelector('.issue__nobody, .issue__matches')).toBeNull();
        });

        // QA-035
        it('starts from the copy and the reader of the address and forgets them after the loan', async () => {
            await go('/issue?copy=inv-2026-0007&reader=7');
            await reply(askedCopy(), copyLookup());
            await reply(http.expectOne(`${SERVER}/readers/7`), readerDetails(7));
            await reply(askedLoans(), readerLoans());

            expect(numberField().value).toBe(NUMBER);
            expect(text('.issue__chosen .issue__name')).toBe('Lector 7 · RD-00007');
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);

            await press(button('issue')!);
            await reply(sent(), LENT, 201);
            await reply(askedLoans(), readerLoans(1));

            expect(router.url).toBe('/issue');
            expect(text('.issue__chosen .issue__name')).toContain('Lector 7');
        });

        // QA-035
        it('puts the cursor in the first field that the address leaves empty', async () => {
            await go('/issue?copy=INV-2026-0007');
            await reply(askedCopy(), copyLookup());
            expect(focused()).toBe(readerField());

            await go('/other');
            await go('/issue?reader=7');
            expect(focused()).toBe(numberField());
            await reply(http.expectOne(`${SERVER}/readers/7`), readerDetails(7));
            await reply(askedLoans(), readerLoans());
            expect(focused()).toBe(numberField());
        });

        // F-3: the button does what Enter does
        it('looks up another number instead of lending the copy on the screen', async () => {
            await ready();
            await type(numberField(), 'INV-2026-0008');

            await press(button('issue')!);

            http.expectNone(`${SERVER}/loans`);
            expect(askedCopy().request.params.get('inventoryNumber')).toBe('INV-2026-0008');
        });

        // F-5
        it.each([
            ['the button of the loan', () => press(button('issue')!)],
            ['the button of the search', () => press(button('find')!)],
            ['Enter', () => enter(numberField())],
        ])('asks for a number when the field is empty and %s is used', async (_, act) => {
            await ready();
            await type(numberField(), '  ');
            one('[data-action="change-reader"]').focus();

            await act();
            // the released key reports the field once more
            numberField().dispatchEvent(new KeyboardEvent('keyup', {bubbles: true}));
            await settle();

            http.expectNone(() => true);
            expect(text('[aria-labelledby="issue-copy"] .issue__refusal')).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(focused()).toBe(numberField());

            await type(numberField(), 'I');
            expect(text('[aria-labelledby="issue-copy"] .issue__refusal')).toBe('');
        });

        // QA-035
        it('lets another reader be chosen', async () => {
            await ready();

            await press(one('[data-action="change-reader"]'));

            expect(focused()).toBe(readerField());
            expect(readerField().value).toBe('');
            expect(button('issue')).toBeNull();
        });
    });

    describe('what stops a loan', () => {
        // QA-036
        it.each(ISSUE_REFUSALS)('says the refusal %s in its own words and reads both again', async (code) => {
            await ready();
            await press(button('issue')!);

            await refuse(sent(), 409, code);

            expect(text('.issue__action [role="alert"]')).toBe(phrase(code));
            expect(page().textContent).not.toContain('server text');
            expect(page().textContent).not.toContain('copy-');
            expect(numberField().value).toBe(NUMBER);
            await reply(askedCopy(), copyLookup({version: 5}));
            await reply(askedLoans(), readerLoans(2));

            expect(text('.issue__action [role="alert"]')).toBe(phrase(code));
            expect(text('.issue__chosen .issue__name')).toContain('Lector 7');
            // the next try names the copy as it was read now
            await press(button('issue')!);
            expect(sent().request.body).toEqual({...LOAN_BODY, copyVersion: 5});
        });

        // F-7
        it('says what the re-read reader is refused for, not the older failure', async () => {
            await ready();
            await press(button('issue')!);
            await refuse(sent(), 409, 'copy-changed');

            await reply(askedCopy(), copyLookup({version: 5}));
            await reply(askedLoans(), readerLoans(2, {refusal: 'reader-blocked'}));

            expect(text('.issue__action [role="alert"]')).toBe(phrase('reader-blocked'));
            expect(button('issue')).toBeNull();
        });

        // QA-036
        it.each(['reader-blocked', 'reader-inactive', 'reader-overdue', 'reader-limit'] as const)(
            'says %s in the place of the button before anything is sent', async (refusal) => {
                await go('/issue');
                await find();
                await choose(readerLoans(5, {refusal}));

                expect(text('.issue__action [role="alert"]')).toBe(phrase(refusal));
                expect(button('issue')).toBeNull();
                expect(focused()).toBe(button('recheck'));

                await press(button('recheck')!);
                await reply(askedCopy(), copyLookup());
                await reply(askedLoans(), readerLoans(4));

                expect(text('.issue__action [role="alert"]')).toBe('');
                expect(focused()).toBe(numberField());
                expect(selected(numberField())).toBe(NUMBER);
            });

        // QA-010: the term is counted by the server, the page only writes the day it was given
        it.each([
            ['a summer loan', '2027-07-31', '31 jul 2027'],
            ['a regular loan', '2027-10-15', '15 oct 2027'],
        ])('T9 QA-010 shows the day the server gives for %s', async (_, nextDueDate, day) => {
            await go('/issue');
            await find();
            await choose(readerLoans(2, {nextDueDate}));

            expect(text('.issue__due')).toBe(`Devolver hasta el ${day}`);
        });

        // QA-010
        it.each(['reader-debt', 'reader-temporarily-blocked'] as const)(
            'T9 QA-010 lends nothing to a reader refused with %s', async (refusal) => {
                await go('/issue');
                await find();
                await choose(readerLoans(2, {refusal}));

                expect(text('.issue__action [role="alert"]')).toBe(phrase(refusal));
                expect(button('issue')).toBeNull();
                expect(focused()).toBe(button('recheck'));
                http.expectNone(({method}) => method === 'POST');
            });

        // QA-036
        it.each([
            ['BORROWED', 'copy-on-loan'],
            ['RESERVED', 'copy-reserved'],
            ['REPAIR', 'copy-in-repair'],
            ['WRITTEN_OFF', 'copy-written-off'],
        ] as const)('explains a copy that is %s under its number, which stays selected', async (status, code) => {
            await go('/issue');
            await choose();

            await find(copyLookup({status}));

            expect(text('[aria-labelledby="issue-copy"] .issue__refusal')).toBe(phrase(code));
            expect(button('issue')).toBeNull();
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);
            // Enter on the same number asks again, it lends nothing
            await enter(numberField());
            await reply(askedCopy(), copyLookup());
            expect(button('issue')).not.toBeNull();
        });

        // QA-036
        it('explains an unknown number under the field', async () => {
            await go('/issue');
            await type(numberField(), 'INV-2026-9999');
            await enter(numberField());

            await refuse(askedCopy(), 404);

            expect(text('[aria-labelledby="issue-copy"] .issue__refusal')).toBe(issue.NOT_FOUND);
            expect(page().querySelector('[data-action="retry-copy"]')).toBeNull();
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe('INV-2026-9999');

            await type(numberField(), NUMBER);
            await enter(numberField());
            const next = askedCopy();
            expect(text('[aria-labelledby="issue-copy"] .issue__refusal')).toBe('');
            await reply(next, copyLookup());
        });

        // QA-036
        it('reads both again when the copy or the reader is gone', async () => {
            await ready();
            await press(button('issue')!);

            await refuse(sent(), 404);

            expect(text('.issue__action [role="alert"]')).toBe(issue.GONE);
            await refuse(askedCopy(), 404);
            await refuse(askedLoans(), 404);
            expect(text('[aria-labelledby="issue-copy"] .issue__refusal')).toBe(issue.NOT_FOUND);
            expect(text('[aria-labelledby="issue-reader"] .issue__refusal')).toBe(sp.PAGES.READER.NOT_FOUND);
            expect(numberField().value).toBe(NUMBER);
            expect(button('issue')).toBeNull();
        });

        // QA-036
        it.each([
            [400, sp.ERRORS.SAVE_INVALID],
            [403, sp.ERRORS.SAVE_FORBIDDEN],
            [500, sp.ERRORS.SAVE_FAILED],
        ])('keeps everything on the screen after %i', async (status, words) => {
            await ready();
            button('issue')!.focus();
            await press(button('issue')!);

            await refuse(sent(), status);

            expect(text('.issue__action [role="alert"]')).toBe(words);
            expect(page().textContent).not.toContain('server text');
            expect(numberField().value).toBe(NUMBER);
            expect(text('.issue__chosen .issue__name')).toContain('Lector 7');
            expect(button('issue')!.disabled).toBe(false);
            http.expectNone(() => true);
        });

        // QA-036
        it.each(['no connection', 'no answer in time'])(
            'reads nothing again after %s and repeats the same loan', async (kind) => {
                await ready();
                await press(button('issue')!);
                const lost = sent();

                if (kind === 'no connection') {
                    await refuse(lost, 0);
                } else {
                    await settle(WRITE_TIMEOUT_MS);
                }

                expect(text('.issue__action [role="alert"]')).toBe(issue.NO_ANSWER);
                http.expectNone(() => true);

                await enter(numberField());
                const repeated = sent();
                expect(repeated.request.body).toEqual(LOAN_BODY);
                await reply(repeated, LENT, 200);
                expect(text('.issue__done p')).toContain('Libro 7');
                await reply(askedLoans(), readerLoans(3));
            });

        // QA-036
        it('offers to retry only in the block whose reading failed', async () => {
            await go('/issue');
            await type(numberField(), NUMBER);
            await enter(numberField());
            await refuse(askedCopy(), 500);

            expect(text('[aria-labelledby="issue-copy"] .issue__failure p')).toBe(issue.COPY_ERROR);
            expect(page().querySelector('[aria-labelledby="issue-reader"] .issue__failure')).toBeNull();
            await press(button('retry-copy')!);
            await reply(askedCopy(), copyLookup());

            await type(readerField(), 'lector');
            await settle(300);
            await refuse(askedReaders(), 500);
            expect(text('[aria-labelledby="issue-reader"] .issue__failure p')).toBe(sp.PAGES.READERS.ERROR);
            expect(text('.issue__found .issue__name')).toBe('Libro 7');
            await press(button('retry-matches')!);
            await reply(askedReaders(), readerPage([reader(7)]));

            await press(one('.issue__match'));
            await refuse(askedLoans(), 500);
            expect(text('[aria-labelledby="issue-reader"] .issue__failure p')).toBe(issue.READER_ERROR);
            expect(text('.issue__found .issue__name')).toBe('Libro 7');
            expect(button('issue')).toBeNull();
            await press(button('retry-reader')!);
            await reply(askedLoans(), readerLoans());
            expect(button('issue')).not.toBeNull();
        });

        // QA-036
        it('retries a reader of the address that could not be read', async () => {
            await go('/issue?reader=7');
            await refuse(http.expectOne(`${SERVER}/readers/7`), 500);
            await reply(askedLoans(), readerLoans());
            expect(text('[aria-labelledby="issue-reader"] .issue__failure p')).toBe(issue.READER_ERROR);

            await press(button('retry-reader')!);
            await reply(http.expectOne(`${SERVER}/readers/7`), readerDetails(7));
            await reply(askedLoans(), readerLoans());

            expect(text('.issue__chosen .issue__name')).toContain('Lector 7');
        });
    });

    // F-4
    describe('an answer that comes late', () => {
        const loose = (): string => selected(numberField());

        it('leaves alone the number that is typed while a loan is on its way', async () => {
            await ready();
            button('issue')!.focus();
            await press(button('issue')!);
            const request = sent();
            numberField().focus();
            await type(numberField(), 'INV-2026-00');

            await reply(request, LENT, 201);
            await reply(askedLoans(), readerLoans(3));

            expect(numberField().value).toBe('INV-2026-00');
            expect(loose()).toBe('');
            expect(focused()).toBe(numberField());
        });

        it('does not take the focus from where the person has gone', async () => {
            await ready();
            button('issue')!.focus();
            await press(button('issue')!);
            const request = sent();
            const elsewhere = one('[data-action="change-reader"]');
            elsewhere.focus();

            await reply(request, LENT, 201);
            await reply(askedLoans(), readerLoans(3));

            expect(focused()).toBe(elsewhere);
        });

        it('does not go to the button after a refusal when typing went on', async () => {
            await ready();
            await press(button('issue')!);
            await refuse(sent(), 409, 'copy-changed');
            numberField().focus();
            await type(numberField(), 'INV-2026-00');

            await reply(askedCopy(), copyLookup({version: 5}));
            await reply(askedLoans(), readerLoans(2));

            expect(focused()).toBe(numberField());
            expect(loose()).toBe('');
        });

        it('leaves the number typed while the books of a reader were read', async () => {
            await go('/issue');
            await find();
            await type(readerField(), 'lector');
            await settle(300);
            await reply(askedReaders(), readerPage([reader(7)]));
            await enter(readerField());
            const books = askedLoans();
            numberField().focus();
            await type(numberField(), 'INV-2026-00');

            await reply(books, readerLoans(2));

            expect(button('issue')).not.toBeNull();
            expect(focused()).toBe(numberField());
            expect(loose()).toBe('');
        });

        // F-8: Enter ends the typing, also when it has to be ignored
        const NEXT = 'INV-2026-0030';

        it.each([
            ['made', 201],
            ['refused', 500],
        ])('selects the number entered while a loan was being %s, so that it is typed over', async (_, status) => {
            await ready();
            numberField().focus();
            await enter(numberField());
            const request = sent();
            await type(numberField(), NEXT);
            await enter(numberField());
            http.expectNone(() => true);

            await reply(request, status === 201 ? LENT : {}, status);
            if (status === 201) {
                await reply(askedLoans(), readerLoans(3));
            }

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NEXT);
        });

        it('keeps the number entered while a loan was refused selected, not the button', async () => {
            await ready();
            numberField().focus();
            await enter(numberField());
            const request = sent();
            await type(numberField(), NEXT);
            await enter(numberField());

            await refuse(request, 409, 'copy-changed');
            await reply(askedCopy(), copyLookup({version: 5}));
            await reply(askedLoans(), readerLoans(2));

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NEXT);
        });

        it.each([
            ['accepted', 200],
            ['refused', 500],
        ])('selects the number entered while a book was being %s', async (_, status) => {
            await go('/return');
            await type(numberField(), NUMBER);
            await enter(numberField());
            await reply(askedCopy(), copyLookup({status: 'BORROWED', loan: LENT}));
            await enter(numberField());
            const request = http.expectOne(`${SERVER}/loans/7/return`);
            await type(numberField(), NEXT);
            await enter(numberField());
            http.expectNone(() => true);

            await reply(request, status === 200 ? {...LENT, returnedAt: '2026-12-26'} : {}, status);

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NEXT);
        });

        it.each([
            ['the key is only held down', async () => enter(numberField(), true)],
            ['typing goes on after it', async () => {
                await enter(numberField());
                await type(numberField(), `${NEXT}1`);
            }],
        ])('leaves the number alone when %s', async (_, act) => {
            await go('/return');
            await type(numberField(), NUMBER);
            await enter(numberField());
            await reply(askedCopy(), copyLookup({status: 'BORROWED', loan: LENT}));
            await enter(numberField());
            const request = http.expectOne(`${SERVER}/loans/7/return`);
            await type(numberField(), NEXT);
            await act();

            await reply(request, {...LENT, returnedAt: '2026-12-26'});

            expect(selected(numberField())).toBe('');
        });

        // F-9
        it('brings the start of the message of a loan into view and keeps the focus in the number', async () => {
            const scroll = Element.prototype.scrollIntoView as jest.Mock;
            await ready();
            numberField().focus();
            await enter(numberField());
            scroll.mockClear();

            await reply(sent(), LENT, 201);
            await reply(askedLoans(), readerLoans(3));

            expect(scroll.mock.contexts).toEqual([one('.issue__done')]);
            expect(scroll).toHaveBeenCalledWith({block: 'nearest'});
            expect(focused()).toBe(numberField());
        });

        it('does not move the page when the person has gone elsewhere', async () => {
            const scroll = Element.prototype.scrollIntoView as jest.Mock;
            await ready();
            button('issue')!.focus();
            await press(button('issue')!);
            one('[data-action="change-reader"]').focus();
            scroll.mockClear();

            await reply(sent(), LENT, 201);
            await reply(askedLoans(), readerLoans(3));

            expect(scroll).not.toHaveBeenCalled();
        });

        it('presses no button by the repeat of a held key', async () => {
            await ready();
            const held = (repeat: boolean): boolean => !button('issue')!.dispatchEvent(
                new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true, repeat}));

            expect(held(true)).toBe(true);
            expect(held(false)).toBe(false);
        });

        it.each([
            ['accepted', 200],
            ['refused', 500],
        ])('leaves alone the number that is typed while a book is being %s', async (_, status) => {
            await go('/return');
            await type(numberField(), NUMBER);
            await enter(numberField());
            await reply(askedCopy(), copyLookup({status: 'BORROWED', loan: LENT}));
            await enter(numberField());
            const request = http.expectOne(`${SERVER}/loans/7/return`);
            await type(numberField(), 'INV-2026-00');

            await reply(request, status === 200 ? {...LENT, returnedAt: '2026-12-26'} : {}, status);

            expect(numberField().value).toBe('INV-2026-00');
            expect(loose()).toBe('');
        });

        it('does not take the focus back to the number after a return when the person has gone on', async () => {
            await go('/return');
            await type(numberField(), NUMBER);
            await enter(numberField());
            await reply(askedCopy(), copyLookup({status: 'BORROWED', loan: LENT}));
            await enter(numberField());
            const request = http.expectOne(`${SERVER}/loans/7/return`);
            const elsewhere = one('.return__card a');
            elsewhere.focus();

            await reply(request, {}, 500);

            expect(focused()).toBe(elsewhere);
        });

        /** A press takes the focus to the button; the click of a mouse counts its presses, that of a key none. */
        async function click(element: HTMLElement, detail: number): Promise<void> {
            element.focus();
            element.dispatchEvent(new MouseEvent('click', {bubbles: true, detail}));
            await settle();
        }

        /** How the button is pressed. */
        const presses = [['with a mouse', 1], ['from the keyboard', 0]] as const;

        /** The button of the main action, and the request it sends. */
        const actions = [
            ['loan', 'issue', async () => {
                await ready();

                return () => sent();
            }],
            ['return', 'accept', async () => {
                await go('/return');
                await find(copyLookup({status: 'BORROWED', loan: LENT}));

                return () => http.expectOne(`${SERVER}/loans/7/return`);
            }],
        ] as const;

        // QA-038
        describe.each(presses)('a button pressed %s', (_, detail) => {
            it.each(actions)('takes a scan made while the %s is on its way', async (__, action, open) => {
                const asked = await open();
                const down = new MouseEvent('pointerdown', {bubbles: true, cancelable: true});
                // cancelled, so that a second press, on the button that is off, does not drop the focus
                expect(button(action)!.dispatchEvent(down)).toBe(false);
                await click(button(action)!, detail);
                const request = asked();

                // where a scanner types: the whole number is selected, so the next one replaces it
                expect(focused()).toBe(numberField());
                expect(selected(numberField())).toBe(NUMBER);

                await type(numberField(), 'INV-2026-0008');
                await enter(numberField());
                await refuse(request, 500);

                expect(numberField().value).toBe('INV-2026-0008');
                expect(selected(numberField())).toBe('INV-2026-0008');
                expect(focused()).toBe(numberField());
            });
        });

        // QA-038, F-16: one rule for where the focus goes after a failure
        it.each([
            ['the keyboard', 0],
            ['a mouse', 1],
        ] as const)('selects the number when a loan started with %s failed and nothing was typed', async (_, detail) => {
            await ready();
            await click(button('issue')!, detail);

            await refuse(sent(), 500);

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);
        });

        // F-16
        it('selects the number when a second Enter came while a loan from the keyboard was on its way', async () => {
            await ready();
            await click(button('issue')!, 0);
            const request = sent();

            await enter(numberField());
            http.expectNone(`${SERVER}/loans`);
            await refuse(request, 500);

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);
        });

        // F-16
        it('leaves what was typed alone when a loan from the keyboard failed', async () => {
            await ready();
            await click(button('issue')!, 0);
            const request = sent();
            await type(numberField(), 'INV-2026-00');

            await refuse(request, 500);

            expect(numberField().value).toBe('INV-2026-00');
            expect(selected(numberField())).toBe('');
        });

        // QA-038
        it.each([
            ['Find', () => press(button('find')!)],
            ['Enter', () => enter(numberField())],
        ])('takes a scan made while a copy asked for with %s is on its way', async (_, ask) => {
            await go('/issue');
            await type(numberField(), NUMBER);
            button('find')!.focus();
            await ask();
            const first = askedCopy();

            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);

            await type(numberField(), 'INV-2026-0008');
            await enter(numberField());
            const second = askedCopy();

            expect(first.cancelled).toBe(true);
            expect(second.request.params.get('inventoryNumber')).toBe('INV-2026-0008');
            await reply(second, copyLookup({inventoryNumber: 'INV-2026-0008'}));
        });
    });

    describe('the session and repeated presses', () => {
        // QA-038
        it('sends one loan however often it is pressed', async () => {
            await ready();

            await press(button('issue')!);
            await press(button('issue')!);
            await enter(numberField());
            await press(button('find')!);

            const request = sent();
            http.expectNone(() => true);
            await reply(request, LENT, 201);
            await reply(askedLoans(), readerLoans(3));
        });

        // QA-038
        it('says in a message of the app how a loan ended when the page was left', async () => {
            await ready();
            await press(button('issue')!);
            const request = sent();
            await go('/other');

            await reply(request, LENT, 201);

            expect(toast).toHaveBeenCalledWith(
                '«Libro 7» (INV-\u20602026-\u20600007) prestado a Lector 7. Devolver hasta el 9 ene 2027.');
        });

        // QA-038
        it('says also that a loan was not made when the page was left', async () => {
            await ready();
            await press(button('issue')!);
            const request = sent();
            await go('/other');

            await refuse(request, 409, 'reader-limit');

            expect(toast).toHaveBeenCalledWith(phrase('reader-limit'), 'Lector 7', 'error');
        });

        // F-6: the button to press again is gone with the page
        it.each(['no connection', 'no answer in time'])(
            'does not ask to press again when the page was left and there was %s', async (kind) => {
                await ready();
                await press(button('issue')!);
                const request = sent();
                await go('/other');

                if (kind === 'no connection') {
                    await refuse(request, 0);
                } else {
                    await settle(WRITE_TIMEOUT_MS);
                }

                expect(toast).toHaveBeenCalledWith(sp.ERRORS.SAVE_NO_ANSWER, 'Lector 7', 'error');
            });

        // QA-038
        it.each([
            ['a sign-out', () => logOut()],
            ['another user', () => loginSuccess({user: ADMIN} as Parameters<typeof loginSuccess>[0])],
        ])('shows nothing about the reader after %s', async (_, action) => {
            await ready();
            await press(button('issue')!);
            const request = sent();
            await go('/other');
            TestBed.inject(Store).dispatch(action());

            await reply(request, LENT, 201);

            expect(toast).not.toHaveBeenCalled();
        });
    });

    describe('the page of a return', () => {
        const words = sp.PAGES.RETURN;
        const late = (days: number): string =>
            days === 1 ? words.OVERDUE_ONE : words.OVERDUE_MANY.replace('{{days}}', String(days));
        const lent = (data: Parameters<typeof loan>[1] = {}) =>
            copyLookup({status: 'BORROWED', loan: {...LENT, ...data}});
        const returned = (id = 7): TestRequest =>
            http.expectOne({url: `${SERVER}/loans/${id}/return`, method: 'POST'});
        const under = (): string => text('.return__search ~ .return__refusal:not(.return__outcome)');
        const outcome = (): string => text('.return__outcome');

        /** A lent copy is found by its number. */
        async function scan(data = lent(), typed = NUMBER): Promise<void> {
            await type(numberField(), typed);
            await enter(numberField());
            await reply(askedCopy(), data);
        }

        async function ready(data = lent()): Promise<void> {
            await go('/return');
            await scan(data);
        }

        // QA-037
        it('finds the book on Enter and accepts it when the same number comes again', async () => {
            await go('/return');
            expect(focused()).toBe(numberField());

            await type(numberField(), '  inv-2026-0007 ');
            await enter(numberField());
            const asked = askedCopy();
            expect(asked.request.params.get('inventoryNumber')).toBe(NUMBER);
            await reply(asked, lent());

            expect(text('.return__state')).toBe(words.ON_TIME);
            expect(text('.return__name')).toBe('Libro 7');
            expect(text('.return__card')).toContain('Autora');
            expect(text('.return__card')).toContain(NUMBER);
            expect(one('.return__card a').getAttribute('href')).toBe('/readers/7');
            expect(text('.return__card a')).toBe('Lector 7 · RD-00007');
            expect(texts('.return__days span')).toEqual(['Prestado el 26 dic 2026', 'Vence el 9 ene 2027']);
            expect(text('[role="status"]')).toContain('Libro 7, Lector 7,');
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(numberField().value);
            http.expectNone(() => true);

            await type(numberField(), 'Inv-2026-0007  ');
            await enter(numberField());

            const request = returned();
            expect(request.request.body).toBeNull();
            await reply(request, {...LENT, returnedAt: '2026-12-26'});

            expect(numberField().value).toBe('');
            expect(focused()).toBe(numberField());
            expect(page().querySelector('.return__card')).toBeNull();
            expect(under()).toBe('');
            expect(texts('.return__item').map((item) => item.replace(/\s+/g, ' ')))
                .toEqual([`Libro 7 · ${NUMBER} · Lector 7 · ${words.ON_TIME}`]);
        });

        // QA-037
        it.each([1, 3])('says first that a book is late by %i, in words and colour', async (days) => {
            await ready(lent({overdueDays: days}));

            const first = one('.return__card').firstElementChild!;
            expect(first.textContent!.trim()).toBe(late(days));
            expect(first.querySelector('.record__mark--blocked')).not.toBeNull();
            expect(text('.return__card')).not.toMatch(/€|\$/);

            await enter(numberField());
            await reply(returned(), {...LENT, returnedAt: '2026-12-26', overdueDays: days});

            expect(text('.return__item .return__late')).toBe(late(days));
        });

        // QA-037
        it('accepts nothing while the search is on its way or a key is held down', async () => {
            await go('/return');
            await type(numberField(), NUMBER);
            await enter(numberField());
            const first = askedCopy();
            await enter(numberField());
            http.expectNone(() => true);
            await reply(first, lent());

            await enter(numberField(), true);
            http.expectNone(() => true);

            await type(numberField(), 'INV-2026-0008');
            await enter(numberField());
            const second = askedCopy();
            expect(second.request.params.get('inventoryNumber')).toBe('INV-2026-0008');
            await enter(numberField());
            http.expectNone(() => true);
            await reply(second, lent({id: 8, inventoryNumber: 'INV-2026-0008'}));
            await enter(numberField());
            returned(8);
        });

        // QA-037
        it('does with the button what Enter does', async () => {
            await ready();

            await type(numberField(), 'INV-2026-0008');
            await press(button('accept')!);
            const next = askedCopy();
            expect(next.request.params.get('inventoryNumber')).toBe('INV-2026-0008');
            await reply(next, lent({id: 8, inventoryNumber: 'INV-2026-0008'}));

            await press(button('accept')!);
            await reply(returned(8), loan(8, {inventoryNumber: 'INV-2026-0008', returnedAt: '2026-12-26'}));

            expect(numberField().value).toBe('');
            expect(focused()).toBe(numberField());
        });

        // F-5
        it.each([
            ['the button to accept', () => press(button('accept')!)],
            ['the button of the search', () => press(button('find')!)],
            ['Enter', () => enter(numberField())],
        ])('asks for a number when the field is empty and %s is used', async (_, act) => {
            await ready();
            await type(numberField(), '');
            one('.return__card a').focus();

            await act();
            numberField().dispatchEvent(new KeyboardEvent('keyup', {bubbles: true}));
            await settle();

            http.expectNone(() => true);
            expect(under()).toBe(sp.ERRORS.FIELD_REQUIRED);
            expect(focused()).toBe(numberField());

            await type(numberField(), 'I');
            expect(under()).toBe('');
        });

        // F-6
        it('does not ask to press again when the page was left and no answer came', async () => {
            await ready();
            await enter(numberField());
            const request = returned();
            await go('/other');

            await refuse(request, 0);

            expect(toast).toHaveBeenCalledWith(sp.ERRORS.SAVE_NO_ANSWER, 'Lector 7', 'error');
        });

        // QA-037
        it('explains a copy that is not lent and an unknown number under the field', async () => {
            await go('/return');
            await scan(copyLookup());

            expect(under()).toBe(words.NOT_LENT);
            expect(page().querySelector('.return__card')).toBeNull();
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);
            // Enter on the same number asks again, it accepts nothing
            await enter(numberField());
            await reply(askedCopy(), copyLookup());

            await type(numberField(), 'INV-2026-9999');
            await enter(numberField());
            await refuse(askedCopy(), 404);

            expect(under()).toBe(words.NOT_FOUND);
            expect(page().querySelector('[data-action="retry"]')).toBeNull();
            expect(selected(numberField())).toBe('INV-2026-9999');
        });

        // QA-037
        it('keeps the last ten accepted books, the newest first', async () => {
            await go('/return');

            for (let id = 1; id <= 11; id++) {
                const number = `INV-2026-${String(id).padStart(4, '0')}`;
                await scan(lent({id, inventoryNumber: number}), number);
                await enter(numberField());
                await reply(returned(id), loan(id, {inventoryNumber: number, returnedAt: '2026-12-26'}));
            }

            expect(all('.return__item')).toHaveLength(10);
            expect(texts('.return__item')[0]).toContain('Libro 11 ·');
            expect(texts('.return__item')[9]).toContain('Libro 2 ·');
        });

        it('takes away the standing of the reader before when the book of another is searched for', async () => {
            const other = 'INV-2026-0008';
            const second = {id: 8, ticket: 'RD-00008', name: 'Lector 8'};
            await ready();
            await enter(numberField());
            await reply(returned(), loan(7, {inventoryNumber: NUMBER, returnedAt: '2026-12-26'}));
            expect(text('.standing h2')).toContain('Lector 7');

            await scan(lent({id: 8, inventoryNumber: other, reader: second}), other);

            expect(page().querySelector('app-reader-standing')).toBeNull();

            await enter(numberField());
            await reply(returned(8), loan(8, {inventoryNumber: other, reader: second, returnedAt: '2026-12-26'}));
            expect(text('.standing h2')).toContain('Lector 8');
        });

        // QA-037
        it('says that the loan is gone and reads the copy again', async () => {
            await ready();
            await enter(numberField());

            await refuse(returned(), 404);

            expect(outcome()).toBe(words.GONE);
            await reply(askedCopy(), copyLookup());
            expect(under()).toBe(words.NOT_LENT);
            expect(outcome()).toBe(words.GONE);
            expect(numberField().value).toBe(NUMBER);
        });

        // QA-037
        it.each([
            [400, sp.ERRORS.SAVE_INVALID],
            [403, sp.ERRORS.SAVE_FORBIDDEN],
            [500, sp.ERRORS.SAVE_FAILED],
        ])('keeps the book on the screen after %i', async (status, message) => {
            await ready();
            await press(button('accept')!);

            await refuse(returned(), status);

            expect(outcome()).toBe(message);
            expect(page().textContent).not.toContain('server text');
            expect(text('.return__name')).toBe('Libro 7');
            expect(numberField().value).toBe(NUMBER);
            expect(focused()).toBe(numberField());
            expect(button('accept')!.disabled).toBe(false);
            http.expectNone(() => true);
        });

        // QA-037
        it.each(['no connection', 'no answer in time'])(
            'reads nothing again after %s and repeats the same return', async (kind) => {
                await ready();
                await enter(numberField());
                const lost = returned();

                if (kind === 'no connection') {
                    await refuse(lost, 0);
                } else {
                    await settle(WRITE_TIMEOUT_MS);
                }

                expect(outcome()).toBe(words.NO_ANSWER);
                http.expectNone(() => true);

                await enter(numberField());
                await reply(returned(), {...LENT, returnedAt: '2026-12-26'});

                expect(all('.return__item')).toHaveLength(1);
                expect(outcome()).toBe('');
            });

        // QA-037
        it('offers to search again when the copy could not be read', async () => {
            await go('/return');
            await type(numberField(), NUMBER);
            await enter(numberField());
            await refuse(askedCopy(), 500);

            expect(text('.return__failure p')).toBe(words.ERROR);
            expect(under()).toBe('');

            await press(button('retry')!);
            await reply(askedCopy(), lent());

            expect(text('.return__name')).toBe('Libro 7');
            expect(focused()).toBe(numberField());
        });

        // QA-038
        it('sends one return however often it is pressed', async () => {
            await ready();

            await press(button('accept')!);
            await press(button('accept')!);
            await enter(numberField());
            await press(button('find')!);

            const request = returned();
            http.expectNone(() => true);
            await reply(request, {...LENT, returnedAt: '2026-12-26'});
        });

        // QA-038
        it('says in a message of the app how a return ended when the page was left', async () => {
            await ready();
            await enter(numberField());
            const request = returned();
            await go('/other');

            await reply(request, {...LENT, returnedAt: '2026-12-26'});

            expect(toast).toHaveBeenCalledWith('«Libro 7» (INV-\u20602026-\u20600007) devuelto por Lector 7.');
        });

        // QA-038
        it('says also that a book was not accepted when the page was left', async () => {
            await ready();
            await enter(numberField());
            const request = returned();
            await go('/other');

            await refuse(request, 500);

            expect(toast).toHaveBeenCalledWith(sp.ERRORS.SAVE_FAILED, 'Lector 7', 'error');
        });

        // QA-038
        it.each([
            ['a sign-out', () => logOut()],
            ['another user', () => loginSuccess({user: ADMIN} as Parameters<typeof loginSuccess>[0])],
        ])('shows nothing about the reader of a return after %s', async (_, action) => {
            await ready();
            await enter(numberField());
            const request = returned();
            await go('/other');
            TestBed.inject(Store).dispatch(action());

            await reply(request, {...LENT, returnedAt: '2026-12-26'});

            expect(toast).not.toHaveBeenCalled();
        });

        // QA-051
        it.each([
            [1, 'Overdue by 1 day'],
            [4, 'Overdue by 4 days'],
        ])('writes the page in English with English days, late by %i', async (days, message) => {
            TestBed.inject(TranslateService).use('en');

            await ready(lent({overdueDays: days}));

            expect(text('.return__title')).toBe(en.PAGES.RETURN.TITLE);
            expect(text('.return__state')).toBe(message);
            expect(texts('.return__days span')).toEqual(['Issued on 26 Dec 2026', 'Due on 9 Jan 2027']);
            expect(page().textContent).not.toContain('PAGES.');
        });

        describe('a fine written down at the return', () => {
            const TEMPLATES = [{code: 'COVER_MINOR', labelKey: 'fines.templates.coverMinor', type: 'DAMAGE',
                suggestedAmount: '3.00', replacementCostRequired: false},
            {code: 'LOST', labelKey: 'fines.templates.lost', type: 'LOST', suggestedAmount: null,
                replacementCostRequired: true}];
            const RESULT = fine({loanId: 7, inventoryNumber: NUMBER, bookTitle: 'Libro 7'});
            const flat = (selector: string): string => text(selector).replace(/[ \t\r\n\u00a0]+/g, ' ');

            async function fill(selector: string, value: string, event = 'input'): Promise<void> {
                const field = document.querySelector<HTMLInputElement>(selector)!;
                field.value = value;
                field.dispatchEvent(new Event(event));
                await settle(20);
            }

            /** The window of the book on the screen, with its templates read. */
            async function openWindow(action: 'assess' | 'lost'): Promise<void> {
                await ready();
                await press(button(action)!);
                await reply(http.expectOne(`${SERVER}/damage-templates`), TEMPLATES);
            }

            async function confirm(): Promise<void> {
                document.querySelector<HTMLButtonElement>('[data-action="confirm-assessment"] button')!.click();
                await settle(20);
            }

            // QA-006
            it('T9 QA-006 takes a damaged book back with its fine and says for whom to set it aside', async () => {
                await openWindow('assess');
                await fill('#damage-template', 'COVER_MINOR', 'change');
                await confirm();

                const request = http.expectOne({url: `${SERVER}/loans/7/return`, method: 'POST'});
                expect(request.request.body).toEqual({assessment:
                    {templateCode: 'COVER_MINOR', amount: '3.00', amountChangeReason: null, description: null}});
                await reply(request, {assessment: RESULT, standing: standing(), overdueDays: 2, setAside: setAside(9)});
                await settle(500);

                expect(text('.return__hold-name')).toBe('Lector 9');
                expect(text('.return__hold')).toContain(NUMBER);
                expect(flat('.return__item .return__hold-item')).toBe('Apartar para Lector 9, hasta el 29 dic 2026');
                expect(text('.return__item .return__late')).toBe(late(2));
                expect(flat('[data-field="assessed"]')).toContain(`Devuelto con daños: Libro 7 · ${NUMBER}`);
                expect(flat('.return__amount')).toBe('Multa impuesta: 3,00 €');
                expect(page().querySelector('app-reader-standing')).not.toBeNull();
                expect(button('accept')).toBeNull();
                expect(numberField().value).toBe('');
                expect(focused()).toBe(numberField());
            });

            // QA-007
            it('T9 QA-007 writes a book down as lost, which is not counted among those accepted', async () => {
                await openWindow('lost');
                await fill('#assessment-amount', '25');
                await fill('#assessment-description', 'Perdido en un viaje');
                await confirm();

                const request = http.expectOne({url: `${SERVER}/loans/7/lost`, method: 'POST'});
                expect(request.request.body)
                    .toEqual({templateCode: 'LOST', amount: '25.00', description: 'Perdido en un viaje'});
                await reply(request, {
                    assessment: {...RESULT, type: 'LOST', amount: '25.00'}, standing: standing(),
                });
                await settle(500);

                expect(flat('[data-field="assessed"]'))
                    .toContain(`Pérdida registrada, el ejemplar queda dado de baja: Libro 7 · ${NUMBER}`);
                expect(flat('.return__amount')).toBe('Multa impuesta: 25,00 €');
                expect(page().querySelector('.return__accepted, .return__hold, .return__card button')).toBeNull();
                expect(numberField().value).toBe('');
                expect(focused()).toBe(numberField());
            });
        });

        describe('a book that somebody waits for', () => {
            const WAITED = {...LENT, returnedAt: '2026-12-26', setAside: setAside(9)};
            const flat = (selector: string): string => text(selector).replace(/[ \t\r\n]+/g, ' ');

            // QA-040
            it('QA-040 says first for whom to set the book aside and leaves the cursor in the empty field', async () => {
                await ready();
                await enter(numberField());

                await reply(returned(), WAITED);

                expect(text('.return__hold-label')).toBe(words.HOLD.LABEL);
                expect(text('.return__hold-name')).toBe('Lector 9');
                expect(text('.return__hold .return__number')).toBe('RD-00009');
                expect(text('.return__hold-until')).toBe('Recoger hasta el 29 dic 2026');
                expect(text('.return__hold')).toContain('Libro 7');
                expect(text('.return__hold')).toContain(NUMBER);
                expect(page().querySelector('.return__card')).toBeNull();
                expect(flat('[role="status"]')).toContain('Apartar para Lector 9, hasta el 29 dic 2026');
                expect(flat('.return__item .return__hold-item')).toBe('Apartar para Lector 9, hasta el 29 dic 2026');
                expect(numberField().value).toBe('');
                expect(focused()).toBe(numberField());
                http.expectNone(() => true);
            });

            // QA-050 / UI-3
            it('QA-050 puts the name and the day above the list of accepted books, in a heading', async () => {
                await ready();
                await enter(numberField());

                await reply(returned(), WAITED);

                const hold = one('.return__hold');
                const accepted = one('.return__accepted');

                expect(one('.return__hold-name').tagName).toBe('H2');
                expect(hold.compareDocumentPosition(accepted) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
                expect(focused()).toBe(numberField());
                expect(numberField().value).toBe('');
            });

            // QA-040
            it('QA-040 takes the next scan at once: the card goes, the line to set aside stays among those accepted',
                async () => {
                    await ready();
                    await enter(numberField());
                    await reply(returned(), WAITED);

                    await type(numberField(), 'INV-2026-0008');
                    await enter(numberField());
                    const next = askedCopy();
                    expect(next.request.params.get('inventoryNumber')).toBe('INV-2026-0008');
                    await reply(next, lent({id: 8, inventoryNumber: 'INV-2026-0008'}));

                    expect(page().querySelector('.return__hold')).toBeNull();
                    expect(text('.return__name')).toBe('Libro 7');
                    expect(flat('.return__item .return__hold-item')).toBe('Apartar para Lector 9, hasta el 29 dic 2026');
                    expect(focused()).toBe(numberField());
                });

            // QA-040
            it('QA-040 says nothing of a hold for a book that nobody waits for', async () => {
                await ready();
                await enter(numberField());

                await reply(returned(), {...LENT, returnedAt: '2026-12-26'});

                expect(page().querySelector('.return__hold, .return__hold-item')).toBeNull();
            });

            // QA-040
            it('QA-040 says for whom the book is set aside also in a message of the app when the page was left',
                async () => {
                    await ready();
                    await enter(numberField());
                    const request = returned();
                    await go('/other');

                    await reply(request, WAITED);

                    expect(toast).toHaveBeenCalledWith(
                        '«Libro 7» (INV-⁠2026-⁠0007) devuelto por Lector 7. Apartar para Lector 9, hasta el 29 dic 2026.');
                });

            // QA-040
            it('QA-040 says for whom a scanned copy that is not lent is set aside', async () => {
                await go('/return');
                await scan(copyLookup({status: 'RESERVED', setAside: setAside(9)}));

                expect(under()).toBe(
                    'Este ejemplar no está prestado. Está apartado para Lector 9 · RD-00009, hasta el 29 dic 2026.');
                expect(page().querySelector('.return__card')).toBeNull();
                expect(focused()).toBe(numberField());
            });

            // QA-040
            it('QA-040 writes the hold in English, with an English day', async () => {
                TestBed.inject(TranslateService).use('en');
                await ready();
                await enter(numberField());

                await reply(returned(), WAITED);

                expect(text('.return__hold-label')).toBe(en.PAGES.RETURN.HOLD.LABEL);
                expect(text('.return__hold-until')).toBe('Pick up by 29 Dec 2026');
                expect(page().textContent).not.toContain('PAGES.');
            });
        });
    });

    describe('a copy that is set aside', () => {
        const heldCopy = (readerId = 7) => copyLookup({status: 'RESERVED', setAside: setAside(readerId)});
        const heldLine = (): string => text('.issue__held').replace(/[ \t\r\n]+/g, ' ');
        const underNumber = (): string => text('[aria-labelledby="issue-copy"] .issue__refusal');
        const ninth = loan(7, {inventoryNumber: NUMBER, reader: {id: 9, ticket: 'RD-00009', name: 'Lector 9'}});

        // QA-030
        it('QA-030 lets a scan that comes while the number of the address is searched for replace it, at once',
            async () => {
                await go('/issue?copy=INV-2026-0007');
                const first = askedCopy();

                expect(focused()).toBe(numberField());
                expect(selected(numberField())).toBe(NUMBER);

                await type(numberField(), 'INV-2026-0008');
                await enter(numberField());

                expect(first.cancelled).toBe(true);
                expect(askedCopy().request.params.get('inventoryNumber')).toBe('INV-2026-0008');
                expect(numberField().value).toBe('INV-2026-0008');
            });

        // QA-043
        it('QA-043 loses no scan that comes at once after the page of a copy and a reader was opened', async () => {
            await go('/issue?copy=INV-2026-0007&reader=7');
            // nothing has been answered yet
            const first = askedCopy();
            expect(focused()).toBe(numberField());

            await type(numberField(), 'INV-2026-0008');
            await enter(numberField());
            expect(first.cancelled).toBe(true);
            await reply(askedCopy(), copyLookup({inventoryNumber: 'INV-2026-0008'}));

            expect(numberField().value).toBe('INV-2026-0008');
            expect(text('.issue__found')).toContain('INV-2026-0008');
            expect(focused()).toBe(readerField());
            http.expectNone(`${SERVER}/loans`);
        });

        // QA-030
        it('QA-030 takes the reader of the address away when another number is found before the pair was shown',
            async () => {
                await go('/issue?copy=INV-2026-0007&reader=7');
                askedCopy();

                await type(numberField(), 'INV-2026-0008');
                await enter(numberField());
                await reply(askedCopy(), copyLookup({inventoryNumber: 'INV-2026-0008'}));

                expect(page().querySelector('.issue__chosen')).toBeNull();
                expect(readerField().value).toBe('');
                expect(button('issue')).toBeNull();
            });

        // QA-030
        it('QA-030 keeps the reader when the pair was shown, and when the address has a reader and no number',
            async () => {
                await go('/issue?copy=INV-2026-0007&reader=7');
                await reply(askedCopy(), copyLookup());
                await reply(http.expectOne(`${SERVER}/readers/7`), readerDetails(7));
                await reply(askedLoans(), readerLoans());
                await find(copyLookup({inventoryNumber: 'INV-2026-0008'}), 'INV-2026-0008');

                expect(text('.issue__chosen .issue__name')).toBe('Lector 7 · RD-00007');

                await go('/other');
                await go('/issue?reader=7');
                await reply(http.expectOne(`${SERVER}/readers/7`), readerDetails(7));
                await reply(askedLoans(), readerLoans());
                await find();

                expect(text('.issue__chosen .issue__name')).toBe('Lector 7 · RD-00007');
            });

        // QA-030
        it('QA-030 says for whom a copy is set aside and offers no loan while nobody is chosen', async () => {
            await go('/issue');
            await find(heldCopy(9));

            expect(text('.issue__found .record__mark')).toBe(sp.PAGES.BOOK.STATUS.RESERVED);
            expect(one('.issue__found .record__mark').classList).toContain('record__mark--held');
            expect(heldLine()).toBe('Apartado para Lector 9 · RD-00009, hasta el 29 dic 2026');
            expect(underNumber()).toBe('');
            expect(button('take-held')!.textContent!.trim()).toBe(issue.TAKE_HELD);
            expect(button('issue')).toBeNull();
            // the cursor stays in the number, selected
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);
        });

        // QA-030
        it('QA-030 lends a copy that is set aside to the reader it is set aside for, without a refusal', async () => {
            await go('/issue');
            await find(heldCopy(7));
            await choose();

            expect(underNumber()).toBe('');
            expect(button('take-held')).toBeNull();
            expect(button('issue')).not.toBeNull();
            expect(heldLine()).toBe('Apartado para Lector 7 · RD-00007, hasta el 29 dic 2026');

            await enter(numberField());

            expect(sent().request.body).toEqual(LOAN_BODY);
        });

        // QA-030
        it('QA-030 refuses a copy that is set aside for somebody else, says for whom and offers to take that reader',
            async () => {
                await go('/issue');
                await find(heldCopy(9));
                await choose();

                expect(underNumber()).toBe(issue.REFUSAL.COPY_RESERVED_OTHER);
                expect(heldLine()).toBe('Apartado para Lector 9 · RD-00009, hasta el 29 dic 2026');
                expect(button('issue')).toBeNull();
                expect(button('take-held')).not.toBeNull();

                // Enter asks about the copy again, it lends nothing
                await enter(numberField());
                http.expectNone(`${SERVER}/loans`);
                await reply(askedCopy(), heldCopy(9));
                expect(button('issue')).toBeNull();
            });

        // QA-041
        it('QA-041 takes the reader of the copy, keeps the cursor in the number and lends on Enter', async () => {
            await go('/issue');
            await find(heldCopy(9));
            await choose();

            await press(button('take-held')!);
            await reply(askedLoans(9), readerLoans(1));

            expect(text('.issue__chosen .issue__name')).toBe('Lector 9 · RD-00009');
            expect(button('take-held')).toBeNull();
            expect(underNumber()).toBe('');
            expect(button('issue')).not.toBeNull();
            expect(focused()).toBe(numberField());
            expect(selected(numberField())).toBe(NUMBER);

            await enter(numberField());
            const request = sent();
            expect(request.request.body).toEqual({...LOAN_BODY, readerId: 9});
            await reply(request, ninth, 201);

            expect(text('.issue__done p')).toContain('prestado a Lector 9');
            expect(focused()).toBe(numberField());
            expect(numberField().value).toBe('');
            await reply(askedLoans(9), readerLoans(2));
        });

        // QA-041
        it('QA-041 does not let the press of a pointer take the focus from the number', async () => {
            await go('/issue');
            await find(heldCopy(9));

            const pointer = new Event('pointerdown', {bubbles: true, cancelable: true});
            button('take-held')!.dispatchEvent(pointer);
            expect(pointer.defaultPrevented).toBe(true);

            await press(button('take-held')!);
            await reply(askedLoans(9), readerLoans(0));

            expect(focused()).toBe(numberField());
            expect(button('issue')).not.toBeNull();
        });

        // QA-041
        it('QA-041 says what became of the copy the reader had set aside, when another one was lent', async () => {
            await ready();
            await press(button('issue')!);

            await reply(sent(), {...LENT, freedCopy: {inventoryNumber: 'INV-2026-0002', status: 'AVAILABLE'}}, 201);

            expect(texts('.issue__done p')).toEqual([
                '«Libro 7» (INV-⁠2026-⁠0007) prestado a Lector 7. Devolver hasta el 9 ene 2027.',
                'Su reserva queda cumplida. El ejemplar que tenía apartado, INV-⁠2026-⁠0002, queda disponible: ' +
                'devuélvelo a la estantería.',
            ]);
            await reply(askedLoans(), readerLoans(3));
        });

        // QA-041
        it('QA-041 says to whom the copy that the reader had set aside goes now', async () => {
            await ready();
            await press(button('issue')!);

            await reply(sent(), {
                ...LENT,
                freedCopy: {inventoryNumber: 'INV-2026-0002', status: 'RESERVED', setAside: setAside(9)},
            }, 201);

            expect(texts('.issue__done p')[1]).toBe(
                'Su reserva queda cumplida. El ejemplar que tenía apartado, INV-⁠2026-⁠0002, se aparta ahora ' +
                'para Lector 9 · RD-00009, hasta el 29 dic 2026.');
            await reply(askedLoans(), readerLoans(3));
        });

        // QA-041
        it('QA-041 says what became of that copy in a message of the app when the page was left', async () => {
            await ready();
            await press(button('issue')!);
            const request = sent();
            await go('/other');

            await reply(request, {...LENT, freedCopy: {inventoryNumber: 'INV-2026-0002', status: 'AVAILABLE'}}, 201);

            expect(toast).toHaveBeenCalledWith(
                '«Libro 7» (INV-⁠2026-⁠0007) prestado a Lector 7. Devolver hasta el 9 ene 2027. ' +
                'Su reserva queda cumplida. El ejemplar que tenía apartado, INV-⁠2026-⁠0002, queda disponible: ' +
                'devuélvelo a la estantería.');
        });

        // QA-041
        it('QA-041 says nothing of a freed copy after a loan that freed none', async () => {
            await ready();
            await press(button('issue')!);

            await reply(sent(), LENT, 201);

            expect(texts('.issue__done p')).toHaveLength(1);
            await reply(askedLoans(), readerLoans(3));
        });

        // QA-030
        it('QA-030 writes the held copy in English, with an English day', async () => {
            TestBed.inject(TranslateService).use('en');
            await go('/issue');
            await find(heldCopy(9));
            await choose();

            expect(heldLine()).toBe('Set aside for Lector 9 · RD-00009, until 29 Dec 2026');
            expect(underNumber()).toBe(en.PAGES.ISSUE.REFUSAL.COPY_RESERVED_OTHER);
            expect(page().textContent).not.toContain('PAGES.');
        });
    });

    describe('the words', () => {
        // QA-051
        it('has the same keys in both languages', () => {
            expect(keysOf(en).sort()).toEqual(keysOf(sp).sort());
        });

        // QA-051
        it.each([['es', sp], ['en', en]])('writes a delay the same way on every page in %s', (_, words) => {
            const {RETURN, READER: card, BOOK} = words.PAGES;

            for (const page of [card, BOOK]) {
                expect([page.OVERDUE_ONE, page.OVERDUE_MANY]).toEqual([RETURN.OVERDUE_ONE, RETURN.OVERDUE_MANY]);
                expect(page.DUE).toBe(RETURN.DUE);
            }

            expect(RETURN.OVERDUE_ONE).not.toContain('{{days}}');
            expect(RETURN.OVERDUE_MANY).toContain('{{days}}');
        });

        // QA-051
        it('writes the page in English with English days', async () => {
            TestBed.inject(TranslateService).use('en');
            await ready();

            expect(text('.issue__title')).toBe(en.PAGES.ISSUE.TITLE);
            expect(text('.issue__on-hand')).toBe('On loan: 2 of 5');
            expect(text('.issue__due')).toBe('Return by 9 Jan 2027');
            expect(page().textContent).not.toContain('PAGES.');
        });
    });
});
