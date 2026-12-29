import 'reflect-metadata'
import { app, safeStorage } from 'electron'
import { webcrypto, randomBytes, X509Certificate, createPrivateKey } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as x509 from '@peculiar/x509'

export async function scanCertificate(host:string):Promise<{key:string;cert:string;certificatePath:string;fingerprint:string}> {
  if(!await safeStorage.isAsyncEncryptionAvailable())throw Error('Windows chưa sẵn sàng bảo vệ khóa kết nối; dùng chọn ảnh trên máy trước')
  const dir=join(app.getPath('userData'),'scan-tls');mkdirSync(dir,{recursive:true})
  const certificatePath=join(dir,'SaleManagementApp-Scan-CA.cer'),keyPath=join(dir,'ca-key.encrypted')
  const crypto=webcrypto
  x509.cryptoProvider.set(crypto)
  const algorithm={name:'ECDSA',namedCurve:'P-256',hash:'SHA-256'}
  let ca:x509.X509Certificate, signingKey:webcrypto.CryptoKey
  if(existsSync(certificatePath)&&existsSync(keyPath)){
    ca=new x509.X509Certificate(readFileSync(certificatePath))
    const decrypted=await safeStorage.decryptStringAsync(readFileSync(keyPath))
    if(decrypted.shouldReEncrypt)writeFileSync(keyPath,await safeStorage.encryptStringAsync(decrypted.result),{mode:0o600})
    const privateData=Buffer.from(decrypted.result,'base64')
    signingKey=await crypto.subtle.importKey('pkcs8',privateData,algorithm,true,['sign'])
    if(ca.notAfter.getTime()<Date.now()+86400000)throw Error('Chứng chỉ quầy đã hết hạn; cần kỹ thuật viên cấp lại')
  }else{
    const keys=await crypto.subtle.generateKey(algorithm,true,['sign','verify']) as webcrypto.CryptoKeyPair
    signingKey=keys.privateKey
    ca=await x509.X509CertificateGenerator.createSelfSigned({name:'CN=SaleManagementApp Scan Local CA',serialNumber:'01'+randomBytes(15).toString('hex'),keys,signingAlgorithm:algorithm,
      notBefore:new Date(Date.now()-86400000),notAfter:new Date(Date.now()+3650*86400000),extensions:[
        new x509.BasicConstraintsExtension(true,0,true),new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign|x509.KeyUsageFlags.cRLSign,true),
        await x509.SubjectKeyIdentifierExtension.create(keys.publicKey)]})
    const privateData=Buffer.from(await crypto.subtle.exportKey('pkcs8',signingKey)).toString('base64')
    writeFileSync(keyPath,await safeStorage.encryptStringAsync(privateData),{mode:0o600})
    writeFileSync(certificatePath,Buffer.from(ca.rawData),{mode:0o600})
  }
  const keys=await crypto.subtle.generateKey(algorithm,true,['sign','verify']) as webcrypto.CryptoKeyPair
  const leaf=await x509.X509CertificateGenerator.create({subject:'CN=SaleManagementApp Local Scan',issuer:ca.subject,
    serialNumber:'01'+randomBytes(15).toString('hex'),publicKey:keys.publicKey,signingKey,signingAlgorithm:algorithm,
    notBefore:new Date(Date.now()-86400000),notAfter:new Date(Date.now()+365*86400000),extensions:[
      new x509.BasicConstraintsExtension(false,undefined,true),new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature,true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]),new x509.SubjectAlternativeNameExtension([{type:'ip',value:host},{type:'ip',value:'127.0.0.1'}])
    ]})
  const privateDer=Buffer.from(await crypto.subtle.exportKey('pkcs8',keys.privateKey))
  return {key:createPrivateKey({key:privateDer,format:'der',type:'pkcs8'}).export({format:'pem',type:'pkcs8'}).toString(),
    cert:leaf.toString('pem')+'\n'+ca.toString('pem'),certificatePath,fingerprint:new X509Certificate(Buffer.from(ca.rawData)).fingerprint256}
}
