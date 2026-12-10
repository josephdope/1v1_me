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

    this.camera = new THREE.PerspectiveCamera(this.baseFov, window.innerWidth / window.innerHeight, 0.08, 220);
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
    this._specPos = new THREE.Vector3(12, 8, 0);
    this._specTarget = new THREE.Vector3(0, 1.2, 0);
    this._specOrbitAngle = 0.25;

    this.vmFlashTimer = 0;
    this.bobPhase = 0;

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

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0xbbe0ff, 0x263244, 0.98);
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
    this.scene.add(rim);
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

    const theme = arena.theme;
    if (theme) {
      this.scene.background.setHex(theme.sky);
      this.scene.fog.color.setHex(theme.fog);
      const isLongRange = arena.halfD > 20;
      this.scene.fog.near = isLongRange ? 98 : 34;
      this.scene.fog.far = isLongRange ? 195 : 76;
    }
    if (this.sunLight) {
      const isLongRange = arena.halfD > 20;
      this.sunLight.shadow.camera.left = isLongRange ? -56 : -22;
      this.sunLight.shadow.camera.right = isLongRange ? 56 : 22;
      this.sunLight.shadow.camera.top = isLongRange ? 56 : 22;
      this.sunLight.shadow.camera.bottom = isLongRange ? -56 : -22;
      this.sunLight.shadow.camera.far = isLongRange ? 135 : 72;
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

    // Lightweight MeshLambertMaterial for fast static arena shading
    const floorTex = this._makeGridTexture(
      th.floorBase,
      th.floorLine,
      null,
      Math.max(12, Math.round(arena.halfW)),
      Math.max(12, Math.round(arena.halfD))
    );
    const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(arena.halfW * 2, arena.halfD * 2), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Center duel line stripe (or 360° compass crosshair lines in Aim Lab)
    const lineMat = new THREE.MeshBasicMaterial({ color: th.wallAccent, transparent: true, opacity: 0.36 });
    const midLineEW = new THREE.Mesh(new THREE.PlaneGeometry(arena.halfW * 2, 0.14), lineMat);
    midLineEW.rotation.x = -Math.PI / 2;
    midLineEW.position.y = 0.01;
    this.arenaGroup.add(midLineEW);
    if (arena.id === 'aim_lab') {
      const midLineNS = new THREE.Mesh(new THREE.PlaneGeometry(0.14, arena.halfD * 2), lineMat);
      midLineNS.rotation.x = -Math.PI / 2;
      midLineNS.position.y = 0.01;
      this.arenaGroup.add(midLineNS);
    }

    // Outer perimeter walls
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

    // Style-coded cover materials (Lambert for high FPS)
    const mats = {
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
      group, legL, legR, upper, head, shieldMat, visorMat, muzzleFlashMesh, beacon,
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
   * Pre-allocate tracer lines & impact particle meshes once at startup.
   * Zero GPU allocations / GC pauses during high-RPM gunfights!
   */
  _buildFxPools() {
    // 1. Tracer pool (36 reusable line segments — easily supports 11-pellet shotgun blasts!)
    this.tracerPool = [];
    this.tracerCursor = 0;
    for (let i = 0; i < 36; i++) {
      const positions = new Float32Array(6);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85 });
      const mesh = new THREE.Line(geom, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracerPool.push({ mesh, positions, life: 0, maxLife: 0.065 });
    }

    // 2. Particle pool (80 reusable impact sparks sharing 1 geometry & 5 materials)
    const sharedBoxGeom = new THREE.BoxGeometry(0.055, 0.055, 0.055);
    this.particleMats = {
      crack: new THREE.MeshBasicMaterial({ color: 0x60a5fa }),
      head: new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
      shield: new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      hp: new THREE.MeshBasicMaterial({ color: 0xf43f5e }),
      wall: new THREE.MeshBasicMaterial({ color: 0xcbd5e1 }),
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

    let sx, sy, sz;
    if (isPlayer) {
      this._muzzleVec.set(0, 0.02, -0.5);
      this.vmRoot.localToWorld(this._muzzleVec);
      sx = this._muzzleVec.x;
      sy = this._muzzleVec.y;
      sz = this._muzzleVec.z;
      // Only trigger muzzle flash mesh in hipfire — keep ADS sight picture crystal clear
      if (adsBlend < 0.35) {
        this.vmFlashTimer = 0.02;
        this.vmFlashMesh.rotation.z = Math.random() * Math.PI;
      }
      // While ADSing, push tracer start further downrange so it doesn't flash across the reticle
      if (adsBlend > 0.35) {
        const dx = ex - sx, dy = ey - sy, dz = ez - sz;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const offset = Math.min(dist * 0.4, 2.4 * adsBlend);
        sx += (dx / dist) * offset;
        sy += (dy / dist) * offset;
        sz += (dz / dist) * offset;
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

    // Recycle pooled tracer line(s) — supports 11-pellet star shotgun blasts!
    const targets = (shotInfo.pelletPoints && shotInfo.pelletPoints.length > 0)
      ? shotInfo.pelletPoints
      : [{ x: ex, y: ey, z: ez }];
    const isMulti = targets.length > 1;
    const baseOp = isPlayer
      ? ((isMulti ? 0.56 : 0.78) - adsBlend * (isMulti ? 0.25 : 0.45))
      : (isMulti ? 0.58 : 0.78);

    for (let k = 0; k < targets.length; k++) {
      const pt = targets[k];
      const tr = this.tracerPool[this.tracerCursor];
      this.tracerCursor = (this.tracerCursor + 1) % this.tracerPool.length;
      tr.positions[0] = sx; tr.positions[1] = sy; tr.positions[2] = sz;
      tr.positions[3] = pt.x; tr.positions[4] = pt.y; tr.positions[5] = pt.z;
      tr.mesh.geometry.attributes.position.needsUpdate = true;
      tr.mesh.material.color.setHex(shotInfo.weapon.tracerColor);
      tr.baseOpacity = baseOp;
      tr.mesh.material.opacity = baseOp;
      tr.mesh.visible = true;
      tr.life = tr.maxLife;
    }

    // Recycle pooled impact sparks
    const count = shotInfo.brokeShield ? 14 : shotInfo.hit ? 5 : 2;
    const matKey = shotInfo.brokeShield
      ? 'crack'
      : shotInfo.isHeadshot
        ? 'head'
        : shotInfo.hit
          ? (shotInfo.hitShield ? 'shield' : 'hp')
          : 'wall';
    const mat = this.particleMats[matKey];
    const speed = shotInfo.brokeShield ? 5.5 : 3.2;
    const maxLife = shotInfo.brokeShield ? 0.38 : 0.19;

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

    const speed = Math.hypot(fighter.vel.x, fighter.vel.z);
    const stride = fighter.grounded && speed > 0.6 && !fighter.sliding ? Math.sin(performance.now() * 0.012) * 0.45 : 0;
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

  render(player, enemiesOrBot, intentsOrStr, dt, alpha = 1, liveYaw = player.yaw, livePitch = player.pitch, teammate = null, spectator = null) {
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

    // Dynamic FOV (per-weapon 1x / 2x / 3x Scope zoom!)
    const weapon = WEAPONS[player.weaponId];
    const scopeId = normalizeScopeId(player.weaponScopes?.[player.weaponId]);
    const scopeCfg = SCOPES[scopeId];
    const adsFovMult = scopeCfg ? scopeCfg.fovMult : weapon.adsFovMult;
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const speedFovBoost = Math.max(0, (speed - 6.0) * 1.35);
    const targetFov = spectating
      ? this.baseFov
      : (this.baseFov + speedFovBoost) * (1 - player.adsBlend * (1 - adsFovMult));
    const prevFov = this.camera.fov;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
    if (Math.abs(this.camera.fov - prevFov) > 0.005) {
      this.camera.updateProjectionMatrix();
    }

    // 2. Update First-Person Viewmodel (seamlessly transitions into 2x Bruiser / 3x Ranger HCOG housing when ADS!)
    const inHcogOverlay = (scopeId === '2x' || scopeId === '3x') && player.adsBlend > 0.62;
    this.vmRoot.visible = player.alive && !inHcogOverlay;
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

    // 4. Update Pooled Tracers (in-place, zero allocations)
    for (let i = 0; i < this.tracerPool.length; i++) {
      const t = this.tracerPool[i];
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.mesh.visible = false;
      } else {
        t.mesh.material.opacity = (t.life / t.maxLife) * (t.baseOpacity || 0.78);
      }
    }

    // 5. Update Pooled Particles (scale down smoothly instead of cloning transparent materials)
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

    this.renderer.render(this.scene, this.camera);
  }

  _renderSpectator(spectator, dt, alpha) {
    const { botA, botB, intentA, intentB, camMode = 0 } = spectator;
    this.vmRoot.visible = false;

    // Render Blue Bot (teammateRig) vs Red Bot (enemyRigs[0]), hide second enemy rig
    this._updateCombatantRig(this.teammateRig, botA, intentA || '', dt, alpha);
    this._updateCombatantRig(this.enemyRigs[0], botB, intentB || '', dt, alpha);
    this.enemyRigs[1].group.visible = false;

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

    const lerp = Math.min(1, dt * 6.5);
    this._specPos.x += (desiredPosX - this._specPos.x) * lerp;
    this._specPos.y += (desiredPosY - this._specPos.y) * lerp;
    this._specPos.z += (desiredPosZ - this._specPos.z) * lerp;
    this._specTarget.x += (lookX - this._specTarget.x) * lerp;
    this._specTarget.y += (lookY - this._specTarget.y) * lerp;
    this._specTarget.z += (lookZ - this._specTarget.z) * lerp;

    this.camera.position.copy(this._specPos);
    this.camera.lookAt(this._specTarget);
    if (Math.abs(this.camera.fov - 75) > 0.05) {
      this.camera.fov += (75 - this.camera.fov) * Math.min(1, dt * 10);
      this.camera.updateProjectionMatrix();
    }

    // Update Pooled Tracers & Particles
    for (let i = 0; i < this.tracerPool.length; i++) {
      const t = this.tracerPool[i];
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) t.mesh.visible = false;
      else t.mesh.material.opacity = (t.life / t.maxLife) * (t.baseOpacity || 0.78);
    }
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) p.mesh.visible = false;
      else {
        p.vy -= 12 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.scale.setScalar(Math.max(0.15, p.life / p.maxLife));
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
