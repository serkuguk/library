import { Roles } from "@core/models/role";
import { INavbarData } from "./interfaces/nav-bar-data.interface";

const HOME: INavbarData = {
  routerLink: '/',
  icon: 'pi pi-home',
  label: 'HOME'
};

const CATALOG: INavbarData = {
  routerLink: '/catalog',
  icon: 'pi pi-book',
  label: 'CATALOG',
  // the page of a book
  withSubpages: true
};

export const guestNavData: INavbarData[] = [
  HOME,
  {
    routerLink: '/',
    fragment: 'categories',
    icon: 'pi pi-th-large',
    label: 'CATEGORIES'
  },
  {
    routerLink: '/',
    fragment: 'books',
    icon: 'pi pi-book',
    label: 'BOOKS'
  },
  {
    routerLink: '/login',
    icon: 'pi pi-user',
    label: 'ACCOUNT'
  }
];

export const navabarData: INavbarData[] = [
  HOME,
  {
    routerLink: '/dashboard',
    icon: 'pi pi-chart-bar',
    label: 'DASHBOARD'
  },
  {
    label: 'WORK',
    isGroupHeader: true
  },
  CATALOG,
  {
    routerLink: '/readers',
    icon: 'pi pi-users',
    label: 'READERS',
    // the pages of a reader
    withSubpages: true
  },
  {
    routerLink: '/issue',
    icon: 'pi pi-arrow-right',
    label: 'ISSUE'
  },
  {
    routerLink: '/return',
    icon: 'pi pi-undo',
    label: 'RETURN'
  },
  {
    routerLink: '/reservations',
    icon: 'pi pi-bookmark',
    label: 'RESERVATIONS'
  },
  {
    routerLink: '/fines',
    icon: 'pi pi-dollar',
    label: 'FINES'
  },
  {
    routerLink: '/repairs',
    icon: 'pi pi-wrench',
    label: 'REPAIRS'
  },
  {
    routerLink: '/orders',
    icon: 'pi pi-box',
    label: 'ORDERS'
  }
]

/** What a user whose role is not known yet is offered, and a role this version does not know. */
export const basicNavData: INavbarData[] = [HOME, CATALOG];

export const readerNavData: INavbarData[] = [
  HOME,
  {
    routerLink: '/my-library',
    icon: 'pi pi-bookmark',
    label: 'MY_LIBRARY'
  },
  CATALOG
];

const ROLE_NAV_DATA: Partial<Record<string, INavbarData[]>> = {
  [Roles.Admin]: navabarData,
  [Roles.Librarian]: navabarData,
  [Roles.Reader]: readerNavData
};

/** The menu of a signed-in user. Until the role is known, and for an unknown one, it is the short one. */
export function signedInNavData(role: Roles | undefined): INavbarData[] {
  return ROLE_NAV_DATA[role ?? ''] ?? basicNavData;
}
