import { Component, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { Icono } from '../comun/icono';
import { Movimiento } from '../comun/movimiento';
import { Biblioteca } from '../datos/biblioteca';
import { Diario } from '../datos/diario';
import { Formato, Libro, Lugar, estaLeido } from '../datos/libro';
import { LETRA, Preferencias } from '../datos/preferencias';
import { Ritmo, decirTiempo, minutosRestantes, sumarPaso } from '../datos/ritmo';
import { Nota } from './notas';
import { Vista } from './vista';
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
  protected readonly panel = signal<'indice' | 'ajustes' | null>(null);
  protected readonly nota = signal<Nota | null>(null);
  protected readonly regreso = signal<Lugar | null>(null);
  private hojasDesdeElSalto = 0;
  private espera?: ReturnType<typeof setTimeout>;
  /** El globo va del lado donde hay más lugar, sin salirse de la pantalla. */
  protected readonly lugarNota = computed(() => {
    const m = this.nota()?.marco;
    if (!m) return null;
    const ancho = Math.min(384, innerWidth - 24);
    const x = Math.min(Math.max((m.left + m.right - ancho) / 2, 12), innerWidth - ancho - 12);
    const arriba = m.top > innerHeight / 2;
    return {
      ancho,
      x,
      arriba,
      y: arriba ? innerHeight - m.top + 8 : m.bottom + 8,
      alto: (arriba ? m.top : innerHeight - m.bottom) - 24,
      origen: `${(m.left + m.right) / 2 - x}px ${arriba ? '100%' : '0'}`,
    };
  });
  private readonly pdf = viewChild(VistaPdf);
  private readonly epub = viewChild(VistaEpub);
  protected readonly vista = computed<Vista | undefined>(() => this.pdf() ?? this.epub());
  protected readonly porcentaje = computed(() => Math.floor((this.lugar()?.avance ?? 0) * 100));

  constructor() {
    const movimiento = inject(Movimiento);
    effect(() => movimiento.viaja.set(this.id()));
    effect(() => void this.abrir(this.id()));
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

  protected alternar(panel: 'indice' | 'ajustes'): void {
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
      return this.panel.set(null);
    }
    // la barra de avance ya usa las flechas
    if ((e.target as Element | null)?.tagName === 'INPUT' || this.panel()) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') this.vista()?.siguiente();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') this.vista()?.anterior();
    else return;
    e.preventDefault();
  }
}
