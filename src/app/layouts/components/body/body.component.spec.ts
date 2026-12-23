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

    describe('onToggleSideNav', () => {
        it('updates screenWidth and isSideNavCollapsed', () => {
            fixture.componentRef.setInput('screenWidth', 768);
            fixture.componentRef.setInput('collapsed', true);

            expect(component.screenWidth()).toBe(768);
            expect(component.collapsed()).toBe(true);
            expect(component.getBodyClass()).toBe('body-md-screen');
        });

        it('handles collapsed = false', () => {
            fixture.componentRef.setInput('screenWidth', 768);
            fixture.componentRef.setInput('collapsed', false);

            expect(component.screenWidth()).toBe(768);
            expect(component.collapsed()).toBe(false);
            expect(component.getBodyClass()).toBe('');
        });
    });
});


