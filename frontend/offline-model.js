// Optional model supplied by the project operator. The manifest must document the model's validated input and labels.
export async function offlineDiagnosis(file) {
  const cached=await caches?.match('/models/manifest.json');
  if(!cached)throw new Error('Offline image model unavailable. Your saved diagnoses and offline farming guide are still accessible.');
  const config=await cached.json();
  if(!config.validated || !config.model || !config.runtime || !config.labels || !config.input || !config.output || !config.size || !config.mean || !config.std)throw new Error('The offline model manifest is incomplete.');
  const ort=await import(config.runtime);
  const session=await ort.InferenceSession.create(config.model,{executionProviders:['wasm']});
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=config.size;
  const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,config.size,config.size);bitmap.close();
  const pixels=ctx.getImageData(0,0,config.size,config.size).data, n=config.size**2, input=new Float32Array(n*3);
  for(let i=0;i<n;i++)for(let c=0;c<3;c++)input[c*n+i]=(pixels[i*4+c]/255-config.mean[c])/config.std[c];
  const result=await session.run({[config.input]:new ort.Tensor('float32',input,[1,3,config.size,config.size])});
  const scores=Array.from(result[config.output].data), index=scores.indexOf(Math.max(...scores));
  if(!config.calibrated || !Number.isFinite(scores[index]) || scores[index]<(config.threshold||.9) || !config.labels[index])throw new Error('Offline assessment is inconclusive. Seek expert verification or retry online.');
  const label=config.labels[index];
  return {crop:label.crop,possible_problem:label.problem,problem_type:'Unknown',symptoms_detected:[],severity:'Unknown',confidence:'Medium',image_quality:'Unknown',assessment_type:'Offline classifier; no visual severity assessment',inconclusive:false,next_steps:['Seek expert confirmation.'],recommended_actions:[],expert_verification_required:true,disclaimer:'This is an AI generated response and should be verified before applying'};
}
