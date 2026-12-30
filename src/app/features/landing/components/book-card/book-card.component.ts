import {ChangeDetectionStrategy, Component, input} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';

import {BookCoverComponent} from '@shared/ui/book-cover/book-cover.component';
import {LandingBook} from '../../landing.mock';

@Component({
    selector: 'app-book-card',
    imports: [TranslatePipe, BookCoverComponent],
    templateUrl: './book-card.component.html',
    styleUrl: './book-card.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookCardComponent {
    readonly book = input.required<LandingBook>();
}
