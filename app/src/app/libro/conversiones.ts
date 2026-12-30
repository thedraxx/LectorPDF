import { Injectable, inject, signal } from '@angular/core';
import type { IdiomaOcr } from '../conversor/reconocer';
import type { Informe } from '../conversor/tipos';
import { Biblioteca } from '../datos/biblioteca';
import { Libro } from '../datos/libro';

export interface Conversion {
  /** De 0 a 1 mientras trabaja; null cuando terminó. */
  progreso: number | null;
  /** Se está leyendo el texto de las fotos: tarda minutos. */
  leyendo?: boolean;
  /** Minutos que faltan, cuando ya se pueden calcular. */
  faltan?: number;
  informe?: Informe;
  error?: string;
  /** El PDF son fotos de páginas: cuántas hay que leer. */
  escaneado?: number;
}

/** Las conversiones siguen aunque se salga de la ficha del libro. */
@Injectable({ providedIn: 'root' })
export class Conversiones {
  private readonly biblioteca = inject(Biblioteca);
  private readonly todas = signal<Record<string, Conversion>>({});
  private readonly cortes = new Map<string, AbortController>();

  de(id: string): Conversion | undefined {
    return this.todas()[id];
  }

  cancelar(id: string): void {
    this.cortes.get(id)?.abort();
  }

  async convertir(pdf: Libro, idioma?: IdiomaOcr): Promise<void> {
    if (this.cortes.has(pdf.id)) return;
    const corte = new AbortController();
    this.cortes.set(pdf.id, corte);
    const leyendo = !!idioma;
    this.anotar(pdf.id, { progreso: 0, leyendo });
    const soltar = leyendo ? cuidarTrabajo() : null;
    try {
      const { NecesitaOcr, convertirPdf } = await import('../conversor/convertir');
      try {
        const datos = await this.biblioteca.archivo(pdf, 'pdf');
        let inicio: { hora: number; parte: number } | null = null;
        const avanzar = (progreso: number) => {
          // la primera página incluye la descarga del lector: no sirve para calcular
          inicio ??= { hora: Date.now(), parte: progreso };
          const hecho = progreso - inicio.parte;
          const faltan =
            hecho > 0.02
              ? Math.ceil(((Date.now() - inicio.hora) / hecho) * (1 - progreso)) / 60000
              : undefined;
          this.anotar(pdf.id, { progreso, leyendo, faltan });
        };
        const { epub, informe } = await convertirPdf(
          datos,
          pdf,
          avanzar,
          idioma && { idioma, corte: corte.signal },
        );
        corte.signal.throwIfAborted();
        await this.biblioteca.agregarEpub(pdf, epub);
        this.anotar(pdf.id, { progreso: null, informe });
      } catch (e) {
        if (corte.signal.aborted) this.anotar(pdf.id, { progreso: null });
        else if (e instanceof NecesitaOcr)
          this.anotar(pdf.id, { progreso: null, escaneado: e.paginas });
        else
          this.anotar(pdf.id, {
            progreso: null,
            error: leyendo
              ? 'No se pudo leer el texto de este PDF. Podés seguir leyéndolo como está.'
              : 'No se pudo convertir este PDF. Podés seguir leyéndolo como está.',
          });
      }
    } catch {
      this.anotar(pdf.id, {
        progreso: null,
        error: 'No se pudo cargar el conversor. Revisá la conexión y probá de nuevo.',
      });
    } finally {
      soltar?.();
      this.cortes.delete(pdf.id);
    }
  }

  private anotar(id: string, c: Conversion): void {
    this.todas.update((t) => ({ ...t, [id]: c }));
  }
}

/** Avisa antes de cerrar la pestaña y pide que no se apague la pantalla. */
function cuidarTrabajo(): () => void {
  const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
  addEventListener('beforeunload', avisar);
  let activo = true;
  let traba: WakeLockSentinel | undefined;
  const trabar = async () => {
    if (!activo || document.visibilityState !== 'visible') return;
    traba = await navigator.wakeLock?.request('screen').catch(() => undefined);
    if (!activo) traba?.release();
  };
  // el navegador suelta la traba cada vez que la pestaña queda atrás
  document.addEventListener('visibilitychange', trabar);
  trabar();
  return () => {
    activo = false;
    removeEventListener('beforeunload', avisar);
    document.removeEventListener('visibilitychange', trabar);
    traba?.release();
  };
}
