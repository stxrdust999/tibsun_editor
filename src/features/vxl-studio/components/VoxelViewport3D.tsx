import { RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useTranslation } from '../../../i18n';
import type {
  HvaMatrix3x4,
  RgbTuple,
  VxlSectionMetaDto,
} from '../../../types/ipc';
import {
  computeTsNormalLighting,
  expandSymmetryCoordinates,
  resolveVoxelRgb,
  voxelKey,
} from '../utils/tsNormals';
import type { VoxelCellData, VoxelTool } from '../utils/tsNormals';

/** Props for the interactive Three.js WebGL 3D voxel viewport. */
export interface VoxelViewport3DProps {
  sections: readonly VxlSectionMetaDto[];
  sectionVoxels: ReadonlyMap<number, VoxelCellData[]>;
  activeSectionIndex: number;
  hiddenSections: ReadonlySet<number>;
  hvaMatrices: readonly HvaMatrix3x4[] | null;
  paletteColors: readonly RgbTuple[];
  remapColor: RgbTuple | null;
  activeTool: VoxelTool;
  selectedColorIndex: number;
  showGrid: boolean;
  symmetryX: boolean;
  symmetryY: boolean;
  onAddVoxels: (coords: Array<[number, number, number]>) => void;
  onRemoveVoxels: (coords: Array<[number, number, number]>) => void;
  onPaintVoxels: (coords: Array<[number, number, number]>) => void;
  onPickColor: (colorIndex: number) => void;
}

interface SectionRenderEntry {
  group: THREE.Group;
  mesh: THREE.InstancedMesh | null;
  voxels: VoxelCellData[];
  instanceIndexByKey: Map<number, number>;
}

interface HoverTarget {
  sectionIndex: number;
  coords: Array<[number, number, number]>;
  primaryCoord: [number, number, number];
  pickedColor: number | null;
}

/** Default Westwood Tiberian Sun voxel scale (`1 / 12`) when section 0 reports a zero scale. */
const DEFAULT_VXL_SCALE = 1 / 12;

/** Converts an optional 3x4 HVA or VXL tailer transform matrix into a Three.js 4x4 affine matrix. */
function buildHvaMatrix4(hvaMatrix: HvaMatrix3x4 | undefined): THREE.Matrix4 {
  const matrix = new THREE.Matrix4();
  if (!hvaMatrix) return matrix;
  matrix.set(
    hvaMatrix[0][0], hvaMatrix[0][1], hvaMatrix[0][2], hvaMatrix[0][3],
    hvaMatrix[1][0], hvaMatrix[1][1], hvaMatrix[1][2], hvaMatrix[1][3],
    hvaMatrix[2][0], hvaMatrix[2][1], hvaMatrix[2][2], hvaMatrix[2][3],
    0, 0, 0, 1,
  );
  return matrix;
}

/**
 * Composes the full Westwood section matrix mapping local voxel grid coordinates `[0..cx, 0..cy, 0..cz]`
 * into `[minBounds, maxBounds]` and applying either the active HVA frame (with translation scaled by
 * section 0's `scale`) or the section tailer's fallback `transform`.
 */
function buildSectionMatrix4(
  section: VxlSectionMetaDto | undefined,
  hvaMatrix: HvaMatrix3x4 | undefined,
  firstSectionScale: number,
): THREE.Matrix4 {
  if (!section) return buildHvaMatrix4(hvaMatrix);

  const matrix = buildHvaMatrix4(hvaMatrix ?? section.transform);
  if (hvaMatrix) {
    matrix.elements[12] *= firstSectionScale;
    matrix.elements[13] *= firstSectionScale;
    matrix.elements[14] *= firstSectionScale;
  }

  const [minX, minY, minZ] = section.minBounds;
  const [maxX, maxY, maxZ] = section.maxBounds;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const spanZ = maxZ - minZ;

  /** Guards degenerate bounds axes against producing a singular matrix during raycast inversion. */
  const scaleX = Math.abs(spanX) <= 1e-6 ? 1 : spanX / Math.max(1, section.cx);
  const scaleY = Math.abs(spanY) <= 1e-6 ? 1 : spanY / Math.max(1, section.cy);
  const scaleZ = Math.abs(spanZ) <= 1e-6 ? 1 : spanZ / Math.max(1, section.cz);

  const boundsTranslation = new THREE.Matrix4().makeTranslation(minX, minY, minZ);
  const boundsScale = new THREE.Matrix4().makeScale(scaleX, scaleY, scaleZ);
  return matrix.multiply(boundsTranslation).multiply(boundsScale);
}

/** Applies the composed section/HVA transform directly to a Three.js Object3D or resets it to identity. */
function applySectionTransform(
  object: THREE.Object3D,
  section: VxlSectionMetaDto | undefined,
  hvaMatrix: HvaMatrix3x4 | undefined,
  firstSectionScale: number,
): void {
  if (!section && !hvaMatrix) {
    object.matrixAutoUpdate = true;
    object.position.set(0, 0, 0);
    object.rotation.set(0, 0, 0);
    object.scale.set(1, 1, 1);
    object.updateMatrix();
    object.updateMatrixWorld(true);
    return;
  }

  object.matrixAutoUpdate = false;
  object.matrix.copy(buildSectionMatrix4(section, hvaMatrix, firstSectionScale));
  object.matrixWorldNeedsUpdate = true;
  object.updateMatrixWorld(true);
}

/** Disposes all GPU geometries and materials owned by an Object3D subtree. */
function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (node instanceof THREE.Mesh || node instanceof THREE.LineSegments) {
      node.geometry.dispose();
      if (Array.isArray(node.material)) {
        for (const material of node.material) material.dispose();
      } else {
        node.material.dispose();
      }
    }
  });
}

/**
 * Builds the 3D pixelated foundation grid at `z = 0` matching the active section's `cx x cy` bounds.
 * Each 1x1 grid cell corresponds 1:1 to a voxel column `(x, y, 0)`, with 4-cell major subdivisions,
 * an amber boundary perimeter, and X/Y/Z axis guides.
 */
function buildFoundationGridGroup(cx: number, cy: number, cz: number): THREE.Group {
  const group = new THREE.Group();
  const safeCx = Math.max(1, cx);
  const safeCy = Math.max(1, cy);
  const safeCz = Math.max(1, cz);

  /** Subtle translucent base plate so the foundation reads clearly against the dark viewport. */
  const plateGeometry = new THREE.PlaneGeometry(safeCx, safeCy);
  const plateMaterial = new THREE.MeshBasicMaterial({
    color: 0x0f131a,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const plateMesh = new THREE.Mesh(plateGeometry, plateMaterial);
  plateMesh.position.set(safeCx / 2, safeCy / 2, -0.02);
  group.add(plateMesh);

  const minorVertices: number[] = [];
  const majorVertices: number[] = [];

  for (let x = 1; x < safeCx; x += 1) {
    const target = x % 4 === 0 ? majorVertices : minorVertices;
    target.push(x, 0, 0.005, x, safeCy, 0.005);
  }
  for (let y = 1; y < safeCy; y += 1) {
    const target = y % 4 === 0 ? majorVertices : minorVertices;
    target.push(0, y, 0.005, safeCx, y, 0.005);
  }

  if (minorVertices.length > 0) {
    const minorGeometry = new THREE.BufferGeometry();
    minorGeometry.setAttribute('position', new THREE.Float32BufferAttribute(minorVertices, 3));
    const minorMaterial = new THREE.LineBasicMaterial({
      color: 0x2a3140,
      transparent: true,
      opacity: 0.75,
    });
    group.add(new THREE.LineSegments(minorGeometry, minorMaterial));
  }

  if (majorVertices.length > 0) {
    const majorGeometry = new THREE.BufferGeometry();
    majorGeometry.setAttribute('position', new THREE.Float32BufferAttribute(majorVertices, 3));
    const majorMaterial = new THREE.LineBasicMaterial({
      color: 0x475569,
      transparent: true,
      opacity: 0.9,
    });
    group.add(new THREE.LineSegments(majorGeometry, majorMaterial));
  }

  /** Amber outer perimeter marking exact section construction bounds `[0..cx] x [0..cy]`. */
  const borderGeometry = new THREE.BufferGeometry();
  borderGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0.015, safeCx, 0, 0.015,
        safeCx, 0, 0.015, safeCx, safeCy, 0.015,
        safeCx, safeCy, 0.015, 0, safeCy, 0.015,
        0, safeCy, 0.015, 0, 0, 0.015,
      ],
      3,
    ),
  );
  const borderMaterial = new THREE.LineBasicMaterial({ color: 0xf59e0b });
  group.add(new THREE.LineSegments(borderGeometry, borderMaterial));

  /** Color-coded origin axes: X (red), Y (green), Z (blue). */
  const xAxisGeometry = new THREE.BufferGeometry();
  xAxisGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0.03, safeCx + 2, 0, 0.03], 3),
  );
  group.add(new THREE.LineSegments(xAxisGeometry, new THREE.LineBasicMaterial({ color: 0xef4444 })));

  const yAxisGeometry = new THREE.BufferGeometry();
  yAxisGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0.03, 0, safeCy + 2, 0.03], 3),
  );
  group.add(new THREE.LineSegments(yAxisGeometry, new THREE.LineBasicMaterial({ color: 0x22c55e })));

  const zAxisGeometry = new THREE.BufferGeometry();
  zAxisGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, Math.max(4, Math.min(safeCz, 14))], 3),
  );
  group.add(new THREE.LineSegments(zAxisGeometry, new THREE.LineBasicMaterial({ color: 0x3b82f6 })));

  return group;
}

/**
 * Interactive WebGL Three.js 3D viewport for Voxel Studio.
 * - Renders all visible VXL sections via `THREE.InstancedMesh` with 36-normal TS lighting and faction remap.
 * - Supports direct Minecraft-style face-normal stacking over a pixelated `z = 0` foundation grid,
 *   red wireframe removal, color painting, eyedropper sampling, X/Y symmetry, and `.hva` matrix animation.
 */
export function VoxelViewport3D({
  sections,
  sectionVoxels,
  activeSectionIndex,
  hiddenSections,
  hvaMatrices,
  paletteColors,
  remapColor,
  activeTool,
  selectedColorIndex,
  showGrid,
  symmetryX,
  symmetryY,
  onAddVoxels,
  onRemoveVoxels,
  onPaintVoxels,
  onPickColor,
}: VoxelViewport3DProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredCoord, setHoveredCoord] = useState<[number, number, number] | null>(null);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

  const voxelRootRef = useRef<THREE.Group | null>(null);
  const foundationRootRef = useRef<THREE.Group | null>(null);
  const gridRootRef = useRef<THREE.Group | null>(null);
  const groundPlaneRef = useRef<THREE.Mesh | null>(null);
  const hoverRootRef = useRef<THREE.Group | null>(null);
  const hoveredSectionIndexRef = useRef<number | null>(null);
  const sectionEntriesRef = useRef<Map<number, SectionRenderEntry>>(new Map());

  const ghostMeshesRef = useRef<THREE.Mesh[]>([]);
  const highlightWireframesRef = useRef<THREE.LineSegments[]>([]);
  const hasFramedInitialCameraRef = useRef(false);
  const hasFramedHvaCameraRef = useRef(false);
  const isPaintingDragRef = useRef(false);
  const paintedCoordsMapRef = useRef<Map<number, [number, number, number]>>(new Map());

  /** Latest reactive props mirrored into a ref so DOM pointer handlers never read stale state. */
  const latestPropsRef = useRef({
    sections,
    activeSectionIndex,
    hiddenSections,
    hvaMatrices,
    activeTool,
    selectedColorIndex,
    symmetryX,
    symmetryY,
    paletteColors,
    remapColor,
    onAddVoxels,
    onRemoveVoxels,
    onPaintVoxels,
    onPickColor,
  });
  latestPropsRef.current = {
    sections,
    activeSectionIndex,
    hiddenSections,
    hvaMatrices,
    activeTool,
    selectedColorIndex,
    symmetryX,
    symmetryY,
    paletteColors,
    remapColor,
    onAddVoxels,
    onRemoveVoxels,
    onPaintVoxels,
    onPickColor,
  };

  /** Frames the orbital camera at an isometric angle centered on the transformed active section bounds. */
  const resetCameraToSection = useCallback((section: VxlSectionMetaDto | undefined): void => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    const rawCx = section?.cx ?? 16;
    const rawCy = section?.cy ?? 16;
    const rawCz = section?.cz ?? 16;
    const maxSpan = Math.max(8, rawCx, rawCy, rawCz);
    const distance = maxSpan * 1.65;

    const firstSectionScale = latestPropsRef.current.sections[0]?.scale || DEFAULT_VXL_SCALE;
    const activeMatrix = buildSectionMatrix4(
      section,
      section ? latestPropsRef.current.hvaMatrices?.[section.index] : undefined,
      firstSectionScale,
    );
    const sectionCenter = new THREE.Vector3(
      rawCx / 2,
      rawCy / 2,
      Math.min(rawCz / 3, maxSpan / 4),
    ).applyMatrix4(activeMatrix);

    controls.target.copy(sectionCenter);
    camera.position.set(
      sectionCenter.x + distance * 0.78,
      sectionCenter.y - distance * 0.78,
      sectionCenter.z + Math.max(8, rawCz * 0.35 + distance * 0.58),
    );
    controls.update();
  }, []);

  /** Hides all ghost placement previews and wireframe selection outlines. */
  const clearHoverIndicators = useCallback((): void => {
    hoveredSectionIndexRef.current = null;
    for (const ghost of ghostMeshesRef.current) ghost.visible = false;
    for (const wireframe of highlightWireframesRef.current) wireframe.visible = false;
  }, []);

  /** Computes the exact voxel target under client pointer coordinates via Three.js Raycaster. */
  const resolveHoverTarget = useCallback(
    (clientX: number, clientY: number): HoverTarget | null => {
      const renderer = rendererRef.current;
      const camera = cameraRef.current;
      if (!renderer || !camera) return null;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

      const props = latestPropsRef.current;
      const activeSection =
        props.sections.find((section) => section.index === props.activeSectionIndex) ??
        props.sections[0];
      if (!activeSection) return null;

      const activeEntry = sectionEntriesRef.current.get(activeSection.index);

      if (props.activeTool === 'eyedropper') {
        const meshes: THREE.InstancedMesh[] = [];
        const meshToSection = new Map<
          THREE.InstancedMesh,
          { sectionIndex: number; voxels: VoxelCellData[] }
        >();
        for (const [sectionIndex, entry] of sectionEntriesRef.current.entries()) {
          if (entry.mesh && entry.group.visible) {
            meshes.push(entry.mesh);
            meshToSection.set(entry.mesh, { sectionIndex, voxels: entry.voxels });
          }
        }
        const hits = raycaster.intersectObjects(meshes, false);
        const firstHit = hits[0];
        if (!firstHit || firstHit.instanceId === undefined) return null;

        const hitMesh = firstHit.object as THREE.InstancedMesh;
        const hitSection = meshToSection.get(hitMesh);
        const voxel = hitSection?.voxels[firstHit.instanceId];
        if (!hitSection || !voxel) return null;

        return {
          sectionIndex: hitSection.sectionIndex,
          coords: [[voxel.x, voxel.y, voxel.z]],
          primaryCoord: [voxel.x, voxel.y, voxel.z],
          pickedColor: voxel.color,
        };
      }

      /** Modes `remove` and `paint` operate directly on existing voxels of the active section. */
      if (props.activeTool === 'remove' || props.activeTool === 'paint') {
        if (!activeEntry?.mesh || !activeEntry.group.visible) return null;
        const hits = raycaster.intersectObject(activeEntry.mesh, false);
        const firstHit = hits[0];
        if (!firstHit || firstHit.instanceId === undefined) return null;

        const voxel = activeEntry.voxels[firstHit.instanceId];
        if (!voxel) return null;

        const coords = expandSymmetryCoordinates(
          voxel.x,
          voxel.y,
          voxel.z,
          activeSection.cx,
          activeSection.cy,
          activeSection.cz,
          props.symmetryX,
          props.symmetryY,
        );
        if (coords.length === 0) return null;

        return {
          sectionIndex: activeSection.index,
          coords,
          primaryCoord: [voxel.x, voxel.y, voxel.z],
          pickedColor: voxel.color,
        };
      }

      /** Mode `add`: raycast against active voxels first to stack onto the hit face normal. */
      if (activeEntry?.mesh && activeEntry.group.visible) {
        const voxelHits = raycaster.intersectObject(activeEntry.mesh, false);
        const firstHit = voxelHits[0];
        if (firstHit && firstHit.instanceId !== undefined && firstHit.face) {
          const hitVoxel = activeEntry.voxels[firstHit.instanceId];
          if (hitVoxel) {
            const normal = firstHit.face.normal;
            const nextX = hitVoxel.x + Math.round(normal.x);
            const nextY = hitVoxel.y + Math.round(normal.y);
            const nextZ = hitVoxel.z + Math.round(normal.z);

            const coords = expandSymmetryCoordinates(
              nextX,
              nextY,
              nextZ,
              activeSection.cx,
              activeSection.cy,
              activeSection.cz,
              props.symmetryX,
              props.symmetryY,
            );
            if (coords.length > 0) {
              return {
                sectionIndex: activeSection.index,
                coords,
                primaryCoord: [nextX, nextY, nextZ],
                pickedColor: null,
              };
            }
          }
        }
      }

      /** Fallback for mode `add`: raycast onto the transformed `z = 0` foundation grid plane. */
      const groundPlane = groundPlaneRef.current;
      const foundationRoot = foundationRootRef.current;
      if (!groundPlane || !foundationRoot) return null;

      foundationRoot.updateMatrixWorld(true);
      const groundHits = raycaster.intersectObject(groundPlane, false);
      const groundHit = groundHits[0];
      if (!groundHit) return null;

      /** Transforms the world-space intersection point back into active section local voxel space. */
      const localPoint = groundHit.point.clone();
      const determinant = foundationRoot.matrixWorld.determinant();
      if (Math.abs(determinant) > 1e-8) {
        const inverseMatrix = foundationRoot.matrixWorld.clone().invert();
        localPoint.applyMatrix4(inverseMatrix);
      }

      const cellX = Math.floor(localPoint.x);
      const cellY = Math.floor(localPoint.y);
      const coords = expandSymmetryCoordinates(
        cellX,
        cellY,
        0,
        activeSection.cx,
        activeSection.cy,
        activeSection.cz,
        props.symmetryX,
        props.symmetryY,
      );
      if (coords.length === 0) return null;

      return {
        sectionIndex: activeSection.index,
        coords,
        primaryCoord: [cellX, cellY, 0],
        pickedColor: null,
      };
    },
    [],
  );

  /** Updates ghost preview cubes or wireframe highlights to match the current hover target. */
  const updateHoverVisuals = useCallback(
    (target: HoverTarget | null): void => {
      clearHoverIndicators();
      if (!target) {
        setHoveredCoord(null);
        return;
      }

      setHoveredCoord(target.primaryCoord);
      hoveredSectionIndexRef.current = target.sectionIndex;
      const props = latestPropsRef.current;

      if (hoverRootRef.current) {
        const targetSection = props.sections.find(
          (section) => section.index === target.sectionIndex,
        );
        const firstSectionScale = props.sections[0]?.scale || DEFAULT_VXL_SCALE;
        applySectionTransform(
          hoverRootRef.current,
          targetSection,
          props.hvaMatrices?.[target.sectionIndex],
          firstSectionScale,
        );
      }

      if (props.activeTool === 'add') {
        const previewRgb = resolveVoxelRgb(
          props.selectedColorIndex,
          props.paletteColors,
          props.remapColor,
        );
        const ghostColor = new THREE.Color().setRGB(
          previewRgb[0] / 255,
          previewRgb[1] / 255,
          previewRgb[2] / 255,
          THREE.SRGBColorSpace,
        );

        target.coords.forEach(([x, y, z], index) => {
          const ghost = ghostMeshesRef.current[index];
          if (!ghost) return;
          ghost.position.set(x + 0.5, y + 0.5, z + 0.5);
          const material = ghost.material as THREE.MeshBasicMaterial;
          material.color.copy(ghostColor);
          ghost.visible = true;
        });
        return;
      }

      const highlightHex =
        props.activeTool === 'remove'
          ? 0xef4444
          : props.activeTool === 'eyedropper'
            ? 0x38bdf8
            : 0xf59e0b;

      target.coords.forEach(([x, y, z], index) => {
        const wireframe = highlightWireframesRef.current[index];
        if (!wireframe) return;
        wireframe.position.set(x + 0.5, y + 0.5, z + 0.5);
        const material = wireframe.material as THREE.LineBasicMaterial;
        material.color.setHex(highlightHex);
        wireframe.visible = true;
      });
    },
    [clearHoverIndicators],
  );

  /**
   * Accumulates target voxel coordinates into the active paint stroke and updates matching
   * `InstancedMesh` colors immediately for 60fps visual feedback before the IPC commit on pointer up.
   */
  const applyPaintTargetToStroke = useCallback((target: HoverTarget | null): void => {
    if (!target) return;

    const props = latestPropsRef.current;
    const targetEntry = sectionEntriesRef.current.get(target.sectionIndex);
    const shouldPreviewColor = props.selectedColorIndex !== 0 && Boolean(targetEntry?.mesh);
    const previewRgb = shouldPreviewColor
      ? resolveVoxelRgb(props.selectedColorIndex, props.paletteColors, props.remapColor)
      : null;
    const previewColor = previewRgb ? new THREE.Color() : null;
    let didUpdateInstanceColor = false;

    for (const [voxelX, voxelY, voxelZ] of target.coords) {
      const key = voxelKey(voxelX, voxelY, voxelZ);
      if (paintedCoordsMapRef.current.has(key)) continue;

      paintedCoordsMapRef.current.set(key, [voxelX, voxelY, voxelZ]);

      if (previewRgb && previewColor && targetEntry?.mesh) {
        const instanceId = targetEntry.instanceIndexByKey.get(key);
        if (instanceId === undefined) continue;

        const voxel = targetEntry.voxels[instanceId];
        if (!voxel) continue;

        const shade = computeTsNormalLighting(voxel.normal);
        previewColor.setRGB(
          Math.min(1, (previewRgb[0] / 255) * shade),
          Math.min(1, (previewRgb[1] / 255) * shade),
          Math.min(1, (previewRgb[2] / 255) * shade),
          THREE.SRGBColorSpace,
        );
        targetEntry.mesh.setColorAt(instanceId, previewColor);
        didUpdateInstanceColor = true;
      }
    }

    if (didUpdateInstanceColor && targetEntry?.mesh?.instanceColor)
      targetEntry.mesh.instanceColor.needsUpdate = true;
  }, []);

  /** Finalizes an active paint drag stroke and commits all deduplicated coordinates in a single batch. */
  const finishPaintStroke = useCallback((): void => {
    if (!isPaintingDragRef.current) return;

    isPaintingDragRef.current = false;
    const paintedCoords = Array.from(paintedCoordsMapRef.current.values());
    paintedCoordsMapRef.current.clear();

    if (paintedCoords.length > 0) latestPropsRef.current.onPaintVoxels(paintedCoords);
  }, []);

  /** Initializes Three.js scene, Z-up camera, OrbitControls, lights, hover pools, and animation loop. */
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090b10);
    sceneRef.current = scene;

    const initialWidth = Math.max(1, container.clientWidth);
    const initialHeight = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(42, initialWidth / initialHeight, 0.1, 1000);
    /** Aligns Three.js world up-axis with Westwood VXL Z-up coordinates. */
    camera.up.set(0, 0, 1);
    camera.position.set(28, -28, 22);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initialWidth, initialHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    controls.minDistance = 4;
    controls.maxDistance = 320;
    /** Reserves left-click exclusively for 3D voxel editing tools; right/middle orbit, Shift+drag pans. */
    controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.ROTATE,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    controlsRef.current = controls;

    /** Calibrated studio lighting compensating Three.js MeshLambertMaterial 1/pi attenuation alongside 36-normal TS shading. */
    scene.add(new THREE.AmbientLight(0xffffff, 2.35));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
    keyLight.position.set(-40, -50, 80);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.5);
    fillLight.position.set(45, 35, 30);
    scene.add(fillLight);

    const voxelRoot = new THREE.Group();
    scene.add(voxelRoot);
    voxelRootRef.current = voxelRoot;

    /** Shared parent for the visual foundation grid and invisible `z = 0` raycast plane so both track the active section's HVA matrix. */
    const foundationRoot = new THREE.Group();
    scene.add(foundationRoot);
    foundationRootRef.current = foundationRoot;

    const gridRoot = new THREE.Group();
    foundationRoot.add(gridRoot);
    gridRootRef.current = gridRoot;

    /** Invisible raycast plane at `z = 0` enabling Minecraft-style building on an empty foundation. */
    const groundGeometry = new THREE.PlaneGeometry(16, 16);
    const groundMaterial = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
    });
    const groundPlane = new THREE.Mesh(groundGeometry, groundMaterial);
    groundPlane.position.set(8, 8, 0);
    foundationRoot.add(groundPlane);
    groundPlaneRef.current = groundPlane;

    /** Parent group for hover preview cubes and selection wireframes, aligned to the hovered section's HVA matrix. */
    const hoverRoot = new THREE.Group();
    scene.add(hoverRoot);
    hoverRootRef.current = hoverRoot;

    /** Preallocates up to 4 ghost cubes and 4 wireframe boxes (base + X/Y/XY symmetry mirrors). */
    const ghostGeometry = new THREE.BoxGeometry(1.01, 1.01, 1.01);
    const wireframeEdgesGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.05, 1.05, 1.05));
    const ghosts: THREE.Mesh[] = [];
    const wireframes: THREE.LineSegments[] = [];

    for (let slot = 0; slot < 4; slot += 1) {
      const ghostMaterial = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      const ghostMesh = new THREE.Mesh(ghostGeometry, ghostMaterial);
      ghostMesh.visible = false;
      hoverRoot.add(ghostMesh);
      ghosts.push(ghostMesh);

      const wireframeMaterial = new THREE.LineBasicMaterial({ color: 0xef4444 });
      const wireframe = new THREE.LineSegments(wireframeEdgesGeometry, wireframeMaterial);
      wireframe.visible = false;
      hoverRoot.add(wireframe);
      wireframes.push(wireframe);
    }
    ghostMeshesRef.current = ghosts;
    highlightWireframesRef.current = wireframes;

    const handleShiftToggle = (event: KeyboardEvent): void => {
      if (event.key !== 'Shift') return;
      const panMode = event.type === 'keydown';
      controls.mouseButtons.RIGHT = panMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      controls.mouseButtons.MIDDLE = panMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    };
    window.addEventListener('keydown', handleShiftToggle);
    window.addEventListener('keyup', handleShiftToggle);

    const handlePointerMove = (event: PointerEvent): void => {
      if (isPaintingDragRef.current) {
        if ((event.buttons & 1) === 0 || latestPropsRef.current.activeTool !== 'paint') {
          finishPaintStroke();
          return;
        }
        const target = resolveHoverTarget(event.clientX, event.clientY);
        updateHoverVisuals(target);
        applyPaintTargetToStroke(target);
        return;
      }

      if (event.buttons !== 0) {
        clearHoverIndicators();
        return;
      }
      const target = resolveHoverTarget(event.clientX, event.clientY);
      updateHoverVisuals(target);
    };

    const handlePointerLeave = (): void => {
      clearHoverIndicators();
      setHoveredCoord(null);
    };

    const handlePointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return;
      const props = latestPropsRef.current;
      const target = resolveHoverTarget(event.clientX, event.clientY);

      if (props.activeTool === 'paint') {
        isPaintingDragRef.current = true;
        paintedCoordsMapRef.current.clear();
        applyPaintTargetToStroke(target);
        updateHoverVisuals(target);
        return;
      }

      if (!target) return;

      if (props.activeTool === 'add') props.onAddVoxels(target.coords);
      else if (props.activeTool === 'remove') props.onRemoveVoxels(target.coords);
      else if (props.activeTool === 'eyedropper' && target.pickedColor !== null)
        props.onPickColor(target.pickedColor);
    };

    const handleContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };

    const domElement = renderer.domElement;
    domElement.addEventListener('pointermove', handlePointerMove);
    domElement.addEventListener('pointerleave', handlePointerLeave);
    domElement.addEventListener('pointerdown', handlePointerDown);
    domElement.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('pointerup', finishPaintStroke);
    window.addEventListener('pointercancel', finishPaintStroke);
    window.addEventListener('blur', finishPaintStroke);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const width = Math.max(1, Math.floor(entry.contentRect.width));
      const height = Math.max(1, Math.floor(entry.contentRect.height));
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resizeObserver.observe(container);

    let animationFrameId = 0;
    const renderLoop = (): void => {
      animationFrameId = window.requestAnimationFrame(renderLoop);
      controls.update();
      renderer.render(scene, camera);
    };
    renderLoop();

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', handleShiftToggle);
      window.removeEventListener('keyup', handleShiftToggle);
      window.removeEventListener('pointerup', finishPaintStroke);
      window.removeEventListener('pointercancel', finishPaintStroke);
      window.removeEventListener('blur', finishPaintStroke);
      domElement.removeEventListener('pointermove', handlePointerMove);
      domElement.removeEventListener('pointerleave', handlePointerLeave);
      domElement.removeEventListener('pointerdown', handlePointerDown);
      domElement.removeEventListener('contextmenu', handleContextMenu);

      isPaintingDragRef.current = false;
      paintedCoordsMapRef.current.clear();

      controls.dispose();
      ghostGeometry.dispose();
      wireframeEdgesGeometry.dispose();
      for (const ghost of ghosts) (ghost.material as THREE.Material).dispose();
      for (const wireframe of wireframes) (wireframe.material as THREE.Material).dispose();
      groundPlane.geometry.dispose();
      groundMaterial.dispose();
      disposeObjectTree(voxelRoot);
      disposeObjectTree(gridRoot);
      renderer.dispose();

      if (domElement.parentNode === container) container.removeChild(domElement);
      sectionEntriesRef.current.clear();
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      rendererRef.current = null;
      voxelRootRef.current = null;
      foundationRootRef.current = null;
      gridRootRef.current = null;
      groundPlaneRef.current = null;
      hoverRootRef.current = null;
      hoveredSectionIndexRef.current = null;
    };
  }, [
    applyPaintTargetToStroke,
    clearHoverIndicators,
    finishPaintStroke,
    resolveHoverTarget,
    updateHoverVisuals,
  ]);

  /** Finalizes any active paint stroke immediately if the user switches away from the paint tool. */
  useEffect(() => {
    if (activeTool !== 'paint') finishPaintStroke();
  }, [activeTool, finishPaintStroke]);

  /** Rebuilds the `z = 0` foundation grid and invisible ground plane whenever active section bounds change. */
  useEffect(() => {
    const gridRoot = gridRootRef.current;
    const groundPlane = groundPlaneRef.current;
    if (!gridRoot || !groundPlane) return;

    while (gridRoot.children.length > 0) {
      const child = gridRoot.children[0];
      gridRoot.remove(child);
      disposeObjectTree(child);
    }

    const activeSection =
      sections.find((section) => section.index === activeSectionIndex) ?? sections[0];
    const cx = Math.max(1, activeSection?.cx ?? 16);
    const cy = Math.max(1, activeSection?.cy ?? 16);
    const cz = Math.max(1, activeSection?.cz ?? 16);

    groundPlane.geometry.dispose();
    groundPlane.geometry = new THREE.PlaneGeometry(cx, cy);
    groundPlane.position.set(cx / 2, cy / 2, 0);

    if (showGrid) gridRoot.add(buildFoundationGridGroup(cx, cy, cz));

    if (!hasFramedInitialCameraRef.current && activeSection) {
      hasFramedInitialCameraRef.current = true;
      resetCameraToSection(activeSection);
    }
  }, [activeSectionIndex, resetCameraToSection, sections, showGrid]);

  /** Rebuilds instanced voxel meshes for all sections whenever geometry, palette, or remap changes. */
  useEffect(() => {
    const voxelRoot = voxelRootRef.current;
    if (!voxelRoot) return;

    while (voxelRoot.children.length > 0) {
      const child = voxelRoot.children[0];
      voxelRoot.remove(child);
      disposeObjectTree(child);
    }
    sectionEntriesRef.current.clear();

    const dummyMatrix = new THREE.Matrix4();
    const instanceColor = new THREE.Color();
    const firstSectionScale = sections[0]?.scale || DEFAULT_VXL_SCALE;
    const latestHiddenSections = latestPropsRef.current.hiddenSections;
    const latestHvaMatrices = latestPropsRef.current.hvaMatrices;

    for (const section of sections) {
      const sectionGroup = new THREE.Group();
      sectionGroup.visible = !latestHiddenSections.has(section.index);
      /** Applies section/HVA transform immediately on creation so no frame renders misaligned from the foundation grid. */
      applySectionTransform(
        sectionGroup,
        section,
        latestHvaMatrices?.[section.index],
        firstSectionScale,
      );

      const voxels = sectionVoxels.get(section.index) ?? [];
      const instanceIndexByKey = new Map<number, number>();

      let instancedMesh: THREE.InstancedMesh | null = null;
      if (voxels.length > 0) {
        const cubeGeometry = new THREE.BoxGeometry(1, 1, 1);
        const cubeMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff });
        instancedMesh = new THREE.InstancedMesh(cubeGeometry, cubeMaterial, voxels.length);
        instancedMesh.frustumCulled = false;

        for (let index = 0; index < voxels.length; index += 1) {
          const voxel = voxels[index];
          instanceIndexByKey.set(voxelKey(voxel.x, voxel.y, voxel.z), index);
          dummyMatrix.makeTranslation(voxel.x + 0.5, voxel.y + 0.5, voxel.z + 0.5);
          instancedMesh.setMatrixAt(index, dummyMatrix);

          const rgb = resolveVoxelRgb(voxel.color, paletteColors, remapColor);
          const shade = computeTsNormalLighting(voxel.normal);
          instanceColor.setRGB(
            Math.min(1, (rgb[0] / 255) * shade),
            Math.min(1, (rgb[1] / 255) * shade),
            Math.min(1, (rgb[2] / 255) * shade),
            THREE.SRGBColorSpace,
          );
          instancedMesh.setColorAt(index, instanceColor);
        }

        instancedMesh.instanceMatrix.needsUpdate = true;
        if (instancedMesh.instanceColor) instancedMesh.instanceColor.needsUpdate = true;
        instancedMesh.computeBoundingSphere();
        sectionGroup.add(instancedMesh);
      }

      voxelRoot.add(sectionGroup);
      sectionEntriesRef.current.set(section.index, {
        group: sectionGroup,
        mesh: instancedMesh,
        voxels,
        instanceIndexByKey,
      });
    }
  }, [paletteColors, remapColor, sectionVoxels, sections]);

  /** Toggles section group visibility without rebuilding GPU voxel geometries. */
  useEffect(() => {
    for (const [sectionIndex, entry] of sectionEntriesRef.current.entries()) {
      entry.group.visible = !hiddenSections.has(sectionIndex);
    }
  }, [hiddenSections]);

  /** Applies composed section bounds and per-frame `.hva` (or tailer fallback) transforms to all sections, foundation grid, and hover indicators. */
  useEffect(() => {
    const firstSectionScale = sections[0]?.scale || DEFAULT_VXL_SCALE;
    const sectionsByIndex = new Map<number, VxlSectionMetaDto>(
      sections.map((section) => [section.index, section]),
    );

    for (const [sectionIndex, entry] of sectionEntriesRef.current.entries()) {
      applySectionTransform(
        entry.group,
        sectionsByIndex.get(sectionIndex),
        hvaMatrices?.[sectionIndex],
        firstSectionScale,
      );
    }

    const activeSection =
      sections.find((section) => section.index === activeSectionIndex) ?? sections[0];
    const activeHvaMatrix = activeSection ? hvaMatrices?.[activeSection.index] : undefined;

    if (foundationRootRef.current)
      applySectionTransform(
        foundationRootRef.current,
        activeSection,
        activeHvaMatrix,
        firstSectionScale,
      );

    if (hoverRootRef.current) {
      const hoverSectionIndex = hoveredSectionIndexRef.current ?? activeSection?.index;
      const hoverSection =
        hoverSectionIndex !== undefined ? sectionsByIndex.get(hoverSectionIndex) : undefined;
      const hoverHvaMatrix =
        hoverSectionIndex !== undefined ? hvaMatrices?.[hoverSectionIndex] : undefined;
      applySectionTransform(
        hoverRootRef.current,
        hoverSection,
        hoverHvaMatrix,
        firstSectionScale,
      );
    }

    if (!hasFramedHvaCameraRef.current && hvaMatrices !== null && activeSection) {
      hasFramedHvaCameraRef.current = true;
      resetCameraToSection(activeSection);
    }
  }, [activeSectionIndex, hvaMatrices, resetCameraToSection, sectionVoxels, sections]);

  const activeSection =
    sections.find((section) => section.index === activeSectionIndex) ?? sections[0];

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[#090b10]">
      {/* webgl canvas container - component */}
      <div
        ref={containerRef}
        className="h-full w-full cursor-crosshair"
      />

      {/* top-left camera reset and section bounds overlay - section */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => resetCameraToSection(activeSection)}
          title={t('vxlStudio.viewport.resetCameraTitle')}
          className="pointer-events-auto flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950/85 px-2 py-1 text-[11px] text-zinc-300 backdrop-blur-xs hover:border-zinc-700 hover:text-zinc-100"
        >
          <RotateCcw className="h-3 w-3 text-amber-400" />
          <span>{t('vxlStudio.viewport.resetCamera')}</span>
        </button>

        {activeSection && (
          <span className="rounded border border-zinc-800 bg-zinc-950/80 px-2 py-1 font-mono text-[10px] text-zinc-400 backdrop-blur-xs">
            {t('vxlStudio.viewport.gridDimensions', {
              cx: activeSection.cx,
              cy: activeSection.cy,
              cz: activeSection.cz,
            })}
          </span>
        )}
      </div>

      {/* bottom HUD with cursor coordinates and navigation hint - section */}
      <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 flex items-center justify-between gap-2 text-[10px]">
        <div className="rounded border border-zinc-800/90 bg-zinc-950/80 px-2 py-1 font-mono text-zinc-300 backdrop-blur-xs">
          {hoveredCoord !== null
            ? t('vxlStudio.viewport.voxelCoords', {
                x: hoveredCoord[0],
                y: hoveredCoord[1],
                z: hoveredCoord[2],
              })
            : t('vxlStudio.viewport.hoverHint')}
        </div>

        <div className="hidden rounded border border-zinc-800/90 bg-zinc-950/80 px-2 py-1 text-zinc-400 backdrop-blur-xs md:block">
          {t('vxlStudio.viewport.controlsHint')}
        </div>
      </div>
    </div>
  );
}
