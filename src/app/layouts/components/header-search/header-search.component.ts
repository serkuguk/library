import {ChangeDetectionStrategy, Component, input, output} from '@angular/core';
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {TranslatePipe} from '@ngx-translate/core';
import {BasicInputComponent} from 'springest';

@Component({
    selector: 'app-header-search',
    imports: [ReactiveFormsModule, TranslatePipe, BasicInputComponent],
    templateUrl: './header-search.component.html',
    styleUrl: './header-search.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class HeaderSearchComponent {
    readonly control = input.required<FormControl<string | null>>();
    /** The text of the field, on Enter. */
    readonly submitted = output<string>();

    protected submit(): void {
        this.submitted.emit(this.control().value?.trim() ?? '');
    }
}
