import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {CommonModule} from "@angular/common";
import {TranslatePipe, TranslateService} from "@ngx-translate/core";
import {ButtonComponent, TableComponent, TableRow} from "springest";
import {
    AWAITING_COLUMNS,
    AWAITING_ROWS,
    DASHBOARD_STATS,
    OVERDUE_COLUMNS,
    OVERDUE_ROWS,
    RESERVATIONS_COLUMNS,
    RESERVATIONS_ROWS,
} from "./home.mock";

@Component({
    selector: 'app-home',
    standalone: true,
    imports: [CommonModule, TranslatePipe, TableComponent, ButtonComponent],
    templateUrl: './home.component.html',
    styleUrl: './home.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class HomeComponent {

    private readonly translate = inject(TranslateService);
    private readonly now = new Date();

    readonly today = computed(() => new Intl.DateTimeFormat(
        this.translate.currentLang() === 'en' ? 'en-GB' : 'es-ES',
        {day: 'numeric', month: 'long', year: 'numeric'},
    ).format(this.now));

    readonly stats = DASHBOARD_STATS;

    readonly overdueColumns = OVERDUE_COLUMNS;
    readonly overdueRows = OVERDUE_ROWS;

    readonly awaitingColumns = AWAITING_COLUMNS;
    readonly awaitingRows = AWAITING_ROWS;

    readonly reservationsColumns = RESERVATIONS_COLUMNS;
    readonly reservationsRows = RESERVATIONS_ROWS;

    onIssue(): void {}
    onReaderClick(row: TableRow): void {}
    onDetails(row: TableRow): void {}
    onDeliver(row: TableRow): void {}
    onReservationAction(row: TableRow): void {}
}
