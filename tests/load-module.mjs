import { build } from 'vite';

export async function loadModule(entry) {
  const [bundle] = await build({ configFile: false, logLevel: 'silent', build: {
    target: 'es2022', write: false, lib: { entry, formats: ['es'] },
    // A data: URL cannot resolve relative imports of lazily loaded components.
    rollupOptions: { output: { inlineDynamicImports: true }, external: (id) => id.startsWith('node:') },
  } });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.output[0].code).toString('base64'));
}
