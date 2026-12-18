import {readFile,readdir} from 'node:fs/promises';

export const pdfAssetsPlugin={
  name:'campus-local-pdf-assets',
  setup(build){
    build.onLoad({filter:/[/\\]pdf-assets\.mjs$/},async({path})=>{
      const base=new URL('.',import.meta.resolve('pdfjs-dist/package.json'));
      const licenseFiles=['LICENSE','cmaps/LICENSE','standard_fonts/LICENSE_FOXIT','standard_fonts/LICENSE_LIBERATION'];
      const assets={};
      const dirs={cmaps:/\.bcmap$/,standard_fonts:/\.(?:ttf|pfb|otf)$/};
      let size=0;
      for(const [dir,ext] of Object.entries(dirs)){
        const names=(await readdir(new URL(dir+'/',base))).filter(x=>ext.test(x)).sort();
        if(!names.length)throw new Error('Missing PDF asset set: '+dir);
        for(const name of names){
          const key=dir+'/'+name, bytes=await readFile(new URL(key,base));
          size+=bytes.length;
          assets[key]=bytes.toString('base64');
        }
      }
      if(size>3*1024*1024)throw new Error('Bundled PDF resource budget exceeded');
      const source=await readFile(path,'utf8');
      const notices=(await Promise.all(licenseFiles.map(x=>readFile(new URL(x,base),'utf8')))).join('\n\n').replaceAll('*/','* /');
      return {contents:'/*! pdfjs-dist bundled asset notices\n'+notices+'\n*/\n'+source.replace('const embedded = null;','const embedded = '+JSON.stringify(assets)+';'),loader:'js'};
    });
  },
};
