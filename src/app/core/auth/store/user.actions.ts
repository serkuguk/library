import {createAction, props} from '@ngrx/store'
import {LoginRequestInterface} from '@core/interfaces/auth/login-request.interface';
import {LoginError, User} from './user.models';
import {Types} from './actionTypes';

// Session. `init` asks who the user is; dispatch it through `checkSession`, which looks at the token first
export const init = createAction(
  Types.INIT
);

export const initSuccess = createAction(
  Types.INIT_AUTHORIZED,
  props<{ user: User }>()
);

export const initUnavailable = createAction(
  Types.INIT_UNAVAILABLE
);

export const sessionEnded = createAction(
  Types.SESSION_ENDED
);


// Login
export const login = createAction(
  Types.LOGIN,
  props<LoginRequestInterface>()
);

export const loginSuccess = createAction(
  Types.LOGIN_SUCCESS,
  props<{ user: User }>()
);

export const loginError = createAction(
  Types.LOGIN_ERROR,
  props<{ error: LoginError }>()
);


// Log Out
export const logOut = createAction(
  Types.LOGOUT
);
