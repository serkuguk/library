import {createFeature, createReducer, on} from "@ngrx/store";
import {LoginError, SessionStatus, User} from './user.models';
import * as UserLoginActions from './user.actions';

export const USERS_FEATURE_KEY = 'users';

export interface UserState {
    status: SessionStatus;
    user: User | null;
    loginPending: boolean;
    loginError: LoginError | null;
}

export const initialState: UserState = {
    status: 'anonymous',
    user: null,
    loginPending: false,
    loginError: null
};

export const loginFeature = createFeature({
  name: USERS_FEATURE_KEY,
  reducer: createReducer(
    initialState,
    on(UserLoginActions.init,
      (state): UserState => state.status === 'known' ? state : {...state, status: 'checking'}
    ),

    on(UserLoginActions.initSuccess,
      (state, {user}): UserState => ({...state, status: 'known', user})
    ),

    on(UserLoginActions.initUnavailable,
      (state): UserState => ({...state, status: 'unavailable', user: null})
    ),

    // a sign-in on its way is not part of the session that ended
    on(UserLoginActions.sessionEnded,
      (state): UserState => ({...initialState, loginPending: state.loginPending})
    ),

    //Login
    on(UserLoginActions.login,
      (): UserState => ({...initialState, loginPending: true})
    ),

    on(UserLoginActions.loginSuccess,
      (state, {user}): UserState => ({...initialState, status: 'known', user})
    ),

    on(UserLoginActions.loginError,
      (state, {error}): UserState => ({...initialState, loginError: error})
    ),

    //Logout
    on(UserLoginActions.logOut,
      (): UserState => initialState
    ),
  )
})
