import {
  Component,
  ElementRef,
  afterNextRender,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { Biblioteca } from '../datos/biblioteca';
import { Estado } from '../datos/libro';
import { leerPaginas } from '../datos/papel';

@Component({
  selector: 'app-nuevo-papel',
  template: `
    <dialog
      #dialogo
      aria-labelledby="titulo-papel"
      (cancel)="$event.preventDefault(); cerrado.emit()"
    >
      <h2 id="titulo-papel">Libro en papel</h2>
      <form (submit)="$event.preventDefault(); guardar(t.value, a.value, p.value)">
        <label>Título <input #t required maxlength="300" autocomplete="off" /></label>
        <label>Autor <input #a maxlength="200" autocomplete="off" /></label>
        <label
          >Páginas
          <input
            #p
            type="number"
            inputmode="numeric"
            min="1"
            max="99999"
            step="1"
            placeholder="Opcional"
        /></label>
        <div class="estados" role="group" aria-label="Estado">
          @for (e of estados; track e.valor) {
            <button
              type="button"
              [attr.aria-pressed]="estado() === e.valor"
              (click)="estado.set(e.valor)"
            >
              {{ e.nombre }}
            </button>
          }
        </div>
        @if (error()) {
          <p role="alert">{{ error() }}</p>
        }
        <div class="acciones">
          <button type="submit" class="principal" [disabled]="guardando()">Agregar</button>
          <button type="button" (click)="cerrado.emit()">Cancelar</button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(26rem, calc(100vw - 1.5rem));
      max-height: calc(100dvh - 1.5rem);
      padding: 1.3rem;
      overflow: auto;
      border: 0;
      border-radius: 22px;
      background: var(--panel);
      color: var(--tinta);
      transition:
        opacity 0.35s,
        transform 0.5s var(--fluido);
    }
    @starting-style {
      dialog[open] {
        opacity: 0;
        transform: translateY(40px) scale(0.94);
      }
    }
    dialog::backdrop {
      background: rgb(0 0 0 / 0.6);
      backdrop-filter: blur(8px);
    }
    form {
      display: grid;
      gap: 0.9rem;
      margin-top: 1rem;
    }
    label {
      display: grid;
      gap: 0.25rem;
    }
    input {
      width: 100%;
    }
    .estados {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      padding: 3px;
      border-radius: 999px;
      background: var(--boton);
    }
    .estados button {
      min-height: 2.2rem;
      padding-inline: 0.3rem;
      background: none;
    }
    .estados button[aria-pressed='true'] {
      background: var(--fondo);
      font-weight: 700;
    }
    .acciones {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class NuevoPapel {
  readonly cerrado = output<void>();
  private readonly biblioteca = inject(Biblioteca);
  private readonly router = inject(Router);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  protected readonly estados: { valor: Estado; nombre: string }[] = [
    { valor: 'pendiente', nombre: 'Por leer' },
    { valor: 'leyendo', nombre: 'Leyendo' },
    { valor: 'leido', nombre: 'Leído' },
  ];
  protected readonly estado = signal<Estado>('pendiente');
  protected readonly error = signal('');
  protected readonly guardando = signal(false);

  constructor() {
    afterNextRender(() => this.dialogo().nativeElement.showModal());
  }

  protected async guardar(titulo: string, autor: string, paginas: string): Promise<void> {
    if (!titulo.trim()) return this.error.set('Escribí el título del libro.');
    this.guardando.set(true);
    try {
      const libro = await this.biblioteca.agregarPapel({
        titulo,
        autor,
        paginas: leerPaginas(paginas),
        estado: this.estado(),
      });
      this.cerrado.emit();
      await this.router.navigate(['/libro', libro.id]);
    } catch {
      this.error.set('No se pudo guardar. Probá fuera del modo privado del navegador.');
    } finally {
      this.guardando.set(false);
    }
  }
}
