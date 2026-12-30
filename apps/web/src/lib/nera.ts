type RGB = number[];
type Image = Pick<ImageData, "data" | "width" | "height">;
export interface Alert {
  check: "logo" | "brand" | "mas";
  rule: string;
  band: "fail" | "review";
  evidence: string;
  page?: number;
}

/** The preflight follows the rule pack and the placement channel, never a campaign or file name. */
export function neraApplies(packs: readonly { code: string }[] | undefined, channel: string | null): boolean {
  return (channel === "web" || channel === "social") && !!packs?.some((p) => p.code.startsWith("NF-"));
}

/** Measures each page on its own. A page that could not be read (null) is a review, never a pass. */
export function inspectPages(pages: readonly (Image | null)[], css: number): Alert[] {
  const unread = (page: number): Alert => ({ check: "logo", rule: "NF-LG-04", band: "review", page, evidence: "The page could not be read. Verify it manually." });
  if (!pages.length) return [unread(1)];
  return pages.flatMap((image, i) => image
    ? inspectNera(image, css).map((a) => ({ ...a, page: i + 1, evidence: pages.length > 1 ? "Page " + (i + 1) + ": " + a.evidence : a.evidence }))
    : [unread(i + 1)]);
}
const palette = [[16,35,57],[0,108,91],[169,231,74],[233,245,240],[255,255,255]];
const near = (a: RGB,b: RGB,t=12) => a.every((n,i)=>Math.abs(n-b[i]!)<=t);
function light(c: RGB) {
  return c.reduce((sum,n,i)=>{
    const v=n/255;
    return sum+[0.2126,0.7152,0.0722][i]!*(v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  },0);
}
export function contrast(a: RGB,b: RGB) {
  const x=light(a),y=light(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}
const hex = (a: RGB) => "#"+a.map(n=>n.toString(16).padStart(2,"0")).join("").toUpperCase();

// NF-BG v1.0, light social and web templates. Measurements use the intended
// display width, not the device pixel ratio or current preview zoom.
export function inspectNera({width:w,height:h,data}:Image,css:number): Alert[] {
  const out: Alert[]=[];
  const unknown: Alert={check:"logo",rule:"NF-LG-04",band:"review",evidence:"Verify logo bounds and display size manually."};
  if(!Number.isFinite(css)||css<=0||w<100||h<100||data.length!==w*h*4) return [unknown];
  const pixel=(x:number,y:number)=>{
    const i=4*(y*w+x);
    return [data[i]!,data[i+1]!,data[i+2]!];
  };
  // Exclude the right-hand carousel page counter from the header measurement.
  const rows: {top:number;bottom:number;left:number;right:number}[]=[];
  for(let y=0;y<h*0.33;y++){
    let left=w,right=-1;
    for(let x=0;x<w*(w>h?0.55:0.80);x++){
      const i=4*(y*w+x);
      if(data[i+3]!>200 && Math.min(data[i]!,data[i+1]!,data[i+2]!)<180){
        left=Math.min(left,x);right=x;
      }
    }
    if(right-left<1) continue;
    const prev=rows.at(-1);
    if(!prev||prev.bottom+1<y)rows.push({top:y,bottom:y,left,right});
    else {prev.bottom=y;prev.left=Math.min(left,prev.left);prev.right=Math.max(right,prev.right)}
  }
  const [first,next]=rows;
  if(!first)return [unknown];
  const symbol=first.bottom-first.top+1;
  const aspect=(first.right-first.left+1)/symbol;
  const stacked=aspect>0.85&&aspect<1.25&&next&&next.top-first.bottom<symbol/3&&
    next.left<first.left&&next.right>first.right&&next.bottom-next.top<symbol/2;
  const box=stacked?next:first;
  if(!stacked&&(aspect<4.8||aspect>6.1)||first.top===0)out.push(unknown);
  else {
    const size=(box.right-box.left+1)*css/w,min=stacked?144:160;
    if(size<min)out.push({check:"logo",rule:"NF-LG-04",band:"fail",evidence:size.toFixed(2)+" CSS px wide, minimum "+min+" CSS px."});
    const below=rows[stacked?2:1];
    if(below && below.left<=box.right && below.right>=box.left){
      const gap=below.top-box.bottom-1;
      if(gap<symbol/4)out.push({check:"logo",rule:"NF-LG-03",band:"fail",evidence:gap+" px clear space below logo, minimum "+(symbol/4).toFixed(1)+" source px."});
    }
    let ink=0,off=0;
    for(let y=box.top;y<=box.bottom;y++)for(let x=box.left+Math.floor((box.right-box.left)*0.35);x<=box.right;x++){
      const c=pixel(x,y);
      if(light(c)<0.25){ink++;if(!near(c,palette[0]!,35))off++}
    }
    if(ink>30&&off/ink>0.85)out.push({check:"logo",rule:"NF-LG-11",band:"fail",evidence:"The dark wordmark differs from Ink on the light template. Check the master."});
  }
  // Require a flat, continuous copy panel. Do not sample the photograph.
  if(w<=h){
    const bg=pixel(Math.floor(w*0.5),Math.floor(h*0.98));
    let flat=0,total=0,white=0;
    for(let y=Math.floor(h*0.75);y<h;y+=2)for(let x=0;x<w;x+=2){
      const c=pixel(x,y); total++;
      if(near(c,bg))flat++;
      else if(near(c,[255,255,255],8))white++;
    }
    if(flat/total>0.8){
      if(!palette.some(c=>near(c,bg)))out.push({check:"brand",rule:"NF-VI-01",band:"fail",evidence:"Lower panel "+hex(bg)+" is outside the Nera palette."});
      const ratio=contrast(bg,[255,255,255]);
      if(white>total*0.001&&ratio<3)out.push({check:"brand",rule:"NF-VI-03",band:"fail",evidence:"Paper on "+hex(bg)+" has "+ratio.toFixed(2)+":1 contrast, below even the 3:1 large text minimum."});
    }
  }
  return out;
}

export function disclosureAlerts(v:{intent:string|null;pageCount:number},claims:number): Alert[]{
  const alerts:Alert[]=[];
  if(v.intent==="product_offer"&&v.pageCount>1) {
    for(const check of ["brand","mas"] as const)alerts.push({check,band:"review",rule:"Offer disclosure",evidence:"Check each frame independently. The cap, fees and key limits must appear with the benefit on that frame."});
  }
  if(v.intent==="product_offer"&&!claims)alerts.push({check:"mas",band:"review",rule:"Source check",evidence:"No registered source. Verify any quantified claim before approval."});
  return alerts;
}

export function combinedBand(band:string|null|undefined, alerts:Alert[], k:Alert["check"], pending=false, unavailable=false){
  const values=[band?.toLowerCase(),...alerts.filter(a=>a.check===k).map(a=>a.band)];
  if(values.includes("fail"))return "FAIL";
  if(pending)return "Checking";
  if(unavailable||values.includes("review"))return "REVIEW";
  return values[0]?.toUpperCase()??"Pending";
}
