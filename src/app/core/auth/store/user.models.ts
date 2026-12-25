export type {User} from "@core/models/backend/user";

/** Whether there is a session, and whether it is known who it belongs to. */
export type SessionStatus = 'anonymous' | 'checking' | 'known' | 'unavailable';

/** Why a sign-in failed; the text of the message is a matter of the page. */
export type LoginError = 'credentials' | 'unavailable';
