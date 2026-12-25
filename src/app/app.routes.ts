import { Routes } from '@angular/router';
import {
  isAuthCanMatch,
  loggedGuard,
  redirectLoggedInGuard
} from '@core/auth/auth.guard';
import { Roles } from '@core/models/role';
import { STAFF_ROLES } from '@pages/catalog/catalog.access';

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
    path: '**',
    canActivate: [loggedGuard],
    loadComponent: () => import('@pages/notfound-page/notfound-page.component').then(c => c.NotfoundPageComponent)
  }
];
