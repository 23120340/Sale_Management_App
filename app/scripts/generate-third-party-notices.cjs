const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..'),lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'))
const blocks=['Third-party software distributed with SaleManagementApp\nGenerated from the locked production dependencies.\n']
for(const [relative,metadata] of Object.entries(lock.packages||{})){
 if(!relative||metadata.dev||!relative.startsWith('node_modules/'))continue
 const dir=path.join(root,relative);if(!fs.existsSync(path.join(dir,'package.json')))continue
 const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'))
 const files=fs.readdirSync(dir).filter(name=>/^(license|licence|copying|notice)([._-]|$)/i.test(name)&&fs.statSync(path.join(dir,name)).isFile())
 blocks.push('\n'+'='.repeat(72)+'\n'+pkg.name+' '+pkg.version+'\nLicense: '+String(pkg.license||metadata.license||'See package notices')+'\n')
 for(const file of files)blocks.push('\n--- '+file+' ---\n'+fs.readFileSync(path.join(dir,file),'utf8'))
}
// Chương trình đóng gói kèm ngoài node_modules (vendor/<tên>/LICENSE).
for(const name of ['go2rtc']){
 const license=path.join(root,'vendor',name,'LICENSE');if(!fs.existsSync(license))continue
 blocks.push('\n'+'='.repeat(72)+'\n'+name+' (bundled executable, https://github.com/AlexxIT/go2rtc)\nLicense: MIT\n','\n--- LICENSE ---\n'+fs.readFileSync(license,'utf8'))
}
fs.mkdirSync(path.join(root,'build'),{recursive:true})
for(const [name,file] of [['Montserrat','OFL.txt'],['Vina Sans','VinaSans-OFL.txt']]){
 const license=path.join(root,'src/renderer/src/assets/fonts',file)
 if(fs.existsSync(license))blocks.push('\n'+'='.repeat(72)+'\n'+name+' (bundled font)\n\n'+fs.readFileSync(license,'utf8'))
}
fs.writeFileSync(path.join(root,'build/THIRD-PARTY-NOTICES.txt'),blocks.join('\n'),'utf8')
console.log('Prepared third-party notices for locked production dependencies.')
