import * as THREE from '../../vendor/three.module.min.js';

const DEG = Math.PI / 180;

const FINGER_PRESETS = {
  grip: {
    thumbYaw: 0.42, thumbPitch: -0.45, thumbCurl: -0.58,
    index: -0.82, middle: -1.18, ring: -1.24, pinky: -1.28,
    spread: 0.04,
  },
  support: {
    thumbYaw: 0.34, thumbPitch: -0.22, thumbCurl: -0.42,
    index: -0.78, middle: -0.92, ring: -0.98, pinky: -1.04,
    spread: 0.06,
  },
  holdMag: {
    thumbYaw: 0.48, thumbPitch: -0.32, thumbCurl: -0.68,
    index: -0.88, middle: -0.96, ring: -0.98, pinky: -0.92,
    spread: 0.05,
  },
  open: {
    thumbYaw: 0.25, thumbPitch: -0.1, thumbCurl: -0.18,
    index: -0.22, middle: -0.26, ring: -0.30, pinky: -0.34,
    spread: 0.1,
  },
  pullHandle: {
    thumbYaw: 0.28, thumbPitch: -0.25, thumbCurl: -0.45,
    index: -1.15, middle: -1.22, ring: -1.1, pinky: -1.0,
    spread: 0.03,
  },
};

/**
 * Stylized articulated first-person arm and gloved hand rig with analytic 2-bone IK.
 * Palm local frame: forward = -Z (knuckles -> fingertips), up = +Y (dorsal), wrist = +Z.
 */
export class ArmRig {
  constructor(parent, side = 'left', accentHex = 0xff8c38) {
    this.side = side;
    this.sign = side === 'left' ? -1 : 1; // -1 left, +1 right
    this.medial = -this.sign; // Inner thumb side: +1 for left hand, -1 for right hand

    this.root = new THREE.Group();
    parent.add(this.root);

    this.upperArmLen = 0.29;
    this.forearmLen = 0.31;

    this._buildMaterials(accentHex);
    this._buildArmMeshes();
    this._buildHandMeshes();

    this.root.traverse((o) => { o.frustumCulled = false; });

    // Scratch math objects (zero allocations per frame)
    this._shoulder = new THREE.Vector3();
    this._wrist = new THREE.Vector3();
    this._elbow = new THREE.Vector3();
    this._pole = new THREE.Vector3();
    this._toWrist = new THREE.Vector3();
    this._bendDir = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._back = new THREE.Vector3();
    this._upRef = new THREE.Vector3();
    this._sideVec = new THREE.Vector3();
    this._orthoUp = new THREE.Vector3();
    this._mat = new THREE.Matrix4();
    this._tmpQ = new THREE.Quaternion();
  }

  _buildMaterials(accentHex) {
    this.sleeveMat = new THREE.MeshPhongMaterial({ color: 0x263040, specular: 0x5c6e8a, shininess: 28 });
    this.armorMat = new THREE.MeshPhongMaterial({ color: 0x455368, specular: 0x8ea3c2, shininess: 52 });
    this.gloveMat = new THREE.MeshPhongMaterial({ color: 0x222934, specular: 0x566882, shininess: 36 });
    this.knuckleMat = new THREE.MeshPhongMaterial({ color: 0x617087, specular: 0xbcd0eb, shininess: 70 });
    this.accentMat = new THREE.MeshPhongMaterial({ color: accentHex, specular: 0x553311, shininess: 28 });
  }

  setAccentColor(hex) {
    this.accentMat.color.setHex(hex || 0xff8c38);
  }

  _buildArmMeshes() {
    // Upper arm group aligned along -Z from shoulder -> elbow
    this.upperArm = new THREE.Group();
    const uGeo = new THREE.CylinderGeometry(0.043, 0.039, 1, 10);
    uGeo.rotateX(Math.PI / 2);
    uGeo.translate(0, 0, -0.5);
    this.upperMesh = new THREE.Mesh(uGeo, this.sleeveMat);
    this.upperArm.add(this.upperMesh);

    const elbowPad = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.064, 0.076), this.armorMat);
    elbowPad.position.set(0, -0.004, -1.0);
    this.elbowPad = elbowPad;
    this.upperArm.add(elbowPad);
    this.root.add(this.upperArm);

    // Forearm group aligned along -Z from elbow -> wrist
    this.forearm = new THREE.Group();
    const fGeo = new THREE.CylinderGeometry(0.032, 0.041, 1, 12);
    fGeo.rotateX(Math.PI / 2);
    fGeo.translate(0, 0, -0.5);
    this.forearmMesh = new THREE.Mesh(fGeo, this.sleeveMat);
    this.forearm.add(this.forearmMesh);

    // Tactical bracer plate + accent trim on outer dorsal side of forearm
    this.bracerPlate = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.022, 0.17), this.armorMat);
    this.bracerPlate.position.set(this.sign * 0.006, 0.029, -0.17);
    this.forearm.add(this.bracerPlate);

    this.bracerStripe = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.14), this.accentMat);
    this.bracerStripe.position.set(this.sign * 0.026, 0.038, -0.17);
    this.forearm.add(this.bracerStripe);

    this.wristCuff = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.056, 0.042), this.armorMat);
    this.wristCuff.position.set(0, 0.002, -0.285);
    this.forearm.add(this.wristCuff);

    this.root.add(this.forearm);
  }

  _buildHandMeshes() {
    this.wristPivot = new THREE.Group();
    this.root.add(this.wristPivot);

    this.palm = new THREE.Group();
    this.wristPivot.add(this.palm);

    // Palm extends forward along -Z from wrist (z = 0) to knuckles (z = -0.082)
    const palmCore = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.028, 0.082), this.gloveMat);
    palmCore.position.set(0, 0, -0.041);
    this.palm.add(palmCore);

    // Dorsal armored knuckle guard
    const dorsalPlate = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.012, 0.056), this.knuckleMat);
    dorsalPlate.position.set(0, 0.015, -0.045);
    this.palm.add(dorsalPlate);

    const knuckleBar = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.014, 0.018), this.knuckleMat);
    knuckleBar.position.set(0, 0.016, -0.076);
    this.palm.add(knuckleBar);

    // Dedicated magazine hold anchor tucked cleanly into the palm & finger pocket
    this.magHoldAnchor = new THREE.Object3D();
    this.magHoldAnchor.position.set(this.medial * 0.012, -0.044, -0.056);
    this.palm.add(this.magHoldAnchor);

    // Thumb (on medial side)
    this.thumbBase = new THREE.Group();
    this.thumbBase.position.set(this.medial * 0.038, -0.004, -0.024);
    this.palm.add(this.thumbBase);

    const thumbProx = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.036), this.gloveMat);
    thumbProx.position.set(0, 0, -0.018);
    this.thumbBase.add(thumbProx);

    this.thumbTipPivot = new THREE.Group();
    this.thumbTipPivot.position.set(0, 0, -0.035);
    this.thumbBase.add(this.thumbTipPivot);
    const thumbDist = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.028), this.gloveMat);
    thumbDist.position.set(0, 0, -0.014);
    this.thumbTipPivot.add(thumbDist);

    // Four articulated fingers: index (closest to medial), middle, ring, pinky
    this.fingers = [];
    const specs = [
      { key: 'index', x: this.medial * 0.027, len1: 0.036, len2: 0.028, w: 0.0155 },
      { key: 'middle', x: this.medial * 0.009, len1: 0.040, len2: 0.030, w: 0.016 },
      { key: 'ring', x: -this.medial * 0.009, len1: 0.037, len2: 0.028, w: 0.015 },
      { key: 'pinky', x: -this.medial * 0.027, len1: 0.030, len2: 0.024, w: 0.0135 },
    ];
    for (const sp of specs) {
      const base = new THREE.Group();
      base.position.set(sp.x, 0.002, -0.080);
      this.palm.add(base);

      const prox = new THREE.Mesh(new THREE.BoxGeometry(sp.w, sp.w, sp.len1), this.gloveMat);
      prox.position.set(0, 0, -sp.len1 * 0.5);
      base.add(prox);

      const midPivot = new THREE.Group();
      midPivot.position.set(0, 0, -sp.len1);
      base.add(midPivot);

      const dist = new THREE.Mesh(new THREE.BoxGeometry(sp.w * 0.92, sp.w * 0.92, sp.len2), this.gloveMat);
      dist.position.set(0, 0, -sp.len2 * 0.5);
      midPivot.add(dist);

      this.fingers.push({ key: sp.key, base, midPivot, baseX: sp.x });
    }
  }

  /**
   * Smoothly blends finger curl between two named presets (`presetA` -> `presetB` by `alpha`).
   */
  setFingerPose(presetA, presetB = presetA, alpha = 0) {
    const a = FINGER_PRESETS[presetA] || FINGER_PRESETS.support;
    const b = FINGER_PRESETS[presetB] || a;
    const t = Math.max(0, Math.min(1, alpha));
    const lerp = (x, y) => x + (y - x) * t;

    const thumbYaw = lerp(a.thumbYaw, b.thumbYaw) * this.medial;
    const thumbPitch = lerp(a.thumbPitch, b.thumbPitch);
    const thumbCurl = lerp(a.thumbCurl, b.thumbCurl);
    this.thumbBase.rotation.set(thumbPitch, -thumbYaw, 0);
    this.thumbTipPivot.rotation.set(thumbCurl, 0, 0);

    const spread = lerp(a.spread, b.spread);
    for (let i = 0; i < this.fingers.length; i++) {
      const f = this.fingers[i];
      const curl = lerp(a[f.key], b[f.key]);
      const splay = (1.5 - i) * spread * this.medial;
      f.base.rotation.set(curl * 0.65, -splay, 0);
      f.midPivot.rotation.set(curl * 0.85, 0, 0);
    }
  }

  /**
   * Places the hand at `wristPos` / `wristQuat` in `this.root` space and solves 2-bone IK
   * from `shoulderPos` -> elbow -> `wristPos` so forearm and upper arm connect without gaps.
   */
  solvePose(wristPos, wristQuat, shoulderPos) {
    this.wristPivot.position.copy(wristPos);
    this.wristPivot.quaternion.copy(wristQuat);

    this._shoulder.copy(shoulderPos);
    this._wrist.copy(wristPos);
    this._toWrist.subVectors(this._wrist, this._shoulder);

    const L1 = this.upperArmLen;
    const L2 = this.forearmLen;
    let dist = this._toWrist.length();
    if (dist < 0.04) {
      this._toWrist.set(0, 0, -0.04);
      dist = 0.04;
    }

    // Clamp max reach slightly under L1 + L2 so the elbow retains a natural bend.
    const maxReach = (L1 + L2) * 0.985;
    if (dist > maxReach) {
      // Shift shoulder slightly toward wrist so the wrist remains locked to its weapon anchor.
      this._dir.copy(this._toWrist).divideScalar(dist);
      this._shoulder.copy(this._wrist).addScaledVector(this._dir, -maxReach);
      this._toWrist.subVectors(this._wrist, this._shoulder);
      dist = maxReach;
    }

    const minReach = Math.abs(L1 - L2) + 0.03;
    const clampedDist = Math.max(minReach, dist);

    // Law of cosines for elbow distance and perpendicular offset
    const a = (L1 * L1 - L2 * L2 + clampedDist * clampedDist) / (2 * clampedDist);
    const h = Math.sqrt(Math.max(0.0001, L1 * L1 - a * a));

    this._dir.copy(this._toWrist).divideScalar(dist);
    // Outward + downward pole vector gives a natural first-person elbow tuck
    this._pole.set(this.sign * 0.55, -0.85, 0.25).normalize();
    // Orthonormalize pole against shoulder->wrist axis
    const dot = this._pole.dot(this._dir);
    this._bendDir.copy(this._pole).addScaledVector(this._dir, -dot);
    if (this._bendDir.lengthSq() < 1e-5) {
      this._bendDir.set(this.sign, -1, 0);
    }
    this._bendDir.normalize();

    this._elbow.copy(this._shoulder)
      .addScaledVector(this._dir, a)
      .addScaledVector(this._bendDir, h);

    // Upper arm: shoulder -> elbow
    this._aimSegment(this.upperArm, this._shoulder, this._elbow, this._upRef.set(0, 1, 0));
    const uDist = this._shoulder.distanceTo(this._elbow);
    this.upperMesh.scale.set(1, 1, uDist);
    this.elbowPad.position.set(0, -0.004, -uDist);

    // Forearm: elbow -> wrist, using palm dorsal up-vector to prevent wrist twisting
    this._upRef.set(0, 1, 0).applyQuaternion(wristQuat);
    this._aimSegment(this.forearm, this._elbow, this._wrist, this._upRef);
    const fDist = this._elbow.distanceTo(this._wrist);
    this.forearmMesh.scale.set(1, 1, fDist);
    this.bracerPlate.position.set(this.sign * 0.006, 0.029, -fDist * 0.55);
    this.bracerPlate.scale.set(1, 1, Math.min(1, fDist / 0.30));
    this.bracerStripe.position.set(this.sign * 0.026, 0.038, -fDist * 0.55);
    this.bracerStripe.scale.set(1, 1, Math.min(1, fDist / 0.30));
    this.wristCuff.position.set(0, 0.002, -Math.max(0.03, fDist - 0.022));
  }

  _aimSegment(obj, from, to, upHint) {
    obj.position.copy(from);
    this._dir.subVectors(to, from);
    const len = this._dir.length();
    if (len < 1e-5) return;
    this._dir.divideScalar(len); // Segment local -Z points along this vector

    // Forward is -Z, so local +Z = -dir
    this._back.copy(this._dir).negate();
    this._sideVec.crossVectors(upHint, this._back);
    if (this._sideVec.lengthSq() < 1e-5) {
      this._sideVec.set(1, 0, 0);
    }
    this._sideVec.normalize();
    this._orthoUp.crossVectors(this._back, this._sideVec).normalize();

    this._mat.makeBasis(this._sideVec, this._orthoUp, this._back);
    obj.quaternion.setFromRotationMatrix(this._mat);
  }
}
