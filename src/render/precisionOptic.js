import * as THREE from '../../vendor/three.module.min.js';
import { ribbonOutline, extrudePolygon } from './openFrameOptic.js';

const DEG = Math.PI / 180;
const REF_PX_H = 1080;
const SKIP_SIG = /^(attach|adsPos|adsRot|adsDuration)/;

/**
 * Precision ranging optic (3x): wide open U-frame, integrated ammo housing and a right-hand adjustment dial.
 * Like the 2x frame, geometry is authored as projected screen targets at the ADS pose and converted to gun space.
 */
export class PrecisionOptic {
  constructor(gun, cfg) {
    this.cfg = cfg;
    this.id = cfg.id;
    this.group = new THREE.Group();
    gun.add(this.group);
    this.anchor = new THREE.Object3D();
    this.group.add(this.anchor);
    this.frame = new THREE.Group();
    this.reticle = new THREE.Group();
    this.display = new THREE.Group();
    this.anchor.add(this.frame, this.reticle, this.display);

    this.housingMat = new THREE.MeshPhongMaterial({ color: cfg.housingColor, specular: 0x8a96a0, shininess: 70, flatShading: true });
    this.secondaryMat = new THREE.MeshPhongMaterial({ color: cfg.secondaryColor, specular: 0x55606a, shininess: 45, flatShading: true });
    this.edgeMat = new THREE.LineBasicMaterial({ color: cfg.edgeColor, transparent: true, opacity: cfg.edgeOpacity });
    this.illumMat = new THREE.MeshBasicMaterial({ color: cfg.illumColor });
    this.reticleMat = new THREE.MeshBasicMaterial({ color: cfg.reticleColor, side: THREE.DoubleSide });
    this.unit = new THREE.BoxGeometry(1, 1, 1);
    this.circle = new THREE.CircleGeometry(0.5, 14);
    this.ring = new THREE.RingGeometry(0.34, 0.5, 16);

    this.ammoCanvas = document.createElement('canvas');
    this.ammoCanvas.width = 512;
    this.ammoCanvas.height = 96;
    this.ammoTex = new THREE.CanvasTexture(this.ammoCanvas);
    this.ammoTex.colorSpace = THREE.SRGBColorSpace;
    this.ammoPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.ammoTex, toneMapped: false }),
    );
    this.display.add(this.ammoPlane);

    this.sig = '';
    this.ammo = null;
    this.ammoDrawn = '';
    this.dims = null;
    this.ads = { anchorPos: new THREE.Vector3(), anchorQ: new THREE.Quaternion() };
    this._euler = new THREE.Euler();
    this._attachQ = new THREE.Quaternion();
    this._tmp = new THREE.Vector3();
    this.setVisible(false);
  }

  setVisible(v) {
    this.group.visible = v;
    this.visible = v;
  }

  /** Anchor pose in gun space; the viewmodel aligns this with the camera axis at full ADS. */
  getAds() {
    const c = this.cfg;
    this._euler.set(c.attachRotX * DEG, c.attachRotY * DEG, c.attachRotZ * DEG);
    this._attachQ.setFromEuler(this._euler);
    this.ads.anchorQ.copy(this._attachQ);
    this.ads.anchorPos
      .set(c.anchorX, c.anchorY, c.anchorZ)
      .applyQuaternion(this._attachQ)
      .add(this._tmp.set(c.attachPosX, c.attachPosY, c.attachPosZ));
    return this.ads;
  }

  setAmmo(n) {
    this.ammo = n;
  }

  update(aspect, weaponScale) {
    const c = this.cfg;
    this._euler.set(c.attachRotX * DEG, c.attachRotY * DEG, c.attachRotZ * DEG);
    this.group.position.set(c.attachPosX, c.attachPosY, c.attachPosZ);
    this.group.quaternion.setFromEuler(this._euler);
    this.anchor.position.set(c.anchorX, c.anchorY, c.anchorZ);

    const sig = `${aspect.toFixed(4)}|${weaponScale}|${Object.keys(c).filter((k) => !SKIP_SIG.test(k)).map((k) => c[k]).join('|')}`;
    if (sig !== this.sig) {
      this.sig = sig;
      this._build(aspect, weaponScale);
    }
    if (this.visible) this._drawAmmo();
  }

  _clear(group) {
    for (const ch of [...group.children]) {
      group.remove(ch);
      // Shared geometries are reused across rebuilds; only per-build ones are disposed.
      if (!ch.userData.shared) ch.geometry?.dispose();
    }
  }

  _solid(geo, mat, pos, parent = this.frame) {
    const mesh = new THREE.Mesh(geo, mat);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), this.edgeMat);
    if (pos) {
      mesh.position.copy(pos);
      edges.position.copy(pos);
    }
    parent.add(mesh, edges);
    return mesh;
  }

  _build(aspect, S) {
    const c = this.cfg;
    const viewH = 2 * c.adsSightDistance * Math.tan((c.viewmodelFov * DEG) / 2);
    const k = viewH / S; // gun-space metres per viewport-height fraction
    const wpx = k * aspect; // gun-space metres per viewport-width fraction
    const fx = (nx) => (nx - 0.5) * wpx;
    const fy = (ny) => (0.5 - ny) * k;
    const V = (nx, ny) => new THREE.Vector2(fx(nx), fy(ny));

    this.housingMat.color.set(c.housingColor);
    this.secondaryMat.color.set(c.secondaryColor);
    this.edgeMat.color.set(c.edgeColor);
    this.edgeMat.opacity = c.edgeOpacity;
    this.illumMat.color.set(c.illumColor).multiplyScalar(c.illumIntensity);
    this.reticleMat.color.set(c.reticleColor);
    this._clear(this.frame);

    // Left support centreline, mirrored for the right.
    const xc = 0.5 - c.scopeWidth / 2 + c.supportThickness / 2;
    const upTan = Math.tan(c.upperSupportAngle * DEG);
    const lowTan = Math.tan(c.lowerSupportAngle * DEG);
    const tipX = xc + ((c.upperBendY - c.topY) * upTan) / aspect;
    const bendX = xc + ((c.lowerBendY - c.lowerStartY) * lowTan) / aspect;
    const mountX = bendX + c.mountRun;
    const norm = [[tipX, c.topY], [xc, c.upperBendY], [xc, c.lowerStartY], [bendX, c.lowerBendY], [mountX, c.mountY]];
    const half = (c.supportThickness * wpx) / 2;
    const sides = [-1, 1].map((sgn) => norm.map(([x, y]) => V(sgn < 0 ? x : 1 - x, y)));

    let outerX = 0;
    for (const pts of sides) {
      const rib = ribbonOutline(pts, half);
      for (const p of rib.outline) outerX = Math.max(outerX, Math.abs(p.x));
      this._solid(extrudePolygon(rib.outline, c.supportDepth, 0.0016), this.housingMat);
      this._addStrip(pts, rib, k, wpx);
    }

    // Lower horizontal housing that carries the ammo display.
    const hb = c.housingBottomY;
    const ch = 0.012;
    const housing = [
      V(0.5 - c.housingTopHalfW, c.housingTopY), V(0.5 + c.housingTopHalfW, c.housingTopY),
      V(0.5 + c.housingBottomHalfW, hb - ch), V(0.5 + c.housingBottomHalfW - ch / aspect, hb),
      V(0.5 - c.housingBottomHalfW + ch / aspect, hb), V(0.5 - c.housingBottomHalfW, hb - ch),
    ];
    this._solid(extrudePolygon(housing, c.housingDepth, 0.0018), this.housingMat);

    // Mounting base transitions from the housing to the receiver.
    const base = [
      V(0.5 - c.baseTopHalfW, hb), V(0.5 + c.baseTopHalfW, hb),
      V(0.5 + c.baseBottomHalfW, c.baseBottomY), V(0.5 - c.baseBottomHalfW, c.baseBottomY),
    ];
    this._solid(extrudePolygon(base, c.baseDepth, 0.002), this.secondaryMat);

    // Right-hand adjustment dial with raised grip rings.
    const r = c.dialRadius * k;
    const len = c.dialLength * wpx;
    const dialX = fx(0.5 + c.scopeWidth / 2);
    const dialY = fy(c.dialY);
    const body = new THREE.CylinderGeometry(r, r, len, 24, 1);
    body.rotateZ(Math.PI / 2);
    this._solid(body, this.secondaryMat, new THREE.Vector3(dialX + len / 2, dialY, 0));
    for (let i = 0; i < 5; i++) {
      const ringGeo = new THREE.CylinderGeometry(r * 1.07, r * 1.07, len * 0.07, 24, 1);
      ringGeo.rotateZ(Math.PI / 2);
      this._solid(ringGeo, this.housingMat, new THREE.Vector3(dialX + len * (0.14 + i * 0.17), dialY, 0));
    }
    const cap = new THREE.CylinderGeometry(r * 0.6, r * 0.6, len * 0.14, 16, 1);
    cap.rotateZ(Math.PI / 2);
    this._solid(cap, this.housingMat, new THREE.Vector3(dialX + len * 0.93, dialY, 0));

    // Rear-face screws.
    for (const pts of sides) {
      for (const ny of [0.47, 0.56]) {
        const screw = new THREE.CylinderGeometry(0.0034, 0.0034, 0.004, 10, 1);
        screw.rotateX(Math.PI / 2);
        this._solid(screw, this.secondaryMat, new THREE.Vector3(pts[1].x, fy(ny), c.supportDepth / 2));
      }
    }

    // Ammo display sits flush on the rear face of the housing.
    // The display sits in front of the anchor plane, so shrink it toward the axis to project onto its target.
    const dz = c.housingDepth / 2 + 0.0007;
    const persp = (c.adsSightDistance - dz * S) / c.adsSightDistance;
    const dw = c.ammoWidth * wpx * persp;
    const dh = c.ammoHeight * k * persp;
    this.ammoPlane.scale.set(dw, dh, 1);
    this.ammoPlane.position.set(fx(0.5), fy(c.ammoCenterY) * persp, dz);
    this.ammoCanvas.height = Math.max(32, Math.round((512 * dh) / dw));
    this.ammoDrawn = '';

    this._buildReticle(k);

    this.dims = {
      outerX,
      topY: fy(c.topY),
      tipX: Math.abs(V(tipX, c.topY).x),
      viewBottomY: fy(c.housingTopY),
      housingBottomY: fy(hb),
      baseBottomY: fy(c.baseBottomY),
      ammo: this.ammoPlane.position.clone(),
      dialOuterX: dialX + len,
      dialY,
      reticleHalf: (c.reticleWidth / 2) * (k / REF_PX_H),
      reticleDrop: c.reticleDrop * (k / REF_PX_H),
    };
  }

  /** Thin cyan strip along the inner face of the lower support, wrapping round the inward bend. */
  _addStrip(pts, rib, k, wpx) {
    const c = this.cfg;
    const sw = c.illumWidth * wpx;
    const startY = (0.5 - (c.lowerStartY - 0.09)) * k;
    const avgX = (arr) => arr.reduce((s, p) => s + Math.abs(p.x), 0) / arr.length;
    const inner = avgX(rib.left) < avgX(rib.right) ? rib.left : rib.right;
    const pick = (arr) => [new THREE.Vector2(arr[1].x, startY), arr[2], arr[3], arr[4]];
    const centre = pick(pts);
    const shifted = pick(inner).map((p, i) => p.clone().add(centre[i].clone().sub(p).normalize().multiplyScalar(sw / 2)));
    const geo = extrudePolygon(ribbonOutline(shifted, sw / 2).outline, 0.004, 0.0004);
    const mesh = new THREE.Mesh(geo, this.illumMat);
    mesh.position.z = c.supportDepth / 2 - 0.0006;
    this.frame.add(mesh);
  }

  _buildReticle(k) {
    const c = this.cfg;
    this._clear(this.reticle);
    const px = k / REF_PX_H;
    const add = (geo, x, y, sx, sy) => {
      const m = new THREE.Mesh(geo, this.reticleMat);
      m.userData.shared = true;
      m.position.set(x, y, 0);
      // Boxes are 1 m deep by default; keep every reticle element flat.
      m.scale.set(sx, sy, geo === this.unit ? 0.0005 : 1);
      this.reticle.add(m);
    };
    const half = (c.reticleWidth / 2) * px;
    const gap = c.reticleGap * px;
    const outerStart = half - c.reticleOuterLength * px;
    const th = c.reticleThickness * px;
    const oth = c.reticleOuterThickness * px;

    add(this.circle, 0, 0, c.reticleDotSize * px, c.reticleDotSize * px);
    for (const sgn of [-1, 1]) {
      add(this.unit, (sgn * (gap + outerStart)) / 2, 0, outerStart - gap, th);
      add(this.unit, (sgn * (outerStart + half)) / 2, 0, half - outerStart, oth);
      for (let i = 0; i < 4; i++) {
        add(this.ring, sgn * (c.reticleMarkerStart + i * c.reticleMarkerSpacing) * px, 0, c.reticleMarkerSize * px, c.reticleMarkerSize * px);
      }
    }
    // The vertical line only runs downward from the aim point.
    const drop = c.reticleDrop * px;
    add(this.unit, 0, -(gap + drop) / 2, th, drop - gap);
    for (let i = 0; i < 4; i++) {
      add(this.ring, 0, -(c.reticleVMarkerStart + i * c.reticleVMarkerSpacing) * px, c.reticleMarkerSize * px, c.reticleMarkerSize * px);
    }
  }

  _drawAmmo() {
    const c = this.cfg;
    const text = String(this.ammo ?? 0);
    const key = `${text}|${c.ammoColor}|${this.ammoCanvas.height}`;
    if (key === this.ammoDrawn) return;
    this.ammoDrawn = key;
    const ctx = this.ammoCanvas.getContext('2d');
    const W = this.ammoCanvas.width;
    const H = this.ammoCanvas.height;
    ctx.fillStyle = '#04090c';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120,230,240,0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(3, 3, W - 6, H - 6);
    ctx.fillStyle = 'rgba(120,230,240,0.35)';
    for (const x of [18, W - 22]) ctx.fillRect(x, H * 0.3, 4, H * 0.4);
    ctx.font = `bold ${Math.round(H * 0.8)}px "Courier New", ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(120,230,240,0.07)';
    ctx.fillText('8'.repeat(Math.max(2, text.length)), W / 2, H / 2 + H * 0.05);
    ctx.shadowColor = c.ammoColor;
    ctx.shadowBlur = 14;
    ctx.fillStyle = c.ammoColor;
    ctx.fillText(text, W / 2, H / 2 + H * 0.05);
    ctx.shadowBlur = 0;
    this.ammoTex.needsUpdate = true;
  }

  /** Projected screen positions (0..1, origin top-left) of the optic's key points. */
  getMetrics(camera) {
    const d = this.dims;
    if (!d) return null;
    const v = new THREE.Vector3();
    const proj = (x, y, z = 0) => {
      v.set(x, y, z);
      this.anchor.localToWorld(v);
      v.applyMatrix4(camera.projectionMatrix);
      return { x: +(v.x * 0.5 + 0.5).toFixed(4), y: +(-v.y * 0.5 + 0.5).toFixed(4) };
    };
    return {
      reticle: proj(0, 0),
      leftOuter: proj(-d.outerX, 0),
      rightOuter: proj(d.outerX, 0),
      supportTop: proj(-d.tipX, d.topY),
      viewBottom: proj(0, d.viewBottomY),
      housingBottom: proj(0, d.housingBottomY),
      baseBottom: proj(0, d.baseBottomY),
      ammo: proj(d.ammo.x, d.ammo.y, d.ammo.z),
      dialOuter: proj(d.dialOuterX, d.dialY),
      reticleLeft: proj(-d.reticleHalf, 0),
      reticleRight: proj(d.reticleHalf, 0),
      reticleBottom: proj(0, -d.reticleDrop),
    };
  }
}
