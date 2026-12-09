import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import { store } from '../state/store.ts';
import { escapeHtml } from '../utils/citations.ts';
import { iconSvg } from '../ui/icons.ts';
import { buildKnowledgeAtlasRig, type KnowledgeAtlasRig } from './proceduralModels.ts';

/**
 * XR Blocks spatial script (xb.Script) for WebXR / Android XR / Simulator mode.
 * Mounts the procedural Knowledge Atlas alongside built-in XR Blocks spatial UI cards.
 */
export class NoteGemSpatialScript extends xb.Script {
  private rig: KnowledgeAtlasRig | null = null;
  private card: xb.UICard | null = null;
  private statusText: xb.UIText | null = null;
  private elapsed = 0;

  init(): void {
    this.add(new THREE.HemisphereLight(0xcbe0ff, 0x1a2230, 1.6));
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(2.4, 4.2, 2.8);
    this.add(keyLight);

    const state = store.getState();
    this.rig = buildKnowledgeAtlasRig(state.session.sources);
    this.rig.root.position.set(0, 0.25, -1.65);
    this.rig.root.scale.setScalar(0.65);
    this.add(this.rig.root);

    const selected = state.session.sources.filter((s) => s.selected);
    const sourceLines =
      selected.length > 0
        ? selected
            .slice(0, 5)
            .map((s, i) => `${i + 1}. ${s.title}`)
            .join('\n')
        : 'No active sources selected.';

    this.statusText = new xb.UIText({
      text: `${selected.length} active sources · ${state.session.studioCards.length} studio cards`,
      style: { fontSize: 16, opacity: 0.78, textAlign: 'center' },
    });

    this.card = new xb.UICard({
      size: { width: 0.64, height: 'auto' },
      manipulation: true,
      edge: true,
      style: { flexDirection: 'column', gap: 14, padding: 20 },
      children: [
        new xb.UIText({
          text: 'NoteGem Spatial Atlas',
          style: { fontSize: 28, fontWeight: 'bold', textAlign: 'center' },
        }),
        this.statusText,
        new xb.UIText({
          text: sourceLines,
          style: {
            width: '100%',
            padding: 14,
            backgroundColor: '#111722',
            borderRadius: 12,
            fontSize: 15,
            lineHeight: 1.4,
            whiteSpace: 'pre-line',
          },
        }),
        new xb.UIPanel({
          style: { width: '100%', flexDirection: 'row', gap: 10 },
          children: [
            new xb.UIButton({
              label: 'Summary',
              icon: 'summarize',
              style: { flexGrow: 1 },
              onClick: () => {
                if (this.statusText) this.statusText.text = 'Generating Summary in Studio…';
                void store.generateStudioCard('summary').then(() => {
                  if (this.statusText) this.statusText.text = 'Summary saved to NoteGem Studio.';
                });
              },
            }),
            new xb.UIButton({
              label: 'Quiz',
              icon: 'quiz',
              style: { flexGrow: 1 },
              onClick: () => {
                if (this.statusText) this.statusText.text = 'Generating Quiz in Studio…';
                void store.generateStudioCard('quiz').then(() => {
                  if (this.statusText) this.statusText.text = 'Quiz saved to NoteGem Studio.';
                });
              },
            }),
          ],
        }),
        new xb.UIExitButton(),
      ],
    });
    this.card.position.set(0.72, 1.38, -1.25);
    this.card.rotation.y = -0.32;
    this.add(this.card);
  }

  update(): void {
    const dt = xb.getDeltaTime();
    this.elapsed += dt;
    if (!this.rig) return;
    this.rig.crystal.rotation.y += dt * 0.45;
    this.rig.crystal.position.y = 1.24 + Math.sin(this.elapsed * 1.4) * 0.04;
    this.rig.ringOuter.rotation.z += dt * 0.22;
    this.rig.ringInner.rotation.x -= dt * 0.28;
    this.rig.codexGroup.rotation.y += dt * 0.14;
  }

  dispose(): void {
    this.rig?.dispose();
    this.rig = null;
  }
}

let xrInitialized = false;

export interface MountedSpatialAtlas {
  dispose: () => void;
}

/**
 * Mounts the full-bleed interactive 3D Knowledge Atlas canvas with RoomEnvironment IBL,
 * balanced warm/cool lighting, click-to-inspect source codices, software-WebGL pacing,
 * and an on-demand XR Blocks WebXR / Simulator launcher.
 */
export function mountSpatialAtlas(container: HTMLElement): MountedSpatialAtlas {
  const state = store.getState();
  const sources = state.session.sources;

  container.innerHTML = `
    <div class="fixed inset-0 z-40 bg-[#0B111A] flex flex-col">
      <!-- Top floating exit bar (clean solid dark slate, zero backdrop-filter) -->
      <div class="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <div class="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-[#161D26] border border-[#243040]">
          <span class="text-[#4F8CFF]">${iconSvg('cube', 15)}</span>
          <span class="text-[13px] font-semibold text-[#E6EDF3]">3D Knowledge Atlas</span>
          <span class="text-[12px] font-mono text-[#9FB0C3]">${sources.length} codices</span>
        </div>
        <button
          type="button"
          id="ng-close-spatial"
          class="pointer-events-auto inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-[#161D26] hover:bg-[#1E2734] border border-[#2F3F54] text-[13px] font-medium text-[#E6EDF3] transition-colors"
        >
          ${iconSvg('x', 15)}
          <span>Return to Workspace</span>
        </button>
      </div>

      <!-- Full-bleed WebGL Stage -->
      <div id="ng-spatial-stage" class="relative flex-1 w-full h-full overflow-hidden"></div>

      <!-- Compact Collapsible Bottom Dock -->
      <div class="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-2 rounded-[12px] bg-[#161D26] border border-[#243040] max-w-[92vw]">
        <button
          type="button"
          id="ng-spatial-reset-cam"
          class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#0F1419] hover:bg-[#1D2733] border border-[#243040] text-[12px] font-medium text-[#E6EDF3]"
        >
          ${iconSvg('refresh', 13)}
          <span>Reset View</span>
        </button>
        <button
          type="button"
          id="ng-spatial-toggle-spin"
          class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#0F1419] hover:bg-[#1D2733] border border-[#243040] text-[12px] font-medium text-[#E6EDF3]"
        >
          <span>Pause Orbit</span>
        </button>
        <button
          type="button"
          id="ng-launch-xrblocks"
          class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#4F8CFF] hover:bg-[#3B7BFA] text-white text-[12px] font-medium"
        >
          ${iconSvg('sparkles', 13)}
          <span>Enter XR Mode</span>
        </button>
        <span id="ng-spatial-hover-label" class="hidden md:inline text-[12px] text-[#9FB0C3] pl-1 max-w-[200px] truncate">
          Click any floating book to inspect source
        </span>
      </div>
    </div>
  `;

  const stage = container.querySelector<HTMLElement>('#ng-spatial-stage')!;
  const hoverLabel = container.querySelector<HTMLElement>('#ng-spatial-hover-label')!;

  const width = Math.max(stage.clientWidth, window.innerWidth, 320);
  const height = Math.max(stage.clientHeight, window.innerHeight, 320);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const gl = renderer.getContext();
  const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
  const glRendererStr = debugExt ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)) : '';
  const isSoftwareGl = !debugExt || /SwiftShader|llvmpipe|Software|Mesa|Google/i.test(glRendererStr);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
  renderer.setSize(width, height);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const bgColor = new THREE.Color('#0B111A');
  scene.background = bgColor;
  scene.fog = new THREE.FogExp2('#0B111A', 0.12);

  // Image-based environment reflections on hardware GPU (skip heavy PMREM bake on SwiftShader)
  let pmrem: THREE.PMREMGenerator | null = null;
  let envTex: THREE.Texture | null = null;
  if (!isSoftwareGl) {
    pmrem = new THREE.PMREMGenerator(renderer);
    envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
  }

  // Balanced warm key + cool skylight hemisphere + subtle rim light
  const hemi = new THREE.HemisphereLight(0xcbe0ff, 0x1a2636, isSoftwareGl ? 1.45 : 0.95);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffe9cc, isSoftwareGl ? 2.4 : 2.1);
  keyLight.position.set(2.8, 4.6, 3.2);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x4f8cff, isSoftwareGl ? 1.1 : 0.75);
  rimLight.position.set(-3.2, 2.2, -2.5);
  scene.add(rimLight);

  // Subtle floor plane matching horizon fog
  const floorGeo = new THREE.CircleGeometry(14, 48);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x0e1622,
    roughness: 0.92,
    metalness: 0.08,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const rig = buildKnowledgeAtlasRig(sources);
  scene.add(rig.root);

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 45);
  camera.position.set(0.35, 1.85, 3.15);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.12, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 1.6;
  controls.maxDistance = 6.5;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.update();

  // Raycast click to open Source Inspector
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };

  const getHitSource = (clientX: number, clientY: number): { sourceId: string; title: string } | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(rig.codexGroup.children, true);
    for (const hit of hits) {
      const id = hit.object.userData?.sourceId as string | undefined;
      if (id) {
        const src = store.getState().session.sources.find((s) => s.id === id);
        if (src) return { sourceId: src.id, title: src.title };
      }
    }
    return null;
  };

  const onPointerDown = (e: PointerEvent) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  const onPointerUp = (e: PointerEvent) => {
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist > 6) return;
    const hit = getHitSource(e.clientX, e.clientY);
    if (hit) {
      store.inspectSource(hit.sourceId);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (isSoftwareGl) return;
    const hit = getHitSource(e.clientX, e.clientY);
    renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
    hoverLabel.textContent = hit ? `Inspect: ${escapeHtml(hit.title)}` : 'Click any floating book to inspect source';
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);

  let spinning = true;
  let disposed = false;
  let rafId = 0;
  let timeoutId: number | null = null;
  let lastTime = performance.now();
  let elapsed = 0;

  const afterDraw = (step: () => void) => {
    if (disposed) return;
    if (isSoftwareGl) {
      timeoutId = window.setTimeout(step, 160);
    } else {
      rafId = window.requestAnimationFrame(step);
    }
  };

  const animate = () => {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsed += dt;

    if (spinning) {
      rig.crystal.rotation.y += dt * 0.42;
      rig.crystal.position.y = 1.24 + Math.sin(elapsed * 1.4) * 0.035;
      rig.ringOuter.rotation.z += dt * 0.2;
      rig.ringInner.rotation.x -= dt * 0.26;
      rig.codexGroup.rotation.y += dt * 0.14;
    }

    controls.update();
    renderer.render(scene, camera);
    afterDraw(animate);
  };

  animate();

  const onResize = () => {
    if (disposed) return;
    const w = Math.max(stage.clientWidth, window.innerWidth, 320);
    const h = Math.max(stage.clientHeight, window.innerHeight, 320);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  container.querySelector('#ng-close-spatial')?.addEventListener('click', () => {
    store.setSpatialViewOpen(false);
  });

  container.querySelector('#ng-spatial-reset-cam')?.addEventListener('click', () => {
    camera.position.set(0.35, 1.85, 3.15);
    controls.target.set(0, 1.12, 0);
    controls.update();
  });

  const spinBtn = container.querySelector<HTMLButtonElement>('#ng-spatial-toggle-spin');
  spinBtn?.addEventListener('click', () => {
    spinning = !spinning;
    spinBtn.textContent = spinning ? 'Pause Orbit' : 'Resume Orbit';
  });

  container.querySelector('#ng-launch-xrblocks')?.addEventListener('click', () => {
    if (!xrInitialized) {
      xrInitialized = true;
      const options = new xb.Options();
      options.setAppTitle('NoteGem Spatial Atlas');
      options.setAppDescription('Explore your research codices in XR.');
      xb.add(new NoteGemSpatialScript());
      void xb.init(options);
    }
    store.showToast('XR Blocks environment initialized — use the XR button to enter.', 'info');
  });

  return {
    dispose: () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      rig.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      envTex?.dispose();
      pmrem?.dispose();
      renderer.dispose();
      container.innerHTML = '';
    },
  };
}
