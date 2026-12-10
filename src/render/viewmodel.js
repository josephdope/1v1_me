import * as THREE from '../../vendor/three.module.min.js';
import { createViewmodelConfig } from './viewmodelConfig.js';
import { createOpticConfig } from './opticConfig.js';
import { OpenFrameOptic } from './openFrameOptic.js';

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
 * cleared depth buffer. ADS pose is derived from the sight anchor, not from hand-tuned offsets.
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
    this._tmpQ = new THREE.Quaternion();
    this._ads = {
      anchorPos: new THREE.Vector3(), anchorQ: new THREE.Quaternion(),
      px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, fov: 52, dist: 0.55, dur: 0.18,
    };

    this._buildGun();
    this._buildSight();
    this.optics = { '2x': new OpenFrameOptic(this.gun, createOpticConfig('2x')) };
    this.activeOptic = null;
    this.setWeaponStyle({ accentColor: 0xff8c38, modelStyle: 'smg', barrelScale: 1 });
    this.scopeId = null;
    this.setScope('1x');
  }

  setAspect(aspect) {
    this.aspect = aspect;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  _mat(color, specular, shininess) {
    return new THREE.MeshPhongMaterial({ color, specular, shininess });
  }

  _buildGun() {
    const bodyMat = this._mat(0x3d4859, 0x7585a0, 48);
    const darkMat = this._mat(0x1d232c, 0x3a4658, 30);
    const metalMat = this._mat(0x5a6679, 0xb4c2d8, 70);
    this.accentMat = this._mat(0xff8c38, 0x553311, 26);
    this.mats = { bodyMat, darkMat, metalMat, plateMat: this._mat(0x566176, 0xc4d0e4, 60) };

    this.gun = new THREE.Group();
    this.root.add(this.gun);

    this.bodyGroup = new THREE.Group();
    this.gun.add(this.bodyGroup);

    const rcv = { wB: 0.14, wF: 0.1, hB: 0.12, hF: 0.1, zB: 0.14, zF: -0.34 };
    this.bodyGroup.add(new THREE.Mesh(taperedSolid(rcv), bodyMat));
    this.receiver = rcv;

    // Rear buttstock block gives the near end of the gun its bulk under perspective.
    this.bodyGroup.add(new THREE.Mesh(taperedSolid({
      wB: 0.16, wF: 0.14, hB: 0.13, hF: 0.12, zB: 0.3, zF: 0.14, topB: 0.004, topF: 0,
    }), darkMat));

    // Accent side panels follow the receiver taper.
    for (const side of [-1, 1]) {
      const panel = taperedSolid({
        wB: 0.008, wF: 0.006, hB: 0.07, hF: 0.055, zB: 0.1, zF: -0.3,
        topB: -0.014, topF: -0.012,
        xB: side * (rcv.wB / 2 + 0.003), xF: side * (rcv.wF / 2 + 0.003),
      });
      this.bodyGroup.add(new THREE.Mesh(panel, this.accentMat));
    }

    this.bodyGroup.add(new THREE.Mesh(taperedSolid({
      wB: 0.07, wF: 0.058, hB: 0.014, hF: 0.014, zB: 0.12, zF: -0.32, topB: 0.014, topF: 0.014,
    }), this.mats.plateMat));
    const ridge = new THREE.BoxGeometry(0.066, 0.006, 0.014);
    for (let i = 0; i < 6; i++) {
      const r = new THREE.Mesh(ridge, darkMat);
      r.position.set(0, 0.017, 0.09 - i * 0.07);
      this.bodyGroup.add(r);
    }

    this.bodyGroup.add(new THREE.Mesh(taperedSolid({
      wB: 0.105, wF: 0.09, hB: 0.1, hF: 0.085, zB: -0.34, zF: -0.42, topB: 0, topF: -0.004,
    }), bodyMat));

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

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.17, 0.085), darkMat);
    mag.position.set(0, -0.17, -0.08);
    mag.rotation.x = 0.18;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.13, 0.06), darkMat);
    grip.position.set(0, -0.15, 0.1);
    grip.rotation.x = -0.3;
    this.gun.add(mag, grip);

    this.frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.036, 0.008), metalMat);
    this.frontPost.position.set(0, 0.018, -0.4);
    this.gun.add(this.frontPost);

    this.gun.traverse((o) => { o.frustumCulled = false; });
  }

  _buildSight() {
    const { metalMat, bodyMat } = this.mats;
    this.anchor = new THREE.Object3D();
    this.gun.add(this.anchor);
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
      scopeBox: mk(bodyMat),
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

  setWeaponStyle(weapon) {
    this.accentMat.color.setHex(weapon.accentColor || 0xff8c38);
    this.accentBase = weapon.accentColor || 0xff8c38;
    this.bodyGroup.scale.x = STYLE_WIDTH[weapon.modelStyle] || 1;
    this.barrelGroup.scale.z = weapon.barrelScale || 1;
    this.modelStyle = weapon.modelStyle;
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
    p.scopeBox.position.set(0, (top - bottom) / 2, 0);
    p.scopeBox.rotation.set(0, 0, 0);
    p.scopeBox.scale.set(W * 0.75, top + bottom, 0.09);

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

  /** 1x: open reflex. 2x: modular open-frame optic. 3x: solid housing under the HUD overlay. */
  setScope(id) {
    if (this.scopeId === id) return;
    this.scopeId = id;
    const p = this.sightParts;
    this.activeOptic = this.optics[id] || null;
    for (const o of Object.values(this.optics)) o.setVisible(o === this.activeOptic);
    this.sight.visible = !this.activeOptic;
    for (const k of ['postL', 'postR', 'tipL', 'tipR', 'frameB', 'chamL', 'chamR']) p[k].visible = id === '1x';
    p.scopeBox.visible = id === '3x';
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

  /** overlayHidden: the 2x/3x HUD overlay owns the sight picture, but the ADS blend must keep advancing. */
  update(player, weapon, dt, speed, scopeId = '1x', overlayHidden = false) {
    const c = this.cfg;
    this.visible = player.alive && !overlayHidden;
    this.root.visible = this.visible;
    if (!player.alive) return;
    this.setScope(scopeId);

    if (this.lastWeaponId !== player.weaponId) {
      if (this.lastWeaponId !== null) this.switchTimer = SWITCH_TIME;
      this.lastWeaponId = player.weaponId;
      this.setWeaponStyle(weapon);
    }
    this.switchTimer = Math.max(0, this.switchTimer - dt);
    if (this.modelStyle === 'shotgun' && player.chokeCharge > 0.15) {
      this.accentMat.color.setHex(player.chokeCharge > 0.85 ? 0xe0f2fe : 0x38bdf8);
    } else {
      this.accentMat.color.setHex(this.accentBase);
    }

    // Time-based ADS blend so the transition length is exact and reversible mid-flight.
    const A = this._resolveAds();
    const wantAds = player.adsActive !== undefined ? player.adsActive : player.adsBlend > 0.5;
    const target = c.preview === 'ads' ? 1 : c.preview === 'hip' ? 0 : (wantAds ? 1 : 0);
    if (c.preview !== 'live') {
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

    // Anchor in camera space = pos + adsQ * (S * anchorLocal); force it onto the camera axis.
    this._tmp.copy(A.anchorPos).multiplyScalar(S).applyQuaternion(this._adsQ);
    this._adsPos.set(A.px, A.py, A.pz - A.dist).sub(this._tmp);
    this._hipPos.set(c.hipPosX, c.hipPosY, c.hipPosZ);

    this._pos.lerpVectors(this._hipPos, this._adsPos, e);
    const q = this.root.quaternion.slerpQuaternions(this._hipQ, this._adsQ, e);

    // Sway and recoil are damped in ADS so the reticle stays on the aim axis.
    const k = 1 - 0.9 * e;
    if (player.grounded && speed > 0.8 && !player.sliding) this.bobPhase += dt * speed * 1.45;
    const bobAmp = (1 - 0.85 * e) * Math.min(1, speed / 7);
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
    this._pos.y += -Math.abs(Math.sin(this.bobPhase)) * 0.012 * bobAmp - (player.reloadTimer > 0 ? 0.14 : 0) - sDrop;
    this._pos.z += (player.recoilKick || 0) * 0.045 * k;
    this.root.position.copy(this._pos);

    const rollTarget = (player.sliding ? -0.34 : 0) + (player.recoilPunchRoll || 0) * 0.55 * k + sRoll;
    this.roll += (rollTarget - this.roll) * Math.min(1, dt * 14);
    const pitch = ((player.recoilKick || 0) * 0.055 + (player.recoilPunchPitch || 0) * 0.7) * k
      + (player.reloadTimer > 0 ? -0.42 : 0) + sPitch;
    this._euler.set(pitch, 0, this.roll);
    this._pertQ.setFromEuler(this._euler);
    q.premultiply(this._pertQ);
    this.root.scale.setScalar(S * sScale);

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

    if (this.flashTimer > 0 && e < 0.35) {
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
