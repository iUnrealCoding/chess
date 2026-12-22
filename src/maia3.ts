export {buildThinkTimeDistribution,sampleMaiaCandidate,sampleThinkSeconds,wdlToCentipawns,normalizedPolicyEntropy} from "./maia3-core";
import * as ort from "onnxruntime-web/webgpu";
import {assertFreeOnlyAction,isFreeOnlyHost} from "./free-only";
import {encodeModelHistory,legalMaiaCandidates,normalizedPolicyEntropy,type MaiaCandidate,type MaiaWdl} from "./maia3-core";
export const MAIA3_MODEL_BYTES=156141348;
const MAIA3_REVISION="923df9a2e9396b54a09b168bb858ebbd5e5b76bc";
const MAIA3_FILE_OID="611e23f07c6ae4a2b9fc994da633c034f70dc52c";
const MAIA3_METADATA_URL="https://huggingface.co/api/models/bqrio/maia3-onnx/revision/"+MAIA3_REVISION;
export const MAIA3_MODEL_URL="https://huggingface.co/bqrio/maia3-onnx/resolve/923df9a2e9396b54a09b168bb858ebbd5e5b76bc/maia3-79m.fp16.history.onnx";
const DB="humanizedChess.maia3.cache.v1",STORE="models",KEY="maia3-79m-fp16-history",LEGACY_KEY="maia3-79m-int32";
export type MaiaPrediction={candidates:MaiaCandidate[];wdl:MaiaWdl;entropy:number};
export type DownloadProgress=(received:number,total:number)=>void;
function openDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE);};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??new Error("Cannot open model cache."));});}
async function removeLegacyCache():Promise<void>{const db=await openDb();await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).delete(LEGACY_KEY);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error??new Error("Could not clear obsolete Maia3 cache."));};});}
async function readBlob():Promise<Blob|null>{const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readonly"),r=tx.objectStore(STORE).get(KEY);r.onsuccess=()=>{db.close();resolve(r.result instanceof Blob?r.result:null);};r.onerror=()=>{db.close();reject(r.error??new Error("Cannot read model cache."));};});}
async function writeBlob(blob:Blob):Promise<void>{const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put(blob,KEY);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error??new Error("Cannot save model cache."));};});}
async function checkStorage():Promise<void>{if(!navigator.storage?.estimate)throw new Error("Cannot verify free local storage; download stopped.");const s=await navigator.storage.estimate();if(typeof s.quota!=="number"||typeof s.usage!=="number")throw new Error("Free storage is unknown; download stopped.");if(s.quota-s.usage<MAIA3_MODEL_BYTES*1.2)throw new Error("Insufficient verified free storage for the model plus working space.");if(navigator.storage.persist){try{await navigator.storage.persist();}catch{/* Persistence is best-effort; IndexedDB write errors are still handled below. */}}}
async function verifyPublicFreeModelSource(signal?:AbortSignal):Promise<void>{
 const url=new URL(MAIA3_METADATA_URL);
 assertFreeOnlyAction({kind:"public-model-metadata-check",host:url.hostname,estimatedCostUsd:0,requiresPayment:false,paidProvider:false,publicUngated:true,usageWithinFreeTier:true});
 const response=await fetch(MAIA3_METADATA_URL,{method:"GET",redirect:"follow",cache:"no-store",signal});
 if(!response.ok)throw new Error("Could not verify the public model's free access status (HTTP "+response.status+"). Download stopped.");
 if(!isFreeOnlyHost(new URL(response.url).hostname))throw new Error("Free-only lock blocked the model metadata redirect.");
 const info=await response.json() as {sha?:string;gated?:boolean;private?:boolean;cardData?:{license?:string};siblings?:Array<{rfilename?:string;size?:number;lfs?:{size?:number;oid?:string}}>} ;
 if(info.sha!==MAIA3_REVISION||info.gated!==false||info.private!==false)throw new Error("The pinned model revision is no longer verified as public and ungated. Download stopped.");
 if(info.cardData?.license!=="agpl-3.0")throw new Error("The model license metadata changed or is unavailable. Download stopped for review.");
 const file=info.siblings?.find(item=>item.rfilename==="maia3-79m.fp16.history.onnx");
 if((file?.lfs?.size??file?.size)!==MAIA3_MODEL_BYTES||file?.lfs?.oid!==MAIA3_FILE_OID)throw new Error("The pinned model file size or identity could not be verified. Download stopped.");
}
async function download(onProgress:DownloadProgress,signal?:AbortSignal):Promise<Blob>{
 const source=new URL(MAIA3_MODEL_URL);assertFreeOnlyAction({kind:"public-static-model-download",host:source.hostname,estimatedCostUsd:0,requiresPayment:false,paidProvider:false,publicUngated:true,usageWithinFreeTier:true});
 if(signal?.aborted)throw new DOMException("Model download cancelled.","AbortError");
 await verifyPublicFreeModelSource(signal);
 await checkStorage();const response=await fetch(MAIA3_MODEL_URL,{method:"GET",redirect:"follow",cache:"no-store",signal});
 if(!response.ok)throw new Error("Model download failed: HTTP "+response.status+".");
 const host=new URL(response.url).hostname;if(!isFreeOnlyHost(host))throw new Error("Free-only lock blocked redirected host "+host+".");
 if(!response.body)throw new Error("Streaming download is unavailable.");
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let received=0;
 while(true){if(signal?.aborted){try{await reader.cancel();}catch{}throw new DOMException("Model download cancelled.","AbortError");}const item=await reader.read();if(item.done)break;if(item.value){received+=item.value.byteLength;if(received>MAIA3_MODEL_BYTES){await reader.cancel();throw new Error("Unexpected model size; partial download discarded.");}chunks.push(item.value);onProgress(received,MAIA3_MODEL_BYTES);}}
 if(received!==MAIA3_MODEL_BYTES)throw new Error("Model size mismatch. Expected "+MAIA3_MODEL_BYTES+" bytes, received "+received+".");
 const blob=new Blob(chunks as unknown as BlobPart[],{type:"application/octet-stream"});await writeBlob(blob);return blob;
}
export class Maia3Model{
 private session:ort.InferenceSession|null=null;private loading:Promise<void>|null=null;private provider:"webgpu"|"wasm"|null=null;
 get isReady():boolean{return this.session!==null;}
 get executionProvider():"webgpu"|"wasm"|null{return this.provider;}
 async loadCached():Promise<boolean>{if(this.session)return true;await removeLegacyCache();const blob=await readBlob();if(!blob)return false;if(blob.size!==MAIA3_MODEL_BYTES){await this.clearCachedModel();return false;}try{await this.loadBlob(blob);return true;}catch(error){try{await this.clearCachedModel();}catch{}throw error;}}
 async downloadAndLoad(onProgress:DownloadProgress,signal?:AbortSignal):Promise<void>{if(this.session)return;await removeLegacyCache();const blob=await download(onProgress,signal);if(signal?.aborted)throw new DOMException("Model download cancelled.","AbortError");try{await this.loadBlob(blob);}catch(error){try{await this.clearCachedModel();}catch{}throw error;}}
 private async validateSession(session:ort.InferenceSession):Promise<void>{
  if(["tokens","history","elo_self","elo_oppo"].some(n=>!session.inputNames.includes(n)))throw new Error("Maia3 input signature mismatch.");
  if(!session.outputNames.includes("logits_move")||!session.outputNames.includes("logits_value"))throw new Error("Maia3 policy/value outputs are missing.");
  const state=encodeModelHistory([]);
  const out=await session.run({
   tokens:new ort.Tensor("float32",state.currentTokens,[1,64,12]),
   history:new ort.Tensor("float32",state.tokens,[1,64,96]),
   elo_self:new ort.Tensor("float32",new Float32Array([2100]),[1]),
   elo_oppo:new ort.Tensor("float32",new Float32Array([1800]),[1])
  });
  const policy=out.logits_move,value=out.logits_value;
  if(!policy||!value||policy.data.length!==4352||value.data.length!==3)throw new Error("Maia3 output tensor dimensions do not match the pinned model contract.");
  if(!Array.from(policy.data as Float32Array).every(Number.isFinite)||!Array.from(value.data as Float32Array).every(Number.isFinite))throw new Error("Maia3 smoke inference returned non-finite values.");
  if(!legalMaiaCandidates(state.board,policy.data as Float32Array).length)throw new Error("Maia3 smoke inference produced no legal opening moves.");
 }
 private async loadBlob(blob:Blob):Promise<void>{
  if(this.session)return;if(this.loading){await this.loading;return;}
  this.loading=(async()=>{ort.env.wasm.wasmPaths=chrome.runtime.getURL("ort/");ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;const bytes=new Uint8Array(await blob.arrayBuffer());
   let gpuError:unknown;
   try{
    const gpu=await ort.InferenceSession.create(bytes,{executionProviders:["webgpu"],graphOptimizationLevel:"basic"});
    try{await this.validateSession(gpu);this.session=gpu;this.provider="webgpu";return;}catch(error){gpuError=error;await gpu.release();}
   }catch(error){gpuError=error;}
   let wasm:ort.InferenceSession|null=null;
   try{
    wasm=await ort.InferenceSession.create(bytes,{executionProviders:["wasm"],graphOptimizationLevel:"basic"});
    await this.validateSession(wasm);this.session=wasm;this.provider="wasm";
   }catch(error){try{await wasm?.release();}catch{}throw new Error("Maia3 failed its local inference smoke test. WebGPU: "+String(gpuError)+"; WASM: "+String(error));}
  })();
  try{await this.loading;}catch(e){this.session=null;throw e;}finally{this.loading=null;}
 }
 async predict(history:string[],selfElo:number,oppoElo:number,temperature=1,startFen?:string):Promise<MaiaPrediction>{
  if(!this.session)throw new Error("Maia3 is not loaded. Download the model first.");
  const state=encodeModelHistory(history,startFen);
  const feeds={
   tokens:new ort.Tensor("float32",state.currentTokens,[1,64,12]),
   history:new ort.Tensor("float32",state.tokens,[1,64,96]),
   elo_self:new ort.Tensor("float32",new Float32Array([Math.max(0,Math.min(5000,Math.round(selfElo)))]),[1]),
   elo_oppo:new ort.Tensor("float32",new Float32Array([Math.max(0,Math.min(5000,Math.round(oppoElo)))]),[1])
  };
  const run=()=>{if(!this.session)throw new Error("Maia3 session is unavailable.");return this.session.run(feeds);};
  let out:Awaited<ReturnType<typeof run>>;
  try{out=await run();}
  catch(firstError){
   if(this.provider!=="webgpu")throw firstError;
   const failed=this.session;this.session=null;this.provider=null;
   try{await failed?.release();}catch{}
   const blob=await readBlob();if(!blob)throw new Error("WebGPU inference failed and no local model cache is available: "+String(firstError));
   const bytes=new Uint8Array(await blob.arrayBuffer());
   const wasm=await ort.InferenceSession.create(bytes,{executionProviders:["wasm"],graphOptimizationLevel:"basic"});
   try{await this.validateSession(wasm);this.session=wasm;this.provider="wasm";out=await run();}
   catch(fallbackError){try{await wasm.release();}catch{}this.session=null;this.provider=null;throw new Error("WebGPU inference failed and WASM recovery also failed. WebGPU: "+String(firstError)+"; WASM: "+String(fallbackError));}
  }
  const policy=out.logits_move,value=out.logits_value;if(!policy||!value)throw new Error("Maia3 returned incomplete outputs.");
  const candidates=legalMaiaCandidates(state.board,policy.data as Float32Array,temperature),raw=Array.from((value.data as Float32Array).slice(0,3)),max=Math.max(...raw),exps=raw.map(x=>Math.exp(x-max)),sum=exps.reduce((a,b)=>a+b,0)||1;
  const [loss,draw,win]=exps.map(x=>x/sum);return {candidates,wdl:{win,draw,loss},entropy:normalizedPolicyEntropy(candidates)};
 }
 async clearCachedModel():Promise<void>{if(this.loading){try{await this.loading;}catch{}}if(this.session){await this.session.release();this.session=null;this.provider=null;}const db=await openDb();await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).delete(KEY);tx.objectStore(STORE).delete(LEGACY_KEY);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error??new Error("Could not remove model cache."));};});}
}
