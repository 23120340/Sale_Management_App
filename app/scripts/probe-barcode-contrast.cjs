const fs=require('fs'),path=require('path'),sharp=require('sharp'),{prepareZXingModule,readBarcodes}=require('zxing-wasm/reader')
prepareZXingModule({overrides:{wasmBinary:fs.readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))}})
;(async()=>{const input=fs.readFileSync('../docs/ocr/samples/two-sided/pair-06/side-2.jpg'),rows=[]
for(const size of [960,1600])for(const treatment of ['gray','normalize','clahe','t30','t50','t80','t110']){
 let p=sharp(input).rotate().resize({width:size}).grayscale();if(treatment==='normalize')p=p.normalize();if(treatment==='clahe')p=p.clahe({width:50,height:50,maxSlope:3});if(treatment[0]==='t')p=p.threshold(Number(treatment.slice(1)))
 const image=await p.png({compressionLevel:1}).toBuffer()
 for(const binarizer of ['LocalAverage','GlobalHistogram']){
  const t=performance.now(),read=await readBarcodes(image,{tryHarder:true,tryDownscale:false,formats:['AllLinear'],binarizer,maxNumberOfSymbols:4})
  const row={size,treatment,binarizer,ms:Math.round(performance.now()-t),read:read.map(r=>({text:r.text,valid:r.isValid,format:r.format}))};rows.push(row);console.log(JSON.stringify(row))
 }
}
fs.writeFileSync('../../Outputs/SaleManagementApp-camera-ocr-2026-10-26/precision-ocr-2.4.1/barcode-contrast.json',JSON.stringify(rows,null,2))
})().catch(console.error)
