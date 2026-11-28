import { CREW, type CrewId } from '../data/crew';
import { PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';

const cache = new Map<string, string>();

/** 32×32 pixel-art bust (data URL) for dialogue boxes and dossier cards. */
export function portrait(id: CrewId | 'vance'): string {
  let url = cache.get(id);
  if (url) return url;
  if (id === 'vance') url = Pix.portrait({ suit: 0xa8322a, accent: 0xc8932f, skin: 0, hair: 0 }, { helmet: true });
  else {
    const c = CREW[id];
    url = Pix.portrait(c, {
      bot: id === 'bram',
      hat: c.kit.includes('cap') ? 'cap' : c.kit.includes('bun') ? 'bun' : 'none',
      glasses: c.kit.includes('glasses'),
    });
  }
  cache.set(id, url);
  return url;
}
