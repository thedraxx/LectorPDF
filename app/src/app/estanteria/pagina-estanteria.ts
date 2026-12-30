import {
  CdkDrag,
  CdkDragDrop,
  CdkDropList,
  CdkDropListGroup,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  CRITERIOS,
  Criterio,
  Estante,
  Pieza,
  anotarAdornos,
  armarEstantes,
  clavePropia,
  conAdornos,
  ordenarPor,
  recibe,
} from '../biblioteca/estantes';
import { AdornoPlano } from '../comun/adorno-plano';
import { Barra } from '../comun/barra';
import { LomoLibro } from '../comun/lomo-libro';
import { TapaLibro } from '../comun/tapa-libro';
import { ADORNOS, MAXIMO_ADORNOS, TipoAdorno, datosDe } from '../datos/adornos';
import { Biblioteca } from '../datos/biblioteca';
import { MATERIALES, Preferencias } from '../datos/preferencias';

type Tabla = Estante & { piezas: Pieza[] };

/**
 * Ordenar va aparte de la biblioteca: ahí un toque abre el libro y deslizar mueve la página, y
 * mezclarlo con arrastrar haría que las tres cosas fallen.
 */
@Component({
  selector: 'app-pagina-estanteria',
  imports: [
    RouterLink,
    AdornoPlano,
    Barra,
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
    LomoLibro,
    TapaLibro,
  ],
  templateUrl: './pagina-estanteria.html',
  styleUrl: './pagina-estanteria.css',
  host: { '(document:keydown)': 'teclear($event)' },
})
export class PaginaEstanteria {
  private readonly biblioteca = inject(Biblioteca);
  protected readonly preferencias = inject(Preferencias);
  protected readonly materiales = MATERIALES;
  protected readonly criterios = Object.entries(CRITERIOS) as [Criterio, string][];
  protected readonly cargando = signal(true);
  protected readonly error = signal('');
  /** Estantes recién creados: existen de verdad cuando reciben un libro. */
  private readonly vacios = signal<string[]>([]);
  protected readonly elegido = signal<string | null>(null);
  private soltado = 0;

  protected readonly adornos = ADORNOS;
  protected readonly datosDe = datosDe;

  protected readonly estantes = computed<Tabla[]>(() => {
    const llenos = armarEstantes(this.biblioteca.libros(), this.preferencias.ordenEstantes());
    const nuevos = this.vacios()
      .filter((nombre) => !llenos.some((e) => e.clave === clavePropia(nombre)))
      .map((nombre) => ({ clave: clavePropia(nombre), nombre, propio: true, libros: [] }));
    return conAdornos([...nuevos, ...llenos], this.preferencias.adornos());
  });
  /** El libro o el adorno elegido, y dónde está. */
  protected readonly pieza = computed(() => {
    for (const estante of this.estantes()) {
      const lugar = estante.piezas.findIndex((p) => p.id === this.elegido());
      if (lugar >= 0) return { cual: estante.piezas[lugar], estante, lugar };
    }
    return undefined;
  });
  protected readonly destinos = computed(() => {
    const p = this.pieza();
    return p ? this.estantes().filter((e) => this.cabe(p.cual, e)) : [];
  });

  constructor() {
    this.biblioteca
      .cargar()
      .catch(() => this.error.set('No se pudo leer la biblioteca de este navegador.'))
      .finally(() => this.cargando.set(false));
  }

  private cabe(p: Pieza, e: Estante): boolean {
    return !p.libro || recibe(e.clave, p.libro);
  }

  protected readonly acepta = (p: CdkDrag<Pieza>, estante: CdkDropList<Tabla>) =>
    this.cabe(p.data, estante.data);

  protected nombreDe(p: Pieza): string {
    return p.adorno ? datosDe(p.adorno.tipo).nombre : p.libro.titulo;
  }

  protected soltar(e: CdkDragDrop<Tabla, Tabla, Pieza>): void {
    this.soltado = Date.now();
    this.mover(e.item.data, e.container.data, e.currentIndex);
  }

  /** Terminar de arrastrar también dispara un clic: ese no elige nada. */
  protected tocar(id: string): void {
    if (Date.now() - this.soltado > 200) this.elegido.update((x) => (x === id ? null : id));
  }

  private mover(p: Pieza, destino: Tabla, lugar: number): void {
    const antes = destino.piezas.findIndex((x) => x.id === p.id);
    if (antes === lugar) return;
    const piezas = destino.piezas.filter((x) => x.id !== p.id);
    piezas.splice(lugar, 0, p);
    // al irse un libro, los adornos que tenía a la derecha se corren
    const origen = this.estantes().find((e) => e.piezas.some((x) => x.id === p.id));
    this.preferencias.adornos.update((l) => {
      const quedan = origen?.piezas.filter((x) => x.id !== p.id);
      const sinEl = quedan && antes < 0 ? anotarAdornos(l, origen!.clave, quedan) : l;
      return anotarAdornos(sinEl, destino.clave, piezas);
    });
    if (!p.libro) return;
    const ids = piezas.flatMap((x) => x.libro?.id ?? []);
    const muda = antes < 0 ? { [p.id]: destino.propio ? destino.nombre : undefined } : {};
    this.guardar(this.biblioteca.acomodar(destino.clave, ids, muda));
  }

  protected correr(paso: number): void {
    const p = this.pieza();
    const lugar = (p?.lugar ?? 0) + paso;
    if (p && lugar >= 0 && lugar < p.estante.piezas.length) this.mover(p.cual, p.estante, lugar);
  }

  protected mudar(clave: string): void {
    const [p, e] = [this.pieza(), this.estantes().find((x) => x.clave === clave)];
    if (p && e && e.clave !== p.estante.clave) this.mover(p.cual, e, 0);
  }

  /** Entra al lado de lo que esté elegido o, si no hay nada, en el primer estante. */
  protected agregarAdorno(tipo: TipoAdorno): void {
    if (this.preferencias.adornos().length >= MAXIMO_ADORNOS) {
      this.error.set(`Ya hay ${MAXIMO_ADORNOS} adornos. Quitá alguno para poner otro.`);
      return;
    }
    this.error.set('');
    const p = this.pieza();
    const e = p?.estante ?? this.estantes()[0];
    const id = crypto.randomUUID();
    const piezas = [...e.piezas];
    const lugar = p ? p.lugar + 1 : Math.min(1, piezas.length);
    piezas.splice(lugar, 0, { id, adorno: { id, tipo, en: e.clave, n: 0 } });
    this.preferencias.adornos.update((l) => anotarAdornos(l, e.clave, piezas));
    this.elegido.set(id);
    setTimeout(() =>
      document.querySelector('.elegido')?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    );
  }

  protected quitarAdorno(id: string): void {
    this.preferencias.adornos.update((l) => l.filter((a) => a.id !== id));
    this.elegido.set(null);
  }

  protected acomodarPor(e: Estante, elegido: HTMLSelectElement): void {
    const criterio = elegido.value as Criterio | '';
    elegido.value = '';
    if (!criterio) return;
    const ids = ordenarPor(e.libros, criterio).map((l) => l.id);
    this.guardar(
      criterio === 'recientes'
        ? this.biblioteca.soltarOrden(ids)
        : this.biblioteca.acomodar(e.clave, ids),
    );
  }

  protected moverEstante(e: Estante, paso: number): void {
    const claves = this.estantes().map((x) => x.clave);
    const i = claves.indexOf(e.clave);
    moveItemInArray(claves, i, i + paso);
    this.preferencias.ordenEstantes.set(claves);
  }

  protected crear(entrada: HTMLInputElement): void {
    const nombre = entrada.value.trim().replace(/\s+/g, ' ');
    if (!nombre) return;
    entrada.value = '';
    if (!this.estantes().some((e) => e.clave === clavePropia(nombre)))
      this.vacios.update((v) => [nombre, ...v]);
  }

  protected renombrar(e: Estante, entrada: HTMLInputElement): void {
    const nombre = entrada.value.trim().replace(/\s+/g, ' ');
    if (!nombre || nombre === e.nombre) {
      entrada.value = e.nombre;
      return;
    }
    this.vacios.update((v) => v.map((x) => (x === e.nombre ? nombre : x)));
    this.guardar(this.biblioteca.renombrarEstante(e.nombre, nombre));
  }

  private guardar(tarea: Promise<void>): void {
    this.error.set('');
    tarea.catch(() => this.error.set('No se pudo guardar el cambio. Probá de nuevo.'));
  }

  protected teclear(e: KeyboardEvent): void {
    if (!this.elegido() || (e.target as Element | null)?.matches?.('input, select')) return;
    if (e.key === 'Escape') this.elegido.set(null);
    else if (e.key === 'ArrowLeft') this.correr(-1);
    else if (e.key === 'ArrowRight') this.correr(1);
    else if (e.key === 'Delete' && this.pieza()?.cual.adorno) this.quitarAdorno(this.elegido()!);
    else return;
    e.preventDefault();
  }
}
