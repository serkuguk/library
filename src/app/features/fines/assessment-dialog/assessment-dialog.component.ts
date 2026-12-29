import {afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, Injector, input, output, signal, WritableSignal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ButtonComponent, DialogComponent} from 'springest';
import {HttpErrorResponse} from '@angular/common/http';
import {writeFailureKey} from '@shared/api/write';
import {readerToast} from '@shared/ui/reader-toast';
import {AssessmentAttempt, AssessmentDone, AssessmentLoan, FineAttempts, fineWrites, moneyFormat, moneyOf, templatesResource} from '../fines.api';

/** The field a refusal of the form is about. */
type Invalid = 'template' | 'amount' | 'reason' | 'description';

@Component({
    selector: 'app-assessment-dialog',
    imports: [FormsModule, TranslatePipe, DialogComponent, ButtonComponent],
    templateUrl: './assessment-dialog.component.html',
    styleUrls: ['../../../shared/ui/_write-dialog.scss', '../fines-forms.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssessmentDialogComponent {
    readonly readerId = input<number>();
    readonly changed = output<void>();
    readonly done = output<AssessmentDone>();
    private readonly attempts = inject(FineAttempts);
    private readonly writes = fineWrites();
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private destroyed = false;
    protected readonly visible = signal(false);
    protected readonly loan = signal<AssessmentLoan | null>(null);
    protected readonly lost = signal(false);
    protected readonly templates = templatesResource(this.visible);
    protected readonly options = computed(() => this.templates.hasValue()
        ? this.templates.value().filter(template => template.type === (this.lost() ? 'LOST' : 'DAMAGE')) : []);
    protected readonly code = signal('');
    protected readonly selected = computed(() => this.options().find(template => template.code === this.code()));
    protected readonly amount = signal('');
    protected readonly reason = signal('');
    protected readonly description = signal('');
    protected readonly message = signal<string | null>(null);
    protected readonly invalid = signal<Invalid | null>(null);
    protected readonly money = moneyFormat();
    protected readonly attempt = computed(() => this.attempts.assessments().get(this.loan()?.id ?? 0));
    protected readonly pending = computed(() => [...this.attempts.assessments().values()]
        .filter(attempt => this.readerId() === undefined || attempt.loan.reader.id === this.readerId()));
    protected readonly sending = computed(() => this.attempt()?.state === 'sending');
    protected readonly override = computed(() => {
        const suggested = this.selected()?.suggestedAmount;
        return suggested !== null && suggested !== undefined && moneyOf(this.amount(), this.translate.currentLang()) !== suggested;
    });
    protected readonly writeOff = computed(() => this.lost() || this.code() === 'TOTAL_DAMAGE');

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);
    }

    hasPending(loanId: number): boolean { return this.attempts.assessments().has(loanId); }

    open(loan: AssessmentLoan, lost: boolean, event?: Event): void {
        (event?.target as HTMLElement | undefined)?.closest('button')?.focus();
        this.loan.set(loan);
        const pending = this.attempts.assessments().get(loan.id);
        this.lost.set(pending?.lost ?? lost);
        this.code.set(pending?.body.templateCode ?? (lost ? 'LOST' : ''));
        this.amount.set('');
        this.reason.set('');
        this.description.set('');
        this.message.set(null);
        this.invalid.set(null);
        this.visible.set(true);
    }
    protected choose(code: string): void {
        this.code.set(code);
        const suggested = this.selected()?.suggestedAmount;
        this.amount.set(suggested ? suggested.replace('.', this.translate.currentLang() === 'en' ? '.' : ',') : '');
        this.reason.set('');
        this.invalid.set(null);
    }
    protected type(field: WritableSignal<string>, value: string): void {
        field.set(value);
        this.invalid.set(null);
    }
    protected close(): void { if (!this.sending()) this.visible.set(false); }
    protected save(): void {
        const loan = this.loan();
        if (!loan || this.sending()) return;
        const existing = this.attempt();
        const amount = moneyOf(this.amount(), this.translate.currentLang());
        const invalid = existing ? null : this.invalidField(amount);
        if (invalid) {
            this.invalid.set(invalid);
            this.focus(`[name="${invalid}"]`);
            return;
        }
        const attempt: AssessmentAttempt = existing ?? {
            loan, lost: this.lost(), key: crypto.randomUUID(), state: 'sending', labelKey: this.selected()!.labelKey,
            body: {templateCode: this.code(), amount: amount ?? '',
                amountChangeReason: this.override() ? this.reason().trim() || null : null,
                description: this.description().trim() || null},
        };
        this.attempts.assessment({...attempt, state: 'sending'});
        const session = this.attempts.session();
        this.message.set(null);
        this.writes.assess(loan.id, attempt.body, attempt.key, attempt.lost).subscribe({
            next: result => {
                if (session !== this.attempts.session()) return;
                this.attempts.assessed(loan.id);
                this.toast(this.translate.instant('PAGES.FINES.ASSESSMENT_SAVED'));
                if (this.destroyed) return;
                this.visible.set(false);
                this.done.emit({loan: attempt.loan, lost: attempt.lost, result});
                this.changed.emit();
            },
            error: (error: unknown) => {
                if (session !== this.attempts.session()) return;
                const unknown = writeFailureKey(error) === 'ERRORS.SAVE_NO_ANSWER' ||
                    error instanceof HttpErrorResponse && error.status >= 500;
                // a refused retry says nothing about the first request; only a conflict shows it was not saved
                const conflict = error instanceof HttpErrorResponse && error.status === 409;
                if (unknown || existing && !conflict) this.attempts.assessment({...attempt, state: 'unknown'});
                else this.attempts.assessed(loan.id);
                const key = unknown ? 'PAGES.FINES.ASSESSMENT_UNKNOWN'
                    : conflict ? 'PAGES.FINES.ASSESSMENT_CHANGED' : writeFailureKey(error);
                if (this.destroyed) {
                    this.toast(this.translate.instant(key), attempt.loan.reader.name, 'error');
                    return;
                }
                this.fail(key);
                this.changed.emit();
            },
        });
    }
    /** The first field of the form that keeps it from being sent. */
    private invalidField(amount: string | null): Invalid | null {
        const reason = this.reason().trim();
        const description = this.description().trim();
        if (!this.selected()) return 'template';
        if (!amount) return 'amount';
        if (this.override() && !reason || reason.length > 500) return 'reason';
        return this.lost() && !description || description.length > 500 ? 'description' : null;
    }
    private fail(key: string): void {
        this.message.set(key);
        this.focus('.write-dialog__message');
    }
    private focus(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
            {injector: this.injector});
    }
}
