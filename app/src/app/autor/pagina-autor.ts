import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Barra } from '../comun/barra';
import { Movimiento } from '../comun/movimiento';
import { TapaLibro } from '../comun/tapa-libro';
import {
  Autor,
  Obra,
  bajarTapa,
  buscarFicha,
  buscarObras,
  buscarParecidos,
  comparable,
  epoca,
  mismoAutor,
  mismoTitulo,
  nombreDerecho,
  urlDeTapa,
} from '../datos/autores';
import { BaseLocal } from '../datos/base-local';
import { Biblioteca } from '../datos/biblioteca';
import { estaLeido } from '../datos/libro';

const TREINTA_DIAS = 30 * 24 * 3600 * 1000;
/** Obras que se ven antes de pedir el resto. */
const PRIMERAS = 12;

@Component({
  selector: 'app-pagina-autor',
  imports: [RouterLink, Barra, TapaLibro],
  templateUrl: './pagina-autor.html',
  styleUrl: './pagina-autor.css',
})
export class PaginaAutor {
  readonly nombre = input.required<string>();
  /** Título exacto en Wikipedia, cuando se llega desde "Autores parecidos". */
  readonly articulo = input<string>();
  private readonly biblioteca = inject(Biblioteca);
  private readonly base = inject(BaseLocal);
  protected readonly movimiento = inject(Movimiento);

  private readonly autor = signal<Autor | null>(null);
  /** Momento en que se abrió la página: lo agregado después no desaparece de la lista. */
  private readonly desde = signal(0);
  protected readonly estado = signal<'cargando' | 'listo' | 'error'>('cargando');
  protected readonly abierta = signal(false);
  protected readonly todas = signal(false);
  protected readonly agregando = signal('');
  protected readonly aviso = signal('');

  protected readonly derecho = computed(() => nombreDerecho(this.nombre()));
  protected readonly ficha = computed(() => this.autor()?.ficha);
  protected readonly parecidos = computed(() => this.autor()?.parecidos ?? []);
  protected readonly dato = computed(() => {
    const f = this.ficha();
    return f ? [f.pais, epoca(f.nacio, f.murio)].filter(Boolean).join(', ') : '';
  });
  protected readonly libros = computed(() =>
    this.biblioteca
      .libros()
      .filter(
        (l) =>
          l.autor &&
          (mismoAutor(l.autor, this.nombre()) || mismoAutor(l.autor, this.ficha()?.nombre ?? '')),
      ),
  );
  protected readonly leidos = computed(() => this.libros().filter(estaLeido).length);
  protected readonly promedio = computed(() => {
    const notas = this.libros().flatMap((l) => l.puntaje ?? []);
    return notas.length
      ? (notas.reduce((a, b) => a + b, 0) / notas.length).toLocaleString('es', {
          maximumFractionDigits: 1,
        })
      : '';
  });
  protected readonly otras = computed(() =>
    (this.autor()?.obras ?? []).flatMap((obra) => {
      const mio = this.libros().find((l) => mismoTitulo(l, obra));
      return mio && mio.agregado < this.desde() ? [] : [{ obra, mio: mio?.id }];
    }),
  );
  protected readonly visibles = computed(() =>
    this.todas() ? this.otras() : this.otras().slice(0, PRIMERAS),
  );

  constructor() {
    void this.biblioteca.cargar().catch(() => undefined);
    effect(() => {
      const [nombre, articulo] = [this.nombre(), this.articulo()];
      untracked(() => void this.buscar(nombre, articulo));
    });
  }

  protected readonly tapa = (n: number) => urlDeTapa(n, 'M');
  protected readonly reintentar = () => void this.buscar(this.nombre(), this.articulo());

  private async buscar(nombre: string, articulo?: string): Promise<void> {
    const vigente = () => nombre === this.nombre() && articulo === this.articulo();
    this.autor.set(null);
    this.estado.set('cargando');
    this.abierta.set(false);
    this.todas.set(false);
    this.aviso.set('');
    this.desde.set(Date.now());
    const clave = comparable(articulo ?? nombreDerecho(nombre));
    const guardado = await this.base.autor(clave).catch(() => undefined);
    if (!vigente()) return;
    if (guardado) {
      this.autor.set(guardado);
      this.estado.set('listo');
      if (Date.now() - guardado.consultado < TREINTA_DIAS) return;
    }
    try {
      const ficha = await buscarFicha(nombre, articulo);
      if (!vigente()) return;
      if (!guardado) this.autor.set({ ficha, parecidos: [], obras: [], consultado: 0 });
      this.estado.set('listo');
      // si una de las dos falla, la otra se muestra igual, pero no se guarda a medias
      const [parecidos, obras] = await Promise.allSettled([
        ficha ? buscarParecidos(ficha.articulo) : [],
        buscarObras(ficha?.nombre ?? nombre),
      ]);
      const completo = parecidos.status === 'fulfilled' && obras.status === 'fulfilled';
      const autor: Autor = {
        ficha,
        parecidos: parecidos.status === 'fulfilled' ? parecidos.value : (guardado?.parecidos ?? []),
        obras: obras.status === 'fulfilled' ? obras.value : (guardado?.obras ?? []),
        consultado: Date.now(),
      };
      if (completo) await this.base.guardarAutor(clave, autor).catch(() => undefined);
      if (vigente()) this.autor.set(autor);
    } catch {
      if (vigente() && !guardado) this.estado.set('error');
    }
  }

  /** Suma el libro a "Por leer". Queda como libro en papel hasta que haya un archivo. */
  protected async quiero(obra: Obra): Promise<void> {
    if (this.agregando()) return;
    this.agregando.set(obra.clave);
    this.aviso.set('');
    try {
      await this.biblioteca.agregarPapel({
        titulo: obra.titulo,
        autor: this.ficha()?.nombre ?? this.derecho(),
        estado: 'pendiente',
        tapa: await bajarTapa(obra.tapa),
      });
    } catch {
      this.aviso.set('No se pudo guardar. Probá fuera del modo privado del navegador.');
    } finally {
      this.agregando.set('');
    }
  }
}
