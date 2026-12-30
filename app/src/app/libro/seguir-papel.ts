import { Component, computed, inject, input, signal } from '@angular/core';
import { Biblioteca } from '../datos/biblioteca';
import { Libro, estaLeido } from '../datos/libro';
import { anotarPagina, leerPaginas } from '../datos/papel';
import { proyectar } from '../datos/ritmo';

/** Avance y préstamo de un libro en papel. */
@Component({
  selector: 'app-seguir-papel',
  template: `
    @if (!leido()) {
      <form (submit)="$event.preventDefault(); anotar(p.value)">
        <label for="pagina">Voy por la página</label>
        <input
          #p
          id="pagina"
          type="number"
          inputmode="numeric"
          min="1"
          step="1"
          required
          [max]="libro().paginas ?? 99999"
          [value]="libro().posicion ?? ''"
        />
        @if (libro().paginas) {
          <span class="suave">de {{ libro().paginas }}</span>
        }
        <button type="submit" class="principal">Anotar</button>
      </form>
      @if (proyeccion(); as texto) {
        <p>{{ texto }}</p>
      }
    }
    @if (libro().prestado; as x) {
      <div class="linea">
        <p>
          Se lo prestaste a <strong>{{ x.a }}</strong> el {{ desde() }}.
        </p>
        <button type="button" (click)="cambiar({ prestado: undefined })">Ya volvió</button>
      </div>
    } @else if (prestando()) {
      <form (submit)="$event.preventDefault(); prestar(q.value)">
        <label for="quien">Se lo presté a</label>
        <input #q id="quien" required maxlength="80" autocomplete="off" />
        <button type="submit" class="principal">Guardar</button>
        <button type="button" (click)="prestando.set(false)">Cancelar</button>
      </form>
    } @else {
      <button type="button" class="prestar" (click)="prestando.set(true)">Lo presté</button>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.9rem;
      justify-items: start;
    }
    form,
    .linea {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 0.7rem;
      align-items: center;
    }
    input[type='number'] {
      width: 6.5rem;
    }
  `,
})
export class SeguirPapel {
  readonly libro = input.required<Libro>();
  protected readonly leido = computed(() => estaLeido(this.libro()));
  protected readonly proyeccion = computed(() => {
    const p = proyectar(this.libro());
    if (!p) return '';
    const n = Math.max(1, Math.round(p.porDia));
    const dia = new Date(p.termina).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
    return `Vas a unas ${n} ${n === 1 ? 'página' : 'páginas'} por día. A este ritmo lo terminás cerca del ${dia}.`;
  });
  private readonly biblioteca = inject(Biblioteca);
  protected readonly prestando = signal(false);
  protected readonly desde = computed(() =>
    new Date(this.libro().prestado?.desde ?? 0).toLocaleDateString('es-AR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  );

  protected cambiar(cambios: Partial<Libro>): void {
    void this.biblioteca.actualizar(this.libro().id, cambios);
  }

  protected anotar(texto: string): void {
    const pagina = leerPaginas(texto);
    if (pagina)
      this.cambiar({
        ...anotarPagina(pagina, this.libro().paginas, this.libro().anotadas),
        abierto: Date.now(),
      });
  }

  protected prestar(a: string): void {
    if (!a.trim()) return;
    this.cambiar({ prestado: { a: a.trim(), desde: Date.now() } });
    this.prestando.set(false);
  }
}
