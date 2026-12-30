import {Component} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {provideRouter, Router} from '@angular/router';
import {MockStore, provideMockStore} from '@ngrx/store/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import {Tooltip} from '@openng/optimus-ui/tooltip';

import {initialState, USERS_FEATURE_KEY} from '@core/auth/store/user.reducer';
import {User} from '@core/models/backend/user';
import {ISideNavToggle} from '@layouts/components/sidenav/interfaces/side-nav-toggle.interface';
import en from '../../../../../../assets/i18n/en.json';
import sp from '../../../../../../assets/i18n/sp.json';
import {ADMIN, LIBRARIAN, READER, STRANGER} from '../../../../../testing/users';
import {SidenavComponent} from './sidenav.component';

@Component({template: ''})
class BlankComponent {}

describe('SidenavComponent', () => {
    let fixture: ComponentFixture<SidenavComponent>;
    let component: SidenavComponent;
    let states: ISideNavToggle[];
    let closed: number;

    const element = (): HTMLElement => fixture.nativeElement;
    const nav = (): HTMLElement => element().querySelector('.sidenav')!;
    const links = (): HTMLAnchorElement[] => Array.from(element().querySelectorAll('a.sidenav-nav-link'));
    const names = (): string[] => links().map((link) => (link.textContent!.trim() || link.getAttribute('aria-label'))!);
    const active = (): string[] => links().filter((link) => link.classList.contains('active'))
        .map((link) => (link.textContent!.trim() || link.getAttribute('aria-label'))!);
    const toggle = (): HTMLButtonElement => element().querySelector('.menu-toggle')!;
    const expanded = (): boolean => nav().classList.contains('sidenav--expanded');
    const tooltipDisabled = (index: number): boolean => !!fixture.debugElement
        .queryAll(By.directive(Tooltip))[index].injector.get(Tooltip).getOption('disabled');

    function width(value: number): void {
        Object.defineProperty(window, 'innerWidth', {configurable: true, writable: true, value});
    }

    async function signedInAs(user: User | null): Promise<void> {
        TestBed.inject(MockStore).setState({[USERS_FEATURE_KEY]: {...initialState, user}});
    }

    async function create(screen: number, signedIn = false, user: User | null = LIBRARIAN): Promise<void> {
        width(screen);
        states = [];
        closed = 0;
        await signedInAs(signedIn ? user : null);
        fixture = TestBed.createComponent(SidenavComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('signedIn', signedIn);
        component.onToggleSideNav.subscribe((state) => states.push(state));
        component.onClose.subscribe(() => closed++);
        await fixture.whenStable();
    }

    async function go(url: string): Promise<void> {
        await TestBed.inject(Router).navigateByUrl(url);
        await fixture.whenStable();
    }

    /** A click that, like a real one of the mouse, carries the number of presses; the keyboard gives 0. */
    async function click(index: number, detail: number): Promise<void> {
        links()[index].dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, button: 0, detail}));
        await fixture.whenStable();
    }

    async function leave(index: number, clientX: number): Promise<void> {
        links()[index].getBoundingClientRect = () => ({left: 0, right: 60, top: 0, bottom: 40}) as DOMRect;
        links()[index].dispatchEvent(new MouseEvent('mouseleave', {clientX, clientY: 20}));
        await fixture.whenStable();
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [SidenavComponent],
            providers: [
                provideRouter(['', 'login', 'dashboard', 'my-library', 'catalog', 'catalog/:id', 'readers', 'reservations']
                    .map((path) => ({path, component: BlankComponent}))),
                provideTranslateService(),
                provideMockStore({initialState: {[USERS_FEATURE_KEY]: initialState}}),
            ],
        }).compileComponents();

        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');
    });

    it.each([
        [1280, true],
        [1024, true],
        [1023, false],
        [769, false],
    ])('QA-004 at %i px starts expanded: %s', async (screen, isExpanded) => {
        await create(screen);

        expect(expanded()).toBe(isExpanded);
        expect(toggle().getAttribute('aria-expanded')).toBe(String(isExpanded));
        expect(states).toEqual([{collapsed: isExpanded, screenWidth: screen}]);
    });

    it.each([768, 375])('QA-004 at %i px is a drawer that closes by its button, the backdrop and a link', async (screen) => {
        await create(screen);
        expect(nav().classList).not.toContain('sidenav--mobile-open');
        expect(element().querySelector('.sidenav-backdrop')).toBeNull();

        fixture.componentRef.setInput('mobileOpen', true);
        await fixture.whenStable();
        expect(nav().classList).toContain('sidenav--mobile-open');
        expect(names()).toEqual([sp.SIDENAV.HOME, sp.SIDENAV.CATEGORIES, sp.SIDENAV.BOOKS, sp.SIDENAV.ACCOUNT]);

        toggle().click();
        element().querySelector<HTMLElement>('.sidenav-backdrop')!.click();
        await click(2, 1);

        expect(closed).toBe(3);
    });

    it('QA-004 only its button collapses the wide menu, and the choice stays', async () => {
        await create(1280);

        document.body.click();
        await fixture.whenStable();
        expect(expanded()).toBe(true);

        toggle().click();
        await fixture.whenStable();
        expect(expanded()).toBe(false);
        expect(states.at(-1)).toEqual({collapsed: false, screenWidth: 1280});

        await go('/login');
        width(1100);
        window.dispatchEvent(new Event('resize'));
        await fixture.whenStable();
        expect(expanded()).toBe(false);

        toggle().click();
        await fixture.whenStable();
        width(900);
        window.dispatchEvent(new Event('resize'));
        await fixture.whenStable();
        expect(expanded()).toBe(true);
    });

    it('QA-004 offers a guest only the start page, its sections and the account', async () => {
        await create(1280);

        expect(names()).toEqual([sp.SIDENAV.HOME, sp.SIDENAV.CATEGORIES, sp.SIDENAV.BOOKS, sp.SIDENAV.ACCOUNT]);
        expect(links().map((link) => link.getAttribute('href'))).toEqual(['/', '/#categories', '/#books', '/login']);
        expect(element().querySelector('.sidenav-nav-group-header')).toBeNull();
    });

    const texts = (keys: string[]): string[] => keys.map((key) => sp.SIDENAV[key as keyof typeof sp.SIDENAV]);
    const WORK_MENU = ['HOME', 'DASHBOARD', 'CATALOG', 'READERS', 'ISSUE', 'RETURN', 'RESERVATIONS', 'FINES', 'REPAIRS', 'ORDERS'];
    const SHORT_MENU = ['HOME', 'CATALOG'];

    it.each([ADMIN, LIBRARIAN])('QA-045 offers $role the dashboard and the work items', async (user) => {
        await create(1280, true, user);

        expect(names()).toEqual(texts(WORK_MENU));
        expect(element().querySelector('.sidenav-nav-group-header')!.textContent!.trim()).toBe(sp.SIDENAV.WORK);
    });

    it.each([ADMIN, LIBRARIAN])('QA-031 offers $role the reservations after the return, and marks them on their page',
        async (user) => {
            await create(1280, true, user);

            const hrefs = links().map((link) => link.getAttribute('href'));
            expect(hrefs.indexOf('/reservations')).toBe(hrefs.indexOf('/return') + 1);
            expect(hrefs.indexOf('/reservations')).toBeGreaterThan(-1);

            await go('/reservations?status=waiting');
            expect(active()).toEqual([sp.SIDENAV.RESERVATIONS]);
        });

    it.each([
        ['an unknown role', STRANGER],
        ['a user nobody knows yet', null],
    ])('QA-018 offers %s the start page and the catalogue alone', async (_, user) => {
        await create(1280, true, user);

        expect(names()).toEqual(texts(SHORT_MENU));
        expect(links().map((link) => link.getAttribute('href'))).toEqual(['/', '/catalog']);
        expect(element().querySelector('.sidenav-nav-group-header')).toBeNull();
    });

    it('QA-018 offers a reader the start page, their library and the catalogue', async () => {
        await create(1280, true, READER);

        expect(names()).toEqual([sp.SIDENAV.HOME, 'Mi biblioteca', sp.SIDENAV.CATALOG]);
        expect(links().map((link) => link.getAttribute('href'))).toEqual(['/', '/my-library', '/catalog']);
        expect(element().querySelector('.sidenav-nav-group-header')).toBeNull();
    });

    it('QA-018 marks the library of a reader on its page, and says it in English', async () => {
        await create(1280, true, READER);
        await go('/my-library');

        expect(active()).toEqual([sp.SIDENAV.MY_LIBRARY]);

        TestBed.inject(TranslateService).use('en');
        await fixture.whenStable();

        expect(names()).toEqual([en.SIDENAV.HOME, 'My library', en.SIDENAV.CATALOG]);
    });

    it('QA-018 offers the same items in the drawer of a phone', async () => {
        await create(375, true, READER);
        fixture.componentRef.setInput('mobileOpen', true);
        await fixture.whenStable();

        expect(names()).toEqual([sp.SIDENAV.HOME, 'Mi biblioteca', sp.SIDENAV.CATALOG]);
    });

    it('QA-018 offers the work menu to the staff, without the library of a reader', async () => {
        await create(1280, true, LIBRARIAN);

        expect(links().map((link) => link.getAttribute('href'))).not.toContain('/my-library');
    });

    it('QA-045 completes the menu as soon as the role is known and empties it for a guest', async () => {
        await create(1280, true, null);

        expect(names()).toEqual(texts(SHORT_MENU));

        await signedInAs(READER);
        await fixture.whenStable();
        expect(names()).toEqual([sp.SIDENAV.HOME, 'Mi biblioteca', sp.SIDENAV.CATALOG]);

        await signedInAs(LIBRARIAN);
        await fixture.whenStable();
        expect(names()).toEqual(texts(WORK_MENU));

        await signedInAs(null);
        fixture.componentRef.setInput('signedIn', false);
        await fixture.whenStable();
        expect(names()).toEqual(texts(['HOME', 'CATEGORIES', 'BOOKS', 'ACCOUNT']));
    });

    it.each([
        ['/', sp.SIDENAV.HOME],
        ['/#categories', sp.SIDENAV.CATEGORIES],
        ['/#books', sp.SIDENAV.BOOKS],
        ['/login', sp.SIDENAV.ACCOUNT],
    ])('QA-004 marks one item of a guest for %s', async (url, name) => {
        await create(1280);
        await go(url);

        expect(active()).toEqual([name]);
    });

    it.each([
        ['/', sp.SIDENAV.HOME],
        ['/#books', sp.SIDENAV.HOME],
        ['/dashboard', sp.SIDENAV.DASHBOARD],
        ['/readers', sp.SIDENAV.READERS],
    ])('QA-004 marks one item of a signed-in user for %s', async (url, name) => {
        await create(1280, true);
        await go(url);

        expect(active()).toEqual([name]);
    });

    it.each([ADMIN, LIBRARIAN, READER])('QA-022 keeps the catalogue item marked on the page of a book for $role',
        async (user) => {
            await create(1280, true, user);

            await go('/catalog/7?q=garcia');

            expect(active()).toEqual([sp.SIDENAV.CATALOG]);
            expect(links().find((link) => link.classList.contains('active'))!.getAttribute('aria-current'))
                .toBe('page');
        });

    it('QA-004 keeps the tooltip of a clicked link off until the pointer really leaves it', async () => {
        await create(1000);
        expect(tooltipDisabled(1)).toBe(false);

        await click(1, 1);
        expect(tooltipDisabled(1)).toBe(true);

        await leave(1, 30);
        expect(tooltipDisabled(1)).toBe(true);

        await leave(1, 120);
        expect(tooltipDisabled(1)).toBe(false);
    });

    it('QA-004 gives another item its tooltip after a click', async () => {
        await create(1000);
        await click(1, 1);

        links()[2].closest('li')!.dispatchEvent(new MouseEvent('mouseenter'));
        await fixture.whenStable();

        expect(tooltipDisabled(2)).toBe(false);
        expect(component.clickedLink()).toBeNull();
    });

    it('QA-004 keeps the tooltip after a choice made with the keyboard', async () => {
        await create(1000);

        await click(1, 0);

        expect(component.clickedLink()).toBeNull();
        expect(tooltipDisabled(1)).toBe(false);
    });

    it('QA-004 has no tooltips while the labels are shown', async () => {
        await create(1280);

        expect(links().map((_, index) => tooltipDisabled(index))).toEqual([true, true, true, true]);
    });

    it('QA-005 names the menu in the current language without the deprecated `translate` attribute', async () => {
        const warn = jest.spyOn(console, 'warn');
        await create(1280, true);

        TestBed.inject(TranslateService).use('en');
        await fixture.whenStable();

        expect(nav().getAttribute('aria-label')).toBe(en.SIDENAV.MAIN_NAV);
        expect(toggle().getAttribute('aria-label')).toBe(en.SIDENAV.COLLAPSE);
        expect(names()[1]).toBe(en.SIDENAV.DASHBOARD);
        expect(element().querySelector('[translate]')).toBeNull();
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
    });
});
