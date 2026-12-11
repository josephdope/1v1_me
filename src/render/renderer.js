import * as THREE from '../../vendor/three.module.min.js';
import { SCOPES, WEAPONS, normalizeScopeId } from '../sim/constants.js';

const QUALITY_PRESETS = {
  performance: { maxDpr: 1.0, shadows: false },
  balanced: { maxDpr: 1.25, shadows: true },
  high: { maxDpr: 2.0, shadows: true },
};

/**
 * High-FPS Three.js 3D Renderer for the 1v1 Arena, Stylized Bot Combatant,
 * First-Person Weapon Viewmodel, and Zero-Allocation Pooled FX.
 */
export class ArenaRenderer {
  constructor(canvas, arena, initialQuality = 'balanced') {
    this.arena = arena;
    this.baseFov = 100;
    this.quality = QUALITY_PRESETS[initialQuality] ? initialQuality : 'balanced';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f1624);
    this.scene.fog = new THREE.Fog(0x0f1624, 34, 76);

    this.camera = new THREE.PerspectiveCamera(this.baseFov, window.innerWidth / window.innerHeight, 0.08, 360);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this._setupLighting();
    this.arenaGroup = new THREE.Group();
    this.scene.add(this.arenaGroup);
    this.loadArena(arena);
    this._buildCombatantMeshes();
    this._buildViewModel();
    this._buildFxPools();

    // Scratch vectors to avoid per-shot allocations
    this._muzzleVec = new THREE.Vector3();
    this._projVec = new THREE.Vector3();
    this._upVec = new THREE.Vector3(0, 1, 0);
    this._dirVec = new THREE.Vector3();
    this._whiteColor = new THREE.Color(0xffffff);
    this._specPos = new THREE.Vector3(12, 8, 0);
    this._specTarget = new THREE.Vector3(0, 1.2, 0);
    this._specOrbitAngle = 0.25;

    this.vmFlashTimer = 0;
    this.bobPhase = 0;
    this.stridePhase = 0;
    this.replayZoom = 1.0;

    this.setQuality(this.quality);
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(presetName) {
    const cfg = QUALITY_PRESETS[presetName] || QUALITY_PRESETS.balanced;
    this.quality = presetName in QUALITY_PRESETS ? presetName : 'balanced';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.maxDpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    const prevShadows = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.enabled = cfg.shadows;
    this.sunLight.castShadow = cfg.shadows;
    if (prevShadows !== cfg.shadows) {
      // Force materials to update shadow shader define cleanly
      this.scene.traverse((obj) => {
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => { m.needsUpdate = true; });
          else obj.material.needsUpdate = true;
        }
      });
    }
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  setBaseFov(fov) {
    this.baseFov = fov;
  }

  setReplayZoom(zoom) {
    this.replayZoom = Math.max(1.0, Math.min(5.0, Number(zoom) || 1.0));
  }

  clearFxPools() {
    for (let i = 0; i < this.boltPool.length; i++) {
      this.boltPool[i].active = false;
      this.boltPool[i].mesh.visible = false;
    }
    for (let i = 0; i < this.trailPool.length; i++) {
      this.trailPool[i].life = 0;
      this.trailPool[i].mesh.visible = false;
    }
    for (let i = 0; i < this.impactPool.length; i++) {
      this.impactPool[i].life = 0;
      this.impactPool[i].mesh.visible = false;
    }
    for (let i = 0; i < this.particlePool.length; i++) {
      this.particlePool[i].life = 0;
      this.particlePool[i].mesh.visible = false;
    }
    this.vmFlashTimer = 0;
    if (this.vmFlashMesh) this.vmFlashMesh.visible = false;
    for (let i = 0; i < this.enemyRigs.length; i++) {
      this.enemyRigs[i].flashTimer = 0;
      this.enemyRigs[i].muzzleFlashMesh.visible = false;
    }
    if (this.teammateRig) {
      this.teammateRig.flashTimer = 0;
      this.teammateRig.muzzleFlashMesh.visible = false;
    }
  }

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0xbbe0ff, 0x263244, 0.98);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4e0, 1.3);
    sun.position.set(16, 28, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 72;
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 22;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.bias = -0.001;
    this.sunLight = sun;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x46b3ff, 0.42);
    rim.position.set(-18, 12, -16);
    this.rimLight = rim;
    this.scene.add(rim);
  }

  _makeSandTexture(repeatX = 16, repeatY = 16) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ebd3a2';
    ctx.fillRect(0, 0, 256, 256);

    // Gentle wind-swept beach sand ripples
    for (let y = 0; y < 256; y += 16) {
      ctx.strokeStyle = y % 32 === 0 ? 'rgba(205, 168, 108, 0.28)' : 'rgba(255, 246, 220, 0.28)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 32) {
        const wy = y + Math.sin((x / 256) * Math.PI * 2) * 3.5;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }

    // Fine warm sand grain & tiny shell flecks
    for (let i = 0; i < 420; i++) {
      const rx = (i * 73) % 256;
      const ry = (i * 151) % 256;
      ctx.fillStyle = i % 7 === 0
        ? 'rgba(255, 250, 238, 0.42)'
        : (i % 3 === 0 ? 'rgba(188, 149, 88, 0.22)' : 'rgba(224, 190, 128, 0.25)');
      ctx.fillRect(rx, ry, i % 11 === 0 ? 3 : 2, 2);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    return tex;
  }

  _makeWoodDeckTexture(repeatX = 4, repeatY = 4) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#b9834e';
    ctx.fillRect(0, 0, 256, 256);
    const tones = ['#c48e57', '#b27c47', '#ca965f', '#a97340'];
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = tones[i % tones.length];
      ctx.fillRect(0, i * 32, 256, 30);
      ctx.fillStyle = '#734b26';
      ctx.fillRect(0, i * 32 + 30, 256, 2);
      ctx.fillStyle = 'rgba(255,235,205,0.12)';
      ctx.fillRect(0, i * 32 + 3, 256, 4);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    return tex;
  }

  _makeGridTexture(baseHex, lineHex, accentHex = null, repeatX = 1, repeatY = repeatX) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = lineHex;
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 32; i < 256; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
    }
    if (accentHex) {
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 0, 256, 14);
      ctx.fillRect(0, 242, 256, 14);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    return tex;
  }

  loadArena(arena) {
    this.arena = arena;
    // Dispose old arena geometries, materials, and canvas textures cleanly
    const disposedMats = new Set();
    const disposedTex = new Set();
    this.arenaGroup.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map && !disposedTex.has(m.map)) {
            disposedTex.add(m.map);
            m.map.dispose();
          }
          if (!disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      }
    });
    while (this.arenaGroup.children.length > 0) {
      this.arenaGroup.remove(this.arenaGroup.children[0]);
    }

    this._tropicalAnim = null;
    const theme = arena.theme;
    const isTropical = Boolean(theme?.tropical);
    if (theme) {
      this.scene.background.setHex(theme.sky);
      this.scene.fog.color.setHex(theme.fog);
      const isLongRange = arena.halfD > 20;
      this.scene.fog.near = isTropical ? 120 : (isLongRange ? 98 : 34);
      this.scene.fog.far = isTropical ? 290 : (isLongRange ? 195 : 76);
    }
    if (this.hemiLight) {
      this.hemiLight.color.setHex(isTropical ? 0xdff6ff : 0xbbe0ff);
      this.hemiLight.groundColor.setHex(isTropical ? 0xe8c98e : 0x263244);
      this.hemiLight.intensity = isTropical ? 1.08 : 0.98;
    }
    if (this.rimLight) {
      this.rimLight.color.setHex(isTropical ? 0x2dd4bf : 0x46b3ff);
      this.rimLight.intensity = isTropical ? 0.36 : 0.42;
    }
    if (this.sunLight) {
      const isLongRange = arena.halfD > 20;
      this.sunLight.color.setHex(isTropical ? 0xfff6d9 : 0xfff4e0);
      this.sunLight.intensity = isTropical ? 1.52 : 1.3;
      this.sunLight.position.set(isTropical ? 28 : 16, isTropical ? 40 : 28, isTropical ? -24 : 14);
      this.sunLight.shadow.camera.left = isLongRange ? -56 : -22;
      this.sunLight.shadow.camera.right = isLongRange ? 56 : 22;
      this.sunLight.shadow.camera.top = isLongRange ? 56 : 22;
      this.sunLight.shadow.camera.bottom = isLongRange ? -56 : -22;
      this.sunLight.shadow.camera.far = isLongRange ? 145 : 72;
      this.sunLight.shadow.camera.updateProjectionMatrix();
    }
    this._buildArenaMeshes(arena);
  }

  _buildArenaMeshes(arena) {
    const th = arena.theme || {
      floorBase: '#1c2433', floorLine: '#2d3b52',
      wallBase: '#182130', wallLine: '#2a3952', wallAccent: '#ff5a36',
      pillar: ['#2a3548', '#425573', '#38bdf8'],
      cover: ['#2e3848', '#46546b', '#f59e0b'],
      crate: ['#364152', '#52627a', '#ff5a36'],
      bounce: ['#1f3247', '#38bdf8', '#38bdf8'],
      deck: ['#252f40', '#3d4f6b', '#fbbf24'],
      ramp: ['#2b3648', '#4b5f7d', '#fbbf24'],
    };

    const isTropical = Boolean(th.tropical);

    // Lightweight MeshLambertMaterial for fast static arena shading
    const floorTex = isTropical
      ? this._makeSandTexture(Math.round(arena.halfW * 0.45), Math.round(arena.halfD * 0.45))
      : this._makeGridTexture(
          th.floorBase,
          th.floorLine,
          null,
          Math.max(12, Math.round(arena.halfW)),
          Math.max(12, Math.round(arena.halfD))
        );
    const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(arena.halfW * 2 + (isTropical ? 10 : 0), arena.halfD * 2 + (isTropical ? 10 : 0)),
      floorMat
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Center duel line stripe (or wooden Tiki Boardwalk Deck on the Tropical Island!)
    if (isTropical) {
      const deckTex = this._makeWoodDeckTexture(3, 3);
      const deckMat = new THREE.MeshLambertMaterial({ map: deckTex });
      const tikiDeck = new THREE.Mesh(new THREE.PlaneGeometry(12.2, 12.2), deckMat);
      tikiDeck.rotation.x = -Math.PI / 2;
      tikiDeck.position.y = 0.015;
      tikiDeck.receiveShadow = true;
      this.arenaGroup.add(tikiDeck);
    } else {
      const lineMat = new THREE.MeshBasicMaterial({ color: th.wallAccent, transparent: true, opacity: 0.36 });
      const midLineEW = new THREE.Mesh(new THREE.PlaneGeometry(arena.halfW * 2, 0.14), lineMat);
      midLineEW.rotation.x = -Math.PI / 2;
      midLineEW.position.y = 0.01;
      this.arenaGroup.add(midLineEW);
    }

    // Outer perimeter walls (standard arenas) OR open-air Tropical Island Ocean & Paradise scenery!
    if (isTropical) {
      this._buildTropicalParadise(arena);
    } else {
      const wallTex = this._makeGridTexture(th.wallBase, th.wallLine, th.wallAccent, 6);
      const wallMat = new THREE.MeshLambertMaterial({ map: wallTex });
      const walls = [
        { w: arena.halfW * 2, h: arena.wallH, d: 0.6, x: 0, y: arena.wallH / 2, z: -arena.halfD - 0.3 },
        { w: arena.halfW * 2, h: arena.wallH, d: 0.6, x: 0, y: arena.wallH / 2, z: arena.halfD + 0.3 },
        { w: 0.6, h: arena.wallH, d: arena.halfD * 2, x: -arena.halfW - 0.3, y: arena.wallH / 2, z: 0 },
        { w: 0.6, h: arena.wallH, d: arena.halfD * 2, x: arena.halfW + 0.3, y: arena.wallH / 2, z: 0 },
      ];
      for (const w of walls) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), wallMat);
        m.position.set(w.x, w.y, w.z);
        m.receiveShadow = true;
        this.arenaGroup.add(m);
      }
    }

    // Style-coded cover materials (warm teak/wood/reef tones in Tropical mode, sci-fi grid in combat arenas)
    const mats = isTropical
      ? {
          pillar: new THREE.MeshLambertMaterial({ map: this._makeWoodDeckTexture(1, 2) }),
          cover: new THREE.MeshLambertMaterial({ map: this._makeWoodDeckTexture(2, 1) }),
          crate: new THREE.MeshLambertMaterial({ color: 0xe86f51 }),
          bounce: new THREE.MeshLambertMaterial({ color: 0x14b8a6 }),
          deck: new THREE.MeshLambertMaterial({ map: this._makeWoodDeckTexture(2, 2) }),
        }
      : {
          pillar: new THREE.MeshLambertMaterial({ map: this._makeGridTexture(...th.pillar, 1) }),
          cover: new THREE.MeshLambertMaterial({ map: this._makeGridTexture(...th.cover, 1) }),
          crate: new THREE.MeshLambertMaterial({ map: this._makeGridTexture(...th.crate, 1) }),
          bounce: new THREE.MeshLambertMaterial({ map: this._makeGridTexture(...th.bounce, 2) }),
          deck: new THREE.MeshLambertMaterial({ map: this._makeGridTexture(...th.deck, 2) }),
        };

    for (const b of arena.boxes) {
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      const d = b.maxZ - b.minZ;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats[b.style] || mats.cover);
      mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.arenaGroup.add(mesh);
    }

    // Ramps
    const rampTex = this._makeGridTexture(...th.ramp, 2);
    const rampMat = new THREE.MeshLambertMaterial({ map: rampTex });

    for (const r of arena.ramps) {
      const geom = new THREE.BufferGeometry();
      const yMinZ = r.highEnd === 'min' ? r.height : 0;
      const yMaxZ = r.highEnd === 'max' ? r.height : 0;

      const x0 = r.minX, x1 = r.maxX, z0 = r.minZ, z1 = r.maxZ;
      const verts = [];
      const pushTri = (a, b, c) => { verts.push(...a, ...b, ...c); };

      const p00b = [x0, 0, z0], p10b = [x1, 0, z0], p01b = [x0, 0, z1], p11b = [x1, 0, z1];
      const p00t = [x0, yMinZ, z0], p10t = [x1, yMinZ, z0], p01t = [x0, yMaxZ, z1], p11t = [x1, yMaxZ, z1];

      pushTri(p00t, p01t, p11t);
      pushTri(p00t, p11t, p10t);
      if (yMinZ > 0) {
        pushTri(p00b, p10b, p10t);
        pushTri(p00b, p10t, p00t);
      }
      if (yMaxZ > 0) {
        pushTri(p01b, p11t, p11b);
        pushTri(p01b, p01t, p11t);
      }
      pushTri(p00b, p00t, p01t);
      pushTri(p00b, p01t, p01b);
      pushTri(p10b, p11t, p10t);
      pushTri(p10b, p11b, p11t);

      geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geom.computeVertexNormals();
      const mesh = new THREE.Mesh(geom, rampMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.arenaGroup.add(mesh);
    }
  }

  _buildTropicalParadise(arena) {
    const hw = arena.halfW;
    const hd = arena.halfD;
    const palms = [];
    const clouds = [];

    // 1. Endless Deep Caribbean Ocean & Bright Turquoise Lagoon Shallows
    const deepOceanMat = new THREE.MeshLambertMaterial({ color: 0x0284c7 });
    const deepOcean = new THREE.Mesh(new THREE.PlaneGeometry(660, 660), deepOceanMat);
    deepOcean.rotation.x = -Math.PI / 2;
    deepOcean.position.y = -0.36;
    this.arenaGroup.add(deepOcean);

    const lagoonMat = new THREE.MeshLambertMaterial({ color: 0x22d3ee });
    const lagoon = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 54, hd * 2 + 54), lagoonMat);
    lagoon.rotation.x = -Math.PI / 2;
    lagoon.position.y = -0.14;
    this.arenaGroup.add(lagoon);

    // Gentle animated white surf-foam ring lapping around the sandy beach edge
    const foamGroup = new THREE.Group();
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.72 });
    const shore = hw + 5.6;
    const foamLen = shore * 2 + 2.6;
    const foamStrips = [
      { w: foamLen, d: 2.6, x: 0, z: -shore },
      { w: foamLen, d: 2.6, x: 0, z: shore },
      { w: 2.6, d: foamLen, x: -shore, z: 0 },
      { w: 2.6, d: foamLen, x: shore, z: 0 },
    ];
    for (const s of foamStrips) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.d), foamMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(s.x, -0.05, s.z);
      foamGroup.add(m);
    }
    this.arenaGroup.add(foamGroup);

    // 2. Thatched Tiki Cabana Roofs crowning the 4 outer corner watchtowers
    const thatchMat = new THREE.MeshLambertMaterial({ color: 0xd9a441 });
    const thatchTrimMat = new THREE.MeshLambertMaterial({ color: 0x8b5a2b });
    const roofGeom = new THREE.ConeGeometry(3.5, 2.35, 4);
    const trimGeom = new THREE.BoxGeometry(3.4, 0.25, 3.4);
    const corners = [
      [-50, -50], [50, -50], [-50, 50], [50, 50],
    ];
    for (const [cx, cz] of corners) {
      const roof = new THREE.Mesh(roofGeom, thatchMat);
      roof.position.set(cx, 7.65, cz);
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      this.arenaGroup.add(roof);
      const trim = new THREE.Mesh(trimGeom, thatchTrimMat);
      trim.position.set(cx, 6.55, cz);
      this.arenaGroup.add(trim);
    }

    // 3. 16 Swaying Palm Trees framing the entire 360° beach shoreline (strictly outside all bot paths!)
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x8c5c32 });
    const frondMat = new THREE.MeshLambertMaterial({ color: 0x22a34a });
    const frondDarkMat = new THREE.MeshLambertMaterial({ color: 0x16803c });
    const cocoMat = new THREE.MeshLambertMaterial({ color: 0x5c3618 });
    const segGeom = new THREE.CylinderGeometry(0.24, 0.34, 2.1, 6);
    const frondGeom = new THREE.BoxGeometry(0.68, 0.12, 3.6);
    const cocoGeom = new THREE.SphereGeometry(0.22, 6, 5);

    const palmCoords = [
      [-34, -54], [-14, -55], [14, -55], [34, -54],
      [-34,  54], [-14,  55], [14,  55], [34,  54],
      [-54, -34], [-55, -14], [-55, 14], [-54,  34],
      [ 54, -34], [ 55, -14], [ 55, 14], [ 54,  34],
    ];
    for (let i = 0; i < palmCoords.length; i++) {
      const [px, pz] = palmCoords[i];
      const tree = new THREE.Group();
      tree.position.set(px, 0, pz);
      const scale = 0.88 + ((i * 37) % 10) * 0.038;
      tree.scale.setScalar(scale);

      // Lean slightly inward toward the sun/beach for natural tropical silhouette
      const leanAngle = Math.atan2(-px, -pz) + ((i % 3) - 1) * 0.45;
      tree.rotation.y = leanAngle;

      let cy = 0.95;
      let cz = 0;
      for (let s = 0; s < 4; s++) {
        const seg = new THREE.Mesh(segGeom, trunkMat);
        const tilt = 0.06 + s * 0.055;
        seg.position.set(0, cy, cz);
        seg.rotation.x = tilt;
        seg.scale.set(1 - s * 0.14, 1, 1 - s * 0.14);
        seg.castShadow = true;
        tree.add(seg);
        cy += 1.9;
        cz += Math.sin(tilt) * 1.65;
      }

      const crown = new THREE.Group();
      crown.position.set(0, cy - 0.35, cz + 0.15);
      for (let f = 0; f < 7; f++) {
        const a = (f / 7) * Math.PI * 2;
        const holder = new THREE.Group();
        holder.rotation.y = a;
        const frond = new THREE.Mesh(frondGeom, f % 2 === 0 ? frondMat : frondDarkMat);
        frond.position.set(0, -0.18, 1.75);
        frond.rotation.x = 0.38 + (f % 2) * 0.12;
        holder.add(frond);
        crown.add(holder);
      }
      for (let c = 0; c < 3; c++) {
        const ca = (c / 3) * Math.PI * 2;
        const coco = new THREE.Mesh(cocoGeom, cocoMat);
        coco.position.set(Math.cos(ca) * 0.32, -0.34, Math.sin(ca) * 0.32);
        crown.add(coco);
      }
      tree.add(crown);
      this.arenaGroup.add(tree);
      palms.push({ crown, phase: i * 0.73 });
    }

    // 4. 8 Colorful Beach Umbrellas & Lounge Chairs along the sunny shoreline
    const poleMat = new THREE.MeshLambertMaterial({ color: 0xf1f5f9 });
    const chairWoodMat = new THREE.MeshLambertMaterial({ color: 0xc9965b });
    const poleGeom = new THREE.CylinderGeometry(0.06, 0.06, 2.7, 6);
    const canopyGeom = new THREE.ConeGeometry(2.05, 0.72, 8);
    const chairGeom = new THREE.BoxGeometry(0.92, 0.24, 2.15);
    const backGeom = new THREE.BoxGeometry(0.92, 0.16, 0.85);
    const umbrellaColors = [0xff5a5f, 0x06b6d4, 0xfacc15, 0xec4899, 0xf97316, 0x10b981, 0x38bdf8, 0xf43f5e];
    const towelColors = [0x38bdf8, 0xfde047, 0xff6b6b, 0x4ade80, 0xf472b6, 0xfbbf24, 0xfb7185, 0x2dd4bf];
    const umbrellaSpots = [
      [-24, -52.5], [24, -52.5], [-24, 52.5], [24, 52.5],
      [-52.5, -24], [-52.5, 24], [52.5, -24], [52.5, 24],
    ];
    for (let i = 0; i < umbrellaSpots.length; i++) {
      const [ux, uz] = umbrellaSpots[i];
      const spot = new THREE.Group();
      spot.position.set(ux, 0, uz);
      spot.rotation.y = Math.atan2(-ux, -uz);

      const uGroup = new THREE.Group();
      uGroup.rotation.z = 0.14;
      const pole = new THREE.Mesh(poleGeom, poleMat);
      pole.position.y = 1.35;
      const canopy = new THREE.Mesh(canopyGeom, new THREE.MeshLambertMaterial({ color: umbrellaColors[i % umbrellaColors.length] }));
      canopy.position.y = 2.75;
      canopy.castShadow = true;
      uGroup.add(pole, canopy);
      spot.add(uGroup);

      // Matching lounge chair & beach towel beside umbrella
      const chair = new THREE.Mesh(chairGeom, chairWoodMat);
      chair.position.set(1.25, 0.3, 0.2);
      const back = new THREE.Mesh(backGeom, chairWoodMat);
      back.position.set(1.25, 0.62, -0.78);
      back.rotation.x = 0.68;
      const towel = new THREE.Mesh(
        new THREE.BoxGeometry(0.84, 0.05, 1.55),
        new THREE.MeshLambertMaterial({ color: towelColors[i % towelColors.length] })
      );
      towel.position.set(1.25, 0.44, 0.25);
      spot.add(chair, back, towel);
      this.arenaGroup.add(spot);
    }

    // 5. 4 Vibrant Surfboards planted upright in the beach sand near the outer corners
    const boardGeom = new THREE.BoxGeometry(0.68, 2.85, 0.11);
    const boardSpots = [
      { x: -45.5, z: -51.5, color: 0x06b6d4, ry: 0.45 },
      { x:  45.5, z: -51.5, color: 0xf43f5e, ry: -0.45 },
      { x: -45.5, z:  51.5, color: 0xfacc15, ry: 2.7 },
      { x:  45.5, z:  51.5, color: 0x22c55e, ry: -2.7 },
    ];
    for (const bs of boardSpots) {
      const board = new THREE.Mesh(boardGeom, new THREE.MeshLambertMaterial({ color: bs.color }));
      board.position.set(bs.x, 1.32, bs.z);
      board.rotation.y = bs.ry;
      board.rotation.z = 0.12;
      board.castShadow = true;
      this.arenaGroup.add(board);
    }

    // 6. Radiant Tropical Sun + Glowing Halo high in the NE sky
    const sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(14, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff7b8, fog: false })
    );
    sunOrb.position.set(125, 86, -125);
    this.arenaGroup.add(sunOrb);

    const sunHalo = new THREE.Mesh(
      new THREE.SphereGeometry(22, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe484, transparent: true, opacity: 0.28, fog: false })
    );
    sunHalo.position.copy(sunOrb.position);
    this.arenaGroup.add(sunHalo);

    // 7. Fluffy White Vacation Clouds drifting across the blue sky
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, fog: false });
    const puffGeom = new THREE.SphereGeometry(5.5, 8, 6);
    const cloudSpecs = [
      { x: -95, y: 58, z: -110, s: 1.3 },
      { x:  25, y: 64, z: -135, s: 1.5 },
      { x: 110, y: 55, z:  -35, s: 1.2 },
      { x:  90, y: 62, z:   95, s: 1.4 },
      { x: -20, y: 66, z:  130, s: 1.35 },
      { x: -115, y: 56, z:  75, s: 1.25 },
      { x: -125, y: 60, z: -25, s: 1.15 },
      { x:  15, y: 72, z:   15, s: 1.1 },
    ];
    for (let i = 0; i < cloudSpecs.length; i++) {
      const cs = cloudSpecs[i];
      const cg = new THREE.Group();
      cg.position.set(cs.x, cs.y, cs.z);
      cg.scale.set(cs.s * 1.5, cs.s * 0.65, cs.s);
      const p1 = new THREE.Mesh(puffGeom, cloudMat);
      const p2 = new THREE.Mesh(puffGeom, cloudMat);
      p2.position.set(-4.5, -0.8, 0.8);
      p2.scale.setScalar(0.78);
      const p3 = new THREE.Mesh(puffGeom, cloudMat);
      p3.position.set(4.8, -0.6, -0.6);
      p3.scale.setScalar(0.82);
      cg.add(p1, p2, p3);
      this.arenaGroup.add(cg);
      clouds.push({ group: cg, baseX: cs.x, speed: 0.85 + (i % 3) * 0.35, phase: i * 1.4 });
    }

    // 8. 4 Lush Distant Volcanic Islands rising from the Caribbean horizon
    const peakMat = new THREE.MeshLambertMaterial({ color: 0x2f855a });
    const rimSandMat = new THREE.MeshLambertMaterial({ color: 0xe6cb94 });
    const distantIslands = [
      { x: -155, z: -145, r: 42, h: 36 },
      { x:  165, z: -120, r: 36, h: 28 },
      { x:  150, z:  160, r: 46, h: 40 },
      { x: -165, z:  135, r: 38, h: 32 },
    ];
    for (const isl of distantIslands) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(isl.r * 0.72, isl.r, 2.2, 10), rimSandMat);
      base.position.set(isl.x, 0.5, isl.z);
      const peak = new THREE.Mesh(new THREE.ConeGeometry(isl.r * 0.66, isl.h, 8), peakMat);
      peak.position.set(isl.x, isl.h * 0.5 + 1.0, isl.z);
      this.arenaGroup.add(base, peak);
    }

    this._tropicalAnim = { palms, foam: foamGroup, clouds, time: 0 };
  }

  _stepTropicalAnim(dt) {
    const anim = this._tropicalAnim;
    if (!anim) return;
    anim.time += dt;
    const t = anim.time;
    // Gentle tropical ocean breeze swaying palm crowns
    for (let i = 0; i < anim.palms.length; i++) {
      const p = anim.palms[i];
      p.crown.rotation.z = Math.sin(t * 1.35 + p.phase) * 0.055;
      p.crown.rotation.x = Math.cos(t * 1.05 + p.phase) * 0.04;
    }
    // Gentle rolling sea-foam surf
    if (anim.foam) {
      const wave = 1 + Math.sin(t * 1.5) * 0.012;
      anim.foam.scale.set(wave, 1, wave);
    }
    // Slow lazy cloud drift across the sky
    for (let i = 0; i < anim.clouds.length; i++) {
      const c = anim.clouds[i];
      c.group.position.x = c.baseX + Math.sin(t * 0.045 * c.speed + c.phase) * 18;
    }
  }

  _createCombatantRig({ armorColor, legColor, trimColor, trimEmissive, visorColor, isFriendly = false }) {
    const group = new THREE.Group();
    const armorMat = new THREE.MeshLambertMaterial({ color: armorColor });
    const legMat = new THREE.MeshLambertMaterial({ color: legColor });
    const trimMat = new THREE.MeshLambertMaterial({ color: trimColor, emissive: trimEmissive });
    const shieldMat = new THREE.MeshLambertMaterial({
      color: isFriendly ? 0x7dd3fc : 0x60a5fa,
      emissive: isFriendly ? 0x0ea5e9 : 0x3b82f6,
      emissiveIntensity: 0.9,
    });
    const visorMat = new THREE.MeshBasicMaterial({ color: visorColor });

    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.24), legMat);
    legL.position.set(-0.16, 0.36, 0);
    legL.castShadow = true;
    const legR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.24), legMat);
    legR.position.set(0.16, 0.36, 0);
    legR.castShadow = true;

    const upper = new THREE.Group();
    upper.position.y = 0.72;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.64, 0.34), armorMat);
    torso.position.y = 0.32;
    torso.castShadow = true;
    upper.add(torso);

    const shieldCore = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.37), shieldMat);
    shieldCore.position.set(0, 0.42, 0);
    upper.add(shieldCore);

    const padL = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.24, 0.38), trimMat);
    padL.position.set(-0.37, 0.52, 0);
    const padR = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.24, 0.38), trimMat);
    padR.position.set(0.37, 0.52, 0);
    upper.add(padL, padR);

    // Head + Glowing Visor (attached directly to group so 3D center matches exact headshot hitbox)
    const head = new THREE.Group();
    head.position.y = 1.61;
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.36), armorMat);
    helmet.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.08), visorMat);
    visor.position.set(0, 0.02, -0.17);
    head.add(helmet, visor);

    // Friendly overhead diamond beacon so you never confuse your teammate for an Echo Bot
    let beacon = null;
    if (isFriendly) {
      beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.13, 0),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      beacon.position.y = 0.36;
      head.add(beacon);
    }

    const gunMat = new THREE.MeshLambertMaterial({ color: 0x111827 });
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.62), gunMat);
    gun.position.set(0.30, 0.36, -0.38);
    upper.add(gun);

    const muzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0.62 })
    );
    muzzleFlashMesh.position.set(0.30, 0.36, -0.74);
    muzzleFlashMesh.visible = false;
    upper.add(muzzleFlashMesh);

    group.add(legL, legR, upper, head);
    group.visible = false;
    this.scene.add(group);

    return {
      group, legL, legR, upper, head, gun, shieldMat, visorMat, muzzleFlashMesh, beacon,
      defaultVisorColor: visorColor,
      isFriendly,
      flashTimer: 0,
    };
  }

  _buildCombatantMeshes() {
    // ENEMY TEAM = Bold Crimson Red & Blaze Orange full armor (14 pooled rigs for 1v1, 2v2 Co-op & Firing Range Lab!)
    const basePalettes = [
      { armorColor: 0xc81e3a, legColor: 0x7f1d1d, trimColor: 0xff4d6d, trimEmissive: 0x6b0f1a, visorColor: 0xfacc15 },
      { armorColor: 0xd9480f, legColor: 0x7c2d12, trimColor: 0xff8c24, trimEmissive: 0x6b2805, visorColor: 0xfef08a },
      { armorColor: 0xb91c1c, legColor: 0x6b1515, trimColor: 0xf87171, trimEmissive: 0x5c1111, visorColor: 0xfde047 },
      { armorColor: 0xea580c, legColor: 0x7c2d12, trimColor: 0xfb923c, trimEmissive: 0x6b2805, visorColor: 0xfef08a },
      { armorColor: 0xbe123c, legColor: 0x701a32, trimColor: 0xfb7185, trimEmissive: 0x5e0f24, visorColor: 0xfacc15 },
    ];
    this.enemyRigs = [];
    for (let i = 0; i < 14; i++) {
      this.enemyRigs.push(this._createCombatantRig(basePalettes[i % basePalettes.length]));
    }
    // FRIENDLY TEAM = Bold Cobalt Blue & Electric Cyan full armor
    this.teammateRig = this._createCombatantRig({
      armorColor: 0x1d70d6,
      legColor: 0x1e3a8a,
      trimColor: 0x38bdf8,
      trimEmissive: 0x075985,
      visorColor: 0x7dd3fc,
      isFriendly: true,
    });
  }

  _buildViewModel() {
    this.vmRoot = new THREE.Group();
    this.camera.add(this.vmRoot);

    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x222a38 });
    const gripMat = new THREE.MeshLambertMaterial({ color: 0x111622 });
    this.vmAccentMat = new THREE.MeshBasicMaterial({ color: 0xff8c38 });

    this.vmReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.115, 0.44), bodyMat);
    this.vmBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.28, 8), gripMat);
    this.vmBarrel.rotation.x = Math.PI / 2;
    this.vmBarrel.position.set(0, 0.02, -0.32);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.075), gripMat);
    mag.position.set(0, -0.11, -0.04);
    mag.rotation.x = 0.18;

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.30), this.vmAccentMat);
    rail.position.set(0, 0.064, -0.02);

    this.vmOpticL = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.055, 0.06), bodyMat);
    this.vmOpticL.position.set(-0.032, 0.096, 0.04);
    this.vmOpticR = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.055, 0.06), bodyMat);
    this.vmOpticR.position.set(0.032, 0.096, 0.04);
    this.vmOpticTop = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.01, 0.07), bodyMat);
    this.vmOpticTop.position.set(0, 0.125, 0.04);
    this.vmOpticTop.visible = false;
    this.vmOpticTube = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.068, 0.085),
      bodyMat
    );
    this.vmOpticTube.position.set(0, 0.104, 0.03);
    this.vmOpticTube.visible = false;

    // Subtle translucent muzzle flash (kept small so ADS visibility stays crystal clear)
    this.vmFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.022, 0),
      new THREE.MeshBasicMaterial({ color: 0xffdc96, transparent: true, opacity: 0.38 })
    );
    this.vmFlashMesh.position.set(0, 0.015, -0.54);
    this.vmFlashMesh.visible = false;

    this.vmRoot.add(
      this.vmReceiver, this.vmBarrel, mag, rail,
      this.vmOpticL, this.vmOpticR, this.vmOpticTop, this.vmOpticTube,
      this.vmFlashMesh
    );
  }

  /**
   * Pre-allocate volumetric 3D bullet bolts, lingering vapor trails, impact flashes,
   * and spark particles once at startup. Zero GPU allocations during high-RPM gunfights!
   */
  _buildFxPools() {
    // 1. Traveling glowing 3D bullet bolt pool (56 reusable tapered cylinders)
    const boltGeom = new THREE.CylinderGeometry(0.65, 1.0, 1, 6, 1, true);
    this.boltPool = [];
    this.boltCursor = 0;
    for (let i = 0; i < 56; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(boltGeom, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.scene.add(mesh);
      this.boltPool.push({
        mesh,
        sx: 0, sy: 0, sz: 0,
        dx: 0, dy: 1, dz: 0,
        totalDist: 1,
        traveled: 0,
        speed: 180,
        streakLen: 4.0,
        radius: 0.022,
        active: false,
      });
    }

    // 2. Lingering 3D smoke/vapor contrail pool (56 reusable thin cylinders showing full bullet path)
    const trailGeom = new THREE.CylinderGeometry(1.0, 1.0, 1, 5, 1, true);
    this.trailPool = [];
    this.trailCursor = 0;
    for (let i = 0; i < 56; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(trailGeom, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.scene.add(mesh);
      this.trailPool.push({
        mesh,
        sx: 0, sy: 0, sz: 0,
        dx: 0, dy: 1, dz: 0,
        totalDist: 1,
        headDist: 1,
        speed: 180,
        radius: 0.012,
        baseOpacity: 0.42,
        life: 0,
        maxLife: 0.36,
      });
    }

    // 3. Impact marker flash pool (36 glowing hit/miss markers showing exactly where rounds land!)
    const impactGeom = new THREE.SphereGeometry(0.11, 8, 6);
    this.impactPool = [];
    this.impactCursor = 0;
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfff3c4,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(impactGeom, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.impactPool.push({
        mesh,
        baseScale: 1.0,
        life: 0,
        maxLife: 0.42,
      });
    }

    // 4. Particle pool (80 reusable impact sparks sharing 1 geometry & 5 materials)
    const sharedBoxGeom = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    this.particleMats = {
      crack: new THREE.MeshBasicMaterial({ color: 0x60a5fa }),
      head: new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
      shield: new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      hp: new THREE.MeshBasicMaterial({ color: 0xf43f5e }),
      wall: new THREE.MeshBasicMaterial({ color: 0xfff1c1 }),
    };

    this.particlePool = [];
    this.particleCursor = 0;
    for (let i = 0; i < 80; i++) {
      const mesh = new THREE.Mesh(sharedBoxGeom, this.particleMats.wall);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particlePool.push({
        mesh,
        vx: 0, vy: 0, vz: 0,
        life: 0,
        maxLife: 0.2,
      });
    }
  }

  spawnShotFX(shotInfo, isPlayer, rigRef = null) {
    const ex = shotInfo.hitPoint.x;
    const ey = shotInfo.hitPoint.y;
    const ez = shotInfo.hitPoint.z;

    const adsBlend = isPlayer ? (shotInfo.shooter?.adsBlend || 0) : 0;
    const wId = shotInfo.weapon?.id || 'viper9';
    const isDmr = wId === 'talon70';
    const isRevolver = wId === 'hawk45';

    let sx, sy, sz;
    if (isPlayer) {
      if (adsBlend > 0.45) {
        // Compute clean under-optic barrel origin directly from camera so 1x, 2x & 3x scopes show crystal-clear bullet flight!
        this.camera.updateMatrixWorld();
        this._muzzleVec.set(0.015, -0.085, -1.15).applyMatrix4(this.camera.matrixWorld);
      } else {
        this._muzzleVec.set(0, 0.02, -0.5);
        this.vmRoot.localToWorld(this._muzzleVec);
      }
      sx = this._muzzleVec.x;
      sy = this._muzzleVec.y;
      sz = this._muzzleVec.z;
      // Only trigger muzzle flash mesh in hipfire — keep ADS sight picture crystal clear
      if (adsBlend < 0.35) {
        this.vmFlashTimer = 0.02;
        this.vmFlashMesh.rotation.z = Math.random() * Math.PI;
      }
    } else {
      sx = shotInfo.origin.x;
      sy = shotInfo.origin.y - 0.14;
      sz = shotInfo.origin.z;
      const rig = rigRef === 'teammate'
        ? this.teammateRig
        : this.enemyRigs[typeof rigRef === 'number' ? rigRef : 0];
      if (rig) {
        rig.flashTimer = 0.032;
        rig.muzzleFlashMesh.rotation.z = Math.random() * Math.PI;
      }
    }

    // Spawn traveling 3D glowing bullet bolts + lingering vapor contrails (supports 11-pellet shotgun star!)
    const targets = (shotInfo.pelletPoints && shotInfo.pelletPoints.length > 0)
      ? shotInfo.pelletPoints
      : [{ x: ex, y: ey, z: ez }];
    const isMulti = targets.length > 1;
    const tracerColor = shotInfo.weapon?.tracerColor ?? 0xffb347;

    const boltRadius = isDmr ? 0.034 : (isRevolver ? 0.027 : (isMulti ? 0.015 : 0.021));
    const trailRadius = isDmr ? 0.019 : (isRevolver ? 0.014 : (isMulti ? 0.008 : 0.011));
    const trailLife = isDmr ? 0.85 : (isRevolver ? 0.55 : (isMulti ? 0.30 : 0.36));
    const trailOpacity = isDmr ? 0.62 : (isRevolver ? 0.50 : (isMulti ? 0.32 : 0.42));
    const baseSpeed = isDmr ? 210 : (isRevolver ? 190 : 175);

    for (let k = 0; k < targets.length; k++) {
      const pt = targets[k];
      const ddx = pt.x - sx;
      const ddy = pt.y - sy;
      const ddz = pt.z - sz;
      const dist = Math.hypot(ddx, ddy, ddz);
      if (dist < 0.25) continue;
      const nx = ddx / dist;
      const ny = ddy / dist;
      const nz = ddz / dist;
      this._dirVec.set(nx, ny, nz);

      // Ensure even close-range shots fly visibly for at least ~65ms while long shots stay crisp
      const effSpeed = Math.min(baseSpeed, Math.max(55, dist / 0.075));
      const streakLen = Math.min(dist * 0.45, isDmr ? 7.0 : (isMulti ? 2.4 : 4.2));

      // A. Traveling bright glowing 3D bullet bolt
      const bolt = this.boltPool[this.boltCursor];
      this.boltCursor = (this.boltCursor + 1) % this.boltPool.length;
      bolt.sx = sx; bolt.sy = sy; bolt.sz = sz;
      bolt.dx = nx; bolt.dy = ny; bolt.dz = nz;
      bolt.totalDist = dist;
      bolt.traveled = Math.min(dist, Math.max(0.8, streakLen * 0.45));
      bolt.speed = effSpeed;
      bolt.streakLen = streakLen;
      bolt.radius = boltRadius;
      bolt.active = true;
      bolt.mesh.material.color.setHex(tracerColor);
      bolt.mesh.material.opacity = isMulti ? 0.82 : 0.96;
      bolt.mesh.quaternion.setFromUnitVectors(this._upVec, this._dirVec);
      const initTail = Math.max(0, bolt.traveled - streakLen);
      const initLen = Math.max(0.05, bolt.traveled - initTail);
      const initMid = (initTail + bolt.traveled) * 0.5;
      bolt.mesh.position.set(sx + nx * initMid, sy + ny * initMid, sz + nz * initMid);
      bolt.mesh.scale.set(boltRadius, initLen, boltRadius);
      bolt.mesh.visible = true;

      // B. Lingering 3D vapor/contrail cylinder following the bullet all the way to impact
      const trail = this.trailPool[this.trailCursor];
      this.trailCursor = (this.trailCursor + 1) % this.trailPool.length;
      trail.sx = sx; trail.sy = sy; trail.sz = sz;
      trail.dx = nx; trail.dy = ny; trail.dz = nz;
      trail.totalDist = dist;
      trail.headDist = bolt.traveled;
      trail.speed = effSpeed;
      trail.radius = trailRadius;
      trail.baseOpacity = trailOpacity;
      trail.maxLife = trailLife;
      trail.life = trailLife;
      // Blend vapor trail softly toward white so sniper/rifle contrails read crisply over both dark walls & bright sky/sand
      trail.mesh.material.color.setHex(tracerColor).lerp(this._whiteColor, isDmr ? 0.35 : 0.55);
      trail.mesh.material.opacity = trailOpacity;
      trail.mesh.quaternion.setFromUnitVectors(this._upVec, this._dirVec);
      const tMid = trail.headDist * 0.5;
      trail.mesh.position.set(sx + nx * tMid, sy + ny * tMid, sz + nz * tMid);
      trail.mesh.scale.set(trailRadius, Math.max(0.05, trail.headDist), trailRadius);
      trail.mesh.visible = true;
    }

    // C. Glowing impact marker flash at exact landing spot (shows hits & misses clearly even at 60m+)
    const imp = this.impactPool[this.impactCursor];
    this.impactCursor = (this.impactCursor + 1) % this.impactPool.length;
    const impColor = shotInfo.isHeadshot
      ? 0xfacc15
      : shotInfo.brokeShield
        ? 0x60a5fa
        : shotInfo.hit
          ? (shotInfo.hitShield ? 0x38bdf8 : 0xf43f5e)
          : tracerColor;
    const impScale = shotInfo.isHeadshot ? 1.85 : (shotInfo.hit ? 1.35 : (isDmr ? 1.55 : 1.15));
    const impLife = isDmr ? 0.65 : (shotInfo.hit ? 0.38 : 0.46);
    imp.mesh.material.color.setHex(impColor);
    imp.mesh.material.opacity = 0.92;
    imp.mesh.position.set(ex, ey, ez);
    imp.baseScale = impScale;
    imp.mesh.scale.setScalar(impScale);
    imp.life = impLife;
    imp.maxLife = impLife;
    imp.mesh.visible = true;

    // D. Recycle pooled impact sparks
    const count = shotInfo.brokeShield ? 14 : shotInfo.hit ? 6 : 5;
    const matKey = shotInfo.brokeShield
      ? 'crack'
      : shotInfo.isHeadshot
        ? 'head'
        : shotInfo.hit
          ? (shotInfo.hitShield ? 'shield' : 'hp')
          : 'wall';
    const mat = this.particleMats[matKey];
    const speed = shotInfo.brokeShield ? 5.5 : (shotInfo.hit ? 3.6 : 2.9);
    const maxLife = shotInfo.brokeShield ? 0.38 : 0.24;

    for (let i = 0; i < count; i++) {
      const p = this.particlePool[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particlePool.length;
      p.mesh.material = mat;
      p.mesh.position.set(ex, ey, ez);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      p.vx = (Math.random() - 0.5) * speed;
      p.vy = Math.random() * speed * 0.9;
      p.vz = (Math.random() - 0.5) * speed;
      p.life = maxLife;
      p.maxLife = maxLife;
    }
  }

  _stepFxPools(dt) {
    // 1. Update traveling glowing 3D bullet bolts
    for (let i = 0; i < this.boltPool.length; i++) {
      const b = this.boltPool[i];
      if (!b.active) continue;
      b.traveled += b.speed * dt;
      const head = Math.min(b.totalDist, b.traveled);
      const tail = Math.max(0, b.traveled - b.streakLen);
      if (tail >= b.totalDist) {
        b.active = false;
        b.mesh.visible = false;
      } else {
        const len = Math.max(0.05, head - tail);
        const mid = (head + tail) * 0.5;
        b.mesh.position.set(b.sx + b.dx * mid, b.sy + b.dy * mid, b.sz + b.dz * mid);
        b.mesh.scale.set(b.radius, len, b.radius);
      }
    }

    // 2. Update lingering 3D vapor contrails (grows to impact, then gently widens & fades)
    for (let i = 0; i < this.trailPool.length; i++) {
      const t = this.trailPool[i];
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.mesh.visible = false;
      } else {
        t.headDist = Math.min(t.totalDist, t.headDist + t.speed * dt);
        const frac = t.life / t.maxLife;
        const r = t.radius * (1 + (1 - frac) * 0.75);
        const mid = t.headDist * 0.5;
        t.mesh.position.set(t.sx + t.dx * mid, t.sy + t.dy * mid, t.sz + t.dz * mid);
        t.mesh.scale.set(r, Math.max(0.05, t.headDist), r);
        t.mesh.material.opacity = frac * frac * t.baseOpacity;
      }
    }

    // 3. Update glowing impact flash markers
    for (let i = 0; i < this.impactPool.length; i++) {
      const imp = this.impactPool[i];
      if (imp.life <= 0) continue;
      imp.life -= dt;
      if (imp.life <= 0) {
        imp.mesh.visible = false;
      } else {
        const frac = imp.life / imp.maxLife;
        imp.mesh.material.opacity = frac * 0.92;
        imp.mesh.scale.setScalar(imp.baseScale * (0.45 + frac * 0.65));
      }
    }

    // 4. Update impact sparks
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
      } else {
        p.vy -= 12 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.scale.setScalar(Math.max(0.15, p.life / p.maxLife));
      }
    }
  }

  projectToScreen(worldPos) {
    this._projVec.set(worldPos.x, worldPos.y, worldPos.z);
    this._projVec.project(this.camera);
    if (this._projVec.z > 1) return null;
    return {
      x: (this._projVec.x * 0.5 + 0.5) * window.innerWidth,
      y: (-this._projVec.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  _updateCombatantRig(rig, fighter, intent, dt, alpha) {
    if (!fighter || !fighter.alive) {
      rig.group.visible = false;
      return;
    }
    rig.group.visible = true;
    const bx = fighter.prevPos.x + (fighter.pos.x - fighter.prevPos.x) * alpha;
    const by = fighter.prevPos.y + (fighter.pos.y - fighter.prevPos.y) * alpha;
    const bz = fighter.prevPos.z + (fighter.pos.z - fighter.prevPos.z) * alpha;
    rig.group.position.set(bx, by, bz);
    rig.group.rotation.y = fighter.yaw;

    const crouchScale = fighter.currentHeight / 1.8;
    rig.legL.scale.y = crouchScale;
    rig.legR.scale.y = crouchScale;
    rig.legL.position.y = 0.36 * crouchScale;
    rig.legR.position.y = 0.36 * crouchScale;
    rig.upper.scale.y = Math.max(0.65, crouchScale);
    rig.upper.position.y = Math.max(0.28, fighter.currentHeight - 0.36 - 0.64 * rig.upper.scale.y);
    rig.upper.rotation.x = fighter.sliding ? 0.28 : (fighter.crouching ? 0.08 : 0);
    rig.head.position.y = fighter.currentHeight - 0.19;
    rig.head.rotation.x = fighter.pitch * 0.6;
    if (rig.gun) rig.gun.visible = !fighter.unarmed;

    const speed = Math.hypot(fighter.vel.x, fighter.vel.z);
    const stride = fighter.grounded && speed > 0.6 && !fighter.sliding ? Math.sin(this.stridePhase) * 0.45 : 0;
    rig.legL.rotation.x = stride;
    rig.legR.rotation.x = -stride;

    const shieldFrac = fighter.shield / 100;
    rig.shieldMat.emissiveIntensity = shieldFrac > 0 ? 0.35 + shieldFrac * 1.1 : 0.02;
    rig.shieldMat.color.setHex(shieldFrac > 0 ? (rig.isFriendly ? 0x38bdf8 : 0x60a5fa) : 0x334155);

    if (!rig.isFriendly) {
      const isPush = intent === 'PUSHING CRACK' || intent === 'CLOSING GAP';
      rig.visorMat.color.setHex(isPush ? 0xff4d4d : rig.defaultVisorColor);
    } else if (rig.beacon) {
      rig.beacon.rotation.y += dt * 2.5;
    }

    if (rig.flashTimer > 0) {
      rig.flashTimer -= dt;
      rig.muzzleFlashMesh.visible = rig.flashTimer > 0;
    } else if (rig.muzzleFlashMesh.visible) {
      rig.muzzleFlashMesh.visible = false;
    }
  }

  render(player, enemiesOrBot, intentsOrStr, dt, alpha = 1, liveYaw = player.yaw, livePitch = player.pitch, teammate = null, spectator = null, opts = null) {
    if (dt > 0) this.stridePhase += dt * 12;
    if (spectator && spectator.active) {
      this._renderSpectator(spectator, dt, alpha);
      return;
    }

    // 1. Interpolated FPS Camera + live per-frame mouse look (silky smooth at 120Hz+)
    const px = player.prevPos.x + (player.pos.x - player.prevPos.x) * alpha;
    const py = player.prevPos.y + (player.pos.y - player.prevPos.y) * alpha;
    const pz = player.prevPos.z + (player.pos.z - player.prevPos.z) * alpha;
    const eyeH = player.prevEyeHeight + (player.eyeHeight - player.prevEyeHeight) * alpha;

    // If eliminated in 2v2 Co-op while teammate is still alive, spectate slightly behind/above teammate!
    const spectating = !player.alive && teammate && teammate.alive;
    if (spectating) {
      const tx = teammate.prevPos.x + (teammate.pos.x - teammate.prevPos.x) * alpha;
      const ty = teammate.prevPos.y + (teammate.pos.y - teammate.prevPos.y) * alpha;
      const tz = teammate.prevPos.z + (teammate.pos.z - teammate.prevPos.z) * alpha;
      const backX = Math.sin(teammate.yaw) * 3.0;
      const backZ = Math.cos(teammate.yaw) * 3.0;
      this.camera.position.set(tx + backX, ty + teammate.currentHeight + 1.15, tz + backZ);
      this.camera.rotation.y = teammate.yaw;
      this.camera.rotation.x = Math.max(-0.65, Math.min(0.45, teammate.pitch - 0.16));
      this.camera.rotation.z = 0;
    } else {
      this.camera.position.set(px, py + eyeH, pz);
      this.camera.rotation.y = liveYaw;
      this.camera.rotation.x = Math.max(-1.48, Math.min(1.48, livePitch + (player.recoilPunchPitch || 0)));
      this.camera.rotation.z = player.recoilPunchRoll || 0;
    }

    // Dynamic FOV (per-weapon 1x / 2x / 3x Scope zoom + Replay optical zoom!)
    const weapon = WEAPONS[player.weaponId] || WEAPONS.viper9;
    const scopeId = normalizeScopeId(player.weaponScopes?.[player.weaponId]);
    const scopeCfg = SCOPES[scopeId];
    const adsFovMult = scopeCfg ? scopeCfg.fovMult : weapon.adsFovMult;
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const speedFovBoost = Math.max(0, (speed - 6.0) * 1.35);
    const rawTargetFov = spectating
      ? this.baseFov
      : (this.baseFov + speedFovBoost) * (1 - player.adsBlend * (1 - adsFovMult));
    const targetFov = Math.max(8, Math.min(120, rawTargetFov / this.replayZoom));
    const prevFov = this.camera.fov;
    const fovDt = dt > 0 ? dt : 0.016;
    const fovRate = this.replayZoom > 1.01 ? 26 : 16;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, fovDt * fovRate);
    if (Math.abs(this.camera.fov - prevFov) > 0.005) {
      this.camera.updateProjectionMatrix();
    }

    // 2. Update First-Person Viewmodel (seamlessly transitions into 2x Bruiser / 3x Ranger HCOG housing when ADS!)
    const hideVm = Boolean(opts && opts.hideViewModel);
    const inHcogOverlay = (scopeId === '2x' || scopeId === '3x') && player.adsBlend > 0.62;
    this.vmRoot.visible = !hideVm && player.alive && !inHcogOverlay && !player.unarmed;
    if (this.vmOpticL && this.vmOpticR && this.vmOpticTop && this.vmOpticTube) {
      const is3x = scopeId === '3x';
      const is2x = scopeId === '2x';
      this.vmOpticL.visible = !is3x;
      this.vmOpticR.visible = !is3x;
      this.vmOpticTop.visible = is2x;
      this.vmOpticTube.visible = is3x;
    }
    if (player.alive) {
      const bScale = weapon.barrelScale || 1.0;
      this.vmBarrel.scale.y = bScale;
      this.vmBarrel.position.z = -0.22 - bScale * 0.11;
      const st = weapon.modelStyle || 'smg';
      if (st === 'revolver') {
        this.vmReceiver.scale.set(0.72, 1.18, 0.56);
      } else if (st === 'shotgun') {
        this.vmReceiver.scale.set(1.38, 1.08, 1.08);
      } else if (st === 'dmr') {
        this.vmReceiver.scale.set(0.92, 0.96, 1.32);
      } else if (st === 'burst_ar') {
        this.vmReceiver.scale.set(1.06, 1.08, 1.16);
      } else if (st === 'car_smg') {
        this.vmReceiver.scale.set(1.05, 1.02, 0.88);
      } else if (st === 'twin_smg') {
        this.vmReceiver.scale.set(1.30, 0.95, 0.72);
      } else if (st === 'heavy_ar') {
        this.vmReceiver.scale.set(1.2, 1.04, 1.02);
      } else if (st === 'pdw') {
        this.vmReceiver.scale.set(1.12, 1.15, 0.85);
      } else {
        this.vmReceiver.scale.set(1.0, 1.0, 1.0);
      }
      // Shotgun rail brightens to electric white-cyan as Precision Choke charges!
      if (st === 'shotgun' && player.chokeCharge > 0.15) {
        this.vmAccentMat.color.setHex(player.chokeCharge > 0.85 ? 0xe0f2fe : 0x38bdf8);
      } else {
        this.vmAccentMat.color.setHex(weapon.accentColor || 0xff8c38);
      }

      if (player.grounded && speed > 0.8 && !player.sliding) {
        this.bobPhase += dt * (speed * 1.45);
      }
      const bobAmp = (1 - player.adsBlend * 0.85) * Math.min(1, speed / 7);
      const bobX = Math.cos(this.bobPhase) * 0.011 * bobAmp;
      const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.012 * bobAmp;

      const hipX = 0.22, hipY = -0.21, hipZ = -0.44;
      const adsX = 0.0, adsY = -0.102, adsZ = -0.34;
      const x = hipX + (adsX - hipX) * player.adsBlend + bobX;
      const y = hipY + (adsY - hipY) * player.adsBlend - bobY - (player.reloadTimer > 0 ? 0.14 : 0);
      const z = hipZ + (adsZ - hipZ) * player.adsBlend + player.recoilKick * 0.045;

      this.vmRoot.position.set(x, y, z);
      const targetRoll = (player.sliding ? -0.34 : 0) + (player.recoilPunchRoll || 0) * 2.2;
      const reloadPitch = player.reloadTimer > 0 ? -0.42 : 0;
      this.vmRoot.rotation.z += (targetRoll - this.vmRoot.rotation.z) * Math.min(1, dt * 14);
      this.vmRoot.rotation.x = player.recoilKick * 0.13 + (player.recoilPunchPitch || 0) * 1.6 + reloadPitch;

      if (this.vmFlashTimer > 0 && player.adsBlend < 0.35) {
        this.vmFlashTimer -= dt;
        this.vmFlashMesh.visible = this.vmFlashTimer > 0;
        this.vmFlashMesh.scale.setScalar(1 - player.adsBlend * 0.8);
      } else {
        this.vmFlashTimer = 0;
        if (this.vmFlashMesh.visible) this.vmFlashMesh.visible = false;
      }
    }

    // 3. Interpolated Enemy & Friendly Teammate 3D Rigs
    const enemies = Array.isArray(enemiesOrBot) ? enemiesOrBot : [enemiesOrBot];
    const intents = Array.isArray(intentsOrStr) ? intentsOrStr : [intentsOrStr];
    for (let i = 0; i < this.enemyRigs.length; i++) {
      this._updateCombatantRig(this.enemyRigs[i], enemies[i] || null, intents[i] || '', dt, alpha);
    }
    this._updateCombatantRig(this.teammateRig, teammate, 'TEAMMATE', dt, alpha);

    // 4. Update Pooled Volumetric Bullet Bolts, Contrails, Impact Flashes & Sparks
    this._stepFxPools(dt);
    this._stepTropicalAnim(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _renderSpectator(spectator, dt, alpha) {
    const { botA, botB, extraBotB = null, intentA, intentB, camMode = 0 } = spectator;
    this.vmRoot.visible = false;

    // Render Blue combatant (teammateRig) vs Red combatant(s) (enemyRigs[0..1]), hide remaining rigs
    this._updateCombatantRig(this.teammateRig, botA, intentA || '', dt, alpha);
    this._updateCombatantRig(this.enemyRigs[0], botB, intentB || '', dt, alpha);
    this._updateCombatantRig(this.enemyRigs[1], extraBotB, '', dt, alpha);
    for (let i = 2; i < this.enemyRigs.length; i++) {
      this.enemyRigs[i].group.visible = false;
    }

    const interpPos = (f) => ({
      x: f.prevPos.x + (f.pos.x - f.prevPos.x) * alpha,
      y: f.prevPos.y + (f.pos.y - f.prevPos.y) * alpha,
      z: f.prevPos.z + (f.pos.z - f.prevPos.z) * alpha,
    });

    const pA = botA ? interpPos(botA) : { x: 0, y: 0, z: 5 };
    const pB = botB ? interpPos(botB) : { x: 0, y: 0, z: -5 };

    let desiredPosX, desiredPosY, desiredPosZ;
    let lookX, lookY, lookZ;

    if (camMode === 1 && botA && botA.alive) {
      // Follow Blue Bot (3rd-person over-the-shoulder chase)
      const backX = Math.sin(botA.yaw) * 3.4;
      const backZ = Math.cos(botA.yaw) * 3.4;
      const rightX = Math.cos(botA.yaw) * 0.65;
      const rightZ = -Math.sin(botA.yaw) * 0.65;
      desiredPosX = pA.x + backX + rightX;
      desiredPosY = pA.y + botA.currentHeight + 1.1;
      desiredPosZ = pA.z + backZ + rightZ;
      lookX = pA.x - Math.sin(botA.yaw) * 6;
      lookY = pA.y + 1.3;
      lookZ = pA.z - Math.cos(botA.yaw) * 6;
    } else if (camMode === 2 && botB && botB.alive) {
      // Follow Red Bot
      const backX = Math.sin(botB.yaw) * 3.4;
      const backZ = Math.cos(botB.yaw) * 3.4;
      const rightX = Math.cos(botB.yaw) * 0.65;
      const rightZ = -Math.sin(botB.yaw) * 0.65;
      desiredPosX = pB.x + backX + rightX;
      desiredPosY = pB.y + botB.currentHeight + 1.1;
      desiredPosZ = pB.z + backZ + rightZ;
      lookX = pB.x - Math.sin(botB.yaw) * 6;
      lookY = pB.y + 1.3;
      lookZ = pB.z - Math.cos(botB.yaw) * 6;
    } else {
      // Arena Broadcast Cam: smoothly tracks midpoint & frames both dueling Echo Bots
      this._specOrbitAngle += dt * 0.09;
      const midX = (pA.x + pB.x) * 0.5;
      const midY = (pA.y + pB.y) * 0.5 + 1.25;
      const midZ = (pA.z + pB.z) * 0.5;
      const sep = Math.hypot(pA.x - pB.x, pA.z - pB.z);
      const camDist = Math.max(9.5, Math.min(18.5, 8.5 + sep * 0.55));
      const camHeight = Math.max(5.5, Math.min(10.5, 5.2 + sep * 0.22));

      // Place camera perpendicular to the duel line (with gentle orbit sway)
      const dx = pB.x - pA.x;
      const dz = pB.z - pA.z;
      const baseAngle = Math.atan2(dz, dx) + Math.PI / 2 + Math.sin(this._specOrbitAngle) * 0.25;
      desiredPosX = Math.max(-this.arena.halfW + 1.5, Math.min(this.arena.halfW - 1.5, midX + Math.cos(baseAngle) * camDist));
      desiredPosZ = Math.max(-this.arena.halfD + 1.5, Math.min(this.arena.halfD - 1.5, midZ + Math.sin(baseAngle) * camDist));
      desiredPosY = camHeight;
      lookX = midX;
      lookY = midY;
      lookZ = midZ;
    }

    const camDt = dt > 0 ? dt : 0.016;
    const lerp = Math.min(1, camDt * 6.5);
    this._specPos.x += (desiredPosX - this._specPos.x) * lerp;
    this._specPos.y += (desiredPosY - this._specPos.y) * lerp;
    this._specPos.z += (desiredPosZ - this._specPos.z) * lerp;
    this._specTarget.x += (lookX - this._specTarget.x) * lerp;
    this._specTarget.y += (lookY - this._specTarget.y) * lerp;
    this._specTarget.z += (lookZ - this._specTarget.z) * lerp;

    this.camera.position.copy(this._specPos);
    this.camera.lookAt(this._specTarget);
    const specTargetFov = Math.max(10, Math.min(95, 75 / this.replayZoom));
    if (Math.abs(this.camera.fov - specTargetFov) > 0.05) {
      const fovRate = this.replayZoom > 1.01 ? 22 : 10;
      this.camera.fov += (specTargetFov - this.camera.fov) * Math.min(1, camDt * fovRate);
      this.camera.updateProjectionMatrix();
    }

    // Update Pooled Volumetric Bullet Bolts, Contrails, Impact Flashes & Sparks
    this._stepFxPools(dt);
    this._stepTropicalAnim(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
