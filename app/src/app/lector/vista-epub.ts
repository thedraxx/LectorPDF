import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { Book, Location, NavItem, Rendition } from 'epubjs';
import { Biblioteca } from '../datos/biblioteca';
import { abrirEpub } from '../datos/formatos';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';
import { Preferencias } from '../datos/preferencias';
import { Vista } from './vista';

const TEMAS = {
  claro: { fondo: '#ffffff', tinta: '#16283d', enlace: '#1f5fa8' },
  oscuro: { fondo: '#0f1a27', tinta: '#dbe4ec', enlace: '#8fc1f0' },
};

@Component({
  selector: 'app-vista-epub',
  template: '<div class="marco" #marco></div>',
  styles: `
    :host {
      display: block;
      min-height: 0;
      background: var(--fondo);
    }
    .marco {
      height: 100%;
      max-width: 1200px;
      margin: auto;
      overflow: hidden;
    }
  `,
})
export class VistaEpub implements Vista {
  readonly libro = input.required<Libro>();
  readonly datos = input.required<ArrayBuffer>();
  readonly movido = output<Lugar>();
  readonly fallo = output<void>();
  /** Teclas apretadas dentro del libro, que vive en un iframe. */
  readonly tecla = output<KeyboardEvent>();
  readonly indice = signal<EntradaIndice[]>([]);
  readonly saltable = signal(false);

  private readonly preferencias = inject(Preferencias);
  private readonly biblioteca = inject(Biblioteca);
  private readonly alSalir = inject(DestroyRef);
  private readonly marco = viewChild.required<ElementRef<HTMLElement>>('marco');
  private readonly vista = signal<Rendition | null>(null);
  private epub?: Book;
  private ultimo?: Location;
  private destruida = false;

  constructor() {
    afterNextRender(() => void this.abrir());
    this.alSalir.onDestroy(() => {
      this.destruida = true;
      this.epub?.destroy();
    });
    effect(() => {
      const vista = this.vista();
      const letra = this.preferencias.letra();
      const tema = this.preferencias.tema();
      if (!vista) return;
      vista.themes.select(tema);
      vista.themes.fontSize(`${letra}%`);
    });
  }

  anterior(): void {
    void this.vista()?.prev();
  }
  siguiente(): void {
    void this.vista()?.next();
  }
  irA(destino: string): void {
    void this.vista()?.display(destino);
  }
  irAlAvance(avance: number): void {
    if (this.saltable()) this.irA(this.epub!.locations.cfiFromPercentage(avance));
  }

  private async abrir(): Promise<void> {
    try {
      const epub = await abrirEpub(this.datos());
      if (this.destruida) return epub.destroy();
      this.epub = epub;
      this.indice.set(aplanar(epub.navigation?.toc ?? []));

      // epub.js abre cada capítulo en un iframe sin permiso para ejecutar scripts
      const vista = epub.renderTo(this.marco().nativeElement, {
        width: '100%',
        height: '100%',
        flow: 'paginated',
        spread: 'auto',
        minSpreadWidth: 900,
      });
      for (const [nombre, c] of Object.entries(TEMAS)) {
        vista.themes.register(nombre, {
          body: { background: `${c.fondo} !important`, color: `${c.tinta} !important` },
          'p, div, span, li, td, h1, h2, h3, h4, h5, h6, blockquote': {
            color: `${c.tinta} !important`,
            'background-color': 'transparent !important',
          },
          a: { color: `${c.enlace} !important` },
          'img, svg': {
            'max-width': '100% !important',
            'max-height': '95vh !important',
            'object-fit': 'contain',
          },
        });
      }
      vista.themes.select(this.preferencias.tema());
      vista.themes.fontSize(`${this.preferencias.letra()}%`);
      vista.on('relocated', (l: Location) => {
        this.ultimo = l;
        this.avisar();
      });
      vista.on('keydown', (e: KeyboardEvent) => this.tecla.emit(e));
      this.escucharDeslizar(vista);

      const { posicion, marcas, id } = this.libro();
      if (marcas) {
        epub.locations.load(marcas);
        this.saltable.set(true);
      }
      await vista.display(posicion).catch(() => vista.display());
      if (this.destruida) return;
      this.vista.set(vista);

      if (!marcas) {
        await epub.locations.generate(1200);
        if (this.destruida) return;
        this.saltable.set(epub.locations.length() > 0);
        void this.biblioteca.actualizar(id, { marcas: epub.locations.save() });
        this.avisar();
      }
    } catch {
      if (!this.destruida) this.fallo.emit();
    }
  }

  private avisar(): void {
    if (!this.ultimo || !this.epub) return;
    const { start, atEnd } = this.ultimo;
    const avance = this.saltable()
      ? this.epub.locations.percentageFromCfi(start.cfi)
      : this.libro().avance;
    this.movido.emit({
      posicion: start.cfi,
      avance: atEnd ? 1 : Math.min(0.99, avance || 0),
      lugar: this.capitulo(start.index),
    });
  }

  /** El último título del índice que empieza en este archivo o antes. */
  private capitulo(posicion: number): string {
    let titulo = 'Inicio';
    for (const e of this.indice()) {
      const seccion = this.epub!.spine.get(e.destino.split('#')[0]);
      if (seccion && seccion.index <= posicion) titulo = e.titulo;
    }
    return titulo;
  }

  private escucharDeslizar(vista: Rendition): void {
    let x = 0;
    let y = 0;
    vista.on('touchstart', (e: TouchEvent) => {
      x = e.changedTouches[0].screenX;
      y = e.changedTouches[0].screenY;
    });
    vista.on('touchend', (e: TouchEvent) => {
      const dx = e.changedTouches[0].screenX - x;
      const dy = e.changedTouches[0].screenY - y;
      if (Math.abs(dx) < 50 || Math.abs(dx) < 2 * Math.abs(dy)) return;
      if (dx < 0) this.siguiente();
      else this.anterior();
    });
  }
}

function aplanar(nodos: NavItem[], nivel = 0): EntradaIndice[] {
  return nodos.flatMap((n) => [
    { titulo: n.label.trim(), destino: n.href, nivel },
    ...aplanar(n.subitems ?? [], nivel + 1),
  ]);
}
