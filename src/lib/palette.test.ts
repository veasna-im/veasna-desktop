import {expect,it} from "vitest";
import {legible,luminance,surface,tones} from "./palette";

it("keeps accent text readable on both modes",()=>{
  for(const value of [...tones,"#ffffff","#000000","#fffc00","#aaaaaa"]){
    expect((luminance(legible(value,true))+.05)/(luminance("#23345f")+.05)).toBeGreaterThanOrEqual(4.5);
    expect((luminance("#dfe8ff")+.05)/(luminance(legible(value,false))+.05)).toBeGreaterThanOrEqual(4.5);
  }
});
it("only paints known choices, with dimming below messages",()=>{
  expect(surface("none",40)).toBe("none");
  expect(surface("url(https://example.invalid)",20)).toBe("none");
  expect(surface("ocean",25)).toContain("25%");
  expect(surface("jpeg:zz",0)).toBe("none");
});
