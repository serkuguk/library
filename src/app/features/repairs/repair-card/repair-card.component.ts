import {ChangeDetectionStrategy, Component, computed, input, output} from '@angular/core';
import {RouterLink} from '@angular/router';
import {TranslatePipe} from '@ngx-translate/core';
import {ButtonComponent} from 'springest';

import {dayFormat, wholeDay} from '@shared/utils';
import {Repair} from '../repairs.api';

/** One repair on the board, with what can be done with it in its state. */
@Component({
    selector: 'app-repair-card',
    imports: [RouterLink, TranslatePipe, ButtonComponent],
    templateUrl: './repair-card.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './repair-card.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class RepairCardComponent {
    private readonly day = dayFormat();

    readonly repair = input.required<Repair>();
    /** The repair is being started. */
    readonly busy = input(false);

    readonly start = output<void>();
    /** With the press, so that the focus can come back to the button. */
    readonly finish = output<Event>();
    readonly writeOff = output<Event>();

    protected readonly open = computed(() => ['QUEUED', 'IN_PROGRESS'].includes(this.repair().status));

    /** The day that says the most of the repair in its state: when it was made, started or closed. */
    protected readonly date = computed(() => {
        const {status, createdAt, startedAt, completedAt} = this.repair();
        const moment = status === 'QUEUED' ? createdAt : status === 'IN_PROGRESS' ? startedAt : completedAt;

        // the moment is in the zone of the library: its first part is the day there
        return moment ? wholeDay(this.day()(moment.slice(0, 10))) : '';
    });
}
