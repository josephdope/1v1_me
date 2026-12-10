import * as THREE from '../../vendor/three.module.min.js';

const DEG = Math.PI / 180;
const REF_PX_H = 1080;
const BEVEL = 0.0009;

const GEOM_KEYS = [
  'scopeWidth', 'scopeHeight', 'scopeTop', 'supportThickness', 'upperSupportAngle', 'upperSupportLength',
  'lowerSupportAngle', 'lowerSupportLength', 'mountDrop', 'mountRun', 'baseWidth', 'baseHeight',
  'supportDepth', 'baseDepth', 'anchorX', 'anchorY', 'anchorZ', 'adsSightDistance', 'viewmodelFov',
  'reticleColor', 'reticleWidth', 'reticleHeight', 'reticleThickness', 'ammoWidth', 'ammoHeight',
];

/** Offsets a polyline into a closed outline of constant width with mitered joints and a flat horizontal start cap. */
export function ribbonOutline(points, half) {
  const n = points.length;
  const left = [];
  const right = [];
  const dir = (a, b) => new THREE.Vector2().subVectors(b, a).normalize();
  const norm = (d) => new THREE.Vector2(-d.y, d.x);
  for (let i = 0; i < n; i++) {
    let nrm;
    let scale = half;
    if (i === 0) nrm = norm(dir(points[0], points[1]));
    else if (i === n - 1) nrm = norm(dir(points[n - 2], points[n - 1]));
    else {
      const n1 = norm(dir(points[i - 1], points[i]));
      const n2 = norm(dir(points[i], points[i + 1]));
      nrm = new THREE.Vector2().addVectors(n1, n2).normalize();
      scale = half / Math.max(0.5, nrm.dot(n1));
    }
    left.push(points[i].clone().addScaledVector(nrm, scale));
    right.push(points[i].clone().addScaledVector(nrm, -scale));
  }
  // Slide the first pair along the first segment until both sit on the tip's horizontal line.
  const d0 = dir(points[0], points[1]);
  if (Math.abs(d0.y) > 1e-6) {
    for (const q of [left[0], right[0]]) q.addScaledVector(d0, (points[0].y - q.y) / d0.y);
  }
  return { left, right, outline: [...left, ...[...right].reverse()] };
}

export function extrudePolygon(pts, depth, bevel = BEVEL) {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), {
    depth: Math.max(0.001, depth - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
    steps: 1,
  });
  geo.translate(0, 0, -depth / 2 + bevel);
  return geo;
}

/**
 * Open U-frame magnified optic. Geometry is authored as projected screen targets at the ADS pose and converted
 * to gun space, so proportions stay put when the viewmodel FOV, gun scale or sight distance change.
 */
export class OpenFrameOptic {
  constructor(gun, cfg) {
    this.cfg = cfg;
    this.id = cfg.id;
    this.group = new THREE.Group();
    gun.add(this.group);
    this.anchor = new THREE.Object3D();
    this.group.add(this.anchor);
    this.frame = new THREE.Group();
    this.anchor.add(this.frame);
    this.reticle = new THREE.Group();
    this.anchor.add(this.reticle);

    this.metal = new THREE.MeshPhongMaterial({ color: 0x3a424f, specular: 0xc2d0e6, shininess: 110, flatShading: true });
    this.darkMetal = new THREE.MeshPhongMaterial({ color: 0x1f252e, specular: 0x6c7b92, shininess: 60, flatShading: true });
    this.edgeMat = new THREE.LineBasicMaterial({ color: 0x9fb2cf, transparent: true, opacity: 0.5 });
    this.reticleMat = new THREE.MeshBasicMaterial({ color: cfg.reticleColor });
    this.glowMat = new THREE.MeshBasicMaterial({
      color: cfg.reticleColor, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.reticleSegs = [];
    for (let i = 0; i < 5; i++) {
      const line = new THREE.Mesh(unit, this.reticleMat);
      const glow = new THREE.Mesh(unit, this.glowMat);
      this.reticle.add(glow, line);
      this.reticleSegs.push({ line, glow });
    }

    this.ammoGroup = new THREE.Group();
    gun.add(this.ammoGroup);
    this.ammoCanvas = document.createElement('canvas');
    this.ammoCanvas.width = 256;
    this.ammoCanvas.height = 128;
    this.ammoTex = new THREE.CanvasTexture(this.ammoCanvas);
    this.ammoTex.colorSpace = THREE.SRGBColorSpace;
    this.ammoPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.ammoTex, toneMapped: false }),
    );
    this.ammoHousing = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.darkMetal);
    this.ammoGroup.add(this.ammoHousing, this.ammoPlane);

    this.group.traverse((o) => { o.frustumCulled = false; });
    this.ammoGroup.traverse((o) => { o.frustumCulled = false; });

    this.sig = '';
    this.ammo = null;
    this.ammoDrawn = '';
    this.dims = null;
    this.ads = {
      anchorPos: new THREE.Vector3(),
      anchorQ: new THREE.Quaternion(),
    };
    this._euler = new THREE.Euler();
    this._attachQ = new THREE.Quaternion();
    this._tmp = new THREE.Vector3();
    this.setVisible(false);
  }

  setVisible(v) {
    this.group.visible = v;
    this.ammoGroup.visible = v && this.cfg.ammoDisplay;
    this.visible = v;
  }

  /** Anchor pose in gun space plus the ADS parameters the viewmodel needs. */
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

    const sig = `${aspect.toFixed(4)}|${weaponScale}|${GEOM_KEYS.map((k) => c[k]).join('|')}`;
    if (sig !== this.sig) {
      this.sig = sig;
      this._build(aspect, weaponScale);
    }

    this.ammoGroup.visible = this.visible && c.ammoDisplay;
    this.ammoGroup.position.set(c.ammoPosX, c.ammoPosY, c.ammoPosZ);
    this.ammoGroup.rotation.set(c.ammoRotX * DEG, 0, 0);
    if (this.ammoGroup.visible) this._drawAmmo();
  }

  _disposeChildren(group) {
    for (const ch of [...group.children]) {
      group.remove(ch);
      ch.geometry?.dispose();
    }
  }

  _build(aspect, S) {
    const c = this.cfg;
    const viewH = 2 * c.adsSightDistance * Math.tan((c.viewmodelFov * DEG) / 2);
    const k = viewH / S; // gun-space metres per viewport-height fraction
    const fx = (nx) => ((nx - 0.5) * viewH * aspect) / S;
    const fy = (ny) => (0.5 - ny) * k;

    const xc = 0.5 - c.scopeWidth / 2 + c.supportThickness / 2;
    const yTop = 0.5 - c.scopeTop;
    const yBottom = yTop + c.scopeHeight;
    const yBend = yBottom - c.mountDrop;
    const upA = Math.tan(c.upperSupportAngle * DEG);
    const lowA = Math.tan(c.lowerSupportAngle * DEG);
    const norm = [
      [xc + (c.upperSupportLength * upA) / aspect, yTop],
      [xc, yTop + c.upperSupportLength],
      [xc, yBend - c.lowerSupportLength],
      [xc + (c.lowerSupportLength * lowA) / aspect, yBend],
    ];
    norm.push([norm[3][0] + c.mountRun, yBottom]);
    const left = norm.map(([x, y]) => new THREE.Vector2(fx(x), fy(y)));
    const right = left.map((p) => new THREE.Vector2(-p.x, p.y));
    const half = (c.supportThickness * viewH * aspect) / S / 2;

    this._disposeChildren(this.frame);
    const outlines = [];
    for (const pts of [left, right]) {
      const rib = ribbonOutline(pts, half);
      outlines.push(rib.outline);
      const geo = extrudePolygon(rib.outline, c.supportDepth);
      this.frame.add(new THREE.Mesh(geo, this.metal), new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), this.edgeMat));
    }

    const baseW = c.baseWidth * viewH * aspect / S;
    const baseH = c.baseHeight * k;
    const baseTop = fy(yBottom);
    const baseShape = [
      new THREE.Vector2(-baseW / 2, baseTop), new THREE.Vector2(baseW / 2, baseTop),
      new THREE.Vector2(baseW / 2, baseTop - baseH), new THREE.Vector2(-baseW / 2, baseTop - baseH),
    ];
    const baseGeo = extrudePolygon(baseShape, c.baseDepth);
    this.frame.add(new THREE.Mesh(baseGeo, this.metal), new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo, 25), this.edgeMat));

    // Rail clamp joins the base to the receiver top so the optic is physically mounted.
    const receiverY = -c.anchorY;
    const clampH = Math.max(0.004, baseTop - baseH - receiverY + 0.004);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(baseW * 0.22, clampH, c.baseDepth * 0.9), this.darkMetal);
    clamp.position.set(0, baseTop - baseH - clampH / 2, 0);
    this.frame.add(clamp);

    let minX = Infinity;
    for (const p of outlines[0]) minX = Math.min(minX, p.x);
    this.dims = {
      outerX: -minX,
      topY: fy(yTop),
      openBottomY: fy(yBottom),
      baseY: baseTop - baseH / 2,
      baseTopY: baseTop,
      tipX: Math.abs(left[0].x),
    };

    this._buildReticle(k);
  }

  _buildReticle(k) {
    const c = this.cfg;
    const pxToM = k / REF_PX_H;
    const w = c.reticleWidth * pxToM;
    const h = c.reticleHeight * pxToM;
    const th = c.reticleThickness * pxToM;
    this.reticleMat.color.set(c.reticleColor);
    this.glowMat.color.set(c.reticleColor);
    // Chevron apex sits exactly on the optical axis; the stem and marks hang below it.
    const segs = [
      [0, 0, -w / 2, -h * 0.42],
      [0, 0, w / 2, -h * 0.42],
      [0, -h * 0.5, 0, -h],
      [-w * 0.55, -h * 0.62, -w * 0.55, -h * 0.82],
      [w * 0.55, -h * 0.62, w * 0.55, -h * 0.82],
    ];
    segs.forEach(([x0, y0, x1, y1], i) => {
      const { line, glow } = this.reticleSegs[i];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      for (const [mesh, t] of [[line, th], [glow, th * 3.2]]) {
        mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
        mesh.rotation.set(0, 0, Math.atan2(dy, dx));
        mesh.scale.set(len + t * 0.5, t, th);
      }
    });
  }

  _drawAmmo() {
    const c = this.cfg;
    const text = String(this.ammo ?? 0);
    const key = `${text}|${c.ammoColor}|${c.ammoWidth}|${c.ammoHeight}`;
    this.ammoHousing.scale.set(c.ammoWidth * 1.1, c.ammoHeight * 1.14, 0.014);
    this.ammoHousing.position.z = -0.0072;
    this.ammoPlane.scale.set(c.ammoWidth, c.ammoHeight, 1);
    this.ammoPlane.position.z = 0.0003;
    if (key === this.ammoDrawn) return;
    this.ammoDrawn = key;
    const ctx = this.ammoCanvas.getContext('2d');
    const W = this.ammoCanvas.width;
    const H = this.ammoCanvas.height;
    ctx.fillStyle = '#05080d';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(159,243,255,0.22)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.font = 'bold 104px "Courier New", ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(159,243,255,0.07)';
    ctx.fillText('8'.repeat(Math.max(2, text.length)), W / 2, H / 2 + 6);
    ctx.shadowColor = c.ammoColor;
    ctx.shadowBlur = 14;
    ctx.fillStyle = c.ammoColor;
    ctx.fillText(text, W / 2, H / 2 + 6);
    ctx.shadowBlur = 0;
    this.ammoTex.needsUpdate = true;
  }

  /** Projected screen positions (0..1, origin top-left) of the optic's key points. */
  getMetrics(camera) {
    const d = this.dims;
    if (!d) return null;
    const v = new THREE.Vector3();
    const proj = (obj, x, y, z) => {
      v.set(x, y, z);
      obj.localToWorld(v);
      v.applyMatrix4(camera.projectionMatrix);
      return { x: +(v.x * 0.5 + 0.5).toFixed(4), y: +(-v.y * 0.5 + 0.5).toFixed(4) };
    };
    return {
      reticle: proj(this.anchor, 0, 0, 0),
      leftOuter: proj(this.anchor, -d.outerX, 0, 0),
      rightOuter: proj(this.anchor, d.outerX, 0, 0),
      leftTip: proj(this.anchor, -d.tipX, d.topY, 0),
      openBottom: proj(this.anchor, 0, d.openBottomY, 0),
      base: proj(this.anchor, 0, d.baseY, 0),
      ammo: this.ammoGroup.visible ? proj(this.ammoGroup, 0, 0, 0) : null,
    };
  }
}
