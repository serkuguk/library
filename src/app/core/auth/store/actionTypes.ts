export enum Types {
  INIT = '[User] Init: Start',
  INIT_AUTHORIZED = '[User] Init: Authorized',
  INIT_UNAVAILABLE = '[User] Init: Unavailable',
  SESSION_ENDED = '[User] Session: Ended',

  LOGIN = '[User] Login: Start',
  LOGIN_SUCCESS = '[User] Login: Success',
  LOGIN_ERROR = '[User] Login: Error',

  LOGOUT = '[User] Logout: Start'
}
