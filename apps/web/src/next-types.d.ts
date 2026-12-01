/// <reference types="next" />
/// <reference types="next/image-types/global" />

// Committed stand-in for the generated next-env.d.ts, so a fresh checkout typechecks before any
// `next dev` or `next build` has run.

// Plain stylesheets are imported for their side effect; TypeScript checks side-effect imports.
declare module '*.css';
