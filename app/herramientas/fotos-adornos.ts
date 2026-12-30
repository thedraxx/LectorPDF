/**
 * Dibuja las imágenes de `public/adornos/` a partir de los modelos 3D, para que las dos vistas
 * muestren lo mismo. Se usa desde el navegador: ver `app/README.md`.
 */
import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  DirectionalLight,
  PMREMGenerator,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ADORNOS } from '../src/app/datos/adornos';
import { crearAdorno } from '../src/app/sala/adornos-3d';

const PX = 24; // por centímetro
const [ANCHO, ALTO] = [20, 26];
const r = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setSize(ANCHO * PX, ALTO * PX);
r.toneMapping = ACESFilmicToneMapping;
r.toneMappingExposure = 1.15;
const lejos = 160;
const camara = new PerspectiveCamera(
  (2 * Math.atan(ALTO / 2 / lejos) * 180) / Math.PI,
  ANCHO / ALTO,
  1,
  400,
);
camara.position.set(0, ALTO / 2 + 12, lejos);
camara.lookAt(0, ALTO / 2 - 0.6, 0);
const ambiente = new PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;

const fotos: Record<string, string> = {};
for (const a of ADORNOS) {
  const s = new Scene();
  s.environment = ambiente;
  s.environmentIntensity = 0.55;
  const sol = new DirectionalLight('#fff1dc', 2.4);
  sol.position.set(-40, 70, 80);
  s.add(sol, new AmbientLight('#ffffff', 0.25), crearAdorno(a.tipo));
  const { min, max } = new Box3().setFromObject(s);
  console.log(a.tipo, (max.x - min.x).toFixed(1), max.y.toFixed(1), (max.z - min.z).toFixed(1));
  r.render(s, camara);
  fotos[a.tipo] = r.domElement.toDataURL('image/png');
}
Object.assign(globalThis, { fotos });
