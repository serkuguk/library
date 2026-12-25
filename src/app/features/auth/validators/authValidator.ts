import {AbstractControl, ValidationErrors, ValidatorFn} from "@angular/forms";

export const passwordValidators: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  return control.value.startsWith('p')
    ? {startsWith: 'password do not has first letter to uppercase'}
    : null;
}

export function passwordWithParamsValidators(params: string): ValidatorFn {
  return (control: AbstractControl) => {
    return control.value.startsWith('p')
      ? {startsWithParam: {message: `password ${params} do not has first letter to uppercase`}}
      : null;
  }
}

/** `required` for a text: spaces alone count as nothing. */
export const requiredText: ValidatorFn = (control: AbstractControl<string | null>): ValidationErrors | null =>
  control.value?.trim() ? null : {required: true};
