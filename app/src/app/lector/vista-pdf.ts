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
import { abrirPdf, leerIndicePdf, resolverDestino } from '../datos/formatos';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';
import { Subrayado, cssDe } from '../datos/subrayados';
import { Nota, Trozo, esMarca, marcaInicial, notaEnPagina } from './notas';
import { desdeElCentro, fragmentosDe, soloLetras } from './ubicar';
import {
  caracteresHasta,
  conPalabrasEnteras,
  marcoDe,
  rangoDelTexto,
  rangoEntre,
  textoDeRango,
} from './marcar';
import { Anclado, Seleccion, Tocado, Vista } from './vista';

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
      <div class="hoja" #hoja (click)="tocarMarca($event)">
        <canvas #lienzo></canvas>
        <div class="capa-marcas" #marcas aria-hidden="true"></div>
        <div class="capa-texto" #texto (pointerdown)="empezarSeleccion()"></div>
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
  readonly subrayados = input<Subrayado[]>([]);
  readonly seleccion = output<Seleccion | null>();
  readonly tocado = output<Tocado>();
  readonly anclado = output<Anclado>();
  readonly indice = signal<EntradaIndice[]>([]);
  readonly saltable = signal(false);

  private readonly marco = viewChild.required<ElementRef<HTMLElement>>('marco');
  private readonly hoja = viewChild.required<ElementRef<HTMLElement>>('hoja');
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly texto = viewChild.required<ElementRef<HTMLElement>>('texto');
  private readonly marcas = viewChild.required<ElementRef<HTMLElement>>('marcas');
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
  /** Página cuyo texto está listo para subrayar. */
  private readonly conTexto = signal(0);
  /** Subrayado que se pidió ver y todavía no se dibujó. */
  private buscado?: string;
  private esperaSeleccion?: ReturnType<typeof setTimeout>;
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
    const alElegir = () => this.leerSeleccion();
    const alSoltar = () => this.texto().nativeElement.classList.remove('eligiendo');
    document.addEventListener('selectionchange', alElegir);
    document.addEventListener('pointerup', alSoltar);
    this.alSalir.onDestroy(() => {
      clearTimeout(this.esperaSeleccion);
      document.removeEventListener('selectionchange', alElegir);
      document.removeEventListener('pointerup', alSoltar);
    });
    effect(() => {
      const lista = this.subrayados();
      const n = this.conTexto();
      if (n) this.pintarMarcas(lista, n);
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

  irAlSubrayado(s: Subrayado): void {
    const doc = this.doc();
    if (!doc) return;
    this.buscado = s.id;
    if (s.pdf) {
      this.irA(String(s.pdf.pagina));
      return this.mostrarBuscado();
    }
    void this.ubicar(doc, s.avance, [soloLetras(s.texto).slice(0, 60)]).then((n) => {
      if (!this.destruida) this.irA(String(n));
    });
  }

  soltarSeleccion(): void {
    document.getSelection()?.removeAllRanges();
  }

  /** Sin esto, al pasar por un espacio en blanco la selección salta hasta el final de la hoja. */
  protected empezarSeleccion(): void {
    this.texto().nativeElement.classList.add('eligiendo');
  }

  private rangoElegido(): Range | null {
    const s = document.getSelection();
    if (!s?.rangeCount || s.isCollapsed) return null;
    const rango = s.getRangeAt(0);
    return this.texto().nativeElement.contains(rango.startContainer) ? rango : null;
  }

  private leerSeleccion(): void {
    clearTimeout(this.esperaSeleccion);
    if (!this.rangoElegido()) return this.seleccion.emit(null);
    this.esperaSeleccion = setTimeout(() => {
      const elegido = this.rangoElegido();
      const raiz = this.texto().nativeElement;
      const pagina = this.conTexto();
      if (!elegido || !pagina) return;
      const rango = conPalabrasEnteras(elegido);
      // si terminó fuera de la hoja, llega hasta el final del texto
      if (!raiz.contains(rango.endContainer)) rango.setEnd(raiz, raiz.childNodes.length);
      const texto = textoDeRango(rango);
      const marco = marcoDe(
        rango.getClientRects(),
        this.host.nativeElement.getBoundingClientRect(),
      );
      if (!texto || !marco) return;
      const desde = caracteresHasta(raiz, rango.startContainer, rango.startOffset);
      const hasta = caracteresHasta(raiz, rango.endContainer, rango.endOffset);
      this.seleccion.emit({ texto, marco, anclas: { pdf: { pagina, desde, hasta } } });
    }, 220);
  }

  /** Rectángulos de color debajo del texto. Van en porcentajes de la hoja. */
  private pintarMarcas(lista: Subrayado[], n: number): void {
    const raiz = this.texto().nativeElement;
    const capa = this.marcas().nativeElement;
    const hoja = this.hoja().nativeElement.getBoundingClientRect();
    const nuevas: HTMLElement[] = [];
    for (const s of lista) {
      if (!s.pdf) {
        const rango = rangoDelTexto(raiz, s.texto);
        if (!rango) continue;
        const desde = caracteresHasta(raiz, rango.startContainer, rango.startOffset);
        const hasta = caracteresHasta(raiz, rango.endContainer, rango.endOffset);
        this.anclado.emit({ id: s.id, anclas: { pdf: { pagina: n, desde, hasta } } });
        continue;
      }
      const rango = s.pdf.pagina === n && rangoEntre(raiz, s.pdf.desde, s.pdf.hasta);
      if (!rango) continue;
      for (const r of rango.getClientRects()) {
        if (r.width < 0.5) continue;
        const el = document.createElement('i');
        el.dataset['id'] = s.id;
        Object.assign(el.style, {
          left: `${((r.left - hoja.left) / hoja.width) * 100}%`,
          top: `${((r.top - hoja.top) / hoja.height) * 100}%`,
          width: `${(r.width / hoja.width) * 100}%`,
          height: `${(r.height / hoja.height) * 100}%`,
          background: cssDe(s.color),
        });
        nuevas.push(el);
      }
    }
    capa.replaceChildren(...nuevas);
    this.mostrarBuscado();
  }

  /** Si el pasaje quedó más abajo en la hoja, la acomoda para que se vea. */
  private mostrarBuscado(): void {
    const el = [...this.marcas().nativeElement.children].find(
      (m) => (m as HTMLElement).dataset['id'] === this.buscado,
    );
    if (!el) return;
    this.buscado = undefined;
    const marco = this.marco().nativeElement;
    const [r, v] = [el.getBoundingClientRect(), marco.getBoundingClientRect()];
    if (r.top < v.top + 40 || r.bottom > v.bottom - 90) {
      marco.scrollBy({ top: r.top - v.top - v.height / 3, behavior: 'smooth' });
    }
  }

  protected tocarMarca(e: MouseEvent): void {
    if ((e.target as Element).closest('.capa-enlaces') || this.rangoElegido()) return;
    const todas = [...this.marcas().nativeElement.children] as HTMLElement[];
    const bajo = todas.reverse().find((m) => {
      const r = m.getBoundingClientRect();
      return (
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
      );
    });
    const id = bajo?.dataset['id'];
    if (!id) return;
    const suyas = todas.filter((m) => m.dataset['id'] === id).map((m) => m.getBoundingClientRect());
    const marco = marcoDe(suyas, this.host.nativeElement.getBoundingClientRect());
    if (marco) this.tocado.emit({ id, marco });
  }

  private avisar(doc: PDFDocumentProxy, fragmentos?: string[]): void {
    const n = this.pagina();
    this.movido.emit({
      posicion: String(n),
      avance: doc.numPages > 1 ? (n - 1) / (doc.numPages - 1) : 1,
      lugar: `Página ${n} de ${doc.numPages}`,
      fragmentos,
    });
  }

  private async abrir(): Promise<void> {
    try {
      const { pdfjs, tarea, doc } = await abrirPdf(this.datos());
      if (this.destruida) return void tarea.destroy();
      this.pdfjs = pdfjs;
      this.tarea = tarea;
      const { posicion, avance } = this.libro();
      // sin posición pero con avance: se venía leyendo en el otro formato
      const n = posicion
        ? Number(posicion)
        : await this.ubicar(doc, avance, this.libro().fragmentos);
      if (this.destruida) return;
      if (n >= 1 && n <= doc.numPages) this.pagina.set(n);
      this.doc.set(doc);
      this.saltable.set(doc.numPages > 1);
      this.avisar(doc);
      const indice = await leerIndicePdf(doc).catch(() => []);
      if (!this.destruida) this.indice.set(indice);
    } catch {
      if (!this.destruida) this.fallo.emit();
    }
  }

  private async ubicar(
    doc: PDFDocumentProxy,
    avance: number,
    fragmentos?: string[],
  ): Promise<number> {
    const estimada = 1 + Math.round(avance * (doc.numPages - 1));
    if (!avance || !fragmentos) return estimada;
    for (const n of desdeElCentro(estimada, doc.numPages)) {
      if (this.destruida) break;
      const letras = soloLetras(
        (await leerTrozos(await doc.getPage(n))).map((t) => t.texto).join(' '),
      );
      if (fragmentos.some((f) => letras.includes(f))) return n;
    }
    return estimada;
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
      this.conTexto.set(0);
      this.marcas().nativeElement.replaceChildren();
      const contenedor = this.texto().nativeElement;
      contenedor.replaceChildren();
      this.capa = new this.pdfjs!.TextLayer({
        textContentSource: pagina.streamTextContent(),
        container: contenedor,
        viewport,
      });
      await this.capa.render();
      if (turno === this.turno) {
        const fin = document.createElement('div');
        fin.className = 'fin-del-texto';
        contenedor.append(fin);
        this.conTexto.set(n);
      }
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
    // el texto llega después que la página: recién ahora se puede recordar qué se está leyendo
    const fragmentos = fragmentosDe(trozos.map((t) => t.texto).join(' '));
    if (fragmentos) this.avisar(doc, fragmentos);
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
    copia.append(foto, this.marcas().nativeElement.cloneNode(true));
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
    if (this.rangoElegido()) return;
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

async function leerDestino(doc: PDFDocumentProxy, dest: unknown, marca: string) {
  const d = await resolverDestino(doc, dest);
  if (!d) return null;
  const nota = esMarca(marca)
    ? notaEnPagina(await leerTrozos(await doc.getPage(d.indice + 1)), marca, d.tope)
    : '';
  return { pagina: d.indice + 1, nota };
}
