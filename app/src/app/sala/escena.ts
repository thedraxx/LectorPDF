import {
  NeutralToneMapping,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Pieza } from '../biblioteca/estantes';
import type { Material as Madera, Tema } from '../datos/preferencias';
import { crearAdorno } from './adornos-3d';
import { Libro3d, crearLibros, ponerTapa } from './libros-3d';
import { Fila, MUEBLE, medidaDe, repartir } from './mueble';

const MADERAS: Record<Madera, { base: string; veta: string; fuerza: number }> = {
  liso: { base: '#8d959d', veta: '#7b838b', fuerza: 0 },
  roble: { base: '#c08d50', veta: '#7a4a1c', fuerza: 0.5 },
  nogal: { base: '#6b4530', veta: '#2a150b', fuerza: 0.6 },
  blanco: { base: '#e9e6df', veta: '#d5d1c7', fuerza: 0.12 },
  verde: { base: '#2f5a4c', veta: '#234539', fuerza: 0.1 },
};
const AMBIENTES = {
  oscuro: { pared: '#26282b', piso: '#3a2a20', cielo: 0.75, sol: 2.8, tono: '#ffd9ae', luces: 620 },
  claro: { pared: '#dfe5e8', piso: '#b98f63', cielo: 0.8, sol: 2.2, tono: '#fff3e0', luces: 160 },
};

const suave = (t: number) => 1 - (1 - t) ** 4;

/** Tablones con veta, en cualquier color. Se repite en las dos direcciones. */
function madera(base: string, veta: string, fuerza: number, juntas = false): CanvasTexture {
  const el = document.createElement('canvas');
  el.width = el.height = 512;
  const c = el.getContext('2d')!;
  c.fillStyle = base;
  c.fillRect(0, 0, 512, 512);
  let semilla = 7;
  const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  c.strokeStyle = veta;
  for (let i = 0; i < 210 && fuerza; i++) {
    const [y, amplitud, fase] = [azar() * 512, 2 + azar() * 7, azar() * 6];
    c.globalAlpha = fuerza * (0.08 + azar() * 0.3);
    c.lineWidth = 0.5 + azar() * 2.4;
    c.beginPath();
    for (let x = 0; x <= 512; x += 16)
      c.lineTo(x, y + amplitud * Math.sin((x / 512) * Math.PI * 2 + fase));
    c.stroke();
  }
  if (juntas) {
    c.globalAlpha = 0.55;
    c.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      c.strokeRect(-4, i * 128, 520, 0.01);
      const x = 60 + ((i * 197) % 400);
      c.strokeRect(x, i * 128, 0.01, 128);
    }
  }
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Una tabla con la veta a lo largo. `largo` es el eje de la fibra. */
function tabla(w: number, h: number, d: number, largo: 'x' | 'y'): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  const [p, n, uv] = ['position', 'normal', 'uv'].map((a) => g.getAttribute(a));
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const otro = Math.abs(n.getZ(i)) > 0.5 ? (largo === 'x' ? y : x) : z;
    uv.setXY(i, (largo === 'x' ? x : y) / 70, otro / 34 + (w + h) * 0.13);
  }
  return g;
}

interface Suelto {
  malla: Object3D;
  lugar: Vector3;
  giro: Quaternion;
}

/** El mueble en 3D. Dibuja solo cuando algo cambia, para no gastar batería. */
export class Escena {
  /** Se tocó un libro, o el vacío. */
  alTocar: (id: string | null) => void = () => undefined;
  /** La estantería quedó a la vista por primera vez. */
  alListo: () => void = () => undefined;

  private readonly render: WebGLRenderer;
  private readonly escena = new Scene();
  private readonly camara = new PerspectiveCamera(34, 1, 2, 1400);
  private readonly mandos: OrbitControls;
  private readonly sol = new DirectionalLight('#fff', 2);
  private readonly cielo = new HemisphereLight('#fff', '#6b5a4a', 1);
  private readonly cuarto = new Group();
  private readonly cosas = new Group();
  private readonly rayo = new Raycaster();
  private readonly sueltos = new Map<string, Suelto>();
  private libros = new Map<string, Libro3d>();
  private filas: Fila[] = [];
  private medida = { muebles: 1, niveles: 2, ancho: MUEBLE.angosto as number };
  private tema: Tema = 'oscuro';
  private tareas = new Map<string, (ahora: number) => boolean>();
  private cuadro = 0;
  private elegido: string | null = null;
  private senalado: string | null = null;
  private version = 0;
  private muerta = false;
  private estrenada = false;
  private abajo: { x: number; y: number; t: number } | null = null;
  private readonly vigia: ResizeObserver;
  private readonly quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly lienzo: HTMLCanvasElement) {
    this.render = new WebGLRenderer({ canvas: lienzo, antialias: true });
    this.render.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.render.toneMapping = NeutralToneMapping;
    this.render.shadowMap.enabled = true;
    this.render.shadowMap.type = PCFShadowMap;
    // las sombras se recalculan solo cuando se mueve algo
    this.render.shadowMap.autoUpdate = false;
    const generador = new PMREMGenerator(this.render);
    this.escena.environment = generador.fromScene(new RoomEnvironment(), 0.04).texture;
    generador.dispose();
    this.sol.castShadow = true;
    const lado = matchMedia('(pointer: coarse)').matches ? 2048 : 4096;
    this.sol.shadow.mapSize.set(lado, lado);
    this.sol.shadow.bias = -0.0006;
    this.sol.shadow.normalBias = 0.25;
    this.sol.shadow.radius = 5;
    this.escena.add(this.sol, this.sol.target, this.cielo, this.cuarto, this.cosas);

    this.mandos = new OrbitControls(this.camara, lienzo);
    Object.assign(this.mandos, {
      enableDamping: !this.quieto,
      dampingFactor: 0.09,
      minAzimuthAngle: -0.95,
      maxAzimuthAngle: 0.95,
      minPolarAngle: 0.95,
      maxPolarAngle: 1.68,
      minDistance: 38,
      rotateSpeed: 0.55,
      zoomSpeed: 0.8,
    });
    this.mandos.addEventListener('change', () => this.pedir());
    this.mandos.addEventListener('start', () => this.tareas.delete('camara'));
    lienzo.addEventListener('pointerdown', this.apretar);
    lienzo.addEventListener('pointerup', this.levantar);
    lienzo.addEventListener('pointermove', this.senalar);
    lienzo.addEventListener('pointerleave', this.salir);
    this.vigia = new ResizeObserver(() => this.medir());
    this.vigia.observe(lienzo.parentElement!);
  }

  /** Arma todo de nuevo con estos estantes. */
  async poner(
    estantes: { clave: string; nombre: string; piezas: Pieza[] }[],
    madera: Madera,
    tema: Tema,
  ): Promise<void> {
    const version = ++this.version;
    const { filas, muebles, niveles, ancho } = repartir(
      estantes,
      // en una pantalla angosta entra mejor un mueble alto que dos bajos
      this.lienzo.clientWidth < this.lienzo.clientHeight ? 7 : 5,
    );
    const anis = Math.min(8, this.render.capabilities.getMaxAnisotropy());
    const libros = await crearLibros(
      filas.flatMap((f) => f.puestos.flatMap((p) => p.pieza.libro ?? [])),
      anis,
    );
    const porId = new Map(libros.map((l) => [l.libro.id, l]));
    await Promise.all(
      filas.flatMap((f) =>
        f.puestos.filter((p) => p.deFrente).map((p) => ponerTapa(porId.get(p.pieza.id)!, anis)),
      ),
    );
    const nuevas = new Group();
    for (const l of libros) nuevas.add(l.malla);
    if (this.muerta || version !== this.version) return soltar(nuevas);

    this.tareas.clear();
    this.elegido = this.senalado = null;
    soltar(this.cuarto);
    soltar(this.cosas);
    this.cuarto.clear();
    this.cosas.clear();
    this.sueltos.clear();
    this.libros = porId;
    this.filas = filas;
    this.medida = { muebles, niveles, ancho };
    this.tema = tema;
    this.armarCuarto(madera, tema);
    for (const f of filas) this.llenar(f);
    this.render.shadowMap.needsUpdate = true;
    this.medir();
    if (!this.estrenada) {
      this.estrenada = true;
      const [ojo, mira] = this.vistaGeneral();
      this.camara.position.copy(ojo).add(new Vector3(-ojo.z * 0.24, ojo.z * 0.05, ojo.z * 0.16));
      this.mandos.target.copy(mira);
      this.volar(ojo, mira, 1500);
      this.alListo();
    }
    this.pedir();
  }

  /** Acerca la cámara a un estante. Sin clave, muestra el mueble entero. */
  irA(clave: string | null): void {
    const suyas = this.filas.filter((f) => f.clave === clave);
    if (!suyas.length) return this.volar(...this.vistaGeneral());
    const f = suyas[0];
    const ultimos = suyas.filter((x) => x.mueble === f.mueble).slice(0, 2);
    const alto = MUEBLE.paso * ultimos.length;
    const mira = new Vector3(
      this.xMueble(f.mueble),
      this.yTabla(f.nivel) + MUEBLE.paso - alto / 2 - 1,
      0,
    );
    const z = this.distancia(this.medida.ancho + 6, alto + 16);
    this.volar(mira.clone().add(new Vector3(0, z * 0.08, z)), mira);
  }

  /** Saca un libro del estante y lo muestra de frente. */
  elegir(id: string | null): void {
    if (id === this.elegido) return;
    if (this.elegido) this.guardar(this.elegido);
    this.elegido = id;
    this.mandos.enabled = !id;
    const l = id && this.libros.get(id);
    const s = id && this.sueltos.get(id);
    if (!l || !s) return;
    this.tareas.delete('camara');
    void ponerTapa(l, 8).then(() => this.pedir());
    const m = medidaDe(l.libro);
    const angosto = this.camara.aspect < 0.9;
    const alto = Math.tan((this.camara.fov * Math.PI) / 360) * 2;
    const lejos = Math.max(m.alto / (alto * 0.56), m.fondo / (alto * this.camara.aspect * 0.62));
    const giro = this.camara.quaternion
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -1.22));
    const destino = new Vector3(
      angosto ? 0 : -0.12 * alto * lejos * Math.min(1.6, this.camara.aspect),
      (angosto ? 0.1 : 0.02) * alto * lejos,
      -lejos,
    )
      .applyMatrix4(this.camara.matrixWorld)
      .add(new Vector3(0, -m.alto / 2, 0).applyQuaternion(giro));
    this.llevar(id, destino, giro, 850, true);
  }

  destruir(): void {
    this.muerta = true;
    cancelAnimationFrame(this.cuadro);
    this.vigia.disconnect();
    this.lienzo.removeEventListener('pointerdown', this.apretar);
    this.lienzo.removeEventListener('pointerup', this.levantar);
    this.lienzo.removeEventListener('pointermove', this.senalar);
    this.lienzo.removeEventListener('pointerleave', this.salir);
    this.mandos.dispose();
    soltar(this.escena);
    this.escena.environment?.dispose();
    this.sol.shadow.dispose();
    this.render.dispose();
    // el navegador permite pocos contextos a la vez: devolverlo ya
    this.render.forceContextLoss();
  }

  // --- cuarto y mueble ---

  private xMueble = (i: number) =>
    (i - (this.medida.muebles - 1) / 2) * (this.medida.ancho + MUEBLE.lado);
  /** Donde apoyan los libros. */
  private yTabla = (nivel: number) =>
    MUEBLE.zocalo + MUEBLE.tabla + (this.medida.niveles - 1 - nivel) * MUEBLE.paso;
  private get alto(): number {
    return MUEBLE.zocalo + this.medida.niveles * MUEBLE.paso + MUEBLE.tabla;
  }
  private get ancho(): number {
    return this.medida.muebles * (this.medida.ancho + MUEBLE.lado) + MUEBLE.lado;
  }

  private armarCuarto(tipo: Madera, tema: Tema): void {
    const a = AMBIENTES[tema];
    const [ancho, alto] = [this.ancho, this.alto];
    this.render.toneMappingExposure = tema === 'oscuro' ? 1 : 1.05;
    this.escena.background = new Color(a.pared);
    this.escena.environmentIntensity = tema === 'oscuro' ? 0.25 : 0.32;
    this.cielo.intensity = a.cielo;
    this.sol.color.set(a.tono);
    this.sol.intensity = a.sol;
    this.sol.position.set(ancho * 0.16 + 60, alto + 105, 190);
    this.sol.target.position.set(0, alto * 0.42, 0);
    const c = this.sol.shadow.camera;
    const r = Math.max(ancho, alto) * 0.62 + 24;
    Object.assign(c, { left: -r, right: r, top: r * 0.8, bottom: -r * 0.8, near: 20, far: 620 });
    c.updateProjectionMatrix();

    const poner = (g: BufferGeometry, m: Material, x: number, y: number, z: number) => {
      const p = new Mesh(g, m);
      p.position.set(x, y, z);
      p.castShadow = p.receiveShadow = true;
      this.cuarto.add(p);
      return p;
    };
    const fondo = -MUEBLE.fondo / 2 - 1.2;
    const extenso = ancho + 1400;
    const pared = poner(
      new PlaneGeometry(extenso, 900),
      new MeshStandardMaterial({ color: a.pared, roughness: 0.95 }),
      0,
      450,
      fondo,
    );
    pared.castShadow = false;
    const vetaPiso = madera(a.piso, '#1d0f06', 0.45, true);
    vetaPiso.repeat.set(extenso / 110, 7);
    const piso = poner(
      new PlaneGeometry(extenso, 760),
      new MeshStandardMaterial({ map: vetaPiso, roughness: 0.55 }),
      0,
      0,
      fondo + 380,
    );
    piso.rotation.x = -Math.PI / 2;
    piso.castShadow = false;
    poner(
      new BoxGeometry(extenso, 8, 1.2),
      new MeshStandardMaterial({
        color: tema === 'oscuro' ? '#303337' : '#f4f5f5',
        roughness: 0.7,
      }),
      0,
      4,
      fondo + 0.6,
    );

    const { base, veta, fuerza } = MADERAS[tipo];
    const mat = new MeshStandardMaterial({ map: madera(base, veta, fuerza), roughness: 0.6 });
    const matFondo = new MeshStandardMaterial({ map: mat.map, roughness: 0.8, color: '#b0aaa4' });
    const { fondo: f, tabla: t, lado, paso, zocalo } = MUEBLE;
    poner(tabla(ancho, alto, 0.8, 'y'), matFondo, 0, alto / 2, -f / 2 - 0.6);
    for (let i = 0; i <= this.medida.muebles; i++)
      poner(
        tabla(lado, alto, f, 'y'),
        mat,
        -ancho / 2 + lado / 2 + i * (this.medida.ancho + lado),
        alto / 2,
        0,
      );
    for (let i = 0; i < this.medida.muebles; i++) {
      for (let n = 0; n <= this.medida.niveles; n++)
        poner(
          tabla(this.medida.ancho, t, f - 0.5, 'x'),
          mat,
          this.xMueble(i),
          zocalo + n * paso + t / 2,
          0,
        );
      poner(
        tabla(this.medida.ancho, zocalo, 1.6, 'x'),
        mat,
        this.xMueble(i),
        zocalo / 2,
        f / 2 - 3,
      );
    }
    // una cornisa cierra el mueble por arriba
    poner(tabla(ancho + 3, 2, f + 2.6, 'x'), mat, 0, alto + 1, 0.6);
  }

  private llenar(f: Fila): void {
    const [x0, y] = [this.xMueble(f.mueble) - this.medida.ancho / 2, this.yTabla(f.nivel)];
    const frente = MUEBLE.fondo / 2;
    for (const p of f.puestos) {
      if (p.pieza.libro) {
        const { malla } = this.libros.get(p.pieza.id)!;
        const m = medidaDe(p.pieza.libro);
        if (p.deFrente) {
          malla.position.set(x0 + p.x, y + 0.35, frente - 7);
          malla.rotation.set(-0.14, -Math.PI / 2, 0, 'XYZ');
        } else {
          malla.position.set(x0 + p.x, y, frente - m.fondo / 2 - 2.2);
          if (p.apoyo) {
            // gira sobre su esquina de abajo a la izquierda
            const [s, c] = [Math.sin(p.apoyo), Math.cos(p.apoyo)];
            malla.rotation.z = p.apoyo;
            malla.position.x += -m.ancho / 2 + (m.ancho / 2) * c;
            malla.position.y += (m.ancho / 2) * s;
          }
        }
        this.cosas.add(malla);
        this.sueltos.set(p.pieza.id, {
          malla,
          lugar: malla.position.clone(),
          giro: malla.quaternion.clone(),
        });
      } else {
        const { tipo, id } = p.pieza.adorno!;
        const g = crearAdorno(tipo);
        const n = parseInt(id.slice(0, 4), 16) || 0;
        g.position.set(x0 + p.x, y, frente - (tipo === 'lampara' || tipo === 'globo' ? 11.5 : 9));
        g.rotation.y = tipo === 'reloj' ? 0 : ((n % 50) - 25) / 90;
        g.userData['adorno'] = id;
        this.cosas.add(g);
        this.sueltos.set(id, { malla: g, lugar: g.position.clone(), giro: g.quaternion.clone() });
        this.alumbrar(g, tipo);
      }
    }
    this.rotular(f, x0, y);
  }

  /** Las lámparas y las velas iluminan lo que tienen cerca. Pocas: cada luz cuesta. */
  private alumbrar(g: Group, tipo: string): void {
    if (tipo !== 'lampara' && tipo !== 'vela') return;
    const hay = this.cosas.children.filter((x) => x.userData['luz']).length;
    if (hay >= 5) return;
    const luz = new PointLight('#ffa95a', AMBIENTES[this.tema].luces, 75, 1.7);
    luz.position.set(0, tipo === 'vela' ? 11 : 12, 5);
    if (tipo === 'vela') luz.intensity *= 0.45;
    g.add(luz);
    g.userData['luz'] = true;
  }

  /** Chapita con el nombre, en el canto de la primera tabla de cada estante. */
  private rotular(f: Fila, x0: number, y: number): void {
    if (this.filas.find((x) => x.clave === f.clave) !== f) return;
    const el = document.createElement('canvas');
    const c = el.getContext('2d')!;
    const fuente = '700 44px "Literata Variable", Georgia, serif';
    c.font = fuente;
    el.width = Math.min(1100, Math.ceil(c.measureText(f.nombre).width) + 70);
    el.height = 72;
    const brillo = c.createLinearGradient(0, 0, 0, 72);
    brillo.addColorStop(0, '#e2c17c');
    brillo.addColorStop(1, '#b58a45');
    c.fillStyle = brillo;
    c.fillRect(0, 0, el.width, 72);
    c.font = fuente;
    c.fillStyle = '#2b1c08';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(f.nombre, el.width / 2, 38, el.width - 40);
    const t = new CanvasTexture(el);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    const h = 2.3;
    const chapa = new Mesh(
      new BoxGeometry((h * el.width) / 72, h, 0.15),
      new MeshStandardMaterial({ map: t, roughness: 0.38, metalness: 0.35 }),
    );
    chapa.position.set(x0 + 3 + (h * el.width) / 144, y - MUEBLE.tabla / 2, MUEBLE.fondo / 2 - 0.2);
    this.cuarto.add(chapa);
  }

  // --- cámara ---

  /** A qué distancia entra un rectángulo de esas medidas. */
  private distancia(ancho: number, alto: number): number {
    const t = Math.tan((this.camara.fov * Math.PI) / 360) * 2;
    return Math.max(alto / t, ancho / (t * this.camara.aspect)) + MUEBLE.fondo / 2;
  }

  private vistaGeneral(): [Vector3, Vector3] {
    // con muchos muebles, los primeros: el resto se recorre
    const entran = Math.min(this.medida.muebles, this.camara.aspect > 1.2 ? 2 : 1);
    const w = entran * (this.medida.ancho + MUEBLE.lado) + MUEBLE.lado;
    const x = this.xMueble(0) + ((entran - 1) * (this.medida.ancho + MUEBLE.lado)) / 2;
    const mira = new Vector3(x, this.alto * 0.5 + 5, 0);
    const z = this.distancia(w + 14, this.alto + 36);
    return [mira.clone().add(new Vector3(z * 0.1, z * 0.07, z * 0.99)), mira];
  }

  private medir(): void {
    const { clientWidth: w, clientHeight: h } = this.lienzo.parentElement!;
    if (!w || !h) return;
    const antes = this.camara.aspect;
    this.render.setSize(w, h, false);
    this.camara.aspect = w / h;
    this.camara.updateProjectionMatrix();
    this.mandos.maxDistance = this.distancia(this.ancho + 40, this.alto + 70);
    if (this.estrenada && Math.abs(antes - w / h) > 0.25 && !this.elegido)
      this.volar(...this.vistaGeneral(), 0);
    this.pedir();
  }

  private volar(ojo: Vector3, mira: Vector3, ms = 1000): void {
    if (this.elegido) this.alTocar(null);
    const [o0, m0] = [this.camara.position.clone(), this.mandos.target.clone()];
    this.animar('camara', ms, (k) => {
      this.camara.position.lerpVectors(o0, ojo, k);
      this.mandos.target.lerpVectors(m0, mira, k);
    });
  }

  // --- movimiento ---

  private animar(nombre: string, ms: number, paso: (k: number) => void, fin?: () => void): void {
    const inicio = performance.now();
    this.tareas.set(nombre, (ahora) => {
      const t = this.quieto || !ms ? 1 : Math.min(1, Math.max(0, (ahora - inicio) / ms));
      paso(suave(t));
      if (t < 1) return true;
      fin?.();
      return false;
    });
    this.pedir();
  }

  /** Primero sale derecho hacia adelante; recién después gira, para no atravesar a los vecinos. */
  private llevar(id: string, a: Vector3, giro: Quaternion, ms: number, sale: boolean): void {
    const { malla, lugar } = this.sueltos.get(id)!;
    const [p0, q0] = [malla.position.clone(), malla.quaternion.clone()];
    const boca = lugar.clone();
    boca.z = MUEBLE.fondo / 2 + 14;
    this.animar(id, ms, (k) => {
      const curva = (u: number) => {
        const [x, y] = [p0.clone().lerp(boca, u), boca.clone().lerp(a, u)];
        return x.lerp(y, u);
      };
      malla.position.copy(curva(k));
      const g = sale ? Math.max(0, (k - 0.3) / 0.7) : Math.min(1, k / 0.6);
      malla.quaternion.slerpQuaternions(q0, giro, g);
      this.render.shadowMap.needsUpdate = true;
    });
  }

  private guardar(id: string): void {
    const s = this.sueltos.get(id);
    if (s) this.llevar(id, s.lugar, s.giro, 650, false);
  }

  private saltar(id: string): void {
    const s = this.sueltos.get(id);
    if (!s) return;
    this.animar(id, 520, (k) => {
      s.malla.position.y = s.lugar.y + Math.sin(k * Math.PI) * 2.4;
      s.malla.rotation.z = Math.sin(k * Math.PI * 2) * 0.09;
      this.render.shadowMap.needsUpdate = true;
    });
  }

  private pedir(): void {
    if (this.cuadro || this.muerta) return;
    this.cuadro = requestAnimationFrame((ahora) => {
      this.cuadro = 0;
      for (const [nombre, tarea] of [...this.tareas])
        if (!tarea(ahora)) {
          if (this.tareas.get(nombre) === tarea) this.tareas.delete(nombre);
        }
      // que no se pueda perder de vista el mueble
      const m = this.mandos.target;
      m.set(
        Math.min(this.ancho / 2, Math.max(-this.ancho / 2, m.x)),
        Math.min(this.alto, Math.max(8, m.y)),
        Math.min(15, Math.max(-10, m.z)),
      );
      this.mandos.update();
      this.camara.position.y = Math.max(6, this.camara.position.y);
      this.render.render(this.escena, this.camara);
      if (this.tareas.size) this.pedir();
    });
  }

  // --- dedos y mouse ---

  private bajoElDedo(e: PointerEvent): { libro?: string; adorno?: string } {
    const r = this.lienzo.getBoundingClientRect();
    this.rayo.setFromCamera(
      new Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        1 - ((e.clientY - r.top) / r.height) * 2,
      ),
      this.camara,
    );
    const [toque] = this.rayo.intersectObject(this.cosas, true);
    for (let o: Object3D | null = toque?.object ?? null; o; o = o.parent) {
      if (o.userData['id']) return { libro: o.userData['id'] };
      if (o.userData['adorno']) return { adorno: o.userData['adorno'] };
    }
    return {};
  }

  private readonly apretar = (e: PointerEvent) => {
    this.abajo = e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  };

  private readonly levantar = (e: PointerEvent) => {
    const a = this.abajo;
    this.abajo = null;
    if (!a || !e.isPrimary || e.button || e.timeStamp - a.t > 600) return;
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) > 8) return;
    const { libro, adorno } = this.bajoElDedo(e);
    if (adorno && !this.elegido) return this.saltar(adorno);
    if (libro !== this.elegido) this.alTocar(this.elegido ? null : (libro ?? null));
  };

  private readonly senalar = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.buttons || this.elegido) return;
    const { libro, adorno } = this.bajoElDedo(e);
    this.lienzo.style.cursor = libro || adorno ? 'pointer' : 'grab';
    this.asomar(libro ?? null);
  };

  private readonly salir = () => this.asomar(null);

  /** El libro señalado se adelanta un poco. */
  private asomar(id: string | null): void {
    if (id === this.senalado) return;
    for (const [cual, dz] of [
      [this.senalado, 0],
      [id, 2.6],
    ] as const) {
      const s = cual && cual !== this.elegido && this.sueltos.get(cual);
      if (!s) continue;
      const z0 = s.malla.position.z;
      this.animar(cual, 260, (k) => {
        s.malla.position.z = z0 + (s.lugar.z + dz - z0) * k;
        this.render.shadowMap.needsUpdate = true;
      });
    }
    this.senalado = id;
  }
}

/** Libera la memoria de la placa: three.js no lo hace solo. */
function soltar(raiz: Object3D): void {
  raiz.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    for (const m of [o.material].flat() as Material[]) {
      for (const v of Object.values(m)) if (v instanceof Texture) v.dispose();
      m.dispose();
    }
  });
}
