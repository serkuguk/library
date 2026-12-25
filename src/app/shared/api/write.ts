import {HttpErrorResponse} from '@angular/common/http';
import {TimeoutError} from 'rxjs';

/** A form or a dialog waits this long for the answer to what it has sent. */
export const WRITE_TIMEOUT_MS = 15000;

/** The `type` the server has given its refusal, when it has given one. */
export const problemType = (error: unknown): string | undefined =>
    error instanceof HttpErrorResponse ? error.error?.type : undefined;

/** The words for a failed write that the screen does not treat in a way of its own. */
export function writeFailureKey(error: unknown): string {
    const status = error instanceof HttpErrorResponse ? error.status : undefined;

    if (error instanceof TimeoutError || status === 0) {
        return 'ERRORS.SAVE_NO_ANSWER';
    }

    if (status === 400) {
        return 'ERRORS.SAVE_INVALID';
    }

    return status === 403 ? 'ERRORS.SAVE_FORBIDDEN' : 'ERRORS.SAVE_FAILED';
}
