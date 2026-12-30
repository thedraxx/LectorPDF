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
  armarEstantes,
  claveDelEstante,
  clavePropia,
  ordenarPor,
  recibe,
} from '../biblioteca/estantes';
import { Barra } from '../comun/barra';
import { LomoLibro } from '../comun/lomo-libro';
import { TapaLibro } from '../comun/tapa-libro';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';
import { MATERIALES, Preferencias } from '../datos/preferencias';

/**
 * Ordenar va aparte de la biblioteca: ahí un toque abre el libro y deslizar mueve la página, y
 * mezclarlo con arrastrar haría que las tres cosas fallen.
 */
@Component({
  selector: 'app-pagina-estanteria',
  imports: [RouterLink, Barra, CdkDrag, CdkDropList, CdkDropListGroup, LomoLibro, TapaLibro],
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

  protected readonly estantes = computed<Estante[]>(() => {
    const llenos = armarEstantes(this.biblioteca.libros(), this.preferencias.ordenEstantes());
    const nuevos = this.vacios()
      .filter((nombre) => !llenos.some((e) => e.clave === clavePropia(nombre)))
      .map((nombre) => ({ clave: clavePropia(nombre), nombre, propio: true, libros: [] }));
    return [...nuevos, ...llenos];
  });
  protected readonly libro = computed(() =>
    this.biblioteca.libros().find((l) => l.id === this.elegido()),
  );
  protected readonly suEstante = computed(() => {
    const l = this.libro();
    return l && this.estantes().find((e) => e.clave === claveDelEstante(l));
  });
  protected readonly lugar = computed(
    () => this.suEstante()?.libros.findIndex((l) => l.id === this.elegido()) ?? -1,
  );
  protected readonly destinos = computed(() => {
    const l = this.libro();
    return l ? this.estantes().filter((e) => recibe(e.clave, l)) : [];
  });

  constructor() {
    this.biblioteca
      .cargar()
      .catch(() => this.error.set('No se pudo leer la biblioteca de este navegador.'))
      .finally(() => this.cargando.set(false));
  }

  protected readonly acepta = (libro: CdkDrag<Libro>, estante: CdkDropList<Estante>) =>
    recibe(estante.data.clave, libro.data);

  protected soltar(e: CdkDragDrop<Estante, Estante, Libro>): void {
    this.soltado = Date.now();
    this.mover(e.item.data, e.container.data, e.currentIndex);
  }

  /** Terminar de arrastrar también dispara un clic: ese no elige el libro. */
  protected tocar(l: Libro): void {
    if (Date.now() - this.soltado > 200) this.elegido.update((id) => (id === l.id ? null : l.id));
  }

  private mover(l: Libro, destino: Estante, lugar: number): void {
    const ids = destino.libros.map((x) => x.id);
    const antes = ids.indexOf(l.id);
    if (antes === lugar) return;
    if (antes >= 0) moveItemInArray(ids, antes, lugar);
    else ids.splice(lugar, 0, l.id);
    const muda = antes < 0 ? { [l.id]: destino.propio ? destino.nombre : undefined } : {};
    this.guardar(this.biblioteca.acomodar(destino.clave, ids, muda));
  }

  protected correr(paso: number): void {
    const [l, e] = [this.libro(), this.suEstante()];
    const lugar = this.lugar() + paso;
    if (l && e && lugar >= 0 && lugar < e.libros.length) this.mover(l, e, lugar);
  }

  protected mudar(clave: string): void {
    const [l, e] = [this.libro(), this.estantes().find((x) => x.clave === clave)];
    if (l && e && e.clave !== this.suEstante()?.clave) this.mover(l, e, 0);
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
    else return;
    e.preventDefault();
  }
}
