import * as THREE from 'three';

/**
 * Keyboard + mouse state. Uses `KeyboardEvent.code` so WASD works on any layout.
 * "Pressed" sets are edge-triggered and cleared at the end of every frame.
 */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private mouseDownSet = new Set<number>();
  private mousePressedSet = new Set<number>();
  private wheelAccum = 0;

  /** Normalised device coords (-1..1) for raycasting. */
  readonly ndc = new THREE.Vector2();
  /** Client pixel coords. */
  readonly screen = { x: 0, y: 0 };

  constructor(target: HTMLElement) {
    const block = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    window.addEventListener('keydown', (e) => {
      if (block.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDownSet.clear();
    });

    target.addEventListener('mousemove', (e) => this.setMouse(e));
    window.addEventListener('mousemove', (e) => this.setMouse(e));
    target.addEventListener('mousedown', (e) => {
      this.setMouse(e);
      this.mouseDownSet.add(e.button);
      this.mousePressedSet.add(e.button);
    });
    window.addEventListener('mouseup', (e) => this.mouseDownSet.delete(e.button));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener(
      'wheel',
      (e) => {
        this.wheelAccum += Math.sign(e.deltaY);
      },
      { passive: true },
    );
  }

  private setMouse(e: MouseEvent): void {
    this.screen.x = e.clientX;
    this.screen.y = e.clientY;
    this.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  wasPressed(...codes: string[]): boolean {
    return codes.some((c) => this.pressed.has(c));
  }

  mouseDown(button = 0): boolean {
    return this.mouseDownSet.has(button);
  }

  mousePressed(button = 0): boolean {
    return this.mousePressedSet.has(button);
  }

  /** Returns -1, 0 or 1 wheel steps since last frame. */
  consumeWheel(): number {
    const w = this.wheelAccum;
    this.wheelAccum = 0;
    return Math.sign(w);
  }

  /** WASD / arrows movement vector on the ground plane (x right, z toward camera). */
  moveAxis(out: THREE.Vector2): THREE.Vector2 {
    const x = (this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0) - (this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0);
    const z = (this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0) - (this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0);
    out.set(x, z);
    if (out.lengthSq() > 1) out.normalize();
    return out;
  }

  endFrame(): void {
    this.pressed.clear();
    this.mousePressedSet.clear();
  }
}
