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
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import { abrirPdf } from '../datos/formatos';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';
import { Vista } from './vista';

@Component({
  selector: 'app-vista-pdf',
  template: `
    <div class="marco" #marco tabindex="0" role="region" aria-label="Página del libro">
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
  private dibujo?: RenderTask;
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
      this.dibujo?.cancel();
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
    this.marco().nativeElement.scrollTo(0, 0);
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

  private async dibujar(
    doc: PDFDocumentProxy,
    n: number,
    ancho: number,
    zoom: number,
  ): Promise<void> {
    const turno = ++this.turno;
    this.dibujo?.cancel();
    this.capa?.cancel();
    try {
      const pagina = await doc.getPage(n);
      if (turno !== this.turno) return;
      const base = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({
        scale: (Math.min(ancho - 24, 900) / base.width) * zoom,
      });
      // límite de píxeles: los celulares no admiten lienzos enormes
      const nitidez = Math.min(
        devicePixelRatio || 1,
        Math.sqrt(16e6 / (viewport.width * viewport.height)),
      );
      // se dibuja aparte y se copia al final, para que el cambio de página no parpadee
      const nuevo = document.createElement('canvas');
      nuevo.width = Math.floor(viewport.width * nitidez);
      nuevo.height = Math.floor(viewport.height * nitidez);
      this.dibujo = pagina.render({
        canvas: nuevo,
        viewport,
        transform: [nitidez, 0, 0, nitidez, 0, 0],
      });
      await this.dibujo.promise;
      if (turno !== this.turno) return;

      const hoja = this.hoja().nativeElement;
      hoja.style.width = `${viewport.width}px`;
      hoja.style.height = `${viewport.height}px`;
      hoja.style.setProperty('--total-scale-factor', String(viewport.scale));
      const lienzo = this.lienzo().nativeElement;
      lienzo.width = nuevo.width;
      lienzo.height = nuevo.height;
      lienzo.getContext('2d')!.drawImage(nuevo, 0, 0);

      const contenedor = this.texto().nativeElement;
      contenedor.replaceChildren();
      this.capa = new this.pdfjs!.TextLayer({
        textContentSource: pagina.streamTextContent(),
        container: contenedor,
        viewport,
      });
      await this.capa.render();
    } catch (e) {
      // cancelar un dibujo viejo es normal; cualquier otra cosa es un error real
      if (turno === this.turno && !/Cancel|Abort/.test((e as Error)?.name ?? '')) this.fallo.emit();
    }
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
