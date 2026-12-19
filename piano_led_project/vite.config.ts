import { defineConfig, type Plugin } from 'vite';

/**
 * Dev-only stand-in for the Pi's settings API, so pi-simulator.html can show
 * the hand colours the app sets. Mirrors change_handR_color / change_handL_color
 * in Piano LED Visualizer (webinterface/views_api.py): step the colour index,
 * clamped to the Pi's default 9-entry hand_colorList.
 */
function piSimulatorApi(): Plugin {
  const HAND_COLOR_COUNT = 9;
  const state = { hand_colorR: 0, hand_colorL: 1 }; // Pi defaults: green, blue
  return {
    name: 'pi-simulator-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname === '/api/change_setting') {
          const name = url.searchParams.get('setting_name');
          const step = parseInt(url.searchParams.get('value') ?? '0', 10) || 0;
          const key = name === 'change_handR_color' ? 'hand_colorR' : name === 'change_handL_color' ? 'hand_colorL' : null;
          if (key) state[key] = Math.min(HAND_COLOR_COUNT - 1, Math.max(0, state[key] + step));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true }));
          return;
        }
        if (url.pathname === '/__pi-sim/state') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(state));
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [piSimulatorApi()],
  build: {
    // OpenSheetMusicDisplay alone is ~1.5 MB minified.
    chunkSizeWarningLimit: 2500,
  },
});
