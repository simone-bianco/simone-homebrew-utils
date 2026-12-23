// Plutonium owns the import. This observer runs afterwards on the importing
// client; it cannot veto Plutonium or promise atomic import + replacement.
const providers = ['simone-spell-forge', 'chris-premades'];
const pending = new Map(), reports = [], blocked = new Map();
const flag='importPriority';
let subscription = null;
const values = collection => Array.from(collection?.values?.() ?? collection ?? []);

export function importedItems(summary) {
    const result = new Map();
    for (const entry of summary?.imported ?? []) {
        if (entry.isExisting) continue; // No reconciliation of old imports.
        const document = entry.embeddedDocument ?? entry.document;
        if (document?.documentName === 'Item' && !document.pack) result.set(document.uuid, document);
        if (document?.documentName === 'Actor')
            for (const item of values(document.items)) result.set(item.uuid, item);
    }
    return [...result.values()];
}

function record(report) {
    if (report.itemUuid && ['blocked','unknown'].includes(report.state)) {
        // Bounded quarantine: imported mechanics must not run halfway through
        // replacement or after an ambiguous acknowledgement. No payment retry.
        if (blocked.size >= 64 && !blocked.has(report.itemUuid)) blocked.delete(blocked.keys().next().value);
        blocked.set(report.itemUuid, report.reason);
    }
    reports.push(Object.freeze(report));
    if (reports.length > 50) reports.shift();
    if (['blocked','unknown','skipped'].includes(report.state))
        globalThis.ui?.notifications?.warn?.(`Automazione importata: ${report.reason} (${report.itemUuid}).`);
    return report;
}

export async function replaceImportedItem(item) {
    if (!item?.uuid || item.pack || !item.isOwner)
        return record({itemUuid: item?.uuid, state: 'blocked', reason: 'documento non modificabile'});
    const existing = pending.get(item.uuid);
    if (existing) return existing;
    const receipt=item.flags?.['simone-homebrew']?.[flag];
    if(receipt?.version===1)return {itemUuid:item.uuid,state:receipt.state==='applied'?'already-applied':'blocked',reason:'ricevuta esistente: nessuna ripetizione automatica'};
    if (blocked.has(item.uuid)) return {itemUuid:item.uuid,state:'blocked',reason:blocked.get(item.uuid)};
    if (pending.size >= 64) return record({itemUuid: item.uuid, state: 'blocked', reason: 'troppi import contemporanei; verifica il report'});
    const promise = Promise.resolve().then(async () => {
        try {
            const candidates = [];
            for (const id of providers) {
                const module = globalThis.game.modules.get(id);
                if (!module?.active || module.api?.imports?.version !== 1) continue;
                const plan = await module.api.imports.plan(item);
                if (plan) candidates.push({id, plan});
            }
            if (!candidates.length) return record({itemUuid: item.uuid, state: 'unmatched'});
            if (candidates.length !== 1) {
                await item.update({[`flags.simone-homebrew.${flag}`]:{version:1,state:'blocked',provider:'',key:''}});
                if(item.flags?.['simone-homebrew']?.[flag]?.state!=='blocked')throw Error('blocco provider concorrenti non confermato');
                return record({itemUuid: item.uuid, state: 'blocked', reason: 'provider concorrenti'});
            }
            const {id, plan} = candidates[0];
            // A contextual mismatch found BEFORE any write leaves the ordinary
            // imported graph usable. It is not a partially applied replacement.
            if(plan.state==='skipped')return record({itemUuid:item.uuid,provider:id,state:'skipped',reason:plan.reason});
            const state=plan.state==='ready'?'pending':'blocked';
            await item.update({[`flags.simone-homebrew.${flag}`]:{version:1,state,provider:id,key:plan.key??''}});
            if(item.flags?.['simone-homebrew']?.[flag]?.state!==state)throw Error('blocco preventivo non confermato');
            if (plan.state !== 'ready') return record({itemUuid: item.uuid, provider: id, state: 'blocked', reason: plan.reason});
            // The quarantine is part of the fresh source snapshot used by the
            // provider. Acknowledgement failure stops before any replacement.
            const fresh=await globalThis.game.modules.get(id).api.imports.plan(item);
            if(fresh?.state!=='ready')throw Error('piano import cambiato dopo il blocco preventivo');
            const result = await fresh.apply();
            if(result.state!=='applied')throw Error('esito sostituzione non confermato');
            await item.update({[`flags.simone-homebrew.${flag}.state`]:'applied'});
            if(item.flags?.['simone-homebrew']?.[flag]?.state!=='applied')throw Error('sblocco sostituzione non confermato');
            return record({itemUuid: item.uuid, provider: id, key: plan.key, ...result});
        } catch (error) {
            // A document write may have succeeded before acknowledgement failed.
            // Do not retry or delete/recreate that Item automatically.
            return record({itemUuid: item.uuid, state: 'unknown', reason: String(error?.message ?? error)});
        } finally { pending.delete(item.uuid); }
    });
    pending.set(item.uuid, promise);
    return promise;
}

export async function processImportSummary(summary) {
    const results = [];
    // Serial within an Actor import; resource dependencies may be shared.
    for (const item of importedItems(summary)) results.push(await replaceImportedItem(item));
    return results;
}

export function installImportPriority() {
    if (subscription) return true;
    const game = globalThis.game, module = game?.modules?.get('plutonium');
    if (!module?.active) return false;
    if (game.version !== '14.368' || game.system?.version !== '5.3.3' || module.version !== '2.19.5.v14') {
        globalThis.ui?.notifications?.warn?.('Priorità importazioni: versioni non verificate.');
        return false;
    }
    const api = module.api ?? globalThis.plutonium;
    if (typeof api?.hooks?.on !== 'function') {
        globalThis.ui?.notifications?.warn?.('Priorità importazioni: hook pubblico Plutonium non disponibile.');
        return false;
    }
    subscription = summary => { void processImportSummary(summary).catch(error => {
        record({state: 'unknown', reason: String(error?.message ?? error)});
    }); };
    api.hooks.on('importComplete', subscription);
    return true;
}

export function installImportConsumptionGuard() {
    globalThis.Hooks.on('dnd5e.preActivityConsumption',activity=>{
        const uuid=activity?.item?.uuid;
        const receipt=activity?.item?.flags?.['simone-homebrew']?.[flag];
        if (!pending.has(uuid) && !blocked.has(uuid) && !(receipt?.version===1&&receipt.state!=='applied')) return true;
        globalThis.ui?.notifications?.warn?.('Importazione ancora in corso o da riconciliare: nessun consumo ammesso.');
        return false;
    });
}

export const importPriorityApi = Object.freeze({
    version: 1,
    status: () => ({registered: !!subscription, pending: pending.size, blocked:blocked.size}),
    reports: () => reports.map(report => ({...report})),
    settled: () => Promise.all([...pending.values()]),
});
