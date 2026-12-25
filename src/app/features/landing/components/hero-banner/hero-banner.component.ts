import {ChangeDetectionStrategy, Component, inject, signal} from '@angular/core';
import {Router} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

@Component({
    selector: 'app-hero-banner',
    imports: [TranslatePipe, ButtonComponent],
    templateUrl: './hero-banner.component.html',
    styleUrl: './hero-banner.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class HeroBannerComponent {
    private readonly router = inject(Router);
    /** A picture that did not load leaves the coloured background instead of a broken icon. */
    readonly pictureFailed = signal(false);

    explore(): void {
        this.router.navigate(['/'], {fragment: 'books'});
    }
}
