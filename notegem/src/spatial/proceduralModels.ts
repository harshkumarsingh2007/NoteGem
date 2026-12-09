import * as THREE from 'three';
import type { SourceItem } from '../types.ts';

export interface KnowledgeAtlasRig {
  root: THREE.Group;
  crystal: THREE.Mesh;
  ringOuter: THREE.Mesh;
  ringInner: THREE.Mesh;
  codexGroup: THREE.Group;
  codices: Array<{ group: THREE.Group; sourceId: string; baseAngle: number; radius: number }>;
  dispose: () => void;
}

function createBrushedGrainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const shade = 112 + Math.floor(Math.sin(y * 0.45) * 14 + (Math.random() - 0.5) * 18);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 256, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(3, 7, 14, 0.72)');
  grad.addColorStop(0.55, 'rgba(3, 7, 14, 0.28)');
  grad.addColorStop(1, 'rgba(3, 7, 14, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Builds a composite procedural Scholar's Astrolabe & Orbiting Source Codices.
 * Every part uses layered materials and clean geometry with full disposal tracking.
 */
export function buildKnowledgeAtlasRig(sources: SourceItem[]): KnowledgeAtlasRig {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const grainTex = createBrushedGrainTexture();
  const shadowTex = createSoftShadowTexture();
  textures.push(grainTex, shadowTex);

  const slateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a2433,
      roughness: 0.72,
      metalness: 0.18,
      bumpMap: grainTex,
      bumpScale: 0.008,
    }),
  );

  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc9a368,
      roughness: 0.34,
      metalness: 0.82,
      bumpMap: grainTex,
      bumpScale: 0.004,
    }),
  );

  const sapphireMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x4f8cff,
      emissive: 0x163878,
      emissiveIntensity: 0.65,
      roughness: 0.14,
      metalness: 0.1,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    }),
  );

  const paperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6dfd3,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );

  const coverActiveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x243b5e,
      roughness: 0.55,
      metalness: 0.15,
      bumpMap: grainTex,
      bumpScale: 0.006,
    }),
  );

  const coverMutedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262d38,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );

  const activeBeaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6ea5ff,
      emissive: 0x4f8cff,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    }),
  );

  // Grounding contact shadow disc
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.8, 3.8)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      }),
    ),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.004;
  root.add(shadowPlane);

  // Subtle floor compass ring
  const floorRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(1.18, 1.21, 64)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b4d68,
        roughness: 0.65,
        metalness: 0.4,
        side: THREE.DoubleSide,
      }),
    ),
  );
  floorRing.rotation.x = -Math.PI / 2;
  floorRing.position.y = 0.008;
  root.add(floorRing);

  // Composite Stepped Pedestal Base (4 parts)
  const baseBottom = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.54, 0.62, 0.11, 36)), slateMat);
  baseBottom.position.y = 0.055;
  baseBottom.castShadow = true;
  baseBottom.receiveShadow = true;
  root.add(baseBottom);

  const baseCollar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.53, 0.018, 12, 48)), brassMat);
  baseCollar.rotation.x = Math.PI / 2;
  baseCollar.position.y = 0.115;
  root.add(baseCollar);

  const baseMid = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.44, 0.16, 32)), slateMat);
  baseMid.position.y = 0.19;
  baseMid.castShadow = true;
  root.add(baseMid);

  const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.065, 0.09, 0.56, 24)), brassMat);
  stem.position.y = 0.54;
  stem.castShadow = true;
  root.add(stem);

  // Astrolabe Rings + Faceted Sapphire Knowledge Crystal
  const astrolabeCenterY = 1.24;

  const ringOuter = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.42, 0.015, 16, 64)), brassMat);
  ringOuter.position.y = astrolabeCenterY;
  ringOuter.rotation.set(0.35, 0.2, 0.18);
  root.add(ringOuter);

  const ringInner = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.31, 0.012, 16, 48)), brassMat);
  ringInner.position.y = astrolabeCenterY;
  ringInner.rotation.set(-0.55, 0.4, 0.35);
  root.add(ringInner);

  const crystal = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.18, 0)), sapphireMat);
  crystal.position.y = astrolabeCenterY;
  crystal.castShadow = true;
  root.add(crystal);

  // Orbiting Composite Source Codices (3-part bound volume per source)
  const codexGroup = new THREE.Group();
  root.add(codexGroup);

  const coverGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.32, 0.046));
  const pagesGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.30, 0.036));
  const spineGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.324, 0.052));
  const beaconGeo = trackGeo(new THREE.SphereGeometry(0.018, 12, 12));

  const codices: KnowledgeAtlasRig['codices'] = [];
  const displaySources = sources.slice(0, 12);
  const count = Math.max(displaySources.length, 1);

  displaySources.forEach((src, i) => {
    const book = new THREE.Group();
    book.userData = { sourceId: src.id, title: src.title };

    const cover = new THREE.Mesh(coverGeo, src.selected ? coverActiveMat : coverMutedMat);
    cover.castShadow = true;
    cover.userData = { sourceId: src.id };

    const pages = new THREE.Mesh(pagesGeo, paperMat);
    pages.position.x = 0.012;
    pages.userData = { sourceId: src.id };

    const spine = new THREE.Mesh(spineGeo, brassMat);
    spine.position.x = -0.115;
    spine.userData = { sourceId: src.id };

    book.add(cover, pages, spine);

    if (src.selected) {
      const beacon = new THREE.Mesh(beaconGeo, activeBeaconMat);
      beacon.position.set(0, 0.21, 0);
      book.add(beacon);
    }

    const angle = (i / count) * Math.PI * 2;
    const radius = 0.96 + (i % 2) * 0.14;
    book.position.set(Math.cos(angle) * radius, 1.12 + (i % 3) * 0.08, Math.sin(angle) * radius);
    book.lookAt(0, astrolabeCenterY, 0);

    codexGroup.add(book);
    codices.push({ group: book, sourceId: src.id, baseAngle: angle, radius });
  });

  return {
    root,
    crystal,
    ringOuter,
    ringInner,
    codexGroup,
    codices,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
