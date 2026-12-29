import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Barra } from '../comun/barra';
import { Movimiento } from '../comun/movimiento';
import { TapaLibro } from '../comun/tapa-libro';
import { Biblioteca } from '../datos/biblioteca';

@Component({
  selector: 'app-pagina-autor',
  imports: [RouterLink, Barra, TapaLibro],
  template: `
    <app-barra />
    <main class="pagina">
      <h1>{{ nombre() }}</h1>
      <p class="suave">
        {{ libros().length === 1 ? '1 libro' : libros().length + ' libros' }} en tu biblioteca,
        {{ leidos() }} {{ leidos() === 1 ? 'leído' : 'leídos' }}
      </p>
      <ul>
        @for (l of libros(); track l.id) {
          <li>
            <a [routerLink]="['/libro', l.id]" (click)="movimiento.viaja.set(l.id)"
              ><app-tapa-libro
                [libro]="l"
                [style.view-transition-name]="movimiento.viaja() === l.id ? 'libro' : null"
              />{{ l.titulo }}</a
            >
          </li>
        }
      </ul>
    </main>
  `,
  styles: `
    h1 {
      margin-bottom: 0.8rem;
    }
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(130px, 170px));
      gap: 2rem 1.5rem;
      align-items: end;
      margin: 2.5rem 0;
      padding: 0;
      list-style: none;
    }
    a {
      font: 600 1rem/1.3 var(--titulos);
      text-decoration: none;
    }
    app-tapa-libro {
      margin-bottom: 0.6rem;
    }
  `,
})
export class PaginaAutor {
  readonly nombre = input.required<string>();
  private readonly biblioteca = inject(Biblioteca);
  protected readonly movimiento = inject(Movimiento);
  protected readonly libros = computed(() =>
    this.biblioteca.libros().filter((l) => l.autor === this.nombre()),
  );
  protected readonly leidos = computed(() => this.libros().filter((l) => l.terminado).length);

  constructor() {
    void this.biblioteca.cargar().catch(() => undefined);
  }
}
