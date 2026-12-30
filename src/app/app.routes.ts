import { Routes } from '@angular/router';
import {
  isAuthCanMatch,
  loggedGuard,
  redirectLoggedInGuard
} from '@core/auth/auth.guard';
import { Roles } from '@core/models/role';
import { STAFF_ROLES } from '@core/auth/staff';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('@pages/landing/landing.component').then(c => c.LandingComponent)
  },
  {
    path: 'login',
    loadComponent: () => import('@pages/auth/components/login/login.component').then(c => c.LoginComponent),
    canActivate: [redirectLoggedInGuard]
  },
  {
    path: 'dashboard',
    loadComponent: () => import('@pages/home/home.component').then(c => c.HomeComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: [Roles.Admin, Roles.Librarian]}
  },
  {
    path: 'my-library',
    loadComponent: () => import('@pages/my-library/my-library.component').then(c => c.MyLibraryComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: [Roles.Reader]}
  },
  {
    path: 'catalog',
    loadComponent: () => import('@pages/catalog/catalog.component').then(c => c.CatalogComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard]
  },
  // before `catalog/:id`, which would take "new" for the number of a book
  {
    path: 'catalog/new',
    loadComponent: () => import('@pages/catalog/book-form/book-form.component').then(c => c.BookFormComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'catalog/:id/edit',
    loadComponent: () => import('@pages/catalog/book-form/book-form.component').then(c => c.BookFormComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'catalog/:id',
    loadComponent: () => import('@pages/catalog/book/book.component').then(c => c.BookComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard]
  },
  {
    path: 'readers',
    loadComponent: () => import('@pages/readers/readers.component').then(c => c.ReadersComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  // before `readers/:id`, which would take "new" for the number of a reader
  {
    path: 'readers/new',
    loadComponent: () => import('@pages/readers/reader-form/reader-form.component').then(c => c.ReaderFormComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'readers/:id/edit',
    loadComponent: () => import('@pages/readers/reader-form/reader-form.component').then(c => c.ReaderFormComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'readers/:id',
    loadComponent: () => import('@pages/readers/reader/reader.component').then(c => c.ReaderComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'issue',
    loadComponent: () => import('@pages/loans/issue/issue.component').then(c => c.IssueComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'return',
    loadComponent: () => import('@pages/loans/return/return.component').then(c => c.ReturnComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'reservations',
    loadComponent: () => import('@pages/reservations/reservations.component').then(c => c.ReservationsComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'fines',
    loadComponent: () => import('@pages/fines/fines.component').then(c => c.FinesComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: 'repairs',
    loadComponent: () => import('@pages/repairs/repairs.component').then(c => c.RepairsComponent),
    canMatch: [isAuthCanMatch],
    canActivate: [loggedGuard],
    data: {roles: STAFF_ROLES}
  },
  {
    path: '**',
    canActivate: [loggedGuard],
    loadComponent: () => import('@pages/notfound-page/notfound-page.component').then(c => c.NotfoundPageComponent)
  }
];
