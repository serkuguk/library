import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    EnvironmentInjector,
    inject,
    input,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {BasicInputComponent, ButtonComponent, CheckboxComponent, FormFieldComponent} from 'springest';

import {problemType, writeFailureKey} from '@shared/api/write';
import {unbroken} from '@shared/ui/write-dialog';
import {formFocus, markFormGroupTouched, oneLine, toRecordNumber, trimmedText} from '@shared/utils';
import {PROBLEM, ReaderData, ReaderDetails, readerResource, readerWrites} from '../readers.api';
import {readerToast} from '@shared/ui/reader-toast';
import {FROM_READER_FORM} from '../readers.navigation';
import {birthDateOfReader, emailOfReader, fromDay, phoneOfReader, toDay} from './reader-form.validators';

/** The fields two people may have changed, with their names, in the order of the form. */
const FIELD_LABELS: Record<keyof ReaderData, string> = {
    name: 'PAGES.READER_FORM.NAME',
    phone: 'PAGES.READER.PHONE',
    email: 'PAGES.READER.EMAIL',
    birthDate: 'PAGES.READER.BIRTH_DATE',
    address: 'PAGES.READER.ADDRESS',
};

/** What the library holds in a field where it differs from the form; `null` when it holds nothing. */
interface Difference {
    label: string;
    text: string | null;
}

/** The fields in which the reader of the library is not what would be saved now. */
const differences = (typed: ReaderData, current: ReaderDetails): Difference[] =>
    (Object.keys(FIELD_LABELS) as (keyof ReaderData)[])
        .filter((field) => typed[field] !== current[field])
        .map((field) => ({
            label: FIELD_LABELS[field],
            text: field === 'birthDate' ? fromDay(current.birthDate) || null : current[field],
        }));

/** The registration of a reader, or with a number in the address the change of one. */
@Component({
    selector: 'app-reader-form',
    imports: [
        ReactiveFormsModule,
        RouterLink,
        TranslatePipe,
        FormFieldComponent,
        BasicInputComponent,
        CheckboxComponent,
        ButtonComponent,
    ],
    templateUrl: './reader-form.component.html',
    styleUrls: ['../../../shared/ui/_record.scss', './reader-form.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReaderFormComponent {
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly toast = readerToast();
    private readonly focus = formFocus();
    /** Outlives the form, for what is done once another page shows. */
    private readonly appInjector = inject(EnvironmentInjector);
    private readonly writes = readerWrites();
    private readonly backLink = viewChild.required<ElementRef<HTMLAnchorElement>>('backLink');

    /** The number of the changed reader, bound by the router. */
    readonly id = input<string>();

    /** The route says it, not `id`: the query of the address is bound to the inputs too. */
    protected readonly editing = inject(ActivatedRoute).snapshot.paramMap.has('id');
    private readonly number = computed(() => this.editing ? toRecordNumber(this.id()) : undefined);
    protected readonly reader = readerResource(this.number);
    /** The reader the form was filled with. */
    protected readonly filled = signal<ReaderDetails | null>(null);
    protected readonly fromForm = FROM_READER_FORM;
    protected readonly ready = computed(() => !this.editing || this.filled()?.id === this.number());
    protected readonly notFound = computed(() => this.editing
        && (this.number() === undefined || this.reader.statusCode() === 400 || this.reader.statusCode() === 404));
    protected readonly loadFailed = computed(() =>
        !this.ready() && !!this.reader.error() && !this.reader.isLoading());

    protected readonly form = new FormGroup({
        name: new FormControl('', {nonNullable: true, validators: trimmedText(200, true)}),
        phone: new FormControl('', {nonNullable: true, validators: phoneOfReader}),
        email: new FormControl('', {nonNullable: true, validators: emailOfReader}),
        birthDate: new FormControl('', {nonNullable: true, validators: birthDateOfReader}),
        address: new FormControl('', {nonNullable: true, validators: trimmedText(500)}),
        /** Only asked at the registration, and not sent. */
        rules: new FormControl(false, {nonNullable: true, validators: Validators.requiredTrue}),
    });

    protected readonly sending = signal(false);
    /** The key of what the last attempt has to say to the user as a whole. */
    protected readonly message = signal<string | null>(null);
    protected readonly changes = signal<Difference[]>([]);
    /** The version of the reader the next change is made from. */
    private version = 0;
    private destroyed = false;

    /** Where "cancel" and the link above the form lead: the changed reader, or else the list. */
    protected readonly backPath = computed<(string | number)[]>(() => {
        const number = this.number();

        return number === undefined || this.notFound() ? ['/readers'] : ['/readers', number];
    });

    /** Grey bars that stand for the form while the reader loads. */
    protected readonly bars = [1, 2, 3, 4, 5];

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        if (this.editing) {
            this.form.controls.rules.disable();
        }

        // once per reader: a later answer must not overwrite what has been typed
        effect(() => {
            if (this.reader.hasValue()) {
                const reader = this.reader.value();

                if (reader.id !== untracked(this.filled)?.id) {
                    untracked(() => this.fill(reader));
                }
            }
        });
    }

    protected save(): void {
        if (this.sending()) {
            return;
        }

        // what the server said about the email does not outlive the attempt
        this.form.controls.email.updateValueAndValidity();
        this.message.set(null);
        this.changes.set([]);

        if (this.form.invalid) {
            markFormGroupTouched(this.form);
            this.focus.firstInvalid(this.form);

            return;
        }

        this.sending.set(true);
        const number = this.number();
        const request = number === undefined
            ? this.writes.register(this.data())
            : this.writes.update(number, {...this.data(), version: this.version});

        request.subscribe({
            next: (reader) => this.saved(reader, number === undefined),
            error: (error: unknown) => this.refused(error, number),
        });
    }

    protected cancel(): void {
        void this.router.navigate(this.backPath(), {info: FROM_READER_FORM});
    }

    protected retry(): void {
        this.reader.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.backLink().nativeElement.focus();
    }

    private fill(reader: ReaderDetails): void {
        this.form.reset({
            name: reader.name,
            phone: reader.phone,
            email: reader.email,
            birthDate: fromDay(reader.birthDate),
            address: reader.address ?? '',
        });
        this.version = reader.version;
        this.message.set(null);
        this.changes.set([]);
        this.sending.set(false);
        this.filled.set(reader);
    }

    /** The fields as they are sent. */
    private data(): ReaderData {
        const {name, phone, email, birthDate, address} = this.form.getRawValue();

        return {
            name: oneLine(name),
            phone: phone.trim(),
            email: email.trim(),
            birthDate: toDay(birthDate),
            address: oneLine(address) || null,
        };
    }

    private saved({id, ticket}: ReaderDetails, registered: boolean): void {
        const message = registered
            ? this.translate.instant('PAGES.READER_FORM.REGISTERED', {ticket: unbroken(ticket)})
            : this.translate.instant('PAGES.BOOK_FORM.UPDATED');
        const tell = (): void => this.toast(message);

        // a user who has left the form meanwhile stays where they went
        if (this.destroyed) {
            tell();

            return;
        }

        // "back" must not return to the form that was sent. The message comes after the card has
        // taken the focus: shown while nothing has it, its cross would take it and lose it again
        void this.router.navigate(['/readers', id], {replaceUrl: true, info: FROM_READER_FORM})
            .finally(() => afterNextRender(tell, {injector: this.appInjector}));
    }

    private refused(error: unknown, number: number | undefined): void {
        const type = problemType(error);

        if (type === PROBLEM.readerChanged && number !== undefined) {
            this.compare(number);

            return;
        }

        const taken = type === PROBLEM.emailTaken;
        let reason = writeFailureKey(error);

        if (taken) {
            reason = 'PAGES.READER_FORM.EMAIL_TAKEN';
        } else if (number !== undefined && (error as {status?: number}).status === 404) {
            reason = 'PAGES.READER.NOT_FOUND';
        }

        if (this.destroyed) {
            this.tellRefusal(reason);

            return;
        }

        this.sending.set(false);

        if (taken) {
            const {email} = this.form.controls;
            email.setErrors({taken: true});
            email.markAsTouched();
            this.focus.field('email');

            return;
        }

        this.message.set(reason);
        this.focus.submit();
    }

    /**
     * Another change came first. The next "save" is made from the newer version, after the user has
     * seen what it holds. When it already holds what was typed, the answer to an earlier save was lost.
     */
    private compare(number: number): void {
        this.writes.read(number).subscribe({
            next: (current) => {
                const changes = differences(this.data(), current);
                this.version = current.version;

                if (!changes.length) {
                    this.saved(current, false);
                } else if (this.destroyed) {
                    this.tellRefusal('PAGES.READER_FORM.CHANGED');
                } else {
                    this.sending.set(false);
                    this.message.set('PAGES.READER_FORM.CHANGED');
                    this.changes.set(changes);
                    this.focus.submit();
                }
            },
            // nothing was saved: the change had been refused
            error: (error: {status?: number}) => {
                const reason = error.status === 404 ? 'PAGES.READER.NOT_FOUND' : 'ERRORS.SAVE_FAILED';

                if (this.destroyed) {
                    this.tellRefusal(reason);

                    return;
                }

                this.sending.set(false);
                this.message.set(reason);
                this.focus.submit();
            },
        });
    }

    /** The form is gone, so the message of the app says that the reader was not saved, and why. */
    private tellRefusal(reason: string): void {
        const {name} = this.data();
        const why = this.translate.instant(reason);

        // without an answer it is not known that nothing was saved
        if (reason === 'ERRORS.SAVE_NO_ANSWER') {
            this.toast(why, name, 'error');

            return;
        }

        const what = this.editing ? 'PAGES.READER_FORM.NOT_SAVED' : 'PAGES.READER_FORM.NOT_REGISTERED';
        this.toast(this.translate.instant(what, {name}), why, 'error');
    }
}
