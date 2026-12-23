// The HUD adapter and Forge use this marker to resolve the originating controlled token.
export const ACTIVITY_SOURCE_SCOPE = "simone-combat-hud-dnd5e";

export function activityTokenOptions(token, event, getSpeaker) {
  const sourceTokenUuid = token.uuid;
  const speaker = getSpeaker({ actor: token.actor, scene: token.parent, token });
  return {
    usage: { event, [ACTIVITY_SOURCE_SCOPE]: { sourceTokenUuid } },
    message: { data: { speaker, flags: { [ACTIVITY_SOURCE_SCOPE]: { sourceTokenUuid } } } },
  };
}
