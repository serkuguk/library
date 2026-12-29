import {BreakpointObserver} from '@angular/cdk/layout';
import {provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {JwtHelperService} from '@auth0/angular-jwt';
import {provideState, provideStore, Store} from '@ngrx/store';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {BehaviorSubject} from 'rxjs';
import {ToastService} from 'springest/toast';

import {loginSuccess} from '@core/auth/store/user.actions';
import {loginFeature} from '@core/auth/store/user.reducer';
import {STAFF_ROLES} from '@core/auth/staff';
import {authInterceptor} from '@core/interceptors/auth.interceptor';
import {AuthTokenStorageService} from '@core/services/auth-token-storage.service';
import {ENV} from '@core/tokens/environment.token';
import {environment} from '../../../environments/environment';
import en from '../../../assets/i18n/en.json';
import sp from '../../../assets/i18n/sp.json';
import {routes} from '../../app.routes';
import {copy, repair, repairBoard} from '../../testing/repairs';
import {reservation, setAside} from '../../testing/reservations';
import {LIBRARIAN} from '../../testing/users';
import {RepairsComponent} from './repairs.component';
import {RepairBoard} from './repairs.api';

const SERVER = environment.server_url;
const API = `${SERVER}/repairs`;
const words = sp.PAGES.REPAIRS;

const QUEUED = repair(1, {priority: 'HIGH'});
const WORKING = repair(2, {status: 'IN_PROGRESS', startedAt: '2026-12-28T09:00:00+01:00', master: 'Taller'});
const CLOSED = repair(3, {status: 'WRITTEN_OFF', priority: 'LOW', completedAt: '2026-12-23T09:00:00+01:00'});
const BOARD = repairBoard({queued: [QUEUED], inProgress: [WORKING], completed: [CLOSED]});

describe('Repairs', () => {
    let harness: RouterTestingHarness;
    let http: HttpTestingController;
    let phone: BehaviorSubject<{matches: boolean}>;

    const page = (): HTMLElement => harness.fixture.nativeElement;
    const one = <T extends HTMLElement = HTMLElement>(selector: string): T => page().querySelector<T>(selector)!;
    const all = (selector: string): HTMLElement[] => Array.from(page().querySelectorAll<HTMLElement>(selector));
    const clean = (value: string): string => value.replace(/\s+/g, ' ').trim();
    const text = (selector: string): string => clean(page().querySelector(selector)?.textContent ?? '');
    const texts = (selector: string): string[] => all(selector).map((element) => clean(element.textContent!));
    const focused = (): Element | null => document.activeElement;
    const column = (id: string): string => `[data-column="${id}"]`;
    const numberField = (): HTMLInputElement => one<HTMLInputElement>('app-new-repair-dialog [data-field="number"] input');
    const dialogText = (name: string): string => text(`app-${name}-dialog`);

    // the clock is the test's, so that a wait is measured and not waited for
    async function settle(milliseconds = 0): Promise<void> {
        await jest.advanceTimersByTimeAsync(milliseconds);

        for (let turn = 0; turn < 3; turn++) {
            await jest.advanceTimersByTimeAsync(1);
            TestBed.tick();
        }
    }

    async function press(element: HTMLElement): Promise<void> {
        element.click();
        // a window and its focus come after an animation
        await settle(500);
    }

    async function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
        field.value = value;
        field.dispatchEvent(new Event('input', {bubbles: true}));
        field.dispatchEvent(new KeyboardEvent('keyup', {bubbles: true}));
        await settle();
    }

    async function enter(field: HTMLElement): Promise<void> {
        field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        await settle();
    }

    async function reply(request: TestRequest, body: object, status = 200): Promise<void> {
        request.flush(body, {status, statusText: 'Status'});
        await settle(500);
    }

    const problem = (status: number, name: string): object =>
        ({type: `urn:library:problem:${name}`, title: 'x', status, detail: 'server text', instance: '/x'});
    const asked = (): TestRequest => http.expectOne({url: API, method: 'GET'});
    const sent = (url = API): TestRequest => http.expectOne({url, method: 'POST'});
    const askedCopy = (): TestRequest => http.expectOne(({url}) => url === `${SERVER}/copies`);
    const button = (action: string, within = ''): HTMLElement => one(`${within} [data-action="${action}"] button`.trim());

    async function open(board: RepairBoard = BOARD): Promise<void> {
        const done = TestBed.inject(Router).navigateByUrl('/repairs');
        await settle();
        await done;
        await settle();
        await reply(asked(), board);
    }

    beforeEach(async () => {
        jest.useFakeTimers();
        localStorage.clear();
        phone = new BehaviorSubject<{matches: boolean}>({matches: false});
        // jsdom has neither; the windows of springest ask for them when they open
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
                provideRouter([{path: 'repairs', component: RepairsComponent}]),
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
        jest.spyOn(TestBed.inject(ToastService), 'mostrarToast').mockImplementation(() => {});
        harness = await RouterTestingHarness.create();
        document.body.appendChild(harness.fixture.nativeElement);
    });

    afterEach(() => {
        http.verify({ignoreCancelled: true});
        harness.fixture.nativeElement.remove();
        jest.useRealTimers();
    });

    it('is a page of the staff', () => {
        const route = routes.find((candidate) => candidate.path === 'repairs')!;

        expect(route.data).toEqual({roles: STAFF_ROLES});
        expect(route.loadComponent).toBeDefined();
    });

    // QA-010 / UI-1
    it('shows the three columns, with what can be done with a repair in its state', async () => {
        await open();

        expect(text(`${column('QUEUED')} h2`)).toBe('En cola 1');
        expect(text(`${column('IN_PROGRESS')} h2`)).toBe('En reparación 1');
        expect(text(`${column('COMPLETED')} h2`)).toBe('Cerradas últimos 30 días');
        expect(text(`${column('QUEUED')} .card__tags`)).toBe('INV-2026-0001Encuadernación Prioridad alta');
        expect(text(`${column('QUEUED')} .card__meta`)).toBe('Sin asignar · desde el 27 dic 2026');
        expect(text(`${column('IN_PROGRESS')} .card__meta`)).toBe('Taller · en reparación desde el 28 dic 2026');
        expect(text(`${column('COMPLETED')} .card__meta`)).toBe('Dada de baja el 23 dic 2026');
        expect(text(`${column('COMPLETED')} .card__tags`)).toBe('INV-2026-0003Encuadernación');
        expect(one(`${column('QUEUED')} .card__title`).getAttribute('href')).toBe('/catalog/3');
        expect(texts(`${column('QUEUED')} .card__foot button`)).toEqual(['Dar de baja', 'Empezar']);
        expect(texts(`${column('IN_PROGRESS')} .card__foot button`)).toEqual(['Dar de baja', 'Terminar']);
        expect(all(`${column('COMPLETED')} button`)).toHaveLength(0);
        expect(page().querySelector('[data-field="tabs"]')).toBeNull();
    });

    it('shows one column at a time on a phone', async () => {
        phone.next({matches: true});
        await open();

        const tabs = (): HTMLElement[] => all('[data-field="tabs"] [role="button"]');
        const hidden = (): boolean[] => all('[data-column]').map((section) => !!section.hidden);

        expect(tabs().map((tab) => clean(tab.textContent!))).toEqual(['En cola (1)', 'En curso (1)', 'Cerradas (1)']);
        expect(hidden()).toEqual([false, true, true]);
        await press(tabs()[1]);
        expect(hidden()).toEqual([true, false, true]);
    });

    // QA-013 / UI-4
    it('says that a column is empty, and offers another try when the board does not come', async () => {
        await open(repairBoard());
        expect(texts('.repairs__empty')).toEqual(Object.values(words.EMPTY));

        const done = TestBed.inject(Router).navigateByUrl('/repairs?again');
        await done;
        await press(button('new'));
        await press(button('cancel', 'app-new-repair-dialog'));
        expect(focused()).toBe(button('new'));
    });

    it('asks for the board again after an error', async () => {
        const done = TestBed.inject(Router).navigateByUrl('/repairs');
        await settle();
        await done;
        await reply(asked(), {}, 500);

        expect(text('.record__message p')).toBe(words.ERROR);
        await press(button('retry', '.record__message'));
        await reply(asked(), BOARD);
        expect(all('[data-column]')).toHaveLength(3);
    });

    // QA-012 / UI-3
    it('starts a repair once, reads the board again and says so', async () => {
        await open();

        await press(button('start'));
        button('start').click();
        await reply(sent(`${API}/1/start`), repair(1, {status: 'IN_PROGRESS'}));
        await reply(asked(), repairBoard({inProgress: [repair(1, {status: 'IN_PROGRESS'})]}));

        expect(text('.repairs__done')).toBe('Reparación empezada: INV-⁠2026-⁠0001.');
        expect(focused()).toBe(one('.repairs__done'));
    });

    it('says why a repair could not be started and reads the board again', async () => {
        await open();

        await press(button('start'));
        await reply(sent(`${API}/1/start`), problem(409, 'repair-closed'), 409);
        await reply(asked(), BOARD);

        expect(text('.repairs__failure')).toBe(words.FINISH.CLOSED);
    });

    // QA-012 / UI-3
    it('finishes a repair in the chosen state and says for whom the copy is set aside', async () => {
        await open();

        await press(button('finish'));
        expect(dialogText('finish-repair')).toContain('Libro 2');
        await press(button('save', 'app-finish-repair-dialog'));
        const request = sent(`${API}/2/complete`);
        expect(request.request.body).toEqual({condition: 'GOOD'});
        await reply(request, {
            repair: repair(2, {status: 'COMPLETED'}),
            freedCopy: {inventoryNumber: 'INV-2026-0002', status: 'RESERVED', setAside: setAside()},
        });
        await reply(asked(), repairBoard({queued: [QUEUED]}));

        expect(text('.repairs__done')).toContain('Apártalo para Lector 9 · RD-00009');
        expect(focused()).toBe(one('.repairs__done'));
    });

    async function sendWriteOff(): Promise<TestRequest> {
        await press(one(`${column('QUEUED')} [data-action="write-off"]`));
        await press(all('app-write-off-dialog [data-field="reason"] [role="button"]')[0]);
        await press(button('save', 'app-write-off-dialog'));

        return sent(`${SERVER}/books/3/copies/INV-2026-0001/write-off`);
    }

    // QA-012 / UI-3
    it('writes a copy off with the window of the book and says so itself', async () => {
        await open();

        await reply(await sendWriteOff(), {inventoryNumber: 'INV-2026-0001', status: 'WRITTEN_OFF', condition: 'DAMAGED'});
        await reply(asked(), repairBoard({inProgress: [WORKING]}));

        expect(text('.repairs__done')).toBe('Ejemplar dado de baja: INV-\u20602026-\u20600001. La reparación queda cerrada.');
        expect(focused()).toBe(one('.repairs__done'));
        expect(TestBed.inject(ToastService).mostrarToast).not.toHaveBeenCalled();
    });

    it('gives the focus to the button of the page when the card of a refused write-off is gone', async () => {
        await open();

        await reply(await sendWriteOff(), problem(409, 'copy-written-off'), 409);
        await reply(asked(), repairBoard({inProgress: [WORKING]}));
        await press(button('cancel', 'app-write-off-dialog'));

        expect(focused()).toBe(button('new'));
    });

    describe('a new repair', () => {
        async function scan(number: string): Promise<void> {
            await type(numberField(), number);
            await enter(numberField());
        }

        async function fill(problemText = 'Lomo despegado'): Promise<void> {
            await press(all('app-new-repair-dialog [data-field="type"] [role="button"]')[0]);
            await type(one<HTMLTextAreaElement>('app-new-repair-dialog textarea'), problemText);
        }

        // QA-011 / UI-2
        it('takes a scanned number, goes to the work and gives the focus back after the sending', async () => {
            await open();
            await press(button('new'));
            expect(focused()).toBe(numberField());

            await scan(' inv-2026-0017 ');
            const lookup = askedCopy();
            expect(lookup.request.params.get('inventoryNumber')).toBe('INV-2026-0017');
            await reply(lookup, copy());

            expect(dialogText('new-repair')).toContain('El principito');
            expect(focused()).toBe(all('app-new-repair-dialog [data-field="type"] [role="button"]')[0]);
            await fill();
            await press(button('save', 'app-new-repair-dialog'));
            const request = sent();
            expect(request.request.body).toEqual({
                inventoryNumber: 'INV-2026-0017',
                type: 'BINDING',
                priority: 'NORMAL',
                problem: 'Lomo despegado',
                master: null,
            });
            await reply(request, repair(17), 201);
            await reply(asked(), BOARD);

            expect(text('.repairs__done')).toBe('Enviado a reparar: INV-⁠2026-⁠0017.');
            expect(focused()).toBe(button('new'));
        });

        it('says which other copy has to be set aside for the reservation', async () => {
            await open();
            await press(button('new'));
            await scan('INV-2026-0017');
            await reply(askedCopy(), copy({status: 'RESERVED', setAside: setAside()}));
            expect(dialogText('new-repair')).toContain('Está apartado para Lector 9');
            await fill();
            await press(button('save', 'app-new-repair-dialog'));
            await reply(sent(), {
                ...repair(17),
                reservation: reservation(4, {inventoryNumber: 'INV-2026-0018', readyUntil: '2026-12-31'}),
            }, 201);
            await reply(asked(), BOARD);

            expect(text('.repairs__done')).toBe('Enviado a reparar: INV-\u20602026-\u20600017. Aparta ahora el ejemplar '
                .concat('INV-\u20602026-\u20600018 para Lector 7 · RD-00007, hasta el 31\u00a0dic\u00a02026.')
                .replace(/\s+/g, ' '));
        });

        it('sends nothing without the work and its description', async () => {
            await open();
            await press(button('new'));
            await press(button('save', 'app-new-repair-dialog'));
            expect(dialogText('new-repair')).toContain(sp.ERRORS.FIELD_REQUIRED);

            await scan('INV-2026-0017');
            await reply(askedCopy(), copy());
            await press(button('save', 'app-new-repair-dialog'));

            expect(dialogText('new-repair')).toContain(sp.ERRORS.FIELD_REQUIRED);
        });

        // QA-011 / UI-2
        it.each([
            ['INV-2026-0017', copy({status: 'BORROWED'}), words.CREATE.REFUSAL.COPY_IN_USE],
            ['INV-2026-0017', copy({status: 'WRITTEN_OFF'}), words.CREATE.REFUSAL.COPY_WRITTEN_OFF],
            ['INV-2026-0001', copy({inventoryNumber: 'INV-2026-0001', status: 'REPAIR'}),
                words.CREATE.REFUSAL.REPAIR_EXISTS],
        ])('refuses %s before anything is sent, with the number selected', async (number, found, message) => {
            await open();
            await press(button('new'));
            await scan(number);
            await reply(askedCopy(), found);

            expect(dialogText('new-repair')).toContain(message);
            expect(page().querySelector('app-new-repair-dialog [data-field="type"]')).toBeNull();
            expect(focused()).toBe(numberField());
            expect([numberField().selectionStart, numberField().selectionEnd]).toEqual([0, number.length]);
        });

        it('says that no copy has the number', async () => {
            await open();
            await press(button('new'));
            await scan('NADA');
            await reply(askedCopy(), {}, 404);

            expect(dialogText('new-repair')).toContain(words.CREATE.NOT_FOUND);
        });

        it('keeps a refusal of the server in the window until the number changes', async () => {
            await open();
            await press(button('new'));
            await scan('INV-2026-0017');
            await reply(askedCopy(), copy({status: 'REPAIR'}));
            await fill();
            await press(button('save', 'app-new-repair-dialog'));
            await reply(sent(), problem(409, 'repair-exists'), 409);
            await reply(asked(), BOARD);

            expect(dialogText('new-repair')).toContain(words.CREATE.REFUSAL.REPAIR_EXISTS);
            expect(focused()).toBe(numberField());
            await type(numberField(), 'INV');
            expect(dialogText('new-repair')).not.toContain(words.CREATE.REFUSAL.REPAIR_EXISTS);
        });
    });
});
