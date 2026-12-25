/** The users of the specs, in the shape the API answers with. */
import {User} from '@core/models/backend/user';
import {Roles} from '@core/models/role';

export const ADMIN: User = {login: 'admin', name: 'Ada Admin', role: Roles.Admin};
export const LIBRARIAN: User = {login: 'librarian', name: 'Lia Bravo', role: Roles.Librarian};
export const READER: User = {login: 'reader', name: 'Rita Lopez', role: Roles.Reader};
/** A role this version of the app does not know. */
export const STRANGER: User = {login: 'stranger', name: 'Sam Nadie', role: 'AUDITOR' as Roles};
