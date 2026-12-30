import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';
import { leerPaginas } from '../datos/papel';
import { Subrayado, aMarkdown, cssDe, enOrden } from '../datos/subrayados';

/** Subrayados y notas de un libro. En los de papel se escriben acá. */
@Component({
  selector: 'app-notas-libro',
  imports: [RouterLink],
  template: `
    @if (lista().length || papel()) {
      <h2>Subrayados y notas</h2>
    }
    @if (papel()) {
      @if (escribiendo()) {
        <form (submit)="$event.preventDefault(); agregar(t.value, n.value, p.value)">
          <label>Cita <textarea #t rows="3" maxlength="5000"></textarea></label>
          <label>Nota <textarea #n rows="2" maxlength="5000"></textarea></label>
          <label
            >Página <input #p type="number" inputmode="numeric" min="1" max="99999" step="1"
          /></label>
          <div class="acciones">
            <button type="submit" class="principal">Guardar</button>
            <button type="button" (click)="escribiendo.set(false)">Cancelar</button>
          </div>
        </form>
      } @else {
        <button type="button" (click)="escribiendo.set(true)">Agregar cita o nota</button>
      }
    }
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
    <ul>
      @for (s of visibles(); track s.id) {
        <li [style.border-color]="css(s.color)">
          @if (s.texto) {
            <blockquote>{{ s.texto }}</blockquote>
          }
          @if (s.nota) {
            <p>{{ s.nota }}</p>
          }
          <p class="suave">
            @if (papel()) {
              {{ s.lugar }}
              <button type="button" class="enlace" (click)="borrar(s)">Borrar</button>
            } @else {
              <a [routerLink]="['/leer', libro().id]" [queryParams]="{ subrayado: s.id }">{{
                s.lugar || 'Ver en el libro'
              }}</a>
            }
          </p>
        </li>
      }
    </ul>
    @if (lista().length) {
      <div class="acciones">
        @if (visibles().length < lista().length) {
          <button type="button" (click)="todos.set(true)">Ver los {{ lista().length }}</button>
        }
        <button type="button" (click)="descargar()">Descargar en un archivo de texto</button>
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
      justify-items: start;
      max-width: 68ch;
      margin-top: 3rem;
    }
    :host(:not(:has(h2))) {
      display: none;
    }
    ul {
      display: grid;
      gap: 1.6rem;
      width: 100%;
      margin: 0.4rem 0;
      padding: 0;
      list-style: none;
    }
    ul:empty {
      display: none;
    }
    li {
      display: grid;
      gap: 0.4rem;
      padding-left: 1rem;
      border-left: 4px solid;
      overflow-wrap: anywhere;
    }
    blockquote {
      margin: 0;
      font: 1.08rem/1.55 var(--titulos);
      white-space: pre-line;
    }
    li p {
      white-space: pre-line;
    }
    form {
      display: grid;
      gap: 0.8rem;
      width: min(34rem, 100%);
    }
    label {
      display: grid;
      gap: 0.25rem;
    }
    textarea {
      width: 100%;
      padding: 0.6rem 0.9rem;
      border: 0;
      border-radius: 12px;
      background: var(--boton);
      color: inherit;
      font: inherit;
      resize: vertical;
    }
    input {
      width: 8rem;
    }
    .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .enlace {
      min-height: 0;
      margin-left: 0.6rem;
      padding: 0;
      background: none !important;
      color: inherit;
      text-decoration: underline;
    }
  `,
})
export class NotasLibro {
  readonly libro = input.required<Libro>();
  private readonly biblioteca = inject(Biblioteca);
  protected readonly css = cssDe;
  protected readonly escribiendo = signal(false);
  protected readonly error = signal('');
  protected readonly todos = signal(false);
  protected readonly papel = computed(() => this.libro().formato === 'papel');
  protected readonly lista = computed(() => enOrden(this.libro().subrayados));
  protected readonly visibles = computed(() =>
    this.todos() ? this.lista() : this.lista().slice(0, 10),
  );

  protected agregar(texto: string, nota: string, pagina: string): void {
    if (!texto.trim() && !nota.trim()) return this.error.set('Escribí la cita o una nota.');
    const n = leerPaginas(pagina);
    const total = this.libro().paginas;
    this.guardar((l) => [
      ...l,
      {
        id: crypto.randomUUID(),
        texto: texto.trim(),
        nota: nota.trim() || undefined,
        color: 'amarillo',
        creado: Date.now(),
        // sin el total alcanza con que queden en orden de página
        avance: n ? Math.min(1, n / (total ?? 100_000)) : 0,
        lugar: n ? `Página ${n}` : '',
      },
    ]);
    this.escribiendo.set(false);
  }

  protected borrar(s: Subrayado): void {
    this.guardar((l) => l.filter((x) => x.id !== s.id));
  }

  private guardar(cambio: (l: Subrayado[]) => Subrayado[]): void {
    this.error.set('');
    this.biblioteca
      .cambiarSubrayados(this.libro().id, cambio)
      .catch(() => this.error.set('No se pudo guardar. Probá de nuevo.'));
  }

  protected descargar(): void {
    const l = this.libro();
    const url = URL.createObjectURL(new Blob([aMarkdown(l)], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${l.titulo.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'libro'}, notas.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
