const content = document.querySelector('#content');
const names = {overview:'Overview', stack:'Serving stack', models:'Deployments', cache:'KV cache', replay:'Traffic replay', requests:'Request traces'};
const models = ['Llama 3.1 8B', 'Qwen2.5 32B', 'Mistral 7B'];
const workloads = ['Support assistant', 'Document Q&A', 'Mixed traffic'];
const policies = ['Round robin', 'Cache-aware routing', 'Prefix cache disabled'];
let config = {model:0, workload:0, candidate:1};
let view = 'overview';
let selectedLayer = 0, stackRequest = 0;

function simulate(model, workload, policy) {
  const workers = ['gpu-01', 'gpu-02', 'gpu-03'].map(id => ({id, free:0, prefixes:new Map(), hits:0}));
  const traces = [];
  const prefixes = [4, 7, 12][workload];
  for (let i = 0; i < 48; i++) {
    const arrival = i * [49, 56, 45][workload];
    const prefix = 'prefix-' + ((i * 5 + Math.floor(i / 13)) % prefixes + 1);
    const shared = [768, 1536, 384][workload];
    const input = shared + 128 + (i * 71) % 300;
    const output = 48 + (i * 37) % 130;
    const cacheOn = policy !== 2;
    const prefillTime = cached => Math.round(18 + (input - cached) * [0.12, 0.21, 0.14][model]);
    const score = worker => Math.max(0, worker.free - arrival) + prefillTime(worker.prefixes.has(prefix) ? shared : 0);
    const worker = policy === 1 ? workers.reduce((best, item) => score(item) < score(best) ? item : best) : workers[i % workers.length];
    const cached = cacheOn && worker.prefixes.has(prefix) ? shared : 0;
    const queue = Math.max(0, worker.free - arrival);
    const prefill = prefillTime(cached);
    const decode = Math.round(output * [1.12, 1.5, 1.27][model]);
    // Approximate a worker's request admission interval under continuous batching.
    worker.free = arrival + queue + Math.round(prefill * 0.38 + decode * 0.12);
    if (cacheOn) {
      worker.prefixes.delete(prefix);
      worker.prefixes.set(prefix, shared);
      if (worker.prefixes.size > 4) worker.prefixes.delete(worker.prefixes.keys().next().value);
    }
    if (cached) worker.hits++;
    traces.push({id:i+1, worker:worker.id, prefix, input, output, cached, queue, prefill, decode, ttft:queue+prefill});
  }
  const sorted = traces.map(x => x.ttft).sort((a,b) => a-b);
  return {
    workers, traces, p95:sorted[Math.ceil(sorted.length * .95)-1],
    hits:traces.filter(x => x.cached).length,
    tokens:traces.reduce((sum,x) => sum+x.cached,0),
    queue:Math.round(traces.reduce((sum,x) => sum+x.queue,0)/traces.length)
  };
}

let baseline, candidate;
function run() {
  baseline = simulate(config.model,config.workload,0);
  candidate = simulate(config.model,config.workload,config.candidate);
}
run();

const intro = (title,description,action='') => '<div class="intro"><div><h1>'+title+'</h1><p>'+description+'</p></div>'+action+'</div>';
const card = (label,value,hint) => '<article class="card"><div class="metric-label">'+label+'</div><div class="metric-value">'+value+'</div><small>'+hint+'</small></article>';
const pct = (n,total) => Math.round(n/total*100);
const number = n => n.toLocaleString('en-US');
const traceId = row => 'req-'+String(row.id).padStart(4,'0');
const hitTag = row => '<span class="tag '+(row.cached?'':'neutral')+'">'+(row.cached?'Hit':'Miss')+'</span>';
const optionList = (items, selected) => items.map((item,i) => '<option value="'+i+'" '+(i===selected?'selected':'')+'>'+item+'</option>').join('');
function table(headers, rows) {
  return '<div class="table-wrap"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function traces(rows) {
  return table(['Request','Worker','Prefix cache','Cached tokens','TTFT','Output tokens'],rows.map(row=>[
    '<button class="trace" data-trace="'+row.id+'">'+traceId(row)+'</button>',
    '<code>'+row.worker+'</code>',hitTag(row),number(row.cached),row.ttft+' ms',row.output
  ]));
}
function chart() {
  return '<article class="card"><div class="card-head"><div><h2>Time to first token</h2><p>Same traffic across both policies · milliseconds</p></div></div><canvas role="img" aria-label="Time to first token per request for both policies"></canvas><div class="legend"><span>'+policies[config.candidate]+'</span><span class="blue">Round robin</span></div></article>';
}
function draw() {
  const canvas = content.querySelector('canvas');
  if (!canvas) return;
  const {width,height} = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width*ratio;
  canvas.height = height*ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  const left = 42, right = width-12, top = 12, bottom = height-25;
  const max = Math.ceil(Math.max(...baseline.traces.concat(candidate.traces).map(row=>row.ttft))/100)*100;
  ctx.font = '11px system-ui';
  for (let i=0;i<=4;i++) {
    const y = bottom-(bottom-top)*i/4;
    ctx.strokeStyle='#29374a'; ctx.beginPath(); ctx.moveTo(left,y); ctx.lineTo(right,y); ctx.stroke();
    ctx.fillStyle='#9aa9bc'; ctx.fillText(Math.round(max*i/4),2,y+4);
  }
  [1,12,24,36,48].forEach(n=>{
    const x = left+(right-left)*(n-1)/47;
    ctx.fillText(String(n),x-6,height-5);
  });
  [[baseline,'#7d9eff'],[candidate,'#66e6bb']].forEach(([result,color])=>{
    ctx.strokeStyle=color; ctx.lineWidth=2; ctx.beginPath();
    result.traces.forEach((row,i)=>{
      const x = left+(right-left)*i/47;
      const y = bottom-(bottom-top)*row.ttft/max;
      if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    });
    ctx.stroke();
  });
}
window.addEventListener('resize',draw);

function overview() {
  const percent = pct(candidate.hits,candidate.traces.length);
  return intro('Serving overview','Inspect a simulated vLLM deployment and replay its request traffic.','<button class="primary" data-go="replay">Open traffic replay</button>')+
    '<div class="metrics">'+card('Requests',candidate.traces.length,workloads[config.workload])+card('P95 TTFT',candidate.p95+' ms','Round robin · '+baseline.p95+' ms')+card('Prefix hit rate',percent+'%','Requests with a reused prefix')+card('Reused prompt tokens',number(candidate.tokens),models[config.model])+'</div>'+
    '<div class="grid">'+chart()+'<article class="card"><div class="card-head"><h2>Prefix cache</h2><button class="secondary" data-go="cache">Inspect</button></div><div class="ring" style="--fill:'+percent+'%"><div>'+percent+'%<small>Hit rate</small></div></div><div class="cache-line"><span>Cache hits</span><strong>'+candidate.hits+'</strong></div><div class="cache-line"><span>Cache misses</span><strong>'+(candidate.traces.length-candidate.hits)+'</strong></div></article></div>'+
    '<article class="card"><div class="card-head"><h2>Recent requests</h2><button class="secondary" data-go="requests">View traces</button></div>'+traces(candidate.traces.slice(-4).reverse())+'</article>';
}
function replay() {
  return intro('Traffic replay','Compare serving policies using the same 48 synthetic requests.')+
    '<div class="stack"><form class="card" id="replay-form"><h2>Replay configuration</h2><div class="form-grid"><label>Deployment<select name="model">'+optionList(models,config.model)+'</select></label><label>Traffic profile<select name="workload">'+optionList(workloads,config.workload)+'</select></label><label>Candidate policy<select name="candidate">'+optionList(policies.slice(1),config.candidate-1)+'</select></label></div><button class="primary" type="submit">Run simulation</button><span id="run-status" role="status"></span></form>'+
    '<article class="card"><div class="card-head"><div><h2>Policy comparison</h2><p>'+models[config.model]+' · '+workloads[config.workload]+'</p></div></div>'+table(['Metric',policies[0],policies[config.candidate]],[
      ['P95 time to first token',baseline.p95+' ms',candidate.p95+' ms'],
      ['Mean queue time',baseline.queue+' ms',candidate.queue+' ms'],
      ['Prefix hit rate',pct(baseline.hits,48)+'%',pct(candidate.hits,48)+'%'],
      ['Reused prompt tokens',number(baseline.tokens),number(candidate.tokens)]
    ])+'<p class="note">The simulation uses illustrative timings, fixed worker capacity and a four-prefix LRU cache per worker. It keeps generated token counts constant across both policies.</p></article>'+chart()+'</div>';
}
function deployments() {
  return intro('Deployments','Choose a simulated model and compare its serving policies.')+
    '<article class="card">'+table(['Model','Engine','Workers','Status',''],models.map((model,i)=>[
      model,'vLLM','3 simulated',i===config.model?'<span class="tag">Current replay</span>':'<span class="tag neutral">Available</span>','<button class="secondary" data-model="'+i+'">Replay traffic</button>'
    ]))+'</article>';
}
function cache() {
  return intro('KV cache','Inspect retained prefixes and cumulative cache hits by worker.')+
    '<div class="stack">'+candidate.workers.map(worker=>'<article class="card"><div class="card-head"><div><h2>'+worker.id+'</h2><p>'+worker.prefixes.size+' of 4 simulated prefix slots occupied</p></div><span class="tag">'+worker.hits+' hits</span></div><div class="segments" aria-hidden="true">'+Array.from({length:4},(_,i)=>'<span class="'+(i<worker.prefixes.size?'warm':'')+'"></span>').join('')+'</div>'+
    (worker.prefixes.size?table(['Retained prefix','Reusable tokens'],[...worker.prefixes].reverse().map(([id,tokens])=>['<code>'+id+'</code>',number(tokens)])):'<p>No retained prefixes for this worker.</p>')+'</article>').join('')+'</div>';
}
function requests() {
  return intro('Request traces','Open a request to compare its cache decision, queue time and prefill time.')+
    '<article class="card"><div class="card-head"><h2>Latest replay</h2><label>Prefix cache<select id="filter"><option value="all">All requests</option><option value="hit">Hits</option><option value="miss">Misses</option></select></label></div><div id="trace-list">'+traces([...candidate.traces].reverse())+'</div></article>';
}
const stackLayers = [
  {name:'Router + autoscaler', group:'gateway', role:'Replica selection and capacity', inspect:(row, result)=>[
    ['Policy',policies[config.candidate]], ['Selected replica',row.worker], ['Configured replicas',result.workers.length],
    ['Scaling mode','Fixed for replay']
  ]},
  {name:'API server', group:'gateway', role:'HTTP ingress, tokenization and streaming', inspect:row=>[
    ['Example endpoint','POST /v1/chat/completions'], ['Input tokens',number(row.input)], ['Output tokens',row.output], ['Response mode','Simulated token stream']
  ]},
  {name:'Inference engine', group:'engine', role:'vLLM scheduling, prefill, decode and KV cache', inspect:row=>[
    ['Queue',row.queue+' ms'], ['Prefill',row.prefill+' ms'], ['Decode',row.decode+' ms'],
    ['Cached prompt tokens',number(row.cached)], ['Time to first token',row.ttft+' ms']
  ]},
  {name:'Model', group:'model', role:'Model weights and serving configuration', inspect:()=>[
    ['Model profile',models[config.model]], ['Weights','Simulated model profile'], ['Workload',workloads[config.workload]]
  ]},
  {name:'PyTorch', group:'model', role:'Tensor operations for the model forward pass', inspect:row=>[
    ['Execution phases','Prefill and autoregressive decode'], ['Prompt tokens computed',number(row.input-row.cached)],
    ['Generated tokens',row.output]
  ]},
  {name:'Kernels', group:'compute', role:'Attention and matrix multiplication', inspect:()=>[
    ['Example attention kernel','FlashAttention'], ['Example matrix library','cuBLAS'], ['Kernel timings','Outside the simulation']
  ]},
  {name:'CUDA runtime + driver', group:'compute', role:'GPU execution, streams and device memory', inspect:()=>[
    ['Example responsibilities','Kernel launches and memory allocation'], ['Runtime calls','Outside the simulation']
  ]},
  {name:'GPU', group:'compute', role:'Streaming multiprocessors and high-bandwidth memory', inspect:(row,result)=>[
    ['Simulated device',row.worker], ['Retained prefixes at replay end',result.workers.find(worker=>worker.id===row.worker).prefixes.size+' of 4'],
    ['SM and HBM telemetry','Outside the simulation']
  ]}
];

function servingStack() {
  return intro('Serving stack','Follow a request through the eight layers of a model-serving deployment.')+
    '<div class="grid stack-grid"><article class="card"><div class="card-head"><h2>Request path</h2><label>Replay request<select id="stack-request">'+
    optionList(candidate.traces.map(traceId),stackRequest)+'</select></label></div><div class="layer-list">'+
    stackLayers.map((layer,i)=>'<button class="layer '+layer.group+'" data-layer="'+i+'" aria-pressed="'+(i===selectedLayer)+'"><strong>'+layer.name+'</strong><small>'+layer.role+'</small></button>').join('')+
    '</div></article><article class="card stack-inspector" id="stack-inspector" aria-live="polite">'+layerInspection()+'</article></div>';
}

function layerInspection() {
  const layer=stackLayers[selectedLayer];
  const row=candidate.traces[stackRequest];
  const detail=layer.inspect(row,candidate).map(([label,value])=>'<dt>'+label+'</dt><dd>'+value+'</dd>').join('');
  const actions={
    0:'<button class="secondary" data-go="replay">Compare routing policies</button>',
    2:'<button class="secondary" data-trace="'+row.id+'">Compare request stages</button> <button class="secondary" data-go="cache">Inspect KV cache</button>',
    3:'<button class="secondary" data-go="models">View deployments</button>'
  };
  return '<div class="card-head"><div><h2>'+layer.name+'</h2><p>'+traceId(row)+' · '+models[config.model]+'</p></div></div><dl class="layer-details">'+detail+'</dl><div class="layer-actions">'+(actions[selectedLayer]||'')+'</div>';
}

function updateStackInspection() {
  content.querySelectorAll('[data-layer]').forEach(button=>{
    button.setAttribute('aria-pressed',Number(button.dataset.layer)===selectedLayer);
  });
  document.querySelector('#stack-inspector').innerHTML=layerInspection();
}

const views = {overview,stack:servingStack,models:deployments,cache,replay,requests};
function render() {
  document.querySelector('#breadcrumb').textContent=names[view];
  document.querySelectorAll('[data-view]').forEach(button=>{
    if (button.dataset.view===view) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  content.innerHTML=views[view]();
  draw();
}
function traceDetails(id) {
  const row = candidate.traces[id-1];
  const base = baseline.traces[id-1];
  document.querySelector('#detail-body').innerHTML='<h2>'+traceId(row)+'</h2><p>'+models[config.model]+' · '+row.prefix+' · '+number(row.input)+' input tokens</p><div class="segments" aria-hidden="true"><span style="flex:'+(row.queue || 0.01)+'"></span><span class="warm" style="flex:'+row.prefill+'"></span><span class="decode" style="flex:'+row.decode+'"></span></div>'+
    table(['Stage','Round robin',policies[config.candidate]],[
      ['Worker',base.worker,row.worker],['Cached tokens',number(base.cached),number(row.cached)],
      ['Queue',base.queue+' ms',row.queue+' ms'],['Prefill',base.prefill+' ms',row.prefill+' ms'],
      ['Time to first token',base.ttft+' ms',row.ttft+' ms'],['Decode',base.decode+' ms',row.decode+' ms']
    ]);
  document.querySelector('#detail-body').insertAdjacentHTML('beforeend',
    '<div class="layer-actions"><button class="secondary" data-stack-trace="'+row.id+'">View in serving stack</button></div>');
  document.querySelector('#detail').showModal();
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if (!button) return;
  const next = button.dataset.view || button.dataset.go;
  if (next) { view=next; render(); }
  if (button.dataset.model !== undefined) {
    config.model=Number(button.dataset.model); run(); view='replay'; render();
  }
  if (button.dataset.layer !== undefined) {
    selectedLayer=Number(button.dataset.layer);
    updateStackInspection();
  }
  if (button.dataset.stackTrace) {
    stackRequest=Number(button.dataset.stackTrace)-1;
    view='stack';
    document.querySelector('#detail').close();
    render();
  }
  if (button.dataset.trace) traceDetails(Number(button.dataset.trace));
});
content.addEventListener('change',event=>{
  if (event.target.id==='stack-request') {
    stackRequest=Number(event.target.value);
    updateStackInspection();
    return;
  }
  if (event.target.id!=='filter') return;
  const mode=event.target.value;
  const rows=candidate.traces.filter(row=>mode==='all'||(mode==='hit'?row.cached>0:row.cached===0));
  document.querySelector('#trace-list').innerHTML=rows.length?traces(rows.reverse()):'<p>No matching requests in this replay.</p>';
});
content.addEventListener('submit',event=>{
  if (event.target.id!=='replay-form') return;
  event.preventDefault();
  const form = new FormData(event.target);
  config={model:Number(form.get('model')),workload:Number(form.get('workload')),candidate:Number(form.get('candidate'))+1};
  run(); render();
  content.querySelector('#run-status').textContent='  Replay complete · 48 requests';
});
render();


