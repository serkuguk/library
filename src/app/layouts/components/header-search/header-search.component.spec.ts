import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormControl} from '@angular/forms';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';
import en from '../../../../assets/i18n/en.json';
import sp from '../../../../assets/i18n/sp.json';

import {HeaderSearchComponent} from './header-search.component';

describe('HeaderSearchComponent', () => {
    let fixture: ComponentFixture<HeaderSearchComponent>;
    let control: FormControl<string | null>;
    let translate: TranslateService;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HeaderSearchComponent],
            providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslateService()],
        }).compileComponents();

        translate = TestBed.inject(TranslateService);
        translate.setTranslation('sp', sp);
        translate.setTranslation('en', en);
        translate.use('sp');

        control = new FormControl<string | null>('');
        fixture = TestBed.createComponent(HeaderSearchComponent);
        fixture.componentRef.setInput('control', control);
        await fixture.whenStable();
    });

    const element = (): HTMLElement => fixture.nativeElement;
    const input = (): HTMLInputElement => element().querySelector('input')!;

    it('is a single springest field with a magnifier on the left, without a label', () => {
        expect(element().querySelectorAll('app-basic-input input')).toHaveLength(1);
        expect(element().querySelectorAll('input')).toHaveLength(1);
        expect(input().type).toBe('text');
        expect(element().querySelector('.basic-input_icon-left .pi.pi-search')).not.toBeNull();
        expect(element().querySelector('.basic-input_plain')).not.toBeNull();
        expect(element().querySelector('label')).toBeNull();
    });

    it('QA-049 shows as a hint the same word that names the field, in the current language', async () => {
        const words = () => [input().getAttribute('placeholder'), input().getAttribute('aria-label')];

        expect(words()).toEqual(['Buscar', 'Buscar']);

        translate.use('en');
        await fixture.whenStable();

        expect(words()).toEqual(['Search', 'Search']);
    });

    it('names the field in the current language', async () => {
        expect(input().getAttribute('aria-label')).toBe('Buscar');

        translate.use('en');
        await fixture.whenStable();

        expect(input().getAttribute('aria-label')).toBe('Search');
    });

    it('QA-005 keeps the search key among the header keys of each language', () => {
        const keys = ['ACCOUNT', 'LANGUAGE', 'OPEN_MENU', 'SEARCH', 'USER_MENU'];

        expect(Object.keys(en.HEADER).sort()).toEqual(keys);
        expect(Object.keys(sp.HEADER).sort()).toEqual(keys);
        expect([en.HEADER.SEARCH, sp.HEADER.SEARCH]).toEqual(['Search', 'Buscar']);
    });

    it('passes the typed text into the control and requests nothing', async () => {
        input().value = 'Rayuela';
        input().dispatchEvent(new Event('input'));
        await fixture.whenStable();

        expect(control.value).toBe('Rayuela');
        TestBed.inject(HttpTestingController).expectNone(() => true);
    });

    it('QA-006 hands over the trimmed text on Enter only', async () => {
        const submitted = jest.fn();
        fixture.componentInstance.submitted.subscribe(submitted);

        input().value = '  borges ';
        input().dispatchEvent(new Event('input'));
        input().dispatchEvent(new KeyboardEvent('keydown', {key: 'a', bubbles: true}));
        await fixture.whenStable();
        expect(submitted).not.toHaveBeenCalled();

        input().dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));

        expect(submitted.mock.calls).toEqual([['borges']]);
    });

    it('shows the value set in the control from code', async () => {
        control.setValue('Ficciones');
        await fixture.whenStable();

        expect(input().value).toBe('Ficciones');
    });
});
