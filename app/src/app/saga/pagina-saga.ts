import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Barra } from '../comun/barra';
import { Movimiento } from '../comun/movimiento';
import { TapaLibro } from '../comun/tapa-libro';
import { Biblioteca } from '../datos/biblioteca';
import { Libro, estadoDe } from '../datos/libro';
import { armarSagas, claveDeSaga, rango } from '../datos/sagas';

type Puesto = { numero: string; orden: number; libro?: Libro };

/** Los libros de una saga en orden, con un hueco donde falta alguno. */
@Component({
  selector: 'app-pagina-saga',
  imports: [RouterLink, Barra, TapaLibro],
  template: `
    <app-barra />
    <main class="pagina">
      @if (saga(); as s) {
        <h1>{{ s.nombre }}</h1>
        <p class="resumen">
          {{ s.leidos }} de {{ s.libros.length }} {{ s.libros.length === 1 ? 'leído' : 'leídos' }}.
          @if (s.siguiente; as l) {
            {{ estado(l) === 'leyendo' ? 'Estás con' : 'Sigue' }}
            <a [routerLink]="['/libro', l.id]">{{ l.titulo }}</a>.
          }
        </p>
        <ol>
          @for (p of puestos(); track p.numero + p.libro?.id) {
            <li [class.sigue]="p.libro && p.libro.id === s.siguiente?.id">
              @if (p.libro; as l) {
                <a [routerLink]="['/libro', l.id]" (click)="movimiento.viaja.set(l.id)">
                  <app-tapa-libro
                    [libro]="l"
                    [style.view-transition-name]="movimiento.viaja() === l.id ? 'libro' : null"
                  />
                  <span class="numero">{{ p.numero }}</span>
                  <span class="titulo">{{ l.titulo }}</span>
                </a>
                <span class="suave">{{ nombres[estado(l)] }}</span>
              } @else {
                <div class="hueco" aria-hidden="true"></div>
                <span class="numero">{{ p.numero }}</span>
                <span class="suave">Te falta</span>
              }
            </li>
          }
        </ol>
      } @else if (!cargando()) {
        <h1>{{ nombre() }}</h1>
        <p>No hay libros de esta saga en tu biblioteca. <a routerLink="/">Volver</a></p>
      }
    </main>
  `,
  styles: `
    .resumen {
      margin-top: 1rem;
      font-size: 1.1rem;
    }
    ol {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
      gap: 2.2rem 1.5rem;
      margin: 2.5rem 0;
      padding: 0;
      list-style: none;
    }
    li {
      max-width: 170px;
    }
    a:has(app-tapa-libro) {
      display: block;
      text-decoration: none;
    }
    .numero {
      display: block;
      margin-top: 0.5rem;
      font: 800 2.2rem/1 var(--titulos);
      letter-spacing: -0.03em;
    }
    .sigue .numero {
      color: var(--cinta);
    }
    .titulo {
      display: block;
      margin-top: 0.2rem;
      font: 600 1rem/1.3 var(--titulos);
      overflow-wrap: anywhere;
    }
    .hueco {
      aspect-ratio: 2 / 3;
      border: 2px dashed var(--estante);
      border-radius: 4px;
    }
  `,
})
export class PaginaSaga {
  readonly nombre = input.required<string>();
  private readonly biblioteca = inject(Biblioteca);
  protected readonly movimiento = inject(Movimiento);
  protected readonly cargando = signal(true);
  protected readonly estado = estadoDe;
  protected readonly nombres = { leido: 'Leído', leyendo: 'Leyendo', pendiente: 'Por leer' };
  protected readonly saga = computed(() =>
    armarSagas(this.biblioteca.libros()).find((s) => s.clave === claveDeSaga(this.nombre())),
  );
  protected readonly puestos = computed<Puesto[]>(() => {
    const s = this.saga();
    if (!s) return [];
    return [
      ...s.libros.map((libro) => ({
        numero: libro.saga!.numero,
        orden: rango(libro.saga!.numero)[0],
        libro,
      })),
      ...s.faltan.map((n) => ({ numero: String(n), orden: n })),
    ].sort((a, b) => a.orden - b.orden);
  });

  constructor() {
    this.biblioteca
      .cargar()
      .catch(() => undefined)
      .finally(() => this.cargando.set(false));
  }
}
