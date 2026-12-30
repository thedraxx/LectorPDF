import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { Icono } from '../comun/icono';
import { Movimiento } from '../comun/movimiento';
import { Biblioteca } from '../datos/biblioteca';
import { Diario } from '../datos/diario';
import { Formato, Libro, Lugar, estaLeido } from '../datos/libro';
import { COLORES, ColorSubrayado, Subrayado, cssDe, enOrden } from '../datos/subrayados';
import { LETRA, Preferencias } from '../datos/preferencias';
import { Ritmo, decirTiempo, minutosRestantes, sumarPaso } from '../datos/ritmo';
import { Nota } from './notas';
import { Marco } from './marcar';
import { Anclado, Seleccion, Tocado, Vista } from './vista';
import { VistaEpub } from './vista-epub';
import { VistaPdf } from './vista-pdf';

@Component({
  selector: 'app-pagina-lector',
  imports: [RouterLink, VistaPdf, VistaEpub, Icono],
  templateUrl: './pagina-lector.html',
  styleUrl: './pagina-lector.css',
  host: { '(document:keydown)': 'teclear($event)' },
})
export class PaginaLector {
  protected readonly leido = estaLeido;
  readonly id = input.required<string>();
  /** Subrayado que hay que mostrar al abrir. */
  readonly subrayado = input<string>();
  private readonly biblioteca = inject(Biblioteca);
  private readonly titulo = inject(Title);
  private readonly router = inject(Router);
  private readonly diario = inject(Diario);
  private ultimoPaso = 0;
  private readonly ritmo = signal<Ritmo | undefined>(undefined);
  protected readonly falta = computed(() => {
    const libro = this.abierto()?.libro;
    const m = libro && minutosRestantes({ ...libro, ritmo: this.ritmo() }, this.lugar()?.avance);
    return m ? decirTiempo(m) : '';
  });
  protected readonly preferencias = inject(Preferencias);
  protected readonly letra = LETRA;
  protected readonly abierto = signal<{
    libro: Libro;
    datos: ArrayBuffer;
    formato: Formato;
  } | null>(null);
  protected readonly error = signal('');
  protected readonly lugar = signal<Lugar | null>(null);
  protected readonly zoom = signal(1);
  protected readonly panel = signal<'indice' | 'notas' | 'ajustes' | null>(null);
  protected readonly nota = signal<Nota | null>(null);
  protected readonly regreso = signal<Lugar | null>(null);
  private hojasDesdeElSalto = 0;
  private espera?: ReturnType<typeof setTimeout>;

  protected readonly colores = COLORES;
  protected readonly css = cssDe;
  protected readonly seleccion = signal<Seleccion | null>(null);
  private readonly tocado = signal<Tocado | null>(null);
  private ultimoColor: ColorSubrayado = 'amarillo';
  /** Dónde ir al terminar de abrir, una sola vez. */
  private pendiente = true;
  protected readonly subrayados = computed(
    () => this.biblioteca.libros().find((l) => l.id === this.id())?.subrayados ?? [],
  );
  protected readonly enOrden = computed(() => enOrden(this.subrayados()));
  protected readonly editado = computed(() =>
    this.subrayados().find((s) => s.id === this.tocado()?.id),
  );
  protected readonly lugarNota = computed(() => ubicarGlobo(this.nota()?.marco, 384));
  protected readonly lugarEditado = computed(() => ubicarGlobo(this.tocado()?.marco, 352));
  protected readonly lugarSeleccion = computed(() =>
    // en el celular, el menú del sistema aparece arriba de lo elegido
    ubicarGlobo(this.seleccion()?.marco, 300, matchMedia('(pointer: coarse)').matches),
  );
  private readonly pdf = viewChild(VistaPdf);
  private readonly epub = viewChild(VistaEpub);
  protected readonly vista = computed<Vista | undefined>(() => this.pdf() ?? this.epub());
  protected readonly porcentaje = computed(() => Math.floor((this.lugar()?.avance ?? 0) * 100));

  constructor() {
    const movimiento = inject(Movimiento);
    effect(() => movimiento.viaja.set(this.id()));
    effect(() => void this.abrir(this.id()));
    effect(() => {
      const vista = this.vista();
      const s = this.subrayados().find((x) => x.id === this.subrayado());
      if (!vista || !s || !this.lugar() || !this.pendiente) return;
      this.pendiente = false;
      vista.irAlSubrayado(s);
    });
  }

  private async abrir(id: string): Promise<void> {
    try {
      const abierto = await this.biblioteca.abrir(id);
      if (!abierto) return this.error.set('Este libro no está en tu biblioteca.');
      this.titulo.setTitle(`${abierto.libro.titulo}, LectorPDF`);
      this.ritmo.set(abierto.libro.ritmo);
      this.abierto.set(abierto);
    } catch {
      this.error.set('No se pudo leer la biblioteca de este navegador.');
    }
  }

  protected mover(lugar: Lugar): void {
    // pasar de hoja cierra la nota; volver al punto de partida quita el botón de regreso
    if (lugar.posicion !== this.lugar()?.posicion) {
      this.nota.set(null);
      // después de unas hojas ya se está leyendo ahí: no hace falta ofrecer la vuelta
      if (++this.hojasDesdeElSalto > 5) this.regreso.set(null);
    }
    if (lugar.posicion === this.regreso()?.posicion) this.regreso.set(null);
    const antes = this.lugar();
    this.lugar.set(lugar);
    if (antes && lugar.posicion !== antes.posicion) {
      this.seleccion.set(null);
      this.tocado.set(null);
    }
    const ahora = Date.now();
    const segundos = (ahora - this.ultimoPaso) / 1000;
    if (this.ultimoPaso) {
      this.diario.anotar(segundos);
      if (antes) this.ritmo.update((r) => sumarPaso(r, segundos, antes.avance, lugar.avance));
    }
    this.ultimoPaso = ahora;
    void this.biblioteca.actualizar(this.id(), { ...lugar, ritmo: this.ritmo() });
  }

  /** Lo decide quien lee: abrir una nota al final del libro no es terminarlo. */
  protected async terminar(): Promise<void> {
    await this.biblioteca.actualizar(this.id(), {
      terminado: Date.now(),
      leidoSinFecha: undefined,
    });
    await this.router.navigate(['/libro', this.id()]);
  }

  protected fallar(): void {
    this.error.set('No se pudo abrir el libro. Puede que el archivo esté dañado.');
  }

  protected saltar(entrada: HTMLInputElement): void {
    this.vista()?.irAlAvance(entrada.valueAsNumber / 100);
  }

  protected verNota(nota: Nota | null): void {
    clearTimeout(this.espera);
    if (this.nota()?.fija && !nota?.fija) return;
    if (nota) this.nota.set(nota);
    // da tiempo a llevar el mouse hasta el globo
    else this.espera = setTimeout(() => this.nota.set(null), 300);
  }

  protected retenerNota(): void {
    clearTimeout(this.espera);
  }

  protected irALaNota(n: Nota): void {
    this.nota.set(null);
    this.marcarRegreso();
    this.vista()?.irA(n.destino);
  }

  protected marcarRegreso(): void {
    this.hojasDesdeElSalto = 0;
    this.regreso.set(this.lugar());
  }

  protected volver(r: Lugar): void {
    this.regreso.set(null);
    this.vista()?.irA(r.posicion);
  }

  protected subrayar(color: ColorSubrayado, conNota = false): void {
    const s = this.seleccion();
    if (!s) return;
    this.ultimoColor = color;
    const nuevo: Subrayado = {
      id: crypto.randomUUID(),
      texto: s.texto,
      color,
      creado: Date.now(),
      avance: this.lugar()?.avance ?? 0,
      lugar: this.lugar()?.lugar ?? '',
      ...s.anclas,
    };
    this.seleccion.set(null);
    this.vista()?.soltarSeleccion();
    this.guardar((l) => [...l, nuevo]);
    if (conNota) this.tocado.set({ id: nuevo.id, marco: s.marco });
  }

  protected anotarSeleccion(): void {
    this.subrayar(this.ultimoColor, true);
  }

  protected async copiar(): Promise<void> {
    await navigator.clipboard?.writeText(this.seleccion()?.texto ?? '').catch(() => undefined);
    this.seleccion.set(null);
    this.vista()?.soltarSeleccion();
  }

  protected tocar(t: Tocado): void {
    this.seleccion.set(null);
    this.tocado.set(t);
  }

  protected cambiar(id: string, cambios: Partial<Subrayado>): void {
    if (cambios.color) this.ultimoColor = cambios.color;
    this.guardar((l) => l.map((s) => (s.id === id ? { ...s, ...cambios } : s)));
  }

  protected cerrarEditado(id: string, nota: string): void {
    const s = this.editado();
    if (s?.id === id) this.anotar(s, nota);
    this.tocado.set(null);
  }

  protected anotar(s: Subrayado, nota: string): void {
    const limpia = nota.trim() || undefined;
    if (limpia !== s.nota) this.cambiar(s.id, { nota: limpia });
  }

  protected borrar(id: string): void {
    this.tocado.set(null);
    this.guardar((l) => l.filter((s) => s.id !== id));
  }

  /** El lugar en este formato se encontró por el texto: se guarda para no buscarlo más. */
  protected anclar(a: Anclado): void {
    this.cambiar(a.id, a.anclas);
  }

  protected verSubrayado(s: Subrayado): void {
    this.panel.set(null);
    this.marcarRegreso();
    this.vista()?.irAlSubrayado(s);
  }

  private guardar(cambio: (l: Subrayado[]) => Subrayado[]): void {
    void this.biblioteca
      .cambiarSubrayados(this.id(), cambio)
      .catch(() =>
        this.avisoNotas.set('No se pudo guardar. Puede faltar espacio en el navegador.'),
      );
  }
  protected readonly avisoNotas = signal('');

  protected alternar(panel: 'indice' | 'notas' | 'ajustes'): void {
    this.panel.update((p) => (p === panel ? null : panel));
  }

  protected irA(destino: string): void {
    this.panel.set(null);
    this.vista()?.irA(destino);
  }

  protected acercar(delta: number): void {
    this.zoom.update((z) => Math.min(3, Math.max(0.5, Math.round((z + delta) * 100) / 100)));
  }

  protected teclear(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      this.nota.set(null);
      this.tocado.set(null);
      return this.panel.set(null);
    }
    // la barra de avance ya usa las flechas
    if ((e.target as Element | null)?.matches?.('input, textarea') || this.panel()) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') this.vista()?.siguiente();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') this.vista()?.anterior();
    else return;
    e.preventDefault();
  }
}

/** El globo va del lado donde hay más lugar, sin salirse de la pantalla. */
function ubicarGlobo(m: Marco | undefined, maximo: number, abajo = false) {
  if (!m) return null;
  const ancho = Math.min(maximo, innerWidth - 24);
  const x = Math.min(Math.max((m.left + m.right - ancho) / 2, 12), innerWidth - ancho - 12);
  const arriba = abajo ? innerHeight - m.bottom < 150 : m.top > innerHeight / 2;
  // un pasaje largo puede ocupar toda la pantalla: el globo queda encima, pero a la vista
  const y = Math.min(arriba ? innerHeight - m.top + 8 : m.bottom + 8, innerHeight - 170);
  return {
    ancho,
    x,
    arriba,
    y,
    alto: innerHeight - y - 16,
    origen: `${(m.left + m.right) / 2 - x}px ${arriba ? '100%' : '0'}`,
  };
}
