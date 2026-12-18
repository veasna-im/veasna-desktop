export const tones = ["#2557e8","#7552c7","#ad397c","#b33b3b","#ad5800","#178044","#007976","#47647a"];

export function luminance(hex: string) {
  return [0,1,2].reduce((total,i) => {
    const c = parseInt(hex.slice(1+2*i,3+2*i),16)/255;
    return total + [0.2126,0.7152,0.0722][i]*(c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4);
  },0);
}

export function legible(input: string, dark: boolean) {
  const rgb = input.match(/[a-f0-9]{2}/gi)?.map(x=>parseInt(x,16)) ?? [37,87,232];
  for (let i=0;i<=100;i++) {
    const color = "#"+rgb.map(c=>Math.round(c*(1-i/100)+(dark?255:0)*i/100).toString(16).padStart(2,"0")).join("");
    if (dark ? luminance(color)>=0.48 : luminance(color)<=0.10) return color;
  }
  return dark ? "#ffffff" : "#000000";
}

export const backgrounds: Record<string,string> = {
  none:"none",
  doodle:"radial-gradient(circle at 8px 8px,#7594be44 1.5px,transparent 2px) 0 0/24px 24px",
  dawn:"radial-gradient(ellipse at 85% 20%,#ffefbd,transparent 58%),linear-gradient(145deg,#ecacbe,#c7b2ed)",
  ocean:"radial-gradient(ellipse at 15% 0%,#abeedc,transparent 70%),linear-gradient(135deg,#85c5ec,#7484cb)",
  forest:"radial-gradient(ellipse at 85% 5%,#d7ecb1,transparent 70%),linear-gradient(145deg,#87c8a3,#3b857b)",
};
export function surface(key:string,dim:number) {
  const image = /^jpeg:(?:[0-9a-f]{2}){1,16384}$/.test(key)
    ? 'url("data:image/jpeg;base64,'+btoa(key.slice(5).replace(/../g,p=>String.fromCharCode(parseInt(p,16))))+'") center/cover'
    : Object.hasOwn(backgrounds,key) ? backgrounds[key] : "none";
  return dim && image!=="none" ? "linear-gradient(rgb(0 0 0 / "+dim+"%),rgb(0 0 0 / "+dim+"%)), "+image : image;
}
