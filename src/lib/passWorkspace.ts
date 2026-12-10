import Storage from '@react-native-async-storage/async-storage';
import {type MemberAccount, type Place} from './memberApi';

type Pass = {code:string; source?:string; bundle?:Place|null; client?:Place|null};
export const passWorkspace = (account:MemberAccount) => account.kind+'/'+account.id;
const key = (code:string) => 'nukleus:pass-workspace:'+code;

export async function rememberPaidPass(scope:string, status:{status:string;item?:string}) {
  if(status.status==='paid' && status.item) await Storage.setItem(key(status.item),scope);
}

export async function workspacePasses<T extends Pass>(passes:T[], account:MemberAccount) {
  const stored=new Map(await Storage.multiGet(passes.map(pass=>key(pass.code))));
  return passes.filter(pass=>{
    const bundle=typeof pass.bundle==='string'?pass.bundle:pass.bundle?.code;
    if(bundle || pass.source==='bundle') return account.kind==='bundle' && bundle===account.id;
    const client=typeof pass.client==='string'?pass.client:pass.client?.code;
    if(client) return account.kind==='company' && client===account.id;
    return stored.get(key(pass.code))===passWorkspace(account);
  });
}
