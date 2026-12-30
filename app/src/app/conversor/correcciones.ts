import { moda } from './renglones';
import { Bloque, Linea, textoDe } from './tipos';

/**
 * La ü es la letra que peor se lee: sale "vergiienza" o "agiiero". Son pocas palabras y casi
 * ninguna se confunde con otra, así que alcanza con una lista de raíces.
 */
const CON_DIERESIS = [
  'vergüen',
  'sinvergüen',
  'desvergüen',
  'avergüen',
  'antigüedad',
  'ambigüedad',
  'contigüidad',
  'exigüidad',
  'pingüin',
  'cigüeñ',
  'lingüíst',
  'lingüist',
  'bilingü',
  'trilingü',
  'plurilingü',
  'monolingü',
  'agüero',
  'agüera',
  'agüit',
  'paragüer',
  'paragüit',
  'desagüe',
  'halagüeñ',
  'pedigüeñ',
  'ungüent',
  'degüell',
  'argüi',
  'argüí',
  'averigü',
  'apacigü',
  'santigü',
  'atestigü',
  'amortigü',
  'fragüe',
  'exangüe',
  'nicaragüen',
  'yegüit',
  'zarigüey',
  'piragüis',
  'camagüey',
  'magüey',
  'mayagüez',
  'sigüenza',
  'argüelles',
  'güemes',
];
const RAICES = CON_DIERESIS.map((r) => r.replace(/gü/g, 'g#'));

export function ponerDieresis(palabra: string): string {
  const m = /^(\P{L}*)(\p{L}*?g)(?:ii|il|li|ti|ú|ù|û|u|i|ü)(?=[eéií])(\p{L}+)(.*)$/iu.exec(palabra);
  if (!m) return palabra;
  const [, antes, izq, der, despues] = m;
  const clave = `${izq}#${der}`.toLowerCase();
  // "averigué" está bien; "averigue", sin acento, no existe
  if (/g#é/.test(clave) || !RAICES.some((r) => clave.startsWith(r))) return palabra;
  const mayusculas = der.length > 1 && izq + der === (izq + der).toUpperCase();
  return `${antes}${izq}${mayusculas ? 'Ü' : 'ü'}${der}${despues}`;
}

/** Errores que se repiten en los diálogos: "—i¡Qué", "-«dijo", "--dijo" y "—QNo". */
export const limpiar = (t: string) =>
  ponerDieresis(
    t
      .replace(/^[-–—]{1,3}[<«,]?(?=[\p{L}¿¡…])/u, '—')
      .replace(/^—[\p{L}:<]{1,2}(?=[¿¡])/u, '—')
      .replace(/^—\p{L}(?=\p{Lu}\p{Ll})/u, '—')
      .replace(/\.{3,}/g, '…'),
  );

/** En castellano todo "!" tuvo un "¡": si se perdió, va al empezar la oración. */
export function abrirSignos(texto: string, empieza: boolean): string {
  return texto.replace(
    /(^|[.!?…:»”)\]]\s+|—)([\p{L}][^.!?…—¡¿:]{0,160})([!?])/gu,
    (todo, antes: string, oracion: string, signo: string, lugar: number) =>
      antes || (empieza && !lugar)
        ? `${antes}${signo === '!' ? '¡' : '¿'}${oracion}${signo}`
        : todo,
  );
}

export function corregirSignos(bloques: Bloque[]): void {
  for (const b of bloques)
    b.tramos.forEach((t, i) => {
      if (!t.sup) t.texto = abrirSignos(t.texto, !i);
    });
}

/**
 * Un número de nota mal leído rompe la serie: entre la 13 y la 15 solo puede ir la 14, aunque se
 * haya leído un 4. Devuelve la serie corregida.
 */
export function repararSerie(numeros: number[]): number[] {
  const serie = [...numeros];
  for (let i = 0; i < serie.length; i++) {
    const previo = i ? serie[i - 1] : 0;
    // el que sigue también puede estar mal: se mira uno más
    const siguen = [serie[i + 1] === previo + 2, serie[i + 2] === previo + 3];
    const falta = !numeros.includes(previo + 1);
    if (serie[i] !== previo + 1 && falta && (siguen[0] || siguen[1])) serie[i] = previo + 1;
  }
  return serie;
}

/**
 * En un escaneo el alto de un renglón baila: un paréntesis o una llamada lo agrandan y parece un
 * título. Lo delata que va pegado a los vecinos, o que empieza como una frase.
 */
export function bajarFalsosTitulos(paginas: Linea[][], cuerpo: number): void {
  const saltos = paginas.flatMap((ls) =>
    ls
      .slice(1)
      .map((l, i) => l.bottom - ls[i].bottom)
      .filter((d) => d > 0.8 * cuerpo && d < 3 * cuerpo),
  );
  const interlinea = moda(saltos, 0.5) || cuerpo * 1.3;
  for (const ls of paginas) {
    const derecha = Math.max(...ls.map((l) => l.x1));
    const izquierda = Math.min(...ls.map((l) => l.x0));
    ls.forEach((l, i) => {
      if (l.tam < cuerpo * 1.13 || l.tam > cuerpo * 1.7) return;
      const t = textoDe(l).trim();
      const pegado = [ls[i - 1], ls[i + 1]].some(
        (v) => v && v.tam < cuerpo * 1.13 && Math.abs(v.bottom - l.bottom) < interlinea * 1.2,
      );
      const lleno = l.x1 - l.x0 > 0.85 * (derecha - izquierda);
      if (/^([—\[(«“"]|\p{Ll})/u.test(t) || (pegado && (lleno || /[.,;]$/.test(t)))) l.tam = cuerpo;
    });
  }
}
