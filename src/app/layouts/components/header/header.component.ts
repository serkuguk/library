import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    input,
    output,
    viewChild,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CommonModule, DOCUMENT} from '@angular/common';
import {FormControl} from '@angular/forms';
import {Title} from '@angular/platform-browser';
import {Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {UserPanelComponent} from "@layouts/components/user-panel/user-panel.component";
import {HeaderSearchComponent} from "@layouts/components/header-search/header-search.component";
import {FROM_HEADER_SEARCH} from "@pages/catalog/catalog.navigation";

@Component({
    selector: 'app-header',
    templateUrl: './header.component.html',
    styleUrl: './header.component.scss',
    imports: [
        CommonModule,
        RouterLink,
        TranslatePipe,
        UserPanelComponent,
        HeaderSearchComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class HeaderComponent {
    readonly collapsed = input<boolean>(false);
    readonly screenWidth = input<number>(0);
    readonly signedIn = input<boolean>(false);
    readonly showSearch = input<boolean>(true);
    readonly onHamburgerClick = output<void>();
    private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');

    public searchControl = new FormControl('');
    private readonly router = inject(Router);
    public readonly translate = inject(TranslateService);
    public readonly languages = [
        {code: 'sp', label: 'ES'},
        {code: 'en', label: 'EN'},
    ];
    public readonly lang = computed(() => this.translate.currentLang() ?? 'sp');
    public readonly isMobile = computed(() => this.screenWidth() <= 768);

    constructor() {
        const document = inject(DOCUMENT);
        const title = inject(Title);

        // `sp` is the project's code for Spanish, the page needs the standard one
        effect(() => document.documentElement.lang = this.lang() === 'en' ? 'en' : 'es');

        this.translate.stream('APP.NAME')
            .pipe(takeUntilDestroyed())
            .subscribe((name) => title.setTitle(String(name)));
    }

    public focusMenuButton(): void {
        this.menuButton()?.nativeElement.focus({preventScroll: true});
    }

    /** A guest is sent on to the sign-in page by the guard of the catalogue. */
    public openCatalog(text: string): void {
        // the field must not keep the text for the next page
        this.searchControl.setValue('');
        void this.router.navigate(['/catalog'], {queryParams: {q: text || null}, info: FROM_HEADER_SEARCH});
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
