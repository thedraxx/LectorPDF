import { DestroyRef, Signal, effect, inject, signal } from '@angular/core';

/** URL de un blob que se libera sola cuando cambia o se destruye el componente. */
export function urlDeBlob(blob: Signal<Blob | undefined>): Signal<string | null> {
  const url = signal<string | null>(null);
  let actual: string | null = null;
  const soltar = () => {
    if (actual) URL.revokeObjectURL(actual);
    actual = null;
  };
  effect(() => {
    const b = blob();
    soltar();
    actual = b ? URL.createObjectURL(b) : null;
    url.set(actual);
  });
  inject(DestroyRef).onDestroy(soltar);
  return url.asReadonly();
}
