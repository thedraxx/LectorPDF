import {
  Component,
  ElementRef,
  afterNextRender,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { bajarTapa, urlDeTapa } from '../datos/autores';
import { listarTapas } from '../datos/tapas-abiertas';

/** Muestra las portadas de distintas ediciones para elegir una. */
@Component({
  selector: 'app-elegir-tapa',
  template: `
    <dialog
      #dialogo
      aria-labelledby="titulo-elegir"
      (cancel)="$event.preventDefault(); cerrado.emit()"
    >
      <h2 id="titulo-elegir">Elegir portada</h2>
      @if (tapas().length) {
        <ul>
          @for (t of tapas(); track t; let i = $index) {
            <li>
              <button
                type="button"
                [disabled]="!!bajando()"
                [class.bajando]="bajando() === t"
                [attr.aria-label]="'Portada ' + (i + 1) + ' de ' + tapas().length"
                (click)="elegir(t)"
              >
                <img [src]="url(t)" alt="" (error)="sacar(t)" />
              </button>
            </li>
          }
        </ul>
      }
      <p role="status">{{ mensaje() }}</p>
      <div class="acciones">
        <button type="button" (click)="cerrado.emit()">Cancelar</button>
        <span class="suave"
          >Portadas de
          <a href="https://openlibrary.org" target="_blank" rel="noopener">Open Library</a></span
        >
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      width: min(44rem, calc(100vw - 1.5rem));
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
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
      gap: 0.9rem;
      margin: 1rem 0;
      padding: 0;
      list-style: none;
    }
    li button {
      display: block;
      width: 100%;
      padding: 0;
      overflow: hidden;
      border-radius: 4px;
    }
    img {
      display: block;
      width: 100%;
      aspect-ratio: 2 / 3;
      object-fit: cover;
    }
    .bajando {
      outline: 3px solid var(--cinta);
      outline-offset: 2px;
    }
    p:not(:empty) {
      margin: 1rem 0;
    }
    .acciones {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: center;
    }
  `,
})
export class ElegirTapa {
  readonly titulo = input.required<string>();
  readonly autor = input.required<string>();
  readonly elegida = output<Blob>();
  readonly cerrado = output<void>();
  protected readonly tapas = signal<number[]>([]);
  protected readonly bajando = signal(0);
  protected readonly mensaje = signal('Buscando portadas…');
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  constructor() {
    afterNextRender(() => {
      this.dialogo().nativeElement.showModal();
      void this.buscar();
    });
  }

  protected readonly url = (t: number) => urlDeTapa(t, 'M');

  protected sacar(t: number): void {
    this.tapas.update((l) => l.filter((x) => x !== t));
    if (!this.tapas().length) this.mensaje.set('No se pudieron mostrar las portadas.');
  }

  private async buscar(): Promise<void> {
    if (!this.autor().trim()) {
      this.mensaje.set('Falta el autor. Agregalo en “Editar datos” para buscar portadas.');
      return;
    }
    try {
      this.tapas.set(await listarTapas(this.titulo(), this.autor()));
      this.mensaje.set(
        this.tapas().length ? '' : 'No hay portadas con ese título y ese autor. Podés subir una.',
      );
    } catch {
      this.mensaje.set('No se pudo consultar Open Library. Revisá tu conexión.');
    }
  }

  protected async elegir(t: number): Promise<void> {
    this.bajando.set(t);
    const blob = await bajarTapa(t);
    this.bajando.set(0);
    if (blob) this.elegida.emit(blob);
    else this.mensaje.set('No se pudo bajar esa portada. Probá con otra.');
  }
}
