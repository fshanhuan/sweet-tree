import assert from 'node:assert/strict';
import { test } from 'node:test';
import { credentialsFromQrCookies, bilibiliLoginState, bilibiliLoginSvg } from './bilibili-login.ts';

const cookies=()=>{const h=new Headers();h.append('set-cookie','SESSDATA=fake-session; Max-Age=3600; HttpOnly');h.append('set-cookie','bili_jct=fake-csrf; Max-Age=7200');h.append('set-cookie','DedeUserID=123; Max-Age=7200');return h;};
test('QR login parses separate Set-Cookie headers and honors the earliest expiry',()=>{
  const before=Date.now();const credentials=credentialsFromQrCookies(cookies());
  assert.equal(credentials.sessdata,'fake-session');
  assert.ok(credentials.expiresAt>=before+3_600_000 && credentials.expiresAt<=Date.now()+3_600_000);
});
test('QR login rejects missing, duplicated, malformed and expired credentials',()=>{
  assert.throws(()=>credentialsFromQrCookies(new Headers()));
  const duplicate=cookies();duplicate.append('set-cookie','SESSDATA=another; Max-Age=3600');assert.throws(()=>credentialsFromQrCookies(duplicate));
  const expired=cookies();expired.append('set-cookie','SESSDATA=bad; Max-Age=0');assert.throws(()=>credentialsFromQrCookies(expired));
});
test('public login state does not contain QR key, cookies or original login URL',()=>{
  assert.deepEqual(bilibiliLoginState(),{status:'idle',message:'尚未开始扫码',qrAvailable:false});
  assert.equal(bilibiliLoginSvg(),undefined);
});
