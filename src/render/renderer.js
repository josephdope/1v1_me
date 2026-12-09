import * as THREE from '../../vendor/three.module.min.js';
import { WEAPONS } from '../sim/constants.js';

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

    this.camera = new THREE.PerspectiveCamera(this.baseFov, window.innerWidth / window.innerHeight, 0.08, 120);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this._setupLighting();
    this._buildArenaMeshes(arena);
    this._buildBotMesh();
    this._buildViewModel();
    this._buildFxPools();

    // Scratch vectors to avoid per-shot allocations
    this._muzzleVec = new THREE.Vector3();
    this._projVec = new THREE.Vector3();

    this.vmFlashTimer = 0;
    this.botFlashTimer = 0;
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

  _makeGridTexture(baseHex, lineHex, accentHex = null, repeat = 1) {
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
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = 4;
    return tex;
  }

  _buildArenaMeshes(arena) {
    // Lightweight MeshLambertMaterial for fast static arena shading
    const floorTex = this._makeGridTexture('#1c2433', '#2d3b52', null, 18);
    const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(arena.halfW * 2, arena.halfD * 2), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Center duel line stripe
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xff5a36, transparent: true, opacity: 0.4 });
    const midLine = new THREE.Mesh(new THREE.PlaneGeometry(arena.halfW * 2, 0.14), lineMat);
    midLine.rotation.x = -Math.PI / 2;
    midLine.position.y = 0.01;
    this.scene.add(midLine);

    // Outer perimeter walls
    const wallTex = this._makeGridTexture('#182130', '#2a3952', '#ff5a36', 6);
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
      this.scene.add(m);
    }

    // Style-coded cover materials (Lambert for high FPS)
    const mats = {
      pillar: new THREE.MeshLambertMaterial({ map: this._makeGridTexture('#2a3548', '#425573', '#38bdf8', 1) }),
      cover: new THREE.MeshLambertMaterial({ map: this._makeGridTexture('#2e3848', '#46546b', '#f59e0b', 1) }),
      crate: new THREE.MeshLambertMaterial({ map: this._makeGridTexture('#364152', '#52627a', '#ff5a36', 1) }),
      bounce: new THREE.MeshLambertMaterial({ map: this._makeGridTexture('#1f3247', '#38bdf8', '#38bdf8', 2) }),
      deck: new THREE.MeshLambertMaterial({ map: this._makeGridTexture('#252f40', '#3d4f6b', '#fbbf24', 2) }),
    };

    for (const b of arena.boxes) {
      const w = b.maxX - b.minX;
      const h = b.maxY - b.minY;
      const d = b.maxZ - b.minZ;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats[b.style] || mats.cover);
      mesh.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // Ramps
    const rampTex = this._makeGridTexture('#2b3648', '#4b5f7d', '#fbbf24', 2);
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
      this.scene.add(mesh);
    }
  }

  _buildBotMesh() {
    this.botGroup = new THREE.Group();

    const armorMat = new THREE.MeshLambertMaterial({ color: 0x262e3d });
    const trimMat = new THREE.MeshLambertMaterial({ color: 0xe63946, emissive: 0x44060c });
    this.botShieldMat = new THREE.MeshLambertMaterial({
      color: 0x60a5fa,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.9,
    });
    this.botVisorMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    this.botLegL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.24), armorMat);
    this.botLegL.position.set(-0.16, 0.36, 0);
    this.botLegL.castShadow = true;
    this.botLegR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.24), armorMat);
    this.botLegR.position.set(0.16, 0.36, 0);
    this.botLegR.castShadow = true;

    this.botUpper = new THREE.Group();
    this.botUpper.position.y = 0.72;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.64, 0.34), armorMat);
    torso.position.y = 0.32;
    torso.castShadow = true;
    this.botUpper.add(torso);

    const shieldCore = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.37), this.botShieldMat);
    shieldCore.position.set(0, 0.42, 0);
    this.botUpper.add(shieldCore);

    const padL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.36), trimMat);
    padL.position.set(-0.36, 0.52, 0);
    const padR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.36), trimMat);
    padR.position.set(0.36, 0.52, 0);
    this.botUpper.add(padL, padR);

    // Head + Glowing Visor (attached directly to botGroup so its 3D center
    // matches the exact headshot hitbox y = currentHeight - 0.19 in all stances)
    this.botHead = new THREE.Group();
    this.botHead.position.y = 1.61;
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.36), armorMat);
    helmet.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.08), this.botVisorMat);
    visor.position.set(0, 0.02, -0.17);
    this.botHead.add(helmet, visor);

    const gunMat = new THREE.MeshLambertMaterial({ color: 0x111827 });
    this.botGun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.62), gunMat);
    this.botGun.position.set(0.30, 0.36, -0.38);
    this.botUpper.add(this.botGun);

    // Subtle emissive flash mesh (replaces expensive dynamic PointLight)
    this.botMuzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0.62 })
    );
    this.botMuzzleFlashMesh.position.set(0.30, 0.36, -0.74);
    this.botMuzzleFlashMesh.visible = false;
    this.botUpper.add(this.botMuzzleFlashMesh);

    this.botGroup.add(this.botLegL, this.botLegR, this.botUpper, this.botHead);
    this.scene.add(this.botGroup);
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

    const opticFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.055, 0.06), bodyMat);
    opticFrameL.position.set(-0.032, 0.096, 0.04);
    const opticFrameR = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.055, 0.06), bodyMat);
    opticFrameR.position.set(0.032, 0.096, 0.04);

    // Subtle translucent muzzle flash (kept small so ADS visibility stays crystal clear)
    this.vmFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.022, 0),
      new THREE.MeshBasicMaterial({ color: 0xffdc96, transparent: true, opacity: 0.38 })
    );
    this.vmFlashMesh.position.set(0, 0.015, -0.54);
    this.vmFlashMesh.visible = false;

    this.vmRoot.add(this.vmReceiver, this.vmBarrel, mag, rail, opticFrameL, opticFrameR, this.vmFlashMesh);
  }

  /**
   * Pre-allocate tracer lines & impact particle meshes once at startup.
   * Zero GPU allocations / GC pauses during high-RPM gunfights!
   */
  _buildFxPools() {
    // 1. Tracer pool (20 reusable line segments)
    this.tracerPool = [];
    this.tracerCursor = 0;
    for (let i = 0; i < 20; i++) {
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

  spawnShotFX(shotInfo, isPlayer) {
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
      this.botFlashTimer = 0.035;
      this.botMuzzleFlashMesh.rotation.z = Math.random() * Math.PI;
    }

    // Recycle pooled tracer line
    const tr = this.tracerPool[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracerPool.length;
    tr.positions[0] = sx; tr.positions[1] = sy; tr.positions[2] = sz;
    tr.positions[3] = ex; tr.positions[4] = ey; tr.positions[5] = ez;
    tr.mesh.geometry.attributes.position.needsUpdate = true;
    tr.mesh.material.color.setHex(shotInfo.weapon.tracerColor);
    tr.baseOpacity = isPlayer ? (0.78 - adsBlend * 0.45) : 0.78;
    tr.mesh.material.opacity = tr.baseOpacity;
    tr.mesh.visible = true;
    tr.life = tr.maxLife;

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

  render(player, bot, botIntent, dt, alpha = 1, liveYaw = player.yaw, livePitch = player.pitch) {
    // 1. Interpolated FPS Camera + live per-frame mouse look (silky smooth at 120Hz+)
    const px = player.prevPos.x + (player.pos.x - player.prevPos.x) * alpha;
    const py = player.prevPos.y + (player.pos.y - player.prevPos.y) * alpha;
    const pz = player.prevPos.z + (player.pos.z - player.prevPos.z) * alpha;
    const eyeH = player.prevEyeHeight + (player.eyeHeight - player.prevEyeHeight) * alpha;

    this.camera.position.set(px, py + eyeH, pz);
    this.camera.rotation.y = liveYaw;
    this.camera.rotation.x = Math.max(-1.48, Math.min(1.48, livePitch + (player.recoilPunchPitch || 0)));
    this.camera.rotation.z = player.recoilPunchRoll || 0;

    // Dynamic FOV (only call updateProjectionMatrix when FOV meaningfully changed)
    const weapon = WEAPONS[player.weaponId];
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const speedFovBoost = Math.max(0, (speed - 6.0) * 1.35);
    const targetFov = (this.baseFov + speedFovBoost) * (1 - player.adsBlend * (1 - weapon.adsFovMult));
    const prevFov = this.camera.fov;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
    if (Math.abs(this.camera.fov - prevFov) > 0.005) {
      this.camera.updateProjectionMatrix();
    }

    // 2. Update First-Person Viewmodel
    const isCarbine = player.weaponId === 'm301';
    this.vmBarrel.scale.y = isCarbine ? 1.55 : 0.9;
    this.vmBarrel.position.z = isCarbine ? -0.39 : -0.29;
    this.vmAccentMat.color.setHex(isCarbine ? 0x38bdf8 : 0xff8c38);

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

    // 3. Interpolated Bot 3D Mesh
    this.botGroup.visible = bot.alive;
    if (bot.alive) {
      const bx = bot.prevPos.x + (bot.pos.x - bot.prevPos.x) * alpha;
      const by = bot.prevPos.y + (bot.pos.y - bot.prevPos.y) * alpha;
      const bz = bot.prevPos.z + (bot.pos.z - bot.prevPos.z) * alpha;
      this.botGroup.position.set(bx, by, bz);
      this.botGroup.rotation.y = bot.yaw;

      const crouchScale = bot.currentHeight / 1.8;
      // Align torso & legs strictly below the neck, and lock head to exact hitbox height
      this.botLegL.scale.y = crouchScale;
      this.botLegR.scale.y = crouchScale;
      this.botLegL.position.y = 0.36 * crouchScale;
      this.botLegR.position.y = 0.36 * crouchScale;
      this.botUpper.scale.y = Math.max(0.65, crouchScale);
      this.botUpper.position.y = Math.max(0.28, bot.currentHeight - 0.36 - 0.64 * this.botUpper.scale.y);
      this.botUpper.rotation.x = bot.sliding ? 0.28 : (bot.crouching ? 0.08 : 0);
      this.botHead.position.y = bot.currentHeight - 0.19;
      this.botHead.rotation.x = bot.pitch * 0.6;

      const botSpeed = Math.hypot(bot.vel.x, bot.vel.z);
      const stride = bot.grounded && botSpeed > 0.6 && !bot.sliding ? Math.sin(performance.now() * 0.012) * 0.45 : 0;
      this.botLegL.rotation.x = stride;
      this.botLegR.rotation.x = -stride;

      const shieldFrac = bot.shield / 100;
      this.botShieldMat.emissiveIntensity = shieldFrac > 0 ? 0.35 + shieldFrac * 1.1 : 0.02;
      this.botShieldMat.color.setHex(shieldFrac > 0 ? 0x60a5fa : 0x334155);

      const isPush = botIntent === 'PUSHING CRACK' || botIntent === 'CLOSING GAP';
      this.botVisorMat.color.setHex(isPush ? 0xff4d4d : 0x38bdf8);

      if (this.botFlashTimer > 0) {
        this.botFlashTimer -= dt;
        this.botMuzzleFlashMesh.visible = this.botFlashTimer > 0;
      } else if (this.botMuzzleFlashMesh.visible) {
        this.botMuzzleFlashMesh.visible = false;
      }
    }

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
}
