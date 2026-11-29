/**
 * Real industrial robot models for the 3D equipment explorer.
 * Meshes and kinematics come from the ROS-Industrial robot support packages (see public/models/LICENSES.md):
 * FANUC M-10iA (BSD), ABB IRB 2400 (Apache-2.0), KUKA KR 16-2 (BSD / Apache-2.0).
 * The chain is rebuilt from the URDF joint origins/axes/limits, in the ROS frame (Z up, metres), and the
 * root is rotated into three.js Y-up.
 */
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';

type V3 = [number, number, number];
type JointDef = { origin: V3; axis: V3; lower: number; upper: number; home: number; swing: number };
type RobotDef = {
  dir: string;
  ext: 'stl' | 'dae';
  /** base_link + link_1..link_6 colours (STL has none; DAE colours are kept when null) */
  colors: (number | null)[];
  joints: JointDef[]; // joint_1..joint_6, each moves link_1..link_6
  scale: number;
};

const r = (deg: number) => (deg * Math.PI) / 180;
const FANUC_YELLOW = 0xf5c221;
const FANUC_GREY = 0x666666;

export const ROBOTS: Record<string, RobotDef> = {
  fanuc_m10ia: {
    dir: 'fanuc_m10ia',
    ext: 'stl',
    colors: [FANUC_GREY, FANUC_YELLOW, FANUC_YELLOW, FANUC_YELLOW, FANUC_YELLOW, FANUC_YELLOW, 0x262626],
    joints: [
      { origin: [0, 0, 0.45], axis: [0, 0, 1], lower: -3.14, upper: 3.14, home: 0, swing: 0.55 },
      { origin: [0.15, 0, 0], axis: [0, 1, 0], lower: -1.57, upper: 2.79, home: 0.25, swing: 0.18 },
      { origin: [0, 0, 0.6], axis: [0, -1, 0], lower: -3.14, upper: 4.61, home: 0.1, swing: 0.15 },
      { origin: [0, 0, 0.2], axis: [-1, 0, 0], lower: -3.31, upper: 3.31, home: 0, swing: 0.5 },
      { origin: [0.64, 0, 0], axis: [0, -1, 0], lower: -3.31, upper: 3.31, home: -0.9, swing: 0.3 },
      { origin: [0.1, 0, 0], axis: [-1, 0, 0], lower: -6.28, upper: 6.28, home: 0, swing: 1.2 },
    ],
    scale: 1.2,
  },
  abb_irb2400: {
    dir: 'abb_irb2400',
    ext: 'dae',
    colors: [null, null, null, null, null, null, null],
    joints: [
      { origin: [0, 0, 0], axis: [0, 0, 1], lower: -3.1416, upper: 3.1416, home: 0, swing: 0.6 },
      { origin: [0.1, 0, 0.615], axis: [0, 1, 0], lower: -1.7453, upper: 1.9199, home: 0.2, swing: 0.2 },
      { origin: [0, 0, 0.705], axis: [0, 1, 0], lower: -1.0472, upper: 1.1345, home: 0.05, swing: 0.18 },
      { origin: [0.258, 0, 0.135], axis: [1, 0, 0], lower: -3.49, upper: 3.49, home: 0, swing: 0.6 },
      { origin: [0.497, 0, 0], axis: [0, 1, 0], lower: -2.0944, upper: 2.0944, home: 0.7, swing: 0.4 },
      { origin: [0.085, 0, 0], axis: [1, 0, 0], lower: -6.9813, upper: 6.9813, home: 0, swing: 1.5 },
    ],
    scale: 1.05,
  },
  kuka_kr16: {
    dir: 'kuka_kr16',
    ext: 'dae',
    colors: [null, null, null, null, null, null, null],
    joints: [
      { origin: [0, 0, 0.675], axis: [0, 0, -1], lower: r(-185), upper: r(185), home: 0, swing: 0.7 },
      { origin: [0.26, 0, 0], axis: [0, 1, 0], lower: r(-155), upper: r(35), home: r(-80), swing: 0.15 },
      { origin: [0.68, 0, 0], axis: [0, 1, 0], lower: r(-130), upper: r(154), home: r(95), swing: 0.15 },
      { origin: [0.67, 0, -0.035], axis: [-1, 0, 0], lower: r(-350), upper: r(350), home: 0, swing: 0.4 },
      { origin: [0, 0, 0], axis: [0, 1, 0], lower: r(-130), upper: r(130), home: r(70), swing: 0.25 },
      { origin: [0, 0, 0], axis: [-1, 0, 0], lower: r(-350), upper: r(350), home: 0, swing: 2.0 },
    ],
    scale: 0.55,
  },
};

/** Which robot represents which SAP equipment type, where it stands, and which link each component sits on. */
export const ROBOT_FOR_TYPE: Record<string, { robot: keyof typeof ROBOTS; at: V3; yaw: number; anchors: Record<string, { link: number | 'tool'; offset?: V3 }>; heat: number[] }> = {
  'Robotic Welder': {
    robot: 'fanuc_m10ia',
    at: [-0.35, 0, 0],
    yaw: 0,
    anchors: { C5: { link: 0, offset: [0, 0, 0.3] }, C1: { link: 2, offset: [0, 0.12, 0] }, C2: { link: 3, offset: [0, 0.12, 0.05] }, C4: { link: 'tool' } },
    heat: [3],
  },
  'Paint Robot': {
    robot: 'abb_irb2400',
    at: [-0.3, 0, 0],
    yaw: 0,
    anchors: { C3: { link: 1, offset: [0, 0.18, 0.35] }, C1: { link: 5, offset: [0, 0.08, 0] }, C4: { link: 'tool' } },
    heat: [1],
  },
  'Assembly Cell': {
    robot: 'kuka_kr16',
    at: [0.2, 0.84, -0.28],
    yaw: Math.PI / 2,
    anchors: { C3: { link: 'tool' } },
    heat: [],
  },
};

/** Sub-part names per robot type: base_link, link_1..link_6, tool (index 7). */
export const PART_NAMES: Record<string, string[]> = {
  'Robotic Welder': ['Base', 'J1 Rotating base', 'J2 Lower arm', 'J3 Upper arm', 'J4 Forearm roll', 'J5 Wrist bend', 'J6 Flange', 'Welding torch'],
  'Paint Robot': ['Base', 'J1 Rotating base', 'J2 Lower arm', 'J3 Upper arm', 'J4 Forearm roll', 'J5 Wrist bend', 'J6 Flange', 'Atomizer bell'],
  'Assembly Cell': ['Base', 'A1 Rotating column', 'A2 Link arm', 'A3 Arm', 'A4 Wrist roll', 'A5 Wrist bend', 'A6 Flange', 'Nutrunner spindle'],
};
export const TOOL_INDEX = 7;

export type RobotRig = {
  root: THREE.Group;
  joints: { obj: THREE.Object3D; axis: THREE.Vector3; def: JointDef; origin: THREE.Vector3 }[];
  /** link index (0 = base_link) -> meshes */
  linkMeshes: THREE.Mesh[][];
  links: THREE.Object3D[];
  tool: THREE.Object3D;
  toolMeshes: THREE.Mesh[];
};

const stl = new STLLoader();
const dae = new ColladaLoader();

async function loadLink(def: RobotDef, name: string, color: number | null): Promise<THREE.Mesh[]> {
  const url = `/models/${def.dir}/${name}.${def.ext}`;
  if (def.ext === 'stl') {
    const geo = await stl.loadAsync(url);
    geo.computeVertexNormals();
    return [new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: color ?? 0x999999, metalness: 0.35, roughness: 0.45 }))];
  }
  const res = await dae.loadAsync(url);
  res.scene.rotation.set(0, 0, 0); // undo the loader's Z_UP -> Y_UP fix; the whole rig is rotated once at the root
  res.scene.updateMatrixWorld(true);
  const out: THREE.Mesh[] = [];
  res.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshPhongMaterial;
    const mesh = new THREE.Mesh(
      m.geometry.clone().applyMatrix4(m.matrixWorld),
      new THREE.MeshStandardMaterial({ color: color ?? src?.color ?? 0x999999, metalness: 0.3, roughness: 0.5 }),
    );
    out.push(mesh);
  });
  return out;
}

/** Tool on the flange: torch / atomizer bell / nutrunner, along the flange x axis. */
function buildTool(type: string): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.6, roughness: 0.4 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 0.9, roughness: 0.3 });
  const alongX = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.z = -Math.PI / 2;
    m.position.x = x;
    g.add(m);
    return m;
  };
  if (type === 'Robotic Welder') {
    alongX(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 20), dark, 0.06);
    const neck = alongX(new THREE.CylinderGeometry(0.022, 0.028, 0.2, 20), copper, 0.2);
    neck.rotation.y = 0.5;
  } else if (type === 'Paint Robot') {
    alongX(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 24), new THREE.MeshStandardMaterial({ color: 0xe6e6e6, metalness: 0.2, roughness: 0.5 }), 0.07);
    alongX(new THREE.CylinderGeometry(0.075, 0.03, 0.05, 32), copper, 0.165);
  } else {
    alongX(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 20), dark, 0.08);
    alongX(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 12), copper, 0.21);
  }
  return g;
}

export async function loadRobot(type: string): Promise<RobotRig> {
  const cfg = ROBOT_FOR_TYPE[type];
  const def = ROBOTS[cfg.robot];
  const names = ['base_link', 'link_1', 'link_2', 'link_3', 'link_4', 'link_5', 'link_6'];
  const linkMeshes = await Promise.all(names.map((n, i) => loadLink(def, n, def.colors[i])));

  const root = new THREE.Group();
  root.position.set(...cfg.at);
  root.rotation.set(-Math.PI / 2, 0, -cfg.yaw); // ROS Z-up -> three.js Y-up
  root.scale.setScalar(def.scale);

  const links: THREE.Object3D[] = [];
  const joints: RobotRig['joints'] = [];
  const base = new THREE.Group();
  linkMeshes[0].forEach((m) => base.add(m));
  root.add(base);
  links.push(base);
  let parent: THREE.Object3D = base;
  def.joints.forEach((j, i) => {
    const obj = new THREE.Group();
    obj.position.set(...j.origin);
    linkMeshes[i + 1].forEach((m) => obj.add(m));
    parent.add(obj);
    joints.push({ obj, axis: new THREE.Vector3(...j.axis).normalize(), def: j, origin: new THREE.Vector3(...j.origin) });
    links.push(obj);
    parent = obj;
  });
  const tool = new THREE.Group();
  tool.add(buildTool(type));
  const tip = new THREE.Object3D();
  tip.position.x = type === 'Paint Robot' ? 0.19 : 0.27;
  tool.add(tip);
  parent.add(tool);

  const toolMeshes: THREE.Mesh[] = [];
  tool.traverse((o) => (o as THREE.Mesh).isMesh && toolMeshes.push(o as THREE.Mesh));
  linkMeshes.forEach((ms, i) => ms.forEach((m) => (m.userData.link = i)));
  toolMeshes.forEach((m) => (m.userData.link = TOOL_INDEX));
  [...linkMeshes.flat(), ...toolMeshes].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
  });
  return { root, joints, linkMeshes, links, tool: tip, toolMeshes };
}

const q = new THREE.Quaternion();
/** Idle motion inside the URDF limits; explode pulls links apart along the chain. */
export function poseRobot(rig: RobotRig, t: number, running: boolean, explode: number): number[] {
  return rig.joints.map(({ obj, axis, def, origin }, i) => {
    const angle = THREE.MathUtils.clamp(def.home + (running ? def.swing * Math.sin(t * (0.45 + i * 0.07) + i * 1.3) : 0), def.lower, def.upper);
    q.setFromAxisAngle(axis, angle);
    obj.quaternion.copy(q);
    const len = origin.length();
    obj.position.copy(origin).multiplyScalar(1 + 0.5 * explode);
    if (len < 0.01) obj.position.x += 0.12 * explode; // coincident wrist joints still separate
    return angle;
  });
}
