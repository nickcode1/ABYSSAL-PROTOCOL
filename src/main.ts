// Headers / sector codes: Silkscreen (8 px grid). Logs, dialogue, terminals: VT323.
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import '@fontsource/vt323/400.css';
import './ui/styles.css';
import { Game } from './core/Game';

const viewport = document.getElementById('viewport');
if (!viewport) throw new Error('#viewport missing');

async function boot(): Promise<void> {
  // Pixel textures bake text into canvases at startup, so the font must be ready first.
  try {
    await Promise.all([document.fonts.load('bold 8px "Silkscreen"'), document.fonts.load('8px "Silkscreen"'), document.fonts.load('16px "VT323"')]);
  } catch {
    /* fall back to monospace */
  }
  new Game(viewport!).start();
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:20px;color:#ff8a7a;background:#100;padding:20px;z-index:999;white-space:pre-wrap">Failed to start Abyssal Protocol:\n${String(err)}\n\nWebGL may be disabled in this browser.</pre>`,
  );
});
