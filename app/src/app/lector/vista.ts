import { InputSignal, OutputEmitterRef, Signal } from '@angular/core';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';

/** Lo que la pantalla de lectura le pide a cada formato. */
export interface Vista {
  readonly libro: InputSignal<Libro>;
  readonly datos: InputSignal<ArrayBuffer>;
  readonly movido: OutputEmitterRef<Lugar>;
  readonly fallo: OutputEmitterRef<void>;
  readonly indice: Signal<EntradaIndice[]>;
  /** Si ya se puede saltar a un porcentaje del libro. */
  readonly saltable: Signal<boolean>;
  anterior(): void;
  siguiente(): void;
  irA(destino: string): void;
  irAlAvance(avance: number): void;
}
