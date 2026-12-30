import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { MOCK_MODE } from "../data/client";
import { openPdf } from "../lib/pdf";
import { inspectPages, neraApplies, disclosureAlerts, combinedBand } from "../lib/nera";

// Every page is rendered and measured; a page that fails to render stays in the list as null (review).
async function pixels(url: string, mime: string) {
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  if(!ctx)throw Error("Canvas unavailable");
  if(mime==="application/pdf"){
    const pdf=await openPdf(url);
    const pages: (ImageData|null)[]=[];
    for(let n=1;n<=pdf.numPages;n++){
      try{
        const page=await pdf.getPage(n);
        // getViewport applies the page's own rotation.
        const base=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:Math.min(4,1600/Math.max(base.width,base.height,1))});
        canvas.width=Math.ceil(viewport.width);
        canvas.height=Math.ceil(viewport.height);
        if(canvas.width*canvas.height>5000000)throw Error("Large preview");
        await page.render({canvas,viewport}).promise;
        pages.push(ctx.getImageData(0,0,canvas.width,canvas.height));
      }catch{
        pages.push(null);
      }
    }
    return pages;
  }
  const img=new Image();
  img.src=url;
  await img.decode();
  if(img.naturalWidth*img.naturalHeight>8000000)throw Error("Large image");
  canvas.width=img.naturalWidth;
  canvas.height=img.naturalHeight;
  ctx.drawImage(img,0,0);
  return [ctx.getImageData(0,0,canvas.width,canvas.height)];
}
const displayWidth=(channel:string|null)=>channel==="web"?1200:360;

/** What this browser measures in the file, sent with Submit (ADR-071). The server keeps only rules of its pack. */
export async function measureForSubmit(url:string|undefined,mime:string,channel:string|null){
  if(MOCK_MODE||(channel!=="web"&&channel!=="social"))return [];
  // A file that cannot be read is a review for the Checker, never a silent pass.
  const pages=url?await pixels(url,mime).catch(()=>[]):[];
  return inspectPages(pages,displayWidth(channel)).map(a=>({rule:a.rule,band:a.band,evidence:a.evidence.slice(0,300),page:a.page??1}));
}
type Input={id:string;mime:string;channel:string|null;pageCount:number;intent:string|null};
export function useNeraCheck(packs:readonly {code:string}[]|undefined,v:Input,url:string|undefined,claims:number){
  // The prototype's placeholder artwork is not Nera artwork: measuring it would only report noise.
  const enabled=!MOCK_MODE&&neraApplies(packs,v.channel);
  const width=displayWidth(v.channel);
  const scan=useQuery({queryKey:["nera-preflight",v.id,width,url],enabled:enabled&&!!url,
    queryFn:async()=>inspectPages(await pixels(url!,v.mime),width),retry:false,staleTime:Infinity});
  const alerts=[...(scan.data??[]),...disclosureAlerts(v,claims)];
  const [verified,setVerified]=useState("");
  const key=JSON.stringify([v.id,alerts,scan.status]);
  const pending=!!url&&scan.isPending;
  const failed=alerts.some(a=>a.band==="fail");
  const manual=!url||scan.isError||alerts.length>0;
  const blocked=enabled&&(pending||failed||(manual&&verified!==key));
  return {enabled,width,alerts,blocked,pending,failed,manual,unavailable:!url||scan.isError,verified:verified===key,verify:(value:boolean)=>setVerified(value?key:"")};
}

export function NeraCheck({check,bands,review=false}:{check:ReturnType<typeof useNeraCheck>;bands:Partial<Record<"logo"|"brand"|"mas",string|null>>;review?:boolean}){
  if(!check.enabled)return null;
  return <section className="mb-4 rounded-lg border p-4 text-sm" aria-label="Nera preflight">
    <h2 className="font-semibold">Nera preflight · {check.width} CSS px · all pages</h2>
    <p>AI + visual checks · {(["logo","brand","mas"] as const).map(k=>{
      const band=combinedBand(bands[k],check.alerts,k,check.pending,check.unavailable);
      return k.toUpperCase()+" "+band;
    }).join(" · ")}</p>
    {check.unavailable&&<p>Preview unavailable. Verify the original manually.</p>}
    {check.alerts.map(a=><p className="mt-1" key={a.rule+a.check+a.page}><strong>{a.band.toUpperCase()} · {a.rule}</strong> {a.evidence}</p>)}
    <p className="mt-2 text-xs text-muted">Light template estimate. Original AI records remain unchanged.</p>
    {review&&check.failed&&<p>Resolve visual failures before approving. Reject or escalate for correction.</p>}
    {review&&!check.failed&&!check.pending&&check.manual&&<label><input type="checkbox" checked={check.verified} onChange={e=>check.verify(e.target.checked)}/> I verified the original and resolved the checks above.</label>}
  </section>;
}
