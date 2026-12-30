import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Biblioteca } from '../datos/biblioteca';
import {
  ErrorGoodreads,
  LibroGoodreads,
  PlanImportacion,
  contarEtiquetas,
  decodificar,
  leerGoodreads,
  planear,
} from '../datos/goodreads';

const libros = (n: number) => `${n} ${n === 1 ? 'libro' : 'libros'}`;

@Component({
  selector: 'app-importar-goodreads',
  template: `
    <dialog
      #dialogo
      aria-labelledby="titulo-goodreads"
      (cancel)="$event.preventDefault(); cerrar()"
    >
      <h2 id="titulo-goodreads">Importar de Goodreads</h2>
      @if (hecho(); as texto) {
        <p role="status">{{ texto }}</p>
        <div class="acciones">
          <button type="button" class="principal" (click)="cerrado.emit()">Listo</button>
          <button type="button" [disabled]="ocupado()" (click)="deshacer()">Deshacer</button>
        </div>
      } @else if (plan(); as p) {
        @if (p.nuevos.length) {
          <p>Se van a agregar {{ cuenta(p.nuevos.length) }}:</p>
          <ul>
            @for (r of resumen(); track r) {
              <li>{{ r }}</li>
            }
          </ul>
        } @else {
          <p>No hay libros nuevos en ese archivo.</p>
        }
        @if (p.completar.length) {
          <p>
            A {{ cuenta(p.completar.length) }} que ya tenés se le suma el puntaje, la saga o que lo
            leíste.
          </p>
        }
        @if (p.iguales) {
          <p class="suave">{{ cuenta(p.iguales) }} sin cambios: ya estaban.</p>
        }
        @if (sinFecha(); as n) {
          <p class="suave">
            {{ n }} sin fecha de lectura: se marcan como leídos, pero no cuentan en “Tu año”. La
            fecha se agrega en “Editar datos”.
          </p>
        }
        @if (etiquetas().length) {
          <label class="opcion">
            <input
              #e
              type="checkbox"
              [checked]="conEtiquetas()"
              (change)="conEtiquetas.set(e.checked)"
            />
            <span
              >Usar mis estantes de Goodreads
              <small class="suave">{{ etiquetas().join(', ') }}</small></span
            >
          </label>
        }
        <div class="acciones">
          @if (p.nuevos.length || p.completar.length) {
            <button type="button" class="principal" [disabled]="ocupado()" (click)="importar(p)">
              {{ ocupado() ? 'Importando…' : 'Importar' }}
            </button>
          }
          <button type="button" [disabled]="ocupado()" (click)="cerrar()">Cancelar</button>
        </div>
      } @else {
        <ol>
          <li>
            En una computadora, abrí
            <a href="https://www.goodreads.com/review/import" target="_blank" rel="noopener"
              >Importar y exportar de Goodreads</a
            >
            con tu cuenta.
          </li>
          <li>Tocá “Export Library” y esperá a que aparezca el enlace para descargar.</li>
          <li>Elegí acá el archivo que se descargó.</li>
        </ol>
        <div class="acciones">
          <button type="button" class="principal" (click)="archivo.click()">Elegir archivo</button>
          <button type="button" (click)="cerrar()">Cancelar</button>
        </div>
        <input
          #archivo
          type="file"
          hidden
          accept=".csv,text/csv"
          aria-label="Archivo de Goodreads"
          (change)="leer(archivo)"
        />
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
    </dialog>
  `,
  styles: `
    dialog {
      width: min(30rem, calc(100vw - 1.5rem));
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
    p {
      margin: 0.8rem 0;
    }
    ol,
    ul {
      display: grid;
      gap: 0.4rem;
      margin: 0.8rem 0;
      padding-left: 1.3rem;
    }
    .opcion {
      display: flex;
      gap: 0.7rem;
      align-items: start;
      margin: 1rem 0;
    }
    .opcion input {
      flex: none;
      width: 1.2rem;
      height: 1.2rem;
      min-height: 0;
      margin-top: 0.15rem;
      accent-color: var(--accion);
    }
    small {
      display: block;
      overflow-wrap: anywhere;
    }
    .acciones {
      display: flex;
      gap: 0.5rem;
      margin-top: 1.2rem;
    }
  `,
})
export class ImportarGoodreads {
  readonly cerrado = output<void>();
  private readonly biblioteca = inject(Biblioteca);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  protected readonly plan = signal<PlanImportacion | null>(null);
  protected readonly conEtiquetas = signal(false);
  protected readonly ocupado = signal(false);
  protected readonly hecho = signal('');
  protected readonly error = signal('');
  protected readonly cuenta = libros;
  private volver?: () => Promise<void>;

  protected readonly resumen = computed(() => {
    const nuevos = this.plan()?.nuevos ?? [];
    const contar = (si: (g: LibroGoodreads) => boolean) => nuevos.filter(si).length;
    const propios = new Set(nuevos.flatMap((g) => g.estante ?? []));
    return [
      [contar((g) => g.estado === 'leido'), 'leídos'] as const,
      [contar((g) => g.estado === 'leyendo'), 'que estás leyendo'] as const,
      [contar((g) => g.estado === 'pendiente' && !g.estante), 'por leer'] as const,
      ...[...propios].map((e) => [contar((g) => g.estante === e), `en “${e}”`] as const),
    ]
      .filter(([n]) => n)
      .map(([n, que]) => `${n} ${n === 1 && que === 'leídos' ? 'leído' : que}`);
  });
  protected readonly sinFecha = computed(
    () => (this.plan()?.nuevos ?? []).filter((g) => g.estado === 'leido' && !g.leido).length,
  );
  protected readonly etiquetas = computed(() => {
    const todas = [...contarEtiquetas(this.plan()?.nuevos ?? [])].map(([e, n]) => `${e} (${n})`);
    return todas.length > 8 ? [...todas.slice(0, 8), `y ${todas.length - 8} más`] : todas;
  });

  constructor() {
    afterNextRender(() => this.dialogo().nativeElement.showModal());
  }

  protected cerrar(): void {
    if (!this.ocupado()) this.cerrado.emit();
  }

  protected async leer(entrada: HTMLInputElement): Promise<void> {
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    this.error.set('');
    try {
      const filas = leerGoodreads(decodificar(await archivo.arrayBuffer()));
      await this.biblioteca.cargar();
      this.plan.set(planear(filas, this.biblioteca.libros()));
    } catch (e) {
      this.error.set(e instanceof ErrorGoodreads ? e.message : 'No se pudo leer el archivo.');
    }
  }

  protected async importar(p: PlanImportacion): Promise<void> {
    this.ocupado.set(true);
    this.error.set('');
    try {
      this.volver = await this.biblioteca.importar(p, this.conEtiquetas());
      const partes = [
        p.nuevos.length ? `se agregaron ${libros(p.nuevos.length)}` : '',
        p.completar.length ? `se completaron ${p.completar.length}` : '',
      ].filter(Boolean);
      this.hecho.set(
        `Listo: ${partes.join(' y ')}. Las portadas van apareciendo mientras la app está abierta.`,
      );
    } catch {
      this.error.set('No se pudo guardar. Puede faltar espacio en el navegador.');
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async deshacer(): Promise<void> {
    this.ocupado.set(true);
    try {
      await this.volver?.();
      this.cerrado.emit();
    } catch {
      this.error.set('No se pudo deshacer. Probá de nuevo.');
    } finally {
      this.ocupado.set(false);
    }
  }
}
