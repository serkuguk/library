import {CommonModule} from '@angular/common';
import {Component, input, ChangeDetectionStrategy} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';

@Component({
    selector: 'app-footer',
    templateUrl: './footer.component.html',
    styleUrl: './footer.component.scss',
    imports: [CommonModule, TranslatePipe],
    changeDetection: ChangeDetectionStrategy.Eager
})
export class FooterComponent {
    collapsed = input<boolean>(false);
    screenWidth = input<number>(0);
    readonly year = new Date().getFullYear();

    getFooterClass(): string {
        let styleClass = '';
        if (this.collapsed() && this.screenWidth() > 768) {
            styleClass = 'footer-trimmed';
        } else if (this.collapsed() && this.screenWidth() <= 768 && this.screenWidth() > 0) {
            styleClass = 'footer-md-screen';
        }
        return styleClass;
    }
}
