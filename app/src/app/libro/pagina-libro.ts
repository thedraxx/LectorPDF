import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Barra } from '../comun/barra';
import { Biblioteca } from '../datos/biblioteca';
import { Libro, estadoDe } from '../datos/libro';
import { Libro3d } from './libro-3d';

@Component({
  selector: 'app-pagina-libro',
  imports: [RouterLink, Barra, Libro3d],
  templateUrl: './pagina-libro.html',
  styleUrl: './pagina-libro.css',
})
export class PaginaLibro {
  readonly id = input.required<string>();
  private readonly biblioteca = inject(Biblioteca);
  private readonly router = inject(Router);
  protected readonly cargando = signal(true);
  protected readonly quitando = signal(false);
  protected readonly notas = [1, 2, 3, 4, 5];
  protected readonly libro = computed(() =>
    this.biblioteca.libros().find((l) => l.id === this.id()),
  );
  protected readonly estantes = computed(() => [
    ...new Set(this.biblioteca.libros().flatMap((l) => l.estante ?? [])),
  ]);

  constructor() {
    this.biblioteca
      .cargar()
      .catch(() => undefined)
      .finally(() => this.cargando.set(false));
  }

  protected estado(l: Libro): string {
    const e = estadoDe(l);
    if (e === 'leido')
      return `Lo terminaste el ${new Date(l.terminado!).toLocaleDateString('es-AR')}`;
    return e === 'pendiente'
      ? 'Sin empezar'
      : `Vas por el ${Math.floor(l.avance * 100)}%${l.lugar ? ', ' + l.lugar : ''}`;
  }

  protected accion(l: Libro): string {
    return { leido: 'Volver a abrir', leyendo: 'Seguir leyendo', pendiente: 'Empezar a leer' }[
      estadoDe(l)
    ];
  }

  protected cambiar(cambios: Partial<Libro>): void {
    void this.biblioteca.actualizar(this.id(), cambios);
  }

  protected alternarLeido(l: Libro): void {
    this.cambiar({ terminado: l.terminado ? undefined : Date.now() });
  }

  protected async quitar(): Promise<void> {
    await this.biblioteca.quitar(this.id());
    await this.router.navigate(['/']);
  }
}
