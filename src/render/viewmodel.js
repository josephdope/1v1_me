import * as THREE from '../../vendor/three.module.min.js';
import { createViewmodelConfig } from './viewmodelConfig.js';
import { createOpticConfig } from './opticConfig.js';
import { OpenFrameOptic } from './openFrameOptic.js';
import { PrecisionOptic } from './precisionOptic.js';
import { ArmRig } from './handRig.js';
import {
  applyEasing,
  computeTimeline,
  createReloadConfig,
  remap,
} from './reloadConfig.js';

const DEG = Math.PI / 180;
const SWITCH_TIME = 0.46;
const NEAR = 0.01;

const STYLE_WIDTH = { smg: 1.0, carbine: 0.95, heavy_ar: 1.12, pdw: 0.92, revolver: 0.8, shotgun: 1.2 };

/** Tapered solid; back (larger z) and front cross-sections are centred on xB/xF with their top at topB/topF. */
function taperedSolid({ wB, wF, hB, hF, zB, zF, topB = 0, topF = 0, xB = 0, xF = 0 }) {
  const c = [
    [xB - wB / 2, topB, zB], [xB + wB / 2, topB, zB], [xB + wB / 2, topB - hB, zB], [xB - wB / 2, topB - hB, zB],
    [xF - wF / 2, topF, zF], [xF + wF / 2, topF, zF], [xF + wF / 2, topF - hF, zF], [xF - wF / 2, topF - hF, zF],
  ].map((p) => new THREE.Vector3(...p));
  const centre = new THREE.Vector3();
  c.forEach((p) => centre.add(p));
  centre.multiplyScalar(1 / 8);

  const quads = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]];
  const positions = [];
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const mid = new THREE.Vector3();
  for (const q of quads) {
    const a = c[q[0]];
    let b = c[q[1]];
    const cc = c[q[2]];
    let d = c[q[3]];
    ab.subVectors(b, a);
    ac.subVectors(cc, a);
    normal.crossVectors(ab, ac);
    mid.copy(a).add(b).add(cc).add(d).multiplyScalar(0.25).sub(centre);
    if (normal.dot(mid) < 0) [b, d] = [d, b];
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, cc.x, cc.y, cc.z, a.x, a.y, a.z, cc.x, cc.y, cc.z, d.x, d.y, d.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dedicated first-person viewmodel: own scene, camera and FOV, rendered after the world with a
 * cleared depth buffer. Modular weapon components (body, mag well, detachable magazine, grip,
 * optics, moving bolt/charging handle) plus articulated 2-bone IK first-person hands & forearms.
 */
export class Viewmodel {
  constructor(aspect) {
    this.cfg = createViewmodelConfig();
    this.aspect = aspect;
    this.visible = true;
    this.adsT = 0;
    this.adsEase = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.cfg.hipFov, aspect, NEAR, 8);

    this.scene.add(new THREE.AmbientLight(0xd6e0f2, 1.25));
    this.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x2a3446, 0.9));
    const key = new THREE.DirectionalLight(0xfff1dc, 1.8);
    key.position.set(-0.5, 1.0, 0.7);
    this.scene.add(key);

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.bobPhase = 0;
    this.switchTimer = 0;
    this.lastWeaponId = null;
    this.flashTimer = 0;
    this.roll = 0;

    // Reload configuration & Dev Editor preview state
    this.reloadConfigs = {};
    this.reloadCfg = createReloadConfig('viper9');
    this.reloadEditor = {
      mode: 'live', // 'live' | 'preview'
      variant: 'empty', // 'tactical' | 'empty'
      playing: false,
      paused: false,
      progress: 0, // 0..1 normalized
      speed: 1.0,
    };
    this._previewSoundMask = new Set();
    this._liveSoundMask = new Set();
    this._lastLiveReloadActive = false;
    this._lastLiveWeaponId = null;
    this._reloadSfxCallback = null;

    // Scratch math objects
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._hipQ = new THREE.Quaternion();
    this._adsQ = new THREE.Quaternion();
    this._anchorQ = new THREE.Quaternion();
    this._pertQ = new THREE.Quaternion();
    this._hipPos = new THREE.Vector3();
    this._adsPos = new THREE.Vector3();
    this._pos = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this._tmp3 = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
    this._tmpQ2 = new THREE.Quaternion();
    this._tmpQ3 = new THREE.Quaternion();
    this._tmpMat = new THREE.Matrix4();
    this._tmpMat2 = new THREE.Matrix4();
    this._gunReloadPos = new THREE.Vector3();
    this._gunReloadQ = new THREE.Quaternion();
    this._rWristPos = new THREE.Vector3();
    this._rWristQ = new THREE.Quaternion();
    this._lWristPos = new THREE.Vector3();
    this._lWristQ = new THREE.Quaternion();
    this._lSupportPos = new THREE.Vector3();
    this._lSupportQ = new THREE.Quaternion();
    this._lRetrievePos = new THREE.Vector3();
    this._lRetrieveQ = new THREE.Quaternion();
    this._lMagReadyPos = new THREE.Vector3();
    this._lMagReadyQ = new THREE.Quaternion();
    this._lMagEntryPos = new THREE.Vector3();
    this._lMagEntryQ = new THREE.Quaternion();
    this._lMagSeatPos = new THREE.Vector3();
    this._lMagSeatQ = new THREE.Quaternion();
    this._lHandlePos = new THREE.Vector3();
    this._lHandleQ = new THREE.Quaternion();
    this._magSeatRootPos = new THREE.Vector3();
    this._magSeatRootQ = new THREE.Quaternion();
    this._magEntryRootPos = new THREE.Vector3();
    this._magEntryRootQ = new THREE.Quaternion();
    this._magReadyRootPos = new THREE.Vector3();
    this._magReadyRootQ = new THREE.Quaternion();
    this._magRetrieveRootPos = new THREE.Vector3();
    this._magRetrieveRootQ = new THREE.Quaternion();
    this._magHoldOffsetPos = new THREE.Vector3();
    this._magHoldOffsetQ = new THREE.Quaternion();
    this._magHoldInvPos = new THREE.Vector3();
    this._magHoldInvQ = new THREE.Quaternion();
    this._lShoulder = new THREE.Vector3();
    this._rShoulder = new THREE.Vector3();

    this._ads = {
      anchorPos: new THREE.Vector3(), anchorQ: new THREE.Quaternion(),
      px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, fov: 52, dist: 0.55, dur: 0.18,
    };

    this._buildGun();
    this._buildSight();
    this._buildArms();

    this.optics = {
      '2x': new OpenFrameOptic(this.opticMountGroup, createOpticConfig('2x')),
      '3x': new PrecisionOptic(this.opticMountGroup, createOpticConfig('3x')),
    };
    this.activeOptic = null;
    this.setWeaponStyle({ id: 'viper9', accentColor: 0xff8c38, modelStyle: 'smg', barrelScale: 1 });
    this.scopeId = null;
    this.setScope('1x');
  }

  setReloadAudioCallback(fn) {
    this._reloadSfxCallback = fn;
  }

  getReloadConfig(weaponId) {
    if (!this.reloadConfigs[weaponId]) {
      this.reloadConfigs[weaponId] = createReloadConfig(weaponId);
    }
    return this.reloadConfigs[weaponId];
  }

  setAspect(aspect) {
    this.aspect = aspect;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  _mat(color, specular, shininess) {
    return new THREE.MeshPhongMaterial({ color, specular, shininess });
  }

  _createMagazineMesh() {
    const g = new THREE.Group();
    const { darkMat, metalMat } = this.mats;

    // Main magazine body (angled polymer housing)
    const body = new THREE.Mesh(
      taperedSolid({ wB: 0.048, wF: 0.046, hB: 0.15, hF: 0.145, zB: 0.04, zF: -0.04, topB: 0.075, topF: 0.072 }),
      darkMat,
    );
    g.add(body);

    // Side structural grip ribs
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.068), metalMat);
        rib.position.set(s * 0.025, -0.015 - i * 0.024, 0);
        g.add(rib);
      }
    }

    // Flared baseplate bumper pad + weapon accent stripe
    const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.024, 0.092), metalMat);
    basePlate.position.set(0, -0.082, 0);
    g.add(basePlate);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.009, 0.078), this.accentMat);
    stripe.position.set(0, -0.076, 0);
    g.add(stripe);

    // Top metallic feed lips & visible brass round stack
    const feedNeck = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.024, 0.072), metalMat);
    feedNeck.position.set(0, 0.082, 0);
    g.add(feedNeck);

    const brassMat = this._mat(0xd4a44a, 0xffe4a0, 90);
    const topRound = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.064, 8), brassMat);
    topRound.rotation.x = Math.PI / 2;
    topRound.position.set(0, 0.092, -0.002);
    g.add(topRound);

    g.traverse((o) => { o.frustumCulled = false; });
    return g;
  }

  _buildGun() {
    const bodyMat = this._mat(0x3d4859, 0x7585a0, 48);
    const darkMat = this._mat(0x1d232c, 0x3a4658, 30);
    const metalMat = this._mat(0x5a6679, 0xb4c2d8, 70);
    const cavityMat = this._mat(0x0b0e13, 0x1a2029, 12);
    this.accentMat = this._mat(0xff8c38, 0x553311, 26);
    this.mats = { bodyMat, darkMat, metalMat, cavityMat, plateMat: this._mat(0x566176, 0xc4d0e4, 60) };

    this.gun = new THREE.Group();
    this.root.add(this.gun);

    // 1. Main weapon body
    this.bodyGroup = new THREE.Group();
    this.gun.add(this.bodyGroup);

    const rcv = { wB: 0.14, wF: 0.1, hB: 0.12, hF: 0.1, zB: 0.14, zF: -0.34 };
    this.bodyGroup.add(new THREE.Mesh(taperedSolid(rcv), bodyMat));
    this.receiver = rcv;

    // Rear buttstock block
    this.bodyGroup.add(new THREE.Mesh(taperedSolid({
      wB: 0.16, wF: 0.14, hB: 0.13, hF: 0.12, zB: 0.3, zF: 0.14, topB: 0.004, topF: 0,
    }), darkMat));

    // Accent side panels following receiver taper
    for (const side of [-1, 1]) {
      const panel = taperedSolid({
        wB: 0.008, wF: 0.006, hB: 0.07, hF: 0.055, zB: 0.1, zF: -0.3,
        topB: -0.014, topF: -0.012,
        xB: side * (rcv.wB / 2 + 0.003), xF: side * (rcv.wF / 2 + 0.003),
      });
      this.bodyGroup.add(new THREE.Mesh(panel, this.accentMat));
    }

    // Top Picatinny rail
    this.bodyGroup.add(new THREE.Mesh(taperedSolid({
      wB: 0.07, wF: 0.058, hB: 0.014, hF: 0.014, zB: 0.12, zF: -0.32, topB: 0.014, topF: 0.014,
    }), this.mats.plateMat));
    const ridge = new THREE.BoxGeometry(0.066, 0.006, 0.014);
    for (let i = 0; i < 6; i++) {
      const r = new THREE.Mesh(ridge, darkMat);
      r.position.set(0, 0.017, 0.09 - i * 0.07);
      this.bodyGroup.add(r);
    }

    // Front handguard shroud
    this.bodyGroup.add(new THREE.Mesh(taperedSolid({
      wB: 0.105, wF: 0.09, hB: 0.1, hF: 0.085, zB: -0.34, zF: -0.42, topB: 0, topF: -0.004,
    }), bodyMat));

    // Left-side charging handle slot & right-side ejection port recess
    const leftSlot = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.018, 0.15), cavityMat);
    leftSlot.position.set(-0.058, -0.028, -0.18);
    this.bodyGroup.add(leftSlot);

    const ejectionPort = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.032, 0.095), cavityMat);
    ejectionPort.position.set(0.058, -0.025, -0.09);
    this.bodyGroup.add(ejectionPort);

    // 2. Barrel & muzzle assembly
    this.barrelGroup = new THREE.Group();
    this.barrelGroup.position.set(0, -0.032, -0.42);
    const barrelGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.1, 10);
    barrelGeo.rotateX(Math.PI / 2);
    barrelGeo.translate(0, 0, -0.05);
    this.barrelGroup.add(new THREE.Mesh(barrelGeo, darkMat));
    this.gun.add(this.barrelGroup);

    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, -0.1);
    this.barrelGroup.add(this.muzzle);

    this.flash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.022, 0),
      new THREE.MeshBasicMaterial({ color: 0xffdc96, transparent: true, opacity: 0.55 }),
    );
    this.flash.visible = false;
    this.muzzle.add(this.flash);

    this.frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.036, 0.008), metalMat);
    this.frontPost.position.set(0, 0.018, -0.4);
    this.gun.add(this.frontPost);

    // 3. Optic attachment group (keeps 1x, 2x, 3x optics locked onto the receiver)
    this.opticMountGroup = new THREE.Group();
    this.gun.add(this.opticMountGroup);

    // 4. Modular Magazine Well (flared funnel collar + dark recessed interior chute)
    this.magWellGroup = new THREE.Group();
    this.magWellGroup.position.set(0, -0.104, -0.08);
    this.magWellGroup.rotation.x = 0.18;
    this.gun.add(this.magWellGroup);

    const wellFront = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.034, 0.012), bodyMat);
    wellFront.position.set(0, -0.012, -0.048);
    const wellBack = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.034, 0.012), bodyMat);
    wellBack.position.set(0, -0.012, 0.048);
    const wellLeft = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.034, 0.106), bodyMat);
    wellLeft.position.set(-0.031, -0.012, 0);
    const wellRight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.034, 0.106), bodyMat);
    wellRight.position.set(0.031, -0.012, 0);
    const wellCavity = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.032, 0.088), cavityMat);
    wellCavity.position.set(0, -0.008, 0);
    const wellLip = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.008, 0.11), metalMat);
    wellLip.position.set(0, -0.028, 0);
    this.magWellGroup.add(wellFront, wellBack, wellLeft, wellRight, wellCavity, wellLip);

    // Mag release lever on left side of the mag well
    this.magRelease = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, 0.022), metalMat);
    this.magRelease.position.set(-0.040, -0.004, 0.012);
    this.magWellGroup.add(this.magRelease);
    this.magReleaseRestX = -0.040;

    // 5. Dedicated Magazine Attachment Anchors
    this.magAnchor = new THREE.Object3D();
    this.magAnchor.position.set(0, -0.17, -0.08);
    this.magAnchor.rotation.x = 0.18;
    this.gun.add(this.magAnchor);

    this.magWellEntryAnchor = new THREE.Object3D();
    this.magWellEntryAnchor.position.set(0, -0.135, 0.024);
    this.magAnchor.add(this.magWellEntryAnchor);

    // Independent 3D Magazine meshes (active + discarded)
    this.activeMag = this._createMagazineMesh();
    this.magAnchor.add(this.activeMag);

    this.discardedMag = this._createMagazineMesh();
    this.discardedMag.visible = false;
    this.root.add(this.discardedMag);

    // 6. Modular Weapon Grip + Trigger Guard + Right-Hand Grip Anchor
    this.gripGroup = new THREE.Group();
    this.gripGroup.position.set(0, -0.15, 0.1);
    this.gripGroup.rotation.x = -0.3;
    this.gun.add(this.gripGroup);

    const gripCore = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.13, 0.06), darkMat);
    const gripBackstrap = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.11, 0.018), bodyMat);
    gripBackstrap.position.set(0, 0.004, 0.028);
    const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.010, 0.072), darkMat);
    triggerGuard.position.set(0, 0.036, -0.052);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.024, 0.010), metalMat);
    trigger.position.set(0, 0.056, -0.048);
    trigger.rotation.x = 0.25;
    this.gripGroup.add(gripCore, gripBackstrap, triggerGuard, trigger);

    this.gripAnchor = new THREE.Object3D();
    this.gripAnchor.position.set(0.035, 0.016, 0.026);
    this.gripAnchor.rotation.set(-8 * DEG, 14 * DEG, -88 * DEG, 'YXZ');
    this.gripGroup.add(this.gripAnchor);

    // 7. Moving Mechanical Components (Charging Handle & Bolt Carrier)
    this.mechanicalGroup = new THREE.Group();
    this.gun.add(this.mechanicalGroup);

    this.chargingHandle = new THREE.Group();
    this.chargingHandle.position.set(-0.062, -0.028, -0.22);
    const chStem = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.012, 0.016), metalMat);
    chStem.position.set(-0.012, 0, 0);
    const chKnob = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.018, 0.034), this.accentMat);
    chKnob.position.set(-0.028, 0, 0.004);
    this.chargingHandle.add(chStem, chKnob);
    this.mechanicalGroup.add(this.chargingHandle);
    this.chargingHandleRestZ = -0.22;

    this.chargingHandleAnchor = new THREE.Object3D();
    this.chargingHandleAnchor.position.set(-0.038, -0.018, 0.045);
    this.chargingHandleAnchor.rotation.set(14 * DEG, -42 * DEG, 108 * DEG, 'YXZ');
    this.chargingHandle.add(this.chargingHandleAnchor);

    this.boltCarrier = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.075), metalMat);
    this.boltCarrier.position.set(0.055, -0.025, -0.09);
    this.mechanicalGroup.add(this.boltCarrier);
    this.boltCarrierRestZ = -0.09;

    // 8. Support Hand Anchor (under front handguard)
    this.supportHandAnchor = new THREE.Object3D();
    this.supportHandAnchor.position.set(-0.032, -0.098, -0.245);
    this.supportHandAnchor.rotation.set(8 * DEG, -22 * DEG, 124 * DEG, 'YXZ');
    this.gun.add(this.supportHandAnchor);

    this.gun.traverse((o) => { o.frustumCulled = false; });
  }

  _buildSight() {
    const { metalMat, bodyMat } = this.mats;
    this.anchor = new THREE.Object3D();
    this.opticMountGroup.add(this.anchor);
    this.sight = new THREE.Group();
    this.anchor.add(this.sight);

    const unit = new THREE.BoxGeometry(1, 1, 1);
    const mk = (mat) => {
      const m = new THREE.Mesh(unit, mat);
      m.frustumCulled = false;
      this.sight.add(m);
      return m;
    };
    this.sightParts = {
      postL: mk(metalMat), postR: mk(metalMat), tipL: mk(metalMat), tipR: mk(metalMat),
      frameB: mk(metalMat), chamL: mk(metalMat), chamR: mk(metalMat),
      riser: mk(bodyMat),
      lightBar: mk(new THREE.MeshBasicMaterial({ color: 0xa5f3fc })),
    };

    const reticleMat = new THREE.MeshBasicMaterial({ color: 0xc8f6ff });
    this.reticle = new THREE.Group();
    this.reticleRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.1, 6, 40), reticleMat);
    this.reticleDot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), reticleMat);
    this.reticle.add(this.reticleRing, this.reticleDot);
    this.reticleTicks = [];
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(unit, reticleMat);
      this.reticle.add(tick);
      this.reticleTicks.push(tick);
    }
    this.reticle.traverse((o) => { o.frustumCulled = false; });
    this.sight.add(this.reticle);
    this.sightDims = { W: 0.1, top: 0.03, bottom: 0.06, t: 0.006 };
  }

  _buildArms() {
    this.rightArm = new ArmRig(this.root, 'right', 0xff8c38);
    this.leftArm = new ArmRig(this.root, 'left', 0xff8c38);
    this.rightArm.setFingerPose('grip');
    this.leftArm.setFingerPose('support');
  }

  setWeaponStyle(weapon) {
    const accentHex = weapon.accentColor || 0xff8c38;
    this.accentMat.color.setHex(accentHex);
    this.accentBase = accentHex;
    this.bodyGroup.scale.x = STYLE_WIDTH[weapon.modelStyle] || 1;
    this.barrelGroup.scale.z = weapon.barrelScale || 1;
    this.modelStyle = weapon.modelStyle;
    if (weapon.id) {
      this.reloadCfg = this.getReloadConfig(weapon.id);
    }
    this.rightArm?.setAccentColor(accentHex);
    this.leftArm?.setAccentColor(accentHex);
  }

  triggerFlash(adsBlend) {
    if (this.adsEase < 0.35 || adsBlend < 0.35) this.flashTimer = 0.02;
    this.flash.rotation.z = Math.random() * Math.PI;
  }

  /** Muzzle position in normalised device coordinates of the viewmodel camera. */
  getMuzzleNdc(out) {
    this.muzzle.getWorldPosition(out);
    return out.applyMatrix4(this.camera.projectionMatrix);
  }

  _segment(mesh, x0, y0, x1, y1, thick, depth) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
    mesh.rotation.set(0, 0, Math.atan2(dy, dx));
    mesh.scale.set(Math.hypot(dx, dy) + thick * 0.5, thick, depth);
  }

  /** Sight proportions are specified as screen fractions at the ADS distance and converted to gun space. */
  _updateSight() {
    const c = this.cfg;
    const S = c.weaponScale;
    const viewH = 2 * c.adsSightDistance * Math.tan((c.adsFov * DEG) / 2);
    const viewW = viewH * this.aspect;
    const W = (c.sightWidth * viewW) / S;
    const t = (c.sightFrameThickness * viewW) / S;
    const top = (c.sightTop * viewH) / S;
    const bottom = ((c.sightHeight - c.sightTop) * viewH) / S;
    const depth = 0.016;
    const p = this.sightParts;
    this.sightDims = { W, top, bottom, t };

    const tipLen = (top + bottom) * 0.22;
    const tipAngle = 16 * DEG;
    const xp = W / 2 - t / 2;
    const topMain = top - tipLen * Math.cos(tipAngle);
    const tb = t * 1.3;
    const chamfer = Math.min(W * 0.14, (top + bottom) * 0.3);

    this._segment(p.postL, -xp, -bottom, -xp, topMain, t, depth);
    this._segment(p.postR, xp, -bottom, xp, topMain, t, depth);
    this._segment(p.tipL, -xp, topMain, -xp + tipLen * Math.sin(tipAngle), top, t, depth);
    this._segment(p.tipR, xp, topMain, xp - tipLen * Math.sin(tipAngle), top, t, depth);
    p.frameB.position.set(0, -bottom + tb / 2, 0);
    p.frameB.rotation.set(0, 0, 0);
    p.frameB.scale.set(W, tb, depth);
    this._segment(p.chamL, -xp, -bottom + chamfer, -xp + chamfer, -bottom + tb / 2, t, depth);
    this._segment(p.chamR, xp, -bottom + chamfer, xp - chamfer, -bottom + tb / 2, t, depth);

    const receiverTop = -c.sightAnchorY;
    const riserH = Math.max(0.01, -bottom - receiverTop + 0.01);
    p.riser.position.set(0, -bottom - riserH / 2, 0);
    p.riser.scale.set(W * 0.62, riserH, 0.06);
    p.lightBar.position.set(0, -bottom - riserH * 0.4, 0.0305);
    p.lightBar.scale.set(W * 0.3, Math.min(tb * 0.5, riserH * 0.3), 0.004);

    const R = (c.reticleSize * viewH) / 2 / S;
    this.reticle.position.set(0, 0, -0.004);
    this.reticleRing.scale.setScalar(R);
    this.reticleDot.scale.setScalar(R);
    const tickThick = R * 0.12;
    this.reticleTicks.forEach((tick, i) => {
      const a = (i * Math.PI) / 2;
      tick.position.set(Math.cos(a) * R * 1.55, Math.sin(a) * R * 1.55, 0);
      tick.scale.set(i % 2 === 0 ? R * 0.6 : tickThick, i % 2 === 0 ? tickThick : R * 0.6, tickThick);
    });
  }

  /** 1x: open reflex. 2x and 3x: modular optics with their own geometry, reticle and ADS pose. */
  setScope(id) {
    if (this.scopeId === id) return;
    this.scopeId = id;
    const p = this.sightParts;
    this.activeOptic = this.optics[id] || null;
    for (const o of Object.values(this.optics)) o.setVisible(o === this.activeOptic);
    this.sight.visible = !this.activeOptic;
    for (const k of ['postL', 'postR', 'tipL', 'tipR', 'frameB', 'chamL', 'chamR']) p[k].visible = id === '1x';
    this.reticle.visible = id === '1x';
  }

  /** Magnification of the active optic, or null when the scope uses its fixed FOV multiplier. */
  getMagnification(scopeId) {
    return this.optics[scopeId]?.cfg.magnification ?? null;
  }

  _resolveAds() {
    const c = this.cfg;
    const A = this._ads;
    const o = this.activeOptic;
    if (o) {
      const oc = o.cfg;
      const g = o.getAds();
      A.anchorPos.copy(g.anchorPos);
      A.anchorQ.copy(g.anchorQ);
      A.px = oc.adsPosX; A.py = oc.adsPosY; A.pz = oc.adsPosZ;
      A.rx = oc.adsRotX; A.ry = oc.adsRotY; A.rz = oc.adsRotZ;
      A.fov = oc.viewmodelFov;
      A.dist = oc.adsSightDistance;
      A.dur = oc.adsDuration;
    } else {
      A.anchorPos.set(c.sightAnchorX, c.sightAnchorY, c.sightAnchorZ);
      this._euler.set(c.sightAnchorRotX * DEG, c.sightAnchorRotY * DEG, c.sightAnchorRotZ * DEG);
      A.anchorQ.setFromEuler(this._euler);
      A.px = c.adsPosX; A.py = c.adsPosY; A.pz = c.adsPosZ;
      A.rx = c.adsRotX; A.ry = c.adsRotY; A.rz = c.adsRotZ;
      A.fov = c.adsFov;
      A.dist = c.adsSightDistance;
      A.dur = c.adsDuration;
    }
    return A;
  }

  /**
   * Computes `obj`'s local position and quaternion relative to `this.gun` (walking up from `obj` to `this.gun`).
   */
  _poseInGunSpace(obj, outPos, outQ) {
    outPos.set(0, 0, 0);
    outQ.identity();
    let cur = obj;
    while (cur && cur !== this.gun) {
      outPos.applyQuaternion(cur.quaternion).add(cur.position);
      outQ.premultiply(cur.quaternion);
      cur = cur.parent;
    }
  }

  /**
   * Converts a pose in `this.gun` space into `this.root` space using current `this.gun` transform.
   */
  _gunToRootPose(gunPos, gunQ, outPos, outQ) {
    outPos.copy(gunPos).applyQuaternion(this.gun.quaternion).add(this.gun.position);
    outQ.copy(this.gun.quaternion).multiply(gunQ);
  }

  _resetReloadVisualState() {
    this.gun.position.set(0, 0, 0);
    this.gun.quaternion.identity();
    this.chargingHandle.position.z = this.chargingHandleRestZ;
    this.boltCarrier.position.z = this.boltCarrierRestZ;
    this.magRelease.position.x = this.magReleaseRestX;
    this.discardedMag.visible = false;
    if (this.activeMag.parent !== this.magAnchor) {
      this.magAnchor.add(this.activeMag);
    }
    this.activeMag.visible = true;
    this.activeMag.position.set(0, 0, 0);
    this.activeMag.quaternion.identity();
  }

  /**
   * Drives the 5-phase reload animation in viewmodel space (weapon, mags, moving parts, and hands).
   */
  _applyReloadAnimation(u, variant, dt, playSounds, recoilKick) {
    const rc = this.reloadCfg;
    const tl = computeTimeline(rc, variant);
    const { t1, t2, t3, t4, t5 } = tl;

    // Trigger reload audio events as timeline crosses configured timestamps
    if (playSounds && this._reloadSfxCallback) {
      const mask = this.reloadEditor.mode === 'preview' ? this._previewSoundMask : this._liveSoundMask;
      for (const [evKey, evTime] of Object.entries(tl.sounds)) {
        if (evTime !== null && u >= evTime && !mask.has(evKey)) {
          mask.add(evKey);
          this._reloadSfxCallback(evKey, this.lastWeaponId);
        }
      }
    }

    // 1. Weapon reload pose (Phase 1 initiation -> hold through 2-4 -> seat/mech bumps -> Phase 5b return)
    let poseWeight = 0;
    if (u < t1) {
      poseWeight = applyEasing(remap(u, 0, t1), rc.easing);
    } else if (u < t5) {
      poseWeight = 1;
    } else {
      poseWeight = 1 - applyEasing(remap(u, t5, 1.0), rc.easing);
    }

    // Subtle secondary bumps: mag release flick, insertion seating bump, empty bolt rack
    let bumpY = 0;
    let bumpZ = 0;
    let bumpPitch = 0;
    let bumpRoll = 0;
    let chPull = 0;
    let releaseDepress = 0;

    if (u >= tl.sounds.magRelease && u < t2) {
      const s = remap(u, tl.sounds.magRelease, t2);
      releaseDepress = Math.sin(Math.min(1, s * 2.5) * Math.PI);
      bumpY -= Math.sin(s * Math.PI) * 0.008;
    }

    if (u >= t4 && u < t5) {
      const p5 = remap(u, t4, t5);
      // Decisive seating impulse right when mag locks in
      const seatEnv = Math.sin(Math.min(1, p5 / 0.42) * Math.PI) * Math.exp(-3.0 * p5);
      bumpY += rc.seatBumpPosY * seatEnv;
      bumpZ += rc.seatBumpPosZ * seatEnv;
      bumpPitch += rc.seatBumpRotX * seatEnv;
      bumpRoll += rc.seatBumpRotZ * seatEnv;

      // Cosmetic mechanical action on empty reloads (charging handle pull & snap)
      if (variant === 'empty' && p5 > 0.25) {
        const m = remap(p5, 0.25, 0.92);
        if (m < 0.55) {
          chPull = applyEasing(m / 0.55, 'smoothstep');
        } else {
          chPull = 1 - applyEasing((m - 0.55) / 0.45, 'quinticOut');
        }
        bumpZ += rc.mechRackBumpZ * chPull;
        bumpRoll += rc.mechRackTiltZ * chPull;
      }
    }

    // Subtle anticipation dip during insertion push
    if (u >= t3 && u < t4) {
      const ins = remap(u, t3, t4);
      if (ins > 0.48) {
        const push = remap(ins, 0.48, 1.0);
        bumpY -= Math.sin(push * Math.PI) * 0.006;
      }
    }

    const rootInvQ = this._tmpQ3.copy(this.root.quaternion).invert();
    const invScale = 1 / Math.max(0.1, this.root.scale.x || this.cfg.weaponScale);
    this._gunReloadPos.set(
      rc.weaponPosX * poseWeight,
      rc.weaponPosY * poseWeight + bumpY,
      rc.weaponPosZ * poseWeight + bumpZ,
    ).multiplyScalar(invScale).applyQuaternion(rootInvQ);

    this._euler.set(
      (rc.weaponRotX * poseWeight + bumpPitch) * DEG,
      (rc.weaponRotY * poseWeight) * DEG,
      (rc.weaponRotZ * poseWeight + bumpRoll) * DEG,
    );
    // Apply camera-space rotation offset cleanly on top of root.quaternion
    this._gunReloadQ.setFromEuler(this._euler);
    this.gun.position.copy(this._gunReloadPos);
    this.gun.quaternion.copy(rootInvQ).multiply(this._gunReloadQ).multiply(this.root.quaternion);

    // Moving mechanical components
    const chOffset = chPull * rc.mechRackPullDist + recoilKick * 0.028;
    this.chargingHandle.position.z = this.chargingHandleRestZ + chOffset;
    this.boltCarrier.position.z = this.boltCarrierRestZ + chOffset * 0.85;
    this.magRelease.position.x = this.magReleaseRestX + releaseDepress * 0.006;

    // Update mag well entry anchor from live config
    this.magWellEntryAnchor.position.set(rc.magInsertEntryX, rc.magInsertEntryY, rc.magInsertEntryZ);

    // Compute key anchors in gun space and root space
    this._poseInGunSpace(this.magAnchor, this._tmp, this._tmpQ);
    this._gunToRootPose(this._tmp, this._tmpQ, this._magSeatRootPos, this._magSeatRootQ);

    this._poseInGunSpace(this.magWellEntryAnchor, this._tmp, this._tmpQ);
    this._gunToRootPose(this._tmp, this._tmpQ, this._magEntryRootPos, this._magEntryRootQ);

    this._poseInGunSpace(this.supportHandAnchor, this._tmp, this._tmpQ);
    this._tmp.x += rc.leftSupportOffX;
    this._tmp.y += rc.leftSupportOffY;
    this._tmp.z += rc.leftSupportOffZ;
    this._gunToRootPose(this._tmp, this._tmpQ, this._lSupportPos, this._lSupportQ);

    this._poseInGunSpace(this.chargingHandleAnchor, this._tmp, this._tmpQ);
    this._gunToRootPose(this._tmp, this._tmpQ, this._lHandlePos, this._lHandleQ);

    // 2. Discarded magazine trajectory (Phase 2+: leaves mag well cleanly then falls out of FOV)
    const detachNorm = tl.events.magDetached;
    if (u >= detachNorm) {
      const dtSinceDetach = (u - detachNorm) * tl.duration;
      if (dtSinceDetach < 0.85) {
        this.discardedMag.visible = true;
        // Start from mag well pose in root space
        this.discardedMag.position.copy(this._magSeatRootPos);
        this.discardedMag.quaternion.copy(this._magSeatRootQ);

        // First 0.09s slides straight along mag well exit axis so it clears the well without clipping
        const slideT = Math.min(dtSinceDetach, 0.09);
        const freeT = Math.max(0, dtSinceDetach - 0.09);
        this._tmp.set(0, -0.95, 0).applyQuaternion(this._magSeatRootQ).multiplyScalar(slideT);
        this.discardedMag.position.add(this._tmp);

        // Ballistic fall in root space after clearing mag well
        this.discardedMag.position.x += rc.magEjectVelX * freeT;
        this.discardedMag.position.y += rc.magEjectVelY * freeT - 0.5 * rc.magEjectGravity * freeT * freeT;
        this.discardedMag.position.z += rc.magEjectVelZ * freeT;

        this._euler.set(
          rc.magEjectSpinX * freeT * DEG,
          rc.magEjectSpinY * freeT * DEG,
          rc.magEjectSpinZ * freeT * DEG,
        );
        this._tmpQ.setFromEuler(this._euler);
        this.discardedMag.quaternion.multiply(this._tmpQ);
      } else {
        this.discardedMag.visible = false;
      }
    } else {
      this.discardedMag.visible = false;
    }

    // 3. Magazine Hold Offset (activeMag relative to leftArm.wristPivot, computed from magHoldAnchor + config)
    this._magHoldOffsetPos.copy(this.leftArm.magHoldAnchor.position);
    this._magHoldOffsetPos.x += rc.leftMagGripOffX;
    this._magHoldOffsetPos.y += rc.leftMagGripOffY;
    this._magHoldOffsetPos.z += rc.leftMagGripOffZ;
    this._euler.set(rc.leftMagGripRotX * DEG, rc.leftMagGripRotY * DEG, rc.leftMagGripRotZ * DEG);
    this._magHoldOffsetQ.setFromEuler(this._euler);

    // Inverse transform: given a desired magazine pose (M_pos, M_q), wrist pose is:
    // W_q = M_q * inv(offsetQ), W_pos = M_pos - (offsetPos rotated by W_q)
    this._magHoldInvQ.copy(this._magHoldOffsetQ).invert();

    const solveWristForMag = (magPos, magQ, outWristPos, outWristQ) => {
      outWristQ.copy(magQ).multiply(this._magHoldInvQ);
      this._tmp.copy(this._magHoldOffsetPos).applyQuaternion(outWristQ);
      outWristPos.copy(magPos).sub(this._tmp);
    };

    // Ready pose when fresh mag comes up in front of player (bottom-left foreground)
    this._magRetrieveRootPos.set(rc.magRetrieveX, rc.magRetrieveY, rc.magRetrieveZ);
    this._euler.set(rc.magHoldRotX * DEG, rc.magHoldRotY * DEG, rc.magHoldRotZ * DEG);
    this._magRetrieveRootQ.copy(this._magEntryRootQ).multiply(this._tmpQ.setFromEuler(this._euler));

    this._magReadyRootPos.lerpVectors(this._magRetrieveRootPos, this._magEntryRootPos, 0.42);
    this._magReadyRootPos.x -= 0.05;
    this._magReadyRootPos.y += 0.01;
    this._magReadyRootPos.z += 0.03;
    this._magReadyRootQ.slerpQuaternions(this._magRetrieveRootQ, this._magEntryRootQ, 0.55);

    solveWristForMag(this._magReadyRootPos, this._magReadyRootQ, this._lMagReadyPos, this._lMagReadyQ);
    solveWristForMag(this._magEntryRootPos, this._magEntryRootQ, this._lMagEntryPos, this._lMagEntryQ);
    solveWristForMag(this._magSeatRootPos, this._magSeatRootQ, this._lMagSeatPos, this._lMagSeatQ);

    this._lRetrievePos.set(rc.leftRetrieveX, rc.leftRetrieveY, rc.leftRetrieveZ);
    this._lRetrieveQ.copy(this._lMagReadyQ);

    // 4. Left Hand & Active Magazine Coordination across Phases 1-5
    if (u < detachNorm) {
      // Phase 1: activeMag sits inside magAnchor; left hand begins releasing from handguard
      if (this.activeMag.parent !== this.magAnchor) this.magAnchor.add(this.activeMag);
      this.activeMag.visible = true;
      this.activeMag.position.set(0, 0, 0);
      this.activeMag.quaternion.identity();

      const rel = applyEasing(remap(u, t1 * 0.35, detachNorm), 'smoothstep');
      this._lWristPos.copy(this._lSupportPos);
      this._lWristPos.x -= 0.03 * rel;
      this._lWristPos.y -= 0.04 * rel;
      this._lWristQ.copy(this._lSupportQ);
      this.leftArm.setFingerPose('support', 'open', rel);
    } else if (u < t2) {
      // Phase 2: Old mag ejecting; left hand drops smoothly below screen toward mag pouch
      this.activeMag.visible = false;
      const p2 = applyEasing(remap(u, detachNorm, t2), 'cubicInOut');
      this._lWristPos.copy(this._lSupportPos);
      this._lWristPos.x -= 0.03;
      this._lWristPos.y -= 0.04;
      this._lWristPos.lerp(this._lRetrievePos, p2);
      this._lWristQ.slerpQuaternions(this._lSupportQ, this._lRetrieveQ, p2);
      this.leftArm.setFingerPose('open', 'holdMag', p2 * 0.7);
    } else if (u < t3) {
      // Phase 3: Left hand rises from below screen holding fresh activeMag!
      const p3 = applyEasing(remap(u, t2, t3), rc.easing);
      this._lWristPos.lerpVectors(this._lRetrievePos, this._lMagReadyPos, p3);
      this._lWristQ.slerpQuaternions(this._lRetrieveQ, this._lMagReadyQ, p3);
      this.leftArm.setFingerPose('holdMag');

      // Lock activeMag directly to left hand's hold offset!
      if (this.activeMag.parent !== this.leftArm.wristPivot) {
        this.leftArm.wristPivot.add(this.activeMag);
      }
      this.activeMag.visible = true;
      this.activeMag.position.copy(this._magHoldOffsetPos);
      this.activeMag.quaternion.copy(this._magHoldOffsetQ);
    } else if (u < t4) {
      // Phase 4: Guide fresh mag to magWellEntryAnchor, then insert straight into magAnchor
      const p4 = remap(u, t3, t4);
      if (p4 < 0.48) {
        // 4a: Align cleanly below the mag well mouth
        const a = applyEasing(p4 / 0.48, 'smoothstep');
        this._lWristPos.lerpVectors(this._lMagReadyPos, this._lMagEntryPos, a);
        this._lWristQ.slerpQuaternions(this._lMagReadyQ, this._lMagEntryQ, a);
      } else {
        // 4b: Straight guided insertion along mag well axis into seated magAnchor
        const b = applyEasing((p4 - 0.48) / 0.52, 'apexSnap');
        this._lWristPos.lerpVectors(this._lMagEntryPos, this._lMagSeatPos, b);
        this._lWristQ.slerpQuaternions(this._lMagEntryQ, this._lMagSeatQ, b);
      }
      this.leftArm.setFingerPose('holdMag');

      if (this.activeMag.parent !== this.leftArm.wristPivot) {
        this.leftArm.wristPivot.add(this.activeMag);
      }
      this.activeMag.visible = true;
      this.activeMag.position.copy(this._magHoldOffsetPos);
      this.activeMag.quaternion.copy(this._magHoldOffsetQ);
    } else {
      // Phase 5: Transfer magazine to weapon's magAnchor!
      if (this.activeMag.parent !== this.magAnchor) {
        this.magAnchor.add(this.activeMag);
      }
      this.activeMag.visible = true;
      this.activeMag.position.set(0, 0, 0);
      this.activeMag.quaternion.identity();

      if (u < t5) {
        const p5 = remap(u, t4, t5);
        if (variant === 'empty') {
          // Empty reload: left hand releases mag, reaches up to pull charging handle, then prepares return
          if (p5 < 0.30) {
            const k = applyEasing(p5 / 0.30, 'smoothstep');
            this._lWristPos.lerpVectors(this._lMagSeatPos, this._lHandlePos, k);
            this._lWristQ.slerpQuaternions(this._lMagSeatQ, this._lHandleQ, k);
            this.leftArm.setFingerPose('open', 'pullHandle', k);
          } else if (p5 < 0.88) {
            this._lWristPos.copy(this._lHandlePos);
            this._lWristQ.copy(this._lHandleQ);
            this.leftArm.setFingerPose('pullHandle');
          } else {
            const k = applyEasing((p5 - 0.88) / 0.12, 'smoothstep');
            this._lWristPos.lerpVectors(this._lHandlePos, this._lSupportPos, k * 0.25);
            this._lWristQ.slerpQuaternions(this._lHandleQ, this._lSupportQ, k * 0.25);
            this.leftArm.setFingerPose('pullHandle', 'open', k);
          }
        } else {
          // Tactical reload: release mag cleanly and begin returning toward support handguard
          const k = applyEasing(p5, 'smoothstep');
          this._lWristPos.lerpVectors(this._lMagSeatPos, this._lSupportPos, k * 0.45);
          this._lWristQ.slerpQuaternions(this._lMagSeatQ, this._lSupportQ, k * 0.45);
          this.leftArm.setFingerPose('open', 'support', k * 0.5);
        }
      } else {
        // Phase 5b: Smoothly return left hand to support handguard
        const ret = applyEasing(remap(u, t5, 1.0), rc.easing);
        const startPos = variant === 'empty' ? this._tmp2.lerpVectors(this._lHandlePos, this._lSupportPos, 0.25)
          : this._tmp2.lerpVectors(this._lMagSeatPos, this._lSupportPos, 0.45);
        const startQ = variant === 'empty'
          ? this._tmpQ2.slerpQuaternions(this._lHandleQ, this._lSupportQ, 0.25)
          : this._tmpQ2.slerpQuaternions(this._lMagSeatQ, this._lSupportQ, 0.45);

        this._lWristPos.lerpVectors(startPos, this._lSupportPos, ret);
        this._lWristQ.slerpQuaternions(startQ, this._lSupportQ, ret);
        this.leftArm.setFingerPose('open', 'support', 0.4 + 0.6 * ret);
      }
    }

    // 5. Solve 2-bone IK for both arms in root space
    this._poseInGunSpace(this.gripAnchor, this._tmp, this._tmpQ);
    this._tmp.x += rc.rightHandOffX;
    this._tmp.y += rc.rightHandOffY;
    this._tmp.z += rc.rightHandOffZ;
    this._gunToRootPose(this._tmp, this._tmpQ, this._rWristPos, this._rWristQ);

    this._rShoulder.set(rc.rightShoulderX, rc.rightShoulderY, rc.rightShoulderZ);
    this._lShoulder.set(rc.leftShoulderX, rc.leftShoulderY, rc.leftShoulderZ);

    this.rightArm.setFingerPose('grip');
    this.rightArm.solvePose(this._rWristPos, this._rWristQ, this._rShoulder);
    this.leftArm.solvePose(this._lWristPos, this._lWristQ, this._lShoulder);
  }

  _updateIdleArms(recoilKick) {
    const rc = this.reloadCfg;
    // Slight bolt reciprocation when firing
    const kickOffset = (recoilKick || 0) * 0.042;
    this.chargingHandle.position.z = this.chargingHandleRestZ + kickOffset * 0.45;
    this.boltCarrier.position.z = this.boltCarrierRestZ + kickOffset;

    this._poseInGunSpace(this.gripAnchor, this._tmp, this._tmpQ);
    this._tmp.x += rc.rightHandOffX;
    this._tmp.y += rc.rightHandOffY;
    this._tmp.z += rc.rightHandOffZ;
    this._gunToRootPose(this._tmp, this._tmpQ, this._rWristPos, this._rWristQ);

    this._poseInGunSpace(this.supportHandAnchor, this._tmp, this._tmpQ);
    this._tmp.x += rc.leftSupportOffX;
    this._tmp.y += rc.leftSupportOffY;
    this._tmp.z += rc.leftSupportOffZ;
    this._gunToRootPose(this._tmp, this._tmpQ, this._lWristPos, this._lWristQ);

    this._rShoulder.set(rc.rightShoulderX, rc.rightShoulderY, rc.rightShoulderZ);
    this._lShoulder.set(rc.leftShoulderX, rc.leftShoulderY, rc.leftShoulderZ);

    this.rightArm.setFingerPose('grip');
    this.leftArm.setFingerPose('support');
    this.rightArm.solvePose(this._rWristPos, this._rWristQ, this._rShoulder);
    this.leftArm.solvePose(this._lWristPos, this._lWristQ, this._lShoulder);
  }

  /** Helper for Dev Panel to start/restart or stop reload preview. */
  startReloadPreview(variant = 'empty') {
    this.reloadEditor.mode = 'preview';
    this.reloadEditor.variant = variant;
    this.reloadEditor.progress = 0;
    this.reloadEditor.playing = true;
    this.reloadEditor.paused = false;
    this._previewSoundMask.clear();
  }

  stopReloadPreview() {
    this.reloadEditor.mode = 'live';
    this.reloadEditor.playing = false;
    this.reloadEditor.paused = false;
    this.reloadEditor.progress = 0;
    this._previewSoundMask.clear();
    this._resetReloadVisualState();
  }

  update(player, weapon, dt, speed, scopeId = '1x') {
    const c = this.cfg;
    this.visible = player.alive;
    this.root.visible = this.visible;
    if (!player.alive) {
      this._resetReloadVisualState();
      this._liveSoundMask.clear();
      this._lastLiveReloadActive = false;
      return;
    }
    this.setScope(scopeId);

    if (this.lastWeaponId !== player.weaponId) {
      if (this.lastWeaponId !== null) this.switchTimer = SWITCH_TIME;
      this.lastWeaponId = player.weaponId;
      this.setWeaponStyle(weapon);
      this._liveSoundMask.clear();
    }
    this.switchTimer = Math.max(0, this.switchTimer - dt);
    if (this.modelStyle === 'shotgun' && player.chokeCharge > 0.15) {
      this.accentMat.color.setHex(player.chokeCharge > 0.85 ? 0xe0f2fe : 0x38bdf8);
    } else {
      this.accentMat.color.setHex(this.accentBase);
    }

    // Determine active reload animation state (dev preview overrides live state when open)
    const ed = this.reloadEditor;
    const isPreviewReload = ed.mode === 'preview';
    const rs = player.reloadState;
    const liveReloadActive = Boolean(rs && rs.active);

    if (liveReloadActive && (!this._lastLiveReloadActive || this._lastLiveWeaponId !== player.weaponId)) {
      this._liveSoundMask.clear();
    }
    this._lastLiveReloadActive = liveReloadActive;
    this._lastLiveWeaponId = player.weaponId;

    const reloadActive = isPreviewReload || liveReloadActive;

    // Advance dev preview playback
    let previewShouldPlayAudio = false;
    if (isPreviewReload && ed.playing && !ed.paused) {
      const dur = computeTimeline(this.reloadCfg, ed.variant).duration;
      ed.progress += (dt * ed.speed) / Math.max(0.1, dur);
      previewShouldPlayAudio = true;
      if (ed.progress >= 1.0) {
        ed.progress = 0;
        this._previewSoundMask.clear();
      }
    }

    // Time-based ADS blend: smoothly exit ADS when reloading starts, and return if ADS held at end.
    const A = this._resolveAds();
    const wantAds = !reloadActive && (player.adsActive !== undefined ? player.adsActive : player.adsBlend > 0.5);
    const target = isPreviewReload ? 0 : (c.preview === 'ads' ? 1 : c.preview === 'hip' ? 0 : (wantAds ? 1 : 0));
    if (c.preview !== 'live' && !isPreviewReload) {
      this.adsT = target;
    } else {
      const step = dt / Math.max(0.01, A.dur);
      this.adsT += Math.max(-step, Math.min(step, target - this.adsT));
    }
    const e = this.adsT * this.adsT * (3 - 2 * this.adsT);
    this.adsEase = e;

    const S = c.weaponScale;
    this._euler.set(c.hipRotX * DEG, c.hipRotY * DEG, c.hipRotZ * DEG);
    this._hipQ.setFromEuler(this._euler);
    this._euler.set(c.sightAnchorRotX * DEG, c.sightAnchorRotY * DEG, c.sightAnchorRotZ * DEG);
    this._anchorQ.setFromEuler(this._euler);
    this.anchor.position.set(c.sightAnchorX, c.sightAnchorY, c.sightAnchorZ);
    this.anchor.quaternion.copy(this._anchorQ);
    this._euler.set(A.rx * DEG, A.ry * DEG, A.rz * DEG);
    this._adsQ.setFromEuler(this._euler).multiply(this._tmpQ.copy(A.anchorQ).invert());

    this._tmp.copy(A.anchorPos).multiplyScalar(S).applyQuaternion(this._adsQ);
    this._adsPos.set(A.px, A.py, A.pz - A.dist).sub(this._tmp);
    this._hipPos.set(c.hipPosX, c.hipPosY, c.hipPosZ);

    this._pos.lerpVectors(this._hipPos, this._adsPos, e);
    const q = this.root.quaternion.slerpQuaternions(this._hipQ, this._adsQ, e);

    // Sway and recoil are damped in ADS so the reticle stays on the aim axis.
    const k = 1 - 0.9 * e;
    if (player.grounded && speed > 0.8 && !player.sliding) this.bobPhase += dt * speed * 1.45;
    const bobAmp = (1 - 0.85 * e) * Math.min(1, speed / 7) * (reloadActive ? 0.5 : 1);
    let sSide = 0;
    let sDrop = 0;
    let sPitch = 0;
    let sRoll = 0;
    let sScale = 1;
    if (this.switchTimer > 0) {
      const arc = Math.sin((1 - this.switchTimer / SWITCH_TIME) * Math.PI);
      sSide = arc * 0.3;
      sDrop = arc * 0.24;
      sPitch = arc * 0.36;
      sRoll = arc * -0.28;
      sScale = 1 - arc * 0.1;
    }
    this._pos.x += Math.cos(this.bobPhase) * 0.011 * bobAmp + sSide;
    this._pos.y += -Math.abs(Math.sin(this.bobPhase)) * 0.012 * bobAmp - sDrop;
    this._pos.z += (player.recoilKick || 0) * 0.045 * k;
    this.root.position.copy(this._pos);

    const rollTarget = (player.sliding ? -0.34 : 0) + (player.recoilPunchRoll || 0) * 0.55 * k + sRoll;
    this.roll += (rollTarget - this.roll) * Math.min(1, dt * 14);
    const pitch = ((player.recoilKick || 0) * 0.055 + (player.recoilPunchPitch || 0) * 0.7) * k + sPitch;
    this._euler.set(pitch, 0, this.roll);
    this._pertQ.setFromEuler(this._euler);
    q.premultiply(this._pertQ);
    this.root.scale.setScalar(S * sScale);

    // Apply reload animation or idle arms/weapon pose
    if (isPreviewReload) {
      this._applyReloadAnimation(ed.progress, ed.variant, dt, previewShouldPlayAudio, 0);
    } else if (liveReloadActive) {
      const u = Math.max(0, Math.min(1, rs.elapsed / Math.max(0.05, rs.duration)));
      this._applyReloadAnimation(u, rs.variant, dt, true, player.recoilKick || 0);
    } else {
      this._resetReloadVisualState();
      this._updateIdleArms(player.recoilKick || 0);
    }

    const fov = c.hipFov + (A.fov - c.hipFov) * e;
    if (Math.abs(fov - this.camera.fov) > 0.001) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    if (this.activeOptic) {
      this.activeOptic.setAmmo(player.ammo?.[player.weaponId]);
      this.activeOptic.update(this.aspect, S);
    } else {
      this._updateSight();
    }

    if (this.flashTimer > 0 && e < 0.35 && !reloadActive) {
      this.flashTimer -= dt;
      this.flash.visible = this.flashTimer > 0;
    } else {
      this.flashTimer = 0;
      this.flash.visible = false;
    }
    this.root.updateMatrixWorld(true);
  }

  _screen(object, local, out) {
    this._tmp2.copy(local);
    object.localToWorld(this._tmp2);
    this._tmp2.applyMatrix4(this.camera.projectionMatrix);
    out.x = this._tmp2.x * 0.5 + 0.5;
    out.y = -this._tmp2.y * 0.5 + 0.5;
    return out;
  }

  /** Receiver edge crossing the bottom of the screen, as a fraction of screen width. */
  _bodyWidthAtBottom() {
    const r = this.receiver;
    const edge = (x) => {
      const a = new THREE.Vector3(x, 0, r.zB);
      const b = new THREE.Vector3(x * (r.wF / r.wB), 0, r.zF);
      const v = new THREE.Vector3();
      let prev = null;
      for (let i = 0; i <= 400; i++) {
        v.lerpVectors(a, b, i / 400);
        this.bodyGroup.localToWorld(v);
        if (v.z > -NEAR * 2) continue;
        const ndc = v.clone().applyMatrix4(this.camera.projectionMatrix);
        if (prev && prev.y < -1 && ndc.y >= -1) {
          const f = (-1 - prev.y) / (ndc.y - prev.y);
          return prev.x + (ndc.x - prev.x) * f;
        }
        if (!prev && ndc.y >= -1) return ndc.x;
        prev = ndc;
      }
      return null;
    };
    const left = edge(-r.wB / 2);
    const right = edge(r.wB / 2);
    return left === null || right === null ? null : (right - left) / 2;
  }

  /** Screen-space measurements (0..1, origin top-left) used for tuning and the dev panel. */
  getMetrics() {
    if (this.activeOptic) {
      return {
        optic: this.activeOptic.getMetrics(this.camera),
        bodyWidthAtBottom: this._bodyWidthAtBottom(),
        adsT: +this.adsT.toFixed(3),
      };
    }
    const d = this.sightDims;
    const pt = { x: 0, y: 0 };
    const grab = (obj, x, y, z) => {
      this._screen(obj, new THREE.Vector3(x, y, z), pt);
      return { x: +pt.x.toFixed(4), y: +pt.y.toFixed(4) };
    };
    const tip = this.frontPost.geometry.parameters;
    return {
      reticle: grab(this.sight, 0, 0, 0),
      sightTop: grab(this.sight, 0, d.top, 0),
      sightBottom: grab(this.sight, 0, -d.bottom, 0),
      sightLeft: grab(this.sight, -d.W / 2, 0, 0),
      sightRight: grab(this.sight, d.W / 2, 0, 0),
      frontSight: grab(this.frontPost, 0, tip.height / 2, 0),
      rearSight: grab(this.sight, 0, d.top, 0),
      bodyWidthAtBottom: this._bodyWidthAtBottom(),
      adsT: +this.adsT.toFixed(3),
    };
  }
}
