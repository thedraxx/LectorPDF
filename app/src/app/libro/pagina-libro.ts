import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
  untracked,
  ElementRef,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Barra } from '../comun/barra';
import { Movimiento } from '../comun/movimiento';
import { Biblioteca } from '../datos/biblioteca';
import { Libro, estadoDe, formatoActivo, estaLeido } from '../datos/libro';
import { decirTiempo, minutosRestantes } from '../datos/ritmo';
import { armarSagas, claveDeSaga, leerSaga, queSigue } from '../datos/sagas';
import { claveDia } from '../datos/diario';
import { leerDia } from '../datos/goodreads';
import { cambiarPaginas, leerPaginas } from '../datos/papel';
import { ConvertirEpub } from './convertir-epub';
import { NotasLibro } from './notas-libro';
import { ElegirTapa } from './elegir-tapa';
import { EditorTapa } from './editor-tapa';
import { LOMO, TAPA } from './encuadre';
import { HOJAS, Libro3d } from './libro-3d';
import { SeguirPapel } from './seguir-papel';

const TITULOS = {
  tapa: 'Ajustar la portada',
  contratapa: 'Ajustar la contraportada',
  lomo: 'Ajustar el lomo',
};
type ConFoto = keyof typeof TITULOS;

@Component({
  selector: 'app-pagina-libro',
  imports: [
    RouterLink,
    Barra,
    Libro3d,
    EditorTapa,
    ElegirTapa,
    ConvertirEpub,
    NotasLibro,
    SeguirPapel,
  ],
  templateUrl: './pagina-libro.html',
  styleUrl: './pagina-libro.css',
})
export class PaginaLibro {
  readonly id = input.required<string>();
  protected readonly biblioteca = inject(Biblioteca);
  private readonly router = inject(Router);
  protected readonly cargando = signal(true);
  protected readonly editandoDatos = signal(false);
  protected readonly paginas = signal('');
  protected readonly quitando = signal(false);
  protected readonly editando = signal<{ cara: ConFoto; archivo: File } | null>(null);
  protected readonly errorDatos = signal('');
  protected readonly sagas = computed(() => armarSagas(this.biblioteca.libros()));
  protected readonly sigue = computed(() => {
    const l = this.libro();
    const clave = l?.saga && claveDeSaga(l.saga.nombre);
    return (
      l &&
      queSigue(
        this.sagas().find((s) => s.clave === clave),
        l,
      )
    );
  });
  protected readonly eligiendo = signal(false);
  protected readonly titulos = TITULOS;
  protected readonly medidas = { tapa: TAPA, contratapa: TAPA, lomo: LOMO };
  protected readonly hojas = HOJAS;
  /** Color que se está eligiendo: se ve en el libro, pero todavía no se guardó. */
  protected readonly prueba = signal<Pick<Libro, 'colorLomo' | 'colorHojas'>>({});
  protected readonly libro3d = viewChild(Libro3d);
  protected readonly fin = viewChild<ElementRef<HTMLInputElement>>('fin');
  protected readonly formatos = ['pdf', 'epub'] as const;
  protected readonly activo = formatoActivo;
  protected readonly leido = estaLeido;
  protected readonly hoy = claveDia(new Date());
  protected readonly dia = (l: Libro) => (l.terminado ? claveDia(new Date(l.terminado)) : '');
  protected readonly notas = [1, 2, 3, 4, 5];
  protected readonly libro = computed(() =>
    this.biblioteca.libros().find((l) => l.id === this.id()),
  );
  protected readonly aLaVista = computed(() => {
    const l = this.libro();
    return l && { ...l, ...this.prueba() };
  });
  protected readonly estantes = computed(() => [
    ...new Set(this.biblioteca.libros().flatMap((l) => l.estante ?? [])),
  ]);

  constructor() {
    const movimiento = inject(Movimiento);
    effect(() => movimiento.viaja.set(this.id()));
    // en una importación grande no se consulta cada libro: se completa el que se mira
    effect(() => {
      const id = this.id();
      const pendiente = this.libro()?.goodreads && !this.cargando();
      if (pendiente) untracked(() => this.biblioteca.completarAlVer(id));
    });
    this.biblioteca
      .cargar()
      .catch(() => undefined)
      .finally(() => this.cargando.set(false));
  }

  protected elegir(cara: ConFoto, entrada: HTMLInputElement): void {
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (archivo) this.editando.set({ cara, archivo });
  }

  protected async guardarTapa(l: Libro, imagen: Blob): Promise<void> {
    const cara = this.editando()!.cara;
    this.editando.set(null);
    if (cara === 'tapa') await this.biblioteca.cambiarTapa(l, imagen);
    else await this.biblioteca.actualizar(l.id, { [cara]: imagen });
    this.libro3d()?.mostrar(cara);
  }

  protected async ponerTapa(l: Libro, tapa: Blob): Promise<void> {
    this.eligiendo.set(false);
    await this.biblioteca.cambiarTapa(l, tapa);
    this.libro3d()?.mostrar('tapa');
  }

  protected async pintar(cambio: Pick<Libro, 'colorLomo' | 'colorHojas'>): Promise<void> {
    await this.biblioteca.actualizar(this.id(), cambio);
    this.prueba.set({});
  }

  protected restaurar(l: Libro): void {
    void this.biblioteca.restaurarTapa(l);
    this.libro3d()?.mostrar('tapa');
  }

  protected estado(l: Libro): string {
    const e = estadoDe(l);
    if (e === 'leido')
      return l.terminado
        ? `Lo terminaste el ${new Date(l.terminado).toLocaleDateString('es-AR')}`
        : 'Leído, sin fecha';
    if (e === 'pendiente') return 'Sin empezar';
    const porcentaje =
      l.formato !== 'papel' || l.paginas ? `Vas por el ${Math.floor(l.avance * 100)}%` : '';
    const faltan = minutosRestantes(l);
    const donde = [porcentaje, l.lugar].filter(Boolean).join(', ') || 'Leyendo';
    return faltan ? `${donde}. Te falta más o menos: ${decirTiempo(faltan)}` : donde;
  }

  protected accion(l: Libro): string {
    return { leido: 'Volver a abrir', leyendo: 'Seguir leyendo', pendiente: 'Empezar a leer' }[
      estadoDe(l)
    ];
  }

  protected editarDatos(l: Libro): void {
    this.paginas.set(String(l.paginas ?? ''));
    this.errorDatos.set('');
    this.editandoDatos.set(true);
  }

  protected guardarDatos(
    l: Libro,
    titulo: string,
    autor: string,
    nombreSaga: string,
    numero: string,
    dia?: string,
  ): void {
    const saga = leerSaga(nombreSaga, numero);
    if (!saga && (nombreSaga.trim() || numero.trim())) {
      this.errorDatos.set('Para la saga hacen falta el nombre y el número, como 2 o 2,5.');
      return;
    }
    const fecha = dia && dia !== this.dia(l) ? leerDia(dia) : undefined;
    void this.biblioteca.cambiarDatos(l, {
      ...(fecha && { terminado: fecha, leidoSinFecha: undefined }),
      titulo: titulo.trim() || l.titulo,
      saga,
      autor: autor.trim(),
      ...(l.formato === 'papel' && cambiarPaginas(l, leerPaginas(this.paginas()))),
    });
    this.editandoDatos.set(false);
  }

  protected tipo(l: Libro): string {
    if (l.epub) return 'PDF y EPUB';
    return { pdf: 'PDF', epub: 'EPUB', papel: 'En papel' }[l.formato];
  }

  protected cambiar(cambios: Partial<Libro>): void {
    void this.biblioteca.actualizar(this.id(), cambios);
  }

  protected alternarLeido(l: Libro): void {
    this.cambiar({ terminado: estaLeido(l) ? undefined : Date.now(), leidoSinFecha: undefined });
  }

  protected async quitar(): Promise<void> {
    await this.biblioteca.quitar(this.id());
    await this.router.navigate(['/']);
  }
}
