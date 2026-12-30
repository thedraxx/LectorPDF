import { Routes } from '@angular/router';
import { PaginaBiblioteca } from './biblioteca/pagina-biblioteca';

export const routes: Routes = [
  { path: '', component: PaginaBiblioteca, title: 'Biblioteca, LectorPDF' },
  {
    path: 'leer/:id',
    loadComponent: () => import('./lector/pagina-lector').then((m) => m.PaginaLector),
    title: 'LectorPDF',
  },
  {
    path: 'libro/:id',
    loadComponent: () => import('./libro/pagina-libro').then((m) => m.PaginaLibro),
    title: 'Ficha, LectorPDF',
  },
  {
    path: 'anio',
    loadComponent: () => import('./anio/pagina-anio').then((m) => m.PaginaAnio),
    title: 'Tu año, LectorPDF',
  },
  {
    path: 'autor/:nombre',
    loadComponent: () => import('./autor/pagina-autor').then((m) => m.PaginaAutor),
    title: 'Autor, LectorPDF',
  },
  {
    path: 'estanteria',
    loadComponent: () => import('./estanteria/pagina-estanteria').then((m) => m.PaginaEstanteria),
    title: 'Tu estantería, LectorPDF',
  },
  {
    path: 'saga/:nombre',
    loadComponent: () => import('./saga/pagina-saga').then((m) => m.PaginaSaga),
    title: 'Saga, LectorPDF',
  },
  {
    path: 'sala',
    loadComponent: () => import('./sala/pagina-sala').then((m) => m.PaginaSala),
    title: 'Biblioteca en 3D, LectorPDF',
  },
  { path: '**', redirectTo: '' },
];
