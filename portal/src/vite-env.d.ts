// rol: tipos de Vite para el proyecto.
//
// Sin esto, TypeScript rechaza `import './dna.css'` con TS2882: Vite resuelve
// el CSS en el bundler, pero el compilador no conoce ese side-effect.
// `vite/client` trae la declaracion de modulos .css, .svg, etc.
/// <reference types="vite/client" />
