import { InputSignal, OutputEmitterRef, Signal } from '@angular/core';
import { EntradaIndice, Libro, Lugar } from '../datos/libro';
import { Anclas, Subrayado } from '../datos/subrayados';
import { Marco } from './marcar';
import { Nota } from './notas';

/** Pasaje elegido, listo para subrayar. */
export interface Seleccion {
  texto: string;
  marco: Marco;
  anclas: Anclas;
}

/** Un subrayado que se tocó. */
export interface Tocado {
  id: string;
  marco: Marco;
}

/** Se encontró el lugar de un subrayado hecho en el otro formato. */
export interface Anclado {
  id: string;
  anclas: Anclas;
}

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
  readonly subrayados: InputSignal<Subrayado[]>;
  /** Texto elegido, o null cuando se suelta. */
  readonly seleccion: OutputEmitterRef<Seleccion | null>;
  readonly tocado: OutputEmitterRef<Tocado>;
  readonly anclado: OutputEmitterRef<Anclado>;
  readonly indice: Signal<EntradaIndice[]>;
  /** Si ya se puede saltar a un porcentaje del libro. */
  readonly saltable: Signal<boolean>;
  anterior(): void;
  siguiente(): void;
  irA(destino: string): void;
  irAlAvance(avance: number): void;
  irAlSubrayado(s: Subrayado): void;
  soltarSeleccion(): void;
}
