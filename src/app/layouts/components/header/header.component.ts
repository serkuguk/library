import {Component, computed, inject, input, OnInit, output, signal, ChangeDetectionStrategy} from '@angular/core';
import {CommonModule} from '@angular/common';
import {Observable} from "rxjs";
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {TranslateService} from '@ngx-translate/core';
import {OverlayModule} from "@angular/cdk/overlay";
import {CdkMenuModule} from "@angular/cdk/menu";
//store
import {select, Store} from "@ngrx/store";
import * as fromAuth from "@pages/auth";
import * as fromLoginSelectors from "@pages/auth/store/user.selectors";
import {UserPanelComponent} from "@shared/components/user-panel/user-panel.component";
import {BasicInputComponent} from "@shared/components/controls/basic-input/basic-input.component";

@Component({
    selector: 'app-header',
    templateUrl: './header.component.html',
    styleUrl: './header.component.scss',
    imports: [
        CommonModule,
        ReactiveFormsModule,
        OverlayModule,
        CdkMenuModule,
        UserPanelComponent,
        BasicInputComponent,
    ],
    changeDetection: ChangeDetectionStrategy.Eager
})
export class HeaderComponent implements OnInit {
    collapsed = input<boolean>(false);
    screenWidth = input<number>(0);
    public searchControl = new FormControl('');
    private currentLang = signal<string>('sp');
    public langLabel = computed(() => this.currentLang() === 'sp' ? 'ES' : 'RU');

    public onHamburgerClick = output<void>();

    public isMobile = computed(() => this.screenWidth() <= 768);

    public isAuthenticated$: Observable<boolean | null> | undefined;
    public translate = inject(TranslateService);
    private readonly store: Store<fromAuth.State> = inject(Store);

    ngOnInit(): void {
        this.isAuthenticated$ = this.store.pipe(select(fromLoginSelectors.getIsAuthenticated));
        this.currentLang.set(this.translate.getCurrentLang() ?? 'sp');
    }

    public toggleLang(): void {
        const next = this.currentLang() === 'sp' ? 'en' : 'sp';
        this.translate.use(next);
        this.currentLang.set(next);
    }

    public getHeadClass(): string {
        let styleClass = '';
        if (this.collapsed() && this.screenWidth() > 768) {
            styleClass = 'head-trimmed';
        } else {
            styleClass = 'head-md-screen';
        }

        return styleClass;
    }
}
