import {Component, OnInit, computed, inject, signal, ChangeDetectionStrategy} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';
import {Store} from '@ngrx/store'
import { markFormGroupTouched, regexErrors } from '@shared/utils';

import * as fromLoginAction from '@core/auth/store/user.actions';
import * as fromLoginSelectors from '@core/auth/store/user.selectors';
import {LoginError} from '@core/auth/store/user.models';
import {requiredText} from '../../validators/authValidator';

import {TranslatePipe} from "@ngx-translate/core";
import {BasicInputComponent, ButtonComponent, FormFieldComponent, PasswordInputComponent} from "springest";

const ERROR_KEY: Record<LoginError, string> = {
  credentials: 'ERRORS.LOGIN_CREDENTIALS',
  unavailable: 'ERRORS.SERVER_UNAVAILABLE',
};

@Component({
  selector: 'app-login',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslatePipe,
    FormFieldComponent,
    BasicInputComponent,
    PasswordInputComponent,
    ButtonComponent
  ],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LoginComponent implements OnInit {

  public loginForm!: FormGroup<{
    username: FormControl<string | null>;
    password: FormControl<string | null>;
  }>
  public isInline: boolean = false;
  public regexErrors = regexErrors
  /** A picture that did not load is removed instead of leaving a broken icon. */
  readonly pictureFailed = signal(false);

  private readonly fb = inject(FormBuilder);
  private readonly store: Store = inject(Store);

  readonly loading = toSignal(this.store.select(fromLoginSelectors.getLoading), {requireSync: true});
  private readonly error = toSignal(this.store.select(fromLoginSelectors.getLoadingError), {requireSync: true});
  /** The text of the last refusal; the state keeps only why it was refused. */
  readonly errorKey = computed(() => {
    const error = this.error();

    return error ? ERROR_KEY[error] : null;
  });

  ngOnInit(): void {
    this.loginForm = this.fb.group({
        username: this.fb.control<string | null>(null, {validators: [requiredText]}),
        password: this.fb.control<string | null>(null, {validators: [Validators.required]})
    })
  }

  login(): void {
    // the answer to the previous attempt is still on its way
    if (this.loading()) {
      return;
    }

    if (!this.loginForm.valid) {
      markFormGroupTouched(this.loginForm);
      return;
    }

    // both fields are required, so a valid form holds strings
    const {username, password} = this.loginForm.value;
    this.store.dispatch(fromLoginAction.login({login: username!, password: password!}));

  }
}
