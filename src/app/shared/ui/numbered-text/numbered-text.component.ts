import {ChangeDetectionStrategy, Component, computed, input, Pipe, PipeTransform} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';

/** The params of the texts that hold an inventory number. */
const NUMBER_PARAMS = ['number', 'other'];

/** A piece of a text, and whether it is an inventory number. */
export interface TextPart {
    text: string;
    number: boolean;
}

/** Cuts a text at the inventory numbers it holds, so that the numbers can be drawn in their own font. */
@Pipe({name: 'numberedParts'})
export class NumberedPartsPipe implements PipeTransform {
    transform(text: string, numbers: readonly string[]): TextPart[] {
        if (!numbers.length) {
            return [{text, number: false}];
        }

        const escaped = numbers.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const pattern = new RegExp(`(${escaped.join('|')})`);

        return text.split(pattern)
            .filter(Boolean)
            .map((piece) => ({text: piece, number: numbers.includes(piece)}));
    }
}

/**
 * A message with inventory numbers in it. The text comes from the translations, the numbers are the params named
 * `number` and `other`: they are cut out of the translated text and drawn in the font that numbers have on the site.
 */
@Component({
    selector: 'app-numbered-text',
    imports: [TranslatePipe, NumberedPartsPipe],
    templateUrl: './numbered-text.component.html',
    styleUrl: './numbered-text.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class NumberedTextComponent {
    readonly key = input.required<string>();
    readonly params = input<object>({});

    protected readonly numbers = computed(() => {
        const params = this.params() as Record<string, unknown>;

        return NUMBER_PARAMS
            .map((name) => params[name])
            .filter((value): value is string => typeof value === 'string' && !!value);
    });
}
