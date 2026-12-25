import {ComponentFixture, TestBed} from '@angular/core/testing';
import {provideMockStore} from '@ngrx/store/testing';
import {Router} from '@angular/router';
import {Subject} from 'rxjs';
import {BodyComponent} from "@app/layouts";

describe('BodyComponent (unit methods only)', () => {
    let component: BodyComponent;
    let fixture: ComponentFixture<BodyComponent>;

    beforeEach(async () => {
        const routerEvents$ = new Subject<any>();

        await TestBed.configureTestingModule({
            providers: [
                provideMockStore(),
                {
                    provide: Router,
                    useValue: {
                        events: routerEvents$.asObservable(),
                        navigate: jest.fn(),
                    },
                },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(BodyComponent);
        component = fixture.componentInstance;
    });

    describe('getBodyClass', () => {
        it('QA-004 moves the page by the width of an expanded menu on a wide screen', () => {
            fixture.componentRef.setInput('screenWidth', 1280);
            fixture.componentRef.setInput('collapsed', true);

            expect(component.getBodyClass()).toBe('body-trimmed');

            fixture.componentRef.setInput('collapsed', false);
            expect(component.getBodyClass()).toBe('');
        });

        it('QA-004 leaves the page under the drawer on a phone', () => {
            fixture.componentRef.setInput('screenWidth', 768);
            fixture.componentRef.setInput('collapsed', true);

            expect(component.getBodyClass()).toBe('body-md-screen');

            fixture.componentRef.setInput('collapsed', false);
            expect(component.getBodyClass()).toBe('');
        });
    });
});


