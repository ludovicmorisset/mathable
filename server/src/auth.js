import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import net from 'node:net';
export const hashPassword=p=>bcrypt.hash(p,12); export const verifyPassword=(p,h)=>bcrypt.compare(p,h);
export const code=()=>String(crypto.randomInt(0,1000000)).padStart(6,'0');
export function validPassword(p){return typeof p==='string'&&p.length>=10&&/[A-Z]/.test(p)&&/[a-z]/.test(p)&&/\d/.test(p)}
export function validResetCode(value){return /^\d{6}$/.test(value)}
export function parseTrustProxy(value=''){
  const entries=String(value).split(',').map(entry=>entry.trim()).filter(Boolean);
  if(!entries.length)return false;
  for(const entry of entries){
    const [address,prefix,...extra]=entry.split('/');
    const family=net.isIP(address);
    const maxPrefix=family===4?32:family===6?128:0;
    if(!family||extra.length||(prefix!==undefined&&(!/^\d+$/.test(prefix)||Number(prefix)===0||Number(prefix)>maxPrefix)))throw new Error('TRUST_PROXY doit contenir des adresses IP ou CIDR valides, sans réseau global');
  }
  return entries;
}
export function digest(v){return crypto.createHash('sha256').update(v).digest('hex')}
