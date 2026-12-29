import { Routes } from '@angular/router';
import { PaginaBiblioteca } from './biblioteca/pagina-biblioteca';

export const routes: Routes = [
  { path: '', component: PaginaBiblioteca, title: 'Biblioteca, LectorPDF' },
  {
    path: 'leer/:id',
    loadComponent: () => import('./lector/pagina-lector').then((m) => m.PaginaLector),
    title: 'LectorPDF',
  },
  { path: '**', redirectTo: '' },
];
