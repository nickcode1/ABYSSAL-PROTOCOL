import type { AudioEngine } from '../audio/AudioEngine';
import type { Input } from '../core/Input';
import { CREW, type CrewId } from '../data/crew';
import { resolveText, TONE_TRAITS, type Choice, type DialogueTree, type DNode, type Effect } from '../data/dialogue';
import type { GameState } from '../state/GameState';
import { $, richText } from './dom';
import { portrait } from './portraits';

const MOOD_GLYPH: Record<string, string> = { tired: 'zZ', nervous: '!!', angry: '#!', warm: '♥', guarded: '...', neutral: '' };
const VOICE: Partial<Record<CrewId | 'vance', number>> = { thorne: 330, toby: 620, sato: 480, mercer: 400, sparks: 560, rostova: 520, bram: 900, vance: 440 };

/**
 * Runs a dialogue tree: typewriter text, choice selection (mouse, 1–4, arrows),
 * effect application, and Chronicle logging of the tone the player chose.
 */
export class DialogueUI {
  private root = $('dialogue');
  private face = $('dlg-face');
  private mood = $('dlg-mood');
  private name = $('dlg-name');
  private role = $('dlg-role');
  private text = $('dlg-text');
  private choicesEl = $('dlg-choices');
  private cont = $('dlg-continue');

  private tree: DialogueTree | null = null;
  private node: DNode | null = null;
  private full = '';
  private shown = 0;
  private typing = false;
  private choices: Choice[] = [];
  private sel = 0;
  private onEnd: (() => void) | null = null;
  private blipCounter = 0;

  constructor(
    private state: GameState,
    private audio: AudioEngine,
    private applyEffects: (effects: Effect[], npc: CrewId) => void,
  ) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    this.root.addEventListener('click', () => {
      if (this.typing) this.finishTyping();
      else if (!this.choices.length) this.advance();
    });
  }

  get active(): boolean {
    return !!this.tree;
  }

  open(tree: DialogueTree, onEnd: () => void): void {
    this.tree = tree;
    this.onEnd = onEnd;
    this.root.classList.remove('hidden');
    this.goto(tree.start(this.state));
  }

  private goto(id: string | null | undefined): void {
    if (!id || !this.tree) return this.close();
    const node = this.tree.nodes[id];
    if (!node) return this.close();
    this.node = node;
    if (node.effects) this.applyEffects(node.effects, this.tree.npc);

    const who = node.speaker === 'vance' ? null : CREW[node.speaker];
    this.name.textContent = who ? who.name : 'Vance';
    this.role.textContent = who ? who.role : 'Salvage Contractor';
    this.face.style.backgroundImage = `url(${portrait(node.speaker)})`;
    this.mood.textContent = MOOD_GLYPH[node.mood ?? 'neutral'] ?? '';

    this.full = resolveText(node.text, this.state);
    this.shown = 0;
    this.typing = true;
    this.text.innerHTML = '';
    this.choices = (node.choices ?? []).filter(
      (c) => (!c.ifFlag || this.state.has(c.ifFlag)) && (!c.ifNotFlag || !this.state.has(c.ifNotFlag)) && (!c.when || c.when(this.state)),
    );
    this.sel = 0;
    this.choicesEl.innerHTML = '';
    this.cont.classList.add('hidden');
  }

  private finishTyping(): void {
    this.shown = this.full.length;
    this.typing = false;
    this.text.innerHTML = richText(this.full);
    this.renderChoices();
  }

  private renderChoices(): void {
    this.cont.classList.toggle('hidden', this.choices.length > 0);
    this.choicesEl.innerHTML = '';
    this.choices.forEach((c, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<b>${i + 1}</b><span>${richText(resolveText(c.text, this.state))}</span>`;
      li.className = i === this.sel ? 'sel' : '';
      li.addEventListener('mouseenter', () => {
        this.sel = i;
        this.highlight();
      });
      li.addEventListener('click', (e) => {
        e.stopPropagation();
        this.choose(i);
      });
      this.choicesEl.appendChild(li);
    });
  }

  private highlight(): void {
    [...this.choicesEl.children].forEach((el, i) => el.classList.toggle('sel', i === this.sel));
  }

  private choose(i: number): void {
    const c = this.choices[i];
    if (!c || !this.tree) return;
    const npc = this.tree.npc;
    this.audio.uiConfirm();
    // The tone of every choice is quietly recorded — this is what shapes endings.
    const traits = c.tone ? TONE_TRAITS[c.tone] : {};
    this.state.chronicle.record('dialogue', `${npc}: "${resolveText(c.text, this.state)}"`, traits, { npc });
    if (c.effects) this.applyEffects(c.effects, npc);
    this.goto(c.next);
  }

  private advance(): void {
    if (!this.node) return;
    this.goto(this.node.next);
  }

  private close(): void {
    this.root.classList.add('hidden');
    this.tree = null;
    this.node = null;
    const cb = this.onEnd;
    this.onEnd = null;
    cb?.();
  }

  update(dt: number, input: Input): void {
    if (!this.tree) return;
    if (this.typing) {
      const before = Math.floor(this.shown);
      this.shown = Math.min(this.full.length, this.shown + dt * 55);
      const now = Math.floor(this.shown);
      if (now !== before) {
        this.text.innerHTML = richText(this.full.slice(0, now));
        if (++this.blipCounter % 2 === 0 && /\w/.test(this.full[now - 1] ?? '')) this.audio.blip(VOICE[this.node!.speaker] ?? 440);
      }
      if (this.shown >= this.full.length) this.finishTyping();
      if (input.wasPressed('KeyE', 'Space', 'Enter')) this.finishTyping();
      return;
    }
    if (this.choices.length) {
      for (let i = 0; i < Math.min(4, this.choices.length); i++) if (input.wasPressed(`Digit${i + 1}`)) return this.choose(i);
      if (input.wasPressed('ArrowDown', 'KeyS')) {
        this.sel = (this.sel + 1) % this.choices.length;
        this.highlight();
        this.audio.uiMove();
      }
      if (input.wasPressed('ArrowUp', 'KeyW')) {
        this.sel = (this.sel + this.choices.length - 1) % this.choices.length;
        this.highlight();
        this.audio.uiMove();
      }
      if (input.wasPressed('Enter', 'KeyE', 'Space')) this.choose(this.sel);
    } else if (input.wasPressed('KeyE', 'Space', 'Enter', 'Escape')) this.advance();
  }
}
