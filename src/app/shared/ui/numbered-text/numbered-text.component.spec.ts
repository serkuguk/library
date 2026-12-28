import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideTranslateService, TranslateService} from '@ngx-translate/core';

import {NumberedTextComponent} from './numbered-text.component';

@Component({
    imports: [NumberedTextComponent],
    template: '<app-numbered-text [key]="key" [params]="params"/>',
})
class HostComponent {
    key = 'DONE';
    params: object = {number: 'INV-2026-0008', other: 'INV-2026-0010', name: 'Ana'};
}

describe('NumberedTextComponent', () => {
    function render(text: string, params?: object): HTMLElement {
        TestBed.configureTestingModule({imports: [HostComponent], providers: [provideTranslateService()]});
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {DONE: text});
        translate.use('en');
        const fixture = TestBed.createComponent(HostComponent);

        if (params) {
            fixture.componentInstance.params = params;
        }

        fixture.detectChanges();

        return fixture.nativeElement as HTMLElement;
    }

    const numbers = (page: HTMLElement): string[] =>
        Array.from(page.querySelectorAll('.number'), (element) => element.textContent ?? '');

    it('draws each inventory number of the text in its own span and keeps the words around it as they are', () => {
        const page = render('Written off: {{number}}. Set aside {{other}} for {{name}}.');

        expect(numbers(page)).toEqual(['INV-2026-0008', 'INV-2026-0010']);
        expect(page.textContent).toBe('Written off: INV-2026-0008. Set aside INV-2026-0010 for Ana.');
    });

    it('leaves a name that looks like a number alone: only the params number and other are numbers', () => {
        const page = render('For {{name}}.', {name: 'INV-1 Ana'});

        expect(numbers(page)).toEqual([]);
        expect(page.textContent).toBe('For INV-1 Ana.');
    });

    it('puts nothing into the page as markup: a number with tags in it stays text', () => {
        const page = render('Copy {{number}} is free.', {number: '<b>INV-1</b>'});

        expect(page.querySelector('b')).toBeNull();
        expect(numbers(page)).toEqual(['<b>INV-1</b>']);
    });
});
