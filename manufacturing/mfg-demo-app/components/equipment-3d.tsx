'use client';

/**
 * Interactive 3D equipment explorer (three.js).
 * Robot types use real ROS-Industrial robot meshes (FANUC M-10iA, ABB IRB 2400, KUKA KR 16) on their URDF kinematics;
 * the other machines are built procedurally per SAP equipment type. Each component from PDM_COMPONENT_HEALTH is a
 * clickable hotspot coloured by its ML health; the parts it belongs to glow with the same colour. Live IoT temperature
 * heats the motor parts (temperature vs alarm limit).
 * Orbit with the mouse, scroll to zoom, click a hotspot to select a component, toggle the exploded view.
 */
import { useEffect, useRef, useState } from 'react';
import { useT } from './language-provider';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PART_NAMES, ROBOT_FOR_TYPE, ROBOTS, TOOL_INDEX, loadRobot, poseRobot, type RobotRig } from './robot-models';

export type Comp3D = { component_id: string; component_name: string; driver: string; health: number; prob: number; x: number; y: number; z: number };
export type Live3D = { vib: number; temp: number; kw: number; status: string; temp_limit: number };

const healthColor = (h: number) => (h < 40 ? 0xff5a3c : h < 70 ? 0xffa31a : 0x2ee6c5);

type Part = { mesh: THREE.Mesh; comp?: string; base: THREE.Vector3; heat?: boolean; rigid?: boolean };

/** Procedural geometry per machine type. Positions use the same space as EQUIPMENT_COMPONENTS (x/z ~ -1..1, y 0..2). */
function buildMachine(type: string, steel: THREE.Material, accent: THREE.Material, withRobot: boolean): Part[] {
  const parts: Part[] = [];
  const add = (geo: THREE.BufferGeometry, pos: [number, number, number], opts: { comp?: string; mat?: THREE.Material; rot?: [number, number, number]; heat?: boolean } = {}) => {
    const mesh = new THREE.Mesh(geo, (opts.mat ?? steel).clone());
    mesh.position.set(...pos);
    if (opts.rot) mesh.rotation.set(...opts.rot);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parts.push({ mesh, comp: opts.comp, base: mesh.position.clone(), heat: opts.heat });
  };
  const box = (w: number, h: number, d: number) => new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.12);
  const cyl = (rt: number, rb: number, h: number) => new THREE.CylinderGeometry(rt, rb, h, 32);

  switch (type) {
    case 'Hydraulic Press':
      add(box(1.9, 0.3, 1.1), [0, 0.15, 0]);
      add(box(0.22, 1.9, 0.22), [-0.6, 1.15, 0]);
      add(box(0.22, 1.9, 0.22), [0.6, 1.15, 0]);
      add(box(1.7, 0.35, 1.0), [0, 2.0, 0], { mat: accent });
      add(cyl(0.22, 0.22, 0.6), [0, 1.65, 0], { comp: 'C2' });
      add(box(0.95, 0.22, 0.75), [0, 1.25, 0], { comp: 'C3', mat: accent });
      add(box(1.0, 0.12, 0.8), [0, 0.42, 0]);
      add(box(0.45, 0.5, 0.5), [-1.25, 0.45, 0], { comp: 'C1' });
      add(cyl(0.18, 0.18, 0.5), [-1.25, 0.95, 0], { comp: 'C5', rot: [0, 0, Math.PI / 2], heat: true });
      add(box(0.35, 0.6, 0.35), [1.2, 0.45, 0.3], { comp: 'C4', heat: true });
      break;
    case 'CNC Machining Center':
    case 'CNC Lathe':
      if (type === 'CNC Lathe') {
        add(box(2.2, 0.7, 0.8), [0, 0.35, 0]);
        add(box(0.6, 0.65, 0.7), [-0.8, 1.02, 0], { comp: 'C2', mat: accent, heat: true });
        add(cyl(0.28, 0.28, 0.18), [-0.42, 1.05, 0], { comp: 'C4', rot: [0, 0, Math.PI / 2] });
        add(cyl(0.12, 0.12, 0.6), [-0.6, 1.05, 0], { comp: 'C1', rot: [0, 0, Math.PI / 2] });
        add(box(0.4, 0.45, 0.45), [0.3, 0.95, 0.15], { comp: 'C3' });
        add(box(0.35, 0.4, 0.4), [0.85, 0.92, 0]);
        add(box(0.5, 0.35, 0.4), [0.8, 0.18, -0.55], { comp: 'C5' });
      } else {
        add(box(1.8, 0.6, 1.2), [0, 0.3, 0]);
        add(box(0.5, 1.8, 0.5), [0, 1.2, -0.45], { mat: accent });
        add(box(0.55, 0.45, 0.55), [0, 1.75, 0.15], { comp: 'C2', heat: true });
        add(cyl(0.12, 0.08, 0.5), [0, 1.3, 0.3], { comp: 'C1' });
        add(box(1.2, 0.12, 0.7), [0.2, 0.68, 0.15], { comp: 'C3' });
        add(box(0.4, 0.25, 0.4), [-0.6, 1.4, 0.2], { comp: 'C5', mat: accent });
        add(box(0.5, 0.4, 0.5), [-0.85, 0.2, -0.5], { comp: 'C4' });
      }
      break;
    case 'Robotic Welder':
    case 'Paint Robot':
      if (withRobot) {
        if (type === 'Robotic Welder') {
          add(box(0.4, 0.55, 0.4), [-0.95, 0.28, 0.55], { comp: 'C3', mat: accent }); // wire feeder / power source
          add(box(0.9, 0.06, 0.7), [0.95, 0.62, 0]); // welding fixture table
          for (const [x, z] of [[0.58, -0.3], [1.32, -0.3], [0.58, 0.3], [1.32, 0.3]]) add(box(0.06, 0.6, 0.06), [x, 0.3, z]);
          add(box(0.5, 0.12, 0.3), [0.95, 0.71, 0], { mat: accent }); // workpiece
        } else {
          add(box(0.35, 0.5, 0.35), [-0.95, 0.25, 0.55], { comp: 'C2', mat: accent }); // paint pump
          add(box(0.06, 1.6, 1.6), [1.35, 0.8, 0], { mat: steel }); // booth wall
          add(box(0.5, 0.5, 0.05), [0.95, 1.0, 0], { mat: accent }); // panel being painted
        }
        break;
      }
      add(cyl(0.4, 0.45, 0.25), [0, 0.12, 0], { comp: type === 'Robotic Welder' ? 'C5' : 'C3', heat: type === 'Paint Robot' });
      add(cyl(0.25, 0.3, 0.5), [0, 0.5, 0], { mat: accent });
      add(box(0.25, 0.25, 0.3), [0, 0.95, 0], { comp: type === 'Robotic Welder' ? 'C1' : undefined });
      add(box(0.2, 0.8, 0.22), [0.15, 1.3, 0], { rot: [0, 0, -0.5], mat: accent });
      add(box(0.18, 0.18, 0.25), [0.38, 1.55, 0], { comp: type === 'Robotic Welder' ? 'C2' : undefined, heat: type === 'Robotic Welder' });
      add(box(0.6, 0.14, 0.16), [0.65, 1.4, 0], { rot: [0, 0, -0.35] });
      add(cyl(0.06, 0.04, 0.3), [0.9, 1.22, 0], { comp: 'C4', rot: [0, 0, 0.6], heat: type === 'Robotic Welder' });
      if (type === 'Robotic Welder') add(box(0.35, 0.35, 0.35), [-0.5, 0.35, 0.45], { comp: 'C3' });
      else {
        add(box(0.35, 0.45, 0.35), [-0.5, 0.25, 0.45], { comp: 'C2' });
        add(box(0.16, 0.16, 0.18), [0.75, 1.3, 0], { comp: 'C1' });
      }
      break;
    default: // Assembly Cell, End-of-Line Test Bench
      add(box(2.0, 0.08, 1.0), [0, 0.8, 0], { mat: accent });
      for (const [x, z] of [[-0.9, -0.42], [0.9, -0.42], [-0.9, 0.42], [0.9, 0.42]]) add(box(0.08, 0.8, 0.08), [x, 0.4, z]);
      if (type === 'Assembly Cell') {
        add(box(1.9, 0.1, 0.35), [0, 0.55, 0], { comp: 'C1' });
        add(box(0.35, 0.5, 0.35), [-0.5, 1.1, 0], { comp: 'C2' });
        if (!withRobot) {
          add(cyl(0.06, 0.06, 0.4), [0.45, 1.05, -0.08], { comp: 'C3' });
          add(cyl(0.06, 0.06, 0.4), [0.55, 1.05, 0.08], { comp: 'C3' });
        }
        add(box(0.35, 0.9, 0.3), [0.95, 0.45, -0.65], { comp: 'C4', heat: true });
      } else {
        add(cyl(0.18, 0.18, 0.45), [-0.4, 0.98, 0], { comp: 'C1', rot: [0, 0, Math.PI / 2], heat: true });
        add(cyl(0.14, 0.14, 0.25), [0.2, 0.98, 0], { comp: 'C2', rot: [0, 0, Math.PI / 2] });
        add(box(0.4, 0.6, 0.4), [0.75, 0.5, 0.3], { comp: 'C3' });
      }
  }
  return parts;
}

const deg = (r: number) => `${Math.round((r * 180) / Math.PI)}°`;

/** Clickable list of the robot's sub-parts plus details of the selected one (joint, live angle, limits, linked component). */
type Sub = number | string | null; // robot link index, or the component id of a cell part (conveyor, cabinet, ...)

function SubPartPanel({ type, sub, angles, components, linkComp, onPick, tr }: {
  type: string;
  sub: Sub;
  angles: number[];
  components: Comp3D[];
  linkComp: (link: number) => string | null;
  onPick: (s: Sub) => void;
  tr: (s: string) => string;
}) {
  const names = PART_NAMES[type] ?? [];
  const def = ROBOTS[ROBOT_FOR_TYPE[type].robot];
  const anchored = new Set(Object.keys(ROBOT_FOR_TYPE[type].anchors));
  const cellParts = components.filter((c) => !anchored.has(c.component_id));
  const joint = typeof sub === 'number' && sub >= 1 && sub <= 6 ? def.joints[sub - 1] : null;
  const compId = typeof sub === 'string' ? sub : sub != null ? linkComp(sub) : null;
  const subName = typeof sub === 'string' ? (cellParts.find((c) => c.component_id === sub)?.component_name ?? sub) : sub != null ? tr(names[sub]) : '';
  const comp = compId ? components.find((c) => c.component_id === compId) : undefined;
  const [open, setOpen] = useState(false);
  return (
    <div className="absolute right-2 top-2 w-44 rounded-md border border-white/10 bg-black/60 px-1.5 py-1 text-[10px] text-white backdrop-blur">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center justify-between font-semibold text-white/80 hover:text-white">
        <span className="truncate">{tr('Sub-parts')}{!open && sub != null ? ` · ${subName}` : ''}</span>
        <span aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {open && <div className="mt-1 flex max-h-44 flex-col gap-px overflow-y-auto">
        <p className="px-1 text-[9px] uppercase tracking-wide text-white/50">{tr('Robot')}</p>
        {names.map((n, i) => {
          const c = linkComp(i);
          const h = c ? components.find((x) => x.component_id === c)?.health : undefined;
          return (
            <button key={n} type="button" onClick={() => onPick(sub === i ? null : i)}
              className={`flex items-center justify-between rounded px-1 py-px text-left hover:bg-white/10 ${sub === i ? 'bg-white/15 ring-1 ring-white/40' : ''}`}>
              <span>{tr(n)}</span>
              {h != null && <span className="h-2 w-2 rounded-full" style={{ background: `#${healthColor(h).toString(16).padStart(6, '0')}` }} aria-label={`health ${h}`} />}
            </button>
          );
        })}
        {cellParts.length > 0 && <p className="mt-1 px-1 text-[9px] uppercase tracking-wide text-white/50">{tr('Cell equipment')}</p>}
        {cellParts.map((c) => (
          <button key={c.component_id} type="button" onClick={() => onPick(sub === c.component_id ? null : c.component_id)}
            className={`flex items-center justify-between rounded px-1 py-px text-left hover:bg-white/10 ${sub === c.component_id ? 'bg-white/15 ring-1 ring-white/40' : ''}`}>
            <span>{c.component_name}</span>
            <span className="h-2 w-2 rounded-full" style={{ background: `#${healthColor(c.health).toString(16).padStart(6, '0')}` }} aria-label={`health ${c.health}`} />
          </button>
        ))}
      </div>}
      {open && sub != null && (
        <div className="mt-1 border-t border-white/10 pt-1 leading-snug">
          <p className="font-semibold">{subName}</p>
          {joint && (
            <>
              <p className="tabular text-white/80">{tr('Joint angle')}: {typeof sub === 'number' && angles[sub - 1] != null ? deg(angles[sub - 1]) : '–'}</p>
              <p className="tabular text-white/60">{tr('Range')}: {deg(joint.lower)} … {deg(joint.upper)}</p>
            </>
          )}
          {comp ? (
            <p className="mt-0.5">{typeof sub === 'number' ? `${tr('Component')}: ${comp.component_name} · ` : `${tr('Sensor')}: ${comp.driver} · `} <span style={{ color: `#${healthColor(comp.health).toString(16).padStart(6, '0')}` }}>{tr('health')} {comp.health}</span></p>
          ) : (
            <p className="mt-0.5 text-white/60">{tr('No monitored component on this part')}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function Equipment3D({
  type,
  components,
  live,
  selected,
  onSelect,
  exploded,
  resetKey,
}: {
  type: string;
  components: Comp3D[];
  live: Live3D | null;
  selected: string | null;
  onSelect: (id: string) => void;
  exploded: boolean;
  resetKey: number;
}) {
  const { t: tr } = useT();
  const mountRef = useRef<HTMLDivElement>(null);
  // Robot sub-part (link) selection: 0 = base, 1..6 = joints, 7 = tool
  const [sub, setSub] = useState<Sub>(null);
  const [angles, setAngles] = useState<number[]>([]);
  const [robotReady, setRobotReady] = useState(false);
  const robotCfg = ROBOT_FOR_TYPE[type];
  const linkComp = (link: number) => (robotCfg ? Object.entries(robotCfg.anchors).find(([, a]) => (a.link === 'tool' ? TOOL_INDEX : a.link) === link)?.[0] ?? null : null);
  const labelsRef = useRef<HTMLDivElement>(null);
  // Mutable state read by the animation loop, so prop changes don't rebuild the scene.
  const stateRef = useRef({ live, selected, exploded, explode: 0, onSelect, sub: null as Sub, pickSub: (_l: Sub) => {} });
  stateRef.current.live = live;
  stateRef.current.selected = selected;
  stateRef.current.exploded = exploded;
  stateRef.current.onSelect = onSelect;
  stateRef.current.sub = sub;
  stateRef.current.pickSub = (l) => {
    setSub(l);
    const c = l == null ? null : typeof l === 'string' ? l : linkComp(l);
    if (c) onSelect(c);
  };
  const resetRef = useRef<() => void>(() => {});

  useEffect(() => {
    const mount = mountRef.current;
    const labelsEl = labelsRef.current;
    if (!mount || !labelsEl) return;
    const W = mount.clientWidth;
    const H = mount.clientHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);
    scene.fog = new THREE.Fog(0x0b0e14, 7, 14);
    const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 50);
    const home = new THREE.Vector3(3.2, 2.6, 3.6);
    camera.position.copy(home);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(W, H);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    mount.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.9, 0);
    controls.enableDamping = true;
    controls.minDistance = 2;
    controls.maxDistance = 9;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();
    resetRef.current = () => {
      camera.position.copy(home);
      controls.target.set(0, 0.9, 0);
      controls.update();
    };

    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f2b, 0.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3, 5, 2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 4;
    key.shadow.bias = -0.0005;
    scene.add(key);
    const rim = new THREE.PointLight(0xffa31a, 6, 8);
    rim.position.set(-2.5, 2, -2);
    scene.add(rim);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.MeshStandardMaterial({ color: 0x121722, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(8, 32, 0x2a3242, 0x1a2030);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.6;
    scene.add(grid);

    const steel = new THREE.MeshStandardMaterial({ color: 0x8a93a3, metalness: 0.75, roughness: 0.35 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xe08a12, metalness: 0.4, roughness: 0.45 });
    const machine = new THREE.Group();
    setSub(null);
    setRobotReady(false);
    const parts = buildMachine(type, steel, accent, !!robotCfg);
    parts.forEach((p) => machine.add(p.mesh));
    scene.add(machine);
    let rig: RobotRig | null = null;
    let disposed = false;

    // Hotspots: core sphere + pulsing halo, one per component
    const hotspots = components.map((c) => {
      const color = healthColor(c.health);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.07, 24, 24), new THREE.MeshBasicMaterial({ color }));
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false }));
      const base = new THREE.Vector3(c.x, c.y, c.z + 0.05);
      core.position.copy(base);
      halo.position.copy(base);
      core.userData.comp = c.component_id;
      halo.userData.comp = c.component_id;
      scene.add(core, halo);
      const label = document.createElement('div');
      label.className = 'pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-md border border-white/10 bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white';
      label.textContent = `${c.component_name} · ${c.health}`;
      labelsEl.appendChild(label);
      return { c, core, halo, base, label, anchor: null as THREE.Object3D | null };
    });
    // Tint the parts that belong to each component (re-run once the robot meshes arrive)
    const tint = () =>
      hotspots.forEach(({ c }) =>
        parts.filter((p) => p.comp === c.component_id).forEach((p) => {
          const m = p.mesh.material as THREE.MeshStandardMaterial;
          m.emissive = new THREE.Color(healthColor(c.health));
          m.emissiveIntensity = c.health < 70 ? 0.35 : 0.06;
        }),
      );
    tint();

    if (robotCfg) {
      loadRobot(type)
        .then((r) => {
          if (disposed) return;
          rig = r;
          machine.add(r.root);
          setRobotReady(true);
          Object.entries(robotCfg.anchors).forEach(([comp, a]) => {
            const host = a.link === 'tool' ? r.tool : r.links[a.link];
            const anchor = new THREE.Object3D();
            if (a.offset) anchor.position.set(...a.offset);
            host.add(anchor);
            const h = hotspots.find((x) => x.c.component_id === comp);
            if (h) h.anchor = anchor;
            const li = a.link;
            if (li !== 'tool') r.linkMeshes[li].forEach((mesh) => parts.push({ mesh, comp, base: new THREE.Vector3(), rigid: true, heat: robotCfg.heat.includes(li) }));
          });
          tint();
        })
        .catch(() => {
          // Mesh files unavailable: fall back to the procedural robot
          if (disposed) return;
          parts.forEach((p) => machine.remove(p.mesh));
          parts.length = 0;
          buildMachine(type, steel, accent, false).forEach((p) => {
            parts.push(p);
            machine.add(p.mesh);
          });
          tint();
        });
    }

    // Selection box around the chosen sub-part
    const selBox = new THREE.Box3();
    const selHelper = new THREE.Box3Helper(selBox, new THREE.Color(0xffffff));
    (selHelper.material as THREE.LineBasicMaterial).transparent = true;
    selHelper.visible = false;
    scene.add(selHelper);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pick = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const robotMeshes = rig ? [...rig.linkMeshes.flat(), ...rig.toolMeshes] : [];
      const targets = [...hotspots.map((h) => h.halo), ...parts.filter((p) => p.comp && !p.rigid).map((p) => p.mesh), ...robotMeshes];
      const hit = raycaster.intersectObjects(targets, false)[0];
      if (!hit) return null;
      if (typeof hit.object.userData.link === 'number') return { link: hit.object.userData.link as number };
      return { comp: (hit.object.userData.comp as string) ?? parts.find((p) => p.mesh === hit.object)?.comp };
    };
    let downAt = { x: 0, y: 0 };
    const onDown = (ev: PointerEvent) => (downAt = { x: ev.clientX, y: ev.clientY });
    const onUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 5) return; // it was a drag
      const hit = pick(ev);
      if (!hit) return;
      if ('link' in hit && hit.link != null) stateRef.current.pickSub(hit.link);
      else if (hit.comp) {
        stateRef.current.onSelect(hit.comp);
        const l = robotCfg?.anchors[hit.comp];
        setSub(l ? (l.link === 'tool' ? TOOL_INDEX : l.link) : robotCfg ? hit.comp : null);
      }
    };
    const onMove = (ev: PointerEvent) => {
      renderer.domElement.style.cursor = pick(ev) ? 'pointer' : 'grab';
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);

    const onResize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    const clock = new THREE.Clock();
    const tmp = new THREE.Vector3();
    let frame = 0;
    let angleTick = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();
      const st = stateRef.current;
      st.explode += ((st.exploded ? 1 : 0) - st.explode) * 0.08;
      const running = st.live?.status !== 'STOPPED';
      const heat = st.live ? Math.max(0, Math.min(1, (st.live.temp / (st.live.temp_limit || 80) - 0.6) / 0.4)) : 0;
      if (rig) {
        const a = poseRobot(rig, t, running, st.explode);
        if (typeof st.sub === 'number' && ++angleTick % 15 === 0) setAngles(a);
      }
      const meshes =
        st.sub == null ? [] : typeof st.sub === 'string' ? parts.filter((p) => p.comp === st.sub && !p.rigid).map((p) => p.mesh)
          : !rig ? [] : st.sub === TOOL_INDEX ? rig.toolMeshes : rig.linkMeshes[st.sub];
      selHelper.visible = meshes.length > 0;
      if (meshes.length) {
        selBox.makeEmpty();
        meshes.forEach((m) => selBox.expandByObject(m));
        selBox.expandByScalar(0.02);
        (selHelper.material as THREE.LineBasicMaterial).opacity = 0.55 + 0.45 * Math.sin(t * 5);
      }
      parts.forEach((p) => {
        if (p.rigid) return;
        const dir = tmp.set(p.base.x, 0, p.base.z);
        const out = dir.lengthSq() > 0.0001 ? dir.normalize().multiplyScalar(0.55 * st.explode) : dir.set(0, 0, 0);
        p.mesh.position.set(p.base.x + out.x, p.base.y + (p.base.y - 0.9) * 0.25 * st.explode, p.base.z + out.z);
        if (p.heat) {
          const m = p.mesh.material as THREE.MeshStandardMaterial;
          if (!p.comp) {
            m.emissive = new THREE.Color(0xff3b1f);
            m.emissiveIntensity = heat * 0.6;
          }
        }
      });
      machine.updateMatrixWorld(true);
      hotspots.forEach((h, i) => {
        if (h.anchor) h.anchor.getWorldPosition(h.core.position);
        else {
          const dir = new THREE.Vector3(h.base.x, 0, h.base.z);
          const out = dir.lengthSq() > 0.0001 ? dir.normalize().multiplyScalar(0.55 * st.explode) : dir;
          const pos = new THREE.Vector3(h.base.x + out.x, h.base.y + (h.base.y - 0.9) * 0.25 * st.explode, h.base.z + out.z);
          h.core.position.copy(pos).add(machine.position);
        }
        h.halo.position.copy(h.core.position);
        const sel = st.selected === h.c.component_id;
        const pulse = 1 + 0.35 * Math.sin(t * (h.c.health < 40 ? 6 : 3) + i) * (h.c.health < 70 ? 1 : 0.3);
        h.halo.scale.setScalar((sel ? 1.6 : 1) * pulse);
        (h.halo.material as THREE.MeshBasicMaterial).opacity = sel ? 0.5 : 0.25;
        // Project to screen for the HTML label
        const v = h.core.position.clone().project(camera);
        const x = (v.x * 0.5 + 0.5) * mount.clientWidth;
        const y = (-v.y * 0.5 + 0.5) * mount.clientHeight;
        h.label.style.transform = `translate(${x + 10}px, ${y - 22}px)`;
        h.label.style.opacity = v.z < 1 ? (sel ? '1' : '0.8') : '0';
        h.label.style.outline = sel ? '1px solid #ffa31a' : 'none';
      });
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      pmrem.dispose();
      scene.environment?.dispose();
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      labelsEl.innerHTML = '';
    };
    // Rebuild only when the machine (type/components) changes; live/selection flow through stateRef.
  }, [type, components]);

  useEffect(() => {
    if (resetKey) resetRef.current();
  }, [resetKey]);

  // Keep the sub-part highlight in sync with the selected component (incl. the default worst component)
  useEffect(() => {
    const a = selected ? robotCfg?.anchors[selected] : undefined;
    if (robotReady && selected) setSub(a ? (a.link === 'tool' ? TOOL_INDEX : a.link) : selected);
  }, [selected, robotReady, robotCfg]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg">
      <div ref={mountRef} className="h-full w-full" aria-label="Interactive 3D model of the machine. Drag to rotate, scroll to zoom, click a hotspot." role="img" />
      <div ref={labelsRef} className="pointer-events-none absolute inset-0" />
      {robotCfg && robotReady && (
        <SubPartPanel
          type={type}
          sub={sub}
          angles={angles}
          components={components}
          linkComp={linkComp}
          onPick={(l) => stateRef.current.pickSub(l)}
          tr={tr}
        />
      )}
    </div>
  );
}
