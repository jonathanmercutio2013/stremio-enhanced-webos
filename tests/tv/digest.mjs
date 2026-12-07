// Same in-page digest as tools/perf/lib.mjs digestSnapshot, but reads ctx through window.core itself (in this build window.core IS the transport; window.core.transport is undefined, see B3-BUG-2).
import { evalJs } from '../../tools/perf/lib.mjs';
export const digestSnapshotFixed = (cdp) => evalJs(cdp, `(async function(){
  var st=await (window.core.transport||window.core).getState('ctx');
  var p=(st&&st.profile)||{};
  var addons=(p.addons||[]).map(function(a){return a.transportUrl});
  var settings=Object.assign({},p.settings||{});delete settings.profileLockLastActivity;
  var lib=null;
  for(var k in st){if(k==='profile')continue;var v=st[k];var arr=Array.isArray(v)?v:(v&&Array.isArray(v.items)?v.items:null);
    if(arr&&arr.length&&arr[0]&&typeof arr[0]==='object'&&('_id' in arr[0])){lib=arr.map(function(i){return [i._id,i._mtime]});break}}
  var sorted=function(o){if(Array.isArray(o))return o.map(sorted);if(o&&typeof o==='object'){var r={};Object.keys(o).sort().forEach(function(x){r[x]=sorted(o[x])});return r}return o};
  async function dig(o){var s=JSON.stringify(sorted(o));
    if(window.crypto&&crypto.subtle){var b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return Array.prototype.map.call(new Uint8Array(b),function(x){return ('0'+x.toString(16)).slice(-2)}).join('')}
    var h=5381;for(var i=0;i<s.length;i++)h=((h*33)^s.charCodeAt(i))>>>0;return 'djb2:'+h}
  return {addons:{n:addons.length,d:await dig(addons)},library:lib?{n:lib.length,d:await dig(lib)}:null,settings:{n:Object.keys(settings).length,d:await dig(settings)}};
})()`);
