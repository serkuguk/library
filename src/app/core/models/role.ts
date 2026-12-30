/** The roles of the API. A later version of it may name one this list does not have. */
export enum Roles {
  Admin = 'ADMIN',
  Librarian = 'LIBRARIAN',
  Reader = 'READER',
}

/** The page a signed-in user starts on; an unknown role counts as the one with the fewest rights. */
export function homeUrl(role: Roles): '/dashboard' | '/my-library' | '/catalog' {
  switch (role) {
    case Roles.Admin:
    case Roles.Librarian:
      return '/dashboard';
    case Roles.Reader:
      return '/my-library';
    default:
      return '/catalog';
  }
}
