import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdornoPlano } from '../comun/adorno-plano';
import { Barra } from '../comun/barra';
import { Movimiento } from '../comun/movimiento';
import { LomoLibro } from '../comun/lomo-libro';
import { TapaLibro } from '../comun/tapa-libro';
import { Biblioteca } from '../datos/biblioteca';
import { Libro, estadoDe, faltaBuscar } from '../datos/libro';
import { Preferencias } from '../datos/preferencias';
import { armarSagas } from '../datos/sagas';
import { CopiaSeguridad } from './copia-seguridad';
import { armarEstantes, buscar, conAdornos } from './estantes';

@Component({
  selector: 'app-pagina-biblioteca',
  imports: [RouterLink, AdornoPlano, Barra, CopiaSeguridad, LomoLibro, TapaLibro],
  templateUrl: './pagina-biblioteca.html',
  styleUrl: './pagina-biblioteca.css',
  host: {
    '(dragover)': 'arrastrar($event)',
    '(dragleave)': 'salir($event)',
    '(drop)': 'soltar($event)',
    '[class.soltando]': 'soltando()',
  },
})
export class PaginaBiblioteca {
  protected readonly biblioteca = inject(Biblioteca);
  protected readonly preferencias = inject(Preferencias);
  protected readonly vistas = ['portadas', 'lomos'] as const;
  protected readonly movimiento = inject(Movimiento);
  protected readonly libros = this.biblioteca.libros;
  protected readonly busqueda = signal('');
  protected readonly cargando = signal(true);
  protected readonly soltando = signal(false);
  protected readonly actual = computed(() =>
    this.libros().find((l) => estadoDe(l) === 'leyendo' && !l.prestado),
  );
  protected readonly encontrados = computed(() => buscar(this.libros(), this.busqueda()));
  protected readonly sinBuscar = computed(() => this.libros().filter(faltaBuscar));
  /** De a pocos: cada libro son varias consultas a sitios gratuitos. */
  protected readonly tanda = computed(() => this.sinBuscar().slice(0, 50));
  /** Con un solo libro no hay orden que mostrar. */
  protected readonly sagas = computed(() =>
    armarSagas(this.libros()).filter((s) => s.libros.length > 1),
  );
  protected readonly todasLasSagas = signal(false);
  protected readonly estantes = computed(() =>
    conAdornos(
      armarEstantes(this.encontrados(), this.preferencias.ordenEstantes()),
      // al buscar solo importan los libros
      this.busqueda() ? [] : this.preferencias.adornos(),
    ),
  );

  constructor() {
    this.biblioteca
      .cargar()
      .catch(() =>
        this.biblioteca.avisos.set([
          'El navegador no permite guardar libros. Probá fuera del modo privado.',
        ]),
      )
      .finally(() => this.cargando.set(false));
  }

  protected async completar(): Promise<void> {
    const total = this.tanda().length;
    const habia = this.sinBuscar().length;
    const n = await this.biblioteca.completarVarios(this.tanda().map((l) => l.id));
    const faltan = this.sinBuscar().length;
    const resultado =
      n === total
        ? 'Listo: se encontraron datos para todos.'
        : `Se encontraron datos para ${n} de ${total}. En el resto, revisá el título y el autor.`;
    this.biblioteca.avisos.set([
      faltan === habia
        ? 'No se pudo consultar internet. Revisá tu conexión y probá de nuevo.'
        : resultado,
    ]);
  }

  /** El libro actual ya viaja desde arriba, y no puede haber dos con el mismo nombre. */
  protected viajaDesdeElEstante(l: Libro): boolean {
    const arriba = !this.busqueda() && this.actual()?.id === l.id;
    return this.movimiento.viaja() === l.id && !arriba;
  }

  protected porcentaje(l: Libro): number {
    return Math.floor(l.avance * 100);
  }

  protected arrastrar(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.soltando.set(true);
  }

  protected salir(e: DragEvent): void {
    const hacia = e.relatedTarget as Node | null;
    if (!hacia || !(e.currentTarget as Node).contains(hacia)) this.soltando.set(false);
  }

  protected soltar(e: DragEvent): void {
    e.preventDefault();
    this.soltando.set(false);
    void this.biblioteca.recibir(Array.from(e.dataTransfer?.files ?? []));
  }
}
