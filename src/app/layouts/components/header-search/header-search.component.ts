import {ChangeDetectionStrategy, Component, input} from '@angular/core';
import {FormControl, ReactiveFormsModule} from '@angular/forms';

@Component({
    selector: 'app-header-search',
    imports: [ReactiveFormsModule],
    templateUrl: './header-search.component.html',
    styleUrl: './header-search.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class HeaderSearchComponent {
    readonly control = input.required<FormControl<string | null>>();
}
