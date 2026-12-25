import {createFeatureSelector, createSelector} from "@ngrx/store";
import {USERS_FEATURE_KEY, UserState} from './user.reducer';

export const getUserState = createFeatureSelector<UserState>(USERS_FEATURE_KEY);

export const getStatus = createSelector(
  getUserState,
  (state: UserState) => state.status
);

export const getUser = createSelector(
  getUserState,
  (state: UserState) => state.user
);

export const getLoading = createSelector(
  getUserState,
  (state: UserState) => state.loginPending
)

export const getLoadingError = createSelector(
  getUserState,
  (state: UserState) => state.loginError
)
