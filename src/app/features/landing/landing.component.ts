import {DOCUMENT} from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    Injector,
    signal,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationSkipped, Router} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {filter} from 'rxjs/operators';

import {CategoryId} from '@shared/models/book-category';
import {BookCardComponent} from './components/book-card/book-card.component';
import {HeroBannerComponent} from './components/hero-banner/hero-banner.component';
import {LANDING_BOOKS, LANDING_CATEGORIES} from './landing.mock';

@Component({
    selector: 'app-landing',
    imports: [TranslatePipe, HeroBannerComponent, BookCardComponent],
    templateUrl: './landing.component.html',
    styleUrl: './landing.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class LandingComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly document = inject(DOCUMENT);
    private readonly router = inject(Router);

    readonly categories = LANDING_CATEGORIES;
    readonly selected = signal<CategoryId | null>(null);
    readonly books = computed(() => {
        const category = this.selected();
        return category ? LANDING_BOOKS.filter((book) => book.category === category) : LANDING_BOOKS;
    });

    constructor() {
        inject(ActivatedRoute).fragment
            .pipe(takeUntilDestroyed())
            .subscribe((fragment) => this.reveal(fragment));

        // choosing the same section again keeps the address, so the fragment does not change
        this.router.events.pipe(filter((event) => event instanceof NavigationSkipped), takeUntilDestroyed())
            .subscribe(() => this.reveal(this.router.parseUrl(this.router.url).fragment));
    }

    toggleCategory(category: CategoryId): void {
        this.selected.update((current) => current === category ? null : category);
    }

    showAll(title: HTMLElement): void {
        this.selected.set(null);
        // the button that was pressed disappears with the filter
        title.focus({preventScroll: true});
    }

    /** Brings the section of the address into view and moves the focus to its title. */
    private reveal(fragment: string | null): void {
        // "back" and "forward" return to the position they left, which the shell applies
        const isHistory = this.router.currentNavigation()?.trigger === 'popstate';

        afterNextRender(() => {
            if (!fragment) {
                if (!isHistory) {
                    this.document.documentElement.scrollTop = 0;
                }

                return;
            }

            const section = Array.from(this.host.nativeElement.querySelectorAll('section'))
                .find((candidate) => candidate.id === fragment);

            section?.scrollIntoView({block: 'start'});
            section?.querySelector('h2')?.focus({preventScroll: true});
        }, {injector: this.injector});
    }
}
