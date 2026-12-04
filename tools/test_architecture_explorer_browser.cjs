#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const puppeteer=require('puppeteer-core');
const root=process.cwd(),manifest=JSON.parse(fs.readFileSync(path.join(root,'version.json'),'utf8'));
const output=path.resolve(process.env.VISION_UI_EVIDENCE||path.join(require('node:os').tmpdir(),'vision-ui-evidence'));
fs.mkdirSync(output,{recursive:true});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function chromeExecutable(){
  const candidate=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].filter(Boolean).find(file=>fs.existsSync(file));
  assert.ok(candidate,'Chrome/Chromium must be available');return candidate;
}
async function main(){
  let server,browser;
  const errors=[],results=[],optionalProbes=[],failedRequests=[];
  try{
    let target=process.env.VISION_LAB_URL;
    if(!target){
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.md':'text/plain'};
      server=http.createServer((req,res)=>{
        const pathname=new URL(req.url,'http://localhost').pathname;
        const file=path.resolve(root,'.'+decodeURIComponent(pathname==='/'?'/index.html':pathname));
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
        res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});
        fs.createReadStream(file).pipe(res);
      });
      await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
      target='http://127.0.0.1:'+server.address().port+'/';
    }else{
      target=target.endsWith('/')?target:target+'/';
      // Main CI can start before Pages deployment. Wait only for this exact release.
      let ready=false;
      for(let attempt=0;attempt<36;attempt++){
        try{
          const response=await fetch(new URL('version.json?_check='+Date.now(),target),{signal:AbortSignal.timeout(10000),cache:'no-store'});
          if(response.ok&&(await response.json()).build===manifest.build){ready=true;break;}
        }catch(error){console.log('Waiting for Pages:',error.message);}
        await pause(5000);
      }
      assert.ok(ready,'Pages did not serve the expected build '+manifest.build);
    }
    browser=await puppeteer.launch({executablePath:chromeExecutable(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
    for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
      const page=await browser.newPage();
      await page.setViewport(viewport);
      await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
      page.on('response',response=>{if(response.status()>=400)console.log('HTTP resource error:',response.status(),response.url());});
      page.on('requestfailed',request=>failedRequests.push({url:request.url(),error:request.failure()?.errorText}));
      page.on('pageerror',error=>errors.push(error.message));
      const optionalTokenizerProbes=new Set([
        'https://huggingface.co/Xenova/yolos-tiny/resolve/main/tokenizer_config.json',
        'https://huggingface.co/onnx-community/dfine_n_coco-ONNX/resolve/main/tokenizer_config.json',
        'https://huggingface.co/onnx-community/rfdetr_nano-ONNX/resolve/main/tokenizer_config.json'
      ]);
      page.on('console',message=>{
        if(message.type()!=='error')return;
        // These image-only Transformers.js pipelines may probe for a tokenizer
        // file they do not use. Model/config cache-reuse assertions remain strict.
        const url=message.location().url;
        if(optionalTokenizerProbes.has(url)&&message.text().includes('404')){
          optionalProbes.push({url,status:404});return;
        }
        errors.push(message.text()+' at '+message.location().url);
      });
      try{
        await page.goto(target,{waitUntil:'networkidle2',timeout:60000});
        await page.waitForFunction(()=>window.VisionLab&&window.VisionArchitectureExplorer,{timeout:30000});
        assert.equal(await page.title(),'Vision Evolution Lab');
        assert.equal(await page.$eval('html',el=>el.dataset.build),manifest.build);
        assert.equal(await page.evaluate(()=>window.VisionLab.getActiveModel()),'yolox');
        const raceBundleNote=await page.$eval('#race-benchmark-runtime',el=>el.textContent);
        assert.match(raceBundleNote,/ort\.webgpu\.min\.js \(webgpu-asyncify\)/);
        assert.match(raceBundleNote,/Transformers\.js rows use a separate runtime/);
        assert.match(await page.$eval('.race-benchmark-row.head',el=>el.textContent),/Provider \/ device/);
        assert.equal(await page.evaluate(()=>Boolean(window.VisionLab.getImage())),false);
        const assertTimelineExpanded=async stage=>{
          const state=await page.$eval('#timeline-picker',el=>({tag:el.tagName,hidden:el.hidden,display:getComputedStyle(el).display,rendered:el.getClientRects().length>0,collapsible:el.matches('details')||Boolean(el.querySelector(':scope > summary')),hideAction:[...el.querySelectorAll('button')].some(button=>/hide timeline|browse experiments/i.test(button.textContent))}));
          assert.deepEqual(state,{tag:'SECTION',hidden:false,display:'block',rendered:true,collapsible:false,hideAction:false},`Time Machine timeline must stay expanded ${stage}`);
        };
        await assertTimelineExpanded('on initial load');
        assert.equal(await page.evaluate(()=>Boolean(document.getElementById('timeline-picker').compareDocumentPosition(document.getElementById('time-machine-workspace'))&Node.DOCUMENT_POSITION_FOLLOWING)),true,'the Time Machine timeline must sit above the image and result workspace');
        const timelineHelp=await page.$eval('#timeline-help',el=>el.textContent);
        assert.match(timelineHelp,/choosing a runnable model or historical experiment starts it automatically/i);
        assert.match(timelineHelp,/Research-only milestones are references and cannot be run/i);
        assert.equal(await page.$eval('#timeline-help',el=>getComputedStyle(el).display!=='none'),true,'the top timeline should expose its experiment guidance');
        await page.screenshot({path:path.join(output,'time-machine-timeline-'+viewport.width+'.png')});
        await page.click('[data-open-timeline]');
        await page.waitForFunction(()=>document.activeElement?.id==='timeline-scroll-region');
        await assertTimelineExpanded('after using Change experiment');
        assert.equal(await page.$eval('#tab-time-machine',el=>el.getAttribute('aria-selected')),'true');
        if(viewport.width===390){
          await page.screenshot({path:path.join(output,'time-machine-390.png')});
          for(const width of [320,430]){
            await page.setViewport({width,height:844});
            const shell=await page.evaluate(()=>{
              const nav=document.querySelector('.activity-groups').getBoundingClientRect();
              const controls=[...document.querySelectorAll('.activity-group')].map(button=>button.getBoundingClientRect().height);
              return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,navLeft:nav.left,navRight:nav.right,touchTargets:controls.every(height=>height>=44)};
            });
            assert.equal(shell.documentWidth,width,'document must not overflow at '+width+'px');
            assert.ok(shell.navLeft>=0&&shell.navRight<=width&&shell.touchTargets,'mobile navigation must fit and retain touch targets at '+width+'px');
            if(width===320)await page.screenshot({path:path.join(output,'time-machine-320.png')});
          }
          await page.setViewport(viewport);
        }else await page.screenshot({path:path.join(output,'time-machine-1440.png')});
        const tab=async name=>{
          const selector='[data-tab="'+name+'"]',group=await page.$eval(selector,el=>el.dataset.modeGroup);
          if(await page.$eval(selector,el=>el.hidden))await page.click('[data-nav-group="'+group+'"]');
          await page.waitForFunction(selector=>!document.querySelector(selector).hidden,{},selector);
          await page.$eval(selector,el=>el.scrollIntoView({block:'center',inline:'nearest'}));
          await page.click(selector);
          await page.waitForSelector('#'+name+'.active');
        };
        const timelineAction=async selector=>{
          await page.$eval(selector,el=>{el.scrollIntoView({block:'center',inline:'center'});el.click()});
          await assertTimelineExpanded('after selecting '+selector);
        };
        await page.click('[data-nav-group="device"]');
        await tab('live-camera');
        const liveModels=await page.$$eval('#live-model-select option',options=>options.map(option=>option.value));
        assert.ok(liveModels.includes('yolox')&&!liveModels.includes('rfdetr')&&!liveModels.includes('dinov3'),'Live Camera must expose only live-eligible models');
        const liveChoice=liveModels.find(key=>key!=='yolox');
        assert.ok(liveChoice,'Live Camera should expose another independently selectable model');
        await page.select('#live-model-select',liveChoice);
        await page.$eval('#live-confidence',el=>{el.value='0.75';el.dispatchEvent(new Event('input',{bubbles:true}))});
        assert.equal(await page.evaluate(()=>window.VisionLab.getLiveModel()),liveChoice);
        assert.equal(await page.$eval('#live-confidence-value',el=>el.textContent),'0.75');
        await tab('time-machine');
        assert.equal(await page.evaluate(()=>window.VisionLab.getLiveModel()),liveChoice,'Time Machine navigation must preserve the independent Live Camera model');
        assert.equal(await page.$eval('#live-confidence-value',el=>el.textContent),'0.75');
        assert.equal(await page.$eval('#confidence-value',el=>el.textContent),'0.40','Live Camera confidence must not change Time Machine confidence');
        await page.click('[data-nav-group="compare"]');
        assert.deepEqual(await page.$$eval('.tab:not([hidden])',nodes=>nodes.map(node=>node.dataset.tab)),['model-race','efficiency-lab']);
        const raceKeys=await page.evaluate(()=>window.VisionRuntimeRegistry.list({capability:'race',group:'general-object'}).map(adapter=>adapter.key));
        assert.ok(raceKeys.length>0&&!raceKeys.includes('rfdetr')&&!raceKeys.includes('dinov3'),'Model Race must stay within eligible detector runtimes');
        assert.equal(await page.$eval('#race-run',el=>el.disabled),true,'Model Race needs its own image before running');
        await page.focus('#tab-model-race');await page.keyboard.press('ArrowRight');
        assert.equal(await page.evaluate(()=>document.querySelector('.tab[aria-selected="true"]').dataset.tab),'efficiency-lab');
        await page.keyboard.press('End');assert.equal(await page.evaluate(()=>document.activeElement.dataset.tab),'efficiency-lab');
        await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>document.activeElement.dataset.tab),'model-race');
        await page.click('[data-nav-group="learn"]');
        assert.deepEqual(await page.$$eval('.tab:not([hidden])',nodes=>nodes.map(node=>node.dataset.tab)),['inside-model','architecture-explorer']);
        await tab('architecture-explorer');
        await page.select('#architecture-a','lwdetr');await page.select('#architecture-b','dfine');
        for(let count=0;count<5;count++){await tab('time-machine');await tab('architecture-explorer');}
        assert.deepEqual(await page.evaluate(()=>['architecture-a','architecture-b'].map(id=>document.getElementById(id).value)),['lwdetr','dfine']);
        assert.match(await page.$eval('#architecture-status',el=>el.textContent),/LW-DETR-tiny.*D-FINE-N/);
        const links=await page.$$eval('#architecture-profile-a .architecture-links a',nodes=>nodes.map(el=>({href:el.href,rel:el.rel,label:el.getAttribute('aria-label')})));
        assert.ok(links.some(link=>link.href==='https://arxiv.org/abs/2406.03459'));
        assert.ok(links.every(link=>link.rel==='noopener noreferrer'&&link.label.includes('LW-DETR-tiny')));
        await page.focus('#architecture-a');await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'architecture-b');
        const focus=await page.$eval('#architecture-b',el=>{const style=getComputedStyle(el);return {width:style.outlineWidth,style:style.outlineStyle};});
        assert.ok(Number.parseFloat(focus.width)>=2);assert.equal(focus.style,'solid');
        const layout=await page.evaluate(()=>{
          const selectors=document.querySelector('.architecture-selectors').getBoundingClientRect();
          const a=document.getElementById('architecture-profile-a').getBoundingClientRect();
          const b=document.getElementById('architecture-profile-b').getBoundingClientRect();
          const action=document.querySelector('#architecture-profile-a .architecture-open').getBoundingClientRect();
          return {overflow:document.documentElement.scrollWidth>innerWidth+1,selectorsInside:selectors.right<=innerWidth+1,stacked:b.top>=a.bottom-1,sideBySide:Math.abs(a.top-b.top)<1,actionInside:action.right<=a.right+1&&action.left>=a.left-1};
        });
        assert.equal(layout.overflow,false);assert.ok(layout.selectorsInside&&layout.actionInside);
        assert.ok(viewport.width<850?layout.stacked:layout.sideBySide);
        await page.$eval('#architecture-explorer',el=>el.scrollIntoView({block:'start'}));
        await page.screenshot({path:path.join(output,'architecture-'+viewport.width+'.png'),fullPage:true});
        await page.$eval('#architecture-profile-a .architecture-open',el=>el.scrollIntoView({block:'center'}));
        await page.click('#architecture-profile-a .architecture-open');
        await page.waitForSelector('#time-machine.active');
        assert.equal(await page.evaluate(()=>window.VisionLab.getActiveModel()),'lwdetr');
        assert.equal(await page.evaluate(()=>window.VisionLab.getLiveModel()),liveChoice);
        await tab('architecture-explorer');
        assert.equal(await page.$eval('#architecture-a',el=>el.value),'lwdetr');
        // Every declared model must render its own profile and registry links.
        const keys=await page.$$eval('#architecture-a option',options=>options.map(option=>option.value));
        for(const key of keys){
          await page.select('#architecture-a',key);
          assert.equal(await page.$eval('#architecture-profile-a h3',el=>el.textContent),await page.evaluate(key=>window.VisionModels[key].title,key));
          assert.equal(await page.$$eval('#architecture-profile-a .architecture-links a',nodes=>nodes.length),await page.evaluate(key=>window.VisionModels[key].ui.links.length,key));
        }
        // Timeline legend stays outside the scrolling rail.
        await tab('time-machine');
        await page.evaluate(()=>{
          document.getElementById('m-download').textContent='900 ms';
          document.getElementById('m-init').textContent='800 ms';
          document.getElementById('m-bytes').textContent='3.49 MB';
          document.getElementById('m-cache').textContent='stale cache entry';
          document.getElementById('m-inf').textContent='700 ms';
          document.getElementById('m-total').textContent='2400 ms';
        });
        await timelineAction('[data-history-experiment="hog-pedestrians"]');
        await assertTimelineExpanded('after historical experiment selection');
        const historyUi=await page.evaluate(()=>({
          panelHidden:document.getElementById('history-experiment-panel').hidden,
          confidenceHidden:document.getElementById('confidence-control').hidden,
          confidenceDisabled:document.getElementById('confidence').disabled,
          startupHidden:document.getElementById('model-startup-metrics').hidden,
          runHidden:document.getElementById('model-run-metrics').hidden,
          deviceCardHidden:document.getElementById('model-device-card').hidden,
          historicalLayout:document.getElementById('time-machine-workspace').classList.contains('historical-mode'),
          bytes:document.getElementById('m-bytes').textContent,
          cache:document.getElementById('m-cache').textContent,
          transfer:document.getElementById('m-download').textContent,
          inference:document.getElementById('m-inf').textContent,
          total:document.getElementById('m-total').textContent,
          badge:document.getElementById('backend-badge').textContent
        }));
        assert.deepEqual(historyUi,{panelHidden:false,confidenceHidden:true,confidenceDisabled:true,startupHidden:true,runHidden:true,deviceCardHidden:true,historicalLayout:true,bytes:'—',cache:'—',transfer:'—',inference:'—',total:'—',badge:'Historical method'});
        await page.screenshot({path:path.join(output,'historical-state-'+viewport.width+'.png'),fullPage:true});
        await timelineAction('[data-runnable-model="dfine"]');
        await page.waitForFunction(()=>window.VisionLab.getActiveModel()==='dfine');
        assert.deepEqual(await page.evaluate(()=>({
          confidenceHidden:document.getElementById('confidence-control').hidden,
          startupHidden:document.getElementById('model-startup-metrics').hidden,
          runHidden:document.getElementById('model-run-metrics').hidden,
          deviceCardHidden:document.getElementById('model-device-card').hidden,
          historicalLayout:document.getElementById('time-machine-workspace').classList.contains('historical-mode')
        })),{confidenceHidden:false,startupHidden:false,runHidden:false,deviceCardHidden:false,historicalLayout:false});
        const units=await page.evaluate(()=>({
          mb:window.VisionModelLoader.formatBytes(7_809_003),
          kb:window.VisionModelLoader.formatBytes(26_143)
        }));
        assert.deepEqual(units,{mb:'7.81 MB',kb:'26 KB'});
        let realInference=null,rfBenchmark=null;
        if(viewport.width===1440){
          const imageInput=await page.$('#image-file');assert.ok(imageInput,'Time Machine image input missing');await imageInput.uploadFile(path.join(root,'assets/benchmark/coco-val-000000397133.jpg'));
          await page.waitForFunction(()=>document.getElementById('m-run-label').textContent==='first inference',{timeout:120000});
          await page.waitForFunction(()=>!window.VisionLab.isTimeMachineBusy());
          realInference=await page.evaluate(()=>{
            const ms=id=>Number.parseFloat(document.getElementById(id).textContent);
            return {
              preprocess:ms('m-pre'),inference:ms('m-inf'),postprocess:ms('m-post'),total:ms('m-total'),
              detections:Number(document.getElementById('m-count').textContent),
              bytes:document.getElementById('m-bytes').textContent,
              formattedBytes:window.VisionModelLoader.formatBytes(window.VisionModels.dfine.runtime.wasm.modelBytes)
            };
          });
          for(const [name,value] of Object.entries(realInference))if(name!=='bytes'&&name!=='formattedBytes')assert.ok(Number.isFinite(value)&&value>=0,'D-FINE real inference metric '+name);
          assert.equal(realInference.bytes,realInference.formattedBytes);
          assert.ok(Math.abs(realInference.total-(realInference.preprocess+realInference.inference+realInference.postprocess))<1,'end-to-end time must equal measured phases and exclude setup');
          assert.equal(await page.$eval('.transfer-progress',el=>el.hidden),true,'completed inference must not leave transfer progress visible');
          await assertTimelineExpanded('after the first completed inference');
          await page.$eval('#timeline-picker',el=>el.scrollIntoView({block:'center'}));
          await page.screenshot({path:path.join(output,'time-machine-timeline-after-inference-1440.png')});
          await page.$eval('#time-machine-workspace',el=>window.scrollTo(0,el.getBoundingClientRect().top+window.scrollY-160));
          await page.screenshot({path:path.join(output,'time-machine-result-1440.png')});
          await tab('model-race');
          await page.click('#race-use-current');
          assert.match(await page.$eval('#race-status',el=>el.textContent),/Time Machine image ready/);
          assert.equal(await page.$eval('#race-run',el=>el.disabled),false,'Model Race should reuse the current Time Machine image');
          assert.equal(await page.$eval('#race-benchmark',el=>el.disabled),true,'Model Race benchmark remains unavailable until a race completes');
          await tab('time-machine');
          await page.evaluate(()=>{window.__visionTestSource=window.VisionLab.getImage()});
          await timelineAction('[data-runnable-model="yolox"]');
          await page.waitForFunction(()=>window.VisionLab.getActiveModel()==='yolox'&&window.VisionLab.isTimeMachineBusy(),{timeout:30000});
          await page.waitForFunction(()=>window.VisionLab.getActiveModel()==='yolox'&&!window.VisionLab.isTimeMachineBusy(),{timeout:120000});
          assert.equal(await page.evaluate(()=>window.VisionLab.getImage()===window.__visionTestSource),true,'switching to YOLOX must retain the selected local source image');
          assert.equal(await page.$eval('#m-run-label',el=>el.textContent),'first inference','selecting YOLOX with an image must automatically run it');
          await assertTimelineExpanded('after switching back to YOLOX');
          // The first frontier integration must execute on the same local image in CI.
          await timelineAction('[data-runnable-model="rfdetr"]');
          await page.waitForFunction(()=>window.VisionLab.getActiveModel()==='rfdetr'&&Boolean(window.VisionLab.getImage())&&window.VisionLab.isTimeMachineBusy(),{timeout:30000});
          await page.waitForFunction(()=>window.VisionLab.getActiveModel()==='rfdetr'&&Boolean(window.VisionLab.getImage())&&!window.VisionLab.isTimeMachineBusy(),{timeout:180000});
          const rfInference=await page.evaluate(()=>{
            const value=id=>document.getElementById(id).textContent.trim();
            return {
              inference:Number.parseFloat(value('m-inf')),postprocess:Number.parseFloat(value('m-post')),
              total:Number.parseFloat(value('m-total')),detections:Number(value('m-count')),
              bytes:value('m-bytes'),backend:value('backend-badge')
            };
          });
          assert.ok(Number.isFinite(rfInference.inference)&&rfInference.inference>0,'RF-DETR must complete real browser inference');
          assert.ok(Number.isFinite(rfInference.postprocess)&&Number.isFinite(rfInference.total),'RF-DETR timing must be reported');
          assert.ok(Math.abs(rfInference.total-(rfInference.inference+rfInference.postprocess))<1,'RF-DETR pipeline end-to-end timing must match inference plus drawing');
          assert.ok(Number.isFinite(rfInference.detections)&&rfInference.detections>=0,'RF-DETR detections must be a numeric pipeline result');
          assert.match(rfInference.bytes,/28\.8 MB|54\.4 MB/,'RF-DETR must report the selected pinned runtime size');
          assert.match(rfInference.backend,/WASM|WebGPU/i,'RF-DETR must report its selected browser backend');
          await assertTimelineExpanded('after RF-DETR inference');
          assert.equal(await page.evaluate(()=>window.VisionLab.getImage()===window.__visionTestSource),true,'switching to RF-DETR must retain the Time Machine image');
          const rfCapabilities=await page.evaluate(()=>({timeMachine:window.VisionRuntimeRegistry.capabilityEnabled(window.VisionModels.rfdetr,'timeMachine'),benchmark:window.VisionRuntimeRegistry.capabilityEnabled(window.VisionModels.rfdetr,'benchmark'),race:window.VisionRuntimeRegistry.capabilityEnabled(window.VisionModels.rfdetr,'race'),live:window.VisionRuntimeRegistry.capabilityEnabled(window.VisionModels.rfdetr,'live')}));
          assert.deepEqual(rfCapabilities,{timeMachine:true,benchmark:true,race:false,live:false},'RF-DETR preview eligibility must stay model-specific');
          assert.equal(await page.$eval('#benchmark',el=>el.disabled),false,'RF-DETR individual Benchmark ×20 must remain available with an image');
          await page.click('#benchmark');
          await page.waitForFunction(()=>!window.VisionLab.isTimeMachineBusy()&&document.getElementById('status').textContent.includes('Warm benchmark complete'),{timeout:180000});
          assert.equal(await page.$eval('.transfer-progress',el=>el.hidden),true,'completed Benchmark ×20 must not leave transfer progress visible');
          rfBenchmark=await page.evaluate(()=>({
            p50:Number.parseFloat(document.getElementById('b-inf-med').textContent),
            p90:Number.parseFloat(document.getElementById('b-inf-p90').textContent),
            range:document.getElementById('b-inf-range').textContent,
            cv:document.getElementById('b-cv').textContent,
            total:Number.parseFloat(document.getElementById('b-total-med').textContent),
            fps:Number.parseFloat(document.getElementById('b-fps').textContent),
            detailsOpen:document.getElementById('technical-details').open,
            startupText:document.querySelector('#model-startup-metrics .metric-section-head small').textContent,
            note:document.getElementById('benchmark-note').textContent
          }));
          for(const field of ['p50','p90','total','fps'])assert.ok(Number.isFinite(rfBenchmark[field])&&rfBenchmark[field]>0,'RF-DETR warm benchmark '+field+' must be measured');
          assert.match(rfBenchmark.range,/ms/);assert.match(rfBenchmark.cv,/%/);assert.equal(rfBenchmark.detailsOpen,true);
          assert.match(rfBenchmark.startupText,/once per page session/);assert.match(rfBenchmark.note,/warm/i,'benchmark boundary must state warm execution');
          await timelineAction('[data-history-experiment="dinov3-features"]');
          await page.waitForFunction(()=>window.VisionLab.isTimeMachineBusy(),{timeout:30000});
          await page.waitForFunction(()=>!window.VisionLab.isTimeMachineBusy()&&document.getElementById('history-output-count').textContent.includes('196 patch vectors'),{timeout:180000});
          const dinoResult=await page.evaluate(()=>{
            const value=id=>document.getElementById(id).textContent.trim();
            return {input:value('history-input-size'),output:value('history-output-count'),preprocess:value('history-preprocess'),inference:value('history-inference'),runtime:value('history-runtime-state'),load:value('history-load'),canvasClass:document.getElementById('image-canvas').classList.contains('feature-map-active')};
          });
          assert.match(dinoResult.input,/224×224/,'DINOv3 input resize must be shown');
          assert.equal(dinoResult.output,'196 patch vectors · 384D','DINOv3 must return the expected patch feature grid');
          assert.match(dinoResult.preprocess,/ImageNet normalization/,'DINOv3 processor contract must be reported');
          assert.match(dinoResult.inference,/^[0-9.]+ ms/,'DINOv3 pipeline inference time must be measured');
          assert.match(dinoResult.runtime,/DINOv3.*q4\/WASM.*ready/,'DINOv3 must report q4/WASM runtime state');
          assert.match(dinoResult.load,/≈14\.9 MB/,'DINOv3 model footprint must be shown');
          await assertTimelineExpanded('after DINOv3 feature extraction');
          assert.equal(dinoResult.canvasClass,true,'DINOv3 similarity map must render over the current image');
          assert.equal(await page.evaluate(()=>window.VisionLab.getImage()===window.__visionTestSource),true,'DINOv3 must reuse the selected Time Machine image');
          await page.$eval('#image-canvas',el=>{const rect=el.getBoundingClientRect();el.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:rect.left+rect.width*.25,clientY:rect.top+rect.height*.25}))});
          assert.equal(await page.$eval('#feature-reference',el=>el.value),'45','clicking the patch map must select its 14×14 reference patch');
          assert.match(await page.$eval('#history-status',el=>el.textContent),/patch row 4, column 4/,'selected patch feedback must be readable');
          await page.focus('#feature-reference');await page.keyboard.press('ArrowRight');
          assert.equal(await page.$eval('#feature-reference',el=>el.value),'46','the reference patch must also be keyboard selectable');
        }
        await timelineAction('[data-runnable-model="yolox"]');
        await page.waitForFunction(()=>window.VisionLab.getActiveModel()==='yolox'&&!window.VisionLab.isTimeMachineBusy());
        if(viewport.width===1440){
          assert.equal(await page.evaluate(()=>window.VisionLab.getImage()===window.__visionTestSource),true,'returning to YOLOX must retain the source image');
          assert.equal(await page.$eval('#image-canvas',el=>el.classList.contains('feature-map-active')),false,'changing away from DINOv3 must remove the stale similarity map');
          assert.equal(await page.$eval('#history-feature-controls',el=>el.hidden),true,'DINOv3 reference controls must be removed from the detector result');
        }
        await assertTimelineExpanded('after returning to YOLOX');
        assert.equal(await page.$eval('.timeline-legend',el=>el.closest('.timeline-scroll')===null),true);
        assert.equal(await page.$$eval('.timeline-legend .legend-marker',nodes=>nodes.length),6);
        await tab('model-race');
        if(viewport.width===1440){
          assert.equal(await page.$eval('#race-run',el=>el.disabled),false,'Model Race must retain its chosen Time Machine image after model switches');
          assert.match(await page.$eval('#race-status',el=>el.textContent),/Time Machine image ready/);
        }else assert.equal(await page.$eval('#race-run',el=>el.disabled),true,'Model Race stays disabled without a selected image');
        await tab('time-machine');
        assert.equal(await page.evaluate(()=>window.VisionLab.getLiveModel()),liveChoice,'Time Machine model changes must not reset Live Camera selection');
        assert.equal(await page.$eval('#live-confidence-value',el=>el.textContent),'0.75');
        await tab('model-cache');
        await page.waitForFunction(()=>document.querySelectorAll('.cache-model').length===13);
        assert.equal(await page.evaluate(()=>window.VisionLab.getLiveModel()),liveChoice);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
        // Exercise the real storage implementation with tiny deterministic assets.
        const storageResult=await page.evaluate(async()=>{
          const storage=window.VisionModelStorage,originalFetch=window.fetch;
          const url=new URL('assets/models/storage-test.onnx',location.href).href;
          const other=new URL('assets/models/unrelated-test.onnx',location.href).href;
          const model={id:'storage-fixture',bytes:8,sources:[{url,label:'test'}]};
          const cache=await caches.open(window.VisionModelLoader.cacheName);
          await cache.put(other,new Response('keep'));
          let requests=0,progress=[];
          window.fetch=async()=>{requests++;return new Response(new Uint8Array(8),{headers:{'content-length':'8'}})};
          try{
            await storage.download(model,{onProgress:info=>progress.push(info)});
            const saved=await storage.inspect(model);
            await storage.download(model);
            const reusable=requests===1;
            await storage.remove(model);
            const removed=!(await cache.match(url)),preserved=Boolean(await cache.match(other));
            const pipeline={modelId:'test/storage-fixture',revision:'pinned',runtime:{wasm:{dtype:'q8'}}};
            await storage.download(pipeline);
            const pipelineSaved=(await storage.inspect(pipeline)).stored;
            const plan=storage.plan(pipeline);
            await storage.remove(pipeline);
            const pipelineRemoved=!(await storage.inspect(pipeline)).stored;
            // Cancellation must not leave an incomplete cache entry.
            const controller=new AbortController();
            window.fetch=async(_url,options)=>new Response(new ReadableStream({
              start(stream){
                stream.enqueue(new Uint8Array([1]));
                options.signal.addEventListener('abort',()=>stream.error(new DOMException('Cancelled','AbortError')),{once:true});
                setTimeout(()=>controller.abort(),20);
              }
            }));
            let aborted=false;
            try{await storage.download(pipeline,{signal:controller.signal})}catch(error){aborted=error.name==='AbortError'}
            const partialNotSaved=!(await storage.inspect(pipeline)).stored;
            await storage.remove(pipeline);await cache.delete(other);
            return {saved:saved.stored,reusable,removed,preserved,pipelineSaved,pipelineRemoved,aborted,partialNotSaved,progress:progress.length,canonical:plan.groups[0].every(value=>value.includes('/resolve/pinned/'))};
          }finally{window.fetch=originalFetch;await storage.remove(model);await cache.delete(other)}
        });
        for(const [name,value] of Object.entries(storageResult))assert.ok(value,'Storage check: '+name);
        await page.$eval('#model-cache',el=>el.scrollIntoView({block:'start'}));
        await page.screenshot({path:path.join(output,'model-storage-'+viewport.width+'.png'),fullPage:true});
        if(viewport.width===1440){
          // Real pinned YOLOX download, refresh-time persistence and scoped deletion.
          page.on('dialog',dialog=>dialog.accept());
          for(const key of ['yolox','yolos']){
            await page.waitForFunction(()=>document.getElementById('cache-models').getAttribute('aria-busy')==='false');
            await page.click('.cache-model[data-model="'+key+'"] [data-cache-action="download"]');
            await page.waitForFunction(()=>!window.VisionModelCache.isBusy()&&document.getElementById('cache-models').getAttribute('aria-busy')==='false'&&document.getElementById('cache-status').textContent.includes('model files saved'),{timeout:120000});
            await page.reload({waitUntil:'networkidle2'});
            await tab('model-cache');
            await page.waitForFunction(key=>document.querySelector('.cache-model[data-model="'+key+'"] p')?.textContent.includes('Model files saved'),{},key);
            if(key==='yolos'){
              const planned=await page.evaluate(()=>window.VisionModelStorage.plan(window.VisionModels.yolos).groups[0]);
              const repeated=[];
              const observer=request=>{if(planned.includes(request.url()))repeated.push(request.url())};
              page.on('request',observer);
              await page.evaluate(async()=>{
                const adapter=window.VisionRuntimeRegistry.get('yolos');
                await adapter.prepare();await adapter.release();
              });
              page.off('request',observer);
              assert.deepEqual(repeated,[],'YOLOS pipeline must reuse prefetched model/config files');
            }
            await page.click('.cache-model[data-model="'+key+'"] [data-cache-action="delete"]');
            await page.waitForFunction(()=>!window.VisionModelCache.isBusy()&&document.getElementById('cache-models').getAttribute('aria-busy')==='false'&&document.getElementById('cache-status').textContent.includes('saved files deleted'));
          }
          assert.equal(await page.evaluate(()=>window.VisionLab.getActiveModel()),'yolox');
        }
        results.push({viewport,status:'PASS',models:keys.length,build:manifest.build,historicalState:historyUi,units,realInference,rfBenchmark});
      }catch(error){
        await page.screenshot({path:path.join(output,'failure-'+viewport.width+'.png'),fullPage:true}).catch(()=>{});
        throw error;
      }finally{await page.close();}
    }
    assert.deepEqual(errors,[],'Browser errors');
    const report={status:'PASS',url:target,build:manifest.build,browser:await browser.version(),results,errors,optionalProbes,failedRequests};
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
    console.log('Architecture Explorer browser checks: PASS '+JSON.stringify(report));
  }catch(error){
    const report={status:'FAIL',build:manifest.build,error:{name:error.name,message:error.message},results,errors,optionalProbes,failedRequests};
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
    console.error('Browser failure evidence:',JSON.stringify(report));
    throw error;
  }finally{
    if(browser)await browser.close();
    if(server)await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
