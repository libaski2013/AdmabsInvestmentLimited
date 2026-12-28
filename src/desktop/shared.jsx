import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

// UI pieces shared by the desktop app and its module screens.
export const Modal = ({ title, onClose, children, wide }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.5)' }}>
    <div className={`bg-white rounded-2xl shadow-2xl flex flex-col ${wide ? 'w-full max-w-3xl' : 'w-full max-w-lg'}`} style={{ maxHeight: '90vh' }}>
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
        <h3 className="font-black text-blue-900 text-base">{title}</h3>
        <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400"><X size={16} /></button>
      </div>
      <div className="overflow-y-auto p-5 flex-1">{children}</div>
    </div>
  </div>
);

export function CodeScanner({ title = 'Scan Barcode or QR Code', onDetected, onClose }) {
  const videoRef = useRef(null); const streamRef = useRef(null); const frameRef = useRef(null);
  const [manual,setManual]=useState(''); const [cameraError,setCameraError]=useState(''); const [scanning,setScanning]=useState(false);
  const stop=()=>{if(frameRef.current)cancelAnimationFrame(frameRef.current);streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;};
  useEffect(()=>stop,[]);
  const accept=code=>{if(!code)return;stop();onDetected(String(code).trim());};
  const start=async()=>{setCameraError('');if(!('BarcodeDetector'in window)){setCameraError('Camera barcode detection is not supported by this browser. Use a USB scanner or enter the code below.');return}try{const detector=new window.BarcodeDetector({formats:['qr_code','ean_13','ean_8','code_128','code_39','upc_a','upc_e']});const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});streamRef.current=stream;setScanning(true);await new Promise(resolve=>requestAnimationFrame(resolve));videoRef.current.srcObject=stream;await videoRef.current.play();const scan=async()=>{try{const codes=await detector.detect(videoRef.current);if(codes[0]?.rawValue){accept(codes[0].rawValue);return}}catch{}frameRef.current=requestAnimationFrame(scan)};scan()}catch(e){setCameraError(e.message||'Camera permission was not granted.')}};
  return <Modal title={title} onClose={()=>{stop();onClose()}}><div className="space-y-4"><div className="rounded-xl overflow-hidden bg-slate-950 min-h-48 grid place-items-center">{scanning?<video ref={videoRef} className="w-full h-64 object-cover" muted playsInline/>:<div className="text-center p-6"><Search className="text-blue-300 mx-auto" size={38}/><p className="text-white text-sm font-bold mt-3">Use the device camera to scan</p><button onClick={start} className="mt-4 px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-black">Start camera scanner</button></div>}</div>{cameraError&&<p className="text-xs text-orange-700 bg-orange-50 p-3 rounded-xl">{cameraError}</p>}<form onSubmit={e=>{e.preventDefault();accept(manual)}} className="flex gap-2"><input autoFocus value={manual} onChange={e=>setManual(e.target.value)} placeholder="Scan with USB reader or enter code" className="flex-1 border rounded-xl px-3 py-2.5 text-sm"/><button className="px-4 bg-blue-900 text-white rounded-xl text-xs font-black">Find</button></form><p className="text-xs text-gray-400">USB and Bluetooth scanners work automatically as keyboard input. Camera scanning supports QR, EAN, UPC, Code 39 and Code 128 formats.</p></div></Modal>;
}

export function ReceiptQr({reference,size=82}) {
  const [src,setSrc]=useState('');
  useEffect(()=>{if(!reference)return;import('qrcode').then(({default:QRCode})=>QRCode.toDataURL(`${window.location.origin}/api/verify/receipt/${encodeURIComponent(reference)}`,{width:size*3,margin:1,errorCorrectionLevel:'M'})).then(setSrc).catch(()=>{})},[reference,size]);
  return src?<div className="text-center mt-3"><img src={src} alt={`Verify receipt ${reference}`} width={size} height={size} className="mx-auto"/><p className="text-gray-500" style={{fontSize:8}}>Scan to verify this unique ADMABS receipt</p></div>:null;
}

const compactSearch = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const digitsOnlySearch = value => String(value ?? '').replace(/\D/g, '');
export const matchesSearch = (query, ...values) => String(query || '').trim().split(/\s+/).filter(Boolean).every(token => {
  const compactToken = compactSearch(token);
  const digitToken = digitsOnlySearch(token);
  return values.some(value => compactSearch(value).includes(compactToken))
    || (digitToken.length >= 3 && values.some(value => digitsOnlySearch(value).includes(digitToken)));
});

