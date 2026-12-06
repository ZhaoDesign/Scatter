import {
  forwardRef,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject
} from "react";
import * as THREE from "three";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, PerspectiveCamera, TransformControls } from "@react-three/drei";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type {
  DirectorCameraData,
  DirectorCharacterData,
  DirectorModelFormat,
  DirectorPropData,
  DirectorSceneData,
  DirectorVector3
} from "../../../../shared/types";
import { useI18n } from "../../lib/i18n";
import type {
  DirectorAspectRatio,
  DirectorTransformMode,
  DirectorViewMode
} from "../../lib/directorDeskStore";
import { Button } from "../ui/button";
import { applyPosePreset, createMannequinRig } from "./rig";
import {
  registerCharacterMotion,
  unregisterCharacterMotion,
  updateMotionPlayers
} from "./motionPlayer";

/**
 * 3D 视口（ThreeViewport.tsx）。
 *
 * @react-three/fiber v9 + React 19：ref 一律用 `RefObject<T | null>`
 *（React 19 里 `MutableRefObject` 已废弃；`useRef<T>(null)` 返回的就是它）。
 * 调研 §7 的坑已规避：截图用 `preserveDrawingBuffer: true` + 拍前显式 `gl.render`；
 * 截图不进 localStorage，只以 dataUrl 回传给调用方存进节点 data。
 */

export interface DirectorViewportHandle {
  /** 截当前视口并降采样到 480px 宽的 JPEG dataUrl；失败返回 null。 */
  captureScreenshot: () => Promise<string | null>;
}

interface ThreeViewportProps {
  scene: DirectorSceneData;
  selectedObjectId: string | null;
  viewMode: DirectorViewMode;
  aspectRatio: DirectorAspectRatio;
  ruleOfThirds: boolean;
  transformMode: DirectorTransformMode;
  onSelect: (objectId: string | null) => void;
  /** live=true 走 updateNodeDataLive（拖拽中，不进撤销历史）；false 走 updateNodeData 提交。 */
  onSceneChange: (scene: DirectorSceneData, live: boolean) => void;
  onAddCharacter: () => void;
  onAddProp: (geometry: "box" | "sphere" | "cylinder") => void;
  onAddCamera: () => void;
  onDeleteSelected: () => void;
}

const CAPTURE_WIDTH = 480;
const MAX_MODEL_FILE_BYTES = 10 * 1024 * 1024;

function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read-file-failed"));
    reader.readAsDataURL(file);
  });
}

function updateObjectTransform(
  scene: DirectorSceneData,
  objectId: string,
  object: THREE.Object3D
): DirectorSceneData {
  const position: DirectorVector3 = [object.position.x, object.position.y, object.position.z];
  const rotation: DirectorVector3 = [object.rotation.x, object.rotation.y, object.rotation.z];
  const scale: DirectorVector3 = [object.scale.x, object.scale.y, object.scale.z];
  return {
    ...scene,
    characters: scene.characters.map((character) =>
      character.id === objectId ? { ...character, position, rotation, scale } : character
    ),
    props: scene.props.map((prop) =>
      prop.id === objectId ? { ...prop, position, rotation, scale } : prop
    ),
    // 机位没有 rotation 字段：朝向由 target 决定，旋转手柄只做临时预览，不持久化。
    cameras: scene.cameras.map((camera) =>
      camera.id === objectId ? { ...camera, position } : camera
    )
  };
}

/** Canvas 内部的截图执行体：拿到 gl 后把同步截图函数挂到父组件传进来的 ref 上。 */
function CaptureBridge({
  captureRef
}: {
  captureRef: RefObject<(() => string | null) | null>;
}): ReactElement | null {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    captureRef.current = () => {
      try {
        gl.render(scene, camera);
        const source = gl.domElement;
        const scale = Math.min(1, CAPTURE_WIDTH / source.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(source.width * scale));
        canvas.height = Math.max(1, Math.round(source.height * scale));
        const context = canvas.getContext("2d");
        if (!context) return null;
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/jpeg", 0.8);
      } catch {
        return null;
      }
    };
    return () => {
      captureRef.current = null;
    };
  }, [gl, scene, camera, captureRef]);

  return null;
}

/** 全景背景：有全景图时把等距贴图设为场景背景（EquirectangularReflectionMapping），
 * 替换默认纯色背景；无全景图或移除后恢复默认（background = null）。
 * 只做加法：不改现有灯光、网格、角色与机位的渲染逻辑；加载失败时保持默认背景。 */
function PanoramaBackground({ image }: { image: string | null }): ReactElement | null {
  const threeScene = useThree((state) => state.scene);
  useEffect(() => {
    if (!image) {
      threeScene.background = null;
      return;
    }
    let disposed = false;
    let texture: THREE.Texture | null = null;
    new THREE.TextureLoader().load(
      image,
      (loaded) => {
        if (disposed) {
          loaded.dispose();
          return;
        }
        loaded.mapping = THREE.EquirectangularReflectionMapping;
        loaded.colorSpace = THREE.SRGBColorSpace;
        texture = loaded;
        threeScene.background = loaded;
      },
      undefined,
      () => {
        // 加载失败：保持默认背景，不抛错、不写假背景。
      }
    );
    return () => {
      disposed = true;
      if (texture && threeScene.background === texture) threeScene.background = null;
      texture?.dispose();
    };
  }, [image, threeScene]);
  return null;
}

function DirectorCharacter({
  data,
  onSelect,
  registerObject,
  onMotionStopped
}: {
  data: DirectorCharacterData;
  onSelect: (id: string) => void;
  registerObject: (id: string) => (object: THREE.Object3D | null) => void;
  onMotionStopped: (characterId: string, position: DirectorVector3) => void;
}): ReactElement {
  // 程序化素体人偶：外层 group 承载场景变换，内层 rig.group 保留体型身高缩放。
  const rig = useMemo(
    () => createMannequinRig(data.bodyType, data.color),
    [data.bodyType, data.color]
  );
  const outerGroupRef = useRef<THREE.Group | null>(null);
  // 动作停止时复位用的姿势：读最新的 data.pose/poseAngles，不随注册闭包过期。
  const poseRef = useRef({ pose: data.pose, poseAngles: data.poseAngles });
  poseRef.current = { pose: data.pose, poseAngles: data.poseAngles };
  // onMotionStopped 用 ref 转发：回调身份变化时不重新注册（重新注册会停掉正在播的动作）。
  const motionStoppedRef = useRef(onMotionStopped);
  motionStoppedRef.current = onMotionStopped;
  useEffect(() => () => rig.dispose(), [rig]);
  useEffect(() => {
    applyPosePreset(rig, data.pose, data.poseAngles);
  }, [rig, data.pose, data.poseAngles]);
  useEffect(() => {
    const outerGroup = outerGroupRef.current;
    if (!outerGroup) return;
    registerCharacterMotion(data.id, {
      rig,
      outerGroup,
      restorePose: () => applyPosePreset(rig, poseRef.current.pose, poseRef.current.poseAngles),
      onMotionStopped: (characterId, position) => motionStoppedRef.current(characterId, position)
    });
    return () => unregisterCharacterMotion(data.id);
  }, [data.id, rig]);

  return (
    <group
      position={data.position}
      rotation={data.rotation}
      scale={data.scale}
      visible={data.visible !== false}
      ref={(group) => {
        outerGroupRef.current = group;
        registerObject(data.id)(group);
      }}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(data.id);
      }}
    >
      <primitive object={rig.group} />
    </group>
  );
}

/**
 * 动作播放驱动：挂在 Canvas 内，每帧推进所有角色的 mixer 与走/跑根运动。
 * 只改骨骼旋转与角色外层 group 的位置，不碰相机与 TransformControls，
 * 所以播放时视角切换与变换手柄都不受影响。
 */
function MotionDriver(): ReactElement | null {
  useFrame((_, delta) => {
    updateMotionPlayers(delta);
  });
  return null;
}

function ImportedModel({ url, format }: { url: string; format: DirectorModelFormat }): ReactElement {
  const loaded = useLoader(
    format === "fbx" ? FBXLoader : format === "obj" ? OBJLoader : GLTFLoader,
    url
  );
  const object = useMemo(() => {
    const raw =
      format === "glb" || format === "gltf"
        ? (loaded as { scene: THREE.Group }).scene
        : (loaded as THREE.Group);
    const cloned = raw.clone(true);
    // 归一化：最大边缩到 1.5 米，底部贴地、中心归零（storyai 的 NormalizedImportedObject 同款做法）。
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxEdge = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 1.5 / maxEdge;
    cloned.scale.setScalar(scale);
    cloned.position.set(
      (-(box.min.x + box.max.x) / 2) * scale,
      -box.min.y * scale,
      (-(box.min.z + box.max.z) / 2) * scale
    );
    const wrapper = new THREE.Group();
    wrapper.add(cloned);
    return wrapper;
  }, [loaded, format]);
  return <primitive object={object} />;
}

function DirectorProp({
  data,
  onSelect,
  registerObject
}: {
  data: DirectorPropData;
  onSelect: (id: string) => void;
  registerObject: (id: string) => (object: THREE.Object3D | null) => void;
}): ReactElement {
  const material = (
    <meshStandardMaterial color={data.color ?? "#c2c2c2"} roughness={0.7} metalness={0.05} />
  );
  return (
    <group
      position={data.position}
      rotation={data.rotation}
      scale={data.scale}
      visible={data.visible !== false}
      ref={registerObject(data.id)}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(data.id);
      }}
    >
      {data.geometry === "box" ? (
        <mesh>
          <boxGeometry args={[1, 1, 1]} />
          {material}
        </mesh>
      ) : data.geometry === "sphere" ? (
        <mesh>
          <sphereGeometry args={[0.5, 32, 24]} />
          {material}
        </mesh>
      ) : data.geometry === "cylinder" ? (
        <mesh>
          <cylinderGeometry args={[0.5, 0.5, 1, 32]} />
          {material}
        </mesh>
      ) : data.modelUrl && data.modelFormat ? (
        <ImportedModel url={data.modelUrl} format={data.modelFormat} />
      ) : null}
    </group>
  );
}

function CameraMarker({
  data,
  selected,
  onSelect,
  registerObject
}: {
  data: DirectorCameraData;
  selected: boolean;
  onSelect: (id: string) => void;
  registerObject: (id: string) => (object: THREE.Object3D | null) => void;
}): ReactElement {
  const groupRef = useRef<THREE.Group | null>(null);
  useEffect(() => {
    groupRef.current?.lookAt(new THREE.Vector3(data.target[0], data.target[1], data.target[2]));
  }, [data.target]);
  const color = selected ? "#8dadec" : "#c2c2c2";
  return (
    <group
      position={data.position}
      visible={data.visible !== false}
      ref={(group) => {
        groupRef.current = group;
        registerObject(data.id)(group);
      }}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(data.id);
      }}
    >
      <mesh>
        <boxGeometry args={[0.3, 0.2, 0.45]} />
        <meshStandardMaterial color={color} roughness={0.6} metalness={0.1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0.35]}>
        <coneGeometry args={[0.14, 0.25, 16]} />
        <meshStandardMaterial color={color} roughness={0.6} metalness={0.1} wireframe />
      </mesh>
    </group>
  );
}

function SelectionRing({ position, radius }: { position: DirectorVector3; radius: number }): ReactElement {
  return (
    <mesh position={[position[0], 0.02, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[radius * 0.85, radius, 48]} />
      <meshBasicMaterial color="#8dadec" side={THREE.DoubleSide} />
    </mesh>
  );
}

export const ThreeViewport = forwardRef<DirectorViewportHandle, ThreeViewportProps>(
  function ThreeViewport(
    {
      scene,
      selectedObjectId,
      viewMode,
      aspectRatio,
      ruleOfThirds,
      transformMode,
      onSelect,
      onSceneChange,
      onAddCharacter,
      onAddProp,
      onAddCamera,
      onDeleteSelected
    },
    ref
  ): ReactElement {
    const { t } = useI18n();
    const objectRefs = useRef(new Map<string, THREE.Object3D>());
    const captureRef = useRef<(() => string | null) | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const sceneRef = useRef(scene);
    sceneRef.current = scene;
    const [selectedObject, setSelectedObject] = useState<THREE.Object3D | null>(null);
    const [dragging, setDragging] = useState(false);
    const [capturing, setCapturing] = useState(false);
    const [importError, setImportError] = useState<string | null>(null);

    const registerObject = useCallback(
      (id: string) => (object: THREE.Object3D | null) => {
        if (object) objectRefs.current.set(id, object);
        else objectRefs.current.delete(id);
      },
      []
    );

    useEffect(() => {
      setSelectedObject(
        selectedObjectId ? (objectRefs.current.get(selectedObjectId) ?? null) : null
      );
    }, [selectedObjectId, scene]);

    const captureScreenshot = useCallback(async (): Promise<string | null> => {
      // 拍前先藏起变换手柄与机位线框（下一帧再截），拍完恢复。
      setCapturing(true);
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      try {
        return captureRef.current?.() ?? null;
      } finally {
        setCapturing(false);
      }
    }, []);

    useImperativeHandle(ref, () => ({ captureScreenshot }), [captureScreenshot]);

    const activeCamera = scene.cameras.find((camera) => camera.id === scene.activeCameraId) ?? null;
    const selectedCharacter = scene.characters.find((character) => character.id === selectedObjectId);
    const selectedProp = scene.props.find((prop) => prop.id === selectedObjectId);
    const selectedCamera = scene.cameras.find((camera) => camera.id === selectedObjectId);
    const selectedPosition = selectedCharacter?.position ?? selectedProp?.position ?? selectedCamera?.position ?? null;

    const applyTransform = useCallback(
      (live: boolean) => {
        const object = selectedObject;
        const id = selectedObjectId;
        if (!object || !id) return;
        onSceneChange(updateObjectTransform(sceneRef.current, id, object), live);
      },
      [selectedObject, selectedObjectId, onSceneChange]
    );

    // 动作停止时回写位置：只在角色因走/跑根运动真的移动过时才会被调到（见 motionPlayer），
    // 一次提交为一步撤销历史。
    const handleMotionStopped = useCallback(
      (characterId: string, position: DirectorVector3) => {
        const current = sceneRef.current;
        onSceneChange(
          {
            ...current,
            characters: current.characters.map((character) =>
              character.id === characterId ? { ...character, position } : character
            )
          },
          false
        );
      },
      [onSceneChange]
    );

    const handleModelFile = useCallback(
      async (file: File) => {
        const extension = file.name.split(".").pop()?.toLowerCase();
        if (extension !== "fbx" && extension !== "obj" && extension !== "glb" && extension !== "gltf") {
          setImportError(t("directorDesk.importUnsupported"));
          return;
        }
        if (file.size > MAX_MODEL_FILE_BYTES) {
          setImportError(t("directorDesk.importTooLarge"));
          return;
        }
        try {
          // 先真实加载一次，失败就明确报错，不把坏模型写进场景（不要做假功能）。
          const objectUrl = URL.createObjectURL(file);
          try {
            if (extension === "fbx") await new FBXLoader().loadAsync(objectUrl);
            else if (extension === "obj") await new OBJLoader().loadAsync(objectUrl);
            else await new GLTFLoader().loadAsync(objectUrl);
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
          const modelUrl = await readFileAsDataURL(file);
          const current = sceneRef.current;
          const prop: DirectorPropData = {
            id: `director-prop-${Date.now()}`,
            name: file.name,
            geometry: "imported",
            position: [0.8, 0.5, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            modelUrl,
            modelFileName: file.name,
            modelFormat: extension,
            visible: true
          };
          onSceneChange({ ...current, props: [...current.props, prop] }, false);
          onSelect(prop.id);
          setImportError(null);
        } catch {
          setImportError(t("directorDesk.importFailed"));
        }
      },
      [onSceneChange, onSelect, t]
    );

    const frameWidth =
      aspectRatio === "16:9"
        ? "min(100cqw, 177.78cqh)"
        : aspectRatio === "9:16"
          ? "min(100cqw, 56.25cqh)"
          : "min(100cqw, 100cqh)";

    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
            padding: "8px 12px",
            borderBottom: "1px solid var(--color-border-divider)",
            background: "var(--color-background-surface)"
          }}
        >
          <Button size="sm" onClick={onAddCharacter}>
            {t("directorDesk.addCharacter")}
          </Button>
          <Button size="sm" onClick={onAddCamera}>
            {t("directorDesk.addCamera")}
          </Button>
          <Button size="sm" onClick={() => onAddProp("box")}>
            {t("directorDesk.addBox")}
          </Button>
          <Button size="sm" onClick={() => onAddProp("sphere")}>
            {t("directorDesk.addSphere")}
          </Button>
          <Button size="sm" onClick={() => onAddProp("cylinder")}>
            {t("directorDesk.addCylinder")}
          </Button>
          <Button size="sm" onClick={() => fileInputRef.current?.click()}>
            {t("directorDesk.importModel")}
          </Button>
          <Button size="sm" variant="danger" disabled={!selectedObjectId} onClick={onDeleteSelected}>
            {t("directorDesk.deleteSelected")}
          </Button>
          <span style={{ fontSize: 12, color: "var(--color-text-subtle)" }}>
            {t("directorDesk.viewportToolbarHint")}
          </span>
        </div>
        <div style={{ position: "relative", flex: 1, minHeight: 0, background: "#151515" }}>
          <Canvas
            gl={{ antialias: true, preserveDrawingBuffer: true }}
            camera={{ position: [0, 1.55, 5.4], fov: 50 }}
            dpr={[1, 2]}
            onPointerMissed={() => onSelect(null)}
          >
            <ambientLight intensity={0.6} />
            <directionalLight position={[5, 8, 5]} intensity={1.2} />
            <PanoramaBackground image={scene.panoramaImage ?? null} />
            <Suspense fallback={null}>
              {/* 有全景背景时隐藏默认网格地面（全景即背景）；移除后恢复。 */}
              {!scene.panoramaImage && (
                <Grid
                  infiniteGrid
                  cellSize={0.5}
                  cellThickness={0.6}
                  cellColor="#3a3a3a"
                  sectionSize={2}
                  sectionThickness={1}
                  sectionColor="#2a4065"
                  fadeDistance={60}
                  fadeStrength={2.5}
                  position={[0, 0.001, 0]}
                />
              )}
              {scene.characters.map((character) => (
                <DirectorCharacter
                  key={character.id}
                  data={character}
                  onSelect={onSelect}
                  registerObject={registerObject}
                  onMotionStopped={handleMotionStopped}
                />
              ))}
              {scene.props.map((prop) => (
                <DirectorProp key={prop.id} data={prop} onSelect={onSelect} registerObject={registerObject} />
              ))}
              {!capturing &&
                scene.cameras.map((camera) => (
                  <CameraMarker
                    key={camera.id}
                    data={camera}
                    selected={camera.id === selectedObjectId}
                    onSelect={onSelect}
                    registerObject={registerObject}
                  />
                ))}
              {selectedPosition && !capturing && (
                <SelectionRing position={selectedPosition} radius={0.6} />
              )}
              {selectedObject && !capturing && (
                <TransformControls
                  object={selectedObject}
                  mode={transformMode}
                  onMouseDown={() => setDragging(true)}
                  onMouseUp={() => {
                    setDragging(false);
                    applyTransform(false);
                  }}
                  onObjectChange={() => applyTransform(true)}
                />
              )}
            </Suspense>
            {viewMode === "director" ? (
              <OrbitControls makeDefault target={[0, 1.05, 0]} enabled={!dragging} />
            ) : activeCamera ? (
              <PerspectiveCamera
                makeDefault
                position={activeCamera.position}
                fov={activeCamera.fov}
                onUpdate={(camera) => {
                  camera.lookAt(
                    new THREE.Vector3(
                      activeCamera.target[0],
                      activeCamera.target[1],
                      activeCamera.target[2]
                    )
                  );
                }}
              />
            ) : null}
            <CaptureBridge captureRef={captureRef} />
            <MotionDriver />
          </Canvas>
          {/* 比例框 + 九宫格（DOM 遮罩，容器查询单位按画幅比算框宽） */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              containerType: "size"
            }}
          >
            <div
              style={{
                width: frameWidth,
                aspectRatio: aspectRatio === "16:9" ? "16 / 9" : aspectRatio === "9:16" ? "9 / 16" : "1 / 1",
                border: "1px solid rgba(255, 255, 255, 0.85)",
                boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.35)",
                position: "relative"
              }}
            >
              {ruleOfThirds && (
                <>
                  <div style={{ position: "absolute", left: "33.333%", top: 0, bottom: 0, width: 1, background: "rgba(255,255,255,0.6)" }} />
                  <div style={{ position: "absolute", left: "66.667%", top: 0, bottom: 0, width: 1, background: "rgba(255,255,255,0.6)" }} />
                  <div style={{ position: "absolute", top: "33.333%", left: 0, right: 0, height: 1, background: "rgba(255,255,255,0.6)" }} />
                  <div style={{ position: "absolute", top: "66.667%", left: 0, right: 0, height: 1, background: "rgba(255,255,255,0.6)" }} />
                </>
              )}
            </div>
          </div>
        </div>
        <div style={{ display: "none" }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".fbx,.obj,.glb,.gltf"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void handleModelFile(file);
            }}
          />
        </div>
        {importError && (
          <div
            role="alert"
            style={{
              padding: "8px 12px",
              fontSize: 12,
              color: "var(--color-negative)",
              background: "var(--color-negative-subtle)",
              borderTop: "1px solid var(--color-border-divider)"
            }}
          >
            {importError}
          </div>
        )}
      </div>
    );
  }
);
