import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';
import { Movimiento } from '../comun/movimiento';
import { Adorno, DE_ENTRADA, adornosValidos } from './adornos';

export type Tema = 'claro' | 'oscuro';
export type VistaEstante = 'portadas' | 'lomos';
export const MATERIALES = [
  { valor: 'liso', nombre: 'Liso' },
  { valor: 'roble', nombre: 'Roble' },
  { valor: 'nogal', nombre: 'Nogal' },
  { valor: 'blanco', nombre: 'Blanco' },
  { valor: 'verde', nombre: 'Verde' },
] as const;
export type Material = (typeof MATERIALES)[number]['valor'];
export interface DatosPreferencias {
  tema: Tema;
  letra: number;
  meta: number;
  estante: VistaEstante;
  enLinea: boolean;
  material: Material;
  ordenEstantes: string[];
  adornos: Adorno[];
}
const CLAVE = 'lector-pdf.preferencias';
export const LETRA = { min: 80, max: 200, paso: 10 };

@Injectable({ providedIn: 'root' })
export class Preferencias {
  private readonly movimiento = inject(Movimiento);
  readonly tema = signal<Tema>('oscuro');
  /** Tamaño de letra de los EPUB, en porcentaje. */
  readonly letra = signal(110);
  /** Libros por año. 0 es sin meta. */
  readonly meta = signal(0);
  /** Cómo se ven los libros en el estante. */
  readonly estante = signal<VistaEstante>('portadas');

  readonly material = signal<Material>('nogal');
  /** Claves de los estantes en el orden elegido. Vacío es el automático. */
  readonly ordenEstantes = signal<string[]>([]);
  readonly adornos = signal<Adorno[]>([]);

  /** Buscar en internet la portada y la sinopsis de los libros que se agregan. */
  readonly enLinea = signal(true);

  /** Cuándo se descargó la última copia de seguridad en este navegador. */
  readonly copia = signal(0);

  constructor() {
    const raiz = inject(DOCUMENT).documentElement;
    const guardadas = leer();
    this.aplicar(guardadas);
    if (!guardadas['amueblada']) this.amueblar();
    effect(() => {
      raiz.dataset['tema'] = this.tema();
      try {
        localStorage.setItem(
          CLAVE,
          JSON.stringify({ ...this.datos(), copia: this.copia(), amueblada: true }),
        );
      } catch {
        // sin almacenamiento las preferencias duran lo que la pestaña
      }
    });
  }

  /** Una sola vez: quien no había elegido nada estrena el mueble nuevo. Lo que saque no vuelve. */
  private amueblar(): void {
    if (this.adornos().length) return;
    if (this.material() === 'liso') this.material.set('nogal');
    this.adornos.set([...DE_ENTRADA]);
  }

  datos(): DatosPreferencias {
    return {
      tema: this.tema(),
      letra: this.letra(),
      meta: this.meta(),
      estante: this.estante(),
      enLinea: this.enLinea(),
      material: this.material(),
      ordenEstantes: this.ordenEstantes(),
      adornos: this.adornos(),
    };
  }

  /** Aplica solo lo que tiene un valor válido. */
  aplicar(p: Partial<Record<keyof DatosPreferencias | 'copia', unknown>>): void {
    if (p.adornos) this.adornos.set(adornosValidos(p.adornos));
    if (p.tema === 'claro' || p.tema === 'oscuro') this.tema.set(p.tema);
    if (p.estante === 'portadas' || p.estante === 'lomos') this.estante.set(p.estante);
    if (typeof p.enLinea === 'boolean') this.enLinea.set(p.enLinea);
    const material = MATERIALES.find((m) => m.valor === p.material);
    if (material) this.material.set(material.valor);
    if (Array.isArray(p.ordenEstantes))
      this.ordenEstantes.set(p.ordenEstantes.filter((c) => typeof c === 'string'));
    if (Number.isInteger(p.meta)) this.cambiarMeta((p.meta as number) - this.meta());
    if (Number.isFinite(p.letra)) this.cambiarLetra((p.letra as number) - this.letra());
    if (Number.isFinite(p.copia)) this.copia.set(p.copia as number);
  }

  elegirTema(tema: Tema): void {
    if (tema === this.tema()) return;
    this.movimiento.fundir(() => this.tema.set(tema));
  }

  alternarTema(): void {
    this.elegirTema(this.tema() === 'claro' ? 'oscuro' : 'claro');
  }

  elegirEstante(vista: VistaEstante): void {
    if (vista !== this.estante()) this.movimiento.fundir(() => this.estante.set(vista));
  }

  cambiarMeta(delta: number): void {
    this.meta.update((v) => Math.min(999, Math.max(0, v + delta)));
  }

  cambiarLetra(delta: number): void {
    this.letra.update((v) => Math.min(LETRA.max, Math.max(LETRA.min, v + delta)));
  }
}

function leer(): Record<string, unknown> {
  try {
    return Object(JSON.parse(localStorage.getItem(CLAVE) ?? '{}'));
  } catch {
    return {};
  }
}
