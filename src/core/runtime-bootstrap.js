(()=>{
  const ORT_VERSION='1.30.0';
  const params=new URLSearchParams(location.search);
  const ua=navigator.userAgent||'';
  const isIOS=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const requested=params.get('ort');
  // Keep ?ort=jsep as an alias for the bundle it selected in previous releases.
  const override=['webgpu','wasm','jsep'].includes(requested)?requested:'';
  const useWebGPU=override?override!=='wasm':!isIOS;
  const ortMode=useWebGPU?'webgpu-asyncify':'standard-wasm';
  const ortEntrypoint=useWebGPU?'ort.webgpu.min.js':'ort.wasm.min.js';
  const ortExpectedWasmArtifact=useWebGPU?'ort-wasm-simd-threaded.asyncify.wasm':'ort-wasm-simd-threaded.wasm';
  const ortUrl=`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/${ortEntrypoint}`;
  const reason=override==='jsep'?'legacy jsep alias for webgpu':override?'query override':isIOS?'iOS memory-safety policy':'desktop acceleration policy';

  window.VisionRuntimeBootstrap=Object.freeze({
    ortVersion:ORT_VERSION,
    ortMode,
    ortEntrypoint,
    ortExpectedWasmArtifact,
    ortUrl,
    override:override||'',
    isIOS,
    reason
  });

  // Keep ORT parser-blocking so downstream scripts preserve their previous
  // startup order and lifecycle handlers are registered before initial pageshow.
  document.write('<script src="'+ortUrl+'"></'+'script>');
})();
