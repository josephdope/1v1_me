import * as THREE from '../../vendor/three.module.min.js';
import { getEyePosition } from '../sim/fighter.js';
import { WEAPONS } from '../sim/constants.js';

/**
 * Three.js 3D Renderer for the 1v1 Arena, Stylized Bot Combatant,
 * First-Person Weapon Viewmodel, Tracers, and Impact Particles.
 */
export class ArenaRenderer {
  constructor(canvas, arena) {
    this.arena = arena;
    this.baseFov = 100; // Classic Apex 100-110 FOV feel

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

    this.tracers = [];
    this.particles = [];
    this.bobPhase = 0;

    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  setBaseFov(fov) {
    this.baseFov = fov;
  }

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0xbbe0ff, 0x263244, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4e0, 1.35);
    sun.position.set(16, 28, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x46b3ff, 0.45);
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
    tex.anisotropy = 8;
    return tex;
  }

  _buildArenaMeshes(arena) {
    // Floor
    const floorTex = this._makeGridTexture('#1c2433', '#2d3b52', null, 18);
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.78, metalness: 0.1 });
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
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.65, metalness: 0.2 });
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

    // Style-coded cover materials
    const mats = {
      pillar: new THREE.MeshStandardMaterial({ map: this._makeGridTexture('#2a3548', '#425573', '#38bdf8', 1), roughness: 0.5, metalness: 0.25 }),
      cover: new THREE.MeshStandardMaterial({ map: this._makeGridTexture('#2e3848', '#46546b', '#f59e0b', 1), roughness: 0.65, metalness: 0.18 }),
      crate: new THREE.MeshStandardMaterial({ map: this._makeGridTexture('#364152', '#52627a', '#ff5a36', 1), roughness: 0.6, metalness: 0.15 }),
      bounce: new THREE.MeshStandardMaterial({ map: this._makeGridTexture('#1f3247', '#38bdf8', '#38bdf8', 2), roughness: 0.4, metalness: 0.35 }),
      deck: new THREE.MeshStandardMaterial({ map: this._makeGridTexture('#252f40', '#3d4f6b', '#fbbf24', 2), roughness: 0.7, metalness: 0.15 }),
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

    // Ramps (exact wedge ExtrudeGeometry matching physics slopes)
    const rampTex = this._makeGridTexture('#2b3648', '#4b5f7d', '#fbbf24', 2);
    const rampMat = new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.55, metalness: 0.2 });

    for (const r of arena.ramps) {
      const width = r.maxX - r.minX;
      const depth = r.maxZ - r.minZ;
      // Build exact triangle prism geometry
      const geom = new THREE.BufferGeometry();
      const yMinZ = r.highEnd === 'min' ? r.height : 0;
      const yMaxZ = r.highEnd === 'max' ? r.height : 0;

      const x0 = r.minX, x1 = r.maxX, z0 = r.minZ, z1 = r.maxZ;
      const verts = [];
      const pushTri = (a, b, c) => { verts.push(...a, ...b, ...c); };

      const p00b = [x0, 0, z0], p10b = [x1, 0, z0], p01b = [x0, 0, z1], p11b = [x1, 0, z1];
      const p00t = [x0, yMinZ, z0], p10t = [x1, yMinZ, z0], p01t = [x0, yMaxZ, z1], p11t = [x1, yMaxZ, z1];

      // Sloped top surface
      pushTri(p00t, p01t, p11t);
      pushTri(p00t, p11t, p10t);
      // Side walls
      if (yMinZ > 0) {
        pushTri(p00b, p10b, p10t);
        pushTri(p00b, p10t, p00t);
      }
      if (yMaxZ > 0) {
        pushTri(p01b, p11t, p11b);
        pushTri(p01b, p01t, p11t);
      }
      // Left & right triangular faces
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

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x262e3d, roughness: 0.42, metalness: 0.55 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.35, metalness: 0.3, emissive: 0x550810, emissiveIntensity: 0.45 });
    this.botShieldMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    this.botVisorMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.4,
      roughness: 0.15,
    });

    // Legs
    this.botLegL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.24), armorMat);
    this.botLegL.position.set(-0.16, 0.36, 0);
    this.botLegL.castShadow = true;
    this.botLegR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.72, 0.24), armorMat);
    this.botLegR.position.set(0.16, 0.36, 0);
    this.botLegR.castShadow = true;

    // Upper body pivot (drops smoothly when bot crouches/slides)
    this.botUpper = new THREE.Group();
    this.botUpper.position.y = 0.72;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.64, 0.34), armorMat);
    torso.position.y = 0.32;
    torso.castShadow = true;
    this.botUpper.add(torso);

    // Chest shield bar indicator (glows blue/purple while shielded!)
    const shieldCore = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.37), this.botShieldMat);
    shieldCore.position.set(0, 0.42, 0);
    this.botUpper.add(shieldCore);

    // Shoulder pads
    const padL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.36), trimMat);
    padL.position.set(-0.36, 0.52, 0);
    const padR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.36), trimMat);
    padR.position.set(0.36, 0.52, 0);
    this.botUpper.add(padL, padR);

    // Head + Glowing Visor
    this.botHead = new THREE.Group();
    this.botHead.position.y = 0.84;
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.36), armorMat);
    helmet.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.08), this.botVisorMat);
    visor.position.set(0, 0.02, -0.17);
    this.botHead.add(helmet, visor);
    this.botUpper.add(this.botHead);

    // Bot weapon barrel
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3, metalness: 0.7 });
    this.botGun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.62), gunMat);
    this.botGun.position.set(0.30, 0.36, -0.38);
    this.botUpper.add(this.botGun);

    this.botMuzzleFlash = new THREE.PointLight(0xffaa33, 0, 5);
    this.botMuzzleFlash.position.set(0.30, 0.38, -0.78);
    this.botUpper.add(this.botMuzzleFlash);

    this.botGroup.add(this.botLegL, this.botLegR, this.botUpper);
    this.scene.add(this.botGroup);
  }

  _buildViewModel() {
    this.vmRoot = new THREE.Group();
    this.camera.add(this.vmRoot);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e2532, roughness: 0.38, metalness: 0.65 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x111622, roughness: 0.75, metalness: 0.2 });
    this.vmAccentMat = new THREE.MeshStandardMaterial({
      color: 0xff8c38,
      emissive: 0xff6b1a,
      emissiveIntensity: 0.6,
      roughness: 0.3,
    });

    // Receiver
    this.vmReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.115, 0.44), bodyMat);
    // Barrel
    this.vmBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.28, 10), gripMat);
    this.vmBarrel.rotation.x = Math.PI / 2;
    this.vmBarrel.position.set(0, 0.02, -0.32);

    // Magazine
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.075), gripMat);
    mag.position.set(0, -0.11, -0.04);
    mag.rotation.x = 0.18;

    // Accent rail + Holo-sight frame
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.30), this.vmAccentMat);
    rail.position.set(0, 0.064, -0.02);

    const opticFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.055, 0.06), bodyMat);
    opticFrameL.position.set(-0.032, 0.096, 0.04);
    const opticFrameR = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.055, 0.06), bodyMat);
    opticFrameR.position.set(0.032, 0.096, 0.04);
    const opticDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0045, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    opticDot.position.set(0, 0.096, 0.04);

    this.vmMuzzleLight = new THREE.PointLight(0xffb84d, 0, 3.5);
    this.vmMuzzleLight.position.set(0, 0.03, -0.52);

    this.vmRoot.add(this.vmReceiver, this.vmBarrel, mag, rail, opticFrameL, opticFrameR, opticDot, this.vmMuzzleLight);
  }

  spawnShotFX(shotInfo, isPlayer) {
    const start = isPlayer
      ? this._getPlayerMuzzleWorld()
      : new THREE.Vector3(shotInfo.origin.x, shotInfo.origin.y - 0.14, shotInfo.origin.z);
    const end = new THREE.Vector3(shotInfo.hitPoint.x, shotInfo.hitPoint.y, shotInfo.hitPoint.z);

    // Tracer beam
    const geom = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({
      color: shotInfo.weapon.tracerColor,
      transparent: true,
      opacity: 0.85,
    });
    const line = new THREE.Line(geom, mat);
    this.scene.add(line);
    this.tracers.push({ mesh: line, life: 0.065, maxLife: 0.065 });

    if (isPlayer) {
      this.vmMuzzleLight.intensity = 2.6;
    } else {
      this.botMuzzleFlash.intensity = 3.2;
    }

    // Impact sparks / shield burst
    const count = shotInfo.brokeShield ? 18 : shotInfo.hit ? 6 : 3;
    const color = shotInfo.brokeShield
      ? 0x60a5fa
      : shotInfo.isHeadshot
        ? 0xfacc15
        : shotInfo.hit
          ? (shotInfo.hitShield ? 0x38bdf8 : 0xf43f5e)
          : 0xcbd5e1;

    for (let i = 0; i < count; i++) {
      const pMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.055, 0.055),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 })
      );
      pMesh.position.copy(end);
      const speed = shotInfo.brokeShield ? 5.5 : 3.2;
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * speed,
        Math.random() * speed * 0.9,
        (Math.random() - 0.5) * speed
      );
      this.scene.add(pMesh);
      this.particles.push({ mesh: pMesh, vel, life: shotInfo.brokeShield ? 0.42 : 0.2, maxLife: shotInfo.brokeShield ? 0.42 : 0.2 });
    }
  }

  _getPlayerMuzzleWorld() {
    const local = new THREE.Vector3(0, 0.02, -0.5);
    this.vmRoot.localToWorld(local);
    return local;
  }

  projectToScreen(worldPos) {
    const v = new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z);
    v.project(this.camera);
    if (v.z > 1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  render(player, bot, botIntent, dt) {
    // 1. Update FPS Camera
    const eye = getEyePosition(player);
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.rotation.y = player.yaw;
    this.camera.rotation.x = player.pitch;

    // Dynamic FOV (Apex speed-boost kick on slide + smooth zoom on ADS)
    const weapon = WEAPONS[player.weaponId];
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const speedFovBoost = Math.max(0, (speed - 6.0) * 1.35);
    const targetFov = (this.baseFov + speedFovBoost) * (1 - player.adsBlend * (1 - weapon.adsFovMult));
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
    this.camera.updateProjectionMatrix();

    // 2. Update First-Person Viewmodel
    const isCarbine = player.weaponId === 'm301';
    this.vmBarrel.scale.y = isCarbine ? 1.55 : 0.9;
    this.vmBarrel.position.z = isCarbine ? -0.39 : -0.29;
    this.vmAccentMat.color.setHex(isCarbine ? 0x38bdf8 : 0xff8c38);
    this.vmAccentMat.emissive.setHex(isCarbine ? 0x0284c7 : 0xff5a1f);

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
    // Apex-style slide weapon canting!
    const targetRoll = player.sliding ? -0.34 : 0;
    const reloadPitch = player.reloadTimer > 0 ? -0.42 : 0;
    this.vmRoot.rotation.z += (targetRoll - this.vmRoot.rotation.z) * Math.min(1, dt * 12);
    this.vmRoot.rotation.x = player.recoilKick * 0.09 + reloadPitch;
    this.vmMuzzleLight.intensity = Math.max(0, this.vmMuzzleLight.intensity - dt * 36);

    // 3. Update Bot 3D Mesh
    this.botGroup.visible = bot.alive;
    if (bot.alive) {
      this.botGroup.position.set(bot.pos.x, bot.pos.y, bot.pos.z);
      this.botGroup.rotation.y = bot.yaw;

      const crouchScale = bot.currentHeight / 1.8;
      this.botUpper.position.y = 0.72 * crouchScale;
      this.botUpper.rotation.x = bot.sliding ? 0.35 : (bot.crouching ? 0.12 : 0);
      this.botHead.rotation.x = bot.pitch * 0.6;

      // Leg stride animation
      const botSpeed = Math.hypot(bot.vel.x, bot.vel.z);
      const stride = bot.grounded && botSpeed > 0.6 && !bot.sliding ? Math.sin(performance.now() * 0.012) * 0.45 : 0;
      this.botLegL.rotation.x = stride;
      this.botLegR.rotation.x = -stride;

      // Shield glow reflects real-time bot shield!
      const shieldFrac = bot.shield / 100;
      this.botShieldMat.emissiveIntensity = shieldFrac > 0 ? 0.35 + shieldFrac * 1.1 : 0.02;
      this.botShieldMat.color.setHex(shieldFrac > 0 ? 0x60a5fa : 0x334155);

      // Visor color subtly telegraphs aggressive push vs normal
      const isPush = botIntent === 'PUSHING CRACK' || botIntent === 'CLOSING GAP';
      this.botVisorMat.color.setHex(isPush ? 0xff4d4d : 0x38bdf8);
      this.botVisorMat.emissive.setHex(isPush ? 0xe11d48 : 0x0ea5e9);

      this.botMuzzleFlash.intensity = Math.max(0, this.botMuzzleFlash.intensity - dt * 36);
    }

    // 4. Update Tracers & Particles
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.mesh.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        t.mesh.material.opacity = (t.life / t.maxLife) * 0.85;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 12 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.material.opacity = p.life / p.maxLife;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
