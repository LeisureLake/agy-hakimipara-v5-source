"""Exercise packaged pet layers, including no-WebGL hosts, using synthetic pixels only."""
import os
import re
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(os.getenv("HAKIMI_PET_PACKAGE", ".runtime-ts")).resolve()
pet = root / "sidecars/pet"
manifest = (pet / "lib/renderer-source.mjs").read_text("utf8")
names = re.findall(r"['\"]([\w-]+\.js)['\"]", re.search(r"const FILES\s*=\s*\[([^\]]+)\]", manifest)[1])
assert {"pet.js", "rig.js", "fx.js"} <= set(names)
bundle = "\n".join((pet / "renderer" / name).read_text("utf8") for name in names)
assert "bodyCtx.drawImage(glCanvas" not in bundle
subprocess.run(["node", "--input-type=module", "-e", """
import assert from 'node:assert/strict';
import {weavePetJs} from './sidecars/pet/lib/interop-weaver.mjs';
const stage = "const stage = make('div', 'stage');";
const upstream = [stage,...['back','gl','front'].map(name =>
    "const "+name+"Canvas = make('canvas', 'layer', stage);")].join('\\n');
for (const variant of [upstream, upstream + '\\nconst swatch = {willReadFrequently:true};']) {
  const updated = weavePetJs(variant);
  assert.ok(updated.includes(upstream));
  assert.ok(!updated.includes('bodyCanvas'));
  assert.equal(weavePetJs(updated),updated);
}
"""], cwd=root, check=True)

exercise = """async force2D => {
  const canvas = HTMLCanvasElement.prototype;
  const get = canvas.getContext;
  let readbacks = 0;
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  canvas.getContext = function(kind,...args) {
    if (force2D && kind==='webgl2') return null;
    return get.call(this,kind,...args);
  };
  CanvasRenderingContext2D.prototype.drawImage = function(image,...args) {
    if (image instanceof HTMLCanvasElement && get.call(image,'webgl2')) readbacks++;
    return draw.call(this,image,...args);
  };
  const check = (ok,label) => {if(!ok)throw Error(label)};
  const homes = [{},{desktop:true},{embedded:true},{standalone:true}];
  let glHomes = 0;
  for (const options of homes) {
    const state = new PetSessionState();
    const base = createPetBase(()=>{},options,state,()=>runtime.lifecycle.dispose());
    check(base,'base');
    const runtime = new PetRuntime(base,state);
    const pet = createPetMount(runtime);
    try {
      const {rig,fx,stage,backCanvas,glCanvas,frontCanvas}=base;
      check([backCanvas,glCanvas,frontCanvas].every((item,i)=>stage.children[i]===item),'layer order');
      const gl = get.call(glCanvas,'webgl2');
      if (gl)glHomes++;
      if(force2D)check(!gl,'fallback');
      const source = document.createElement('canvas');
      source.width=source.height=80;
      source.getContext('2d').fillRect(10,10,60,60);
      const image = await createImageBitmap(source);
      const pose = rig.buildPose('test',image,null,null,null,null,{size:[80,80],eyes:[[30,30],[50,30]]});
      image.close();
      base.poses.set('test',pose);
      check(rig.opaqueAt(pose,350,40)&&!rig.opaqueAt(pose,1,1),'hit test');
      const {P}=pet.animator.update(0.016,1,{vx:0,vy:0});
      Object.assign(P,{opacity:1,rot:0,shiftX:0,shiftY:0,bob:0});
      for(let i=0;i<90;i++){
        rig.draw(pose,null,1,P,i/30,0,state.pixelRatio,state.scale);
      }
      if(!gl){
        const k=state.pixelRatio*state.scale;
        const pixel=get.call(glCanvas,'2d').getImageData((350+HAGEMI.MARGIN)*k,(40+HAGEMI.MARGIN)*k,1,1);
        check(pixel.data[3]>0,'fallback paints decoded pose');
      }
      for(let i=0;i<40;i++)drawPet(runtime,0.016,i/60,performance.now());
      check(readbacks===0,'no frame readbacks');
      fx.burst('heart',10,20,5);
      fx.draw(0.01,0,1,0,{shiftX:0,shiftY:0,bob:0,sleeping:false});
      fx.clear();
      fx.draw(0.01,1,1,0,{shiftX:0,shiftY:0,bob:0,sleeping:false});
      for(const canvas of [frontCanvas,backCanvas]){
        const rgba=get.call(canvas,'2d').getImageData(0,0,canvas.width,canvas.height).data;
        check(!rgba.some(Boolean),'stale FX');
      }
    } finally {
      pet.dispose();
      pet.dispose();
    }
    check(!base.host.isConnected && !state.running && !base.poses.size,'lifecycle');
  }
  return {glHomes,readbacks};
}"""
with sync_playwright() as pw:
    binary = os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
    browser = pw.chromium.launch(executable_path=str(binary) if binary else None)
    for fallback in [True,False]:
        page = browser.new_page()
        page.route('**/*',lambda route:route.abort())
        page.add_script_tag(content="const HAGEMI={rigData:{},outfits:{winter:{}}};\n"+bundle)
        print("pet", "forced 2D" if fallback else "auto", page.evaluate(exercise,fallback))
        page.close()
    browser.close()
