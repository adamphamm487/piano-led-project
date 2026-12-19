import type { PiBridge } from './bridge';

/**
 * The Pi's hand colour choices, in the order of its default `hand_colorList`
 * setting (config/default_settings.xml). `screen` is a softer shade of the
 * same colour for the display; pure LED colours look harsh on screen.
 */
export const HAND_PALETTE = [
  { name: 'Green', screen: '#66d17a' },
  { name: 'Blue', screen: '#5b9cff' },
  { name: 'Orange', screen: '#ffab70' },
  { name: 'Yellow', screen: '#ffe066' },
  { name: 'Cyan', screen: '#4fd8e8' },
  { name: 'Magenta', screen: '#e070e0' },
  { name: 'Red', screen: '#f05a5a' },
  { name: 'White', screen: '#e8e8e8' },
] as const;

export interface HandColorChoice {
  right: number;
  left: number;
}

const STORAGE_KEY = 'handColors';
const DEFAULT: HandColorChoice = { right: 1, left: 2 }; // blue, orange

export function loadHandColors(): HandColorChoice {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    const valid = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < HAND_PALETTE.length;
    if (valid(saved?.right) && valid(saved?.left)) return saved;
  } catch {
    // ignore bad saved data
  }
  return { ...DEFAULT };
}

export function saveHandColors(choice: HandColorChoice): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
}

/**
 * Set the Pi's hand colours. Its API only steps the colour index up or down
 * (change_handR_color / change_handL_color, clamped to the list), so step
 * all the way down to 0 first, then up to the wanted index.
 */
export async function syncHandColorsToPi(pi: PiBridge, choice: HandColorChoice): Promise<void> {
  for (const [setting, index] of [
    ['change_handR_color', choice.right],
    ['change_handL_color', choice.left],
  ] as const) {
    await pi.changeSetting(setting, String(-HAND_PALETTE.length));
    if (index > 0) await pi.changeSetting(setting, String(index));
  }
}
