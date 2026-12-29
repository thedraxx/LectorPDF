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
import { Nota, Trozo, esMarca, marcaInicial, notaEnPagina } from './notas';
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
        <div class="capa-enlaces" #enlaces></div>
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
  readonly nota = output<Nota | null>();
  readonly salto = output<void>();
  readonly indice = signal<EntradaIndice[]>([]);
  readonly saltable = signal(false);

  private readonly marco = viewChild.required<ElementRef<HTMLElement>>('marco');
  private readonly hoja = viewChild.required<ElementRef<HTMLElement>>('hoja');
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly texto = viewChild.required<ElementRef<HTMLElement>>('texto');
  private readonly enlaces = viewChild.required<ElementRef<HTMLElement>>('enlaces');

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

      this.enlaces().nativeElement.replaceChildren();
      const contenedor = this.texto().nativeElement;
      contenedor.replaceChildren();
      this.capa = new this.pdfjs!.TextLayer({
        textContentSource: pagina.streamTextContent(),
        container: contenedor,
        viewport,
      });
      await this.capa.render();
      if (turno === this.turno) await this.ponerEnlaces(doc, pagina, viewport, turno);
      if (turno === this.turno && n < doc.numPages) {
        void this.preparar(doc, n + 1, ancho, zoom).catch(() => undefined);
      }
    } catch (e) {
      // cancelar un dibujo viejo es normal; cualquier otra cosa es un error real
      if (turno === this.turno && !/Cancel|Abort/.test((e as Error)?.name ?? '')) this.fallo.emit();
    }
  }

  /** Botones transparentes sobre los enlaces que trae el PDF. */
  private async ponerEnlaces(
    doc: PDFDocumentProxy,
    pagina: PDFPageProxy,
    viewport: PageViewport,
    turno: number,
  ): Promise<void> {
    const [anotaciones, trozos] = await Promise.all([pagina.getAnnotations(), leerTrozos(pagina)]);
    if (turno !== this.turno) return;
    const capa = this.enlaces().nativeElement;
    for (const a of anotaciones) {
      if (a.subtype !== 'Link' || !(a.url || a.dest)) continue;
      const [x1, y1, x2, y2] = a.rect as number[];
      const debajo = trozos
        .filter((t) => t.x >= x1 - 2 && t.x < x2 && t.y >= y1 - 2 && t.y < y2)
        .map((t) => t.texto)
        .join('')
        .trim();
      // un enlace angosto es una llamada a nota, aunque el texto de abajo siga de largo
      const texto = (x2 - x1 < 2.2 * (y2 - y1) && marcaInicial(debajo)) || debajo;
      const el = document.createElement(a.url ? 'a' : 'button');
      if (el instanceof HTMLAnchorElement) {
        // pdf.js solo completa `url` con direcciones seguras
        Object.assign(el, {
          href: a.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: a.url,
        });
        el.setAttribute('aria-label', texto || a.url);
      } else {
        el.type = 'button';
        this.activar(el, doc, a.dest, texto);
      }
      const [vx1, vy1] = viewport.convertToViewportPoint(x1, y1);
      const [vx2, vy2] = viewport.convertToViewportPoint(x2, y2);
      Object.assign(el.style, {
        left: `${Math.min(vx1, vx2)}px`,
        top: `${Math.min(vy1, vy2)}px`,
        width: `${Math.abs(vx2 - vx1)}px`,
        height: `${Math.abs(vy2 - vy1)}px`,
      });
      capa.append(el);
    }
  }

  private activar(el: HTMLElement, doc: PDFDocumentProxy, dest: unknown, texto: string): void {
    let lectura: Promise<{ pagina: number; nota: string } | null> | undefined;
    const leer = () => (lectura ??= leerDestino(doc, dest, texto).catch(() => null));
    const mostrar = async (fija: boolean): Promise<void> => {
      const d = await leer();
      if (!d || !el.isConnected || (!fija && !el.matches(':hover'))) return;
      const destino = String(d.pagina);
      if (d.nota) {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        this.nota.emit({ texto: d.nota, marco: { left, right, top, bottom }, destino, fija });
      } else if (fija) {
        this.salto.emit();
        this.irA(destino);
      }
    };
    el.setAttribute('aria-label', esMarca(texto) ? `Nota ${texto}` : texto || 'Ir al enlace');
    el.addEventListener('click', () => void mostrar(true));
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') void mostrar(false);
    });
    el.addEventListener('pointerleave', () => this.nota.emit(null));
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

async function leerTrozos(pagina: PDFPageProxy): Promise<Trozo[]> {
  const { items } = await pagina.getTextContent();
  return items.flatMap((i) =>
    'str' in i ? [{ texto: i.str, x: i.transform[4], y: i.transform[5], alto: i.height }] : [],
  );
}

async function resolver(
  doc: PDFDocumentProxy,
  dest: unknown,
): Promise<{ indice: number; tope: number | null } | null> {
  const d = typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[] | null);
  if (d?.[0] == null) return null;
  type Ref = Parameters<PDFDocumentProxy['getPageIndex']>[0];
  const indice = typeof d[0] === 'number' ? d[0] : await doc.getPageIndex(d[0] as Ref);
  const modo = (d[1] as { name?: string } | undefined)?.name;
  const tope = modo === 'XYZ' ? d[3] : modo === 'FitH' ? d[2] : null;
  return { indice, tope: typeof tope === 'number' ? tope : null };
}

async function leerDestino(doc: PDFDocumentProxy, dest: unknown, marca: string) {
  const d = await resolver(doc, dest);
  if (!d) return null;
  const nota = esMarca(marca)
    ? notaEnPagina(await leerTrozos(await doc.getPage(d.indice + 1)), marca, d.tope)
    : '';
  return { pagina: d.indice + 1, nota };
}

async function leerIndice(doc: PDFDocumentProxy): Promise<EntradaIndice[]> {
  type Nodo = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];
  const salida: EntradaIndice[] = [];
  const recorrer = async (nodos: Nodo[], nivel: number): Promise<void> => {
    for (const nodo of nodos) {
      const d = await resolver(doc, nodo.dest).catch(() => null);
      if (d) salida.push({ titulo: nodo.title, destino: String(d.indice + 1), nivel });
      await recorrer(nodo.items ?? [], nivel + 1);
    }
  };
  await recorrer((await doc.getOutline()) ?? [], 0);
  return salida;
}
