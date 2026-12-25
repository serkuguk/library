import {ChangeDetectionStrategy, Component, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';

@Component({
    selector: 'app-notfound-page',
    imports: [RouterLink, TranslatePipe],
    templateUrl: './notfound-page.component.html',
    styleUrl: './notfound-page.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class NotfoundPageComponent {
    /** A picture that did not load is removed instead of leaving a broken icon. */
    readonly pictureFailed = signal(false);
}
