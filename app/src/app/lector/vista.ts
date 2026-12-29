import { InputSignal, OutputEmitterRef, Signal } from '@angular/core';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';
import { Nota } from './notas';

/** Lo que la pantalla de lectura le pide a cada formato. */
export interface Vista {
  readonly libro: InputSignal<Libro>;
  readonly datos: InputSignal<ArrayBuffer>;
  readonly movido: OutputEmitterRef<Lugar>;
  /** Una nota para mostrar, o null cuando el mouse se va de la marca. */
  readonly nota: OutputEmitterRef<Nota | null>;
  /** Se siguió un enlace dentro del libro: sirve para ofrecer la vuelta. */
  readonly salto: OutputEmitterRef<void>;
  readonly fallo: OutputEmitterRef<void>;
  readonly indice: Signal<EntradaIndice[]>;
  /** Si ya se puede saltar a un porcentaje del libro. */
  readonly saltable: Signal<boolean>;
  anterior(): void;
  siguiente(): void;
  irA(destino: string): void;
  irAlAvance(avance: number): void;
}
