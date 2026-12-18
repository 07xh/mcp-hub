// In builds, the esbuild plugin replaces only this constant with pinned local assets.
const embedded = null;
const locations=Object.freeze({cMapUrl:'cmaps',standardFontDataUrl:'standard_fonts'});
export class CampusPdfAssets {
  async fetch({kind,filename}) {
    if (!Object.hasOwn(locations,kind)||typeof filename!=='string'||!/^[A-Za-z0-9_.-]{1,96}$/.test(filename)||filename.includes('..'))
      throw new Error('Unsupported PDF resource');
    const name=locations[kind]+'/'+filename;
    if (embedded && Object.hasOwn(embedded,name)) {
      return Uint8Array.from(atob(embedded[name]),c=>c.charCodeAt(0));
    }
    // Source-mode Node tests use the same lockfile-pinned dependency, never HTTP.
    const fs=globalThis.process?.getBuiltinModule?.('node:fs/promises');
    if(!embedded&&fs&&typeof import.meta.resolve==='function') {
      const base=new URL('.',import.meta.resolve('pdfjs-dist/package.json'));
      return new Uint8Array(await fs.readFile(new URL(name,base)));
    }
    throw new Error('Bundled PDF resource unavailable');
  }
}
