/**
 * The hero office: nca agents at their desks, couriers in the hallway.
 * Everything is built from primitives, so there are no model files to download.
 *
 * Every pose is damped toward a target, so a click in the middle of any motion
 * blends from where the robot is now instead of jumping.
 */
import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { pathLength, pathStops, pointOnPath, type Point } from "./agent-path.ts";

const ORANGE = 0xff6200;
const INK = 0x1b1b1d;
const FOCUS_SECONDS = 3.4;

const TASKS: Record<string, [string, string]> = {
  build: ["@build", "Editing ipc.rs"],
  plan: ["@plan", "Drafting the plan"],
  review: ["@review", "Reading the diff"],
  fix: ["@fix", "Chasing a flaky test"],
  test: ["@test", "Running cargo test"],
  courier: ["Courier", "Taking the report to @build"],
  runner: ["Courier", "Delivering session logs"],
  walker: ["Courier", "Carrying the diff to review"],
  reader: ["Subagent", "Reading AGENTS.md"],
  planner: ["Subagent", "Sorting the todo list"],
  you: ["Your chair", "They keep working"],
};

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const dampAngle = (from: number, to: number, rate: number, dt: number) =>
  from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * (1 - Math.exp(-rate * dt));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* ---------- shared geometry and materials ---------- */

const box = new BoxGeometry(1, 1, 1);
const sphere = new SphereGeometry(1, 16, 12);
const cylinder = new CylinderGeometry(1, 1, 1, 24);
const leaf = new IcosahedronGeometry(1, 0);

const lambert = (color: number) => new MeshLambertMaterial({ color });
const M = {
  wall: lambert(0xf3f2ee),
  floor: lambert(0xe6e3dc),
  hall: lambert(0xd9d6cf),
  trim: lambert(0x2a2a2d),
  rug: lambert(0xf1ede5),
  wood: lambert(0xd9b98f),
  white: lambert(0xfbfbf9),
  grey: lambert(0xb9b7b0),
  chair: lambert(0x4a4a4f),
  leaf: lambert(0x5f8a5c),
  orange: lambert(ORANGE),
  door: lambert(0xdcd8cf),
  sky: new MeshBasicMaterial({ color: 0xfdfcf7 }),
  body: new MeshStandardMaterial({ color: INK, roughness: 0.62, metalness: 0.05 }),
  joint: new MeshStandardMaterial({ color: 0x2e2e32, roughness: 0.5 }),
};

function mesh(geometry: BufferGeometry, material: Material, parent: Object3D, shadow = true) {
  const m = new Mesh(geometry, material);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function block(parent: Object3D, material: Material, w: number, h: number, d: number, x: number, y: number, z: number, shadow = true) {
  const m = mesh(box, material, parent, shadow);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  return m;
}

function tube(parent: Object3D, material: Material, radius: number, height: number, x: number, y: number, z: number) {
  const m = mesh(cylinder, material, parent);
  m.scale.set(radius, height, radius);
  m.position.set(x, y, z);
  return m;
}

/* ---------- robot ---------- */

const headGeometry = new RoundedBoxGeometry(0.74, 0.66, 0.62, 5, 0.2);
const eyeGeometry = new CapsuleGeometry(0.058, 0.16, 6, 12);
const torsoGeometry = new CapsuleGeometry(0.23, 0.18, 8, 16);
const armGeometry = new CapsuleGeometry(0.075, 0.28, 6, 12);
const legGeometry = new CapsuleGeometry(0.095, 0.26, 6, 12);

/** A limb hangs from a pivot, so rotating the pivot swings it from the joint. */
function limb(parent: Object3D, geometry: BufferGeometry, x: number, y: number, z: number, drop: number) {
  const pivot = new Group();
  pivot.position.set(x, y, z);
  mesh(geometry, M.body, pivot).position.y = -drop;
  parent.add(pivot);
  return pivot;
}

function buildRobot(standing: boolean) {
  const root = new Group();
  const hip = standing ? 0.5 : 0.62;

  mesh(torsoGeometry, M.body, root).position.y = hip + 0.27;

  const head = new Group();
  head.position.y = hip + 0.86;
  mesh(headGeometry, M.body, head);
  // The one orange eye sits right of center, exactly as in the logo.
  const eyeMaterial = new MeshBasicMaterial({ color: ORANGE });
  const eye = mesh(eyeGeometry, eyeMaterial, head, false);
  eye.rotation.z = Math.PI / 2;
  eye.scale.z = 0.45;
  eye.position.set(0.11, 0.02, 0.31);
  root.add(head);

  const armL = limb(root, armGeometry, -0.3, hip + 0.42, 0, 0.19);
  const armR = limb(root, armGeometry, 0.3, hip + 0.42, 0, 0.19);
  const legL = limb(root, legGeometry, -0.13, hip + 0.02, 0.02, 0.22);
  const legR = limb(root, legGeometry, 0.13, hip + 0.02, 0.02, 0.22);
  if (!standing) legL.rotation.x = legR.rotation.x = -1.45;

  return { root, head, eye, eyeMaterial, armL, armR, legL, legR };
}

type Robot = ReturnType<typeof buildRobot>;

/* ---------- furniture ---------- */

function buildChair(parent: Object3D) {
  const chair = new Group();
  block(chair, M.chair, 0.62, 0.09, 0.56, 0, 0.5, 0);
  block(chair, M.chair, 0.6, 0.55, 0.08, 0, 0.84, -0.3);
  tube(chair, M.trim, 0.045, 0.45, 0, 0.25, 0);
  tube(chair, M.trim, 0.28, 0.04, 0, 0.03, 0);
  parent.add(chair);
  return chair;
}

/** Code as coloured bars, drawn once and scrolled by moving the texture. */
function codeTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#141416";
  ctx.fillRect(0, 0, 256, 256);
  const colors = ["#7dcea0", "#f1f1ee", "#ff6200", "#8ab4f8", "#6f6f76"];
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let y = 10; y < 256; y += 18) {
    let x = 14 + Math.floor(random() * 3) * 18;
    while (x < 215) {
      const width = 16 + random() * 52;
      ctx.fillStyle = colors[Math.floor(random() * colors.length)]!;
      ctx.fillRect(x, y, Math.min(width, 236 - x), 7);
      x += width + 9;
      if (random() > 0.6) break;
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1, 0.55);
  return texture;
}

function buildDesk(parent: Object3D, code: Texture | null) {
  const desk = new Group();
  desk.position.z = 0.62;
  block(desk, M.wood, 1.72, 0.07, 0.84, 0, 0.75, 0);
  for (const x of [-0.78, 0.78]) {
    for (const z of [-0.34, 0.34]) block(desk, M.trim, 0.06, 0.72, 0.06, x, 0.36, z);
  }
  block(desk, M.white, 0.56, 0.04, 0.2, 0.04, 0.81, -0.2);

  // A low glass screen: the agent's face stays visible above it.
  let screen: Texture | null = null;
  if (code) {
    screen = code.clone();
    const panel = new Group();
    panel.position.set(-0.4, 1.02, 0.2);
    panel.rotation.set(-0.08, 0.38, 0);
    block(panel, M.trim, 0.74, 0.44, 0.035, 0, 0, 0);
    const front = new Mesh(new PlaneGeometry(0.69, 0.39), new MeshBasicMaterial({ map: screen }));
    front.position.z = 0.02;
    const back = new Mesh(front.geometry, front.material);
    back.position.z = -0.02;
    back.rotation.y = Math.PI;
    panel.add(front, back);
    block(panel, M.trim, 0.07, 0.1, 0.05, 0, -0.25, 0);
    desk.add(panel);
  }
  parent.add(desk);
  return { desk, screen };
}

function buildPlant(parent: Object3D, x: number, z: number, scale: number) {
  const plant = new Group();
  tube(plant, M.white, 0.2, 0.34, 0, 0.17, 0);
  for (const [px, py, pz, s] of [[0, 0.62, 0, 0.3], [0.17, 0.5, 0.05, 0.2], [-0.16, 0.52, -0.04, 0.22], [0.02, 0.86, 0.03, 0.18]] as const) {
    const m = mesh(leaf, M.leaf, plant);
    m.position.set(px, py, pz);
    m.scale.setScalar(s);
  }
  plant.position.set(x, 0, z);
  plant.scale.setScalar(scale);
  parent.add(plant);
}

function buildRoom(scene: Scene) {
  const floor = block(scene, M.floor, 60, 0.2, 14, 0, -0.1, 3.9, false);
  floor.receiveShadow = true;
  block(scene, M.hall, 60, 0.2, 2.7, 0, -0.1, -4.45, false);

  // Hallway back wall with doors, windows and posters.
  block(scene, M.wall, 60, 3.6, 0.2, 0, 1.8, -5.9, false);
  for (const x of [-13.5, -8, -2.4, 6.6, 12]) {
    block(scene, M.door, 1.15, 2.25, 0.04, x, 1.12, -5.78, false);
    block(scene, M.trim, 0.06, 0.2, 0.06, x + 0.4, 1.1, -5.74, false);
  }
  for (const x of [-10.8, -5.2, 2.2, 9.3]) {
    block(scene, M.trim, 1.9, 1.25, 0.04, x, 1.85, -5.79, false);
    block(scene, M.sky, 1.82, 1.17, 0.05, x, 1.85, -5.78, false);
    block(scene, M.trim, 0.04, 1.17, 0.06, x, 1.85, -5.77, false);
  }
  for (const [x, y] of [[-0.2, 1.95], [4.5, 2.05], [-6.6, 1.9]] as const) {
    block(scene, M.white, 0.66, 0.86, 0.04, x, y, -5.79, false);
    block(scene, M.orange, 0.34, 0.15, 0.05, x + 0.05, y + 0.05, -5.78, false);
  }
  block(scene, M.trim, 60, 0.1, 0.06, 0, 0.05, -5.78, false);

  // Half-height partition between the office and the hallway, with a gap for the courier.
  const partition = [0, 1].map(() => ({
    wall: block(scene, M.wall, 1, 0.55, 0.14, 0, 0.275, -3.15),
    rail: block(scene, M.trim, 1, 0.05, 0.18, 0, 0.57, -3.15),
  }));
  const rug = block(scene, M.rug, 1, 0.02, 1, 0, 0.01, 0, false);

  // Bookshelf, plants and a water cooler.
  const shelf = new Group();
  for (const y of [0.5, 1.15, 1.8]) block(shelf, M.wood, 1.5, 0.05, 0.36, 0, y, 0);
  for (const x of [-0.74, 0.74]) block(shelf, M.trim, 0.05, 2.1, 0.36, x, 1.05, 0);
  [-0.55, -0.45, -0.34, 0.1, 0.22, 0.5].forEach((x, i) => {
    block(shelf, i % 3 === 0 ? M.orange : i % 3 === 1 ? M.trim : M.white, 0.08, 0.34 + (i % 2) * 0.08, 0.24, x, i < 3 ? 1.36 : 0.71, 0);
  });
  shelf.position.set(-4.9, 0, -2.75);
  scene.add(shelf);

  buildPlant(scene, 5.6, -2.5, 1.45);
  buildPlant(scene, -5.9, 0.4, 1.2);
  buildPlant(scene, 1.6, -2.7, 0.9);

  const cooler = new Group();
  block(cooler, M.white, 0.46, 0.95, 0.4, 0, 0.475, 0);
  tube(cooler, new MeshLambertMaterial({ color: 0xbfe0f2, transparent: true, opacity: 0.75 }), 0.18, 0.42, 0, 1.17, 0);
  cooler.position.set(-0.75, 0, -2.75);
  scene.add(cooler);

  // A planning board with sticky notes, placed beside the right-hand aisle.
  const board = new Group();
  block(board, M.trim, 1.5, 1.05, 0.06, 0, 1.2, 0);
  block(board, M.white, 1.42, 0.97, 0.07, 0, 1.2, 0);
  [[-0.45, 1.45], [-0.15, 1.45], [0.3, 1.42], [-0.42, 1.12], [0.02, 1.05], [0.45, 1.1]].forEach(([x, y], i) => {
    block(board, i % 2 ? M.orange : M.wood, 0.2, 0.2, 0.09, x!, y!, 0);
  });
  for (const x of [-0.6, 0.6]) block(board, M.trim, 0.05, 0.75, 0.05, x, 0.37, 0);
  scene.add(board);

  return {
    board,
    arrange(aisle: number, width: number, depth: number, middle: number) {
      [[-20, aisle - 0.8], [aisle + 0.8, 20]].forEach(([from, to], i) => {
        for (const part of [partition[i]!.wall, partition[i]!.rail]) {
          part.scale.x = to! - from!;
          part.position.x = (from! + to!) / 2;
        }
      });
      rug.scale.set(width, 0.02, depth);
      rug.position.z = middle;
    },
  };
}

/* ---------- the scene ---------- */

export type AgentRoomOptions = {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  bubble: HTMLElement;
};

export function createAgentRoom({ stage, canvas, bubble }: AgentRoomOptions) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  scene.background = new Color(0xf6f5f1);

  scene.add(new HemisphereLight(0xffffff, 0xcfc9bd, 2.25));
  const sun = new DirectionalLight(0xfff3e4, 1.35);
  sun.position.set(-5, 9, 6);
  sun.castShadow = true;
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 9, bottom: -9 });
  scene.add(sun);

  const room = buildRoom(scene);

  const camera = new PerspectiveCamera(30, 1, 0.5, 120);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const overlay = window.matchMedia("(min-width: 1024px)");

  const interactables: Object3D[] = [];
  const hitMaterial = new MeshBasicMaterial({ visible: false });
  const addHitBox = (parent: Object3D, id: string, height: number) => {
    const hit = new Mesh(box, hitMaterial);
    hit.scale.set(1.15, height, 1.1);
    hit.position.y = height / 2;
    hit.userData.id = id;
    parent.add(hit);
    interactables.push(hit);
  };

  /* desks */
  const code = codeTexture();
  // Resting yaw per desk. Positions come from layout(), which depends on the screen shape.
  const desks: [string, number][] = [
    ["plan", 0.2],
    ["review", 0.12],
    ["build", -0.24],
    ["fix", 0.24],
    ["you", 0],
    ["test", -0.2],
  ];
  const floorPlans = {
    // Two columns for phones and the desktop header, three for tablets.
    2: { review: [-1.3, -1.75], build: [1.25, -1.65], plan: [-1.3, 0.35], test: [1.3, 0.4], fix: [-1.3, 2.45], you: [1.3, 2.5] },
    3: { plan: [-2.45, -1.55], review: [0.1, -1.75], build: [2.55, -1.5], fix: [-2.3, 0.95], you: [0.15, 1.2], test: [2.6, 0.9] },
  } as const;

  type Worker = { id: string; robot: Robot; seat: Group; yaw: number; standing: boolean; screen: Texture | null; at: Vector3; phase: number; a: number; hop: number; speed: number };
  const workers: Worker[] = [];
  const stations = new Map<string, Group>();
  const steam: Mesh[] = [];
  const newWorker = (id: string, robot: Robot, seat: Group, yaw: number, standing: boolean, screen: Texture | null) =>
    workers.push({ id, robot, seat, yaw, standing, screen, at: new Vector3(), phase: workers.length * 1.7, a: 0, hop: 0, speed: 0 });

  for (const [id, yaw] of desks) {
    const station = new Group();
    stations.set(id, station);
    scene.add(station);

    if (id === "you") {
      // Your own place: the chair is pushed back and the coffee is still warm.
      const chair = buildChair(station);
      chair.position.set(-0.55, 0, -0.1);
      chair.rotation.y = 0.75;
      const { desk } = buildDesk(station, null);
      tube(desk, M.white, 0.11, 0.2, 0.42, 0.89, -0.05);
      block(desk, M.orange, 0.3, 0.05, 0.22, -0.4, 0.81, 0.02);
      for (let p = 0; p < 4; p++) {
        const puff = mesh(sphere, new MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), desk, false);
        puff.position.set(0.42, 1.05, -0.05);
        steam.push(puff);
      }
      addHitBox(station, id, 1.3);
      continue;
    }

    const seat = new Group();
    buildChair(seat);
    const robot = buildRobot(false);
    seat.add(robot.root);
    seat.rotation.y = yaw;
    station.add(seat);
    const { screen } = buildDesk(station, code);
    addHitBox(station, id, 1.9);
    newWorker(id, robot, seat, yaw, false, screen);
  }

  // Two subagents on their feet: one at the water cooler, one at the planning board.
  for (const [id, yaw] of [["reader", -0.5], ["planner", 0.5]] as const) {
    const station = new Group();
    const seat = new Group();
    const robot = buildRobot(true);
    robot.root.scale.setScalar(0.92);
    seat.add(robot.root);
    seat.rotation.y = yaw;
    station.add(seat);
    addHitBox(station, id, 1.8);
    stations.set(id, station);
    scene.add(station);
    newWorker(id, robot, seat, yaw, true, null);
  }

  /* couriers */
  const documentStack = () => {
    const stack = new Group();
    for (let i = 0; i < 3; i++) {
      const sheet = block(stack, M.white, 0.46, 0.035, 0.34, (i % 2) * 0.03, i * 0.05, 0);
      sheet.rotation.y = (i - 1) * 0.09;
    }
    block(stack, M.orange, 0.14, 0.04, 0.34, -0.1, 0.14, 0);
    return stack;
  };

  const hallway = (z: number, from: number): Point[] => [{ x: from, z }, { x: -from, z }];
  const routes: { id: string; speed: number; offset: number; points: Point[] }[] = [
    { id: "courier", speed: 1.9, offset: 9, points: hallway(-3.95, -13) },
    { id: "runner", speed: 2.7, offset: 12, points: hallway(-5.1, 13) },
    { id: "walker", speed: 1.2, offset: 10.5, points: hallway(-4.5, -13) },
  ];

  const couriers = routes.map((route) => {
    const holder = new Group();
    const robot = buildRobot(true);
    robot.root.scale.setScalar(0.92);
    robot.armL.rotation.x = robot.armR.rotation.x = -1.35;
    const stack = documentStack();
    stack.position.set(0, 0.9, 0.46);
    robot.root.add(stack);
    holder.add(robot.root);
    addHitBox(holder, route.id, 1.8);
    scene.add(holder);
    return {
      ...route,
      robot,
      holder,
      stack,
      stops: pathStops(route.points),
      total: pathLength(route.points),
      distance: route.offset,
      waiting: 0,
      pace: 1,
      a: 0,
      phase: 0,
      heading: pointOnPath(route.points, route.offset).heading,
    };
  });

  /* ---------- state ---------- */
  let focus: string | null = null;
  let focusLeft = 0;
  let hover: string | null = null;
  let paused = false;
  let visible = true;
  let frame = 0;
  let last = 0;
  let time = 0;
  const pointer = new Vector2();
  const sway = new Vector2();
  const view = { width: 1, height: 1, yaw: 0, pitch: 0, distance: 20, target: new Vector3() };
  const projected = new Vector3();

  function placeCamera() {
    const yaw = view.yaw + sway.x * 0.05;
    const pitch = view.pitch + sway.y * 0.025;
    camera.position.set(
      view.target.x + view.distance * Math.sin(yaw) * Math.cos(pitch),
      view.target.y + view.distance * Math.sin(pitch),
      view.target.z + view.distance * Math.cos(yaw) * Math.cos(pitch),
    );
    camera.lookAt(view.target);
  }

  let columns: 2 | 3 | 0 = 0;
  /** Move desks, rug, partition and the courier's route to suit the screen shape. */
  function layout(next: 2 | 3) {
    if (next === columns) return;
    columns = next;
    const plan: Record<string, readonly [number, number]> = floorPlans[next];
    const [bx, bz] = plan.build!;
    const aisle = bx + 1.75;

    stations.forEach((station, id) => {
      const spot = plan[id] ?? (id === "reader" ? [0.1, -2.6] : (next === 2 ? [aisle + 0.75, 1.3] : [-3.9, -0.4]));
      station.position.set(spot[0]!, 0, spot[1]!);
    });
    for (const w of workers) w.at.copy(stations.get(w.id)!.position);
    room.arrange(aisle, next === 2 ? 5.4 : 7.8, next === 2 ? 6.6 : 4.9, next === 2 ? 0.75 : 0.1);
    room.board.position.set(aisle + 1.1, 0, next === 2 ? 0.2 : -0.9);
    room.board.rotation.y = -0.8;

    // Down the hallway, through the gap, hands the report to @build, and back out.
    const courier = couriers[0]!;
    courier.points = [
      { x: -13, z: -3.95 },
      { x: aisle, z: -3.95 },
      { x: aisle, z: bz + 0.05 },
      { x: bx + 1.17, z: bz + 0.65, wait: 1.3 },
      { x: aisle, z: bz + 0.05 },
      { x: aisle, z: -3.95 },
      { x: 14, z: -3.95 },
    ];
    courier.stops = pathStops(courier.points);
    courier.total = pathLength(courier.points);
  }

  function resize() {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    view.width = width;
    view.height = height;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, width < 700 ? 1.75 : 2));
    renderer.setSize(width, height, false);
    const shadowSize = width < 700 ? 1024 : 2048;
    if (sun.shadow.mapSize.x !== shadowSize) sun.shadow.mapSize.set(shadowSize, shadowSize);

    camera.aspect = width / height;
    const tan = Math.tan((camera.fov * Math.PI) / 360);

    const tall = camera.aspect < 1.15;
    layout(overlay.matches || tall ? 2 : 3);

    if (overlay.matches) {
      // The headline covers the left side, so the office is framed to the right of it.
      const narrow = width < 1280;
      view.yaw = -0.3;
      view.pitch = 0.5;
      view.target.set(0.55, 0.55, -0.4);
      view.distance = Math.max((narrow ? 6.4 : 6.6) / (2 * tan * camera.aspect * (narrow ? 0.48 : 0.5)), 7 / (2 * tan));
      camera.setViewOffset(width, height, -(narrow ? 0.25 : 0.23) * width, 0, width, height);
    } else {
      // Phones look down more steeply so the desks stack up the tall frame.
      view.yaw = tall ? -0.16 : -0.2;
      view.pitch = tall ? 0.68 : 0.5;
      view.target.set(tall ? 0.55 : 0.5, 0.5, tall ? -0.35 : -1.2);
      view.distance = Math.max((tall ? 6.4 : 9) / (2 * tan * camera.aspect), (tall ? 7.6 : 6.6) / (2 * tan));
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
    render(0);
  }

  function say(id: string | null) {
    if (!id) {
      bubble.dataset.open = "false";
      return;
    }
    const [name, line] = TASKS[id]!;
    bubble.querySelector("[data-name]")!.textContent = name;
    bubble.querySelector("[data-line]")!.textContent = line;
    bubble.dataset.open = "true";
  }

  function setFocus(id: string | null) {
    focus = id;
    focusLeft = id ? FOCUS_SECONDS : 0;
    say(id);
    const worker = workers.find((w) => w.id === id);
    // A small hop. It adds speed rather than setting a position, so it can be re-triggered mid-air.
    if (worker && !reduced.matches) worker.speed += 1.7;
    wake();
  }

  /** How far a courier is from the middle of the part of the frame you can see. */
  function offCenter(holder: Group) {
    projected.set(holder.position.x, 1, holder.position.z).project(camera);
    const x = (projected.x + 1) / 2;
    const y = (1 - projected.y) / 2;
    const [left, right] = overlay.matches ? [0.54, 0.95] : [0.1, 0.9];
    if (x < left || x > right || y < 0.08 || y > 0.9) return Infinity;
    return Math.abs(x - (left + right) / 2);
  }

  /** A call button names a role, so the courier that answers is one you can see. */
  function call(id: string) {
    if (id !== "courier") return setFocus(id);
    const [nearest] = [...couriers].sort((a, b) => offCenter(a.holder) - offCenter(b.holder));
    if (offCenter(nearest!.holder) < Infinity) return setFocus(nearest!.id);
    // None in view: the report courier steps in at the door.
    const first = couriers[0]!;
    first.distance = pathLength(first.points.slice(0, 3)) - 1;
    first.waiting = 0;
    setFocus(first.id);
    render(0);
  }

  /** Move every actor toward its pose. `dt` of 0 snaps, for still frames. */
  function update(dt: number) {
    time += dt;
    const snap = dt === 0;
    const ease = (from: number, to: number, rate: number) => (snap ? from : damp(from, to, rate, dt));
    const still = reduced.matches || paused;

    if (focus && dt > 0) {
      focusLeft -= dt;
      if (focusLeft <= 0) {
        focus = null;
        say(null);
      }
    }

    sway.x = ease(sway.x, pointer.x, 4);
    sway.y = ease(sway.y, pointer.y, 4);
    placeCamera();

    for (const w of workers) {
      const { robot } = w;
      const mine = focus === w.id;
      w.a = still && !snap ? (mine ? 1 : 0) : ease(w.a, mine ? 1 : 0, 9);
      const lookUp = focus === "you" ? 1 : 0;
      const attention = Math.max(w.a, lookUp);
      const typing = 1 - attention;

      const toCamera = Math.atan2(camera.position.x - w.at.x, camera.position.z - w.at.z);
      const yawGoal = attention > 0.01 ? toCamera : w.yaw;
      w.seat.rotation.y = still ? yawGoal : dampAngle(w.seat.rotation.y, yawGoal, snap ? 0 : 7, dt);

      w.speed -= (w.hop * 90 + w.speed * 9) * dt;
      w.hop += w.speed * dt;
      robot.root.position.y = w.hop;

      const beat = time * 13 + w.phase * 3;
      const tap = still || w.standing ? 0 : typing;
      const rest = w.standing ? (still ? 0 : Math.sin(time * 1.3 + w.phase) * 0.12) : -1.12;
      robot.armL.rotation.x = rest + Math.sin(beat) * 0.14 * tap;
      robot.armR.rotation.x = lerp(rest + Math.sin(beat + 2.2) * 0.14 * tap, -2.75, w.a);
      robot.armR.rotation.z = w.a * (0.6 + (still ? 0 : Math.sin(time * 11) * 0.3));
      // The shoulder lifts and reaches out so the wave clears the big head.
      const shoulder = (w.standing ? 0.5 : 0.62) + 0.42;
      robot.armR.position.set(0.3 + 0.14 * w.a, shoulder + 0.2 * w.a, 0.08 * w.a);
      robot.armR.scale.y = 1 + 0.3 * w.a;

      const nod = still ? 0 : Math.sin(time * 1.6 + w.phase) * 0.05 * typing;
      robot.head.rotation.x = lerp(0.12 + nod, -0.14, attention);
      robot.head.rotation.y = still ? 0 : Math.sin(time * 0.55 + w.phase) * 0.16 * typing;
      robot.head.rotation.z = w.a * 0.1;

      const lit = Math.max(w.a, hover === w.id ? 0.6 : 0);
      robot.eye.scale.y = 1 + lit * 0.3;
      robot.eye.scale.x = 1 + lit * 0.3;
      robot.eyeMaterial.color.setHex(ORANGE).offsetHSL(0, 0, lit * 0.1);

      if (!still && w.screen) w.screen.offset.y -= dt * 0.11 * typing;
    }

    for (const c of couriers) {
      const mine = focus === c.id;
      c.a = still && !snap ? (mine ? 1 : 0) : ease(c.a, mine ? 1 : 0, 8);
      c.pace = ease(c.pace, mine || c.waiting > 0 ? 0 : 1, 7);

      if (!still && dt > 0) {
        if (c.waiting > 0) {
          if (!mine) c.waiting -= dt;
        } else {
          const before = c.distance % c.total;
          c.distance += c.speed * c.pace * dt;
          const after = c.distance % c.total;
          const stop = c.stops.find((s) => before < s.at && after >= s.at);
          if (stop) {
            c.distance -= after - stop.at;
            c.waiting = stop.wait;
          }
        }
      }

      const p = pointOnPath(c.points, c.distance);
      c.holder.position.set(p.x, 0, p.z);
      const toCamera = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
      c.heading = snap ? (mine ? toCamera : p.heading) : dampAngle(c.heading, mine ? toCamera : p.heading, 10, dt);
      c.holder.rotation.y = c.heading;

      const running = still ? 0 : c.pace;
      c.phase += dt * c.speed * 5.2 * running;
      const swing = Math.sin(c.phase) * 0.85 * running;
      c.robot.legL.rotation.x = swing;
      c.robot.legR.rotation.x = -swing;
      c.robot.root.position.y = Math.abs(Math.cos(c.phase)) * 0.09 * running;
      c.robot.root.rotation.x = 0.14 * running;
      // Held out to you while you are talking to it.
      c.stack.position.y = lerp(0.9, 1.2, c.a);
      c.robot.armL.rotation.x = c.robot.armR.rotation.x = lerp(-1.35, -2.0, c.a);
      c.robot.eye.scale.setY(1 + Math.max(c.a, hover === c.id ? 0.6 : 0) * 0.3);
    }

    steam.forEach((puff, i) => {
      const t = still ? (i + 1) / 5 : (time * 0.45 + i / steam.length) % 1;
      puff.position.y = 1.02 + t * 0.55;
      puff.position.x = 0.42 + Math.sin(t * 6 + i) * 0.05;
      puff.scale.setScalar(0.035 + t * 0.06);
      (puff.material as MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.7;
    });
  }

  function placeBubble() {
    if (!focus) return;
    const worker = workers.find((w) => w.id === focus);
    const courier = couriers.find((c) => c.id === focus);
    if (worker) projected.set(worker.at.x, 2.05 + worker.hop, worker.at.z);
    else if (courier) projected.set(courier.holder.position.x, 1.95, courier.holder.position.z);
    else {
      const desk = stations.get("you")!.position;
      projected.set(desk.x, 1.35, desk.z);
    }
    projected.project(camera);
    const x = ((projected.x + 1) / 2) * view.width;
    const y = ((1 - projected.y) / 2) * view.height;
    const half = bubble.offsetWidth / 2 + 8;
    const clampedX = Math.min(view.width - half, Math.max(half, x));
    const clampedY = Math.min(view.height - 8, Math.max(bubble.offsetHeight + 8, y));
    bubble.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) translate(-50%, -100%)`;
  }

  function render(dt: number) {
    update(dt);
    renderer.render(scene, camera);
    placeBubble();
  }

  /* ---------- loop ---------- */
  function tick(now: number) {
    frame = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    render(dt);
    schedule();
  }

  function schedule() {
    if (!frame && visible && !document.hidden && !reduced.matches && !paused) {
      frame = requestAnimationFrame(tick);
    }
  }

  let stillTimer = 0;
  /** Start the loop, or draw one still frame when motion is off. */
  function wake() {
    if (reduced.matches || paused) {
      window.clearTimeout(stillTimer);
      render(0);
      if (focus) {
        stillTimer = window.setTimeout(() => {
          focus = null;
          say(null);
          render(0);
        }, FOCUS_SECONDS * 1000);
      }
      return;
    }
    if (!frame) last = performance.now();
    schedule();
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  /* ---------- input ---------- */
  const raycaster = new Raycaster();
  function pick(event: MouseEvent): string | null {
    const rect = canvas.getBoundingClientRect();
    const at = new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2);
    raycaster.setFromCamera(at, camera);
    return raycaster.intersectObjects(interactables, false)[0]?.object.userData.id ?? null;
  }

  const onMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    hover = pick(event);
    canvas.style.cursor = hover ? "pointer" : "default";
    const rect = canvas.getBoundingClientRect();
    if (!reduced.matches) pointer.set((event.clientX - rect.left) / rect.width - 0.5, (event.clientY - rect.top) / rect.height - 0.5);
  };
  const onLeave = () => {
    hover = null;
    pointer.set(0, 0);
  };
  // `click` does not fire for a scroll gesture, so touch scrolling stays free.
  const onClick = (event: MouseEvent) => setFocus(pick(event));
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && focus) setFocus(null);
  };
  const onVisibility = () => (document.hidden ? stop() : wake());

  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", onVisibility);
  reduced.addEventListener("change", () => {
    stop();
    wake();
  });

  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible = entry!.isIntersecting;
    if (visible) wake();
    else stop();
  }).observe(stage);

  resize();
  wake();

  return {
    call,
    setPaused(next: boolean) {
      paused = next;
      stop();
      wake();
    },
  };
}
