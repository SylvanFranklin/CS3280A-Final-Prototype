'use strict';
// Browser stand-ins so the web files run in JavaScriptCore. Storage goes to UserDefaults (__kvGet / __kvSet from Swift).
var console = { log: (...a) => __log(a.join(' ')), warn: (...a) => __log(a.join(' ')), error: (...a) => __log(a.join(' ')) };
var localStorage = { getItem: k => { const v = __kvGet(k); return v === undefined || v === null || v === '' ? null : v }, setItem: (k, v) => __kvSet(k, String(v)), removeItem: k => __kvSet(k, '') };
var sessionStorage = { getItem: () => 'ios', setItem() { }, removeItem() { } };
var __el = () => ({ innerHTML: '', textContent: '', value: '', scrollTop: 0, scrollHeight: 0, focus() { }, setSelectionRange() { }, append() { }, remove() { }, click() { }, closest() { return null }, querySelectorAll() { return [] } });
var document = { querySelector: () => __el(), querySelectorAll: () => [], addEventListener() { }, createElement: () => __el(), getElementById: () => __el(), body: __el() };
var window = { addEventListener() { }, scrollTo() { } };
var location = { hash: '#/ios', hostname: 'ios', origin: 'app://ios' };
var requestAnimationFrame = () => 0, setTimeout = () => 0, clearTimeout = () => { }, confirm = () => true;
var URLSearchParams = class { constructor(s) { this.m = {}; String(s || '').replace(/^\?/, '').split('&').filter(Boolean).forEach(kv => { const [k, v = ''] = kv.split('='); this.m[decodeURIComponent(k)] = decodeURIComponent(v) }) } get(k) { return k in this.m ? this.m[k] : null } };
