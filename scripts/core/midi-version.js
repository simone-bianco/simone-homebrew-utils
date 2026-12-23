/** Exact project-owned fork capability; unrelated Midi updates remain gated. */
export function verifiedMidiBuild(game = globalThis.game) {
  const version = game?.modules?.get?.('midi-qol')?.version;
  return version === '14.0.12' || (version === '14.0.12-simone.1'
    && globalThis.MidiQOL?.attackOutcomeInterventions?.version === 1);
}
