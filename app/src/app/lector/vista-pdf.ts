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
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PageViewport,
  PDFPageProxy,
  TextLayer,
} from 'pdfjs-dist';
import { animar, fin } from '../comun/movimiento';
import { abrirPdf } from '../datos/formatos';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';
import { Vista } from './vista';

interface Dibujo {
  lienzo: HTMLCanvasElement;
  viewport: PageViewport;
  pagina: PDFPageProxy;
}

@Component({
  selector: 'app-vista-pdf',
  template: `
    <div
      class="marco"
      [class.ancho]="zoom() > 1"
      (touchstart)="tocar($event)"
      (touchend)="soltar($event)"
      #marco
      tabindex="0"
      role="region"
      aria-label="Página del libro"
    >
      <div class="hoja" #hoja>
        <canvas #lienzo></canvas>
        <div class="capa-texto" #texto></div>
      </div>
    </div>
  `,
  styleUrl: './vista-pdf.css',
})
export class VistaPdf implements Vista {
  readonly libro = input.required<Libro>();
  readonly datos = input.required<ArrayBuffer>();
  /** 1 es el ancho de la ventana (o el máximo cómodo para leer). */
  readonly zoom = input(1);
  readonly movido = output<Lugar>();
  readonly fallo = output<void>();
  readonly indice = signal<EntradaIndice[]>([]);
  readonly saltable = signal(false);

  private readonly marco = viewChild.required<ElementRef<HTMLElement>>('marco');
  private readonly hoja = viewChild.required<ElementRef<HTMLElement>>('hoja');
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly texto = viewChild.required<ElementRef<HTMLElement>>('texto');

  private pdfjs?: typeof import('pdfjs-dist');
  private tarea?: PDFDocumentLoadingTask;
  private readonly doc = signal<PDFDocumentProxy | null>(null);
  private readonly pagina = signal(1);
  private readonly ancho = signal(0);
  /** Páginas ya dibujadas: la siguiente se prepara antes de que la pidan. */
  private readonly dibujos = new Map<string, Promise<Dibujo>>();
  private mostrada = 0;
  private toque = { x: 0, y: 0 };
  private capa?: TextLayer;
  private turno = 0;
  private destruida = false;

  constructor() {
    afterNextRender(() => {
      const marco = this.marco().nativeElement;
      const observador = new ResizeObserver(() => this.ancho.set(marco.clientWidth));
      observador.observe(marco);
      this.alSalir.onDestroy(() => observador.disconnect());
      this.ancho.set(marco.clientWidth);
      void this.abrir();
    });
    this.alSalir.onDestroy(() => {
      this.destruida = true;
      this.turno++;
      this.capa?.cancel();
      void this.tarea?.destroy();
    });
    effect(() => {
      const doc = this.doc();
      const ancho = this.ancho();
      if (doc && ancho) void this.dibujar(doc, this.pagina(), ancho, this.zoom());
    });
  }
  private readonly alSalir = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  anterior(): void {
    this.irA(String(this.pagina() - 1));
  }
  siguiente(): void {
    this.irA(String(this.pagina() + 1));
  }
  irAlAvance(avance: number): void {
    const total = this.doc()?.numPages ?? 1;
    this.irA(String(1 + Math.round(avance * (total - 1))));
  }

  irA(destino: string): void {
    const doc = this.doc();
    const n = Number(destino);
    if (!doc || !Number.isInteger(n) || n < 1 || n > doc.numPages || n === this.pagina()) return;
    this.pagina.set(n);
    this.avisar(doc);
  }

  private avisar(doc: PDFDocumentProxy): void {
    const n = this.pagina();
    this.movido.emit({
      posicion: String(n),
      avance: doc.numPages > 1 ? (n - 1) / (doc.numPages - 1) : 1,
      lugar: `Página ${n} de ${doc.numPages}`,
    });
  }

  private async abrir(): Promise<void> {
    try {
      const { pdfjs, tarea, doc } = await abrirPdf(this.datos());
      if (this.destruida) return void tarea.destroy();
      this.pdfjs = pdfjs;
      this.tarea = tarea;
      const n = Number(this.libro().posicion);
      if (n >= 1 && n <= doc.numPages) this.pagina.set(n);
      this.doc.set(doc);
      this.saltable.set(doc.numPages > 1);
      this.avisar(doc);
      const indice = await leerIndice(doc).catch(() => []);
      if (!this.destruida) this.indice.set(indice);
    } catch {
      if (!this.destruida) this.fallo.emit();
    }
  }

  private preparar(doc: PDFDocumentProxy, n: number, ancho: number, zoom: number): Promise<Dibujo> {
    const clave = [n, ancho, zoom].join();
    const listo = this.dibujos.get(clave);
    if (listo) return listo;
    const nuevo = this.pintar(doc, n, ancho, zoom);
    this.dibujos.set(clave, nuevo);
    nuevo.catch(() => this.dibujos.delete(clave));
    // cada lienzo ocupa varios megas: se guardan solo los últimos
    for (const vieja of [...this.dibujos.keys()].slice(0, -4)) this.dibujos.delete(vieja);
    return nuevo;
  }

  private async pintar(
    doc: PDFDocumentProxy,
    n: number,
    ancho: number,
    zoom: number,
  ): Promise<Dibujo> {
    const pagina = await doc.getPage(n);
    const base = pagina.getViewport({ scale: 1 });
    const viewport = pagina.getViewport({ scale: (Math.min(ancho - 24, 900) / base.width) * zoom });
    // límite de píxeles: los celulares no admiten lienzos enormes
    const nitidez = Math.min(
      devicePixelRatio || 1,
      Math.sqrt(16e6 / (viewport.width * viewport.height)),
    );
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.floor(viewport.width * nitidez);
    lienzo.height = Math.floor(viewport.height * nitidez);
    await pagina.render({ canvas: lienzo, viewport, transform: [nitidez, 0, 0, nitidez, 0, 0] })
      .promise;
    return { lienzo, viewport, pagina };
  }

  private async dibujar(
    doc: PDFDocumentProxy,
    n: number,
    ancho: number,
    zoom: number,
  ): Promise<void> {
    const turno = ++this.turno;
    this.capa?.cancel();
    try {
      const { lienzo: nuevo, viewport, pagina } = await this.preparar(doc, n, ancho, zoom);
      if (turno !== this.turno) return;
      const paso = this.mostrada ? n - this.mostrada : 0;
      this.mostrada = n;
      const saliente = paso ? this.copiarHoja() : null;

      const hoja = this.hoja().nativeElement;
      hoja.style.width = `${viewport.width}px`;
      hoja.style.height = `${viewport.height}px`;
      hoja.style.setProperty('--total-scale-factor', String(viewport.scale));
      const lienzo = this.lienzo().nativeElement;
      lienzo.width = nuevo.width;
      lienzo.height = nuevo.height;
      lienzo.getContext('2d')!.drawImage(nuevo, 0, 0);
      if (saliente) this.pasarHoja(saliente, paso, zoom);

      const contenedor = this.texto().nativeElement;
      contenedor.replaceChildren();
      this.capa = new this.pdfjs!.TextLayer({
        textContentSource: pagina.streamTextContent(),
        container: contenedor,
        viewport,
      });
      await this.capa.render();
      if (turno === this.turno && n < doc.numPages) {
        void this.preparar(doc, n + 1, ancho, zoom).catch(() => undefined);
      }
    } catch (e) {
      // cancelar un dibujo viejo es normal; cualquier otra cosa es un error real
      if (turno === this.turno && !/Cancel|Abort/.test((e as Error)?.name ?? '')) this.fallo.emit();
    }
  }

  /** Deja la hoja actual flotando en su lugar, para poder dibujar la nueva debajo. */
  private copiarHoja(): HTMLElement {
    const host = this.host.nativeElement;
    const hoja = this.hoja().nativeElement;
    const lienzo = this.lienzo().nativeElement;
    host.querySelector('.saliente')?.remove();
    hoja.getAnimations().forEach((a) => a.cancel());
    const [marco, r] = [host.getBoundingClientRect(), hoja.getBoundingClientRect()];
    const copia = hoja.cloneNode() as HTMLElement;
    const foto = lienzo.cloneNode() as HTMLCanvasElement;
    foto.getContext('2d')!.drawImage(lienzo, 0, 0);
    copia.classList.add('saliente');
    copia.style.left = `${r.left - marco.left}px`;
    copia.style.top = `${r.top - marco.top}px`;
    copia.append(foto);
    host.append(copia);
    this.marco().nativeElement.scrollTo(0, 0);
    return copia;
  }

  private pasarHoja(saliente: HTMLElement, paso: number, zoom: number): void {
    const hoja = this.hoja().nativeElement;
    // de a una hoja se desliza; en los saltos largos se funde
    const x =
      Math.abs(paso) === 1 && zoom <= 1 ? Math.sign(paso) * this.host.nativeElement.clientWidth : 0;
    const sale = x
      ? [{ transform: 'none' }, { transform: `translateX(${-x}px)` }]
      : [{ opacity: 1 }, { opacity: 0, transform: 'scale(0.97)' }];
    const entra = x
      ? [{ transform: `translateX(${x}px)` }, { transform: 'none' }]
      : [{ opacity: 0, transform: 'scale(1.03)' }, { opacity: 1 }];
    const a = animar(saliente, sale, 480, true);
    animar(hoja, entra, 480);
    if (a) void fin(a)!.then(() => saliente.remove());
    else saliente.remove();
  }

  protected tocar(e: TouchEvent): void {
    this.toque = { x: e.changedTouches[0].screenX, y: e.changedTouches[0].screenY };
  }

  protected soltar(e: TouchEvent): void {
    const dx = e.changedTouches[0].screenX - this.toque.x;
    const dy = e.changedTouches[0].screenY - this.toque.y;
    // con zoom, arrastrar sirve para moverse por la página
    if (this.zoom() > 1 || e.touches.length || Math.abs(dx) < 50 || Math.abs(dx) < 2 * Math.abs(dy))
      return;
    if (dx < 0) this.siguiente();
    else this.anterior();
  }
}

async function leerIndice(doc: PDFDocumentProxy): Promise<EntradaIndice[]> {
  type Nodo = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];
  const salida: EntradaIndice[] = [];
  const recorrer = async (nodos: Nodo[], nivel: number): Promise<void> => {
    for (const nodo of nodos) {
      const dest = typeof nodo.dest === 'string' ? await doc.getDestination(nodo.dest) : nodo.dest;
      if (dest?.[0] != null) {
        const i =
          typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]).catch(() => -1);
        if (i >= 0) salida.push({ titulo: nodo.title, destino: String(i + 1), nivel });
      }
      await recorrer(nodo.items ?? [], nivel + 1);
    }
  };
  await recorrer((await doc.getOutline()) ?? [], 0);
  return salida;
}
