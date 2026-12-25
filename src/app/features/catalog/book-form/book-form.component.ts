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
    Injector,
    input,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {ActivatedRoute, Params, Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {map} from 'rxjs/operators';
import {BasicInputComponent, BasicSelectComponent, ButtonComponent, FormFieldComponent, TextareaComponent} from 'springest';
import {ToastService} from 'springest/toast';

import {CATEGORY_IDS, CategoryId, categoryKey} from '@shared/models/book-category';
import {markFormGroupTouched} from '@shared/utils';
import {
    BookData,
    BookDetails,
    bookResource,
    catalogWrites,
    COPY_CONDITIONS,
    CopyCondition,
    Language,
    LANGUAGES,
    PROBLEM,
    problemType,
    writeFailureKey,
} from '../catalog.api';
import {FROM_BOOK_FORM, toBookNumber} from '../catalog.navigation';
import {
    initialCopiesOfBook,
    isbnOfBook,
    lastYear,
    MAX_INITIAL_COPIES,
    textOfBook,
    toIsbn,
    yearOfBook,
} from './book-form.validators';

/** Value of the option "no category". The list needs one: with `null` its name overlaps the option. */
const NO_CATEGORY = 'none';

const LABEL_KEYS = [
    'PAGES.BOOK_FORM.NO_CATEGORY',
    ...CATEGORY_IDS.map(categoryKey),
    ...LANGUAGES.map((id) => `PAGES.BOOK.LANGUAGE.${id}`),
    ...COPY_CONDITIONS.map((id) => `PAGES.BOOK.CONDITION.${id}`),
];

/** The fields two people may have changed, with their names, in the order of the form. */
const FIELD_LABELS: Record<keyof BookData, string> = {
    title: 'PAGES.BOOK_FORM.TITLE_LABEL',
    author: 'PAGES.BOOK_FORM.AUTHOR_LABEL',
    category: 'PAGES.CATALOG.COL.CATEGORY',
    year: 'PAGES.CATALOG.COL.YEAR',
    language: 'PAGES.BOOK.LANGUAGE_LABEL',
    isbn: 'PAGES.CATALOG.COL.ISBN',
    publisher: 'PAGES.BOOK.PUBLISHER',
    description: 'PAGES.BOOK.DESCRIPTION',
};

/** What the catalogue holds in a field where it differs from the form: a key of a translation or a text. */
interface Difference {
    label: string;
    key?: string;
    text?: string | number;
}

const toLanguage = (value: string | null): Language | null => LANGUAGES.find((id) => id === value) ?? null;

function differenceOf(field: keyof BookData, value: string | number | null): Difference {
    const label = FIELD_LABELS[field];

    if (value === null) {
        return {label, key: field === 'category' ? 'PAGES.BOOK_FORM.NO_CATEGORY' : 'PAGES.BOOK_FORM.EMPTY_VALUE'};
    }

    if (field === 'category') {
        return {label, key: categoryKey(value as CategoryId)};
    }

    return field === 'language' && toLanguage(String(value))
        ? {label, key: `PAGES.BOOK.LANGUAGE.${value}`}
        : {label, text: value};
}

/** The fields in which the book of the catalogue is not what would be saved now. */
const differences = (typed: BookData, current: BookDetails): Difference[] =>
    (Object.keys(FIELD_LABELS) as (keyof BookData)[]).flatMap((field) => {
        const held = current[field];
        const value = typeof held === 'string' ? held.trim() || null : held;

        return typed[field] === value ? [] : [differenceOf(field, value)];
    });

/** A new book, or with a number in the address the change of one. */
@Component({
    selector: 'app-book-form',
    imports: [
        ReactiveFormsModule,
        RouterLink,
        TranslatePipe,
        FormFieldComponent,
        BasicInputComponent,
        BasicSelectComponent,
        TextareaComponent,
        ButtonComponent,
    ],
    templateUrl: './book-form.component.html',
    styleUrls: ['../_catalog-shared.scss', './book-form.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookFormComponent {
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly toast = inject(ToastService);
    private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
    private readonly injector = inject(Injector);
    /** Outlives the form, for what is done once another page shows. */
    private readonly appInjector = inject(EnvironmentInjector);
    private readonly writes = catalogWrites();
    private readonly backLink = viewChild.required<ElementRef<HTMLAnchorElement>>('backLink');

    /** The number of the changed book, bound by the router. */
    readonly id = input<string>();
    /** The search of the catalogue the form was opened from, only to go back to it. */
    readonly q = input<string>();
    readonly category = input<string>();
    readonly available = input<string>();
    readonly page = input<string>();

    /** The route says it, not `id`: the query of the address is bound to the inputs too. */
    protected readonly editing = inject(ActivatedRoute).snapshot.paramMap.has('id');
    private readonly number = computed(() => this.editing ? toBookNumber(this.id()) : undefined);
    protected readonly book = bookResource(this.number);
    /** The number of the book the form was filled with. */
    private readonly filled = signal<number | null>(null);
    protected readonly ready = computed(() => !this.editing || this.filled() === this.number());
    protected readonly notFound = computed(() => this.editing
        && (this.number() === undefined || this.book.statusCode() === 400 || this.book.statusCode() === 404));
    protected readonly loadFailed = computed(() => !this.ready() && !!this.book.error() && !this.book.isLoading());

    protected readonly form = new FormGroup({
        title: new FormControl('', {nonNullable: true, validators: textOfBook(300, true)}),
        author: new FormControl('', {nonNullable: true, validators: textOfBook(300, true)}),
        category: new FormControl<CategoryId | typeof NO_CATEGORY>(NO_CATEGORY, {nonNullable: true}),
        year: new FormControl('', {nonNullable: true, validators: yearOfBook}),
        language: new FormControl<Language | null>('ES', {validators: Validators.required}),
        isbn: new FormControl('', {nonNullable: true, validators: isbnOfBook}),
        publisher: new FormControl('', {nonNullable: true, validators: textOfBook(200)}),
        description: new FormControl('', {nonNullable: true, validators: textOfBook(5000)}),
        initialCopies: new FormControl<number | null>(1, {validators: [Validators.required, initialCopiesOfBook]}),
        condition: new FormControl<CopyCondition>('GOOD', {nonNullable: true}),
    });

    protected readonly sending = signal(false);
    /** The key of what the last attempt has to say to the user as a whole. */
    protected readonly message = signal<string | null>(null);
    protected readonly changes = signal<Difference[]>([]);
    /** The version of the book the next change is made from. */
    private version = 0;
    private destroyed = false;

    private readonly labels = toSignal(
        this.translate.stream(LABEL_KEYS).pipe(map((labels) => labels as Record<string, string>)),
        {initialValue: {} as Record<string, string>},
    );
    protected readonly categoryOptions = computed(() => [
        {id: NO_CATEGORY, label: this.labels()['PAGES.BOOK_FORM.NO_CATEGORY']},
        ...CATEGORY_IDS.map((id) => ({id, label: this.labels()[categoryKey(id)]})),
    ]);
    protected readonly languageOptions = computed(() =>
        LANGUAGES.map((id) => ({id, label: this.labels()[`PAGES.BOOK.LANGUAGE.${id}`]})));
    protected readonly conditionOptions = computed(() =>
        COPY_CONDITIONS.map((id) => ({id, label: this.labels()[`PAGES.BOOK.CONDITION.${id}`]})));

    protected readonly listParams = computed<Params>(() => ({
        q: this.q(),
        category: this.category(),
        available: this.available(),
        page: this.page(),
    }));
    /** Where "cancel" and the link above the form lead: the changed book, or else the catalogue. */
    protected readonly backPath = computed<(string | number)[]>(() => {
        const number = this.number();

        return number === undefined || this.notFound() ? ['/catalog'] : ['/catalog', number];
    });

    protected readonly maxCopies = MAX_INITIAL_COPIES;
    protected readonly maxYear = lastYear();
    /** Grey bars that stand for the form while the book loads. */
    protected readonly bars = [1, 2, 3, 4, 5];

    constructor() {
        inject(DestroyRef).onDestroy(() => this.destroyed = true);

        if (this.editing) {
            this.form.controls.initialCopies.disable();
            this.form.controls.condition.disable();
        }

        // once per book: a later answer must not overwrite what has been typed
        effect(() => {
            if (this.book.hasValue()) {
                const book = this.book.value();

                if (book.id !== untracked(this.filled)) {
                    untracked(() => this.fill(book));
                }
            }
        });
    }

    protected save(): void {
        if (this.sending()) {
            return;
        }

        const {isbn, initialCopies, condition} = this.form.controls;
        // what the server said about the ISBN does not outlive the attempt
        isbn.updateValueAndValidity();
        this.message.set(null);
        this.changes.set([]);

        if (this.form.invalid) {
            markFormGroupTouched(this.form);
            this.focusFirstInvalid();

            return;
        }

        this.sending.set(true);
        const number = this.number();
        const copies = initialCopies.value ?? 0;
        const request = number === undefined
            ? this.writes.createBook(
                {...this.data(), initialCopies: copies, condition: copies ? condition.value : null})
            : this.writes.updateBook(number, {...this.data(), version: this.version});

        request.subscribe({
            next: (book) => this.saved(book.id, number === undefined ? 'CREATED' : 'UPDATED'),
            error: (error: unknown) => this.refused(error, number),
        });
    }

    protected cancel(): void {
        void this.router.navigate(this.backPath(), {queryParams: this.listParams()});
    }

    protected retry(): void {
        this.book.reload();
        // the pressed button disappears, the focus must not be lost with it
        this.backLink().nativeElement.focus();
    }

    private fill(book: BookDetails): void {
        this.form.reset({
            title: book.title,
            author: book.author,
            category: book.category ?? NO_CATEGORY,
            year: book.year === null ? '' : String(book.year),
            language: toLanguage(book.language),
            isbn: book.isbn ?? '',
            publisher: book.publisher ?? '',
            description: book.description ?? '',
        });
        this.version = book.version;
        this.message.set(null);
        this.changes.set([]);
        this.sending.set(false);
        this.filled.set(book.id);
    }

    /** The fields as they are sent. */
    private data(): BookData {
        const {title, author, category, year, language, isbn, publisher, description} = this.form.getRawValue();

        return {
            title: title.trim(),
            author: author.trim(),
            category: category === NO_CATEGORY ? null : category,
            year: year.trim() ? Number(year) : null,
            // only a valid form is sent, and a valid one names a language
            language: language!,
            isbn: toIsbn(isbn) || null,
            publisher: publisher.trim() || null,
            description: description.trim() || null,
        };
    }

    private saved(id: number, done: 'CREATED' | 'UPDATED'): void {
        const message = this.translate.instant(`PAGES.BOOK_FORM.${done}`);
        const tell = (): void => this.toast.mostrarToast(message);

        // a user who has left the form meanwhile stays where they went
        if (this.destroyed) {
            tell();

            return;
        }

        // "back" must not return to the form that was sent. The message comes after the card has
        // taken the focus: shown while nothing has it, its cross would take it and lose it again
        void this.router.navigate(['/catalog', id],
            {queryParams: this.listParams(), replaceUrl: true, info: FROM_BOOK_FORM})
            .finally(() => afterNextRender(tell, {injector: this.appInjector}));
    }

    private refused(error: unknown, number: number | undefined): void {
        const type = problemType(error);

        if (type === PROBLEM.bookChanged && number !== undefined) {
            this.compare(number);

            return;
        }

        const taken = type === PROBLEM.isbnTaken;
        let reason = writeFailureKey(error);

        if (taken) {
            reason = 'PAGES.BOOK_FORM.ISBN_TAKEN';
        } else if (number !== undefined && (error as {status?: number}).status === 404) {
            reason = 'PAGES.BOOK.NOT_FOUND';
        }

        if (this.destroyed) {
            this.tellRefusal(reason, number);

            return;
        }

        this.sending.set(false);

        if (taken) {
            const {isbn} = this.form.controls;
            isbn.setErrors({taken: true});
            isbn.markAsTouched();
            this.focus('isbn');

            return;
        }

        this.message.set(reason);
        this.focusSubmit();
    }

    /**
     * Another change came first. The next "save" is made from the newer version, after the user has
     * seen what it holds. When it already holds what was typed, the answer to an earlier save was lost.
     */
    private compare(number: number): void {
        this.writes.readBook(number).subscribe({
            next: (current) => {
                const changes = differences(this.data(), current);
                this.version = current.version;

                if (!changes.length) {
                    this.saved(current.id, 'UPDATED');
                } else if (this.destroyed) {
                    this.tellRefusal('PAGES.BOOK_FORM.CHANGED', number);
                } else {
                    this.sending.set(false);
                    this.message.set('PAGES.BOOK_FORM.CHANGED');
                    this.changes.set(changes);
                    this.focusSubmit();
                }
            },
            // nothing was saved: the change had been refused
            error: (error: {status?: number}) => {
                const reason = error.status === 404 ? 'PAGES.BOOK.NOT_FOUND' : 'ERRORS.SAVE_FAILED';

                if (this.destroyed) {
                    this.tellRefusal(reason, number);

                    return;
                }

                this.sending.set(false);
                this.message.set(reason);
                this.focusSubmit();
            },
        });
    }

    /** The form is gone, so the message of the app says that the book was not saved, and why. */
    private tellRefusal(reason: string, number: number | undefined): void {
        const {title} = this.data();
        const why = this.translate.instant(reason);

        // without an answer it is not known that nothing was saved
        if (reason === 'ERRORS.SAVE_NO_ANSWER') {
            this.toast.mostrarToast(why, title, 'error');

            return;
        }

        const what = number === undefined ? 'PAGES.BOOK_FORM.NOT_CREATED' : 'PAGES.BOOK_FORM.NOT_SAVED';
        this.toast.mostrarToast(this.translate.instant(what, {title}), why, 'error');
    }

    /**
     * The button was off while it waited and the focus was lost with it. A user who has gone on to
     * a field meanwhile stays there.
     */
    private focusSubmit(): void {
        afterNextRender(() => {
            if (!document.activeElement || document.activeElement === document.body) {
                this.host.nativeElement.querySelector<HTMLElement>('button[type="submit"]')?.focus();
            }
        }, {injector: this.injector});
    }

    private focusFirstInvalid(): void {
        const [field] = Object.entries(this.form.controls).find(([, control]) => control.invalid) ?? [];

        if (field) {
            this.focus(field);
        }
    }

    /** After the render, so that the field is read together with its error. */
    private focus(field: string): void {
        afterNextRender(() => this.host.nativeElement
            .querySelector<HTMLElement>(`[data-field="${field}"] :is(input, textarea, [role="combobox"])`)
            ?.focus(), {injector: this.injector});
    }
}
