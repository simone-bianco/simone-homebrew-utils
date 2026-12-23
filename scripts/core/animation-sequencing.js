import {supportsFeature} from './compatibility.js';
// Presentation only: never await this barrier from a mechanical Midi/CAT callback.
const marker = 'simoneAnimationGate';
const ITALIAN_WEAPON_FALLBACKS = [
    [/balestra/i, 'lightcrossbow'],
    [/arco\s*corto/i, 'shortbow'],
    [/arco/i, 'longbow'],
    [/giavellotto/i, 'javelin'],
    [/lancia/i, 'spear'],
    [/pugnale/i, 'dagger'],
    [/stocco/i, 'rapier'],
    [/spada\s*corta/i, 'shortsword'],
    [/spadone/i, 'greatsword'],
    [/spada|lama/i, 'longsword'],
    [/ascia/i, 'greataxe'],
    [/martello/i, 'warhammer'],
    [/mazza|randello|clava|bastone/i, 'quarterstaff'],
    [/pugno|colpo|schianto/i, 'unarmedstrike'],
    [/dardo/i, 'guidingbolt'],
];

export function weaponExtraNames(item, activity) {
    if (item?.type !== 'weapon') return [];
    const extras = [];
    const baseItem = item.system?.type?.baseItem;
    if (typeof baseItem === 'string' && baseItem.trim()) extras.push(baseItem.trim());
    const identifier = item.system?.identifier;
    if (typeof identifier === 'string' && identifier.trim()) extras.push(identifier.replace(/-/g, ' ').trim());
    const name = String(item.name ?? '');
    for (const [pattern, fallback] of ITALIAN_WEAPON_FALLBACKS) {
        if (pattern.test(name)) extras.push(fallback);
    }
    const attackActivity = activity?.type === 'attack' ? activity
        : Object.values(item.system?.activities ?? {}).find(entry => entry?.type === 'attack');
    const isRanged = attackActivity?.attack?.type?.value === 'ranged'
        || String(item.system?.type?.value ?? '').endsWith('R');
    extras.push(isRanged ? 'longbow' : 'longsword');
    return [...new Set(extras)];
}

// AA 7.1.3 recognition fields traced against its installed workflow producer.
// Reject stale logical paths before Sequencer falls back to requesting them as
// URLs. Never mutate shared recognition entries or substitute another asset.
export function guardAnimationAssets(data, animation, database, report) {
    if (!animation || data.stopWorkflow || typeof database?.entryExists !== 'function') return;
    const missing = new Set();
    for (const key of ['primary', 'secondary', 'source', 'target', 'soundOnly']) {
        const section = animation[key];
        if (!section || (key !== 'primary' && key !== 'soundOnly' && section.enable !== true)) continue;
        const paths = [section.video?.enableCustom ? section.video.customPath : null,
            section.sound?.enable ? section.sound.file : null];
        for (const path of paths) if (typeof path === 'string' && /^(jb2a|psfx)\./.test(path)
            && !database.entryExists(path)) missing.add(path);
    }
    if (!missing.size) return;
    data.stopWorkflow = true;
    report(`Animazione non disponibile nel catalogo installato: ${[...missing].join(', ')}. Il risultato meccanico resta valido.`);
}

export function createAnimationBarrier({schedule = setTimeout, unschedule = clearTimeout,
    timeout = 300000, capacity = 128} = {}) {
    const workflows = new WeakMap(), records = new Map(), activities = new Map();
    let serial = 0;
    function settle(record, play) {
        if (record.done) return;
        record.done = true;
        unschedule(record.timer);
        const active = activities.get(record.activity);
        active?.delete(record);
        if (!active?.size) activities.delete(record.activity);
        record.resolve(play);
    }
    function begin(workflow) {
        if (!workflow?.activity?.uuid || (!workflow.activity.hasAttack && !workflow.activity.hasDamage && !workflow.activity.hasSave)) return;
        const previous = workflows.get(workflow);
        if (previous && !previous.done) {
            if (!previous.captured || previous.capturedTemplate) return;
            settle(previous, false);
            records.delete(previous.id);
        }
        while (records.size >= capacity) {
            const oldest = records.values().next().value;
            settle(oldest, false); // Bound memory; never launch early to recover capacity.
            records.delete(oldest.id);
        }
        const record = {id: String(++serial), activity: workflow.activity.uuid, token: workflow.token, done: false, captured: false, capturedTemplate: false};
        record.promise = new Promise(resolve => {record.resolve = resolve;});
        record.timer = schedule(() => settle(record, false), timeout);
        record.timer?.unref?.();
        workflows.set(workflow, record);
        records.set(record.id, record);
        if (!activities.has(record.activity)) activities.set(record.activity, new Set());
        activities.get(record.activity).add(record);
    }
    function capture(data) {
        if (!data.rollAttackHook && !data.rollDamageHook && !data.isTemplate) return;
        if (data.item?.type === 'weapon') {
            const extras = weaponExtraNames(data.item, data.activity);
            if (extras.length) data.extraNames = [...new Set([...(data.extraNames ?? []), ...extras])];
        }
        const active = activities.get(data.activity?.uuid);
        if (!active?.size) return;
        // AA's native dnd5e payload has no unique Midi workflow ID. Never choose
        // the latest workflow for overlapping uses of the same Activity.
        if (active.size !== 1) {data.stopWorkflow = true; return;}
        const record = active.values().next().value;
        record.captured = true;
        if (data.isTemplate) record.capturedTemplate = true;
        if (record.token && !data.token) data.token = record.token;
        data[marker] = record.id;
    }
    function defer(data) {
        if (!data[marker]) return;
        const record = records.get(data[marker]);
        if (!record) {data.stopWorkflow = true; return;}
        (data.deferrals ??= []).push(record.promise.then(play => {
            if (!play) data.stopWorkflow = true;
            else if (record.outcome) {
                const targets = record.outcome.targets?.length ? record.outcome.targets : (data.targets ?? []);
                Object.assign(data, record.outcome, {targets});
            }
        }));
    }
    function finish(workflow, play = !workflow?.aborted) {
        const record = workflows.get(workflow);
        if (record && !record.done) {
            // AA captured the native roll before Midi's Shield/reaction hit
            // re-evaluation. Replace only presentation data with final evidence.
            if (workflow.activity?.hasAttack) {
                const targets = Array.from(workflow.targets ?? []);
                const hitTargets = [...new Set([...workflow.hitTargets ?? [], ...workflow.hitTargetsEC ?? []])];
                record.outcome = {targets, hitTargets, hit: hitTargets.length > 0, ...(workflow.token ? {token: workflow.token} : {})};
            }
            settle(record, play);
        }
    }
    return Object.freeze({begin, capture, defer, finish});
}

export function installAnimationSequencing() {
    if (!game.modules.get('autoanimations')?.active) return false;
    if (!supportsFeature('animationSequencing',game) || typeof Hooks?.on !== 'function') return false;
    // User-owned AA preferences are never rewritten to make the adapter eligible.
    if (game.settings.get('autoanimations', 'playonDamageCore') === true
      || game.settings.get('autoanimations', 'playonmiss') === false) {
      console.warn('Simone Core: animation sequencing inactive: AA requires playonDamageCore=false and playonmiss=true; user settings preserved.');
      return false;
    }
    const barrier = createAnimationBarrier();
    // Region creation can occur before preItemRoll. Gate the placement's AA
    // animation, while the native targeting preview remains interactive.
    Hooks.on('midi-qol.preTargetingV2', ({workflow}) => barrier.begin(workflow));
    Hooks.on('midi-qol.preItemRollV2', ({workflow}) => barrier.begin(workflow));
    Hooks.on('midi-qol.preAttackRollConfig', barrier.begin);
    Hooks.on('aa.getRequiredData', barrier.capture);
    Hooks.on('AutomatedAnimations-WorkflowStart', (data, animation) => {
        guardAnimationAssets(data, animation, globalThis.Sequencer?.Database,
            message => globalThis.ui?.notifications?.warn?.(foundry.utils.escapeHTML(message)));
        barrier.defer(data);
    });
    // DamageRollComplete is too early: damage reactions occur later. Midi
    // awaits ALL targets' reactions in processDamageRoll's first loop, then
    // dispatches this hook in its separate application loop.
    Hooks.on('midi-qol.preTargetDamageApplication', (_target, {workflow}) => barrier.finish(workflow));
    Hooks.on('midi-qol.RollComplete', workflow => barrier.finish(workflow));
    Hooks.on('midi-qol.postCleanup', workflow => barrier.finish(workflow));
    return true;
}
