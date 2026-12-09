import http from 'node:http';
import https from 'node:https';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_REPLY = 24 * 1024 * 1024;
const geminiEndpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent';
const extensions = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
const restorationPrompt = 'Restore the supplied photo with minimal intervention. Preserve the full frame, camera angle, facial contours, expression, clothing, background geometry, original color balance, and lighting direction. Reduce the visible screen grid, moiré, and compression artifacts. Apply gentle sharpening only to existing edges. Keep skin tones neutral and preserve the original saturation. Keep uncertain details soft. Avoid new facial features, invented hair or skin texture, dramatic shadows, and reframing.';
const professionalPhotoPrompt = `Enhance the provided reference image to maximum professional quality while strictly preserving the original composition, facial features, proportions, and identity. Improve sharpness, clarity, and micro-details without altering the subject or structure.
Eliminate blur, noise, compression artifacts, and pixelation. Reconstruct fine details naturally (skin texture, hair strands, fabric texture, background elements) without over-smoothing or artificial plastic effects.
Apply cinematic lighting with realistic light direction, soft shadows, depth, and subtle contrast. Use modern color grading with high dynamic range, balanced highlights and shadows, natural skin tones, and a professional camera look (as if shot on a high-end DSLR or cinema camera).
If the image appears old or low quality, restore it using modern color science while maintaining authenticity. Add subtle depth of field and realistic dynamic range for a premium cinematic feel.
Ultra-detailed, photorealistic, professional photography, 8K clarity, natural textures, true-to-life lighting.;`;
const fluxModels = {
  cloudflare:{id:'@cf/black-forest-labs/flux-2-klein-9b',prompt:restorationPrompt},
  'cloudflare-dev':{id:'@cf/black-forest-labs/flux-2-dev',prompt:professionalPhotoPrompt},
};
const types = {'/':'text/html; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/style.css':'text/css; charset=utf-8'};
const assets = Object.fromEntries(Object.keys(types).map(p => [p,readFileSync(new URL('./public/'+(p==='/'?'index.html':p.slice(1)),import.meta.url))]));

class RequestError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}

function mime(bytes) {
  if (bytes.length < 12) return '';
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'image/webp';
  return '';
}

async function readLimited(stream,limit,status) {
  let length=0;
  const chunks=[];
  for await (const chunk of stream) {
    length+=chunk.length;
    if (length>limit) throw new RequestError(status,'Dosya veya yanıt boyut sınırını aştı.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,length);
}

async function readJson(response) {
  const bytes=await readLimited(response.body ?? [],MAX_REPLY,502);
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return null;
  }
}

async function restoreWithFlux(request, signal, model, auth, account, dimensions, input, inputType) {
  // FormData normalizes text line endings. Preserve the shared prompt's exact bytes.
  const boundary=randomBytes(24).toString('hex');
  const field=(name,value)=>Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  const imageHeader=Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="input_image_0"; filename="fotograf.${extensions[inputType]}"\r\nContent-Type: ${inputType}\r\n\r\n`,
  );
  const parts=[field('prompt',model.prompt),imageHeader,input,Buffer.from('\r\n')];
  if (dimensions) {
    parts.push(field('width',dimensions[0]),field('height',dimensions[1]));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  const upstream=await request('https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/'+model.id,{
    method:'POST',redirect:'error',signal,
    headers:{Authorization:auth,'Content-Type':'multipart/form-data; boundary='+boundary},
    body:Buffer.concat(parts),
  });
  if (!upstream.ok) {
    await upstream.body?.cancel();
    if ([401,403,404].includes(upstream.status)) throw new RequestError(422,'Cloudflare erişimi reddetti. Hesap kimliğini ve tokenın Workers AI yetkisini kontrol et.');
    if ([400,413,415,422].includes(upstream.status)) throw new RequestError(422,'Cloudflare fotoğrafı işleyemedi. Başka bir fotoğrafla tekrar dene.');
    if (upstream.status===429) throw new RequestError(429,'Cloudflare kota veya istek sınırına ulaştı. Biraz sonra tekrar dene.');
    throw new RequestError(502,'Cloudflare şu anda isteği işleyemedi. Biraz sonra tekrar dene.');
  }
  const payload=await readJson(upstream);
  if (payload?.success !== false && typeof payload?.result?.image==='string') {
    return Buffer.from(payload.result.image,'base64');
  }
}

async function restoreWithGemini(request, signal, key, input, inputType) {
  const upstream=await request(geminiEndpoint,{
    method:'POST',redirect:'error',signal,
    headers:{'x-goog-api-key':key,'Content-Type':'application/json'},
    body:JSON.stringify({
      contents:[{role:'user',parts:[{text:professionalPhotoPrompt},{inlineData:{mimeType:inputType,data:input.toString('base64')}}]}],
      generationConfig:{candidateCount:1,responseModalities:['TEXT','IMAGE'],imageConfig:{imageSize:'1K'}},
    }),
  });
  const payload=await readJson(upstream);
  if (!upstream.ok) {
    const error=payload?.error;
    const details=Array.isArray(error?.details) ? error.details : [];
    if (upstream.status===402 || details.some(item => item?.reason==='BILLING_DISABLED')
        || /(?:^|[^a-z0-9])(?:billing|free[ _-]tier|paid[ _-]tier|prepaid)(?:$|[^a-z0-9])/i.test(error?.message ?? '')) {
      throw new RequestError(402,'Gemini görsel düzenleme ücretli faturalandırma gerektirir. API anahtarının bağlı olduğu Google projesini kontrol et.');
    }
    if (upstream.status===429) throw new RequestError(429,'Gemini kota veya istek sınırına ulaştı. Google projesinin kullanımını kontrol et.');
    if ([401,403].includes(upstream.status) || details.some(item => item?.reason==='API_KEY_INVALID')
        || /\bAPI key (?:not valid|invalid)\b/i.test(error?.message ?? '')) {
      throw new RequestError(422,'Gemini erişimi reddetti. API anahtarını ve Google projesinin Gemini API erişimini kontrol et.');
    }
    if ([400,413,415,422].includes(upstream.status)) throw new RequestError(422,'Gemini fotoğrafı işleyemedi. Geçerli bir JPEG, PNG veya WebP ile tekrar dene.');
    throw new RequestError(502,'Gemini şu anda isteği işleyemedi.');
  }
  for (const part of payload?.candidates?.[0]?.content?.parts ?? []) {
    if (part?.thought || typeof part?.inlineData?.data!=='string') continue;
    const bytes=Buffer.from(part.inlineData.data,'base64');
    const type=mime(bytes);
    if (type && type===part.inlineData.mimeType) return bytes;
  }
}

export function makeHandler(origin, request=fetch) {
  const target = new URL(origin);
  let active=0;
  return async (req,res) => {
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    if (target.protocol==='https:') res.setHeader('Strict-Transport-Security','max-age=31536000');
    const fail=(status,message)=> {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify({error:message}));
    };
    if (req.headers.host!==target.host) return fail(421,'Geçersiz ana makine.');
    if (req.method==='GET' && Object.hasOwn(assets,req.url)) {
      res.writeHead(200,{'Content-Type':types[req.url]});
      return res.end(assets[req.url]);
    }
    if (req.method!=='POST' || req.url!=='/api/enhance') return fail(404,'Adres bulunamadı.');
    if (req.headers.origin!==target.origin || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) return fail(403,'İstek kaynağı kabul edilmedi.');
    const provider=req.headers['x-image-provider'] ?? 'cloudflare';
    const flux=Object.hasOwn(fluxModels,provider) ? fluxModels[provider] : null;
    if (!flux && provider!=='gemini') return fail(400,'Geçerli bir model seç.');
    const providerName=flux ? 'Cloudflare' : 'Gemini';
    const auth=req.headers.authorization ?? '';
    const validKey=flux ? /^Bearer [A-Za-z0-9_-]{20,180}$/ : /^Bearer [A-Za-z0-9._~+\/=-]{20,512}$/;
    if (!validKey.test(auth)) return fail(400,providerName+' için geçerli bir API anahtarı gir.');
    const account=req.headers['x-cloudflare-account-id'] ?? '';
    if (flux && !/^[a-f0-9]{32}$/i.test(account)) return fail(400,'32 karakterli Cloudflare hesap kimliğini kontrol et.');
    const outputSize=req.headers['x-image-size'];
    let dimensions;
    if (flux && outputSize !== undefined) {
      dimensions=/^(\d{3,4})x(\d{3,4})$/.exec(outputSize)?.slice(1);
      if (!dimensions?.every(value => value>=256 && value<=1920 && value%16===0)) {
        return fail(400,'Çıktı boyutu geçersiz. Fotoğrafı yeniden seç.');
      }
    }
    const size=Number(req.headers['content-length']);
    if (!Number.isSafeInteger(size) || size<12 || size>MAX_IMAGE) {
      res.setHeader('Connection','close');
      return fail(413,'En fazla 8 MB boyutunda bir görsel seç.');
    }
    const inputType=req.headers['content-type'] ?? '';
    if (!Object.hasOwn(extensions,inputType)) {
      res.setHeader('Connection','close');
      return fail(415,'JPEG, PNG veya WebP dosyası seç.');
    }
    if (active>=2) return fail(429,'Şu anda iki görsel işleniyor. Biraz sonra tekrar dene.');
    active++;
    const abort=new AbortController();
    const onClose=()=>{ if (!res.writableEnded) abort.abort(); };
    res.on('close',onClose);
    try {
      const input=await readLimited(req,MAX_IMAGE,413);
      if (mime(input)!==inputType) throw new RequestError(415,'JPEG, PNG veya WebP dosyası seç.');
      const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(120000)]);
      const result=flux
        ? await restoreWithFlux(request,signal,flux,auth,account,dimensions,input,inputType)
        : await restoreWithGemini(request,signal,auth.slice(7),input,inputType);
      const outputType=result && mime(result);
      if (!outputType) throw new RequestError(502,providerName+' geçerli bir görsel döndürmedi.');
      res.writeHead(200,{'Content-Type':outputType,'Content-Length':result.length});
      return res.end(result);
    } catch (error) {
      if (error instanceof RequestError) fail(error.status,error.message);
      else if (error.name==='TimeoutError') fail(504,providerName+' yanıtı zaman aşımına uğradı. Tekrar dene.');
      else fail(502,'İşlem tamamlanamadı. Biraz sonra tekrar dene.');
    } finally {
      res.off('close',onClose);
      active--;
    }
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const port=Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('PORT geçersiz.');
  const origin=new URL(process.env.APP_ORIGIN ?? `http://127.0.0.1:${port}`);
  if (origin.href!==origin.origin+'/') throw new Error('APP_ORIGIN yalnızca kök adres olmalı.');
  const options={requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192};
  const handler=makeHandler(origin.origin);
  let server, host;
  if (origin.protocol==='https:') {
    server=https.createServer({...options,minVersion:'TLSv1.2',key:readFileSync(process.env.TLS_KEY_FILE),cert:readFileSync(process.env.TLS_CERT_FILE)},handler);
    host=process.env.BIND_HOST ?? '127.0.0.1';
  } else if (origin.origin===`http://127.0.0.1:${port}`) {
    server=http.createServer(options,handler);
    host='127.0.0.1';
  } else throw new Error('Ağ üzerinden kullanım için HTTPS gerekli.');
  server.listen(port,host,()=>console.log(`Fotoğraf Stüdyosu: ${origin.origin}`));
}
