export const FREE_ONLY_RULES=Object.freeze({enabled:true,paidActionsAllowed:false,paidTrialsAllowed:false,paidInferenceAllowed:false,hostedComputeAllowed:false,apiKeysAllowed:false,requireVerifiedFreeUsage:true,allowlistedHosts:["huggingface.co","cdn-lfs.huggingface.co","xethub.hf.co"] as const});
export type FreeOnlyAction={kind:"public-static-model-download"|"public-model-metadata-check";host:string;estimatedCostUsd:number;requiresPayment:boolean;paidProvider:boolean;publicUngated:boolean;usageWithinFreeTier:boolean};
export function isFreeOnlyHost(host:string):boolean{const h=host.toLowerCase();return FREE_ONLY_RULES.allowlistedHosts.some(a=>h===a||h.endsWith("."+a));}
export function assertFreeOnlyAction(a:FreeOnlyAction):void{
 if(!FREE_ONLY_RULES.enabled)throw new Error("Free-only lock is disabled; refusing external action.");
 if(a.kind!=="public-static-model-download"&&a.kind!=="public-model-metadata-check")throw new Error("Free-only lock blocks unapproved external actions.");
 if(!isFreeOnlyHost(a.host))throw new Error("Free-only lock blocks non-allowlisted host: "+a.host);
 if(a.estimatedCostUsd!==0||a.requiresPayment||a.paidProvider)throw new Error("Free-only lock blocks paid or potentially billable services.");
 if(!a.publicUngated||!a.usageWithinFreeTier)throw new Error("Free usage could not be verified; refusing the action.");
}
