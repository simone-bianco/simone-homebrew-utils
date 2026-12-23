/**
 * Homebrew is the single owner of the Forge campaign settings menu.
 * The Bridge remains the sole owner of the credential/session service and its
 * existing settings window; never copy its token into Homebrew settings.
 */
export const FORGE_CAMPAIGN_MENU_KEY = 'forgeCampaignConnection';

export function registerForgeCampaignMenu({game, foundry, notify}) {
  if (typeof game?.settings?.registerMenu !== 'function') return false;
  const Base = foundry?.applications?.api?.ApplicationV2;
  if (typeof Base !== 'function') throw new Error('Forge campaign menu requires Foundry ApplicationV2');

  class ForgeCampaignMenu extends Base {
    render() {
      const error = (message) => (notify ?? globalThis.ui?.notifications)?.error?.(message);
      if (game?.user?.isGM !== true) {
        error('Collegamento Campagna Forge: accesso riservato al GM.');
        return this;
      }
      const bridge = game?.modules?.get?.('forge-sync-bridge');
      const openSettings = bridge?.active === true ? bridge?.api?.openSettings : null;
      if (typeof openSettings !== 'function') {
        error('Collegamento Campagna Forge non disponibile: attiva Forge Sync Bridge.');
        return this;
      }
      // Delegate to the one canonical Bridge window; no credentials, duplicate
      // widget or additional Foundry settings are created here.
      return openSettings() ?? this;
    }
  }

  game.settings.registerMenu('simone-homebrew', FORGE_CAMPAIGN_MENU_KEY, {
    name: 'Collegamento Campagna Forge',
    label: 'Configura Collegamento Campagna',
    hint: 'Gestisci il collegamento Laravel del World e la sincronizzazione del catalogo Forge.',
    icon: 'fa-solid fa-link',
    type: ForgeCampaignMenu,
    restricted: true,
  });
  return true;
}