import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const {Miniflare,convertV4MiniflareOptions}=await import(process.env.MINIFLARE_MODULE||"miniflare");
const bundle=process.argv[2]?readFileSync(process.argv[2],"utf8"):(await (await import("esbuild")).build({
  entryPoints:[new URL("./entry.mjs",import.meta.url).pathname],bundle:true,write:false,
  format:"esm",platform:"browser",external:["cloudflare:*"],target:"es2022"
})).outputFiles[0].text;
const origin="https://mcp.synthetic.example";
const callback="https://client.synthetic.example/callback";
const code="SyntheticTestOnly0123456789abcdef012345";
const hash=createHash("sha256").update(code).digest("hex");
const verifier="A".repeat(43);
const challenge=createHash("sha256").update(verifier).digest("base64url");
const script=bundle+'\nexport default createUnifiedEntry({cfg:{origin:"'+origin+'",scope:"test:read",title:"Test",description:"Read-only",owner:"owner",kv:"DOMAIN_OAUTH",hash:"PAIR_HASH",until:"PAIR_UNTIL"},legacy:{fetch(){return new Response("legacy")}},api:async(request,env,ctx)=>Response.json({ok:true,owner:ctx.props.owner})});';
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:"test",modules:true,script,compatibilityDate:"2026-12-20",compatibilityFlags:["global_fetch_strictly_public"],kvNamespaces:["DOMAIN_OAUTH"],bindings:{PAIR_HASH:hash,PAIR_UNTIL:String(Math.floor(Date.now()/1000)+600)}}]}));
const req=(path,options)=>mf.dispatchFetch(origin+path,{redirect:"manual",...options});
try {
  const metadata=await (await req("/.well-known/oauth-authorization-server")).json();
  assert.equal(metadata.issuer,origin);
  assert.equal(metadata.client_id_metadata_document_supported,true);
  assert.equal((await req("/mcp",{method:"POST",body:"{}"})).status,401);
  const register=await req("/register",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({client_name:"Synthetic non-Gemini",redirect_uris:[callback],grant_types:["authorization_code","refresh_token"],response_types:["code"],token_endpoint_auth_method:"none"})});
  assert.equal(register.status,201,await register.clone().text());
  const client=await register.json();
  const q=new URLSearchParams({client_id:client.client_id,redirect_uri:callback,response_type:"code",code_challenge:challenge,code_challenge_method:"S256",scope:"test:read offline_access",state:"synthetic-state"});
  const auth=await req("/authorize?"+q);
  assert.equal(auth.status,200,await auth.clone().text());
  const html=await auth.text();
  assert.equal(auth.headers.get("referrer-policy"),"strict-origin");
  assert.ok(auth.headers.get("content-security-policy").includes(new URL(callback).origin));
  assert.ok(html.includes(callback));assert.ok(html.includes("Synthetic non-Gemini"));
  const handle=html.match(/name="handle" value="([^"]+)"/)[1];
  const cookie=(auth.headers.get("set-cookie")||"").split(";")[0];
  const confirm=(pair)=>req("/authorize",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded",origin,cookie},body:new URLSearchParams({handle,code:pair}).toString()});
  assert.equal((await confirm("bad")).status,403);
  const approved=await confirm(code);
  assert.equal(approved.status,303,await approved.clone().text());
  const redirect=new URL(approved.headers.get("location"));
  assert.equal(redirect.origin+redirect.pathname,callback);
  assert.equal(redirect.searchParams.get("state"),"synthetic-state");
  assert.equal((await confirm(code)).status,400);
  const form=new URLSearchParams({grant_type:"authorization_code",client_id:client.client_id,code:redirect.searchParams.get("code"),redirect_uri:callback,code_verifier:verifier});
  const token=await req("/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form.toString()});
  assert.equal(token.status,200,await token.clone().text());
  const credentials=await token.json();
  const rpc=await req("/mcp",{method:"POST",headers:{authorization:"Bearer "+credentials.access_token,"content-type":"application/json"},body:"{}"});
  assert.equal(rpc.status,200,await rpc.clone().text());
  assert.deepEqual(await rpc.json(),{ok:true,owner:true});
  const evil=new URLSearchParams(q);evil.set("redirect_uri","https://wrong.synthetic.example/callback");
  assert.ok((await req("/authorize?"+evil)).status>=400);
  console.log("PASS: OAuth metadata, generic DCR, PKCE, owner consent, token exchange, authenticated MCP, one-time approval, redirect mismatch rejection");
} finally { await mf.dispose(); }
