import GamesPanel from './components/GamesPanel.vue';
import { setPluginContext } from './api';
import './styles.css';

export function activate(ctx) {
  setPluginContext(ctx);

  ctx.panels.registerGlobal({
    id: 'mir-games',
    label: '游戏',
    subtitle: 'Games',
    icon: '🎮',
    order: 62,
    component: GamesPanel
  });

  if (ctx.commands?.register) {
    ctx.commands.register({
      id: 'mir-games:open',
      label: '游戏: 打开小游戏面板',
      run: () => {
        ctx.panels.activateGlobal('mir-games');
      }
    });
  }

  ctx.logger?.info?.('mir-games renderer plugin activated');
}

export function deactivate() {
  setPluginContext(null);
}
