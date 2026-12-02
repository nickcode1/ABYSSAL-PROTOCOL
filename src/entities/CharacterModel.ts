import * as THREE from 'three';
import type { Kit } from '../data/crew';
import { facet, glow, hdr, toon } from '../graphics/materials';
import { PAL, PixelCanvas, PixelTextureGenerator as Pix, hexStr, type PixelLook } from '../graphics/PixelTextureGenerator';

export interface CharacterLook extends PixelLook {
  kit?: Kit[];
  height?: number;
  /** Heavy diving helmet + tank backpack (the player). */
  diver?: boolean;
  /** Wheeled maintenance automaton (Bram). */
  bot?: boolean;
}

const ANIM_FPS = 10;
const WALK = [1, 0, -1, 0];
const BOB = [0, 1, 0, 1];
const DIRS = 16;

/**
 * Chunky low-poly "toy" figure built from boxes, skinned with 16×16 pixel
 * textures (face, suit, hair). Faces +Z. Poses update on a stepped 10 FPS clock
 * while the figure itself glides smoothly, like a classic handheld sprite.
 */
export class CharacterModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hand = new THREE.Object3D();
  readonly height: number;
  private legs: THREE.Group[] = [];
  private arms: THREE.Group[] = [];
  private head = new THREE.Group();
  private faceMat: THREE.MeshToonMaterial | null = null;
  private faceOpen: THREE.Texture | null = null;
  private faceBlink: THREE.Texture | null = null;
  private clock = 0;
  private frame = 0;
  private idleFrame = 0;
  private blinkTimer = 2 + Math.random() * 3;

  constructor(look: CharacterLook) {
    const h = look.height ?? 1;
    const kit = new Set(look.kit ?? []);
    this.height = 1.75 * h;
    this.root.add(this.body);
    this.body.scale.setScalar(h);
    if (look.bot) {
      this.buildBot(look);
      this.addBlob(h);
      return;
    }

    const suitFront = toon({ map: Pix.suitFront(look) });
    const suitPlain = toon({ map: Pix.suitPlain(look) });
    const accent = toon({ map: Pix.plain(look.accent, 0.55) });
    const skin = toon({ color: look.skin });

    // ---- legs (pivot at hip) ----
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.15, 0.38, 0);
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.24), suitPlain);
      thigh.position.y = -0.15;
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.32), accent);
      boot.position.set(0, -0.32, 0.03);
      thigh.castShadow = boot.castShadow = true;
      leg.add(thigh, boot);
      this.body.add(leg);
      this.legs.push(leg);
    }

    // ---- torso (+z face carries the jumpsuit details) ----
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.56, 0.42), [suitPlain, suitPlain, suitPlain, suitPlain, suitFront, suitPlain]);
    torso.position.y = 0.66;
    torso.castShadow = true;
    this.body.add(torso);

    // ---- arms (pivot at shoulder) ----
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.41, 0.9, 0);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.38, 0.19), kit.has('labcoat') ? toon({ color: 0xa9b0a6 }) : suitPlain);
      sleeve.position.y = -0.18;
      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.17), look.diver ? accent : skin);
      glove.position.y = -0.42;
      sleeve.castShadow = true;
      arm.add(sleeve, glove);
      this.body.add(arm);
      this.arms.push(arm);
    }
    this.hand.position.set(0, -0.45, 0.08);
    this.arms[1].add(this.hand);

    // ---- head ----
    this.head.position.y = 1.2;
    this.body.add(this.head);
    if (look.diver) this.buildDiver(look, accent);
    else this.buildHead(look, kit, skin);
    this.buildKit(look, kit);
    this.buildWear(look);

    // Grounded proportions (less "toy"): legs lengthened, everything above the hip raised to match.
    const lift = 0.12;
    for (const child of this.body.children) if (!this.legs.includes(child as THREE.Group)) child.position.y += lift;
    for (const leg of this.legs) {
      leg.scale.y = (leg.position.y + lift) / leg.position.y;
      leg.position.y += lift;
    }
    this.height = (1.75 + lift) * h;

    this.addBlob(h);
  }

  /**
   * Scuffed, patched work gear on everyone: a webbing belt with pouches, knee
   * pads and a darker shoulder patch. The diver also gets an air hose from tank
   * to helmet and a chest lamp housing.
   */
  private buildWear(look: CharacterLook): void {
    const webbing = toon({ color: 0x2e3532 });
    const pouchMat = toon({ color: 0x474b44 });
    const worn = toon({ color: new THREE.Color(look.suit).multiplyScalar(0.62).getHex() });
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.46), webbing);
    belt.position.y = 0.4;
    this.body.add(belt);
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.1), pouchMat);
    pouch.position.set(-0.22, 0.36, 0.25);
    const pouch2 = pouch.clone();
    pouch2.position.set(0.3, 0.36, 0.08);
    pouch2.rotation.y = Math.PI / 2;
    this.body.add(pouch, pouch2);
    for (const leg of this.legs) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.06), look.diver ? toon({ color: 0x6b6559 }) : worn);
      pad.position.set(0, -0.2, 0.13);
      leg.add(pad);
    }
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.12, 0.2), worn);
    patch.position.set(0, -0.06, 0);
    this.arms[0].add(patch);
    if (look.diver) {
      // Air hose: tank valve over the shoulder into the helmet collar.
      const pts = [new THREE.Vector3(0, 1.14, -0.44), new THREE.Vector3(0.26, 1.28, -0.34), new THREE.Vector3(0.32, 1.22, 0.0), new THREE.Vector3(0.22, 1.18, 0.18)];
      const hose = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.04, 5), toon({ color: 0x1d2627 }));
      this.body.add(hose);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.08), toon({ color: 0x2e3532 }));
      housing.position.set(0.2, 0.86, 0.2);
      this.body.add(housing);
    }
  }

  /** Hard-edged pixel blob shadow keeps characters grounded with shadows off. */
  private addBlob(h: number): void {
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ map: Pix.blob(), transparent: true, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.015;
    blob.scale.setScalar(h);
    this.root.add(blob);
  }

  /** Eye material of a bot (so story code can switch it on/off). */
  botEye: THREE.MeshBasicMaterial | null = null;

  /**
   * UNIT-04: tread base (two wheel "legs" so the walk cycle wobbles them),
   * a hazard-striped chassis, two claw arms and a periscope head with one eye.
   */
  private buildBot(look: CharacterLook): void {
    const shell = toon({ map: Pix.plain(look.suit, 0.55) });
    const trim = toon({ map: Pix.hazardPaint() });
    const dark = toon({ color: 0x1e1a17 });
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.3, 0.2, 0);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 8).rotateZ(Math.PI / 2), dark);
      const hub = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.1), toon({ color: look.accent }));
      wheel.castShadow = true;
      leg.add(wheel, hub);
      this.body.add(leg);
      this.legs.push(leg);
    }
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), dark);
    tread.position.y = 0.22;
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.52, 0.56), shell);
    chassis.position.y = 0.62;
    chassis.castShadow = true;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.1, 0.58), trim);
    band.position.y = 0.42;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.04), hdr(0x4e9a62, 1.2));
    panel.position.set(0.12, 0.7, 0.29);
    this.body.add(tread, chassis, band, panel);
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.44, 0.78, 0);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.08), toon({ color: 0x566360 }));
      strut.position.y = -0.18;
      const claw = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.16), toon({ color: look.accent }));
      claw.position.y = -0.38;
      arm.add(strut, claw);
      this.body.add(arm);
      this.arms.push(arm);
    }
    this.head.position.y = 0.92;
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.08), dark);
    neck.position.y = 0.12;
    const scope = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.24, 0.3), shell);
    scope.position.y = 0.36;
    scope.castShadow = true;
    this.botEye = hdr(0xb87d3b, 2.2);
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 8).rotateX(Math.PI / 2), this.botEye);
    eye.position.set(0, 0.36, 0.17);
    const aerial = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.03), dark);
    aerial.position.set(-0.14, 0.62, -0.06);
    this.head.add(neck, scope, eye, aerial);
    this.body.add(this.head);
  }

  private buildHead(look: CharacterLook, kit: Set<Kit>, skin: THREE.Material): void {
    const glasses = kit.has('glasses');
    this.faceOpen = Pix.face(look, false, glasses);
    this.faceBlink = Pix.face(look, true, glasses);
    this.faceMat = toon({ map: this.faceOpen });
    const hair = toon({ map: Pix.hair(look) });
    // +x, -x, +y, -y, +z (face), -z
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.56, 0.54), [hair, hair, hair, skin, this.faceMat, hair]);
    head.position.y = 0.28;
    head.castShadow = true;
    this.head.add(head);
  }

  /** Brass dive helmet with a big cyan porthole, brass collar and shoulders, yellow air tank. */
  private buildDiver(look: CharacterLook, accent: THREE.Material): void {
    const brass = toon({ map: Pix.helmet() });
    const brassDark = toon({ color: 0x3a3020 });
    const dome = new THREE.Mesh(facet(new THREE.IcosahedronGeometry(0.39, 1)), brass);
    dome.scale.set(1, 0.95, 1);
    dome.position.y = 0.34;
    dome.castShadow = true;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.46, 0.14, 10), brassDark);
    collar.position.y = 0.0;
    this.head.add(dome, collar);
    // Porthole visor: brass ring, glassy cyan disc, a hard white glint.
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12), brassDark);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.34, 0.38);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.11, 12), hdr(0x4a6e70, 0.85));
    glass.rotation.x = Math.PI / 2;
    glass.position.set(0, 0.34, 0.39);
    const shine = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.02), hdr(0xb8d4ce, 1.2));
    shine.position.set(-0.09, 0.43, 0.45);
    this.head.add(ring, glass, shine);
    for (const side of [-1, 1]) {
      const port = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 8), glow(PAL.teal0));
      port.rotation.z = Math.PI / 2;
      port.position.set(side * 0.4, 0.36, 0.02);
      const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), brassDark);
      bolt.position.set(side * 0.3, 0.1, 0.28);
      this.head.add(port, bolt);
    }
    // Shoulder pauldrons.
    for (const arm of this.arms) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.26), brassDark);
      pad.position.y = 0.04;
      arm.add(pad);
    }
    // Yellow air tank + brass valve on the back.
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.16), accent);
    pack.position.set(0, 0.74, -0.28);
    pack.castShadow = true;
    this.body.add(pack);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.6, 8), toon({ color: 0x6b6559 }));
    tank.position.set(0, 0.76, -0.44);
    tank.castShadow = true;
    const valve = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), brassDark);
    valve.position.set(0, 1.14, -0.44);
    this.body.add(tank, valve);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.06), hdr(0xdce8e2, 1.4));
    lamp.position.set(0.2, 0.86, 0.22);
    this.body.add(lamp);
    void look;
  }

  /** Accessories that give each crew member a unique silhouette. */
  private buildKit(look: CharacterLook, kit: Set<Kit>): void {
    const hair = toon({ map: Pix.hair(look) });
    const acc = toon({ color: look.accent });
    if (kit.has('coat') || kit.has('labcoat')) {
      const lab = kit.has('labcoat');
      const coatCol = lab ? 0xa9b0a6 : new THREE.Color(look.suit).multiplyScalar(0.8).getHex();
      // Open-front coat: plain sides/back, front face shows the suit through a gap.
      const front = new PixelCanvas(16);
      front.fill('rgba(0,0,0,0)').rect(0, 0, 5, 16, hexStr(coatCol)).rect(11, 0, 5, 16, hexStr(coatCol)).rect(4, 0, 1, 16, PAL.ink).rect(11, 0, 1, 16, PAL.ink);
      if (lab) front.rect(1, 4, 3, 3, PAL.steel4);
      const coat = toon({ color: coatCol });
      const frontMat = toon({ map: front.texture(), transparent: true, alphaTest: 0.5 });
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.58, 0.46), [coat, coat, coat, coat, frontMat, coat]);
      shell.position.y = 0.66;
      shell.castShadow = true;
      this.body.add(shell);
      const tails = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.3, 0.46), [coat, coat, coat, coat, frontMat, coat]);
      tails.position.y = 0.26;
      tails.castShadow = true;
      this.body.add(tails);
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.5), coat);
      collar.position.y = 0.97;
      this.body.add(collar);
    }
    if (kit.has('cap')) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.58), acc);
      cap.position.y = 0.6;
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.24), acc);
      brim.position.set(0, 0.54, 0.36);
      this.head.add(cap, brim);
    }
    if (kit.has('bun')) {
      const bun = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.22), hair);
      bun.position.set(0, 0.6, -0.22);
      this.head.add(bun);
    }
    if (kit.has('goggles')) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.56), toon({ color: 0x18181b }));
      band.position.y = 0.48;
      this.head.add(band);
      for (const side of [-1, 1]) {
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.06), glow(PAL.amber2));
        lens.position.set(side * 0.13, 0.48, 0.29);
        this.head.add(lens);
      }
    }
    if (kit.has('headset')) {
      for (const side of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.2), toon({ color: 0x18181b }));
        ear.position.set(side * 0.33, 0.28, 0);
        this.head.add(ear);
      }
      const antenna = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.04), toon({ color: 0x18181b }));
      antenna.position.set(0.34, 0.6, -0.04);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), glow(PAL.amber3));
      tip.position.set(0.34, 0.83, -0.04);
      const mic = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.24), toon({ color: 0x18181b }));
      mic.position.set(0.3, 0.14, 0.18);
      this.head.add(antenna, tip, mic);
    }
    if (kit.has('weldpack')) {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.66, 0.34), toon({ map: Pix.plain(0x7d5530, 0.5) }));
      pack.position.set(0, 0.74, -0.38);
      pack.castShadow = true;
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.8, 6), toon({ color: 0x283333 }));
      tank.position.set(0.22, 0.86, -0.6);
      const hose = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.4), toon({ color: 0x18181b }));
      hose.position.set(0.36, 0.6, -0.2);
      this.body.add(pack, tank, hose);
    }
    if (kit.has('toolbelt')) {
      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.48), toon({ color: 0x4a2a1a }));
      belt.position.y = 0.42;
      this.body.add(belt);
      for (const x of [-0.24, 0.24]) {
        const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.1), toon({ color: 0x6e3b26 }));
        pouch.position.set(x, 0.38, 0.26);
        this.body.add(pouch);
      }
    }
    if (kit.has('armband')) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.1, 0.21), glow(PAL.red));
      band.position.y = -0.1;
      this.arms[0].add(band);
    }
  }

  /** Snap visual facing to 16 directions for a crisp, sprite-like turn. */
  setFacing(yaw: number): void {
    const step = (Math.PI * 2) / DIRS;
    this.root.rotation.y = Math.round(yaw / step) * step;
  }

  /** speed01: 0 idle … 1 full run. Poses only change on the stepped clock. */
  animate(dt: number, speed01: number, opts: { talking?: boolean; nervous?: boolean } = {}): void {
    // Blinks swap face frames rather than scaling geometry.
    this.blinkTimer -= dt;
    if (this.faceMat) {
      const want = this.blinkTimer < 0.12 ? this.faceBlink : this.faceOpen;
      if (this.faceMat.map !== want) {
        this.faceMat.map = want;
        this.faceMat.needsUpdate = true;
      }
      if (this.blinkTimer < 0) this.blinkTimer = 2 + Math.random() * 4;
    }

    this.clock += dt;
    const frameDur = 1 / ANIM_FPS;
    if (this.clock < frameDur) return;
    this.clock %= frameDur;

    const moving = speed01 > 0.15;
    if (moving) {
      this.frame = (this.frame + 1) % 4;
      const swing = WALK[this.frame] * Math.min(1, speed01 + 0.3);
      this.legs[0].rotation.x = swing * 0.55;
      this.legs[1].rotation.x = -swing * 0.55;
      this.arms[0].rotation.x = -swing * 0.7;
      this.arms[1].rotation.x = swing * 0.7;
      this.body.position.y = BOB[this.frame] * 0.05;
      this.body.rotation.x = 0.1;
      this.head.rotation.set(0, 0, 0);
    } else {
      this.idleFrame++;
      for (const l of this.legs) l.rotation.x = 0;
      for (const a of this.arms) a.rotation.x = 0;
      this.body.rotation.x = 0;
      // 2-frame breathing at ~2 FPS.
      this.body.position.y = Math.floor(this.idleFrame / 5) % 2 === 0 ? 0 : 0.025;
      this.head.rotation.z = opts.nervous ? (Math.floor(this.idleFrame / 3) % 2 === 0 ? 0.08 : -0.08) : 0;
      this.head.rotation.x = opts.talking ? (Math.floor(this.idleFrame / 2) % 2 === 0 ? 0.08 : -0.04) : 0;
      if (opts.talking) this.arms[1].rotation.x = Math.floor(this.idleFrame / 4) % 2 === 0 ? -0.5 : -0.2;
    }
  }
}
