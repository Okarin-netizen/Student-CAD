// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import type { BodyMesh, SketchDisplay } from "../kernel/rebuild";
import { BASE_PLANE_LABELS, BASE_PLANES } from "../doc/planes";
import type { BasePlaneName, Vec3 } from "../doc/types";
import { viewerColors as C, cssColor } from "./viewerColors";
import { lookOf, type Look } from "../doc/looks";
import { bodyMaterial } from "./lookMaterial";
import { JA_FONT_FAMILY } from "../util/jaFont";
import { cutFaceMesh, drawMeasureMarks, drawOverhangs, sectionPlane, snapMeasurePoint, type MeasureHit, type Section } from "./viewerInspect";

const PAPER_LOOK = lookOf(undefined);

export type PickResult = { kind: "base"; name: BasePlaneName } | { kind: "face"; origin: Vec3; normal: Vec3 };

interface Props {
  mesh: BodyMesh | null;
  sketches: SketchDisplay[];
  /** 平面・面を選ぶ状態か */
  picking: boolean;
  onPick: (p: PickResult) => void;
  onMessage?: (text: string) => void;
  /** 辺をえらぶ状態(角を丸めるとき)。selected はえらんだ辺の真ん中の点 */
  edgePick?: { selected: Vec3[]; onToggle: (mid: Vec3) => void } | null;
  /** 平らな面をえらぶ状態(くりぬくとき)。selected はえらんだ面の上の点 */
  facePick?: { selected: Vec3[]; onToggle: (point: Vec3, normal: Vec3) => void } | null;
  /**
   * 辺・面をえらべる形が出ているか。false のときは、計算の途中で前の形(丸めたあとの形など)が出ているので、
   * タップしても えらばずに「計算しています」と知らせる(2026-11-13)
   */
  pickReady?: boolean;
  /** 押し出しの作業中など、半透明で見せたいとき */
  ghost?: boolean;
  /** 材料と見た目(2026-12-12)。ないときは白い紙 */
  look?: Look;
  /** はかる道具(2026-12-12)。onTap はタップした所、marks は はかった点 */
  measure?: { onTap: (hit: MeasureHit) => void; marks: Vec3[] } | null;
  /** 断面(2026-12-12)。null なら切らない */
  section?: Section | null;
  /** 3Dプリント前の点検で、宙に浮いた所として赤くぬる三角形(2026-12-12) */
  overhang?: number[] | null;
  /** 右の「ななめ」「全体」の下に足すボタン(はかる・断面) */
  tools?: ReactNode;
  /** 3D の上に重なっているパネルの大きさ(px)。立体はパネルのない所に全体をうつす */
  cover?: Cover;
}

/** 3D ビューの左と下で、パネルにかくれている はば(px)。2026-11-10 追加 */
export interface Cover {
  left: number;
  bottom: number;
}

const NO_COVER: Cover = { left: 0, bottom: 0 };

interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  part: THREE.Group;
  sketchGroup: THREE.Group;
  planes: THREE.Group;
  highlight: THREE.Group;
  edgeMarks: THREE.Group;
  faceMarks: THREE.Group;
  inspectMarks: THREE.Group;
  cube: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.OrthographicCamera; mesh: THREE.Mesh };
  render: () => void;
  fitted: boolean;
  /** 最後に全体を見せたときの立体の大きさ(対角線の長さ) */
  fittedSize: number;
  mesh: BodyMesh | null;
  /** パネルにかくれている所(ここをよけて立体をうつす) */
  cover: Cover;
  /** 前に大きさを合わせたとき横長だったか(向きが変わったら全体を見せ直す) */
  landscape: boolean | null;
}

const PLANE_SIZE = 60;
const CUBE_LABELS = ["右", "左", "後", "前", "上", "下"]; // +X -X +Y -Y +Z -Z
const CUBE_DIRS: Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * 3Dビュー。Onshape のモバイル版と同じく 1本指で回転、2本指で移動・拡大。
 * 右上のビューキューブの面をタップすると、その向きから見られる。
 */
const HOWTO_KEY = "student-cad:howto3d";
/** マウスで使う端末(PC)か。PC ではマウスの操作を、タブレットでは指の操作を説明する */
const mouseFirst = typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches === true;

/** いま見えている 3D の絵を PNG(data URL)にする。提出カードに入れる */
let takeSnapshot: (() => string) | null = null;
export function snapshot3D(): string | null {
  return takeSnapshot?.() ?? null;
}

export function Viewer3D({ mesh, sketches, picking, onPick, onMessage, edgePick, facePick, pickReady = true, ghost, look = PAPER_LOOK, measure, section, overhang, tools, cover = NO_COVER }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cubeRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const [showHowTo, setShowHowTo] = useState(() => {
    try {
      return localStorage.getItem(HOWTO_KEY) !== "1";
    } catch {
      return true;
    }
  });
  const pickRef = useRef({ picking, onPick, onMessage, edgePick, facePick, pickReady, measure });
  pickRef.current = { picking, onPick, onMessage, edgePick, facePick, pickReady, measure };

  useEffect(() => {
    const host = hostRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.touchAction = "none";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 10000);
    camera.up.set(0, 0, 1);
    scene.add(new THREE.HemisphereLight(0xffffff, C.hemiGround, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(80, -120, 200);
    camera.add(sun);
    scene.add(camera);

    const grid = new THREE.GridHelper(400, 40, C.gridMajor, C.grid);
    grid.rotation.x = Math.PI / 2;
    scene.add(grid);

    const planes = new THREE.Group();
    for (const name of Object.keys(BASE_PLANES) as BasePlaneName[]) planes.add(makePlane(name));
    scene.add(planes);
    // 原点の3本の軸(X 赤・Y 緑・Z 青)。「ならべる向き」をえらぶときの目印
    scene.add(makeAxes());

    const part = new THREE.Group();
    const sketchGroup = new THREE.Group();
    const highlight = new THREE.Group();
    const edgeMarks = new THREE.Group();
    const faceMarks = new THREE.Group();
    // はかった点・宙に浮いた所(2026-12-12)
    const inspectMarks = new THREE.Group();
    scene.add(part, sketchGroup, highlight, edgeMarks, faceMarks, inspectMarks);
    // 断面で立体を切るため
    renderer.localClippingEnabled = true;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    // ホイールを押したままのドラッグでも動かす(2026-12-22。2D の画面と同じにした。大きくするのはホイールを回す)
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };

    // ビューキューブ
    const cubeHost = cubeRef.current!;
    const cubeRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    cubeRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    cubeRenderer.setSize(96, 96);
    cubeHost.appendChild(cubeRenderer.domElement);
    const cubeScene = new THREE.Scene();
    const cubeCamera = new THREE.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, 0.1, 10);
    cubeCamera.up.set(0, 0, 1);
    const cubeMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), CUBE_LABELS.map(labelMaterial));
    cubeScene.add(cubeMesh, new THREE.AmbientLight(0xffffff, 3));

    const render = () => {
      renderer.render(scene, camera);
      const dir = camera.position.clone().sub(controls.target).normalize();
      cubeCamera.position.copy(dir.multiplyScalar(4));
      cubeCamera.up.copy(camera.up);
      cubeCamera.lookAt(0, 0, 0);
      cubeRenderer.render(cubeScene, cubeCamera);
    };
    controls.addEventListener("change", render);

    const resize = () => {
      // スケッチ中などで 3D がかくれているときは何もしない(大きさが 0 になるため)
      if (!host.clientWidth || !host.clientHeight) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / h;
      const st = stageRef.current;
      if (!st) return render();
      applyCover(st);
      // タブレットの向きを変えたときは、立体がはみ出さないように全体を見せ直す
      const landscape = w > h;
      if (st.landscape !== null && st.landscape !== landscape) fitView(st);
      st.landscape = landscape;
      render();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const stage: Stage = {
      renderer,
      scene,
      camera,
      controls,
      part,
      sketchGroup,
      planes,
      highlight,
      edgeMarks,
      faceMarks,
      inspectMarks,
      cube: { renderer: cubeRenderer, scene: cubeScene, camera: cubeCamera, mesh: cubeMesh },
      render,
      fitted: false,
      fittedSize: 0,
      mesh: null,
      cover: NO_COVER,
      landscape: null,
    };
    stageRef.current = stage;
    takeSnapshot = () => {
      // 基準の平面は写さない。描いた直後でないと絵が消えているので、ここで描き直す
      const shown = planes.visible;
      planes.visible = false;
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL("image/png");
      planes.visible = shown;
      render();
      return url;
    };
    setView(stage, [1, -1.4, 1.1]);
    resize();

    // タップ(動かさずに離した)で平面・面を選ぶ
    let down: { x: number; y: number; t: number } | null = null;
    /**
     * いま画面にふれている指(ポインター)。2本指でズームしたときは、指をはなしてもタップにしない。
     * (2本指で少しだけズームすると、はなした指がタップになり、平面をえらんだり辺をえらんだりしていた。2026-11-22)
     */
    const touching = new Set<number>();
    const hover = (e: PointerEvent) => {
      if (!pickRef.current.picking && !pickRef.current.facePick) return;
      const h = pickAt(stage, e.clientX, e.clientY);
      highlightFace(stage, h.face, h.result?.kind === "face");
    };
    const onDown = (e: PointerEvent) => {
      hideHowTo();
      // 最初の指(isPrimary)なら、前の記録はのこっていても捨てる(はなしたことが届かなかったときのため)
      if (e.isPrimary) touching.clear();
      touching.add(e.pointerId);
      // 2本目の指が置かれたら、ズーム・移動の操作なので、タップとしては数えない
      // マウスの右・ホイールのボタンは画面を動かす操作なので、タップとしては数えない(2026-12-22)
      const otherButton = e.pointerType === "mouse" && e.button !== 0;
      down = touching.size === 1 && !otherButton ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
      if (down) hover(e);
    };
    /** 指がはなれた・とり消された(OS のジェスチャーなど)ときに、指の記録を消す */
    const onRelease = (e: PointerEvent) => {
      touching.delete(e.pointerId);
      if (e.type === "pointercancel") down = null;
    };
    const onMove = (e: PointerEvent) => {
      // マウスのときは、ボタンを押していなくても指している面を見せる
      if (e.pointerType === "mouse" && e.buttons === 0) hover(e);
    };
    /** 辺・面をえらぶタップか(動かさずに離した)。計算の途中なら、えらばずに知らせる */
    const isPickTap = (e: PointerEvent, start: { x: number; y: number }) => {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return false;
      if (pickRef.current.pickReady) return true;
      pickRef.current.onMessage?.("形を計算しています。少し待ってからタップしてください");
      return false;
    };
    const onUp = (e: PointerEvent) => {
      // はかる道具(2026-12-12)
      const mp = pickRef.current.measure;
      if (down && mp) {
        const start = down;
        down = null;
        if (!isPickTap(e, start)) return;
        const hit = measureAt(stage, e.clientX, e.clientY);
        if (hit) mp.onTap(hit);
        else pickRef.current.onMessage?.("立体の上をタップしてください");
        return;
      }
      const fp = pickRef.current.facePick;
      if (down && fp) {
        const start = down;
        down = null;
        if (e.pointerType !== "mouse") highlightFace(stage, null, false);
        if (!isPickTap(e, start)) return;
        const hit = pickAt(stage, e.clientX, e.clientY);
        if (hit.result?.kind === "face" && hit.point) fp.onToggle(hit.point, hit.result.normal);
        else if (hit.face != null) pickRef.current.onMessage?.("丸い面は取りのぞけません。平らな面をえらんでください");
        else pickRef.current.onMessage?.("立体の平らな面をタップしてください");
        return;
      }
      const ep = pickRef.current.edgePick;
      if (down && ep) {
        const start = down;
        down = null;
        if (!isPickTap(e, start)) return;
        const mid = pickEdgeAt(stage, e.clientX, e.clientY);
        if (mid) ep.onToggle(mid);
        else pickRef.current.onMessage?.("辺(線)の近くをタップしてください");
        return;
      }
      if (!down || !pickRef.current.picking) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 8) {
        if (e.pointerType !== "mouse") highlightFace(stage, null, false);
        return;
      }
      const hit = pickAt(stage, e.clientX, e.clientY);
      if (hit.result) pickRef.current.onPick(hit.result);
      else if (hit.face != null) pickRef.current.onMessage?.("丸い面にはかけません。平らな面をえらんでください");
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);
    // onUp のあとに指の記録を消す(onUp では、まだ指が数に入っている)
    renderer.domElement.addEventListener("pointerup", onRelease);
    renderer.domElement.addEventListener("pointercancel", onRelease);
    // ホイールを押したときにブラウザの自動スクロールが出ないようにする(2026-12-22)
    renderer.domElement.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault());

    const onCube = (e: PointerEvent) => {
      const rect = cubeRenderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, cubeCamera);
      const hit = ray.intersectObject(cubeMesh)[0];
      if (hit?.face) {
        const idx = Math.floor(hit.faceIndex! / 2);
        setView(stage, CUBE_DIRS[idx]);
      }
    };
    cubeRenderer.domElement.addEventListener("pointerup", onCube);

    return () => {
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      cubeRenderer.dispose();
      host.removeChild(renderer.domElement);
      cubeHost.removeChild(cubeRenderer.domElement);
      stageRef.current = null;
      takeSnapshot = null;
    };
  }, []);

  // 立体
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    clear(stage.part);
    const hadMesh = !!stage.mesh;
    stage.mesh = mesh;
    if (mesh) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(mesh.vertices, 3));
      geom.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
      geom.setIndex(new THREE.BufferAttribute(mesh.triangles, 1));
      const body = new THREE.Mesh(geom, bodyMaterial(look, !!ghost, geom));
      body.name = "body";
      const eg = new THREE.BufferGeometry();
      eg.setAttribute("position", new THREE.BufferAttribute(mesh.edges, 3));
      const edgeLines = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: look.edge }));
      stage.part.add(body, edgeLines);
      // 断面: 立体とふちの線を平面で切り、うら側の面をオレンジにして切り口に見せる(2026-12-12)
      if (section) {
        const plane = sectionPlane(section);
        (body.material as THREE.Material).clippingPlanes = [plane];
        (body.material as THREE.MeshStandardMaterial).side = THREE.FrontSide;
        (edgeLines.material as THREE.Material).clippingPlanes = [plane];
        stage.part.add(cutFaceMesh(geom, plane));
      }
      // はじめて立体ができたとき、立体が一度なくなってまたできたとき、ずっと大きくなったときは、全体が見えるようにする
      const size = new THREE.Box3().setFromBufferAttribute(geom.getAttribute("position") as THREE.BufferAttribute).getSize(new THREE.Vector3()).length();
      if (!stage.fitted || !hadMesh || size > stage.fittedSize * 1.6) {
        fitView(stage);
        stage.fitted = true;
        stage.fittedSize = size;
      }
    }
    stage.render();
  }, [mesh, ghost, look, section?.axis, section?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // はかった点と、宙に浮いた所(2026-12-12)
  const marksKey = JSON.stringify(measure?.marks ?? []);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    clear(stage.inspectMarks);
    if (mesh) {
      drawMeasureMarks(stage.inspectMarks, measure?.marks ?? [], Math.max(0.6, stage.fittedSize * 0.008));
      if (overhang) drawOverhangs(stage.inspectMarks, mesh, overhang);
    }
    stage.render();
  }, [mesh, marksKey, overhang]); // eslint-disable-line react-hooks/exhaustive-deps

  // パネルが出たり、大きさが変わったりしたら、パネルのない所に立体の全体をうつす
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.cover = cover;
    applyCover(stage);
    fitView(stage);
  }, [cover.left, cover.bottom]); // eslint-disable-line react-hooks/exhaustive-deps

  // えらんだ辺を太く見せる
  const selectedKey = JSON.stringify(edgePick?.selected ?? []);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    clear(stage.edgeMarks);
    const sel = edgePick?.selected ?? [];
    if (mesh && sel.length) {
      const pts: number[] = [];
      for (const m of sel) {
        const g = nearestEdgeGroup(mesh, m);
        if (!g) continue;
        for (let i = g.start; i < g.start + g.count; i++) pts.push(...mesh.edges.slice(i * 6, i * 6 + 6));
      }
      if (pts.length) {
        const geom = new LineSegmentsGeometry().setPositions(pts);
        const mat = new LineMaterial({ color: C.pick, linewidth: 6, depthTest: false });
        mat.resolution.set(stage.renderer.domElement.width, stage.renderer.domElement.height);
        const line = new LineSegments2(geom, mat);
        line.renderOrder = 10;
        stage.edgeMarks.add(line);
      }
    }
    stage.render();
  }, [mesh, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // えらんだ面(くりぬくときに取りのぞく面)をオレンジで塗る
  const faceKey = JSON.stringify(facePick?.selected ?? []);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    clear(stage.faceMarks);
    const sel = facePick?.selected ?? [];
    if (mesh) {
      for (const p of sel) {
        const g = faceGroupAt(mesh, p);
        if (!g) continue;
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(mesh.vertices, 3));
        geom.setIndex(new THREE.BufferAttribute(mesh.triangles.slice(g.start, g.start + g.count), 1));
        stage.faceMarks.add(
          new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color: C.pick, transparent: true, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })),
        );
      }
    }
    stage.render();
  }, [mesh, faceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // スケッチの線
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    clear(stage.sketchGroup);
    for (const s of sketches) {
      if (s.consumed) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(s.lines, 3));
      stage.sketchGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: C.sketch })));
    }
    stage.render();
  }, [sketches]);

  // 平面を選ぶときは基準面を目立たせる。立体があるときは、選ぶとき以外は隠す
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    for (const p of stage.planes.children) {
      const m = (p as THREE.Mesh).material as THREE.MeshBasicMaterial;
      m.opacity = picking ? (mesh ? 0.1 : 0.28) : 0.07;
      p.visible = picking || !mesh;
    }
    if (!picking) clear(stage.highlight);
    stage.render();
  }, [picking, mesh]);

  function hideHowTo() {
    setShowHowTo(false);
    try {
      localStorage.setItem(HOWTO_KEY, "1");
    } catch {
      // 保存できなくてもよい
    }
  }

  return (
    <div className="viewer3d">
      {showHowTo && (
        <div className="howto" role="note" data-testid="howto-3d">
          {/* 2026-12-27 伝わるデザイン: 1つの操作の説明が行の途中で切れないよう、操作ごとに まとめる */}
          {(mouseFirst
            ? ["ドラッグでまわす", "右かホイールを押してドラッグで動かす", "ホイールで大きくする"]
            : ["1本指でまわす", "2本指で動かす", "つまんで大きくする"]
          ).map((t, i) => (
            <Fragment key={t}>
              {i > 0 && " ・ "}
              <span className="howto-item">{t}</span>
            </Fragment>
          ))}
        </div>
      )}
      <div className="viewer3d-canvas" ref={hostRef} data-testid="viewer-3d" />
      <div className="viewcube" ref={cubeRef} aria-label="ビューキューブ(面をタップするとその向きから見る)" />
      <div className="viewer3d-buttons">
        <button type="button" onClick={() => stageRef.current && setView(stageRef.current, [1, -1.4, 1.1])}>
          ななめ
        </button>
        <button type="button" onClick={() => stageRef.current && fitView(stageRef.current)}>
          全体
        </button>
        {tools}
      </div>
    </div>
  );
}

function makePlane(name: BasePlaneName): THREE.Mesh {
  const p = BASE_PLANES[name];
  const geom = new THREE.PlaneGeometry(PLANE_SIZE, PLANE_SIZE);
  geom.translate(PLANE_SIZE / 2, PLANE_SIZE / 2, 0);
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshBasicMaterial({ color: C.plane, transparent: true, opacity: C.planeOpacity, side: THREE.DoubleSide, depthWrite: false }),
  );
  const x = new THREE.Vector3(...p.xDir);
  const n = new THREE.Vector3(...p.normal);
  const y = n.clone().cross(x);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeBasis(x, y, n);
  mesh.userData.plane = name;
  // 板の角に名前を出す(何の板か分かるように)
  const label = textSprite(BASE_PLANE_LABELS[name], C.plane);
  label.position.set(PLANE_SIZE - 4, PLANE_SIZE - 4, 0);
  mesh.add(label);
  return mesh;
}

/** 原点から出る3本の軸と、その名前 */
function makeAxes(): THREE.Group {
  const g = new THREE.Group();
  const len = 30;
  const axes: [THREE.Vector3, number, string][] = [
    [new THREE.Vector3(1, 0, 0), 0xd62828, "X"],
    [new THREE.Vector3(0, 1, 0), 0x2b9348, "Y"],
    [new THREE.Vector3(0, 0, 1), 0x1f6feb, "Z"],
  ];
  for (const [dir, color, name] of axes) {
    const geom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), dir.clone().multiplyScalar(len)]);
    g.add(new THREE.Line(geom, new THREE.LineBasicMaterial({ color, depthTest: false })));
    const label = textSprite(name, color);
    label.position.copy(dir.clone().multiplyScalar(len + 4));
    g.add(label);
  }
  g.renderOrder = 2;
  return g;
}

function textSprite(text: string, color: number): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.font = `bold 40px ${JA_FONT_FAMILY}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = cssColor(color);
  g.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(16, 4, 1);
  sprite.renderOrder = 5;
  return sprite;
}

function labelMaterial(text: string): THREE.MeshBasicMaterial {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = C.cubeFace;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = C.cubeLine;
  g.lineWidth = 6;
  g.strokeRect(3, 3, 122, 122);
  g.fillStyle = C.cubeText;
  g.font = `bold 64px ${JA_FONT_FAMILY}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex });
}

function clear(group: THREE.Group) {
  for (const child of [...group.children]) {
    group.remove(child);
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
  }
}

interface PickHit {
  result: PickResult | null;
  /** 指の下の、立体の表面の点 */
  point?: Vec3;
  /** 立体の面の番号(平らでない面も含む) */
  face: number | null;
}

/**
 * 指の下にある面・平面を探す。立体の面を基準面より先にする
 * (基準面は半透明で立体の手前に重なることがあるため)。
 */
function pickAt(stage: Stage, clientX: number, clientY: number): PickHit {
  const rect = stage.renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, stage.camera);
  const body = stage.part.children.find((c) => c.name === "body");
  const mesh = stage.mesh;
  const hit = body ? ray.intersectObject(body, false)[0] : undefined;
  if (hit && mesh && hit.faceIndex != null) {
    const tri = hit.faceIndex * 3;
    const group = mesh.faceGroups.find((g) => tri >= g.start && tri < g.start + g.count);
    if (!group) return { result: null, face: null };
    const face = mesh.faces[group.face];
    return {
      result: face.planar ? { kind: "face", origin: face.origin, normal: face.normal } : null,
      face: group.face,
      point: [hit.point.x, hit.point.y, hit.point.z],
    };
  }
  for (const p of stage.planes.children) p.updateMatrixWorld(true);
  const planeHit = ray.intersectObjects(stage.planes.children.filter((p) => p.visible), false)[0];
  if (planeHit) return { result: { kind: "base", name: planeHit.object.userData.plane as BasePlaneName }, face: null };
  return { result: null, face: null };
}

/** はかる道具でタップした所(かど・辺・面にすいつける)。立体の外なら null */
function measureAt(stage: Stage, clientX: number, clientY: number): MeasureHit | null {
  const mesh = stage.mesh;
  const body = stage.part.children.find((c) => c.name === "body");
  if (!mesh || !body) return null;
  const rect = stage.renderer.domElement.getBoundingClientRect();
  const tap = new THREE.Vector2(clientX - rect.left, clientY - rect.top);
  const ray = new THREE.Raycaster();
  // 断面で切っているときは、切ってかくれた所にはあてない
  const planes = (body as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.clippingPlanes ?? [];
  const cast = (x: number, y: number) => {
    ray.setFromCamera(new THREE.Vector2((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1), stage.camera);
    return ray.intersectObject(body, false).find((h) => planes.every((p) => p.distanceToPoint(h.point) >= 0));
  };
  // かどや辺のちょうど上をタップすると、立体のふちの外にあたることがある。少しずらした所でもさがす
  const RING = [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [6, 6], [-6, 6], [6, -6], [-6, -6]];
  let hit: THREE.Intersection | undefined;
  for (const [dx, dy] of RING) if ((hit = cast(tap.x + dx, tap.y + dy))) break;
  if (!hit || hit.faceIndex == null) return null;
  const tri = hit.faceIndex * 3;
  const group = mesh.faceGroups.find((g) => tri >= g.start && tri < g.start + g.count);
  if (!group) return null;
  const { point, snap } = snapMeasurePoint(mesh, stage.camera, rect, tap, hit.point, hit.distance);
  return { point, face: group.face, snap };
}

/** タップした場所に一番近い、見えている辺の真ん中の点 */
function pickEdgeAt(stage: Stage, clientX: number, clientY: number): Vec3 | null {
  const mesh = stage.mesh;
  if (!mesh) return null;
  const rect = stage.renderer.domElement.getBoundingClientRect();
  const tap = new THREE.Vector2(clientX - rect.left, clientY - rect.top);
  const toScreen = (v: THREE.Vector3) => {
    const p = v.clone().project(stage.camera);
    return new THREE.Vector2(((p.x + 1) / 2) * rect.width, ((1 - p.y) / 2) * rect.height);
  };
  // 指の下の立体までの距離。それより奥の辺(裏側の辺)はえらばない
  const ndc = new THREE.Vector2((tap.x / rect.width) * 2 - 1, -(tap.y / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, stage.camera);
  const body = stage.part.children.find((c) => c.name === "body");
  const hit = body ? ray.intersectObject(body, false)[0] : undefined;
  const limit = hit ? hit.distance + Math.max(1, hit.distance * 0.02) : Infinity;
  let best: { mid: Vec3; d: number } | null = null;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (const g of mesh.edgeGroups) {
    for (let i = g.start; i < g.start + g.count; i++) {
      a.fromArray(mesh.edges, i * 6);
      b.fromArray(mesh.edges, i * 6 + 3);
      const sa = toScreen(a);
      const sb = toScreen(b);
      const ab = sb.clone().sub(sa);
      const t = Math.max(0, Math.min(1, tap.clone().sub(sa).dot(ab) / (ab.lengthSq() || 1)));
      const d = sa.clone().addScaledVector(ab, t).distanceTo(tap);
      if (d > 18 || (best && d >= best.d)) continue;
      const p3 = a.clone().lerp(b, t);
      if (p3.distanceTo(stage.camera.position) > limit) continue;
      best = { mid: g.mid, d };
    }
  }
  return best?.mid ?? null;
}

function nearestEdgeGroup(mesh: BodyMesh, mid: Vec3) {
  let best: { g: BodyMesh["edgeGroups"][number]; d: number } | null = null;
  for (const g of mesh.edgeGroups) {
    const d = Math.hypot(g.mid[0] - mid[0], g.mid[1] - mid[1], g.mid[2] - mid[2]);
    if (d < 1.5 && (!best || d < best.d)) best = { g, d };
  }
  return best?.g ?? null;
}

/** 点 p をふくむ面の三角形の範囲(平らな面の上の点を、三角形の中にあるかで探す) */
export function faceGroupAt(mesh: BodyMesh, p: Vec3): BodyMesh["faceGroups"][number] | null {
  const v = mesh.vertices;
  const P = new THREE.Vector3(...p);
  const tri = new THREE.Triangle();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (const g of mesh.faceGroups) {
    if (!mesh.faces[g.face]?.planar) continue;
    for (let i = g.start; i < g.start + g.count; i += 3) {
      a.fromArray(v, mesh.triangles[i] * 3);
      b.fromArray(v, mesh.triangles[i + 1] * 3);
      c.fromArray(v, mesh.triangles[i + 2] * 3);
      tri.set(a, b, c);
      tri.closestPointToPoint(P, q);
      if (q.distanceTo(P) < 1e-3) return g;
    }
  }
  return null;
}

/** 選べそうな面を明るく塗る */
function highlightFace(stage: Stage, face: number | null, ok: boolean) {
  clear(stage.highlight);
  const mesh = stage.mesh;
  if (face != null && mesh) {
    const g = mesh.faceGroups.find((x) => x.face === face);
    if (g) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(mesh.vertices, 3));
      geom.setIndex(new THREE.BufferAttribute(mesh.triangles.slice(g.start, g.start + g.count), 1));
      const m = new THREE.Mesh(
        geom,
        new THREE.MeshBasicMaterial({ color: ok ? C.pick : C.pickNg, transparent: true, opacity: 0.6, depthTest: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      stage.highlight.add(m);
    }
  }
  stage.render();
}

/**
 * パネルにかくれている所をよけるように、カメラの中心をずらす(2026-11-10 追加)。
 * 左にパネルがあれば右へ、下にパネルがあれば上へ、かくれた はばの半分だけずらす。
 */
function applyCover(stage: Stage) {
  const { left, bottom } = stage.cover;
  const el = stage.renderer.domElement;
  const w = el.clientWidth || 1;
  const h = el.clientHeight || 1;
  if (left > 0 || bottom > 0) stage.camera.setViewOffset(w, h, -left / 2, bottom / 2, w, h);
  else stage.camera.clearViewOffset();
  stage.camera.updateProjectionMatrix();
}

/**
 * 半径 r の球(立体を包む球)が、パネルにかくれていない所に入りきるカメラの距離。
 * 縦と横のうち、せまいほうに合わせる(縦向きの画面で横にはみ出さないように)。
 */
function fitDistance(stage: Stage, r: number): number {
  const el = stage.renderer.domElement;
  const w = el.clientWidth || 1;
  const h = el.clientHeight || 1;
  const { left, bottom } = stage.cover;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(stage.camera.fov / 2));
  // 見えている所の、半分の高さ・半分のはば(距離 1 のとき)
  const tanV = (tanHalf * Math.max(h - bottom, h * 0.3)) / h;
  const tanH = (tanHalf * Math.max(w - left, w * 0.3)) / h;
  const margin = 1.1;
  return (r / Math.sin(Math.atan(Math.min(tanV, tanH)))) * margin;
}

function setView(stage: Stage, dir: Vec3) {
  const box = new THREE.Box3().setFromObject(stage.part);
  // 立体がないときは、3まいの基準の面(上の面・正面・右の面)が全部入るようにする。
  // (前は高さを 1/3 にしていて、横長の画面では正面と右の面の上がはみ出し、「右の面」の名前が見えなかった。2026-12-22)
  if (box.isEmpty()) box.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(PLANE_SIZE, PLANE_SIZE, PLANE_SIZE));
  const center = box.getCenter(new THREE.Vector3());
  const size = Math.max(box.getSize(new THREE.Vector3()).length(), 20);
  const d = new THREE.Vector3(...dir).normalize();
  // 真上・真下から見るときは、少しだけ手前(-Y)に寄せて画面の上を +Y にする(回転の軸が乱れないように)
  if (Math.abs(d.z) > 0.999) d.set(0, -0.002, Math.sign(d.z)).normalize();
  stage.camera.position.copy(center).addScaledVector(d, fitDistance(stage, size / 2));
  stage.controls.target.copy(center);
  stage.controls.update();
  stage.render();
}

function fitView(stage: Stage) {
  const dir = stage.camera.position.clone().sub(stage.controls.target).normalize();
  setView(stage, [dir.x, dir.y, dir.z]);
}
