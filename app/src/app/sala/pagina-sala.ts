import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { armarEstantes, conAdornos } from '../biblioteca/estantes';
import { Barra } from '../comun/barra';
import { Biblioteca } from '../datos/biblioteca';
import { estaLeido } from '../datos/libro';
import { Preferencias, VistaEstante } from '../datos/preferencias';
import type { Escena } from './escena';

/** La biblioteca como un mueble en 3D. */
@Component({
  selector: 'app-pagina-sala',
  imports: [RouterLink, Barra],
  templateUrl: './pagina-sala.html',
  styleUrl: './pagina-sala.css',
  host: { '(document:keydown)': 'teclear($event)' },
})
export class PaginaSala {
  private readonly biblioteca = inject(Biblioteca);
  private readonly router = inject(Router);
  protected readonly preferencias = inject(Preferencias);
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private readonly escena = signal<Escena | null>(null);
  protected readonly estado = signal<'cargando' | 'listo' | 'falla'>('cargando');
  protected readonly cargada = signal(false);
  protected readonly elegido = signal<string | null>(null);

  protected readonly estantes = computed(() =>
    conAdornos(
      armarEstantes(this.biblioteca.libros(), this.preferencias.ordenEstantes()),
      this.preferencias.adornos(),
    ),
  );
  protected readonly libro = computed(() =>
    this.biblioteca.libros().find((l) => l.id === this.elegido()),
  );
  protected readonly detalle = computed(() => {
    const l = this.libro();
    if (!l) return '';
    if (estaLeido(l)) return 'Leído';
    if (l.avance > 0) return `${Math.floor(l.avance * 100)}% leído`;
    return l.abierto ? 'Recién empezado' : 'Sin empezar';
  });

  constructor() {
    let viva = true;
    inject(DestroyRef).onDestroy(() => {
      viva = false;
      untracked(this.escena)?.destruir();
    });
    this.biblioteca
      .cargar()
      .catch(() => undefined)
      .finally(() => this.cargada.set(true));
    afterNextRender(async () => {
      try {
        const { Escena } = await import('./escena');
        if (!viva) return;
        const e = new Escena(this.lienzo().nativeElement);
        e.alTocar = (id) => this.elegido.set(id);
        e.alListo = () => this.estado.set('listo');
        this.escena.set(e);
      } catch {
        this.estado.set('falla');
      }
    });
    effect(() => {
      const e = this.escena();
      if (!e || !this.cargada()) return;
      const [estantes, material, tema] = [
        this.estantes(),
        this.preferencias.material(),
        this.preferencias.tema(),
      ];
      untracked(() => {
        this.elegido.set(null);
        e.poner(estantes, material, tema).catch(() => this.estado.set('falla'));
      });
    });
    effect(() => this.escena()?.elegir(this.elegido()));
  }

  protected irA(clave: string): void {
    this.elegido.set(null);
    this.escena()?.irA(clave || null);
  }

  protected ver(vista: VistaEstante): void {
    this.preferencias.estante.set(vista);
    void this.router.navigateByUrl('/');
  }

  protected teclear(e: KeyboardEvent): void {
    if ((e.target as Element | null)?.matches?.('input, select, textarea')) return;
    if (e.key === 'Escape') return this.elegido.set(null);
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!paso || !this.elegido()) return;
    const ids = this.estantes().flatMap((x) => x.libros.map((l) => l.id));
    const i = ids.indexOf(this.elegido()!) + paso;
    if (ids[i]) this.elegido.set(ids[i]);
  }
}
