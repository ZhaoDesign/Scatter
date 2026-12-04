/**
 * Focused pure-function checks for director-desk staging checks.
 * Runs without any test framework: esbuild bundles the TS check module to a
 * temp ESM, then we assert on in-memory NOT-RUN fixtures; no UI, no Electron.
 *
 *   node scripts/test-director-checks.mjs
 */
import { build } from "esbuild";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const dir = mkdtempSync(path.join(tmpdir(), "scatter-director-checks-"));
const outfile = path.join(dir, "checks.mjs");
const entry = path.join(dir, "entry.ts");
const checksPath = path
  .join(root, "src/renderer/src/components/directorDesk/directorChecks.ts")
  .split(path.sep)
  .join("/");
const typesPath = path.join(root, "src/shared/types.ts").split(path.sep).join("/");
writeFileSync(
  entry,
  `export * from "${checksPath}";\nexport { createDefaultDirectorScene } from "${typesPath}";\n`
);
await build({
  entryPoints: [entry],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile
});
const mod = await import(`file://${outfile}`);
const { checkDirectorScene, createDefaultDirectorScene } = mod;

let passed = 0;
let failed = 0;
function check(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed += 1;
    console.log("  ok -", name);
  } else {
    failed += 1;
    console.error("FAIL -", name);
    console.error("   expected:", e);
    console.error("   actual:  ", a);
  }
}

const kinds = (issues) => issues.map((issue) => issue.kind).sort();
const objectIds = (issues) => issues.map((issue) => issue.objectId).sort();

function makeCharacter(id, name, position, extra = {}) {
  return {
    id,
    name,
    bodyType: "mannequin",
    position,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    pose: "stand",
    color: "#8dadec",
    visible: true,
    ...extra
  };
}

function makeScene({ characters = [], props = [], cameras = [] }) {
  const scene = createDefaultDirectorScene();
  return { ...scene, characters, props, cameras };
}

const defaultCamera = {
  id: "cam-1",
  name: "机位 1",
  position: [0, 1.55, 5.4],
  target: [0, 1.05, 0],
  fov: 50,
  visible: true
};

// 1. 默认场景：零误报。
check(
  "default scene has no issues",
  checkDirectorScene(makeScene({ characters: [makeCharacter("c1", "角色 1", [0, 0, 0])], cameras: [defaultCamera] })),
  []
);

// 2. 悬空：角色脚底离地 0.3m（脚底 = 0.3 + 0.015）。
{
  const issues = checkDirectorScene(
    makeScene({ characters: [makeCharacter("c-float", "悬空角色", [0, 0.3, 0])], cameras: [defaultCamera] })
  );
  check("floating character reports floating", kinds(issues), ["floating"]);
  check("floating issue names the object", objectIds(issues), ["c-float"]);
  check("floating value is foot height in metres", issues[0].value?.toFixed(2), "0.32");
  check("floating severity is error", issues[0].severity, "error");
}

// 3. 陷入地面：脚底 -0.05m。
{
  const issues = checkDirectorScene(
    makeScene({ characters: [makeCharacter("c-sunk", "下沉角色", [0, -0.05, 0])], cameras: [defaultCamera] })
  );
  check("sunk character reports floating", kinds(issues), ["floating"]);
  check("sunk value is negative foot height", issues[0].value?.toFixed(2), "-0.04");
}

// 4. 容差边界：脚底 0.02m（y=0.005）不报。
check(
  "foot 0.02m above ground is within tolerance",
  checkDirectorScene(
    makeScene({ characters: [makeCharacter("c-ok", "贴地角色", [0, 0.005, 0])], cameras: [defaultCamera] })
  ),
  []
);

// 5. 穿模：角色与立方体道具包围盒重叠。
{
  const issues = checkDirectorScene(
    makeScene({
      characters: [makeCharacter("c1", "角色 1", [0, 0, 0])],
      props: [
        {
          id: "p1",
          name: "立方体",
          geometry: "box",
          position: [0, 0.5, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          color: "#c2c2c2",
          visible: true
        }
      ],
      cameras: [defaultCamera]
    })
  );
  check("character-prop overlap reports overlap", kinds(issues), ["overlap"]);
  check("overlap names both objects", [issues[0].objectId, issues[0].relatedObjectId], ["c1", "p1"]);
}

// 6. 间距：两角色中心距离 0.3m（<0.4m），同时包围盒重叠——两条规则都报。
{
  const issues = checkDirectorScene(
    makeScene({
      characters: [
        makeCharacter("c1", "角色 1", [0, 0, 0]),
        makeCharacter("c2", "角色 2", [0.3, 0, 0])
      ],
      cameras: [defaultCamera]
    })
  );
  check("close characters report overlap and spacing", kinds(issues), ["overlap", "spacing"]);
}

// 7. 构图：角色在机位画面外（x=10m，默认机位 FOV 50°、16:9）。
{
  const issues = checkDirectorScene(
    makeScene({ characters: [makeCharacter("c-far", "画外角色", [10, 0, 0])], cameras: [defaultCamera] })
  );
  check("out-of-frame character reports framing", kinds(issues), ["framing"]);
  check("framing names the camera", issues[0].cameraId, "cam-1");
}

// 8. 不可见对象不参与检查。
check(
  "invisible floating character is ignored",
  checkDirectorScene(
    makeScene({
      characters: [makeCharacter("c-hidden", "隐藏角色", [0, 0.3, 0], { visible: false })],
      cameras: [defaultCamera]
    })
  ),
  []
);

console.log(`\ndirector checks: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
