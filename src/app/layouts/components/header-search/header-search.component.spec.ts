import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormControl} from '@angular/forms';

import {HeaderSearchComponent} from './header-search.component';

describe('HeaderSearchComponent', () => {
    let fixture: ComponentFixture<HeaderSearchComponent>;
    let control: FormControl<string | null>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HeaderSearchComponent],
            providers: [provideHttpClient(), provideHttpClientTesting()],
        }).compileComponents();

        control = new FormControl<string | null>('');
        fixture = TestBed.createComponent(HeaderSearchComponent);
        fixture.componentRef.setInput('control', control);
        await fixture.whenStable();
    });

    const element = (): HTMLElement => fixture.nativeElement;
    const input = (): HTMLInputElement => element().querySelector('input')!;

    it('is a plain input with a magnifier, without springest', () => {
        expect(element().querySelectorAll('input')).toHaveLength(1);
        expect(input().type).toBe('text');
        expect(element().querySelector('.pi-search')).not.toBeNull();
        expect(element().querySelector('app-basic-input, p-floatlabel')).toBeNull();
    });

    it('passes the typed text into the control and requests nothing', async () => {
        input().value = 'Rayuela';
        input().dispatchEvent(new Event('input'));
        await fixture.whenStable();

        expect(control.value).toBe('Rayuela');
        TestBed.inject(HttpTestingController).expectNone(() => true);
    });

    it('shows the value set in the control from code', async () => {
        control.setValue('Ficciones');
        await fixture.whenStable();

        expect(input().value).toBe('Ficciones');
    });
});
