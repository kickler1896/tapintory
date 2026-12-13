import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('identified spool and Inventory roll actions share the confirmed empty flow', async () => {
  const source=await readFile('public/app.js','utf8');
  const fixture={id:7,remaining_weight:250,location:'Dry Box',tags:[{uid:'04A1A2A3'}],filament:{id:3,name:'Blue',material:'PLA'}};
  const requests=[], elements=new Map(), modals=[];
  const element=selector=>{
    if(!elements.has(selector))elements.set(selector,{dataset:{},classList:{add(){}},remove(){}});
    return elements.get(selector);
  };
  const inventoryButton=element('inventory action');
  inventoryButton.dataset.markEmpty='7';
  const document={
    querySelector:element,
    querySelectorAll:selector=>selector==='[data-mark-empty]'?[inventoryButton]:[],
    body:{append(){}}
  };
  const context={
    document, MutationObserver:class {observe(){}}, window:{addEventListener(){}}, navigator:{onLine:true}, fixture, modals,
    fetch:async(path,options)=>{
      requests.push({path,options});
      return {ok:true,json:async()=>path==='/api/spools/7'?fixture:{archived:true}};
    }
  };
  runInNewContext(source.slice(0,source.indexOf("window.addEventListener('popstate'"))+`
    modal=(title,desc,content,save,label)=>modals.push({title,desc,save,label});
    state.spools=[fixture];
    this.views={spoolDetail,filamentDetail};
  `,context);

  await context.views.spoolDetail(7);
  assert.match(element('#app').innerHTML,/NFC tag/);
  assert.match(element('#app').innerHTML,/id="mark-empty".*Mark as empty/);
  element('#mark-empty').onclick();
  context.views.filamentDetail(3);
  assert.match(element('#app').innerHTML,/data-mark-empty="7"[^>]*>Mark as empty/);
  let stopped=false;
  inventoryButton.onclick({stopPropagation(){stopped=true}});
  assert.ok(stopped);
  assert.equal(requests.length,1);
  assert.equal(modals.length,2);
  for(const dialog of modals){
    assert.equal(dialog.label,'Mark as empty');
    assert.match(dialog.desc,/0 g.*Archive/);
    await dialog.save();
  }
  assert.deepEqual(requests.slice(1).map(({path,options})=>[path,options.method,JSON.parse(options.body)]),[
    ['/api/actions/refill','POST',{spoolId:7,remainingWeight:0}],
    ['/api/actions/refill','POST',{spoolId:7,remainingWeight:0}]
  ]);
  fixture.archived=true;
  await context.views.spoolDetail(7);
  assert.doesNotMatch(element('#app').innerHTML,/id="mark-empty"/);
});
