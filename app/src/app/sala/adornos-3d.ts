import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ColorRepresentation,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  MeshStandardMaterialParameters,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three';
import type { TipoAdorno } from '../datos/adornos';

const mate = (color: ColorRepresentation, extra: MeshStandardMaterialParameters = {}) =>
  new MeshStandardMaterial({ color, roughness: 0.75, ...extra });
const laton = () => mate('#c79a4b', { metalness: 0.85, roughness: 0.32 });

function pieza(g: BufferGeometry, m: MeshStandardMaterial, x = 0, y = 0, z = 0): Mesh {
  const p = new Mesh(g, m);
  p.position.set(x, y, z);
  p.castShadow = p.receiveShadow = true;
  return p;
}
const torno = (perfil: [number, number][], lados = 40) =>
  new LatheGeometry(
    perfil.map(([x, y]) => new Vector2(x, y)),
    lados,
  );

function lienzo(w: number, h: number, dibujar: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  [el.width, el.height] = [w, h];
  dibujar(el.getContext('2d')!);
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Hoja larga que nace recta, se tuerce un poco y termina en punta. */
function hoja(largo: number, ancho: number, caida: number, giro: number): BufferGeometry {
  const pasos = 14;
  const [pos, col, idx]: [number[], number[], number[]] = [[], [], []];
  const [borde, medio] = [new Color('#c9c26a'), new Color('#2f6b43')];
  for (let i = 0; i <= pasos; i++) {
    const t = i / pasos;
    const w = (ancho / 2) * Math.sin(Math.PI * Math.min(1, 0.22 + 0.78 * t)) ** 0.7;
    const [y, z, a] = [largo * t * (1 - 0.12 * caida * t), caida * largo * 0.35 * t * t, giro * t];
    const tono = medio.clone().multiplyScalar(0.75 + 0.45 * Math.abs(Math.sin(i * 1.7)));
    for (const [k, c] of [
      [-1, borde],
      [-0.72, tono],
      [0, tono],
      [0.72, tono],
      [1, borde],
    ] as const) {
      const hundida = 0.25 * w * (1 - k * k);
      pos.push(k * w * Math.cos(a) + hundida * Math.sin(a), y, z + k * w * Math.sin(a) - hundida);
      col.push(c.r, c.g, c.b);
    }
    if (!i) continue;
    for (let k = 0; k < 4; k++) {
      const [p, q] = [(i - 1) * 5 + k, i * 5 + k];
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function maceta(r: number, h: number, color: string): Mesh[] {
  const barro = mate(color, { roughness: 0.9 });
  return [
    pieza(
      torno([
        [0, 0],
        [r * 0.7, 0],
        [r * 0.93, h * 0.76],
        [r, h * 0.76],
        [r, h],
        [r * 0.88, h],
        [r * 0.86, h * 0.88],
        [0, h * 0.88],
      ]),
      barro,
    ),
    pieza(new CylinderGeometry(r * 0.86, r * 0.86, 0.2, 32), mate('#2b1d14'), 0, h * 0.9),
  ];
}

function planta(g: Group): void {
  g.add(...maceta(4.6, 7.6, '#b8623f'));
  const verde = mate('#ffffff', { vertexColors: true, side: DoubleSide, roughness: 0.55 });
  const hojas = [
    [15.6, 2.7, 0.1, 0.5],
    [13.4, 2.6, 0.5, -0.4],
    [14.4, 2.5, 0.45, 0.7],
    [11.2, 2.5, 0.7, -0.5],
    [12.3, 2.5, 0.65, 0.4],
    [9.4, 2.3, 0.9, 0.3],
    [10.4, 2.3, 0.85, -0.6],
    [7.4, 2, 1, 0.4],
  ];
  hojas.forEach(([largo, ancho, caida, giro], i) => {
    const h = pieza(hoja(largo, ancho, caida, giro), verde);
    const a = i * 2.4;
    h.position.set(Math.sin(a) * (0.5 + i * 0.22), 6.7, Math.cos(a) * (0.5 + i * 0.22));
    h.rotation.y = a;
    g.add(h);
  });
}

function cactus(g: Group): void {
  g.add(...maceta(4, 5.4, '#e8e2d6'));
  const cuerpo = new SphereGeometry(1, 96, 40);
  const p = cuerpo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = 0.88 + 0.12 * Math.abs(Math.cos(Math.atan2(z, x) * 6.5));
    p.setXYZ(i, x * r * 3.3, y * 4.3, z * r * 3.3);
  }
  cuerpo.computeVertexNormals();
  g.add(pieza(cuerpo, mate('#4f8a5b'), 0, 8.4));
  const espina = mate('#f3ecd2');
  for (let k = 0; k < 13; k++)
    for (let j = 0; j < 5; j++) {
      const [a, b] = [((k + 0.02) * Math.PI) / 6.5, -0.5 + j * 0.42];
      const e = pieza(new ConeGeometry(0.07, 0.75, 5), espina);
      const r = 3.35 * Math.cos(b);
      e.position.set(Math.cos(a) * r, 8.4 + 4.3 * Math.sin(b), Math.sin(a) * r);
      e.rotation.set(0, -a, -Math.PI / 2 + b, 'YXZ');
      e.castShadow = false;
      g.add(e);
    }
  const petalo = mate('#e2608a', { side: DoubleSide });
  for (let k = 0; k < 9; k++) {
    const m = pieza(new SphereGeometry(0.75, 12, 8), petalo);
    const a = (k * Math.PI * 2) / 9;
    m.scale.set(0.45, 0.16, 1);
    m.position.set(Math.sin(a) * 0.75, 12.95, Math.cos(a) * 0.75);
    m.rotation.set(-0.55, a, 0, 'YXZ');
    g.add(m);
  }
  g.add(pieza(new SphereGeometry(0.42, 14, 10), mate('#f2c14e'), 0, 13));
}

function vela(g: Group): void {
  const cera = mate('#f4ead7', { roughness: 0.5, emissive: '#c96a1e', emissiveIntensity: 0.12 });
  g.add(
    pieza(
      torno([
        [0, 0],
        [3.4, 0],
        [3.9, 0.5],
        [3.9, 0.9],
        [3.5, 0.9],
        [3.3, 0.45],
        [0, 0.45],
      ]),
      laton(),
    ),
    pieza(
      torno([
        [0, 0],
        [2.3, 0],
        [2.3, 7.5],
        [2.15, 7.85],
        [1.8, 7.7],
        [0, 7.3],
      ]),
      cera,
      0,
      0.5,
    ),
    pieza(new CylinderGeometry(0.09, 0.11, 1.2, 8), mate('#2a211b'), 0, 8.3),
  );
  const asa = pieza(new TorusGeometry(1, 0.2, 10, 28), laton(), 4.5, 0.95);
  g.add(asa);
  const llama = pieza(
    torno(
      [
        [0, 0],
        [0.4, 0.3],
        [0.56, 0.8],
        [0.42, 1.5],
        [0.18, 2.2],
        [0, 2.7],
      ],
      20,
    ),
    mate('#ffd27a', { emissive: '#ff9c2f', emissiveIntensity: 2.6 }),
    0,
    8.7,
  );
  llama.castShadow = false;
  g.add(llama);
}

function lampara(g: Group): void {
  g.add(
    pieza(
      torno([
        [0, 0],
        [4.4, 0],
        [4.5, 0.5],
        [3.6, 1.1],
        [1.1, 1.8],
        [0.75, 3],
        [0.7, 11],
        [0, 11],
      ]),
      laton(),
    ),
  );
  const cupula = Array.from({ length: 17 }, (_, i): [number, number] => {
    const t = (i / 16) * (Math.PI / 2);
    return [7 * Math.cos(t) ** 0.8, 10.6 + 8.9 * Math.sin(t)];
  });
  const pantalla = torno([[6.8, 10], [7, 10.3], ...cupula], 56);
  const vidrio = mate('#f6e3bf', {
    side: DoubleSide,
    roughness: 0.4,
    emissive: '#ffb35c',
    emissiveIntensity: 0.75,
  });
  const p = pieza(pantalla, vidrio);
  p.castShadow = false;
  g.add(p, pieza(new SphereGeometry(0.5, 16, 12), laton(), 0, 19.8));
}

/** Contornos a mano alzada, en grados: alcanza para reconocer los continentes a este tamaño. */
const TIERRAS: [number, number][][] = [
  // América del Sur
  // prettier-ignore
  [[-78,8],[-72,12],[-62,10],[-51,4],[-44,-2],[-35,-6],[-39,-14],[-41,-22],[-48,-27],[-54,-34],[-58,-38],[-65,-42],[-67,-48],[-69,-54],[-74,-51],[-73,-40],[-71,-30],[-70,-18],[-77,-12],[-81,-5]],
  // América del Norte y Central
  // prettier-ignore
  [[-78,8],[-84,11],[-88,16],[-94,17],[-105,20],[-114,30],[-124,40],[-125,49],[-135,58],[-152,59],[-165,62],[-162,70],[-140,70],[-115,69],[-95,70],[-82,68],[-94,60],[-82,54],[-78,60],[-66,59],[-56,52],[-66,45],[-75,38],[-81,31],[-82,26],[-90,30],[-97,26],[-95,19],[-88,21],[-87,16],[-82,9]],
  // Groenlandia
  // prettier-ignore
  [[-45,60],[-22,70],[-20,80],[-45,83],[-65,80],[-55,70]],
  // África
  // prettier-ignore
  [[-6,35],[10,37],[20,31],[32,31],[36,22],[43,12],[51,12],[42,-2],[40,-14],[33,-26],[26,-34],[18,-34],[13,-20],[9,-1],[8,4],[-8,5],[-17,14],[-16,24]],
  // Europa y Asia
  // prettier-ignore
  [[-9,37],[-9,43],[-1,44],[-4,48],[5,52],[10,57],[6,60],[14,67],[28,71],[42,67],[60,69],[75,73],[105,77],[140,73],[170,69],[178,65],[162,58],[155,52],[140,54],[135,44],[127,38],[122,39],[121,29],[110,21],[106,10],[103,2],[98,10],[92,21],[87,21],[80,8],[73,18],[67,25],[57,26],[52,14],[43,13],[35,28],[36,36],[27,37],[22,37],[13,45],[16,38],[9,44],[1,41],[-2,37]],
  // Australia
  // prettier-ignore
  [[114,-22],[122,-17],[131,-12],[137,-12],[142,-11],[146,-19],[153,-27],[150,-37],[140,-38],[130,-32],[116,-35]],
  // islas grandes
  // prettier-ignore
  [[-6,50],[1,51],[-2,58],[-6,56]],
  // prettier-ignore
  [[131,31],[137,35],[141,37],[142,45],[138,38]],
  // prettier-ignore
  [[96,5],[106,-6],[115,-8],[118,1],[109,2],[103,0]],
  // prettier-ignore
  [[131,-1],[142,-3],[150,-10],[139,-8]],
  // prettier-ignore
  [[44,-25],[50,-16],[47,-15],[43,-22]],
];

function globo(g: Group): void {
  const mapa = lienzo(1024, 512, (c) => {
    c.fillStyle = '#2d6f8f';
    c.fillRect(0, 0, 1024, 512);
    const x = (lon: number) => ((lon + 180) / 360) * 1024;
    const y = (lat: number) => ((90 - lat) / 180) * 512;
    c.strokeStyle = '#ffffff30';
    for (let i = 0; i <= 12; i++) {
      c.strokeRect(x(-180 + i * 30), -5, 0.01, 520);
      c.strokeRect(-5, y(-90 + i * 15), 1034, 0.01);
    }
    c.lineJoin = 'round';
    c.lineWidth = 5;
    c.fillStyle = c.strokeStyle = '#d9c48a';
    for (const t of TIERRAS) {
      c.beginPath();
      for (const [lon, lat] of t) c.lineTo(x(lon), y(lat));
      c.closePath();
      c.fill();
      c.stroke();
    }
    c.fillStyle = '#eef0ea';
    c.fillRect(0, y(-72), 1024, 100);
  });
  const eje = new Group();
  const esfera = pieza(
    new SphereGeometry(7.1, 56, 40),
    mate('#ffffff', { map: mapa, roughness: 0.4 }),
  );
  // con América del Sur al frente
  esfera.rotation.y = -0.62;
  const arco = pieza(new TorusGeometry(7.8, 0.28, 12, 60, Math.PI * 1.04), laton());
  arco.rotation.z = -Math.PI / 2;
  eje.add(esfera, arco);
  for (const s of [-1, 1])
    eje.add(pieza(new CylinderGeometry(0.22, 0.22, 1.2, 12), laton(), 0, s * 7.5));
  eje.rotation.z = -0.41;
  eje.position.y = 14.4;
  g.add(
    eje,
    pieza(
      torno([
        [0, 0],
        [5, 0],
        [5.1, 0.7],
        [4.2, 1.2],
        [1.7, 1.9],
        [0.9, 3.4],
        [0.7, 5.2],
        [1, 6.4],
        [0, 6.6],
      ]),
      mate('#5b3621', { roughness: 0.5 }),
    ),
  );
}

function gato(g: Group): void {
  const pelo = mate('#33302f', { roughness: 0.9 });
  const cuerpo = pieza(
    torno([
      [0, 0],
      [4, 0.1],
      [4.7, 1.4],
      [4.5, 3.6],
      [3.5, 7],
      [2.6, 9.6],
      [2, 11],
      [0, 11.6],
    ]),
    pelo,
  );
  cuerpo.scale.z = 0.92;
  const cabeza = pieza(new SphereGeometry(3.1, 40, 30), pelo, 0, 12.7, 0.9);
  cabeza.scale.set(1.08, 0.9, 0.94);
  g.add(cuerpo, cabeza);
  const rosa = mate('#c58a86');
  for (const s of [-1, 1]) {
    const oreja = pieza(new ConeGeometry(1.25, 2.6, 4), pelo, s * 1.95, 15.7, 0.7);
    oreja.rotation.set(0, Math.PI / 4, -s * 0.28);
    oreja.scale.z = 0.6;
    const adentro = pieza(new ConeGeometry(0.75, 1.7, 4), rosa, s * 1.93, 15.5, 1.18);
    adentro.rotation.copy(oreja.rotation);
    adentro.scale.z = 0.35;
    const ojo = pieza(
      new SphereGeometry(0.62, 20, 14),
      mate('#e4b93c', { roughness: 0.15, emissive: '#7a5a10', emissiveIntensity: 0.3 }),
      s * 1.25,
      12.95,
      3.42,
    );
    ojo.scale.set(1, 0.88, 0.5);
    const pupila = pieza(new SphereGeometry(0.3, 14, 10), mate('#0b0b0b'), s * 1.25, 12.95, 3.68);
    pupila.scale.set(0.42, 1.35, 0.35);
    const pata = pieza(new CapsuleGeometry(0.95, 5.2, 8, 16), pelo, s * 1.45, 3.4, 3.1);
    pata.rotation.x = -0.12;
    const pie = pieza(new SphereGeometry(1.15, 18, 12), pelo, s * 1.45, 0.75, 4.1);
    pie.scale.set(1, 0.65, 1.25);
    g.add(oreja, adentro, ojo, pupila, pata, pie);
    for (const k of [-1, 0, 1]) {
      const bigote = pieza(new CylinderGeometry(0.025, 0.025, 2.6, 4), mate('#d8d4cc'));
      bigote.position.set(s * 2, 11.85 + k * 0.22, 3.55);
      bigote.rotation.set(0, s * 0.45, Math.PI / 2 + s * k * 0.16);
      bigote.castShadow = false;
      g.add(bigote);
    }
  }
  const hocico = pieza(new SphereGeometry(1, 20, 14), mate('#4a4644'), 0, 11.85, 3.25);
  hocico.scale.set(1.15, 0.7, 0.75);
  const nariz = pieza(new SphereGeometry(0.28, 12, 8), rosa, 0, 12.2, 3.98);
  nariz.scale.set(1.2, 0.8, 0.7);
  const cola = pieza(new TorusGeometry(4.3, 0.72, 14, 40, 2.7), pelo, 0.6, 0.75, 0.9);
  cola.rotation.set(-Math.PI / 2, 0, -0.75);
  g.add(hocico, nariz, cola);
  const collar = pieza(new TorusGeometry(2.25, 0.27, 12, 40), mate('#d02a41'), 0, 10.35, 0.35);
  collar.rotation.x = Math.PI / 2 + 0.12;
  g.add(collar, pieza(new SphereGeometry(0.5, 16, 12), laton(), 0, 9.95, 2.75));
}

function reloj(g: Group): void {
  const caja = mate('#2f6f73', { roughness: 0.35 });
  const esfera = lienzo(512, 512, (c) => {
    c.fillStyle = '#f7f1e3';
    c.fillRect(0, 0, 512, 512);
    c.translate(256, 256);
    c.fillStyle = c.strokeStyle = '#23211d';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 54px "Literata Variable", Georgia, serif';
    for (let i = 1; i <= 12; i++) {
      const a = (i * Math.PI) / 6;
      c.fillText(String(i), Math.sin(a) * 182, -Math.cos(a) * 182 + 4);
    }
    for (let i = 0; i < 60; i++) {
      c.lineWidth = i % 5 ? 3 : 8;
      const a = (i * Math.PI) / 30;
      c.beginPath();
      c.moveTo(Math.sin(a) * 228, -Math.cos(a) * 228);
      c.lineTo(Math.sin(a) * 242, -Math.cos(a) * 242);
      c.stroke();
    }
  });
  const cuerpo = pieza(new CylinderGeometry(5.2, 5.2, 4, 56), caja, 0, 6.4);
  cuerpo.rotation.x = Math.PI / 2;
  const aro = pieza(new TorusGeometry(5.1, 0.38, 14, 60), laton(), 0, 6.4, 2);
  const cara = pieza(new CircleGeometry(4.9, 56), mate('#ffffff', { map: esfera }), 0, 6.4, 2.03);
  g.add(cuerpo, aro, cara);
  const hora = new Date();
  const minutos = hora.getMinutes();
  const aguja = (largo: number, ancho: number, vueltas: number, z: number) => {
    const eje = new Group();
    eje.position.set(0, 6.4, z);
    eje.rotation.z = -vueltas * Math.PI * 2;
    eje.add(pieza(new BoxGeometry(ancho, largo, 0.08), mate('#23211d'), 0, largo / 2 - 0.5));
    g.add(eje);
  };
  aguja(3, 0.42, (hora.getHours() + minutos / 60) / 12, 2.14);
  aguja(4.3, 0.28, minutos / 60, 2.24);
  const centro = pieza(new CylinderGeometry(0.35, 0.35, 0.3, 20), laton(), 0, 6.4, 2.25);
  centro.rotation.x = Math.PI / 2;
  g.add(centro);
  for (const s of [-1, 1]) {
    const pata = pieza(new CylinderGeometry(0.28, 0.5, 2.6, 14), laton(), s * 3.4, 1.15);
    pata.rotation.z = s * 0.45;
    const campana = pieza(
      new SphereGeometry(1.85, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      laton(),
      s * 2.75,
      11.1,
    );
    campana.rotation.z = -s * 0.5;
    g.add(pata, campana);
  }
  const asa = pieza(new TorusGeometry(1.7, 0.22, 10, 28, Math.PI), laton(), 0, 12);
  g.add(asa);
}

function taza(g: Group): void {
  const loza = mate('#d9e4e6', { roughness: 0.25 });
  g.add(
    pieza(
      torno([
        [0, 0],
        [3, 0],
        [3.5, 0.4],
        [4, 2],
        [4.15, 8.6],
        [4, 8.8],
        [3.8, 8.6],
        [3.65, 2],
        [3, 0.9],
        [0, 0.8],
      ]),
      loza,
      -1,
    ),
    pieza(new CylinderGeometry(3.78, 3.78, 0.1, 40), mate('#3a2115', { roughness: 0.2 }), -1, 7.7),
  );
  const asa = pieza(new TorusGeometry(2.3, 0.5, 16, 36, Math.PI * 1.15), loza, 2.8, 4.7);
  asa.rotation.z = -Math.PI * 0.575;
  asa.scale.set(1, 1.1, 1.1);
  const franja = pieza(
    new CylinderGeometry(4.13, 4.08, 1.3, 48, 1, true),
    mate('#c44b3c'),
    -1,
    5.6,
  );
  g.add(asa, franja);
}

const MODELOS: Record<TipoAdorno, (g: Group) => void> = {
  planta,
  cactus,
  gato,
  globo,
  lampara,
  reloj,
  vela,
  taza,
};

/** El adorno apoyado en el origen, mirando hacia adelante. */
export function crearAdorno(tipo: TipoAdorno): Group {
  const g = new Group();
  MODELOS[tipo](g);
  return g;
}
