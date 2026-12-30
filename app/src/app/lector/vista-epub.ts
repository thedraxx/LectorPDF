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
import { marcosMudos, sinScripts } from './aislar';
import type { Book, Contents, Location, NavItem, Rendition } from 'epubjs';
import { animar, fin } from '../comun/movimiento';
import { Biblioteca } from '../datos/biblioteca';
import { abrirEpub } from '../datos/formatos';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';
import { Preferencias } from '../datos/preferencias';
import { Subrayado, cssDe } from '../datos/subrayados';
import { Nota, esMarca, limpiarNota } from './notas';
import { buscarEnDocumento, fragmentosDe, soloLetras } from './ubicar';
import { conPalabrasEnteras, marcoDe, rangoDelTexto, textoDeRango } from './marcar';
import { Anclado, Seleccion, Tocado, Vista } from './vista';

const TEMAS = {
  claro: { fondo: '#ffffff', tinta: '#16283d', enlace: '#1f5fa8' },
  oscuro: { fondo: '#0e0e0e', tinta: '#ebebeb', enlace: '#8fc1f0' },
};

@Component({
  selector: 'app-vista-epub',
  template: '<div class="marco" #marco></div>',
  styles: `
    :host {
      display: block;
      min-height: 0;
      overflow: hidden;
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
  readonly nota = output<Nota | null>();
  readonly salto = output<void>();
  readonly subrayados = input<Subrayado[]>([]);
  readonly seleccion = output<Seleccion | null>();
  readonly tocado = output<Tocado>();
  readonly anclado = output<Anclado>();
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
  private turno = 0;
  private enMovimiento = false;
  private alMedir?: () => void;
  /** Hay un cambio de capítulo en curso. */
  private ocupada = false;
  /** Lo que ya está dibujado: el lugar y el color de cada subrayado. */
  private readonly dibujados = new Map<string, { cfi: string; color: string }>();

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
      // el texto se reacomoda en tandas, según cuánto tarden la letra y las imágenes
      for (const ms of [50, 300, 900]) setTimeout(() => this.reacomodar(), ms);
    });
    effect(() => {
      const vista = this.vista();
      const lista = this.subrayados();
      if (vista) this.pintar(vista, lista);
    });
  }

  anterior(): void {
    void this.pasar(-1);
  }
  siguiente(): void {
    void this.pasar(1);
  }
  irA(destino: string): void {
    void this.saltar(destino);
  }

  private async pasar(sentido: 1 | -1): Promise<void> {
    const vista = this.vista();
    const marco = this.marco().nativeElement;
    const caja = marco.querySelector<HTMLElement>('.epub-container');
    if (!vista || !caja || !this.ultimo || this.ocupada) return;
    const mover = () => (sentido > 0 ? vista.next() : vista.prev());

    // la misma cuenta que hace epub.js para saber si quedan hojas en el capítulo
    const antes = caja.scrollLeft;
    const quedan = sentido > 0 ? antes + 2 * caja.offsetWidth <= caja.scrollWidth + 1 : antes > 0;
    if (!quedan) {
      const { spine } = this.epub!;
      const borde = sentido > 0 ? spine.last() : spine.first();
      if (this.ultimo.start.index === borde.index) {
        // no hay más hojas: un rebote corto lo hace notar
        const x = `translateX(${-24 * sentido}px)`;
        animar(marco, [{ transform: 'none' }, { transform: x }, { transform: 'none' }], 380);
        return;
      }
      // el capítulo viejo desaparece al abrir el nuevo: primero sale uno y después entra el otro
      const x = marco.clientWidth * sentido;
      return this.reemplazar(
        mover,
        [{ transform: 'none' }, { transform: `translateX(${-x}px)` }],
        [{ transform: `translateX(${x}px)` }, { transform: 'none' }],
      );
    }

    // dentro del capítulo las hojas están una al lado de la otra: se compensa el salto y se desliza
    const turno = ++this.turno;
    this.enMovimiento = true;
    await mover();
    const tira = caja.querySelector('.epub-view');
    const salto = caja.scrollLeft - antes;
    if (tira && salto) {
      tira.getAnimations().forEach((a) => a.cancel());
      await fin(
        animar(tira, [{ transform: `translateX(${salto}px)` }, { transform: 'none' }], 480),
      );
    }
    if (turno === this.turno) await this.medir();
  }

  private saltar(destino: string): Promise<void> {
    const vista = this.vista();
    if (!vista || this.ocupada) return Promise.resolve();
    return this.reemplazar(
      () => vista.display(destino).catch(() => undefined),
      [{ opacity: 1 }, { opacity: 0, transform: 'scale(0.97)' }],
      [{ opacity: 0, transform: 'scale(1.03)' }, { opacity: 1 }],
    );
  }

  private async reemplazar(
    cambio: () => Promise<unknown>,
    salida: Keyframe[],
    entrada: Keyframe[],
  ): Promise<void> {
    const marco = this.marco().nativeElement;
    this.turno++;
    this.ocupada = this.enMovimiento = true;
    try {
      const sale = animar(marco, salida, 230, true);
      await fin(sale);
      await cambio();
      const entra = animar(marco, entrada, 400);
      sale?.cancel();
      await fin(entra);
      await this.medir();
    } finally {
      this.ocupada = this.enMovimiento = false;
    }
  }

  /**
   * epub.js calcula la posición con lo que se ve en pantalla: si mide en medio de una animación
   * guarda otra página. Por eso se ignoran esos avisos y se mide al terminar.
   */
  private async medir(): Promise<void> {
    this.enMovimiento = false;
    if (this.destruida) return;
    await new Promise<void>((listo) => {
      const tope = setTimeout(listo, 500);
      this.alMedir = () => {
        clearTimeout(tope);
        listo();
      };
      void this.vista()?.reportLocation();
    });
  }

  irAlSubrayado(s: Subrayado): void {
    if (s.epub) return this.irA(s.epub);
    void this.ubicar(this.epub!, s.avance, [soloLetras(s.texto)]).then((cfi) => {
      if (cfi && !this.destruida) this.irA(cfi);
    });
  }

  soltarSeleccion(): void {
    for (const c of this.abiertos()) c.window.getSelection()?.removeAllRanges();
  }

  /** Los capítulos que están cargados ahora. */
  private abiertos(): Contents[] {
    // los tipos de epub.js dicen que es uno solo, pero devuelve una lista
    return (this.vista()?.getContents() ?? []) as unknown as Contents[];
  }

  private pintar(vista: Rendition, lista: Subrayado[]): void {
    const vigentes = new Map(lista.map((s) => [s.id, s]));
    for (const [id, d] of this.dibujados) {
      const s = vigentes.get(id);
      if (s?.epub === d.cfi && s.color === d.color) continue;
      vista.annotations.remove(d.cfi, 'highlight');
      this.dibujados.delete(id);
    }
    for (const s of lista) {
      if (!s.epub || this.dibujados.has(s.id)) continue;
      this.dibujados.set(s.id, { cfi: s.epub, color: s.color });
      vista.annotations.highlight(s.epub, {}, undefined, 'subrayado', {
        fill: cssDe(s.color),
        'fill-opacity': '0.38',
        'mix-blend-mode': 'normal',
      });
    }
    this.abiertos().forEach((c) => this.anclar(c));
  }

  /** epub.js no vuelve a ubicar los colores cuando cambia el tamaño de la letra. */
  private reacomodar(): void {
    if (this.destruida) return;
    const vistas = this.vista()?.views() as unknown as
      { forEach(f: (v: { pane?: { render(): void } }) => void): void } | undefined;
    vistas?.forEach((v) => v.pane?.render());
  }

  /** Busca en este capítulo los subrayados que se hicieron en el PDF. */
  private anclar(contenido: Contents): void {
    for (const s of this.subrayados()) {
      const rango = !s.epub && rangoDelTexto(contenido.document.body, s.texto);
      if (rango) this.anclado.emit({ id: s.id, anclas: { epub: contenido.cfiFromRange(rango) } });
    }
  }

  private escucharSeleccion(contenido: Contents): void {
    const doc = contenido.document;
    let espera: ReturnType<typeof setTimeout>;
    doc.addEventListener('selectionchange', () => {
      clearTimeout(espera);
      const elegido = doc.getSelection();
      if (!elegido || elegido.isCollapsed) return this.seleccion.emit(null);
      // mientras se arrastra cambia todo el tiempo
      espera = setTimeout(() => {
        const s = doc.getSelection();
        if (this.destruida || !s?.rangeCount || s.isCollapsed) return;
        const rango = conPalabrasEnteras(s.getRangeAt(0));
        const texto = textoDeRango(rango);
        const marco = this.marcoDeRango(rango);
        if (texto && marco)
          this.seleccion.emit({ texto, marco, anclas: { epub: contenido.cfiFromRange(rango) } });
      }, 220);
    });
    doc.addEventListener('click', (e) => {
      if (e.defaultPrevented || (e.target as Element).closest?.('a[href]')) return;
      if (!doc.getSelection()?.isCollapsed) return;
      // los últimos quedan arriba
      for (const s of [...this.subrayados()].reverse()) {
        const rango = s.epub && this.rangoEn(contenido, s.epub);
        if (!rango) continue;
        const adentro = [...rango.getClientRects()].some(
          (r) =>
            e.clientX >= r.left &&
            e.clientX <= r.right &&
            e.clientY >= r.top &&
            e.clientY <= r.bottom,
        );
        const marco = adentro && this.marcoDeRango(rango);
        if (marco) return this.tocado.emit({ id: s.id, marco });
      }
    });
  }

  private rangoEn(contenido: Contents, cfi: string): Range | null {
    const indice = (contenido as unknown as { sectionIndex: number }).sectionIndex;
    if (this.epub?.spine.get(cfi)?.index !== indice) return null;
    try {
      return contenido.range(cfi);
    } catch {
      return null;
    }
  }

  private marcoDeRango(rango: Range) {
    const m =
      rango.startContainer.ownerDocument!.defaultView!.frameElement!.getBoundingClientRect();
    const ventana = this.marco().nativeElement.getBoundingClientRect();
    return marcoDe(rango.getClientRects(), ventana, m.left, m.top);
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

      // los libros no ejecutan nada: ni en el marco aislado ni donde hay que abrirlo un poco
      epub.spine.hooks.content.register((doc: Document) => sinScripts(doc));
      const vista = epub.renderTo(this.marco().nativeElement, {
        width: '100%',
        height: '100%',
        flow: 'paginated',
        spread: 'auto',
        minSpreadWidth: 900,
        allowScriptedContent: marcosMudos(),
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
            'max-height': '85vh !important',
            'object-fit': 'contain',
          },
          // las fórmulas son tinta negra sobre blanco: de noche se dan vuelta
          ...(nombre === 'oscuro' && {
            'figure.f img': { filter: 'invert(1)', 'mix-blend-mode': 'screen' },
          }),
        });
      }
      vista.themes.select(this.preferencias.tema());
      vista.themes.fontSize(`${this.preferencias.letra()}%`);
      vista.on('relocated', (l: Location) => {
        if (this.enMovimiento) return;
        this.ultimo = l;
        this.reacomodar();
        this.avisar();
        this.alMedir?.();
      });
      vista.on('keydown', (e: KeyboardEvent) => this.tecla.emit(e));
      this.escucharDeslizar(vista);
      vista.hooks.content.register((c: Contents) => {
        this.activarEnlaces(c);
        this.escucharSeleccion(c);
        this.anclar(c);
      });

      const { posicion, avance, marcas } = this.libro();
      if (marcas) {
        epub.locations.load(marcas);
        this.saltable.set(true);
      }
      // sin posición pero con avance: se venía leyendo en el otro formato, y hay que ubicar el punto
      const ubicar = !posicion && avance > 0;
      if (ubicar && !marcas) await this.calcularMarcas(epub);
      if (this.destruida) return;
      const inicio = ubicar ? await this.ubicar(epub, avance, this.libro().fragmentos) : posicion;
      if (this.destruida) return;
      await vista.display(inicio).catch(() => vista.display());
      if (this.destruida) return;
      this.vista.set(vista);

      if (!this.saltable()) {
        await this.calcularMarcas(epub);
        if (!this.destruida) this.avisar();
      }
    } catch {
      if (!this.destruida) this.fallo.emit();
    }
  }

  /** Busca en el EPUB lo que se estaba leyendo en el PDF. Si no aparece, usa el porcentaje. */
  private async ubicar(
    epub: Book,
    avance: number,
    fragmentos: string[] = [],
  ): Promise<string | undefined> {
    const { spineItems } = epub.spine as unknown as { spineItems: { index: number }[] };
    for (const f of fragmentos) {
      const hallados: string[] = [];
      for (const { index } of spineItems) {
        const seccion = epub.spine.get(index);
        const raiz = (await seccion.load(epub.load.bind(epub))) as unknown as Element;
        for (const { nodo, inicio } of buscarEnDocumento(raiz, f)) {
          const rango = raiz.ownerDocument.createRange();
          rango.setStart(nodo, inicio);
          rango.collapse(true);
          hallados.push(seccion.cfiFromRange(rango));
        }
        if (this.destruida) return undefined;
      }
      // una frase puede repetirse, como una cita en la contratapa: vale la más cercana
      const lejos = (cfi: string) => Math.abs(epub.locations.percentageFromCfi(cfi) - avance);
      if (hallados.length) return hallados.sort((a, b) => lejos(a) - lejos(b))[0];
    }
    return this.saltable() ? epub.locations.cfiFromPercentage(avance) : undefined;
  }

  /** Texto que está a la vista, desde el comienzo de la página. */
  private aLaVista(cfi: string): string[] | undefined {
    try {
      const rango = this.vista()?.getRange(cfi);
      const cuerpo = rango?.startContainer.ownerDocument?.body;
      if (!rango || !cuerpo) return undefined;
      const hasta = rango.cloneRange();
      hasta.setEnd(cuerpo, cuerpo.childNodes.length);
      return fragmentosDe(hasta.toString());
    } catch {
      return undefined;
    }
  }

  /** Divide el libro en tramos parejos para poder hablar de porcentajes. Tarda, así que se guarda. */
  private async calcularMarcas(epub: Book): Promise<void> {
    await epub.locations.generate(1200);
    if (this.destruida) return;
    this.saltable.set(epub.locations.length() > 0);
    void this.biblioteca.actualizar(this.libro().id, { marcas: epub.locations.save() });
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
      fragmentos: this.aLaVista(start.cfi),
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

  /** Los enlaces a notas abren un globo; los demás navegan, como siempre. */
  private activarEnlaces(contenido: Contents): void {
    const indice = (contenido as unknown as { sectionIndex: number }).sectionIndex;
    const seccion = this.epub?.spine.get(indice);
    if (!seccion) return;
    for (const a of contenido.document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      const href = a.getAttribute('href')!;
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
      const marca = a.textContent?.trim() ?? '';
      if (!href.includes('#') || !esMarca(marca) || esVuelta(a)) {
        a.addEventListener('click', () => this.salto.emit(), true);
        continue;
      }
      const url = new URL(href, 'http://libro/' + seccion.href);
      const destino = decodeURI(url.pathname.slice(1)) + url.hash;
      let lectura: Promise<string> | undefined;
      const mostrar = async (fija: boolean): Promise<void> => {
        const texto = await (lectura ??= this.leerNota(destino, marca).catch(() => ''));
        if (this.destruida || !a.isConnected || (!fija && !a.matches(':hover'))) return;
        if (texto) {
          this.nota.emit({ texto, marco: enLaVentana(a), destino, fija });
        } else if (fija) {
          this.salto.emit();
          this.irA(destino);
        }
      };
      // en captura, para adelantarse al clic con el que epub.js cambia de página
      a.addEventListener(
        'click',
        (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
          void mostrar(true);
        },
        true,
      );
      a.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') void mostrar(false);
      });
      a.addEventListener('pointerleave', () => this.nota.emit(null));
    }
  }

  private async leerNota(destino: string, marca: string): Promise<string> {
    const [ruta, id] = destino.split('#');
    const epub = this.epub!;
    const seccion = epub.spine.get(ruta);
    if (!seccion || !id) return '';
    const raiz = (await seccion.load(epub.load.bind(epub))) as unknown as Element;
    const el = raiz.ownerDocument.getElementById(decodeURIComponent(id));
    const bloque = el?.closest('p, li, aside, dd, blockquote, div') ?? el;
    return limpiarNota(bloque?.textContent ?? '', marca);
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
      // estaba eligiendo texto, no pasando de hoja
      if (this.abiertos().some((c) => !c.window.getSelection()?.isCollapsed)) return;
      if (dx < 0) this.siguiente();
      else this.anterior();
    });
  }
}

/** Dentro de la nota, el número suele ser el enlace para volver al texto. */
function esVuelta(a: Element): boolean {
  const bloque = a.closest('p, li, aside, dd');
  const marca = a.textContent?.trim() ?? '';
  return !!bloque?.textContent?.trim().startsWith(marca) && !a.closest('sup');
}

/** El libro vive en un iframe: suma su posición a la del enlace. */
function enLaVentana(a: Element): Nota['marco'] {
  const r = a.getBoundingClientRect();
  const m = a.ownerDocument.defaultView!.frameElement!.getBoundingClientRect();
  return {
    left: r.left + m.left,
    right: r.right + m.left,
    top: r.top + m.top,
    bottom: r.bottom + m.top,
  };
}

function aplanar(nodos: NavItem[], nivel = 0): EntradaIndice[] {
  return nodos.flatMap((n) => [
    { titulo: n.label.trim(), destino: n.href, nivel },
    ...aplanar(n.subitems ?? [], nivel + 1),
  ]);
}
